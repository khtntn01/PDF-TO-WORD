import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { FigureCrop, PageItem, ProviderMode, RecognitionOptions } from '../types';
import { repairLatexExpression } from './formulaRepair';
import { cropFigureFromDataUrl, detectBlankCanvas, detectFiguresHeuristic } from './imageTools';
import { isWatermarkTextItem } from './pdfCleaner';
import { normalizeVietnamesePdfText } from './vietnamesePdfNormalizer';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

interface PdfTextAtom {
  str: string;
  x: number;
  y: number; // top-down normalized 0..1
  w: number;
  h: number;
  fontSize: number;
  fontName: string;
  isFractionBuilt?: boolean;
}

interface HorizontalBar {
  x1: number;
  x2: number;
  y: number; // top-down normalized 0..1
}

const MATH_UNICODE_MAP: Record<string, string> = {
  'α': '\\alpha ',
  'β': '\\beta ',
  'γ': '\\gamma ',
  'δ': '\\delta ',
  'ε': '\\varepsilon ',
  'ζ': '\\zeta ',
  'η': '\\eta ',
  'θ': '\\theta ',
  'ϑ': '\\vartheta ',
  'λ': '\\lambda ',
  'μ': '\\mu ',
  'ν': '\\nu ',
  'π': '\\pi ',
  'ρ': '\\rho ',
  'σ': '\\sigma ',
  'τ': '\\tau ',
  'φ': '\\varphi ',
  'ω': '\\omega ',
  'Δ': '\\Delta ',
  '∆': '\\Delta ',
  'Φ': '\\Phi ',
  'Ψ': '\\Psi ',
  'Ω': '\\Omega ',
  'Ω': '\\Omega ',
  '∑': '\\sum ',
  '∏': '\\prod ',
  '∫': '\\int ',
  '√': '\\sqrt',
  '≤': '\\le ',
  '≥': '\\ge ',
  '≠': '\\ne ',
  '≈': '\\approx ',
  '∞': '\\infty ',
  '∈': '\\in ',
  '∉': '\\notin ',
  '⊂': '\\subset ',
  '∪': '\\cup ',
  '∩': '\\cap ',
  '∅': '\\emptyset ',
  '∀': '\\forall ',
  '∃': '\\exists ',
  '→': '\\to ',
  '←': '\\leftarrow ',
  '↔': '\\leftrightarrow ',
  '⇒': '\\Rightarrow ',
  '⇔': '\\Leftrightarrow ',
  '±': '\\pm ',
  '×': '\\times ',
  '÷': '\\div ',
  '⋅': '\\cdot ',
  '∙': '\\cdot ',
  '°': '^\\circ ',
  '△': '\\triangle ',
  '∠': '\\angle ',
  '⊥': '\\perp ',
  '∥': '\\parallel ',
};

const SUPERSCRIPT_DIGITS: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', 'ⁿ': 'n',
};

const SUBSCRIPT_DIGITS: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
};

function openPdfDocument(pdfBytes: ArrayBuffer) {
  const isBrowser = typeof window !== 'undefined';
  return pdfjsLib.getDocument({
    data: pdfBytes.slice(0),
    standardFontDataUrl: isBrowser ? '/pdfjs/standard_fonts/' : undefined,
    cMapUrl: isBrowser ? '/pdfjs/cmaps/' : undefined,
    cMapPacked: true,
    fontExtraProperties: true,
  }).promise;
}

function multiplyMatrix(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function normalizeMathCharacters(input: string): string {
  let out = '';
  for (const ch of input) {
    if (MATH_UNICODE_MAP[ch]) {
      out += MATH_UNICODE_MAP[ch];
    } else if (SUPERSCRIPT_DIGITS[ch]) {
      out += `^${SUPERSCRIPT_DIGITS[ch]}`;
    } else if (SUBSCRIPT_DIGITS[ch]) {
      out += `_${SUBSCRIPT_DIGITS[ch]}`;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Wraps inline math segments (including \frac{...}{...}, x^{2}, v_{Max}, \omega, \varphi)
 * into clean $...$ KaTeX expressions without corrupting surrounding Vietnamese prose.
 */
export function wrapInlineMathTokens(line: string): string {
  if (line.includes('$')) return line;

  const atom =
    '(?:\\\\frac\\{[^}]+\\}\\{[^}]+\\}|\\\\[A-Za-z]+|\\^\\{[^}]+\\}|_\\{[^}]+\\}|\\^[A-Za-z0-9]|_[A-Za-z0-9])';
  const mathTokenRe = new RegExp(
    `(?:[A-Za-z0-9()[\\]]+)?${atom}(?:[A-Za-z0-9()[\\]=+\\-*/.,;\\s]*(?:${atom}|[A-Za-z0-9()]))*`,
    'g'
  );

  let out = line.replace(mathTokenRe, (match) => {
    const trimmed = match.trim();
    if (!trimmed) return match;
    const punctMatch = trimmed.match(/^(.*?)([.,;:!?]+)$/);
    const core = punctMatch ? punctMatch[1].trim() : trimmed;
    const punct = punctMatch ? punctMatch[2] : '';
    if (!core) return match;
    if (/[\u00C0-\u1EF9]/.test(core)) return match;
    return `$${repairLatexExpression(core)}$${punct}`;
  });

  out = out.replace(/\$\s*([=+\-*/<>≤≥≠±]+)\s*\$/g, ' $1 ');
  out = out.replace(/\$\s+\$/g, ' ');
  return out;
}

export function stripSolutionsIfNeeded(text: string, keepSolutions: boolean): string {
  if (keepSolutions) return text;
  const lines = text.split('\n');
  const kept: string[] = [];
  let skipping = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(Lời giải|Hướng dẫn giải|Giải:|ĐÁP ÁN CHI TIẾT)/i.test(trimmed)) {
      skipping = true;
      continue;
    }
    if (/^(Câu\s+\d+|Bài\s+\d+|PHẦN\s+[IVX]+)/i.test(trimmed)) {
      skipping = false;
    }
    if (!skipping) {
      kept.push(line);
    }
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function resolveRealFontName(
  page: pdfjsLib.PDFPageProxy,
  fontId: string,
  styles: Record<string, { fontFamily?: string }>
): string {
  try {
    const obj = page.commonObjs.get(fontId) as { name?: string } | undefined;
    if (obj?.name) return obj.name;
  } catch {
    // ignore unresolved font
  }
  return styles?.[fontId]?.fontFamily || fontId;
}

export async function loadPdfDocumentPages(
  file: File,
  startPageNumber: number,
  sourceDocId: string,
  onProgress?: (current: number, total: number) => void
): Promise<{ pages: PageItem[]; pdfBytes: ArrayBuffer }> {
  const pdfBytes = await file.arrayBuffer();
  const pdfDoc = await openPdfDocument(pdfBytes);
  const total = pdfDoc.numPages;
  const pages: PageItem[] = [];

  for (let i = 1; i <= total; i++) {
    onProgress?.(i, total);
    const page = await pdfDoc.getPage(i);
    const baseViewport = page.getViewport({ scale: 1 });
    const targetScale = Math.min(3.2, Math.max(2.2, 2200 / Math.max(baseViewport.width, baseViewport.height)));
    const viewport = page.getViewport({ scale: targetScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;

    const isBlank = detectBlankCanvas(canvas);
    const previewDataUrl = canvas.toDataURL('image/png');

    await page.getOperatorList().catch(() => null);
    const textContent = await page.getTextContent();
    const styles = (textContent.styles || {}) as Record<string, { fontFamily?: string }>;
    const rawStr = textContent.items
      .map((item) => {
        if (!('str' in item)) return '';
        const fontId = 'fontName' in item && typeof item.fontName === 'string' ? item.fontName : '';
        const realFont = resolveRealFontName(page, fontId, styles);
        return normalizeVietnamesePdfText(item.str, realFont);
      })
      .join(' ')
      .trim();

    pages.push({
      id: `pdf-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      pageNumber: startPageNumber + i - 1,
      name: `${file.name} - Trang ${i}`,
      width: canvas.width,
      height: canvas.height,
      previewDataUrl,
      originalDataUrl: previewDataUrl,
      isBlank,
      selected: !isBlank,
      status: 'pending',
      hasTextLayer: rawStr.length > 12,
      rawPdfText: rawStr,
      figures: [],
      extractedText: '',
      sourceType: 'pdf',
      rotation: 0,
      cropBox: null,
      annotations: [],
      sourceDocId,
      sourcePageIndex: i - 1,
    });
  }

  return { pages, pdfBytes };
}

export async function detectPdfPageFigures(
  pdfBytes: ArrayBuffer | null,
  pdfPageIndex1Based: number,
  pageDataUrl: string,
  pageNumber: number
): Promise<FigureCrop[]> {
  const candidates: Array<{ x: number; y: number; w: number; h: number }> = [];

  if (pdfBytes) {
    try {
      const pdfDoc = await openPdfDocument(pdfBytes);
      if (pdfPageIndex1Based >= 1 && pdfPageIndex1Based <= pdfDoc.numPages) {
        const page = await pdfDoc.getPage(pdfPageIndex1Based);
        const vp = page.getViewport({ scale: 1 });
        const opList = await page.getOperatorList();

        let ctm = [1, 0, 0, 1, 0, 0];
        const stack: number[][] = [];

        for (let i = 0; i < opList.fnArray.length; i++) {
          const fn = opList.fnArray[i];
          const args = opList.argsArray[i];

          if (fn === pdfjsLib.OPS.save) {
            stack.push([...ctm]);
          } else if (fn === pdfjsLib.OPS.restore) {
            ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
          } else if (fn === pdfjsLib.OPS.transform && Array.isArray(args) && args.length >= 6) {
            ctm = multiplyMatrix(ctm, args as number[]);
          } else if (
            fn === pdfjsLib.OPS.paintImageXObject ||
            fn === pdfjsLib.OPS.paintInlineImageXObject
          ) {
            const corners = [
              [0, 0],
              [1, 0],
              [0, 1],
              [1, 1],
            ].map(([px, py]) => [
              ctm[0] * px + ctm[2] * py + ctm[4],
              ctm[1] * px + ctm[3] * py + ctm[5],
            ]);
            const xs = corners.map((c) => c[0]);
            const ys = corners.map((c) => c[1]);
            const minX = Math.min(...xs) / vp.width;
            const maxX = Math.max(...xs) / vp.width;
            const minY = 1 - Math.max(...ys) / vp.height;
            const maxY = 1 - Math.min(...ys) / vp.height;
            const w = maxX - minX;
            const h = maxY - minY;
            if (w >= 0.08 && h >= 0.08 && w <= 0.92 && h <= 0.8) {
              candidates.push({
                x: Math.max(0, minX),
                y: Math.max(0, minY),
                w: Math.min(1, w),
                h: Math.min(1, h),
              });
            }
          }
        }
      }
    } catch {
      // fallback
    }
  }

  if (candidates.length > 0) {
    const crops: FigureCrop[] = [];
    for (let i = 0; i < candidates.length; i++) {
      crops.push(
        await cropFigureFromDataUrl(
          pageDataUrl,
          candidates[i],
          pageNumber,
          `HINH_${i + 1}`,
          'auto'
        )
      );
    }
    return crops;
  }

  return detectFiguresHeuristic(pageDataUrl, pageNumber);
}

/**
 * Extracts thin horizontal vector bars (likely fraction bars) from PDF operator list.
 */
function extractHorizontalBars(
  opList: { fnArray: number[]; argsArray: unknown[] },
  vpWidth: number,
  vpHeight: number
): HorizontalBar[] {
  const bars: HorizontalBar[] = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    if (fn === pdfjsLib.OPS.save) {
      stack.push([...ctm]);
    } else if (fn === pdfjsLib.OPS.restore) {
      ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
    } else if (fn === pdfjsLib.OPS.transform && Array.isArray(args) && args.length >= 6) {
      ctm = multiplyMatrix(ctm, args as number[]);
    } else if (fn === pdfjsLib.OPS.constructPath && Array.isArray(args) && args.length >= 3) {
      const minMax = args[2] as ArrayLike<number> | null;
      if (minMax && minMax.length >= 4) {
        const p1x = ctm[0] * minMax[0] + ctm[2] * minMax[1] + ctm[4];
        const p1y = ctm[1] * minMax[0] + ctm[3] * minMax[1] + ctm[5];
        const p2x = ctm[0] * minMax[2] + ctm[2] * minMax[3] + ctm[4];
        const p2y = ctm[1] * minMax[2] + ctm[3] * minMax[3] + ctm[5];
        const minX = Math.min(p1x, p2x) / vpWidth;
        const maxX = Math.max(p1x, p2x) / vpWidth;
        const minY = 1 - Math.max(p1y, p2y) / vpHeight;
        const maxY = 1 - Math.min(p1y, p2y) / vpHeight;
        const bw = maxX - minX;
        const bh = maxY - minY;
        if (bh <= 0.004 && bw >= 0.008 && bw <= 0.18) {
          bars.push({ x1: minX, x2: maxX, y: (minY + maxY) / 2 });
        }
      }
    }
  }
  return bars;
}

/**
 * Merges numerator/denominator atom clusters stacked across horizontal fraction bars into \frac{num}{den}.
 */
function mergeStackedFractions(atoms: PdfTextAtom[], bars: HorizontalBar[]): PdfTextAtom[] {
  if (bars.length === 0 || atoms.length === 0) return atoms;
  const used = new Set<number>();
  const synthetic: PdfTextAtom[] = [];

  for (const bar of bars) {
    const numIndices: number[] = [];
    const denIndices: number[] = [];

    for (let i = 0; i < atoms.length; i++) {
      if (used.has(i)) continue;
      const a = atoms[i];
      const cx = a.x + a.w / 2;
      if (cx < bar.x1 - 0.008 || cx > bar.x2 + 0.008) continue;

      const dy = a.y - bar.y;
      if (dy >= -0.024 && dy <= -0.001) {
        numIndices.push(i);
      } else if (dy > 0.001 && dy <= 0.026) {
        denIndices.push(i);
      }
    }

    if (numIndices.length > 0 && denIndices.length > 0) {
      numIndices.sort((i, j) => atoms[i].x - atoms[j].x);
      denIndices.sort((i, j) => atoms[i].x - atoms[j].x);
      const numStr = numIndices.map((i) => normalizeMathCharacters(atoms[i].str)).join('').trim();
      const denStr = denIndices.map((i) => normalizeMathCharacters(atoms[i].str)).join('').trim();

      if (numStr && denStr && numStr.length <= 24 && denStr.length <= 24) {
        numIndices.forEach((i) => used.add(i));
        denIndices.forEach((i) => used.add(i));
        synthetic.push({
          str: `\\frac{${numStr}}{${denStr}}`,
          x: bar.x1,
          y: bar.y,
          w: bar.x2 - bar.x1,
          h: 0.025,
          fontSize: atoms[numIndices[0]].fontSize * 1.15,
          fontName: 'Fraction',
          isFractionBuilt: true,
        });
      }
    }
  }

  const remaining = atoms.filter((_, idx) => !used.has(idx));
  return [...remaining, ...synthetic];
}

function detectTwoColumnGutter(atoms: PdfTextAtom[]): number | null {
  const bodyAtoms = atoms.filter((a) => a.y >= 0.09 && a.y <= 0.92);
  if (bodyAtoms.length < 24) return null;

  let bestGutter: number | null = null;
  let bestCrossings = Infinity;

  for (let g = 0.44; g <= 0.56; g += 0.015) {
    let leftCount = 0;
    let rightCount = 0;
    let crossing = 0;
    for (const a of bodyAtoms) {
      const end = a.x + a.w;
      if (end <= g + 0.01) leftCount++;
      else if (a.x >= g - 0.01) rightCount++;
      else crossing++;
    }
    if (leftCount >= 10 && rightCount >= 10 && crossing < bodyAtoms.length * 0.07) {
      if (crossing < bestCrossings) {
        bestCrossings = crossing;
        bestGutter = g;
      }
    }
  }
  return bestGutter;
}

function reconstructRegionLines(
  regionAtoms: PdfTextAtom[],
  regionFigures: FigureCrop[],
  medianSize: number,
  mode: ProviderMode,
  preserveAlignment: boolean,
  allowTwoColSplit: boolean
): string[] {
  if (regionAtoms.length === 0 && regionFigures.length === 0) return [];
  const sorted = [...regionAtoms].sort((a, b) =>
    Math.abs(a.y - b.y) < 0.008 ? a.x - b.x : a.y - b.y
  );

  interface LineCluster {
    baselineY: number;
    items: PdfTextAtom[];
  }
  const lines: LineCluster[] = [];

  for (const atom of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(atom.y - last.baselineY) <= 0.012) {
      last.items.push(atom);
      if (atom.fontSize >= medianSize * 0.88) {
        last.baselineY = last.baselineY * 0.7 + atom.y * 0.3;
      }
    } else {
      lines.push({ baselineY: atom.y, items: [atom] });
    }
  }

  const sortedFigs = [...regionFigures].sort((a, b) => a.y - b.y);
  let nextFigIdx = 0;
  const out: string[] = [];

  for (const line of lines) {
    while (nextFigIdx < sortedFigs.length && sortedFigs[nextFigIdx].y < line.baselineY - 0.012) {
      out.push(`[[${sortedFigs[nextFigIdx].label}]]`);
      nextFigIdx++;
    }

    line.items.sort((a, b) => a.x - b.x);
    const minX = line.items[0].x;
    const maxEnd = Math.max(...line.items.map((it) => it.x + it.w));

    let splitGapIdx = -1;
    if (allowTwoColSplit) {
      for (let k = 1; k < line.items.length; k++) {
        const gap = line.items[k].x - (line.items[k - 1].x + line.items[k - 1].w);
        if (gap > 0.12 && !/^[A-D]\./.test(line.items[k].str.trim())) {
          splitGapIdx = k;
          break;
        }
      }
    }

    const renderAtomRun = (subItems: PdfTextAtom[]) => {
      let s = '';
      let prevEnd = -1;
      for (const item of subItems) {
        const gap = prevEnd >= 0 ? item.x - prevEnd : 0;
        if (gap > 0.025 && mode === 'offline' && /^[A-D]\./.test(item.str.trim())) {
          s += '\n';
        } else if (gap > 0.004 && s.length > 0 && !s.endsWith(' ') && !s.endsWith('\n')) {
          s += ' ';
        }
        if (item.isFractionBuilt) {
          s += item.str;
        } else {
          const normText = normalizeMathCharacters(item.str);
          const isSmall = item.fontSize < medianSize * 0.82;
          const dy = item.y - line.baselineY;
          if (isSmall && dy < -0.003 && normText.trim().length <= 14) {
            s += `^{${normText.trim()}}`;
          } else if (isSmall && dy > 0.0025 && normText.trim().length <= 14) {
            s += `_{${normText.trim()}}`;
          } else {
            s += normText;
          }
        }
        prevEnd = item.x + item.w;
      }
      return s.replace(/\s{3,}/g, ' ').trim();
    };

    if (preserveAlignment && splitGapIdx > 0) {
      const leftStr = wrapInlineMathTokens(renderAtomRun(line.items.slice(0, splitGapIdx)));
      const rightStr = wrapInlineMathTokens(renderAtomRun(line.items.slice(splitGapIdx)));
      if (leftStr && rightStr && !leftStr.includes('\n') && !rightStr.includes('\n')) {
        out.push(`[COLS2] ${leftStr} ||| ${rightStr}`);
        continue;
      }
    }

    const built = renderAtomRun(line.items);
    if (!built) continue;

    // Preserve distinct font size & bold/italic metadata for headings/distinct lines
    const avgFontSize =
      line.items.reduce((acc, it) => acc + it.fontSize, 0) / Math.max(1, line.items.length);
    const roundedPt = Math.round(avgFontSize);
    const allBold = line.items.every((it) => /bold|black|heavy/i.test(it.fontName));
    const sizeDiffers = Math.abs(avgFontSize - medianSize) >= 2.2 && roundedPt >= 9 && roundedPt <= 28;

    const wrapLineStyle = (txt: string) => {
      let res = txt;
      if (allBold && !/^(?:Câu|Bài|[A-D]\.|[a-d]\))/.test(res)) {
        res = `<b>${res}</b>`;
      }
      if (sizeDiffers) {
        res = `<span style="font-size:${roundedPt}pt">${res}</span>`;
      }
      return res;
    };

    for (const sub of built.split('\n')) {
      const s = sub.trim();
      if (!s) continue;
      const withMath = wrapLineStyle(mode === 'offline' ? wrapInlineMathTokens(s) : s);

      if (preserveAlignment && allowTwoColSplit && !/^(?:Câu|Bài|[A-D]\.|[a-d]\))/i.test(s)) {
        const lineWidth = maxEnd - minX;
        const center = (minX + maxEnd) / 2;
        if (lineWidth < 0.65 && Math.abs(center - 0.5) < 0.055) {
          out.push(`[CENTER] ${withMath}`);
          continue;
        }
        if (minX > 0.55 && maxEnd > 0.82) {
          out.push(`[RIGHT] ${withMath}`);
          continue;
        }
      }
      out.push(withMath);
    }
  }

  while (nextFigIdx < sortedFigs.length) {
    out.push(`[[${sortedFigs[nextFigIdx].label}]]`);
    nextFigIdx++;
  }
  return out;
}

/**
 * Reconstructs layout-preserved, column-aware, fraction-aware, Vietnamese-normalized text & math.
 */
export async function extract2dPdfPageStructuredText(
  pdfBytes: ArrayBuffer,
  pdfPageIndex1Based: number,
  figures: FigureCrop[],
  mode: ProviderMode,
  options: RecognitionOptions,
  preserveAlignment = true
): Promise<string> {
  const pdfDoc = await openPdfDocument(pdfBytes);
  const page = await pdfDoc.getPage(pdfPageIndex1Based);
  const vp = page.getViewport({ scale: 1 });
  const opList = await page.getOperatorList().catch(() => null);
  const textContent = await page.getTextContent();
  const styles = (textContent.styles || {}) as Record<string, { fontFamily?: string }>;

  let atoms: PdfTextAtom[] = [];
  const seenUrls = new Set<string>();

  for (const rawItem of textContent.items) {
    if (!('str' in rawItem)) continue;
    const fontId = 'fontName' in rawItem && typeof rawItem.fontName === 'string' ? rawItem.fontName : '';
    const realFont = resolveRealFontName(page, fontId, styles);
    const str = normalizeVietnamesePdfText(rawItem.str, realFont);
    if (!str || !str.trim()) continue;

    const tx = rawItem.transform;
    const fontSize = Math.hypot(tx[0], tx[1]) || rawItem.height || 11;
    const x = tx[4] / vp.width;
    const y = 1 - tx[5] / vp.height;
    const w = (rawItem.width || fontSize * str.length * 0.5) / vp.width;
    const h = (rawItem.height || fontSize) / vp.height;

    if (/^https?:\/\/\S+$/i.test(str.trim()) && y > 0.1 && y < 0.94) {
      const key = `${str.trim()}-${Math.round(y * 20)}`;
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      if (str.includes('tailieu') || str.includes('http://')) continue;
    }

    if (
      options.removeWatermark &&
      isWatermarkTextItem(str, tx, fontSize, y, options.watermarkKeywords)
    ) {
      continue;
    }

    atoms.push({ str, x, y, w, h, fontSize, fontName: realFont });
  }

  const headerCutoff = options.removeHeader
    ? Math.max(0.01, Math.min(0.35, (options.headerCutPercent || 8) / 100))
    : 0;
  const footerCutoff = options.removeFooter
    ? 1 - Math.max(0.01, Math.min(0.35, (options.footerCutPercent || 8) / 100))
    : 1;

  if (options.removeHeader || options.removeFooter) {
    atoms = atoms.filter((a) => a.y >= headerCutoff && a.y <= footerCutoff);
    figures = figures.filter((f) => {
      const cy = f.y + f.h * 0.5;
      return cy >= headerCutoff && cy <= footerCutoff;
    });
  }

  if (atoms.length === 0) return '';

  // Reconstruct stacked \frac{num}{den} using horizontal vector bars from PDF operator list
  if (opList && mode === 'offline') {
    const bars = extractHorizontalBars(opList, vp.width, vp.height);
    atoms = mergeStackedFractions(atoms, bars);
  }

  const sortedSizes = [...atoms].map((a) => a.fontSize).sort((a, b) => a - b);
  const medianSize = sortedSizes[Math.floor(sortedSizes.length * 0.5)] || 12;

  const gutter = detectTwoColumnGutter(atoms);
  let outputLines: string[] = [];

  if (gutter !== null) {
    const headerAtoms = atoms.filter((a) => a.y < 0.085);
    const footerAtoms = atoms.filter((a) => a.y > 0.925);
    const bodyAtoms = atoms.filter((a) => a.y >= 0.085 && a.y <= 0.925);

    const leftAtoms = bodyAtoms.filter((a) => a.x + a.w / 2 <= gutter);
    const rightAtoms = bodyAtoms.filter((a) => a.x + a.w / 2 > gutter);

    const headerFigs = figures.filter((f) => f.y < 0.085);
    const footerFigs = figures.filter((f) => f.y > 0.925);
    const bodyFigs = figures.filter((f) => f.y >= 0.085 && f.y <= 0.925);
    const leftFigs = bodyFigs.filter((f) => f.x + f.w / 2 <= gutter);
    const rightFigs = bodyFigs.filter((f) => f.x + f.w / 2 > gutter);

    outputLines.push(...reconstructRegionLines(headerAtoms, headerFigs, medianSize, mode, preserveAlignment, true));
    outputLines.push('[COL_LEFT_START]');
    outputLines.push(...reconstructRegionLines(leftAtoms, leftFigs, medianSize, mode, false, false));
    outputLines.push('[COL_RIGHT_START]');
    outputLines.push(...reconstructRegionLines(rightAtoms, rightFigs, medianSize, mode, false, false));
    outputLines.push('[COL_END]');
    outputLines.push(...reconstructRegionLines(footerAtoms, footerFigs, medianSize, mode, preserveAlignment, true));
  } else {
    outputLines = reconstructRegionLines(atoms, figures, medianSize, mode, preserveAlignment, true);
  }

  let joined = outputLines.join('\n');
  if (mode === 'offline') {
    joined = joined.replace(/([^\n])\n(Câu\s+\d+[.:])/g, '$1\n\n$2');
    joined = stripSolutionsIfNeeded(joined, options.keepSolutions);
  }
  return joined.trim().normalize('NFC');
}
