import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileArchive,
  FileCode2,
  FileDown,
  Images,
  Presentation,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { AuditSummary } from '../engines/qaAuditor';
import type {
  FormulaFormat,
  PageItem,
  RecognitionOptions,
  WordExportOptions,
} from '../types';

interface WordInspectorPanelProps {
  pages: PageItem[];
  activePage: PageItem | null;
  wordOptions: WordExportOptions;
  onUpdateWordOptions: (patch: Partial<WordExportOptions>) => void;
  recognitionOptions: RecognitionOptions;
  onUpdateRecognitionOptions: (patch: Partial<RecognitionOptions>) => void;
  formulaFormat: FormulaFormat;
  onChangeFormulaFormat: (f: FormulaFormat) => void;
  auditSummary: AuditSummary;
  onToggleReviewed: (qId: string) => void;
  onReaudit: () => void;
  onFixFormulaWithAi: (qId: string) => Promise<void>;
  onExportWord: () => void;
  onExportEditedPdf: () => void;
  onOpenSlideModal: () => void;
  onExportMarkdownZip: () => void;
  onExportLatexZip: () => void;
  onExportFiguresZip: () => void;
  onCopyAllText: () => void;
  copiedToast: boolean;
  isExporting: boolean;
  isCleaningPdf?: boolean;
  onCleanPdfPages: () => void;
  onRestoreCleanedPages: () => void;
  qaSectionRef: React.RefObject<HTMLDivElement | null>;
  onUpdateFigureScale: (figId: string, scalePercent: number) => void;
}

export const WordInspectorPanel: React.FC<WordInspectorPanelProps> = ({
  pages,
  activePage,
  wordOptions,
  onUpdateWordOptions,
  recognitionOptions,
  onUpdateRecognitionOptions,
  formulaFormat,
  onChangeFormulaFormat,
  auditSummary,
  onToggleReviewed,
  onReaudit,
  onFixFormulaWithAi,
  onExportWord,
  onExportEditedPdf,
  onOpenSlideModal,
  onExportMarkdownZip,
  onExportLatexZip,
  onExportFiguresZip,
  onCopyAllText,
  copiedToast,
  isExporting,
  isCleaningPdf = false,
  onCleanPdfPages,
  onRestoreCleanedPages,
  qaSectionRef,
  onUpdateFigureScale,
}) => {
  const [qaFilter, setQaFilter] = useState<'needs_review' | 'all'>('needs_review');
  const [fixingId, setFixingId] = useState<string | null>(null);

  const doneCount = pages.filter((p) => p.status === 'done' && p.extractedText.trim()).length;
  const totalFigures = pages.reduce((sum, p) => sum + p.figures.length, 0);
  const needsReview = auditSummary.questions.filter(
    (q) => !q.reviewed && (q.issues.length > 0 || q.confidence < 88)
  );
  const shownQs = qaFilter === 'needs_review' ? needsReview : auditSummary.questions;

  return (
    <aside className="flex w-full shrink-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs lg:w-[325px] lg:max-h-[calc(100vh-145px)] lg:overflow-y-auto">
      {/* Primary Export Actions */}
      <div className="space-y-2 border-b border-slate-100 pb-3">
        <div className="text-xs font-extrabold text-slate-800">Xuất tệp kết quả</div>
        <button
          type="button"
          disabled={doneCount === 0 || isExporting}
          onClick={onExportWord}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-blue-700 disabled:opacity-45 cursor-pointer"
        >
          <FileDown className="h-4 w-4" />
          {isExporting ? 'Đang tạo tệp Word...' : 'Xuất file Word (.docx)'}
        </button>

        <button
          type="button"
          disabled={pages.length === 0}
          onClick={onExportEditedPdf}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-45 cursor-pointer"
        >
          <FileDown className="h-3.5 w-3.5" />
          Lưu PDF đã chỉnh sửa / cắt / nối (.pdf)
        </button>
      </div>

      {/* Word Result Options */}
      <div className="space-y-2.5 border-b border-slate-100 pb-3 text-xs">
        <div className="font-extrabold text-slate-800">Tùy chọn file Word kết quả</div>

        <label className="block">
          <span className="text-[11px] font-semibold text-slate-600">Chế độ công thức</span>
          <select
            value={formulaFormat}
            onChange={(e) => onChangeFormulaFormat(e.target.value as FormulaFormat)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          >
            <option value="equation">Word Equation (OMML chuẩn Word)</option>
            <option value="mathtype">⭐ MathType thật (OLE + ảnh xem trước)</option>
            <option value="latex">Mã LaTeX thuần ($...$)</option>
            <option value="inline_code">Word Equation kèm mã LaTeX</option>
            <option value="both">Xuất cả 2 tệp (Equation + LaTeX)</option>
          </select>
        </label>

        <label className="block">
          <span className="text-[11px] font-semibold text-slate-600">Chế độ giữ bố cục</span>
          <select
            value={wordOptions.layoutMode}
            onChange={(e) =>
              onUpdateWordOptions({
                layoutMode: e.target.value as WordExportOptions['layoutMode'],
              })
            }
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          >
            <option value="preserve_layout">Giữ nguyên bố cục PDF (2 cột, căn lề, bảng)</option>
            <option value="exam_standard">Chuẩn hóa đề thi (Tự căn tab A–D)</option>
            <option value="exact_page_image">Giữ nguyên 100% trang gốc (Word chỉnh sửa được)</option>
          </select>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="text-[11px] font-semibold text-slate-600">Phông chữ</span>
            <select
              value={wordOptions.fontFamily}
              onChange={(e) =>
                onUpdateWordOptions({
                  fontFamily: e.target.value as WordExportOptions['fontFamily'],
                })
              }
              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
            >
              <option value="Times New Roman">Times New Roman</option>
              <option value="Cambria">Cambria</option>
              <option value="Arial">Arial</option>
              <option value="Calibri">Calibri</option>
            </select>
          </label>
          <label>
            <span className="text-[11px] font-semibold text-slate-600">Cỡ chữ</span>
            <select
              value={wordOptions.fontSize}
              onChange={(e) =>
                onUpdateWordOptions({
                  fontSize: Number(e.target.value) as WordExportOptions['fontSize'],
                })
              }
              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
            >
              <option value={11}>11 pt</option>
              <option value={12}>12 pt</option>
              <option value={13}>13 pt</option>
              <option value={14}>14 pt</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <label>
            <span className="text-[11px] font-semibold text-slate-600">Khổ giấy</span>
            <select
              value={wordOptions.pageSize}
              onChange={(e) =>
                onUpdateWordOptions({ pageSize: e.target.value as 'A4' | 'Letter' })
              }
              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-xs"
            >
              <option value="A4">A4</option>
              <option value="Letter">Letter</option>
            </select>
          </label>
          <label>
            <span className="text-[11px] font-semibold text-slate-600">Lề trang</span>
            <select
              value={wordOptions.marginPreset}
              onChange={(e) =>
                onUpdateWordOptions({
                  marginPreset: e.target.value as WordExportOptions['marginPreset'],
                })
              }
              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-xs"
            >
              <option value="narrow">Hẹp</option>
              <option value="normal">Chuẩn</option>
              <option value="wide">Rộng</option>
            </select>
          </label>
          <label>
            <span className="text-[11px] font-semibold text-slate-600">Giãn dòng</span>
            <select
              value={wordOptions.lineSpacing}
              onChange={(e) =>
                onUpdateWordOptions({
                  lineSpacing: Number(e.target.value) as 1 | 1.15 | 1.5,
                })
              }
              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-xs"
            >
              <option value={1}>1.0</option>
              <option value={1.15}>1.15</option>
              <option value={1.5}>1.5</option>
            </select>
          </label>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
            <span>Kích thước chung hình ảnh</span>
            <span className="font-bold text-blue-700">{wordOptions.imageScalePercent}%</span>
          </div>
          <input
            type="range"
            min={25}
            max={130}
            step={5}
            value={wordOptions.imageScalePercent}
            onChange={(e) =>
              onUpdateWordOptions({ imageScalePercent: Number(e.target.value) })
            }
            className="mt-1 w-full accent-blue-600 cursor-pointer"
          />
        </div>

        <div className="space-y-1.5 pt-1 text-[11px] text-slate-700">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={wordOptions.preserveOriginalStyles}
              onChange={(e) =>
                onUpdateWordOptions({ preserveOriginalStyles: e.target.checked })
              }
              className="accent-indigo-600"
            />
            <span>Giữ nguyên màu chữ, cỡ chữ từ file gốc</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={wordOptions.colorizeLabels}
              onChange={(e) => onUpdateWordOptions({ colorizeLabels: e.target.checked })}
              className="accent-blue-600"
            />
            <span>Tô màu nhãn &ldquo;Câu 1.&rdquo;, &ldquo;A.&rdquo;</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={wordOptions.autoTabOptions}
              onChange={(e) => onUpdateWordOptions({ autoTabOptions: e.target.checked })}
              className="accent-blue-600"
            />
            <span>Căn tab phương án A–D (4/2/1 cột)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={wordOptions.trueFalseTable}
              onChange={(e) => onUpdateWordOptions({ trueFalseTable: e.target.checked })}
              className="accent-blue-600"
            />
            <span>Kẻ bảng 3 cột cho câu Đúng/Sai</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={wordOptions.examHeaderBox}
              onChange={(e) => onUpdateWordOptions({ examHeaderBox: e.target.checked })}
              className="accent-blue-600"
            />
            <span>Thêm khung tiêu đề đề thi</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={wordOptions.pageNumberFooter}
              onChange={(e) => onUpdateWordOptions({ pageNumberFooter: e.target.checked })}
              className="accent-blue-600"
            />
            <span>Đánh số trang chân trang (Trang X / Y)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={wordOptions.pageBreakPerPdfPage}
              onChange={(e) => onUpdateWordOptions({ pageBreakPerPdfPage: e.target.checked })}
              className="accent-blue-600"
            />
            <span>Ngắt trang Word đúng theo từng trang PDF</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={recognitionOptions.keepSolutions}
              onChange={(e) => onUpdateRecognitionOptions({ keepSolutions: e.target.checked })}
              className="accent-emerald-600"
            />
            <span>Giữ phần lời giải (nếu có)</span>
          </label>
        </div>

        {/* Watermark / Header / Footer Cleanup */}
        <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-amber-950">
              🧹 Xóa Watermark · Header · Footer
            </span>
          </div>
          <div className="space-y-1.5 text-[11px] text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={recognitionOptions.removeWatermark}
                onChange={(e) => onUpdateRecognitionOptions({ removeWatermark: e.target.checked })}
                className="accent-amber-600"
              />
              <span>Xóa Watermark (chữ chìm, ảnh mờ, link)</span>
            </label>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={recognitionOptions.removeHeader}
                  onChange={(e) => onUpdateRecognitionOptions({ removeHeader: e.target.checked })}
                  className="accent-amber-600"
                />
                <span>Xóa Header (đầu trang)</span>
              </label>
              {recognitionOptions.removeHeader && (
                <div className="flex items-center gap-1 text-[10px]">
                  <input
                    type="number"
                    min={2}
                    max={30}
                    value={recognitionOptions.headerCutPercent}
                    onChange={(e) =>
                      onUpdateRecognitionOptions({
                        headerCutPercent: Math.max(2, Math.min(30, Number(e.target.value) || 8)),
                      })
                    }
                    className="w-11 rounded border border-amber-300 bg-white px-1 py-0.5 text-center font-bold"
                  />
                  <span>%</span>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={recognitionOptions.removeFooter}
                  onChange={(e) => onUpdateRecognitionOptions({ removeFooter: e.target.checked })}
                  className="accent-amber-600"
                />
                <span>Xóa Footer (chân trang)</span>
              </label>
              {recognitionOptions.removeFooter && (
                <div className="flex items-center gap-1 text-[10px]">
                  <input
                    type="number"
                    min={2}
                    max={30}
                    value={recognitionOptions.footerCutPercent}
                    onChange={(e) =>
                      onUpdateRecognitionOptions({
                        footerCutPercent: Math.max(2, Math.min(30, Number(e.target.value) || 8)),
                      })
                    }
                    className="w-11 rounded border border-amber-300 bg-white px-1 py-0.5 text-center font-bold"
                  />
                  <span>%</span>
                </div>
              )}
            </div>
            {recognitionOptions.removeWatermark && (
              <input
                type="text"
                value={recognitionOptions.watermarkKeywords}
                onChange={(e) =>
                  onUpdateRecognitionOptions({ watermarkKeywords: e.target.value })
                }
                placeholder="Từ khóa watermark (tùy chọn, cách nhau dấu phẩy)"
                className="w-full rounded-lg border border-amber-300 bg-white px-2 py-1 text-[11px] placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
              />
            )}
          </div>
          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              disabled={
                pages.length === 0 ||
                isCleaningPdf ||
                (!recognitionOptions.removeWatermark &&
                  !recognitionOptions.removeHeader &&
                  !recognitionOptions.removeFooter)
              }
              onClick={onCleanPdfPages}
              className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 disabled:opacity-45 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {isCleaningPdf ? 'Đang làm sạch...' : 'Xóa trực tiếp trên PDF'}
            </button>
            {pages.some((p) => p.watermarkCleaned) && (
              <button
                type="button"
                onClick={onRestoreCleanedPages}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                title="Khôi phục ảnh PDF gốc trước khi xóa"
              >
                ↺ Gốc
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Cropped Figures on Active Page */}
      {activePage && activePage.figures.length > 0 && (
        <div className="space-y-2 border-b border-slate-100 pb-3">
          <div className="text-xs font-extrabold text-slate-800">
            Hình cắt Trang {activePage.pageNumber} ({activePage.figures.length})
          </div>
          <div className="grid grid-cols-2 gap-2">
            {activePage.figures.map((fig) => {
              const curPct = fig.displayScalePercent ?? wordOptions.imageScalePercent ?? 80;
              return (
                <div
                  key={fig.id}
                  className="flex flex-col items-center rounded-lg border border-slate-200 bg-slate-50 p-1.5"
                >
                  <img src={fig.dataUrl} alt={fig.label} className="h-14 w-full object-contain" />
                  <input
                    type="range"
                    min={25}
                    max={130}
                    step={5}
                    value={curPct}
                    onChange={(e) => onUpdateFigureScale(fig.id, Number(e.target.value))}
                    className="mt-1 w-full accent-emerald-600 cursor-pointer"
                    title={`Chỉnh cỡ hình ${fig.label} trong Word`}
                  />
                  <div className="mt-0.5 flex w-full items-center justify-between text-[10px]">
                    <span className="font-semibold text-slate-500">{curPct}%</span>
                    <a
                      href={fig.dataUrl}
                      download={`trang_${activePage.pageNumber}_${fig.label}.png`}
                      className="inline-flex items-center gap-0.5 font-bold text-blue-600 hover:underline"
                    >
                      <Download className="h-2.5 w-2.5" /> [[{fig.label}]]
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* QA Error & Confidence Checker */}
      <div ref={qaSectionRef} className="space-y-2 border-b border-slate-100 pb-3">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1 text-xs font-extrabold text-slate-800">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Soát lỗi ({auditSummary.avgConfidence}%)
          </span>
          <button
            type="button"
            onClick={onReaudit}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-0.5 text-[10px] font-semibold hover:bg-slate-100 cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" /> Soát lại
          </button>
        </div>

        <div className="flex gap-1 text-[10px]">
          <button
            type="button"
            onClick={() => setQaFilter('needs_review')}
            className={`rounded-full px-2 py-0.5 font-bold cursor-pointer ${
              qaFilter === 'needs_review' ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            Cần soát ({needsReview.length})
          </button>
          <button
            type="button"
            onClick={() => setQaFilter('all')}
            className={`rounded-full px-2 py-0.5 font-bold cursor-pointer ${
              qaFilter === 'all' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            Tất cả ({auditSummary.questions.length})
          </button>
        </div>

        {shownQs.length > 0 ? (
          <div className="max-h-40 space-y-1.5 overflow-y-auto">
            {shownQs.map((q) => (
              <div key={q.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">
                    {q.indexLabel} · Tr.{q.pageNumber}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      q.confidence >= 88
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {q.confidence}%
                  </span>
                </div>
                {q.issues.map((iss, idx) => (
                  <div key={idx} className="mt-1 flex items-start gap-1 text-[10px] text-amber-800">
                    <AlertTriangle className="h-3 w-3 shrink-0 text-amber-500 mt-0.5" />
                    <span>{iss.message}</span>
                  </div>
                ))}
                <div className="mt-1.5 flex items-center justify-between">
                  {q.issues.length > 0 && (
                    <button
                      type="button"
                      disabled={fixingId === q.id}
                      onClick={async () => {
                        setFixingId(q.id);
                        try {
                          await onFixFormulaWithAi(q.id);
                        } finally {
                          setFixingId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      {fixingId === q.id ? 'Đang sửa...' : 'AI sửa lỗi'}
                    </button>
                  )}
                  <label className="ml-auto flex items-center gap-1 text-[10px] text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={q.reviewed}
                      onChange={() => onToggleReviewed(q.id)}
                      className="accent-emerald-600"
                    />
                    Đã ổn
                  </label>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-1 text-[11px] text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {auditSummary.questions.length === 0
              ? 'Chưa có câu hỏi để soát.'
              : 'Không còn lỗi công thức / thiếu phương án.'}
          </div>
        )}
      </div>

      {/* Additional Export Formats */}
      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
        <button
          type="button"
          disabled={doneCount === 0}
          onClick={onOpenSlideModal}
          className="inline-flex items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-45 cursor-pointer"
        >
          <Presentation className="h-3.5 w-3.5" /> Slide PPTX
        </button>
        <button
          type="button"
          disabled={doneCount === 0}
          onClick={onExportMarkdownZip}
          className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
        >
          <FileArchive className="h-3.5 w-3.5" /> Markdown
        </button>
        <button
          type="button"
          disabled={doneCount === 0}
          onClick={onExportLatexZip}
          className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
        >
          <FileCode2 className="h-3.5 w-3.5" /> XeLaTeX
        </button>
        <button
          type="button"
          disabled={totalFigures === 0}
          onClick={onExportFiguresZip}
          className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
        >
          <Images className="h-3.5 w-3.5" /> Hình ({totalFigures})
        </button>
        <button
          type="button"
          disabled={doneCount === 0}
          onClick={onCopyAllText}
          className="col-span-2 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
        >
          {copiedToast ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" /> Đã sao chép toàn bộ văn bản!
            </>
          ) : (
            <>
              <ClipboardCopy className="h-3.5 w-3.5" /> Sao chép văn bản + LaTeX
            </>
          )}
        </button>
      </div>
    </aside>
  );
};
