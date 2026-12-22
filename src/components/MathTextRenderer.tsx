import React from 'react';
import katex from 'katex';
import { normalizeInlineRichTags, parseLineAlignment, type LineAlignment } from '../engines/alignmentTags';
import type { FigureCrop, FormulaFormat, WordExportOptions } from '../types';

function escapeHtmlPlain(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderFormulaToken(
  expr: string,
  rawToken: string,
  displayMode: boolean,
  formulaFormat: FormulaFormat
): string {
  const escapedRaw = escapeHtmlPlain(rawToken);
  if (formulaFormat === 'latex') {
    return displayMode
      ? `<span class="my-1.5 block rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1.5 text-center font-mono text-[0.9em] text-amber-900">${escapedRaw}</span>`
      : `<code class="rounded border border-amber-200 bg-amber-50/80 px-1 py-0.5 font-mono text-[0.9em] text-amber-900">${escapedRaw}</code>`;
  }

  let katexHtml: string;
  try {
    katexHtml = katex.renderToString(expr, {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    katexHtml = `<span class="text-red-600 font-mono text-xs">${escapedRaw}</span>`;
  }

  if (formulaFormat === 'mathtype') {
    return displayMode
      ? `<span title="Đối tượng MathType OLE" class="my-1 flex items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/40 px-2.5 py-1">${katexHtml}<sup class="rounded bg-indigo-100 px-1 py-0.5 text-[9px] font-bold text-indigo-700 select-none">MT</sup></span>`
      : `<span title="Đối tượng MathType OLE" class="inline-flex items-baseline gap-0.5 rounded border border-indigo-200/90 bg-indigo-50/40 px-1 py-0.5 align-baseline">${katexHtml}<sup class="text-[8px] font-extrabold text-indigo-600 select-none">MT</sup></span>`;
  }

  if (formulaFormat === 'inline_code') {
    const codeBadge = `<code class="ml-1 rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.82em] text-slate-600">[${escapedRaw}]</code>`;
    return displayMode
      ? `<span class="my-1 flex flex-col items-center gap-1">${katexHtml}${codeBadge}</span>`
      : `<span class="inline-flex flex-wrap items-baseline">${katexHtml}${codeBadge}</span>`;
  }

  if (formulaFormat === 'both') {
    const dualBadge = `<code class="ml-1 rounded border border-blue-200 bg-blue-50 px-1 py-0.5 font-mono text-[0.82em] text-blue-700">${escapedRaw}</code>`;
    return displayMode
      ? `<span class="my-1 flex flex-col items-center gap-1">${katexHtml}${dualBadge}</span>`
      : `<span class="inline-flex flex-wrap items-baseline">${katexHtml}${dualBadge}</span>`;
  }

  return katexHtml;
}

export function renderInlineHtml(
  rawText: string,
  colorizeLabels: boolean,
  preserveOriginalStyles = true,
  formulaFormat: FormulaFormat = 'equation'
): string {
  const text = parseLineAlignment(normalizeInlineRichTags(rawText)).cleaned;
  const escapedParts: string[] = [];
  const regex =
    /(<span\s+style="[^"]*">|<\/span>|<b>|<\/b>|<i>|<\/i>|<u>|<\/u>|\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/gi;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  const formatPlain = (plain: string) => {
    let s = escapeHtmlPlain(plain);
    if (colorizeLabels) {
      s = s.replace(
        /(PHẦN\s+[IVX]+\.?|(?:Câu|Bài)\s+\d+[.:]|[A-D]\.|[a-d]\))/g,
        (lbl) => {
          const color = /^PHẦN/i.test(lbl)
            ? '#0f766e'
            : /^(Câu|Bài)/i.test(lbl)
            ? '#1d4ed8'
            : '#0f766e';
          return `<strong style="color:${color}">${lbl}</strong>`;
        }
      );
    } else {
      s = s.replace(/(PHẦN\s+[IVX]+\.?|(?:Câu|Bài)\s+\d+[.:])/g, '<strong>$1</strong>');
    }
    return s;
  };

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      escapedParts.push(formatPlain(text.slice(lastIdx, match.index)));
    }
    const tok = match[1];
    const lower = tok.toLowerCase();
    if (lower.startsWith('<span')) {
      if (preserveOriginalStyles) {
        const colorM = tok.match(/color\s*:\s*(#[0-9a-fA-F]{3,6})/i);
        const sizeM = tok.match(/font-size\s*:\s*(\d+(?:\.\d+)?)\s*pt/i);
        const styles: string[] = [];
        if (colorM) styles.push(`color:${colorM[1]}`);
        if (sizeM) styles.push(`font-size:${Math.min(34, Math.max(9, parseFloat(sizeM[1]) + 2))}px`);
        escapedParts.push(styles.length ? `<span style="${styles.join(';')}">` : '<span>');
      }
    } else if (lower === '</span>') {
      if (preserveOriginalStyles) escapedParts.push('</span>');
    } else if (lower === '<b>' || lower === '</b>' || lower === '<i>' || lower === '</i>') {
      escapedParts.push(lower);
    } else if (lower === '<u>') {
      escapedParts.push(
        `<u style="text-decoration-color:#dc2626;text-decoration-thickness:2px;font-weight:700;color:${
          colorizeLabels ? '#dc2626' : 'inherit'
        }">`
      );
    } else if (lower === '</u>') {
      escapedParts.push('</u>');
    } else if (tok.startsWith('$$')) {
      const expr = tok.slice(2, -2).trim();
      escapedParts.push(renderFormulaToken(expr, tok, true, formulaFormat));
    } else {
      const expr = tok.slice(1, -1).trim();
      escapedParts.push(renderFormulaToken(expr, tok, false, formulaFormat));
    }
    lastIdx = match.index + tok.length;
  }

  if (lastIdx < text.length) {
    escapedParts.push(formatPlain(text.slice(lastIdx)));
  }
  return escapedParts.join('');
}

function visibleCharLen(line: string): number {
  return line
    .replace(/<\/?u>/g, '')
    .replace(/\$\$?/g, '')
    .replace(/\\[a-zA-Z]+/g, 'x')
    .replace(/[{}]/g, '')
    .trim().length;
}

interface MathTextRendererProps {
  text: string;
  figures: FigureCrop[];
  wordOptions: WordExportOptions;
  formulaFormat?: FormulaFormat;
  pageNumber: number;
  totalPages: number;
  pageImageUrl?: string;
  onClickPage?: () => void;
}

export const MathTextRenderer: React.FC<MathTextRendererProps> = ({
  text,
  figures,
  wordOptions,
  formulaFormat = 'equation',
  pageNumber,
  totalPages,
  pageImageUrl: _pageImageUrl,
  onClickPage,
}) => {
  const isExactOriginal = wordOptions.layoutMode === 'exact_page_image';
  const effectiveOptions: WordExportOptions = isExactOriginal
    ? {
        ...wordOptions,
        preserveOriginalStyles: true,
        colorizeLabels: false,
        autoTabOptions: false,
        trueFalseTable: false,
        examHeaderBox: false,
        pageBreakPerPdfPage: true,
      }
    : wordOptions;

  const renderText = (s: string) =>
    renderInlineHtml(
      s,
      effectiveOptions.colorizeLabels,
      effectiveOptions.preserveOriginalStyles,
      formulaFormat
    );

  const paddingClass =
    effectiveOptions.marginPreset === 'narrow'
      ? 'px-5 py-4'
      : effectiveOptions.marginPreset === 'wide'
      ? 'px-10 py-8'
      : 'px-7 py-6';

  const figMap = new Map(figures.map((f) => [f.label, f]));
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];

  let i = 0;
  while (i < lines.length) {
    let trimmed = lines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }

    // Side-by-side figure wrap block: [FIG_RIGHT:HINH_n] or [FIG_LEFT:HINH_n] ... [/FIG_WRAP]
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

      const toAlignClass = (al: LineAlignment) =>
        effectiveOptions.layoutMode === 'exam_standard'
          ? ''
          : al === 'center'
          ? 'text-center'
          : al === 'right'
          ? 'text-right'
          : '';

      const textCol = (
        <div className="space-y-1 md:col-span-7">
          {wrapLines.map((wl, wIdx) => {
            const parsedWl = parseLineAlignment(wl);
            if (!parsedWl.cleaned) return null;
            return (
              <p
                key={`wl-${wIdx}`}
                className={`leading-relaxed ${toAlignClass(parsedWl.align)}`}
                dangerouslySetInnerHTML={{
                  __html: renderText(parsedWl.cleaned),
                }}
              />
            );
          })}
        </div>
      );
      const imgCol = fig ? (
        <div className="flex flex-col items-center justify-center md:col-span-5">
          <img
            src={fig.dataUrl}
            alt={fig.label}
            style={{
              width: `${Math.min(
                100,
                Math.max(30, fig.displayScalePercent ?? wordOptions.imageScalePercent ?? 85)
              )}%`,
            }}
            className="max-h-72 rounded border border-slate-200 bg-white p-1 object-contain shadow-xs"
          />
          <span className="mt-1 text-[10px] font-medium text-slate-400">[{fig.label}]</span>
        </div>
      ) : null;

      blocks.push(
        <div key={`figwrap-${i}`} className="my-2 grid grid-cols-1 items-center gap-3 md:grid-cols-12">
          {side === 'LEFT' ? (
            <>
              {imgCol}
              {textCol}
            </>
          ) : (
            <>
              {textCol}
              {imgCol}
            </>
          )}
        </div>
      );
      continue;
    }

    // 2-column document block [COL_LEFT_START] ... [COL_RIGHT_START] ... [COL_END]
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

      const colAlignClass = (ln: string) => {
        if (effectiveOptions.layoutMode === 'exam_standard') return '';
        const { align } = parseLineAlignment(ln);
        return align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : '';
      };

      blocks.push(
        <div
          key={`colblock-${i}`}
          className="my-2 grid grid-cols-1 gap-5 border-t border-slate-100 pt-2 md:grid-cols-2"
        >
          <div className="space-y-1 border-r border-slate-100 pr-3">
            {leftLines.map((ln, idx) => (
              <p
                key={`l-${idx}`}
                className={`leading-relaxed ${colAlignClass(ln)}`}
                dangerouslySetInnerHTML={{
                  __html: renderText(ln),
                }}
              />
            ))}
          </div>
          <div className="space-y-1 pl-1">
            {rightLines.map((ln, idx) => (
              <p
                key={`r-${idx}`}
                className={`leading-relaxed ${colAlignClass(ln)}`}
                dangerouslySetInnerHTML={{
                  __html: renderText(ln),
                }}
              />
            ))}
          </div>
        </div>
      );
      continue;
    }

    if (/^\[COLS2\]/i.test(trimmed)) {
      const payload = trimmed.replace(/^\[COLS2\]\s*/i, '');
      const [leftPart = '', rightPart = ''] = payload.split('|||').map((s) => s.trim());
      if (effectiveOptions.layoutMode !== 'exam_standard') {
        blocks.push(
          <div key={`cols2-${i}`} className="my-1 flex items-baseline justify-between gap-4 font-semibold">
            <div dangerouslySetInnerHTML={{ __html: renderText(leftPart) }} />
            <div className="text-right" dangerouslySetInnerHTML={{ __html: renderText(rightPart) }} />
          </div>
        );
        i++;
        continue;
      }
      trimmed = [leftPart, rightPart].filter(Boolean).join(' — ');
    }

    const parsedAlign = parseLineAlignment(trimmed);
    trimmed = parsedAlign.cleaned;
    const alignClass =
      effectiveOptions.layoutMode !== 'exam_standard'
        ? parsedAlign.align === 'center'
          ? 'text-center'
          : parsedAlign.align === 'right'
          ? 'text-right'
          : ''
        : '';
    if (!trimmed) {
      i++;
      continue;
    }

    const figMatch = trimmed.match(/^\[\[(HINH_\d+)\]\]$/);
    if (figMatch) {
      const fig = figMap.get(figMatch[1]);
      if (fig) {
        const scalePct = fig.displayScalePercent ?? wordOptions.imageScalePercent ?? 80;
        blocks.push(
          <div key={`fig-${i}`} className="my-3 flex flex-col items-center">
            <img
              src={fig.dataUrl}
              alt={fig.label}
              style={{ width: `${Math.min(100, Math.max(20, scalePct))}%` }}
              className="max-h-96 rounded border border-slate-200 bg-white p-1 object-contain shadow-xs"
            />
            <span className="mt-1 text-[11px] font-medium text-slate-400">
              [{fig.label}] · {scalePct}%
            </span>
          </div>
        );
      } else {
        blocks.push(
          <div
            key={`fig-miss-${i}`}
            className="my-2 rounded border border-dashed border-amber-400 bg-amber-50 px-3 py-1.5 text-xs text-amber-800"
          >
            Thiếu hình {trimmed} — dùng công cụ &ldquo;Khoanh thêm&rdquo; hoặc &ldquo;Tự tách hình&rdquo; ở cột trái.
          </div>
        );
      }
      i++;
      continue;
    }

    // 4/2/1 auto-tab options preview
    if (
      effectiveOptions.autoTabOptions &&
      i + 3 < lines.length &&
      /^(?:<u>)?A\.(?:<\/u>)?\s+/.test(lines[i].trim()) &&
      /^(?:<u>)?B\.(?:<\/u>)?\s+/.test(lines[i + 1].trim()) &&
      /^(?:<u>)?C\.(?:<\/u>)?\s+/.test(lines[i + 2].trim()) &&
      /^(?:<u>)?D\.(?:<\/u>)?\s+/.test(lines[i + 3].trim())
    ) {
      const opts = [lines[i].trim(), lines[i + 1].trim(), lines[i + 2].trim(), lines[i + 3].trim()];
      const maxLen = Math.max(...opts.map(visibleCharLen));
      if (maxLen <= 16) {
        blocks.push(
          <div key={`opts4-${i}`} className="my-1.5 grid grid-cols-4 gap-2 pl-2">
            {opts.map((o, idx) => (
              <div
                key={idx}
                dangerouslySetInnerHTML={{ __html: renderText(o) }}
              />
            ))}
          </div>
        );
        i += 4;
        continue;
      } else if (maxLen <= 34) {
        blocks.push(
          <div key={`opts2-${i}`} className="my-1.5 grid grid-cols-2 gap-x-6 gap-y-1 pl-2">
            {opts.map((o, idx) => (
              <div
                key={idx}
                dangerouslySetInnerHTML={{ __html: renderText(o) }}
              />
            ))}
          </div>
        );
        i += 4;
        continue;
      }
    }

    // True/False 3-column table preview
    if (
      effectiveOptions.trueFalseTable &&
      i + 3 < lines.length &&
      /^a\)\s+/.test(lines[i].trim()) &&
      /^b\)\s+/.test(lines[i + 1].trim()) &&
      /^c\)\s+/.test(lines[i + 2].trim()) &&
      /^d\)\s+/.test(lines[i + 3].trim())
    ) {
      const subLines = [lines[i].trim(), lines[i + 1].trim(), lines[i + 2].trim(), lines[i + 3].trim()];
      blocks.push(
        <table key={`tf-${i}`} className="my-2 w-full border-collapse border border-slate-300 text-[0.95em]">
          <thead>
            <tr className="bg-slate-100">
              <th className="border border-slate-300 px-2.5 py-1 text-left font-semibold">Phát biểu</th>
              <th className="w-16 border border-slate-300 px-2 py-1 text-center font-semibold">Đúng</th>
              <th className="w-16 border border-slate-300 px-2 py-1 text-center font-semibold">Sai</th>
            </tr>
          </thead>
          <tbody>
            {subLines.map((sl, idx) => (
              <tr key={idx}>
                <td
                  className="border border-slate-300 px-2.5 py-1"
                  dangerouslySetInnerHTML={{ __html: renderText(sl) }}
                />
                <td className="border border-slate-300 px-2 py-1 text-center"></td>
                <td className="border border-slate-300 px-2 py-1 text-center"></td>
              </tr>
            ))}
          </tbody>
        </table>
      );
      i += 4;
      continue;
    }

    const isQ = /^(?:Câu|Bài)\s+\d+/i.test(trimmed);
    blocks.push(
      <p
        key={`p-${i}`}
        className={`${isQ ? 'mt-3 mb-1' : 'my-1'} ${alignClass}`}
        dangerouslySetInnerHTML={{
          __html: renderText(trimmed),
        }}
      />
    );
    i++;
  }

  return (
    <div
      onClick={onClickPage}
      style={{
        fontFamily: `"${wordOptions.fontFamily}", Georgia, serif`,
        fontSize: `${wordOptions.fontSize + 2}px`,
        lineHeight: wordOptions.lineSpacing || 1.15,
      }}
      className={`cursor-pointer rounded-xl border border-slate-200 bg-white ${paddingClass} shadow-xs transition hover:border-blue-300`}
    >
      {effectiveOptions.examHeaderBox && pageNumber === 1 && (
        <table className="mb-4 w-full border-collapse border border-slate-500 text-xs">
          <tbody>
            <tr>
              <td className="w-2/5 border border-slate-400 p-2 text-center">
                <div className="font-bold">SỞ GD&amp;ĐT / TRƯỜNG THPT</div>
                <div>ĐỀ CHÍNH THỨC</div>
              </td>
              <td className="border border-slate-400 p-2 text-center">
                <div className="font-bold">ĐỀ KIỂM TRA ĐÁNH GIÁ</div>
                <div>Thời gian làm bài: ..... phút</div>
              </td>
            </tr>
            <tr>
              <td colSpan={2} className="border border-slate-400 px-3 py-1.5">
                Họ và tên thí sinh: ........................................... SBD: ...............
              </td>
            </tr>
          </tbody>
        </table>
      )}

      <div className="text-slate-900">{blocks}</div>

      {wordOptions.pageNumberFooter && (
        <div className="mt-5 border-t border-slate-100 pt-2 text-center text-xs text-slate-400">
          Trang {pageNumber} / {totalPages}
        </div>
      )}
    </div>
  );
};
