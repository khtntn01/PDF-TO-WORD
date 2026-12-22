/**
 * Shared helpers for parsing & cleaning line alignment directives ([CENTER], [RIGHT], [LEFT])
 * and normalizing inline HTML tags from AI/PDF extraction so directives never leak as literal text.
 */

export type LineAlignment = 'left' | 'center' | 'right' | null;

/**
 * Normalizes synonymous inline HTML formatting tags emitted by LLMs (e.g. <strong> -> <b>, <em> -> <i>)
 * and strips closing alignment tags or markdown code fences if present.
 */
export function normalizeInlineRichTags(input: string): string {
  return input
    .replace(/<\s*strong\s*>/gi, '<b>')
    .replace(/<\s*\/\s*strong\s*>/gi, '</b>')
    .replace(/<\s*em\s*>/gi, '<i>')
    .replace(/<\s*\/\s*em\s*>/gi, '</i>')
    .replace(/<\s*ins\s*>/gi, '<u>')
    .replace(/<\s*\/\s*ins\s*>/gi, '</u>');
}

/**
 * Cleans multi-line raw text returned by Gemini / OCR:
 * - Unwraps accidental outer markdown code fences (```html ... ```)
 * - Normalizes <strong>/<em> tags
 * - Ensures [CENTER] / [RIGHT] / [LEFT] / [COLS2] directives have clean spacing and no closing markers
 */
export function sanitizeExtractedRichText(raw: string): string {
  let text = raw.replace(/\r\n/g, '\n').trim();
  const fenceMatch = text.match(/^```(?:html|markdown|md|latex|text)?\s*\n([\s\S]*?)\n```$/i);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }

  return text
    .split('\n')
    .map((line) => {
      let s = normalizeInlineRichTags(line);
      s = s.replace(/\[\/(?:CENTER|RIGHT|LEFT)\]/gi, '');
      s = s.replace(/\[(CENTER|RIGHT|LEFT)\][ \t]*/gi, (_m, dir: string) => `[${dir.toUpperCase()}] `);
      s = s.replace(/\[COLS2\][ \t]*/gi, '[COLS2] ');
      return s;
    })
    .join('\n')
    .trim();
}

/**
 * Detects alignment directive ([CENTER], [RIGHT], [LEFT]) even when there is no trailing space
 * or when wrapped inside HTML formatting tags (e.g. <b>[CENTER]Title</b> or <span ...>[RIGHT]Trang 1</span>),
 * and strips ALL alignment marker tokens from the returned text.
 */
export function parseLineAlignment(rawLine: string): {
  align: LineAlignment;
  cleaned: string;
} {
  let align: LineAlignment = null;
  const match = rawLine.match(/\[(CENTER|RIGHT|LEFT)\]/i);
  if (match) {
    const dir = match[1].toUpperCase();
    if (dir === 'CENTER') align = 'center';
    else if (dir === 'RIGHT') align = 'right';
    else if (dir === 'LEFT') align = 'left';
  }

  const cleaned = normalizeInlineRichTags(rawLine)
    .replace(/\[(?:CENTER|RIGHT|LEFT)\][ \t]*/gi, '')
    .replace(/\[\/(?:CENTER|RIGHT|LEFT)\]/gi, '')
    .replace(/^\s+/, '')
    .trimEnd();

  return { align, cleaned };
}
