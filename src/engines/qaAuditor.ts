import katex from 'katex';
import type { AuditedQuestion, PageItem, QuestionIssue, QuestionType } from '../types';

export interface AuditSummary {
  questions: AuditedQuestion[];
  goodCount: number;
  warningCount: number;
  errorCount: number;
  avgConfidence: number;
}

function checkBalancedDollars(text: string): boolean {
  // Count unescaped $ ignoring $$ blocks
  const stripped = text.replace(/\$\$/g, '§DISPLAY§');
  const displayCount = (stripped.match(/§DISPLAY§/g) || []).length;
  if (displayCount % 2 !== 0) return false;
  const inlineMatches = stripped.replace(/§DISPLAY§/g, '').match(/(?<!\\)\$/g);
  return !inlineMatches || inlineMatches.length % 2 === 0;
}

function findInvalidKatexExpressions(text: string): string[] {
  const broken: string[] = [];
  const regex = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const expr = (match[1] ?? match[2] ?? '').trim();
    if (!expr) continue;
    try {
      katex.renderToString(expr, { throwOnError: true, strict: false });
    } catch {
      broken.push(expr.slice(0, 40));
    }
  }
  return broken;
}

function classifyQuestion(block: string): QuestionType {
  const hasMcq = /(?:^|\n)\s*(?:<u>)?[A-D]\.(?:<\/u>)?\s+/m.test(block);
  if (hasMcq) return 'mcq';
  const hasTf = /(?:^|\n)\s*[a-d]\)\s+/m.test(block);
  if (hasTf) return 'true_false';
  if (/trả lời ngắn|điền|đáp số/i.test(block) || block.length < 220) return 'short_answer';
  return 'essay';
}

export function auditRecognizedPages(
  pages: PageItem[],
  reviewedMap: Record<string, boolean>
): AuditSummary {
  const questions: AuditedQuestion[] = [];
  const donePages = pages.filter((p) => p.status === 'done' && p.extractedText.trim().length > 0);

  let prevNumericIndex: number | null = null;

  for (const page of donePages) {
    // Strip inline formatting tags for structural question parsing
    const text = page.extractedText
      .replace(/<\/?(?:span|b|i)(?:\s+[^>]*)?>/gi, '')
      .replace(/\[(?:COL_LEFT_START|COL_RIGHT_START|COL_END|CENTER|RIGHT)\]\s*/g, '')
      .replace(/\[COLS2\]\s*/g, '');
    const figureLabels = new Set(page.figures.map((f) => f.label));

    // Split by Câu N. or Bài N.
    const questionRegex = /(?:^|\n)((?:Câu|Bài)\s+(\d+)\s*[.:][\s\S]*?)(?=(?:\n(?:Câu|Bài)\s+\d+\s*[.:]|\nPHẦN\s+[IVX]+|$))/gi;
    let match: RegExpExecArray | null;
    let foundAnyInPage = false;

    while ((match = questionRegex.exec(text)) !== null) {
      foundAnyInPage = true;
      const rawBlock = match[1].trim();
      const num = parseInt(match[2], 10);
      const indexLabel = `Câu ${num}`;
      const id = `p${page.pageNumber}-q${num}-${questions.length}`;
      const issues: QuestionIssue[] = [];
      let score = 100;

      // 1. Balanced $
      if (!checkBalancedDollars(rawBlock)) {
        issues.push({ severity: 'error', message: 'Dấu $ công thức chưa đóng mở cân bằng' });
        score -= 30;
      } else {
        // 2. KaTeX validity
        const brokenExprs = findInvalidKatexExpressions(rawBlock);
        if (brokenExprs.length > 0) {
          issues.push({
            severity: 'error',
            message: `Công thức lỗi cú pháp KaTeX: "${brokenExprs[0]}"`,
          });
          score -= 22;
        }
      }

      // 3. Choice completeness for MCQ / True-False
      const qType = classifyQuestion(rawBlock);
      if (qType === 'mcq') {
        const presentChoices = ['A', 'B', 'C', 'D'].filter((c) =>
          new RegExp(`(?:^|\\n)\\s*(?:<u>)?${c}\\.(?:<\\/u>)?\\s+`, 'm').test(rawBlock)
        );
        if (presentChoices.length < 4) {
          issues.push({
            severity: 'warning',
            message: `Thiếu phương án trắc nghiệm (chỉ thấy ${presentChoices.join(', ')})`,
          });
          score -= 18;
        }
      } else if (qType === 'true_false') {
        const presentSubs = ['a', 'b', 'c', 'd'].filter((c) =>
          new RegExp(`(?:^|\\n)\\s*${c}\\)\\s+`, 'm').test(rawBlock)
        );
        if (presentSubs.length < 4) {
          issues.push({
            severity: 'warning',
            message: `Câu Đúng/Sai thiếu ý (${presentSubs.join(', ')})`,
          });
          score -= 15;
        }
      }

      // 4. Skipped numbering
      if (prevNumericIndex !== null && num > prevNumericIndex + 1 && num - prevNumericIndex <= 5) {
        issues.push({
          severity: 'warning',
          message: `Nhảy số thứ tự câu (từ ${prevNumericIndex} sang ${num})`,
        });
        score -= 10;
      }
      prevNumericIndex = num;

      // 5. Missing/uncut figure tags (supports [[HINH_n]] and [FIG_RIGHT:HINH_n] / [FIG_LEFT:HINH_n])
      const tagMatches = [
        ...(rawBlock.match(/\[\[(HINH_\d+)\]\]/g) || []),
        ...(rawBlock.match(/\[FIG_(?:RIGHT|LEFT):(HINH_\d+)\]/g) || []),
      ];
      for (const tag of tagMatches) {
        const labelMatch = tag.match(/(HINH_\d+)/);
        const label = labelMatch ? labelMatch[1] : '';
        if (label && !figureLabels.has(label)) {
          issues.push({
            severity: 'error',
            message: `Thẻ ${tag} chưa có hình cắt tương ứng ở trang ${page.pageNumber}`,
          });
          score -= 20;
        }
      }

      // 6. Mentions "hình vẽ" / "đồ thị" without figure tag
      if (/(hình vẽ|đồ thị|bảng biến thiên)/i.test(rawBlock) && tagMatches.length === 0) {
        issues.push({
          severity: 'warning',
          message: 'Đề có nhắc "hình vẽ/đồ thị" nhưng chưa chèn thẻ [[HINH_n]]',
        });
        score -= 12;
      }

      const confidence = Math.max(10, Math.min(100, score));
      questions.push({
        id,
        indexLabel,
        numericIndex: num,
        pageNumber: page.pageNumber,
        type: qType,
        confidence,
        issues,
        rawText: rawBlock,
        reviewed: !!reviewedMap[id],
      });
    }

    // Check unreferenced cropped figures or truncated page ending
    if (!foundAnyInPage && text.trim().length > 0) {
      const broken = !checkBalancedDollars(text) ? ['Dấu $ chưa cân bằng'] : [];
      questions.push({
        id: `p${page.pageNumber}-doc`,
        indexLabel: `Trang ${page.pageNumber}`,
        numericIndex: null,
        pageNumber: page.pageNumber,
        type: 'essay',
        confidence: broken.length > 0 ? 68 : 95,
        issues: broken.map((m) => ({ severity: 'error', message: m })),
        rawText: text.slice(0, 300),
        reviewed: !!reviewedMap[`p${page.pageNumber}-doc`],
      });
    }

    // Check truncated page ending
    const lastLine = text.trim().split('\n').pop()?.trim() || '';
    if (lastLine.endsWith(':') && questions.length > 0) {
      const lastQ = questions[questions.length - 1];
      if (lastQ.pageNumber === page.pageNumber) {
        lastQ.issues.push({
          severity: 'warning',
          message: 'Cuối trang kết thúc bằng dấu ":" — có thể bị cắt dở sang trang sau',
        });
        lastQ.confidence = Math.max(15, lastQ.confidence - 10);
      }
    }
  }

  let goodCount = 0;
  let warningCount = 0;
  let errorCount = 0;
  let totalConf = 0;

  for (const q of questions) {
    totalConf += q.confidence;
    if (q.reviewed || q.confidence >= 88) goodCount++;
    else if (q.confidence >= 68) warningCount++;
    else errorCount++;
  }

  return {
    questions,
    goodCount,
    warningCount,
    errorCount,
    avgConfidence: questions.length > 0 ? Math.round(totalConf / questions.length) : 100,
  };
}
