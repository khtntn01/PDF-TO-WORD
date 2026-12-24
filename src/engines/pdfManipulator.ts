import JSZip from 'jszip';
import { degrees, PDFDocument } from 'pdf-lib';
import type { PageCropBox, PageItem, PdfAnnotation } from '../types';

function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = url;
  });
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function renderAnnotationsOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  annotations: PdfAnnotation[]
): Promise<void> {
  for (const ann of annotations) {
    ctx.save();
    ctx.globalAlpha = ann.opacity ?? 1;
    ctx.strokeStyle = ann.color;
    ctx.fillStyle = ann.color;
    const sw = Math.max(1, (ann.strokeWidth || 2) * (width / 900));
    ctx.lineWidth = sw;

    const x = ann.x * width;
    const y = ann.y * height;
    const w = ann.w * width;
    const h = ann.h * height;

    if (ann.type === 'highlight') {
      ctx.globalAlpha = ann.opacity ?? 0.35;
      ctx.fillRect(x, y, w, h);
    } else if (ann.type === 'whiteout') {
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, w, h);
    } else if (ann.type === 'underline') {
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      ctx.lineTo(x + w, y + h);
      ctx.stroke();
    } else if (ann.type === 'strike') {
      ctx.beginPath();
      ctx.moveTo(x, y + h / 2);
      ctx.lineTo(x + w, y + h / 2);
      ctx.stroke();
    } else if (ann.type === 'rect') {
      ctx.strokeRect(x, y, w, h);
    } else if (ann.type === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (ann.type === 'line' || ann.type === 'arrow') {
      const pts = ann.points && ann.points.length >= 2 ? ann.points : [{ x: ann.x, y: ann.y }, { x: ann.x + ann.w, y: ann.y + ann.h }];
      const x1 = pts[0].x * width;
      const y1 = pts[0].y * height;
      const x2 = pts[1].x * width;
      const y2 = pts[1].y * height;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      if (ann.type === 'arrow') {
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const headLen = Math.max(10, sw * 4);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
        ctx.closePath();
        ctx.fill();
      }
    } else if (ann.type === 'pen' && ann.points && ann.points.length > 1) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(ann.points[0].x * width, ann.points[0].y * height);
      for (let i = 1; i < ann.points.length; i++) {
        ctx.lineTo(ann.points[i].x * width, ann.points[i].y * height);
      }
      ctx.stroke();
    } else if (ann.type === 'text' && ann.text) {
      const px = Math.round((ann.fontSize || 18) * (width / 800));
      ctx.font = `${ann.italic ? 'italic ' : ''}${ann.bold ? 'bold ' : ''}${px}px "Times New Roman", "Segoe UI", sans-serif`;
      ctx.textBaseline = 'top';
      const lines = ann.text.split('\n');
      lines.forEach((line, idx) => {
        ctx.fillText(line, x, y + idx * px * 1.25);
      });
    } else if (ann.type === 'note') {
      const sz = Math.max(24, width * 0.032);
      ctx.fillStyle = '#fef08a';
      ctx.strokeStyle = '#ca8a04';
      ctx.lineWidth = Math.max(1.5, width * 0.002);
      ctx.fillRect(x, y, sz, sz);
      ctx.strokeRect(x, y, sz, sz);
      if (ann.text) {
        ctx.fillStyle = '#713f12';
        ctx.font = `bold ${Math.round(sz * 0.55)}px sans-serif`;
        ctx.fillText('📝', x + sz * 0.15, y + sz * 0.72);
      }
    } else if (ann.type === 'watermark' && ann.text) {
      ctx.translate(width / 2, height / 2);
      ctx.rotate(-Math.PI / 5);
      ctx.globalAlpha = ann.opacity ?? 0.2;
      const px = Math.round(width * 0.085);
      ctx.font = `bold ${px}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.text, 0, 0);
    } else if (ann.type === 'image' && ann.imageDataUrl) {
      try {
        const img = await loadImg(ann.imageDataUrl);
        ctx.drawImage(img, x, y, w, h);
      } catch {
        // ignore bad image
      }
    }
    ctx.restore();
  }
}

async function renderAnnotationsOverlayPngBytes(
  width: number,
  height: number,
  annotations: PdfAnnotation[]
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(800, Math.round(width));
  canvas.height = Math.max(1000, Math.round(height));
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  await renderAnnotationsOnCanvas(ctx, canvas.width, canvas.height, annotations);
  return dataUrlToBytes(canvas.toDataURL('image/png'));
}

export async function renderTransformedPageDataUrl(
  baseDataUrl: string,
  rotation: 0 | 90 | 180 | 270,
  cropBox?: PageCropBox | null
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImg(baseDataUrl);
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;

  // 1. Apply rotation
  const rotCanvas = document.createElement('canvas');
  const swap = rotation === 90 || rotation === 270;
  rotCanvas.width = swap ? ih : iw;
  rotCanvas.height = swap ? iw : ih;
  const rCtx = rotCanvas.getContext('2d')!;
  rCtx.fillStyle = '#ffffff';
  rCtx.fillRect(0, 0, rotCanvas.width, rotCanvas.height);
  rCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
  rCtx.rotate((rotation * Math.PI) / 180);
  rCtx.drawImage(img, -iw / 2, -ih / 2);

  if (!cropBox) {
    return {
      dataUrl: rotCanvas.toDataURL('image/png'),
      width: rotCanvas.width,
      height: rotCanvas.height,
    };
  }

  // 2. Apply crop
  const sx = Math.max(0, Math.floor(cropBox.x * rotCanvas.width));
  const sy = Math.max(0, Math.floor(cropBox.y * rotCanvas.height));
  const sw = Math.max(40, Math.min(rotCanvas.width - sx, Math.ceil(cropBox.w * rotCanvas.width)));
  const sh = Math.max(40, Math.min(rotCanvas.height - sy, Math.ceil(cropBox.h * rotCanvas.height)));

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = sw;
  cropCanvas.height = sh;
  const cCtx = cropCanvas.getContext('2d')!;
  cCtx.fillStyle = '#ffffff';
  cCtx.fillRect(0, 0, sw, sh);
  cCtx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  return {
    dataUrl: cropCanvas.toDataURL('image/png'),
    width: sw,
    height: sh,
  };
}

/**
 * Exports any list of pages (merged across multiple PDFs, reordered, rotated, cropped,
 * blank-inserted, and annotated with Foxit tools) into a valid binary .pdf file via pdf-lib.
 */
export async function exportPagesToPdfBytes(
  pages: PageItem[],
  sourceDocsMap: Map<string, ArrayBuffer>
): Promise<Uint8Array> {
  const outDoc = await PDFDocument.create();
  const loadedSrcDocs = new Map<string, PDFDocument>();

  for (const page of pages) {
    let pdfPage;

    if (
      page.sourceType === 'pdf' &&
      !page.watermarkCleaned &&
      !page.shadowRemoved &&
      page.sourceDocId &&
      page.sourcePageIndex !== undefined &&
      sourceDocsMap.has(page.sourceDocId)
    ) {
      let srcDoc = loadedSrcDocs.get(page.sourceDocId);
      if (!srcDoc) {
        srcDoc = await PDFDocument.load(sourceDocsMap.get(page.sourceDocId)!.slice(0));
        loadedSrcDocs.set(page.sourceDocId, srcDoc);
      }
      const [copied] = await outDoc.copyPages(srcDoc, [page.sourcePageIndex]);
      pdfPage = outDoc.addPage(copied);
      if (page.rotation) {
        const curRot = pdfPage.getRotation().angle;
        pdfPage.setRotation(degrees((curRot + page.rotation) % 360));
      }
    } else if (page.sourceType === 'blank') {
      pdfPage = outDoc.addPage([595.28, 841.89]); // A4 points
    } else {
      const pngBytes = dataUrlToBytes(page.previewDataUrl);
      const embedded = await outDoc.embedPng(pngBytes);
      const scale = 595.28 / Math.max(1, page.width);
      pdfPage = outDoc.addPage([page.width * scale, page.height * scale]);
      pdfPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: page.width * scale,
        height: page.height * scale,
      });
    }

    const { width: pw, height: ph } = pdfPage.getSize();

    // Apply page cropBox if set
    if (page.cropBox) {
      const cx = page.cropBox.x * pw;
      const cw = page.cropBox.w * pw;
      const ch = page.cropBox.h * ph;
      // PDF coordinate y is bottom-up
      const cy = ph - (page.cropBox.y + page.cropBox.h) * ph;
      pdfPage.setCropBox(cx, cy, cw, ch);
      pdfPage.setMediaBox(cx, cy, cw, ch);
    }

    // Flatten Foxit annotations as transparent high-DPI PNG overlay (preserves all Vietnamese text & strokes)
    if (page.annotations && page.annotations.length > 0) {
      const overlayBytes = await renderAnnotationsOverlayPngBytes(page.width, page.height, page.annotations);
      const overlayImg = await outDoc.embedPng(overlayBytes);
      const box = page.cropBox
        ? {
            x: page.cropBox.x * pw,
            y: ph - (page.cropBox.y + page.cropBox.h) * ph,
            w: page.cropBox.w * pw,
            h: page.cropBox.h * ph,
          }
        : { x: 0, y: 0, w: pw, h: ph };
      pdfPage.drawImage(overlayImg, {
        x: box.x,
        y: box.y,
        width: box.w,
        height: box.h,
      });
    }
  }

  return outDoc.save();
}

export async function splitPagesToZipBlob(
  pages: PageItem[],
  sourceDocsMap: Map<string, ArrayBuffer>,
  pagesPerChunk: number
): Promise<Blob> {
  const zip = new JSZip();
  const step = Math.max(1, pagesPerChunk);
  let partIdx = 1;

  for (let i = 0; i < pages.length; i += step) {
    const chunk = pages.slice(i, i + step);
    const bytes = await exportPagesToPdfBytes(chunk, sourceDocsMap);
    const fromPage = chunk[0].pageNumber;
    const toPage = chunk[chunk.length - 1].pageNumber;
    const label = fromPage === toPage ? `Trang_${fromPage}` : `Trang_${fromPage}-${toPage}`;
    zip.file(`Phan_${partIdx}_${label}.pdf`, bytes);
    partIdx++;
  }

  return zip.generateAsync({ type: 'blob' });
}

export function createBlankPageItem(pageNumber: number): PageItem {
  const width = 1240;
  const height = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/png');

  return {
    id: `blank-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    pageNumber,
    name: `Trang trắng ${pageNumber}`,
    width,
    height,
    previewDataUrl: dataUrl,
    originalDataUrl: dataUrl,
    isBlank: true,
    selected: true,
    status: 'pending',
    hasTextLayer: false,
    figures: [],
    extractedText: '',
    sourceType: 'blank',
    rotation: 0,
    cropBox: null,
    annotations: [],
  };
}
