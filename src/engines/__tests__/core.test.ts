import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { generateSingleDocxBlob, latexToOmml } from '../docxExporter';
import { repairLatexExpression, validateKatexFormula } from '../formulaRepair';
import { recognizePageWithGeminiPool, resolveGeminiApiModel } from '../geminiEngine';
import { stripSolutionsIfNeeded, wrapInlineMathTokens } from '../pdfEngine';
import { isWatermarkTextItem } from '../pdfCleaner';
import { exportPagesToPdfBytes } from '../pdfManipulator';
import { auditRecognizedPages } from '../qaAuditor';
import {
  buildInitialSlideScript,
  exportLatexZipBlob,
  exportMarkdownZipBlob,
  generateOfflineRevealHtml,
  parseSlideScript,
} from '../slideAndZipExporter';
import { normalizeVietnamesePdfText } from '../vietnamesePdfNormalizer';
import { renderInlineHtml } from '../../components/MathTextRenderer';
import { parseLineAlignment, sanitizeExtractedRichText } from '../alignmentTags';
import {
  activateLicenseWithGoogleSheet,
  buildKeysCsvContent,
  checkForAppUpdate,
  compareSemver,
  computeTrialStatus,
  enforceLocalLicenseExpiry,
  evaluateCsvRecordForDevice,
  generateLicenseBatch,
  loadLocalTrialAnchor,
  normalizeGoogleSheetCsvUrl,
  parseGoogleSheetKeyRecords,
} from '../licenseEngine';
import type { PageItem, WordExportOptions } from '../../types';

const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const DEFAULT_WORD_OPTS: WordExportOptions = {
  fontFamily: 'Times New Roman',
  fontSize: 12,
  pageSize: 'A4',
  marginPreset: 'normal',
  lineSpacing: 1.15,
  layoutMode: 'preserve_layout',
  imageScalePercent: 80,
  preserveOriginalStyles: true,
  colorizeLabels: true,
  autoTabOptions: true,
  trueFalseTable: true,
  examHeaderBox: true,
  pageNumberFooter: true,
  pageBreakPerPdfPage: true,
};

function makeSamplePage(): PageItem {
  return {
    id: 'p1',
    pageNumber: 1,
    name: 'Test.pdf - Trang 1',
    width: 1240,
    height: 1754,
    previewDataUrl: SAMPLE_PNG_DATA_URL,
    originalDataUrl: SAMPLE_PNG_DATA_URL,
    isBlank: false,
    selected: true,
    status: 'done',
    hasTextLayer: true,
    rotation: 0,
    cropBox: null,
    annotations: [],
    figures: [
      {
        id: 'f1',
        label: 'HINH_1',
        x: 0.1,
        y: 0.2,
        w: 0.3,
        h: 0.2,
        dataUrl: SAMPLE_PNG_DATA_URL,
        pageNumber: 1,
        source: 'auto',
        pixelWidth: 300,
        pixelHeight: 200,
      },
    ],
    extractedText: `[COLS2] SỞ GD&ĐT TP.HCM ||| ĐỀ THI THỬ TOÁN 12
[CENTER] Thời gian: 90 phút

Câu 1. Tính $I = \\int_0^1 \\frac{2x+1}{x^2+x+1} dx$.
[[HINH_1]]
A. $1$.
<u>B.</u> $3$.
C. $4$.
D. $5$.

Câu 2. Cho mệnh đề đúng sai:
a) $1 + 1 = 2$.
b) $2 + 2 = 5$.
c) $\\vec{n} = (1; 2; 3)$.
d) $\\sqrt{9} = 3$.`,
    sourceType: 'pdf',
  };
}

describe('BHT pdf to word Core Engines', () => {
  it('normalizes Vietnamese TCVN3, VNI, NFD, and Symbol/PUA math glyphs cleanly', () => {
    const tcvn = normalizeVietnamesePdfText('Céng hßa x· héi chñ nghÜa ViÖt Nam', '.VnTime');
    expect(tcvn).toBe('Cộng hòa xã hội chủ nghĩa Việt Nam');

    const nfd = 'Toa\u0301n ho\u0323c';
    expect(normalizeVietnamesePdfText(nfd)).toBe('Toán học');

    const pua = normalizeVietnamesePdfText('cos(\uf077t + \uf06a) \uf0b1 \uf044');
    expect(pua).toBe('cos(ωt + φ) ± Δ');

    const sym = normalizeVietnamesePdfText('w p D', 'Symbol');
    expect(sym).toBe('ω π Δ');

    const wrapped = wrapInlineMathTokens('Phương trình x^{2} + v_{Max}^{2}/\\omega^{2} = A^{2}.');
    expect(wrapped).toBe('Phương trình $x^{2} + v_{Max}^{2}/\\omega^{2} = A^{2}$.');
  });

  it('repairs LaTeX syntax errors and converts to valid Word OMML XML', () => {
    const repaired = repairLatexExpression('\\frac 1 2 + \\vec x + \\sqrt{a');
    expect(repaired).toBe('\\frac{1}{2} + \\vec{x} + \\sqrt{a}');
    expect(validateKatexFormula(repaired).valid).toBe(true);

    const omml = latexToOmml('\\frac{a^2 + \\sqrt{b}}{x + 1}');
    expect(omml).toBeTruthy();
    expect(omml).toContain('oMath');
    expect(omml).toContain('m:f');
    expect(omml).toContain('m:rad');
  });

  it('audits questions, classifies types, and flags unbalanced dollars', () => {
    const goodPage = makeSamplePage();
    const brokenPage: PageItem = {
      ...makeSamplePage(),
      id: 'p2',
      pageNumber: 2,
      extractedText: `Câu 4. Phương trình $x^2 + 1 = 0 có nghiệm không?
A. Có.
B. Không.`,
    };

    const summary = auditRecognizedPages([goodPage, brokenPage], {});
    expect(summary.questions.length).toBe(3);
    expect(summary.questions[0].type).toBe('mcq');
    expect(summary.questions[0].confidence).toBe(100);
    expect(summary.questions[1].type).toBe('true_false');
    expect(summary.questions[1].confidence).toBe(100);
    expect(summary.questions[2].confidence).toBeLessThan(70);
  });

  it('strips solutions cleanly when keepSolutions is false', () => {
    const input = `Câu 1. Đề bài
A. 1
B. 2
Lời giải
Ta có 1 + 1 = 2.
Câu 2. Tiếp theo`;
    const stripped = stripSolutionsIfNeeded(input, false);
    expect(stripped).toContain('Câu 1. Đề bài');
    expect(stripped).toContain('Câu 2. Tiếp theo');
    expect(stripped).not.toContain('Ta có 1 + 1 = 2.');
  });

  it('generates valid DOCX archive preserving 2-column layout, center align, OMML, tables, and PNG', async () => {
    const page = makeSamplePage();
    const blob = await generateSingleDocxBlob([page], 'equation', DEFAULT_WORD_OPTS);
    const buf = await blob.arrayBuffer();
    const zip = await JSZip.loadAsync(buf);

    const docXml = await zip.file('word/document.xml')?.async('string');
    const footerXml = await zip.file('word/footer1.xml')?.async('string');
    const mediaFiles = Object.keys(zip.files).filter(
      (k) => k.startsWith('word/media/') && !zip.files[k].dir
    );

    expect(docXml).toBeTruthy();
    expect(docXml).toContain('SỞ GD&amp;ĐT TP.HCM');
    expect(docXml).toContain('ĐỀ THI THỬ TOÁN 12');
    expect(docXml).toContain('<w:jc w:val="center"/>');
    expect(docXml).toContain('<m:oMath');
    expect(docXml).toContain('<w:tbl>');
    expect(docXml).toContain('<w:tabs>');
    expect(docXml).toContain('<w:u w:val="single"/>');
    expect(footerXml).toContain('NUMPAGES');
    expect(mediaFiles.length).toBe(1);
  });

  it('merges, rotates, crops, and exports valid binary PDF via pdf-lib', async () => {
    const docA = await PDFDocument.create();
    docA.addPage([595, 842]);
    docA.addPage([595, 842]);
    const bytesA = await docA.save();

    const docB = await PDFDocument.create();
    docB.addPage([595, 842]);
    const bytesB = await docB.save();

    const docsMap = new Map<string, ArrayBuffer>([
      ['docA', new Uint8Array(bytesA).buffer],
      ['docB', new Uint8Array(bytesB).buffer],
    ]);

    const pages: PageItem[] = [
      { ...makeSamplePage(), id: 'm1', sourceType: 'pdf', sourceDocId: 'docA', sourcePageIndex: 1, rotation: 90 },
      { ...makeSamplePage(), id: 'm2', sourceType: 'pdf', sourceDocId: 'docB', sourcePageIndex: 0, cropBox: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } },
      { ...makeSamplePage(), id: 'm3', sourceType: 'blank' },
    ];

    const outBytes = await exportPagesToPdfBytes(pages, docsMap);
    const outDoc = await PDFDocument.load(outBytes);
    expect(outDoc.getPageCount()).toBe(3);
    expect(outDoc.getPage(0).getRotation().angle).toBe(90);
    expect(outDoc.getPage(1).getCropBox().width).toBeCloseTo(595 * 0.8, 0);
  });

  it('generates Slide script, Reveal HTML, Markdown ZIP, and XeLaTeX ZIP', async () => {
    const page = makeSamplePage();
    const script = buildInitialSlideScript([page]);
    expect(script).toContain('---slide---');

    const parsed = parseSlideScript(script, [page], true);
    expect(parsed.length).toBe(3);

    const html = generateOfflineRevealHtml(script, [page], 'deep_sea', false);
    expect(html).toContain('BHT pdf to word');

    const mdZip = await JSZip.loadAsync(await (await exportMarkdownZipBlob([page])).arrayBuffer());
    const md = await mdZip.file('de_thi.md')?.async('string');
    expect(md).toContain('![HINH_1](images/trang_1_HINH_1.png)');

    const texZip = await JSZip.loadAsync(await (await exportLatexZipBlob([page])).arrayBuffer());
    const tex = await texZip.file('de_thi_xelatex.tex')?.async('string');
    expect(tex).toContain('\\setdefaultlanguage{vietnamese}');
  });

  it('preserves 2-column blocks and exports editable Word (not full-page image) in exact_page_image mode', async () => {
    const colPage: PageItem = {
      ...makeSamplePage(),
      extractedText: `<span style="color:#DC2626;font-size:15pt">Tiêu đề gốc</span>
[COL_LEFT_START]
Chương I. DAO ĐỘNG CƠ
$T = \\frac{2\\pi}{\\omega}$
[COL_RIGHT_START]
Biên độ $A$ luôn dương.
$v_{Max} = \\omega A$
[COL_END]`,
      figures: [],
    };
    const blob = await generateSingleDocxBlob([colPage], 'equation', DEFAULT_WORD_OPTS);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const docXml = await zip.file('word/document.xml')?.async('string');
    expect(docXml).toContain('Chương I. DAO ĐỘNG CƠ');
    expect(docXml).toContain('Biên độ');
    expect(docXml).toContain('<w:tcW w:w="4680"');
    expect(docXml).toContain('<m:f>');

    const exactBlob = await generateSingleDocxBlob([colPage], 'equation', {
      ...DEFAULT_WORD_OPTS,
      layoutMode: 'exact_page_image',
      preserveOriginalStyles: false,
      colorizeLabels: true,
    });
    const exactZip = await JSZip.loadAsync(await exactBlob.arrayBuffer());
    const exactXml = await exactZip.file('word/document.xml')?.async('string');
    const media = Object.keys(exactZip.files).filter(
      (k) => k.startsWith('word/media/') && !exactZip.files[k].dir
    );
    expect(media.length).toBe(0);
    expect(exactXml).toContain('Chương I. DAO ĐỘNG CƠ');
    expect(exactXml).toContain('<m:f>');
    expect(exactXml).toContain('<w:color w:val="DC2626"/>');
    expect(exactXml).toContain('<w:sz w:val="30"/>');
  });

  it('preserves original font colors, font sizes, and side-by-side figure placement in DOCX', async () => {
    const styledPage: PageItem = {
      ...makeSamplePage(),
      extractedText: `<span style="color:#DC2626;font-size:16pt"><b>TIÊU ĐỀ ĐỎ</b></span>
[FIG_RIGHT:HINH_1]
Nội dung bên trái hình vẽ
[/FIG_WRAP]`,
    };
    const blob = await generateSingleDocxBlob([styledPage], 'equation', DEFAULT_WORD_OPTS);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const docXml = await zip.file('word/document.xml')?.async('string');

    expect(docXml).toContain('<w:color w:val="DC2626"/>');
    expect(docXml).toContain('<w:sz w:val="32"/>'); // 16pt * 2 = 32 half-points
    expect(docXml).toContain('<w:b/>');
    expect(docXml).toContain('<w:tcW w:w="5860"');
    expect(docXml).toContain('<w:tcW w:w="3500"');
  });

  it('defaults to gemini-3.5-flash-lite and auto-fallbacks when a model is deprecated', async () => {
    expect(resolveGeminiApiModel('gemini-3.5-flash-lite', '')).toBe('gemini-3.5-flash-lite');
    expect(resolveGeminiApiModel('custom', '')).toBe('gemini-3.5-flash-lite');

    const origFetch = globalThis.fetch;
    // Mock canvas/Image trimming bypass not needed if we mock trimMarginsAndScale? Wait: Node lacks Image, so test resolve + mocked fetch via fixFormulaWithGemini!
    const { fixFormulaWithGemini } = await import('../geminiEngine');
    const mockFetch = vi.fn(async (url: RequestInfo | URL) => {
      const u = String(url);
      if (u.includes('gemini-2.5-flash:generateContent')) {
        return new Response(
          JSON.stringify({
            error: { message: 'This model models/gemini-2.5-flash is no longer available to new users.' },
          }),
          { status: 404 }
        );
      }
      if (u.includes('/v1beta/models?key=')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Câu 1. $x^2 = 1$' }] } }] }),
        { status: 200 }
      );
    });
    globalThis.fetch = mockFetch as typeof fetch;
    try {
      const fixed = await fixFormulaWithGemini(
        'Câu 1. $x^2 = 1',
        'Unbalanced $',
        [{ id: 'k1', key: 'AIzaTestKey123', status: 'untested' }],
        'gemini-2.5-flash'
      );
      expect(fixed).toBe('Câu 1. $x^2 = 1$');
      expect(mockFetch.mock.calls.some((c) => String(c[0]).includes('gemini-3.5-flash-lite'))).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
      void recognizePageWithGeminiPool;
    }
  });

  it('renders live Word preview differently according to selected formulaFormat', () => {
    const sample = 'Công thức $T = \\frac{2\\pi}{\\omega}$';

    const eqHtml = renderInlineHtml(sample, false, true, 'equation');
    expect(eqHtml).toContain('katex');
    expect(eqHtml).not.toContain('MT</sup>');
    expect(eqHtml).not.toContain('\\frac{2\\pi}{\\omega}</code>');

    const mtHtml = renderInlineHtml(sample, false, true, 'mathtype');
    expect(mtHtml).toContain('katex');
    expect(mtHtml).toContain('MT</sup>');

    const latexHtml = renderInlineHtml(sample, false, true, 'latex');
    expect(latexHtml).not.toContain('class="katex"');
    expect(latexHtml).toContain('$T = \\frac{2\\pi}{\\omega}$');

    const inlineCodeHtml = renderInlineHtml(sample, false, true, 'inline_code');
    expect(inlineCodeHtml).toContain('katex');
    expect(inlineCodeHtml).toContain('[$T = \\frac{2\\pi}{\\omega}$]');

    const bothHtml = renderInlineHtml(sample, false, true, 'both');
    expect(bothHtml).toContain('katex');
    expect(bothHtml).toContain('$T = \\frac{2\\pi}{\\omega}$');
    expect(bothHtml).toContain('border-blue-200');
  });

  it('strips [CENTER]/[RIGHT]/[LEFT] even without spaces or inside tags in DOCX and preview', async () => {
    const dirtyRaw = `\`\`\`html
[RIGHT]Trang 1
[CENTER]<strong>GIẢI NHANH VẬT LÝ</strong>
<span style="color:#DC2626">[CENTER]CASIO Fx-570ES</span>[/CENTER]
\`\`\``;
    const cleanedText = sanitizeExtractedRichText(dirtyRaw);
    expect(cleanedText).not.toContain('```');
    expect(cleanedText).not.toContain('[/CENTER]');
    expect(cleanedText).toContain('<b>GIẢI NHANH VẬT LÝ</b>');

    const aligned = parseLineAlignment('<span style="color:#DC2626">[CENTER]Tiêu đề đỏ</span>');
    expect(aligned.align).toBe('center');
    expect(aligned.cleaned).toBe('<span style="color:#DC2626">Tiêu đề đỏ</span>');

    const pageWithDirectives: PageItem = {
      ...makeSamplePage(),
      extractedText: `[RIGHT]Trang 1
[CENTER]GIẢI NHANH TRẮC NGHIỆM
<span style="color:#DC2626">[CENTER]CASIO Fx-570ES</span>
[FIG_RIGHT:HINH_1]
[RIGHT]Ghi chú cạnh hình
[/FIG_WRAP]
[COL_LEFT_START]
[CENTER]Cột trái căn giữa
[COL_RIGHT_START]
[RIGHT]Cột phải căn phải
[COL_END]`,
    };

    const blob = await generateSingleDocxBlob([pageWithDirectives], 'equation', DEFAULT_WORD_OPTS);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const docXml = (await zip.file('word/document.xml')?.async('string')) || '';

    expect(docXml).not.toContain('[CENTER]');
    expect(docXml).not.toContain('[RIGHT]');
    expect(docXml).toContain('<w:jc w:val="right"/>');
    expect(docXml).toContain('<w:jc w:val="center"/>');
    expect(docXml).toContain('Trang 1');
    expect(docXml).toContain('CASIO Fx-570ES');
    expect(docXml).toContain('Ghi chú cạnh hình');

    const htmlLine = renderInlineHtml('[RIGHT]Trang 1', false, true, 'equation');
    expect(htmlLine).toBe('Trang 1');
  });

  it('generates Google Sheet license keys, parses CSV, checks updates, and activates via mocked Apps Script', async () => {
    const batch = generateLicenseBatch({
      count: 3,
      prefix: 'BHT',
      tier: 'VIP',
      expiresAt: '2029-12-31',
      maxDevices: 2,
      note: 'Thay An',
    });
    expect(batch.length).toBe(3);
    expect(batch[0].key).toMatch(/^BHT-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    const csv = buildKeysCsvContent(batch);
    const parsed = parseGoogleSheetKeyRecords(csv);
    expect(parsed.length).toBe(3);
    expect(parsed[0].tier).toBe('VIP');

    const activeEval = evaluateCsvRecordForDevice(parsed[0], 'BHT-PC-AAA');
    expect(activeEval.status).toBe('active');

    const revokedEval = evaluateCsvRecordForDevice({ ...parsed[0], status: 'REVOKED' }, 'BHT-PC-AAA');
    expect(revokedEval.status).toBe('revoked');

    const expiredEval = evaluateCsvRecordForDevice({ ...parsed[0], expiresAt: '2020-01-01' }, 'BHT-PC-AAA');
    expect(expiredEval.status).toBe('expired');

    // Verify 10-column DanhSachKey format from Google Sheet screenshot
    const danhSachCsv = [
      'Mã Key,Tên khách hàng,SĐT / Email,Trạng thái,Số ngày (0=Vĩnh viễn),Ngày hết hạn,Mã máy (HWID),Ngày kích hoạt,Lần cuối kiểm tra,Ghi chú',
      'BHT-3P7D-UBAS-YKVF,admin,0912345678,HoatDong,1,23/12/2099 15:13:09,BHT-WIN-5000181D61FE,22/12/2026 15:13:09,22/12/2026 15:21:23,Gói 1 ngày',
      'BHT-LOCK-1111-2222,Khach A,,BiKhoa,0,Vĩnh viễn,,,,Khóa thử',
    ].join('\n');
    const dsRecords = parseGoogleSheetKeyRecords(danhSachCsv);
    expect(dsRecords.length).toBe(2);
    expect(dsRecords[0].tier).toBe('Gói 1 ngày');
    expect(dsRecords[0].note).toBe('admin');
    expect(evaluateCsvRecordForDevice(dsRecords[0], 'BHT-WIN-5000181D61FE').status).toBe('active');
    expect(evaluateCsvRecordForDevice(dsRecords[0], 'BHT-WIN-OTHER').status).toBe('invalid');
    expect(evaluateCsvRecordForDevice(dsRecords[1], 'BHT-WIN-5000181D61FE').status).toBe('revoked');

    expect(normalizeGoogleSheetCsvUrl('https://docs.google.com/spreadsheets/d/abc123XYZ/edit?gid=45#gid=45')).toBe(
      'https://docs.google.com/spreadsheets/d/abc123XYZ/export?format=csv&gid=45'
    );
    expect(compareSemver('3.2.0', '3.0.0')).toBe(1);
    expect(compareSemver('v3.0.0', '3.0.0')).toBe(0);

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const u = String(url);
      if (u.includes('action=version')) {
        return new Response(
          JSON.stringify({ latestVersion: '3.2.0', downloadUrl: 'https://example.com/setup.exe', releaseNotes: 'Mới nhất' }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ ok: true, status: 'active', tier: 'PRO', expiresAt: 'Vĩnh viễn', message: 'OK' }),
        { status: 200 }
      );
    }) as typeof fetch;

    try {
      const upd = await checkForAppUpdate({
        sheetUrl: 'https://script.google.com/macros/s/demo123/exec',
        updateUrl: '',
        adminSecret: '',
      });
      expect(upd.hasUpdate).toBe(true);
      expect(upd.latestVersion).toBe('3.2.0');

      const act = await activateLicenseWithGoogleSheet({
        key: batch[0].key,
        sheetUrl: 'https://script.google.com/macros/s/demo123/exec',
        deviceId: 'BHT-PC-TEST1',
      });
      expect(act.status).toBe('active');
      expect(act.tier).toBe('PRO');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('enforces 30-day trial expiration, anti-clock-rollback, and anti-tamper persistence', () => {
    const start = Date.UTC(2026, 0, 1, 0, 0, 0);
    const dayMs = 86_400_000;

    // Day 1: 30 days remaining
    const d1 = computeTrialStatus({
      deviceId: 'BHT-WIN-ABC123',
      firstRunAt: start,
      lastSeenAt: start,
      nowMs: start + 1000,
    });
    expect(d1.isExpired).toBe(false);
    expect(d1.daysRemaining).toBe(30);

    // Day 30 (29 full days elapsed): 1 day remaining
    const d29 = computeTrialStatus({
      deviceId: 'BHT-WIN-ABC123',
      firstRunAt: start,
      lastSeenAt: start + 29 * dayMs,
      nowMs: start + 29 * dayMs + 3600_000,
    });
    expect(d29.isExpired).toBe(false);
    expect(d29.daysRemaining).toBe(1);

    // Day 31: expired
    const d31 = computeTrialStatus({
      deviceId: 'BHT-WIN-ABC123',
      firstRunAt: start,
      lastSeenAt: start + 30 * dayMs,
      nowMs: start + 30 * dayMs + 1,
    });
    expect(d31.isExpired).toBe(true);
    expect(d31.daysRemaining).toBe(0);

    // Rolling system clock back cannot revive trial once lastSeenAt crossed 30 days
    const rollback = computeTrialStatus({
      deviceId: 'BHT-WIN-ABC123',
      firstRunAt: start,
      lastSeenAt: start + 31 * dayMs,
      nowMs: start + 5 * dayMs,
    });
    expect(rollback.isExpired).toBe(true);
    expect(rollback.daysRemaining).toBe(0);

    // Tampered flag immediately expires trial
    const tampered = computeTrialStatus({
      deviceId: 'BHT-WIN-ABC123',
      firstRunAt: start,
      lastSeenAt: start,
      nowMs: start + 1000,
      tampered: true,
    });
    expect(tampered.isExpired).toBe(true);
    expect(tampered.daysRemaining).toBe(0);

    const anchor = loadLocalTrialAnchor(start);
    expect(anchor.tampered).toBe(false);
    expect(anchor.firstRunAt).toBe(start);
  });

  it('detects diagonal, oversized, URL, and keyword watermarks while keeping normal text', () => {
    // Diagonal 45-degree watermark
    expect(isWatermarkTextItem('BẢN QUYỀN THẦY A', [0.7, 0.7, -0.7, 0.7, 100, 300], 24, 0.5)).toBe(
      true
    );
    // Giant overlay text in middle of page
    expect(isWatermarkTextItem('TAILIEUMOI', [1, 0, 0, 1, 100, 400], 42, 0.5)).toBe(true);
    // Promo URL
    expect(isWatermarkTextItem('https://tailieupro.com/vat-ly-12', [1, 0, 0, 1, 20, 50], 11, 0.05)).toBe(
      true
    );
    // Custom keyword match
    expect(
      isWatermarkTextItem('Tài liệu lưu hành nội bộ - Lớp 12A', [1, 0, 0, 1, 50, 500], 12, 0.5, 'lưu hành nội bộ, mật')
    ).toBe(true);
    // Normal upright exam text should NOT be flagged
    expect(isWatermarkTextItem('Câu 1. Một vật dao động điều hòa với chu kì T.', [1, 0, 0, 1, 40, 500], 12, 0.4)).toBe(
      false
    );
    // 90-degree short axis label should NOT be flagged as watermark
    expect(isWatermarkTextItem('x (cm)', [0, 1, -1, 0, 200, 400], 10, 0.5)).toBe(false);
  });

  it('automatically marks an expired 1-day license as expired after its expiresAt timestamp', () => {
    const activeLic = {
      key: 'BHT-9SU9-VCUU-8CLY',
      status: 'active' as const,
      tier: 'Gói 1 ngày',
      ownerName: 'admin',
      expiresAt: '24/12/2026 07:39:49',
      activatedAt: '23/12/2026 07:39:49',
      lastCheckedAt: '23/12/2026 07:39:49',
      deviceId: 'BHT-WIN-5000181D61FE',
      source: 'apps_script' as const,
    };

    const stillValid = enforceLocalLicenseExpiry(activeLic, new Date(2026, 11, 24, 7, 30, 0));
    expect(stillValid?.status).toBe('active');

    const expiredNextDay = enforceLocalLicenseExpiry(activeLic, new Date(2026, 11, 25, 6, 44, 23));
    expect(expiredNextDay?.status).toBe('expired');
    expect(expiredNextDay?.message).toContain('24/12/2026 07:39:49');
  });
});
