import { createWorker, type Worker } from 'tesseract.js';
import type { FigureCrop, PageItem, ProviderMode, RecognitionOptions } from '../types';
import { detectFiguresHeuristic } from './imageTools';
import {
  detectPdfPageFigures,
  extract2dPdfPageStructuredText,
  stripSolutionsIfNeeded,
} from './pdfEngine';

let sharedWorker: Worker | null = null;

async function getOcrWorker(): Promise<Worker> {
  if (!sharedWorker) {
    sharedWorker = await createWorker('vie+eng');
  }
  return sharedWorker;
}

export async function terminateOcrWorker(): Promise<void> {
  if (sharedWorker) {
    await sharedWorker.terminate();
    sharedWorker = null;
  }
}

function postProcessOcrText(
  rawText: string,
  figures: FigureCrop[],
  mode: ProviderMode,
  options: RecognitionOptions
): string {
  let text = rawText
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (mode === 'offline') {
    // Normalize common Vietnamese exam markers from OCR
    text = text
      .replace(/(?:^|\n)\s*(?:C[aâ]u|Cau)\s*(\d+)\s*([.:])/gi, '\n\nCâu $1$2')
      .replace(/(?:^|\s)([A-D])\.\s+/g, '\n$1. ')
      .replace(/(?:^|\n)\s*([a-d])\)\s+/g, '\n$1) ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (figures.length > 0 && !text.includes('[[HINH_')) {
      const figTags = figures.map((f) => `[[${f.label}]]`).join('\n');
      const firstChoiceIdx = text.search(/\nA\.\s/);
      if (firstChoiceIdx > 0) {
        text = `${text.slice(0, firstChoiceIdx)}\n${figTags}${text.slice(firstChoiceIdx)}`;
      } else {
        text = `${text}\n${figTags}`;
      }
    }

    text = stripSolutionsIfNeeded(text, options.keepSolutions);
  }

  return text;
}

export async function recognizePageOffline(
  page: PageItem,
  pdfBytes: ArrayBuffer | null,
  pdfPageIndex: number,
  mode: ProviderMode,
  options: RecognitionOptions
): Promise<{ text: string; figures: FigureCrop[] }> {
  // 1. Auto-detect figures if none yet
  let figures = page.figures;
  if (figures.length === 0 && mode === 'offline') {
    figures =
      page.sourceType === 'pdf' && pdfBytes
        ? await detectPdfPageFigures(pdfBytes, pdfPageIndex, page.previewDataUrl, page.pageNumber)
        : await detectFiguresHeuristic(page.previewDataUrl, page.pageNumber);
  }

  // 2. If PDF has clean 2D text layer and user wants offline 2D parsing
  if (page.sourceType === 'pdf' && page.hasTextLayer && pdfBytes) {
    const structured = await extract2dPdfPageStructuredText(
      pdfBytes,
      pdfPageIndex,
      figures,
      mode,
      options
    );
    if (structured.trim().length > 0) {
      return { text: structured, figures };
    }
  }

  // 3. Demo page already carries curated text/figures
  if (page.sourceType === 'demo' && page.extractedText) {
    return {
      text: stripSolutionsIfNeeded(page.extractedText, options.keepSolutions),
      figures,
    };
  }

  // 4. Scanned PDF or Photo -> Local Tesseract.js Vietnamese + English OCR
  try {
    const worker = await getOcrWorker();
    const { data } = await worker.recognize(page.previewDataUrl);
    const processed = postProcessOcrText(data.text || '', figures, mode, options);
    if (processed.trim().length > 0) {
      return { text: processed, figures };
    }
  } catch (err) {
    if (figures.length > 0) {
      return {
        text: figures.map((f) => `[[${f.label}]]`).join('\n'),
        figures,
      };
    }
    throw new Error(
      err instanceof Error
        ? `Không đọc được trang scan (${err.message}). Hãy kết nối mạng lần đầu để tải gói OCR hoặc dùng AI Gemini.`
        : 'Không đọc được trang scan.'
    );
  }

  if (figures.length > 0) {
    return {
      text: figures.map((f) => `[[${f.label}]]`).join('\n'),
      figures,
    };
  }
  return { text: '(Trang không có văn bản nhận diện được)', figures };
}
