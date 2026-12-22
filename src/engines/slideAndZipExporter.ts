import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import type { FigureCrop, PageItem, SlideTheme } from '../types';

export function buildInitialSlideScript(pages: PageItem[]): string {
  const donePages = pages.filter((p) => p.status === 'done' && p.extractedText.trim());
  const fullText = donePages.map((p) => p.extractedText.trim()).join('\n\n');
  if (!fullText) return '';

  // Auto-split by Câu N. or PHẦN
  const blocks = fullText.split(/\n(?=(?:Câu|Bài)\s+\d+[.:]|PHẦN\s+[IVX]+)/gi);
  return blocks
    .map((b) => b.trim())
    .filter(Boolean)
    .join('\n\n---slide---\n\n');
}

function stripUnderlineOrAnswers(text: string, hideAnswers: boolean): string {
  let cleaned = text
    .replace(/<\/?(?:span|b|i)(?:\s+[^>]*)?>/gi, '')
    .replace(/\[(?:COL_LEFT_START|COL_RIGHT_START|COL_END|CENTER|RIGHT|\/FIG_WRAP)\]\s*/g, '')
    .replace(/\[COLS2\]\s*/g, '')
    .replace(/\[FIG_(?:RIGHT|LEFT):(HINH_\d+)\]/g, '[[$1]]');
  if (!hideAnswers) return cleaned;
  return cleaned.replace(/<u>([A-D]\.)<\/u>/g, '$1');
}

export function parseSlideScript(
  script: string,
  pages: PageItem[],
  hideAnswers: boolean
): Array<{
  title: string;
  bodyLines: string[];
  figures: FigureCrop[];
  sourcePageNumber?: number;
}> {
  const figMap = new Map<string, FigureCrop>();
  for (const p of pages) {
    for (const f of p.figures) {
      figMap.set(`${p.pageNumber}:${f.label}`, f);
      if (!figMap.has(f.label)) figMap.set(f.label, f);
    }
  }

  const rawSlides = script
    .split(/\n?---slide---\n?/gi)
    .map((s) => s.trim())
    .filter(Boolean);

  return rawSlides.map((raw, idx) => {
    const clean = stripUnderlineOrAnswers(raw, hideAnswers);
    const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean);
    const first = lines[0] || `Slide ${idx + 1}`;
    const figs: FigureCrop[] = [];
    const bodyLines: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const fm = l.match(/^\[\[(HINH_\d+)\]\]$/);
      if (fm) {
        const found = figMap.get(fm[1]);
        if (found) figs.push(found);
      } else if (i > 0 || !/^(Câu|Bài|PHẦN)/i.test(first)) {
        if (i === 0) continue;
        bodyLines.push(l);
      }
    }

    const qNumMatch = first.match(/(?:Câu|Bài)\s+(\d+)/i);
    let sourcePageNumber: number | undefined;
    if (qNumMatch) {
      const target = qNumMatch[0];
      const foundPage = pages.find((p) => p.extractedText.includes(target));
      sourcePageNumber = foundPage?.pageNumber;
    }

    return {
      title: /^(Câu|Bài|PHẦN)/i.test(first) ? first : `Trang trình chiếu ${idx + 1}`,
      bodyLines: /^(Câu|Bài|PHẦN)/i.test(first) ? bodyLines : lines,
      figures: figs,
      sourcePageNumber,
    };
  });
}

const THEME_PALETTES: Record<
  SlideTheme,
  { bg: string; accent: string; text: string; card: string; label: string }
> = {
  deep_sea: {
    bg: '#0f172a',
    accent: '#38bdf8',
    text: '#f8fafc',
    card: '#1e293b',
    label: 'Biển sâu',
  },
  emerald: {
    bg: '#064e3b',
    accent: '#34d399',
    text: '#ecfdf5',
    card: '#065f46',
    label: 'Xanh lá',
  },
  plum: {
    bg: '#3b0764',
    accent: '#e879f9',
    text: '#faf5ff',
    card: '#581c87',
    label: 'Tím mận',
  },
};

export function generateOfflineRevealHtml(
  script: string,
  pages: PageItem[],
  theme: SlideTheme,
  hideAnswers: boolean
): string {
  const slides = parseSlideScript(script, pages, hideAnswers);
  const pal = THEME_PALETTES[theme];

  const slidesJson = JSON.stringify(
    slides.map((s) => ({
      title: s.title,
      body: s.bodyLines,
      figures: s.figures.map((f) => f.dataUrl),
    }))
  );

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Trình chiếu Đề thi — BHT pdf to word</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" />
<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>
<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js"></script>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Segoe UI', system-ui, sans-serif; background: ${pal.bg}; color: ${pal.text}; height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
  header { padding: 14px 28px; display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.12); font-size: 15px; }
  .badge { background: ${pal.accent}; color: #0f172a; font-weight: 700; padding: 4px 12px; border-radius: 999px; }
  main { flex: 1; display: flex; align-items: center; justify-content: center; padding: 32px; overflow: auto; }
  .slide-card { width: min(1100px, 95vw); background: ${pal.card}; border: 1px solid rgba(255,255,255,0.14); border-radius: 20px; padding: 38px 44px; box-shadow: 0 24px 60px rgba(0,0,0,0.35); }
  h1 { margin: 0 0 20px; color: ${pal.accent}; font-size: 28px; line-height: 1.35; }
  .line { font-size: 22px; line-height: 1.6; margin: 10px 0; }
  .figs { display: flex; flex-wrap: wrap; gap: 16px; margin-top: 20px; justify-content: center; }
  .figs img { max-height: 280px; border-radius: 12px; background: #fff; padding: 8px; }
  footer { padding: 12px 28px; display: flex; justify-content: space-between; align-items: center; border-top: 1px solid rgba(255,255,255,0.12); }
  button { background: rgba(255,255,255,0.12); color: #fff; border: 1px solid rgba(255,255,255,0.2); padding: 8px 18px; border-radius: 10px; font-size: 15px; cursor: pointer; }
  button:hover { background: rgba(255,255,255,0.22); }
  u { text-decoration-color: #f87171; text-decoration-thickness: 3px; font-weight: 700; color: #fca5a5; }
</style>
</head>
<body>
<header>
  <div><strong>BHT pdf to word</strong> · Trình chiếu (${pal.label})</div>
  <div class="badge" id="counter">1 / 1</div>
</header>
<main>
  <div class="slide-card" id="stage"></div>
</main>
<footer>
  <div>Phím tắt: ← / → chuyển trang · F toàn màn hình</div>
  <div style="display:flex;gap:10px;">
    <button onclick="prev()">← Trước</button>
    <button onclick="next()">Tiếp →</button>
  </div>
</footer>
<script>
const SLIDES = ${slidesJson};
let idx = 0;
function render() {
  const s = SLIDES[idx] || { title: 'Trống', body: [], figures: [] };
  document.getElementById('counter').textContent = (idx + 1) + ' / ' + Math.max(1, SLIDES.length);
  const stage = document.getElementById('stage');
  stage.innerHTML = '<h1>' + s.title + '</h1>' +
    s.body.map(l => '<div class="line">' + l + '</div>').join('') +
    (s.figures.length ? '<div class="figs">' + s.figures.map(f => '<img src="' + f + '" />').join('') + '</div>' : '');
  if (window.renderMathInElement) {
    window.renderMathInElement(stage, { delimiters: [{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false}] });
  }
}
function prev() { if (idx > 0) { idx--; render(); } }
function next() { if (idx < SLIDES.length - 1) { idx++; render(); } }
window.addEventListener('keydown', e => {
  if (e.key === 'ArrowRight' || e.key === ' ') next();
  if (e.key === 'ArrowLeft') prev();
  if (e.key.toLowerCase() === 'f') document.documentElement.requestFullscreen?.();
});
window.addEventListener('DOMContentLoaded', render);
</script>
</body>
</html>`;
}

export async function exportSlidesToPptxBlob(
  script: string,
  pages: PageItem[],
  theme: SlideTheme,
  hideAnswers: boolean
): Promise<Blob> {
  const slides = parseSlideScript(script, pages, hideAnswers);
  const pal = THEME_PALETTES[theme];
  const pptx = new PptxGenJS();
  pptx.layout = 'WIDE';

  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    const slide = pptx.addSlide();
    slide.background = { color: pal.bg.replace('#', '') };

    slide.addText(s.title.replace(/<\/?u>/g, ''), {
      x: 0.6,
      y: 0.4,
      w: 12.1,
      h: 0.9,
      fontSize: 22,
      bold: true,
      color: pal.accent.replace('#', ''),
      fontFace: 'Segoe UI',
    });

    const hasFigs = s.figures.length > 0;
    const bodyText = s.bodyLines.map((l) => l.replace(/<\/?u>/g, '')).join('\n');

    slide.addText(bodyText, {
      x: 0.6,
      y: 1.4,
      w: hasFigs ? 7.3 : 12.1,
      h: 5.3,
      fontSize: 16,
      color: pal.text.replace('#', ''),
      valign: 'top',
      fontFace: 'Segoe UI',
    });

    if (hasFigs) {
      slide.addImage({
        data: s.figures[0].dataUrl,
        x: 8.2,
        y: 1.5,
        w: 4.4,
        h: 3.6,
        sizing: { type: 'contain', w: 4.4, h: 3.6 },
      });
    }

    slide.addText(`${i + 1} / ${slides.length}`, {
      x: 11.4,
      y: 7.0,
      w: 1.4,
      h: 0.35,
      fontSize: 11,
      color: '94A3B8',
      align: 'right',
    });
  }

  return (await pptx.write({ outputType: 'blob' })) as Blob;
}

function base64ToUint8(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

export async function exportMarkdownZipBlob(pages: PageItem[]): Promise<Blob> {
  const zip = new JSZip();
  const donePages = pages.filter((p) => p.status === 'done');
  const mdParts: string[] = [];

  for (const page of donePages) {
    let txt = page.extractedText;
    for (const fig of page.figures) {
      const fname = `images/trang_${page.pageNumber}_${fig.label}.png`;
      zip.file(fname, base64ToUint8(fig.dataUrl));
      txt = txt.replace(new RegExp(`\\[\\[${fig.label}\\]\\]`, 'g'), `![${fig.label}](${fname})`);
    }
    mdParts.push(`<!-- Trang ${page.pageNumber} -->\n${txt}`);
  }

  zip.file('de_thi.md', mdParts.join('\n\n---\n\n'));
  return zip.generateAsync({ type: 'blob' });
}

export async function exportLatexZipBlob(pages: PageItem[]): Promise<Blob> {
  const zip = new JSZip();
  const donePages = pages.filter((p) => p.status === 'done');
  const texParts: string[] = [];

  for (const page of donePages) {
    let txt = page.extractedText;
    for (const fig of page.figures) {
      const fname = `images/trang_${page.pageNumber}_${fig.label}.png`;
      zip.file(fname, base64ToUint8(fig.dataUrl));
      txt = txt.replace(
        new RegExp(`\\[\\[${fig.label}\\]\\]`, 'g'),
        `\n\\begin{center}\n  \\includegraphics[width=0.55\\textwidth]{${fname}}\n\\end{center}\n`
      );
    }
    txt = txt.replace(/<u>([\s\S]*?)<\/u>/g, '\\underline{\\textbf{$1}}');
    texParts.push(`% --- Trang ${page.pageNumber} ---\n${txt.replace(/\n/g, '\n\n')}`);
  }

  const preamble = `\\documentclass[12pt,a4paper]{article}
\\usepackage{fontspec}
\\usepackage{polyglossia}
\\setdefaultlanguage{vietnamese}
\\usepackage{amsmath,amssymb,graphicx}
\\usepackage[margin=2cm]{geometry}
\\begin{document}

${texParts.join('\n\n\\newpage\n\n')}

\\end{document}
`;
  zip.file('de_thi_xelatex.tex', preamble);
  return zip.generateAsync({ type: 'blob' });
}

export async function exportFiguresOnlyZipBlob(pages: PageItem[]): Promise<Blob> {
  const zip = new JSZip();
  for (const page of pages) {
    for (const fig of page.figures) {
      zip.file(`trang_${page.pageNumber}_${fig.label}.png`, base64ToUint8(fig.dataUrl));
    }
  }
  return zip.generateAsync({ type: 'blob' });
}
