/**
 * Watermark, Header & Footer detection and removal utilities
 * for both PDF text-layer extraction and direct PDF page image cleaning.
 */

export interface PdfCleanupOptions {
  removeWatermark: boolean;
  removeHeader: boolean;
  removeFooter: boolean;
  headerCutPercent: number;
  footerCutPercent: number;
  watermarkKeywords?: string;
  watermarkThreshold?: number; // min(R,G,B) threshold 120..215, default 162
}

const BUILTIN_WATERMARK_REGEX =
  /^(?:https?:\/\/\S+|www\.\S+|.*(?:tailieupro|vietjack|loigiaihay|tuyensinh247|thuvienhoclieu|tailieumoi|doctailieu|vndoc|hocmai)\.\S*)$/i;

/**
 * Detects whether a PDF text-layer item is likely a watermark (diagonal rotation,
 * giant overlay text, promo URL, or matches user-specified keywords).
 */
export function isWatermarkTextItem(
  str: string,
  transform: readonly number[],
  fontSize: number,
  yNorm: number,
  customKeywords?: string
): boolean {
  const trimmed = str.trim();
  if (!trimmed) return false;

  // 1. User-specified watermark keywords (comma or semicolon separated)
  if (customKeywords && customKeywords.trim()) {
    const tokens = customKeywords
      .split(/[,;\n]+/)
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length >= 2);
    const lower = trimmed.toLowerCase();
    if (tokens.some((kw) => lower.includes(kw))) {
      return true;
    }
  }

  // 2. Rotated / diagonal watermark text (> ~8 degrees)
  if (transform.length >= 4) {
    const angle = Math.abs(Math.atan2(transform[1], transform[0]));
    // Ignore exact 90-degree vertical axis labels (e.g. ~1.57 rad) that are short
    const isRightAngleAxisLabel = Math.abs(angle - Math.PI / 2) < 0.08 && trimmed.length <= 12;
    if (angle > 0.14 && !isRightAngleAxisLabel) {
      return true;
    }
  }

  // 3. Giant overlay text spanning middle of page
  if (fontSize >= 34 && yNorm > 0.12 && yNorm < 0.88) {
    return true;
  }

  // 4. Known watermark / promo website URLs
  if (BUILTIN_WATERMARK_REGEX.test(trimmed)) {
    return true;
  }

  return false;
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = dataUrl;
  });
}

/**
 * Cleans watermark (faded/translucent text or logo), top header band,
 * and bottom footer band directly on a rendered PDF page image.
 */
export async function cleanPageImageDataUrl(
  dataUrl: string,
  opts: PdfCleanupOptions
): Promise<string> {
  const img = await loadImage(dataUrl);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) return dataUrl;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return dataUrl;

  ctx.drawImage(img, 0, 0, w, h);

  // 1. Remove Watermark pixels: translucent/light-gray overlays over white background
  // Alpha-blended watermarks (alpha <= 0.4) on white have min(R,G,B) >= 153,
  // whereas solid black or solid colored headings (blue/red/teal) have min(R,G,B) < 120.
  if (opts.removeWatermark) {
    const minChannelThreshold = Math.max(115, Math.min(220, opts.watermarkThreshold ?? 162));
    const imageData = ctx.getImageData(0, 0, w, h);
    const data = imageData.data;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const minRgb = r < g ? (r < b ? r : b) : g < b ? g : b;

      if (minRgb >= minChannelThreshold) {
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(imageData, 0, 0);
  }

  // 2. White-out Header region
  if (opts.removeHeader) {
    const headerPct = Math.max(1, Math.min(35, opts.headerCutPercent || 8));
    const headerPx = Math.round((h * headerPct) / 100);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, headerPx);
  }

  // 3. White-out Footer region
  if (opts.removeFooter) {
    const footerPct = Math.max(1, Math.min(35, opts.footerCutPercent || 8));
    const footerPx = Math.round((h * footerPct) / 100);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, h - footerPx, w, footerPx);
  }

  return canvas.toDataURL('image/png');
}
