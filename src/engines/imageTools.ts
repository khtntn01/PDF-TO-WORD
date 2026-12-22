import type { FigureCrop, ImageSharpness } from '../types';

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = dataUrl;
  });
}

export function detectBlankCanvas(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  const { width, height } = canvas;
  const stepX = Math.max(1, Math.floor(width / 120));
  const stepY = Math.max(1, Math.floor(height / 160));
  const imgData = ctx.getImageData(0, 0, width, height).data;
  let darkPixels = 0;
  let totalSampled = 0;

  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      const idx = (y * width + x) * 4;
      const lum = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
      totalSampled++;
      if (lum < 235) {
        darkPixels++;
      }
    }
  }
  const inkRatio = totalSampled > 0 ? darkPixels / totalSampled : 0;
  return inkRatio < 0.002;
}

export async function readImageFileToPageData(file: File): Promise<{
  dataUrl: string;
  width: number;
  height: number;
  isBlank: boolean;
}> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Không đọc được tệp ảnh'));
    reader.readAsDataURL(file);
  });

  const img = await loadImage(rawUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Không khởi tạo được canvas');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
    isBlank: detectBlankCanvas(canvas),
  };
}

export async function cropFigureFromDataUrl(
  dataUrl: string,
  normRect: { x: number; y: number; w: number; h: number },
  pageNumber: number,
  label: string,
  source: 'auto' | 'manual'
): Promise<FigureCrop> {
  const img = await loadImage(dataUrl);
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;

  const sx = Math.max(0, Math.floor(normRect.x * iw));
  const sy = Math.max(0, Math.floor(normRect.y * ih));
  const sw = Math.max(12, Math.min(iw - sx, Math.ceil(normRect.w * iw)));
  const sh = Math.max(12, Math.min(ih - sy, Math.ceil(normRect.h * ih)));

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas crop failed');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

  return {
    id: `${pageNumber}-${label}-${Math.random().toString(36).slice(2, 8)}`,
    label,
    x: sx / iw,
    y: sy / ih,
    w: sw / iw,
    h: sh / ih,
    dataUrl: canvas.toDataURL('image/png'),
    pageNumber,
    source,
    pixelWidth: sw,
    pixelHeight: sh,
  };
}

/**
 * Shadow removal & background whitening for camera photos / noisy scans.
 * Estimates local background illumination via downsampled box blur and normalizes paper white.
 */
export async function removeShadowsAndWhiten(dataUrl: string): Promise<string> {
  const img = await loadImage(dataUrl);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0);

  // Downsample to estimate smooth local illumination (shadow map)
  const bgScale = 16;
  const bw = Math.max(8, Math.ceil(w / bgScale));
  const bh = Math.max(8, Math.ceil(h / bgScale));
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = bw;
  bgCanvas.height = bh;
  const bgCtx = bgCanvas.getContext('2d', { willReadFrequently: true });
  if (!bgCtx) return dataUrl;

  bgCtx.filter = 'blur(3px)';
  bgCtx.drawImage(canvas, 0, 0, bw, bh);
  const bgData = bgCtx.getImageData(0, 0, bw, bh).data;

  // Dilate/max-pool lightly in bg grid so dark text does not darken background estimate
  const bgLum = new Float32Array(bw * bh);
  for (let i = 0; i < bw * bh; i++) {
    const idx = i * 4;
    bgLum[i] = Math.max(80, 0.299 * bgData[idx] + 0.587 * bgData[idx + 1] + 0.114 * bgData[idx + 2]);
  }
  const dilated = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      let mx = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = Math.min(bw - 1, Math.max(0, x + dx));
          const ny = Math.min(bh - 1, Math.max(0, y + dy));
          const val = bgLum[ny * bw + nx];
          if (val > mx) mx = val;
        }
      }
      dilated[y * bw + x] = mx;
    }
  }

  const imageData = ctx.getImageData(0, 0, w, h);
  const px = imageData.data;

  for (let y = 0; y < h; y++) {
    const by = Math.min(bh - 1, Math.floor(y / bgScale));
    for (let x = 0; x < w; x++) {
      const bx = Math.min(bw - 1, Math.floor(x / bgScale));
      const localWhite = dilated[by * bw + bx];
      const idx = (y * w + x) * 4;

      const gain = 250 / localWhite;
      let r = px[idx] * gain;
      let g = px[idx + 1] * gain;
      let b = px[idx + 2] * gain;

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      // Push near-paper pixels cleanly to pure white and sharpen ink slightly
      if (lum > 212) {
        r = 255;
        g = 255;
        b = 255;
      } else if (lum < 140) {
        r = Math.max(0, r * 0.85);
        g = Math.max(0, g * 0.85);
        b = Math.max(0, b * 0.85);
      }

      px[idx] = Math.min(255, Math.max(0, r));
      px[idx + 1] = Math.min(255, Math.max(0, g));
      px[idx + 2] = Math.min(255, Math.max(0, b));
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

export async function trimMarginsAndScale(
  dataUrl: string,
  autoCropMargins: boolean,
  sharpness: ImageSharpness
): Promise<{ base64: string; mimeType: string }> {
  const img = await loadImage(dataUrl);
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;

  const work = document.createElement('canvas');
  work.width = iw;
  work.height = ih;
  const wCtx = work.getContext('2d', { willReadFrequently: true });
  if (!wCtx) {
    return { base64: dataUrl.split(',')[1] || '', mimeType: 'image/png' };
  }
  wCtx.drawImage(img, 0, 0);

  let minX = 0;
  let minY = 0;
  let maxX = iw - 1;
  let maxY = ih - 1;

  if (autoCropMargins) {
    const data = wCtx.getImageData(0, 0, iw, ih).data;
    const step = 4;
    let found = false;
    let fx1 = iw;
    let fy1 = ih;
    let fx2 = 0;
    let fy2 = 0;

    for (let y = 0; y < ih; y += step) {
      for (let x = 0; x < iw; x += step) {
        const idx = (y * iw + x) * 4;
        const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        if (lum < 238) {
          found = true;
          if (x < fx1) fx1 = x;
          if (y < fy1) fy1 = y;
          if (x > fx2) fx2 = x;
          if (y > fy2) fy2 = y;
        }
      }
    }
    if (found) {
      const pad = 16;
      minX = Math.max(0, fx1 - pad);
      minY = Math.max(0, fy1 - pad);
      maxX = Math.min(iw - 1, fx2 + pad);
      maxY = Math.min(ih - 1, fy2 + pad);
    }
  }

  const cw = Math.max(1, maxX - minX + 1);
  const ch = Math.max(1, maxY - minY + 1);
  const maxDim = sharpness === 'medium' ? 1280 : sharpness === 'high' ? 1850 : 2600;
  const scale = Math.min(1, maxDim / Math.max(cw, ch));

  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(cw * scale));
  out.height = Math.max(1, Math.round(ch * scale));
  const oCtx = out.getContext('2d');
  if (!oCtx) {
    return { base64: dataUrl.split(',')[1] || '', mimeType: 'image/png' };
  }
  oCtx.fillStyle = '#ffffff';
  oCtx.fillRect(0, 0, out.width, out.height);
  oCtx.drawImage(work, minX, minY, cw, ch, 0, 0, out.width, out.height);

  const jpegUrl = out.toDataURL('image/jpeg', sharpness === 'ultra' ? 0.94 : 0.88);
  return {
    base64: jpegUrl.split(',')[1] || '',
    mimeType: 'image/jpeg',
  };
}

/**
 * Heuristic offline figure detector for scanned pages / images.
 * Identifies tall non-text diagram clusters by grouping ink cells on a coarse grid
 * and filtering for regions taller than normal text lines.
 */
export async function detectFiguresHeuristic(
  dataUrl: string,
  pageNumber: number
): Promise<FigureCrop[]> {
  const img = await loadImage(dataUrl);
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;

  const gw = 120;
  const gh = Math.max(60, Math.round((ih / iw) * gw));
  const canvas = document.createElement('canvas');
  canvas.width = gw;
  canvas.height = gh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, gw, gh);
  const px = ctx.getImageData(0, 0, gw, gh).data;

  const grid = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const idx = (y * gw + x) * 4;
      const lum = 0.299 * px[idx] + 0.587 * px[idx + 1] + 0.114 * px[idx + 2];
      if (lum < 225) {
        grid[y * gw + x] = 1;
      }
    }
  }

  // Dilate vertically/horizontally by 1 cell to connect nearby strokes in diagrams
  const visited = new Uint8Array(gw * gh);
  const boxes: Array<{ x1: number; y1: number; x2: number; y2: number; count: number }> = [];

  for (let y = 2; y < gh - 2; y++) {
    for (let x = 2; x < gw - 2; x++) {
      const start = y * gw + x;
      if (!grid[start] || visited[start]) continue;

      const queue = [start];
      visited[start] = 1;
      let x1 = x;
      let y1 = y;
      let x2 = x;
      let y2 = y;
      let count = 0;

      while (queue.length > 0) {
        const cur = queue.pop()!;
        const cx = cur % gw;
        const cy = Math.floor(cur / gw);
        count++;
        if (cx < x1) x1 = cx;
        if (cx > x2) x2 = cx;
        if (cy < y1) y1 = cy;
        if (cy > y2) y2 = cy;

        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx >= 0 && nx < gw && ny >= 0 && ny < gh) {
              const nIdx = ny * gw + nx;
              if (grid[nIdx] && !visited[nIdx]) {
                visited[nIdx] = 1;
                queue.push(nIdx);
              }
            }
          }
        }
      }

      const bw = (x2 - x1 + 1) / gw;
      const bh = (y2 - y1 + 1) / gh;
      // Figures in exams typically span >= 9% width and >= 9% height, and are not full-page wrappers
      if (bw >= 0.09 && bh >= 0.085 && bw <= 0.85 && bh <= 0.65 && count >= 35) {
        boxes.push({ x1, y1, x2, y2, count });
      }
    }
  }

  // Sort top-to-bottom, left-to-right and limit to reasonable figure count
  boxes.sort((a, b) => (a.y1 !== b.y1 ? a.y1 - b.y1 : a.x1 - b.x1));
  const selected = boxes.slice(0, 6);

  const results: FigureCrop[] = [];
  for (let i = 0; i < selected.length; i++) {
    const b = selected[i];
    const padX = 0.012;
    const padY = 0.012;
    const rect = {
      x: Math.max(0, b.x1 / gw - padX),
      y: Math.max(0, b.y1 / gh - padY),
      w: Math.min(1, (b.x2 - b.x1 + 1) / gw + padX * 2),
      h: Math.min(1, (b.y2 - b.y1 + 1) / gh + padY * 2),
    };
    const crop = await cropFigureFromDataUrl(
      dataUrl,
      rect,
      pageNumber,
      `HINH_${i + 1}`,
      'auto'
    );
    results.push(crop);
  }

  return results;
}
