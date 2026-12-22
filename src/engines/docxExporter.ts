import CFB from 'cfb';
import JSZip from 'jszip';
import katex from 'katex';
import { mml2omml } from 'mathml2omml';
import type { FigureCrop, FormulaFormat, PageItem, WordExportOptions } from '../types';
import { normalizeInlineRichTags, parseLineAlignment, type LineAlignment } from './alignmentTags';
import { repairLatexExpression } from './formulaRepair';
import { normalizeVietnamesePdfText } from './vietnamesePdfNormalizer';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function base64ToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

/**
 * Converts a LaTeX expression to Word OMML (<m:oMath>...</m:oMath>) via KaTeX MathML + mathml2omml.
 */
export function latexToOmml(latex: string): string | null {
  try {
    const repaired = repairLatexExpression(latex);
    const html = katex.renderToString(repaired, {
      output: 'mathml',
      throwOnError: false,
      strict: false,
    });
    const match = html.match(/<math[\s\S]*?<\/math>/i);
    if (!match) return null;
    const cleanMathMl = match[0].replace(/<annotation[\s\S]*?<\/annotation>/gi, '');
    const omml = mml2omml(cleanMathMl);
    if (!omml || !omml.includes('oMath')) return null;
    return omml.replace(/^<m:oMathPara[^>]*>([\s\S]*)<\/m:oMathPara>$/i, '$1');
  } catch {
    return null;
  }
}

/**
 * Builds a minimal valid MathType MTEF v5 binary stream inside an OLE2 CFB container
 * for basic/intermediate expressions, paired with a PNG preview image.
 * Complex constructs (matrices, piecewise cases, multi-line alignments) return null
 * so the caller gracefully falls back to native Word Equation OMML.
 */
function canEncodeSimpleMtef(latex: string): boolean {
  return !/\\begin\{|\\cases|\\matrix|\\pmatrix|\\bmatrix|\\array/.test(latex);
}

function buildMtefOleBinary(latex: string): Uint8Array | null {
  if (!canEncodeSimpleMtef(latex)) return null;
  try {
    // MTEF v5 header (5 bytes): version=5, platform=1 (Win), product=1 (MathType), prodVer=7, prodSub=0
    // Followed by simple equation structure & CHAR/TEXT records + END (0)
    const clean = latex
      .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
      .replace(/\\sqrt\{([^}]+)\}/g, 'sqrt($1)')
      .replace(/\\/g, '');
    const bytes: number[] = [
      0x05, 0x01, 0x01, 0x07, 0x00, // MTEF v5 header
      0x01, 0x00, // LINE slot start
    ];
    for (let i = 0; i < Math.min(clean.length, 240); i++) {
      const code = clean.charCodeAt(i) & 0xff;
      // CHAR record (tag 2), typeface=1, style=0, 16-bit MTCode
      bytes.push(0x02, 0x00, 0x81, code, 0x00);
    }
    bytes.push(0x00); // END of LINE
    bytes.push(0x00); // END of MTEF

    const mtefPayload = new Uint8Array(bytes);
    // OLE Equation Native stream header (28 bytes) + MTEF payload
    const streamHeader = new Uint8Array(28 + mtefPayload.length);
    const view = new DataView(streamHeader.buffer);
    view.setUint16(0, 28, true); // cbHdr = 28
    view.setUint32(2, 0x00020000, true); // version
    view.setUint16(6, 0x0000, true); // cf
    view.setUint32(8, mtefPayload.length, true); // cbObject
    streamHeader.set(mtefPayload, 28);

    const cfb = CFB.utils.cfb_new();
    CFB.utils.cfb_add(cfb, 'Equation Native', streamHeader);
    // CompObj stream identifying Equation.DSMT4
    const compObj = new Uint8Array([
      0x01, 0x00, 0xfe, 0xff, 0x03, 0x0a, 0x00, 0x00,
      0xff, 0xff, 0xff, 0xff, 0x02, 0xce, 0x02, 0x00,
      0x00, 0x00, 0x00, 0x00, 0xc0, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x46, 0x16, 0x00, 0x00, 0x00,
      ...Array.from('MathType 7.0 Equation\0').map((c) => c.charCodeAt(0)),
    ]);
    CFB.utils.cfb_add(cfb, '\x01CompObj', compObj);
    const out = CFB.write(cfb, { type: 'array' }) as Uint8Array;
    return out;
  } catch {
    return null;
  }
}

async function renderLatexToPngBytes(latex: string, fontSizePt: number): Promise<{
  bytes: Uint8Array;
  widthPt: number;
  heightPt: number;
}> {
  // Render readable high-DPI formula bitmap at 300 DPI baseline for MathType preview placeholder
  const cleanLabel = latex
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
    .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
    .replace(/\\int/g, '∫')
    .replace(/\\sum/g, '∑')
    .replace(/\\pi/g, 'π')
    .replace(/\\le/g, '≤')
    .replace(/\\ge/g, '≥')
    .replace(/\\ne/g, '≠')
    .replace(/\\perp/g, '⊥')
    .replace(/\\vec\{([^}]+)\}/g, '$1⃗')
    .replace(/\\ln/g, 'ln')
    .replace(/\\,/g, ' ')
    .replace(/[{}]/g, '');

  const scale = 3; // 300 DPI-like crispness
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const pxFont = Math.round(fontSizePt * 1.333 * scale);
  ctx.font = `italic ${pxFont}px "Cambria Math", "Times New Roman", serif`;
  const metrics = ctx.measureText(cleanLabel);
  const w = Math.max(24, Math.ceil(metrics.width + 12 * scale));
  const h = Math.max(24, Math.ceil(pxFont * 1.45));
  canvas.width = w;
  canvas.height = h;

  const ctx2 = canvas.getContext('2d')!;
  ctx2.fillStyle = '#ffffff';
  ctx2.fillRect(0, 0, w, h);
  ctx2.fillStyle = '#0f172a';
  ctx2.font = `italic ${pxFont}px "Cambria Math", "Times New Roman", serif`;
  ctx2.textBaseline = 'middle';
  ctx2.fillText(cleanLabel, 6 * scale, h / 2);

  const pngUrl = canvas.toDataURL('image/png');
  return {
    bytes: base64ToUint8Array(pngUrl),
    widthPt: w / scale / 1.333,
    heightPt: h / scale / 1.333,
  };
}

interface MediaAsset {
  rId: string;
  target: string; // e.g. media/fig_1.png
  bytes: Uint8Array;
  contentType: string;
  extension: string;
}

interface OleAsset {
  rId: string;
  target: string; // e.g. embeddings/oleObject1.bin
  bytes: Uint8Array;
}

function buildRunProps(
  fontFamily: string,
  fontSizePt: number,
  opts?: { bold?: boolean; underline?: boolean; colorHex?: string; italic?: boolean }
): string {
  const sz = fontSizePt * 2;
  return `<w:rPr>
    <w:rFonts w:ascii="${escapeXml(fontFamily)}" w:hAnsi="${escapeXml(fontFamily)}" w:cs="${escapeXml(fontFamily)}"/>
    ${opts?.bold ? '<w:b/>' : ''}
    ${opts?.italic ? '<w:i/>' : ''}
    ${opts?.underline ? '<w:u w:val="single"/>' : ''}
    ${opts?.colorHex ? `<w:color w:val="${opts.colorHex}"/>` : ''}
    <w:sz w:val="${sz}"/>
    <w:szCs w:val="${sz}"/>
  </w:rPr>`;
}

interface InlineSegment {
  kind: 'text' | 'math' | 'label';
  content: string;
  underline?: boolean;
  bold?: boolean;
  italic?: boolean;
  colorHex?: string;
  fontSizePt?: number;
}

function tokenizeLineSegments(
  rawLine: string,
  colorizeLabels: boolean,
  preserveOriginalStyles = true
): InlineSegment[] {
  const line = normalizeInlineRichTags(rawLine);
  const segments: InlineSegment[] = [];
  const tokenRegex =
    /(<span\s+style="[^"]*">|<\/span>|<b>|<\/b>|<i>|<\/i>|<u>|<\/u>|\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const spanStack: Array<{ colorHex?: string; fontSizePt?: number }> = [];
  let boldDepth = 0;
  let italicDepth = 0;
  let underlineDepth = 0;

  const activeStyle = () => {
    const topSpan = spanStack.reduce<{ colorHex?: string; fontSizePt?: number }>(
      (acc, cur) => ({
        colorHex: cur.colorHex ?? acc.colorHex,
        fontSizePt: cur.fontSizePt ?? acc.fontSizePt,
      }),
      {}
    );
    return {
      bold: boldDepth > 0,
      italic: italicDepth > 0,
      underline: underlineDepth > 0,
      colorHex: topSpan.colorHex,
      fontSizePt: topSpan.fontSizePt,
    };
  };

  const pushTextWithLabels = (rawText: string) => {
    if (!rawText) return;
    const st = activeStyle();
    const labelRegex = /((?:PHẦN\s+[IVX]+\.?|(?:Câu|Bài)\s+\d+[.:]|[A-D]\.|[a-d]\)))/g;
    let lIdx = 0;
    let lm: RegExpExecArray | null;
    while ((lm = labelRegex.exec(rawText)) !== null) {
      if (lm.index > lIdx) {
        segments.push({
          kind: 'text',
          content: rawText.slice(lIdx, lm.index),
          bold: st.bold,
          italic: st.italic,
          underline: st.underline,
          colorHex: st.colorHex,
          fontSizePt: st.fontSizePt,
        });
      }
      const lbl = lm[1];
      const isSection = /^PHẦN/i.test(lbl);
      const isQ = /^(Câu|Bài)/i.test(lbl);
      segments.push({
        kind: 'label',
        content: lbl,
        bold: true,
        italic: st.italic,
        underline: st.underline,
        colorHex:
          st.colorHex ||
          (underlineDepth > 0 && colorizeLabels
            ? 'DC2626'
            : colorizeLabels
            ? isSection
              ? '0F766E'
              : isQ
              ? '1D4ED8'
              : '0F766E'
            : undefined),
        fontSizePt: st.fontSizePt,
      });
      lIdx = lm.index + lbl.length;
    }
    if (lIdx < rawText.length) {
      segments.push({
        kind: 'text',
        content: rawText.slice(lIdx),
        bold: st.bold,
        italic: st.italic,
        underline: st.underline,
        colorHex: st.colorHex,
        fontSizePt: st.fontSizePt,
      });
    }
  };

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      pushTextWithLabels(line.slice(lastIndex, match.index));
    }
    const tok = match[1];
    const lower = tok.toLowerCase();
    if (lower.startsWith('<span')) {
      if (preserveOriginalStyles) {
        const cm = tok.match(/color\s*:\s*#([0-9a-fA-F]{6})/i);
        const sm = tok.match(/font-size\s*:\s*(\d+(?:\.\d+)?)\s*pt/i);
        spanStack.push({
          colorHex: cm ? cm[1].toUpperCase() : undefined,
          fontSizePt: sm ? Math.min(36, Math.max(8, Math.round(parseFloat(sm[1])))) : undefined,
        });
      } else {
        spanStack.push({});
      }
    } else if (lower === '</span>') {
      spanStack.pop();
    } else if (lower === '<b>') {
      boldDepth++;
    } else if (lower === '</b>') {
      boldDepth = Math.max(0, boldDepth - 1);
    } else if (lower === '<i>') {
      italicDepth++;
    } else if (lower === '</i>') {
      italicDepth = Math.max(0, italicDepth - 1);
    } else if (lower === '<u>') {
      underlineDepth++;
    } else if (lower === '</u>') {
      underlineDepth = Math.max(0, underlineDepth - 1);
    } else if (tok.startsWith('$$')) {
      segments.push({ kind: 'math', content: tok.slice(2, -2).trim() });
    } else if (tok.startsWith('$')) {
      segments.push({ kind: 'math', content: tok.slice(1, -1).trim() });
    }
    lastIndex = match.index + tok.length;
  }

  if (lastIndex < line.length) {
    pushTextWithLabels(line.slice(lastIndex));
  }
  return segments;
}

async function renderSegmentsToRunsXml(
  segments: InlineSegment[],
  format: Exclude<FormulaFormat, 'both'>,
  options: WordExportOptions,
  mediaAssets: MediaAsset[],
  oleAssets: OleAsset[],
  counters: { rId: number; shapeId: number; figId: number; oleId: number }
): Promise<string> {
  const parts: string[] = [];

  for (const seg of segments) {
    if (seg.kind === 'text' || seg.kind === 'label') {
      const rPr = buildRunProps(
        options.fontFamily,
        (options.preserveOriginalStyles ? seg.fontSizePt : undefined) ?? options.fontSize,
        {
          bold: seg.bold,
          italic: seg.italic,
          underline: seg.underline,
          colorHex: seg.colorHex,
        }
      );
      parts.push(`<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(seg.content)}</w:t></w:r>`);
      continue;
    }

    // Math segment
    const latex = seg.content;
    if (format === 'latex') {
      const rPr = buildRunProps(options.fontFamily, options.fontSize);
      parts.push(`<w:r>${rPr}<w:t xml:space="preserve">$${escapeXml(latex)}$</w:t></w:r>`);
      continue;
    }

    if (format === 'mathtype') {
      const oleBytes = buildMtefOleBinary(latex);
      if (oleBytes) {
        const png = await renderLatexToPngBytes(latex, options.fontSize);
        const imgRId = `rId${counters.rId++}`;
        const oleRId = `rId${counters.rId++}`;
        const oleIdx = counters.oleId++;
        const imgIdx = counters.figId++;
        const shapeId = `_x0000_i${counters.shapeId++}`;

        mediaAssets.push({
          rId: imgRId,
          target: `media/mt_${imgIdx}.png`,
          bytes: png.bytes,
          contentType: 'image/png',
          extension: 'png',
        });
        oleAssets.push({
          rId: oleRId,
          target: `embeddings/oleObject${oleIdx}.bin`,
          bytes: oleBytes,
        });

        parts.push(`<w:r><w:object w:dxaOrig="${Math.round(png.widthPt * 20)}" w:dyaOrig="${Math.round(
          png.heightPt * 20
        )}">
          <v:shape id="${shapeId}" type="#_x0000_t75" style="width:${png.widthPt.toFixed(
          1
        )}pt;height:${png.heightPt.toFixed(1)}pt" o:ole="">
            <v:imagedata r:id="${imgRId}" o:title=""/>
          </v:shape>
          <o:OLEObject Type="Embed" ProgID="Equation.DSMT4" ShapeID="${shapeId}" DrawAspect="Content" ObjectID="_${
          1000 + oleIdx
        }" r:id="${oleRId}"/>
        </w:object></w:r>`);
        continue;
      }
      // Fallback to OMML for special formulas
    }

    // Equation (OMML) or inline_code (OMML + LaTeX) or MathType fallback
    const omml = latexToOmml(latex);
    if (omml) {
      parts.push(omml);
    } else {
      const rPr = buildRunProps(options.fontFamily, options.fontSize, { italic: true });
      parts.push(`<w:r>${rPr}<w:t xml:space="preserve">$${escapeXml(latex)}$</w:t></w:r>`);
    }

    if (format === 'inline_code') {
      const codeRPr = buildRunProps('Consolas', Math.max(9, options.fontSize - 2), {
        colorHex: '64748B',
      });
      parts.push(`<w:r>${codeRPr}<w:t xml:space="preserve"> [$${escapeXml(latex)}$]</w:t></w:r>`);
    }
  }

  return parts.join('');
}

function visibleLengthWithoutLatex(line: string): number {
  return line
    .replace(/<\/?u>/g, '')
    .replace(/\$\$?/g, '')
    .replace(/\\[a-zA-Z]+/g, 'x')
    .replace(/[{}]/g, '')
    .trim().length;
}

function buildImageParagraphXml(
  fig: FigureCrop,
  mediaAssets: MediaAsset[],
  counters: { rId: number; figId: number; docPrId: number },
  globalImageScalePercent = 80
): string {
  const rId = `rId${counters.rId++}`;
  const idx = counters.figId++;
  const docPrId = counters.docPrId++;
  const bytes = base64ToUint8Array(fig.dataUrl);

  mediaAssets.push({
    rId,
    target: `media/figure_${idx}.png`,
    bytes,
    contentType: 'image/png',
    extension: 'png',
  });

  const scaleFactor = ((fig.displayScalePercent ?? globalImageScalePercent ?? 80) / 100);
  const maxWidthEmu = Math.round(5400000 * Math.min(1.35, Math.max(0.2, scaleFactor)));
  const pw = fig.pixelWidth || 480;
  const ph = fig.pixelHeight || 320;
  const targetWidthEmu = Math.min(maxWidthEmu, Math.round(pw * 9525 * 0.55 * scaleFactor));
  const targetHeightEmu = Math.round((targetWidthEmu * ph) / Math.max(1, pw));

  return `<w:p>
    <w:pPr><w:jc w:val="center"/><w:spacing w:before="80" w:after="100"/></w:pPr>
    <w:r>
      <w:drawing>
        <wp:inline distT="0" distB="0" distL="0" distR="0">
          <wp:extent cx="${targetWidthEmu}" cy="${targetHeightEmu}"/>
          <wp:docPr id="${docPrId}" name="${escapeXml(fig.label)}"/>
          <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
            <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
              <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
                <pic:nvPicPr>
                  <pic:cNvPr id="${docPrId}" name="${escapeXml(fig.label)}.png"/>
                  <pic:cNvPicPr/>
                </pic:nvPicPr>
                <pic:blipFill>
                  <a:blip r:embed="${rId}"/>
                  <a:stretch><a:fillRect/></a:stretch>
                </pic:blipFill>
                <pic:spPr>
                  <a:xfrm><a:off x="0" y="0"/><a:ext cx="${targetWidthEmu}" cy="${targetHeightEmu}"/></a:xfrm>
                  <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
                </pic:spPr>
              </pic:pic>
            </a:graphicData>
          </a:graphic>
        </wp:inline>
      </w:drawing>
    </w:r>
  </w:p>`;
}

function buildExamHeaderTableXml(options: WordExportOptions): string {
  const rPrBold = buildRunProps(options.fontFamily, options.fontSize, { bold: true });
  const rPrNorm = buildRunProps(options.fontFamily, Math.max(10, options.fontSize - 1));
  return `<w:tbl>
    <w:tblPr>
      <w:tblW w:w="9360" w:type="dxa"/>
      <w:tblBorders>
        <w:top w:val="single" w:sz="6" w:color="334155"/>
        <w:left w:val="single" w:sz="6" w:color="334155"/>
        <w:bottom w:val="single" w:sz="6" w:color="334155"/>
        <w:right w:val="single" w:sz="6" w:color="334155"/>
        <w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/>
        <w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/>
      </w:tblBorders>
    </w:tblPr>
    <w:tr>
      <w:tc>
        <w:tcPr><w:tcW w:w="3900" w:type="dxa"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r>${rPrBold}<w:t>SỞ GD&amp;ĐT / TRƯỜNG THPT</w:t></w:r></w:p>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r>${rPrNorm}<w:t>ĐỀ CHÍNH THỨC</w:t></w:r></w:p>
      </w:tc>
      <w:tc>
        <w:tcPr><w:tcW w:w="5460" w:type="dxa"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r>${rPrBold}<w:t>ĐỀ KIỂM TRA ĐÁNH GIÁ</w:t></w:r></w:p>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r>${rPrNorm}<w:t>Thời gian làm bài: ..... phút</w:t></w:r></w:p>
      </w:tc>
    </w:tr>
    <w:tr>
      <w:tc>
        <w:tcPr><w:tcW w:w="9360" w:type="dxa"/><w:gridSpan w:val="2"/></w:tcPr>
        <w:p><w:r>${rPrNorm}<w:t xml:space="preserve">Họ và tên thí sinh: .........................................................   Số báo danh: ....................</w:t></w:r></w:p>
      </w:tc>
    </w:tr>
  </w:tbl>
  <w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>`;
}

export async function generateSingleDocxBlob(
  pages: PageItem[],
  format: Exclude<FormulaFormat, 'both'>,
  options: WordExportOptions
): Promise<Blob> {
  const isExactOriginal = options.layoutMode === 'exact_page_image';
  const effectiveOptions: WordExportOptions = isExactOriginal
    ? {
        ...options,
        preserveOriginalStyles: true,
        colorizeLabels: false,
        autoTabOptions: false,
        trueFalseTable: false,
        examHeaderBox: false,
        pageBreakPerPdfPage: true,
      }
    : options;

  const donePages = pages.filter((p) => p.status === 'done' && p.extractedText.trim().length > 0);
  const mediaAssets: MediaAsset[] = [];
  const oleAssets: OleAsset[] = [];
  // rId1 reserved for footer if enabled, rId2 reserved for styles
  const counters = { rId: 3, shapeId: 1025, figId: 1, oleId: 1, docPrId: 1 };

  const bodyParts: string[] = [];
  if (effectiveOptions.examHeaderBox) {
    bodyParts.push(buildExamHeaderTableXml(effectiveOptions));
  }

  for (let pIdx = 0; pIdx < donePages.length; pIdx++) {
    const page = donePages[pIdx];

    const figMap = new Map(page.figures.map((f) => [f.label, f]));
    const normalizedText = normalizeVietnamesePdfText(page.extractedText);
    const lines = normalizedText.split('\n');
    const spacingLine = Math.round((effectiveOptions.lineSpacing || 1.15) * 240);

    let i = 0;
    while (i < lines.length) {
      let trimmed = lines[i].trim();
      if (!trimmed) {
        i++;
        continue;
      }

      // Side-by-side figure wrap block [FIG_RIGHT:HINH_n] or [FIG_LEFT:HINH_n] ... [/FIG_WRAP]
      const figWrapMatch = trimmed.match(/^\[FIG_(RIGHT|LEFT):(HINH_\d+)\]$/i);
      if (figWrapMatch) {
        const side = figWrapMatch[1].toUpperCase();
        const figLabel = figWrapMatch[2];
        const fig = figMap.get(figLabel);
        const wrapLines: string[] = [];
        i++;
        while (i < lines.length) {
          const cur = lines[i].trim();
          if (cur === '[/FIG_WRAP]') {
            i++;
            break;
          }
          if (cur && cur !== `[[${figLabel}]]` && !cur.startsWith('[[HINH_AUTO:')) {
            wrapLines.push(cur);
          }
          i++;
        }

        const toJcXml = (al: LineAlignment) =>
          effectiveOptions.layoutMode === 'exam_standard'
            ? ''
            : al === 'center'
            ? '<w:jc w:val="center"/>'
            : al === 'right'
            ? '<w:jc w:val="right"/>'
            : '';

        const textCellParts: string[] = [];
        for (const wl of wrapLines) {
          const parsedWl = parseLineAlignment(wl);
          if (!parsedWl.cleaned) continue;
          const segs = tokenizeLineSegments(parsedWl.cleaned, effectiveOptions.colorizeLabels, effectiveOptions.preserveOriginalStyles);
          const runs = await renderSegmentsToRunsXml(segs, format, effectiveOptions, mediaAssets, oleAssets, counters);
          textCellParts.push(
            `<w:p><w:pPr>${toJcXml(parsedWl.align)}<w:spacing w:before="20" w:after="50" w:line="${spacingLine}" w:lineRule="auto"/></w:pPr>${runs}</w:p>`
          );
        }
        const textCellXml = textCellParts.length > 0 ? textCellParts.join('') : '<w:p/>';
        const imgCellXml = fig
          ? buildImageParagraphXml(fig, mediaAssets, counters, Math.min(70, effectiveOptions.imageScalePercent || 65))
          : '<w:p/>';

        const leftTc =
          side === 'LEFT'
            ? `<w:tc><w:tcPr><w:tcW w:w="3500" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${imgCellXml}</w:tc>`
            : `<w:tc><w:tcPr><w:tcW w:w="5860" w:type="dxa"/></w:tcPr>${textCellXml}</w:tc>`;
        const rightTc =
          side === 'LEFT'
            ? `<w:tc><w:tcPr><w:tcW w:w="5860" w:type="dxa"/></w:tcPr>${textCellXml}</w:tc>`
            : `<w:tc><w:tcPr><w:tcW w:w="3500" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${imgCellXml}</w:tc>`;

        bodyParts.push(`<w:tbl>
          <w:tblPr>
            <w:tblW w:w="9360" w:type="dxa"/>
            <w:tblBorders>
              <w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/>
              <w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/>
            </w:tblBorders>
          </w:tblPr>
          <w:tr>${leftTc}${rightTc}</w:tr>
        </w:tbl>`);
        continue;
      }

      // Preserve 2-column document block [COL_LEFT_START] ... [COL_RIGHT_START] ... [COL_END]
      if (trimmed === '[COL_LEFT_START]') {
        const leftLines: string[] = [];
        const rightLines: string[] = [];
        let inRight = false;
        i++;
        while (i < lines.length) {
          const cur = lines[i].trim();
          if (cur === '[COL_END]') {
            i++;
            break;
          }
          if (cur === '[COL_RIGHT_START]') {
            inRight = true;
            i++;
            continue;
          }
          if (cur) {
            if (inRight) rightLines.push(cur);
            else leftLines.push(cur);
          }
          i++;
        }

        const buildColParas = async (colLines: string[]) => {
          if (colLines.length === 0) return '<w:p/>';
          const out: string[] = [];
          for (const cl of colLines) {
            const parsedCl = parseLineAlignment(cl);
            if (!parsedCl.cleaned) continue;
            const colJc =
              effectiveOptions.layoutMode !== 'exam_standard'
                ? parsedCl.align === 'center'
                  ? '<w:jc w:val="center"/>'
                  : parsedCl.align === 'right'
                  ? '<w:jc w:val="right"/>'
                  : ''
                : '';
            const segs = tokenizeLineSegments(parsedCl.cleaned, effectiveOptions.colorizeLabels, effectiveOptions.preserveOriginalStyles);
            const runs = await renderSegmentsToRunsXml(
              segs,
              format,
              effectiveOptions,
              mediaAssets,
              oleAssets,
              counters
            );
            out.push(
              `<w:p><w:pPr>${colJc}<w:spacing w:before="20" w:after="50" w:line="${spacingLine}" w:lineRule="auto"/></w:pPr>${runs}</w:p>`
            );
          }
          return out.join('') || '<w:p/>';
        };

        const leftXml = await buildColParas(leftLines);
        const rightXml = await buildColParas(rightLines);
        bodyParts.push(`<w:tbl>
          <w:tblPr>
            <w:tblW w:w="9360" w:type="dxa"/>
            <w:tblBorders>
              <w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/>
              <w:right w:val="none"/><w:insideH w:val="none"/>${
                isExactOriginal ? '<w:insideV w:val="none"/>' : '<w:insideV w:val="single" w:sz="4" w:color="E2E8F0"/>'
              }
            </w:tblBorders>
          </w:tblPr>
          <w:tr>
            <w:tc><w:tcPr><w:tcW w:w="4680" w:type="dxa"/><w:tcMar><w:right w:w="180" w:type="dxa"/></w:tcMar></w:tcPr>${leftXml}</w:tc>
            <w:tc><w:tcPr><w:tcW w:w="4680" w:type="dxa"/><w:tcMar><w:left w:w="180" w:type="dxa"/></w:tcMar></w:tcPr>${rightXml}</w:tc>
          </w:tr>
        </w:tbl>`);
        continue;
      }

      // Preserve 2-column row [COLS2] left ||| right
      if (/^\[COLS2\]/i.test(trimmed)) {
        const payload = trimmed.replace(/^\[COLS2\]\s*/i, '');
        const [leftPart = '', rightPart = ''] = payload.split('|||').map((s) => parseLineAlignment(s.trim()).cleaned);
        if (effectiveOptions.layoutMode !== 'exam_standard') {
          const lRuns = await renderSegmentsToRunsXml(
            tokenizeLineSegments(leftPart, effectiveOptions.colorizeLabels, effectiveOptions.preserveOriginalStyles),
            format,
            effectiveOptions,
            mediaAssets,
            oleAssets,
            counters
          );
          const rRuns = await renderSegmentsToRunsXml(
            tokenizeLineSegments(rightPart, effectiveOptions.colorizeLabels, effectiveOptions.preserveOriginalStyles),
            format,
            effectiveOptions,
            mediaAssets,
            oleAssets,
            counters
          );
          bodyParts.push(`<w:tbl>
            <w:tblPr>
              <w:tblW w:w="9360" w:type="dxa"/>
              <w:tblBorders>
                <w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/>
                <w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/>
              </w:tblBorders>
            </w:tblPr>
            <w:tr>
              <w:tc><w:tcPr><w:tcW w:w="4680" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:line="${spacingLine}" w:lineRule="auto"/></w:pPr>${lRuns}</w:p></w:tc>
              <w:tc><w:tcPr><w:tcW w:w="4680" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="right"/><w:spacing w:line="${spacingLine}" w:lineRule="auto"/></w:pPr>${rRuns}</w:p></w:tc>
            </w:tr>
          </w:tbl>`);
          i++;
          continue;
        }
        trimmed = [leftPart, rightPart].filter(Boolean).join(' — ');
      }

      const parsedAlign = parseLineAlignment(trimmed);
      trimmed = parsedAlign.cleaned;
      const jcAlign =
        effectiveOptions.layoutMode !== 'exam_standard'
          ? parsedAlign.align === 'center'
            ? '<w:jc w:val="center"/>'
            : parsedAlign.align === 'right'
            ? '<w:jc w:val="right"/>'
            : ''
          : '';
      if (!trimmed) {
        i++;
        continue;
      }

      // Figure placeholder [[HINH_n]]
      const figMatch = trimmed.match(/^\[\[(HINH_\d+)\]\]$/);
      if (figMatch) {
        const fig = figMap.get(figMatch[1]);
        if (fig) {
          bodyParts.push(
            buildImageParagraphXml(fig, mediaAssets, counters, effectiveOptions.imageScalePercent)
          );
        } else {
          const rPr = buildRunProps(effectiveOptions.fontFamily, effectiveOptions.fontSize, {
            italic: true,
            colorHex: 'DC2626',
          });
          bodyParts.push(`<w:p><w:r>${rPr}<w:t>${escapeXml(trimmed)}</w:t></w:r></w:p>`);
        }
        i++;
        continue;
      }

      // Auto-tab 4/2/1 columns for consecutive A. B. C. D. options
      if (
        effectiveOptions.autoTabOptions &&
        i + 3 < lines.length &&
        /^(?:<u>)?A\.(?:<\/u>)?\s+/.test(lines[i].trim()) &&
        /^(?:<u>)?B\.(?:<\/u>)?\s+/.test(lines[i + 1].trim()) &&
        /^(?:<u>)?C\.(?:<\/u>)?\s+/.test(lines[i + 2].trim()) &&
        /^(?:<u>)?D\.(?:<\/u>)?\s+/.test(lines[i + 3].trim())
      ) {
        const optLines = [lines[i].trim(), lines[i + 1].trim(), lines[i + 2].trim(), lines[i + 3].trim()];
        const maxLen = Math.max(...optLines.map(visibleLengthWithoutLatex));

        if (maxLen <= 16) {
          // 4 columns on 1 line using Word tab stops
          const segsA = tokenizeLineSegments(optLines[0], effectiveOptions.colorizeLabels, effectiveOptions.preserveOriginalStyles);
          const segsB = tokenizeLineSegments(optLines[1], effectiveOptions.colorizeLabels, effectiveOptions.preserveOriginalStyles);
          const segsC = tokenizeLineSegments(optLines[2], effectiveOptions.colorizeLabels, effectiveOptions.preserveOriginalStyles);
          const segsD = tokenizeLineSegments(optLines[3], effectiveOptions.colorizeLabels, effectiveOptions.preserveOriginalStyles);
          const rA = await renderSegmentsToRunsXml(segsA, format, effectiveOptions, mediaAssets, oleAssets, counters);
          const rB = await renderSegmentsToRunsXml(segsB, format, effectiveOptions, mediaAssets, oleAssets, counters);
          const rC = await renderSegmentsToRunsXml(segsC, format, effectiveOptions, mediaAssets, oleAssets, counters);
          const rD = await renderSegmentsToRunsXml(segsD, format, effectiveOptions, mediaAssets, oleAssets, counters);
          bodyParts.push(`<w:p>
            <w:pPr>
              <w:spacing w:before="40" w:after="80"/>
              <w:tabs>
                <w:tab w:val="left" w:pos="2340"/>
                <w:tab w:val="left" w:pos="4680"/>
                <w:tab w:val="left" w:pos="7020"/>
              </w:tabs>
            </w:pPr>
            ${rA}<w:r><w:tab/></w:r>${rB}<w:r><w:tab/></w:r>${rC}<w:r><w:tab/></w:r>${rD}
          </w:p>`);
          i += 4;
          continue;
        } else if (maxLen <= 34) {
          // 2 columns on 2 rows
          for (let row = 0; row < 2; row++) {
            const s1 = tokenizeLineSegments(optLines[row * 2], effectiveOptions.colorizeLabels, effectiveOptions.preserveOriginalStyles);
            const s2 = tokenizeLineSegments(optLines[row * 2 + 1], effectiveOptions.colorizeLabels, effectiveOptions.preserveOriginalStyles);
            const r1 = await renderSegmentsToRunsXml(s1, format, effectiveOptions, mediaAssets, oleAssets, counters);
            const r2 = await renderSegmentsToRunsXml(s2, format, effectiveOptions, mediaAssets, oleAssets, counters);
            bodyParts.push(`<w:p>
              <w:pPr>
                <w:spacing w:before="30" w:after="50"/>
                <w:tabs><w:tab w:val="left" w:pos="4680"/></w:tabs>
              </w:pPr>
              ${r1}<w:r><w:tab/></w:r>${r2}
            </w:p>`);
          }
          i += 4;
          continue;
        }
      }

      // 3-column True/False table for consecutive a) b) c) d)
      if (
        effectiveOptions.trueFalseTable &&
        i + 3 < lines.length &&
        /^a\)\s+/.test(lines[i].trim()) &&
        /^b\)\s+/.test(lines[i + 1].trim()) &&
        /^c\)\s+/.test(lines[i + 2].trim()) &&
        /^d\)\s+/.test(lines[i + 3].trim())
      ) {
        const subLines = [lines[i].trim(), lines[i + 1].trim(), lines[i + 2].trim(), lines[i + 3].trim()];
        const hdrPr = buildRunProps(effectiveOptions.fontFamily, effectiveOptions.fontSize, { bold: true });
        let rowsXml = `<w:tr>
          <w:tc><w:tcPr><w:tcW w:w="7160" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/></w:tcPr><w:p><w:r>${hdrPr}<w:t>Phát biểu</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="1100" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r>${hdrPr}<w:t>Đúng</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="1100" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r>${hdrPr}<w:t>Sai</w:t></w:r></w:p></w:tc>
        </w:tr>`;

        for (const sl of subLines) {
          const segs = tokenizeLineSegments(sl, effectiveOptions.colorizeLabels, effectiveOptions.preserveOriginalStyles);
          const runs = await renderSegmentsToRunsXml(segs, format, effectiveOptions, mediaAssets, oleAssets, counters);
          rowsXml += `<w:tr>
            <w:tc><w:tcPr><w:tcW w:w="7160" w:type="dxa"/></w:tcPr><w:p>${runs}</w:p></w:tc>
            <w:tc><w:tcPr><w:tcW w:w="1100" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr></w:p></w:tc>
            <w:tc><w:tcPr><w:tcW w:w="1100" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr></w:p></w:tc>
          </w:tr>`;
        }

        bodyParts.push(`<w:tbl>
          <w:tblPr>
            <w:tblW w:w="9360" w:type="dxa"/>
            <w:tblBorders>
              <w:top w:val="single" w:sz="4" w:color="94A3B8"/>
              <w:left w:val="single" w:sz="4" w:color="94A3B8"/>
              <w:bottom w:val="single" w:sz="4" w:color="94A3B8"/>
              <w:right w:val="single" w:sz="4" w:color="94A3B8"/>
              <w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/>
              <w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/>
            </w:tblBorders>
          </w:tblPr>
          ${rowsXml}
        </w:tbl>
        <w:p><w:pPr><w:spacing w:after="60"/></w:pPr></w:p>`);
        i += 4;
        continue;
      }

      // Standard paragraph line (may contain inline [[HINH_n]] or math)
      const segs = tokenizeLineSegments(trimmed, effectiveOptions.colorizeLabels, effectiveOptions.preserveOriginalStyles);
      const runs = await renderSegmentsToRunsXml(segs, format, effectiveOptions, mediaAssets, oleAssets, counters);
      const isQuestionStart = /^(?:Câu|Bài)\s+\d+/i.test(trimmed);
      bodyParts.push(
        `<w:p><w:pPr>${jcAlign}<w:spacing w:before="${isQuestionStart ? 100 : 30}" w:after="60" w:line="${spacingLine}" w:lineRule="auto"/></w:pPr>${runs}</w:p>`
      );
      i++;
    }

    if (effectiveOptions.pageBreakPerPdfPage && pIdx < donePages.length - 1) {
      bodyParts.push(`<w:p><w:r><w:br w:type="page"/></w:r></w:p>`);
    }
  }

  const zip = new JSZip();

  // [Content_Types].xml
  const hasPng = mediaAssets.length > 0;
  const hasBin = oleAssets.length > 0;
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${hasPng ? '<Default Extension="png" ContentType="image/png"/>' : ''}
  ${hasBin ? '<Default Extension="bin" ContentType="application/vnd.openxmlformats-officedocument.oleObject"/>' : ''}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  ${options.pageNumberFooter ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}
</Types>`
  );

  // _rels/.rels
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );

  // word/_rels/document.xml.rels
  const rels: string[] = [
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
  ];
  if (options.pageNumberFooter) {
    rels.push(
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>`
    );
  }
  for (const m of mediaAssets) {
    rels.push(
      `<Relationship Id="${m.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.target}"/>`
    );
    zip.file(`word/${m.target}`, m.bytes);
  }
  for (const o of oleAssets) {
    rels.push(
      `<Relationship Id="${o.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject" Target="${o.target}"/>`
    );
    zip.file(`word/${o.target}`, o.bytes);
  }

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${rels.join('\n  ')}
</Relationships>`
  );

  // word/styles.xml
  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="${escapeXml(options.fontFamily)}" w:hAnsi="${escapeXml(options.fontFamily)}" w:cs="${escapeXml(options.fontFamily)}"/>
        <w:sz w:val="${options.fontSize * 2}"/>
        <w:szCs w:val="${options.fontSize * 2}"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
</w:styles>`
  );

  // word/footer1.xml
  if (options.pageNumberFooter) {
    const fRPr = buildRunProps(options.fontFamily, 10, { colorHex: '64748B' });
    zip.file(
      'word/footer1.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p>
    <w:pPr><w:jc w:val="center"/></w:pPr>
    <w:r>${fRPr}<w:t xml:space="preserve">Trang </w:t></w:r>
    <w:r><w:fldChar w:fldCharType="begin"/></w:r>
    <w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>
    <w:r><w:fldChar w:fldCharType="separate"/></w:r>
    <w:r>${fRPr}<w:t>1</w:t></w:r>
    <w:r><w:fldChar w:fldCharType="end"/></w:r>
    <w:r>${fRPr}<w:t xml:space="preserve"> / </w:t></w:r>
    <w:r><w:fldChar w:fldCharType="begin"/></w:r>
    <w:r><w:instrText xml:space="preserve"> NUMPAGES </w:instrText></w:r>
    <w:r><w:fldChar w:fldCharType="separate"/></w:r>
    <w:r>${fRPr}<w:t>1</w:t></w:r>
    <w:r><w:fldChar w:fldCharType="end"/></w:r>
  </w:p>
</w:ftr>`
    );
  }

  // word/document.xml
  const pgW = options.pageSize === 'Letter' ? 12240 : 11906;
  const pgH = options.pageSize === 'Letter' ? 15840 : 16838;
  const marginTB = options.marginPreset === 'narrow' ? 720 : options.marginPreset === 'wide' ? 1440 : 1134;
  const marginLR = options.marginPreset === 'narrow' ? 720 : options.marginPreset === 'wide' ? 1440 : 1280;
  const sectPr = `<w:sectPr>
    ${options.pageNumberFooter ? '<w:footerReference w:type="default" r:id="rId1"/>' : ''}
    <w:pgSz w:w="${pgW}" w:h="${pgH}"/>
    <w:pgMar w:top="${marginTB}" w:right="${marginLR}" w:bottom="${marginTB}" w:left="${marginLR}" w:header="708" w:footer="708" w:gutter="0"/>
  </w:sectPr>`;

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document
  xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
  xmlns:v="urn:schemas-microsoft-com:vml"
  xmlns:o="urn:schemas-microsoft-com:office:office">
  <w:body>
    ${bodyParts.join('\n    ')}
    ${sectPr}
  </w:body>
</w:document>`
  );

  return zip.generateAsync({ type: 'blob' });
}
