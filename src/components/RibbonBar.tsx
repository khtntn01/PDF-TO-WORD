import React, { useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Coffee,
  CopyPlus,
  Crop,
  Eraser,
  Eye,
  EyeOff,
  FileArchive,
  FileCode2,
  FileDown,
  FilePlus2,
  FileText,
  FlaskConical,
  FolderOpen,
  HelpCircle,
  Highlighter,
  ImagePlus,
  KeyRound,
  Layers,
  Minus,
  MousePointer,
  PenTool,
  Presentation,
  RotateCcw,
  RotateCw,
  Scissors,
  ShieldCheck,
  Sparkles,
  Square,
  Stamp,
  StickyNote,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Undo2,
  Zap,
} from 'lucide-react';
import { GEMINI_MODEL_LABELS, validateGeminiKey } from '../engines/geminiEngine';
import type {
  ApiKeyEntry,
  FormulaFormat,
  LicenseActivation,
  PdfEditorTool,
  ProviderMode,
  RecognitionOptions,
  RibbonTab,
  TrialStatus,
  WordExportOptions,
} from '../types';

interface RibbonBarProps {
  activeTab: RibbonTab;
  onSelectTab: (tab: RibbonTab) => void;
  onGoHome: () => void;
  onOpenFiles: () => void;
  onMergeMorePdf: () => void;
  onLoadDemo: () => void;
  provider: ProviderMode;
  onChangeProvider: (p: ProviderMode) => void;
  geminiPreset: string;
  onChangeGeminiPreset: (m: string) => void;
  customModel: string;
  onChangeCustomModel: (m: string) => void;
  validKeyCount: number;
  totalKeyCount: number;
  primaryKeyValue: string;
  onChangePrimaryKey: (val: string) => void;
  onUpdatePrimaryKeyStatus: (status: ApiKeyEntry['status'], message?: string) => void;
  recognitionOptions: RecognitionOptions;
  onUpdateRecognitionOptions: (patch: Partial<RecognitionOptions>) => void;
  onOpenKeyModal: () => void;
  onRecognizeWithGemini: () => void;
  formulaFormat: FormulaFormat;
  onChangeFormulaFormat: (f: FormulaFormat) => void;
  layoutMode: WordExportOptions['layoutMode'];
  onChangeLayoutMode: (m: WordExportOptions['layoutMode']) => void;
  // Foxit Editor tools
  activeTool: PdfEditorTool;
  onSelectTool: (t: PdfEditorTool) => void;
  toolColor: string;
  onChangeToolColor: (c: string) => void;
  strokeWidth: number;
  onChangeStrokeWidth: (w: number) => void;
  fontSize: number;
  onChangeFontSize: (s: number) => void;
  onInsertImageStamp: (dataUrl: string) => void;
  onUndoAnnotation: () => void;
  onClearPageAnnotations: () => void;
  canUndo: boolean;
  // Page Organization tools
  hasActivePage: boolean;
  selectedCount: number;
  pagesCount: number;
  doneCount: number;
  onRotateLeft: () => void;
  onRotateRight: () => void;
  onResetCropPage: () => void;
  onMovePageUp: () => void;
  onMovePageDown: () => void;
  onDuplicatePage: () => void;
  onInsertBlankPage: () => void;
  onDeleteSelectedPages: () => void;
  onExtractSelectedToPdf: () => void;
  onSplitPdfZip: () => void;
  onExportEditedPdf: () => void;
  // Recognition & Export
  isRecognizing: boolean;
  progressText: string;
  onRecognizeCurrent: () => void;
  onRecognizeSelected: () => void;
  onStopRecognition: () => void;
  onAutoDetectFigures: () => void;
  onRemoveShadows: () => void;
  onCleanPdfPages: () => void;
  onOpenSlideModal: () => void;
  onExportWord: () => void;
  onExportMarkdownZip: () => void;
  onExportLatexZip: () => void;
  onOpenManual: () => void;
  onOpenKeyGuide: () => void;
  onOpenCoffee: () => void;
  onScrollToQa: () => void;
  imageScalePercent: number;
  onChangeImageScalePercent: (pct: number) => void;
  license: LicenseActivation | null;
  trialStatus: TrialStatus;
}

export const RibbonBar: React.FC<RibbonBarProps> = ({
  activeTab,
  onSelectTab,
  onGoHome,
  onOpenFiles,
  onMergeMorePdf,
  onLoadDemo,
  provider,
  onChangeProvider,
  geminiPreset,
  onChangeGeminiPreset,
  customModel,
  onChangeCustomModel,
  validKeyCount,
  totalKeyCount,
  primaryKeyValue,
  onChangePrimaryKey,
  onUpdatePrimaryKeyStatus,
  recognitionOptions,
  onUpdateRecognitionOptions,
  onOpenKeyModal,
  onRecognizeWithGemini,
  formulaFormat,
  onChangeFormulaFormat,
  layoutMode,
  onChangeLayoutMode,
  activeTool,
  onSelectTool,
  toolColor,
  onChangeToolColor,
  strokeWidth,
  onChangeStrokeWidth,
  fontSize,
  onChangeFontSize,
  onInsertImageStamp,
  onUndoAnnotation,
  onClearPageAnnotations,
  canUndo,
  hasActivePage,
  selectedCount,
  pagesCount,
  doneCount,
  onRotateLeft,
  onRotateRight,
  onResetCropPage,
  onMovePageUp,
  onMovePageDown,
  onDuplicatePage,
  onInsertBlankPage,
  onDeleteSelectedPages,
  onExtractSelectedToPdf,
  onSplitPdfZip,
  onExportEditedPdf,
  isRecognizing,
  progressText,
  onRecognizeCurrent,
  onRecognizeSelected,
  onStopRecognition,
  onAutoDetectFigures,
  onRemoveShadows,
  onCleanPdfPages,
  onOpenSlideModal,
  onExportWord,
  onExportMarkdownZip,
  onExportLatexZip,
  onOpenManual,
  onOpenKeyGuide,
  onOpenCoffee,
  onScrollToQa,
  imageScalePercent,
  onChangeImageScalePercent,
  license,
  trialStatus,
}) => {
  const stampInputRef = useRef<HTMLInputElement>(null);
  const [showKeyText, setShowKeyText] = useState(false);
  const [keyCheckMsg, setKeyCheckMsg] = useState('');

  const tabs: Array<{ id: RibbonTab; label: string }> = [
    { id: 'home', label: 'Trang chủ' },
    { id: 'edit_pdf', label: 'Chỉnh sửa PDF (Foxit)' },
    { id: 'organize', label: 'Chọn · Cắt · Nối trang' },
    { id: 'api_key', label: '🔑 Cấu hình API Key' },
  ];

  const ribbonBtn = (
    onClick: () => void,
    icon: React.ReactNode,
    label: string,
    active = false,
    disabled = false,
    accent = ''
  ) => (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex flex-col items-center justify-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 ${
        active
          ? 'bg-blue-600 text-white shadow-xs'
          : accent || 'text-slate-700 hover:bg-slate-100'
      }`}
    >
      {icon}
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white shadow-2xs">
      {/* Row 1: Logo + Ribbon Tabs + Global Quick Utilities */}
      <div className="mx-auto flex max-w-[1680px] flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-1.5">
        <button
          type="button"
          onClick={onGoHome}
          title="Về trang chủ khi mới mở phần mềm"
          className="flex items-center gap-2 rounded-xl px-1.5 py-1 hover:bg-slate-100 cursor-pointer"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-teal-600 text-xs font-black text-white shadow-xs">
            BHT
          </div>
          <div className="text-left leading-tight">
            <div className="text-sm font-extrabold text-slate-900">BHT pdf to word</div>
            <div className="text-[10px] font-medium text-slate-500">v3.0 Studio</div>
          </div>
        </button>

        {/* Foxit-style Ribbon Tab Headers */}
        <nav className="ml-2 flex flex-wrap items-center gap-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                activeTab === t.id
                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {/* Right Side: Mode Status Pill + Help + Coffee */}
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectTab('api_key')}
            title="Nhấn để mở menu Cấu hình API Key & Bộ đọc AI"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold cursor-pointer ${
              provider === 'gemini'
                ? 'border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5 text-amber-500" />
            <span>
              {provider === 'gemini'
                ? `✨ AI Gemini (${validKeyCount}/${totalKeyCount} Key)`
                : provider === 'offline_doc'
                ? '📄 Văn bản (0 Key)'
                : '⚡ Đọc trên máy (0 Key)'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenManual}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <BookOpen className="h-3.5 w-3.5 text-blue-600" />
            Trợ giúp
          </button>

          <button
            type="button"
            onClick={onOpenCoffee}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold cursor-pointer ${
              license?.status === 'active'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : trialStatus.isExpired
                ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
                : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
            }`}
          >
            <Coffee className="h-3.5 w-3.5" />
            <span>Mời ly cafe</span>
            <span
              className={`ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                license?.status === 'active'
                  ? 'bg-emerald-600 text-white'
                  : trialStatus.isExpired
                  ? 'bg-rose-600 text-white'
                  : 'bg-amber-200 text-amber-900'
              }`}
            >
              {license?.status === 'active'
                ? 'PRO'
                : trialStatus.isExpired
                ? 'Hết hạn'
                : `${trialStatus.daysRemaining} ngày`}
            </span>
          </button>
        </div>
      </div>

      {/* Row 2: Contextual Ribbon Strip */}
      <div className="mx-auto flex max-w-[1680px] flex-wrap items-center gap-1.5 bg-slate-50/70 px-3 py-1.5">
        {activeTab === 'home' && (
          <>
            {ribbonBtn(onOpenFiles, <FolderOpen className="h-4 w-4 text-blue-600" />, 'Mở PDF / Ảnh')}
            {ribbonBtn(onMergeMorePdf, <Layers className="h-4 w-4 text-indigo-600" />, 'Nối thêm PDF')}
            {ribbonBtn(onLoadDemo, <FlaskConical className="h-4 w-4 text-emerald-600" />, 'Đề mẫu')}
            <div className="mx-1 h-8 w-px bg-slate-200" />
            {isRecognizing ? (
              ribbonBtn(
                onStopRecognition,
                <Square className="h-4 w-4 text-rose-600 fill-current" />,
                `Dừng (${progressText})`,
                false,
                false,
                'bg-rose-50 text-rose-700 hover:bg-rose-100'
              )
            ) : (
              <>
                {ribbonBtn(
                  onRecognizeSelected,
                  <Zap className="h-4 w-4 text-blue-600" />,
                  `Chuyển ${selectedCount} trang chọn`,
                  false,
                  selectedCount === 0,
                  'bg-blue-50 text-blue-700 hover:bg-blue-100'
                )}
                {ribbonBtn(
                  onRecognizeCurrent,
                  <Zap className="h-4 w-4 text-amber-500" />,
                  'Đọc trang này',
                  false,
                  !hasActivePage
                )}
                {ribbonBtn(
                  onRecognizeWithGemini,
                  <Sparkles className="h-4 w-4 text-indigo-600" />,
                  selectedCount > 1 ? `Đọc ${selectedCount} trang AI` : 'Đọc bằng AI',
                  false,
                  selectedCount === 0 && !hasActivePage,
                  'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                )}
              </>
            )}
            <div className="mx-1 h-8 w-px bg-slate-200" />
            {ribbonBtn(onAutoDetectFigures, <Scissors className="h-4 w-4 text-rose-500" />, 'Tự tách hình', false, !hasActivePage)}
            {ribbonBtn(() => onSelectTool('crop_figure'), <Crop className="h-4 w-4 text-emerald-600" />, 'Khoanh / Kéo hình', activeTool === 'crop_figure', !hasActivePage)}
            {ribbonBtn(onRemoveShadows, <Sparkles className="h-4 w-4 text-amber-500" />, 'Khử bóng ảnh', false, !hasActivePage)}
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px]">
              <span className="font-semibold text-slate-600">Cỡ hình Word:</span>
              <input
                type="range"
                min={25}
                max={130}
                step={5}
                value={imageScalePercent}
                onChange={(e) => onChangeImageScalePercent(Number(e.target.value))}
                className="w-16 accent-blue-600 cursor-pointer"
                title="Điều chỉnh kích thước hình ảnh trong file Word"
              />
              <span className="w-9 font-bold text-blue-700">{imageScalePercent}%</span>
            </div>
            {ribbonBtn(onScrollToQa, <ShieldCheck className="h-4 w-4 text-teal-600" />, 'Soát lỗi câu', false, doneCount === 0)}
            <div className="mx-1 h-8 w-px bg-slate-200" />
            {ribbonBtn(
              onExportEditedPdf,
              <FileDown className="h-4 w-4 text-rose-600" />,
              'Xuất PDF đã sửa',
              false,
              pagesCount === 0
            )}
            {ribbonBtn(onOpenSlideModal, <Presentation className="h-4 w-4 text-indigo-600" />, 'Slide HTML/PPTX', false, doneCount === 0)}
            {ribbonBtn(onExportMarkdownZip, <FileArchive className="h-4 w-4 text-slate-600" />, 'Markdown (.zip)', false, doneCount === 0)}
            {ribbonBtn(onExportLatexZip, <FileCode2 className="h-4 w-4 text-slate-600" />, 'XeLaTeX (.zip)', false, doneCount === 0)}
            {ribbonBtn(
              onExportWord,
              <FileText className="h-4 w-4 text-white" />,
              'Xuất Word (.docx)',
              false,
              doneCount === 0,
              'bg-blue-600 text-white hover:bg-blue-700'
            )}
            <div className="ml-auto flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-white px-2.5 py-1 text-xs text-slate-700">
              <span className="font-bold text-blue-800">Cài đặt xuất kết quả:</span>
              <select
                aria-label="Chế độ giữ bố cục"
                value={layoutMode}
                onChange={(e) => onChangeLayoutMode(e.target.value as WordExportOptions['layoutMode'])}
                className="rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
                title="Chế độ giữ bố cục khi xuất Word (.docx)"
              >
                <option value="preserve_layout">Giữ bố cục PDF</option>
                <option value="exam_standard">Chuẩn hóa đề thi</option>
                <option value="exact_page_image">Giữ 100% trang gốc (Word sửa được)</option>
              </select>
              <span className="font-semibold text-slate-500">Công thức:</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                {(
                  [
                    { id: 'equation', label: 'Equation' },
                    { id: 'mathtype', label: '⭐ MathType' },
                    { id: 'latex', label: 'LaTeX' },
                    { id: 'inline_code', label: 'Kèm mã' },
                    { id: 'both', label: 'Cả 2' },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => onChangeFormulaFormat(fmt.id)}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                      formulaFormat === fmt.id ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-200/70'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {activeTab === 'edit_pdf' && (
          <>
            {ribbonBtn(() => onSelectTool('select'), <MousePointer className="h-4 w-4" />, 'Chọn / Kéo', activeTool === 'select')}
            {ribbonBtn(() => onSelectTool('text'), <Type className="h-4 w-4 text-blue-600" />, 'Thêm chữ', activeTool === 'text')}
            {ribbonBtn(() => onSelectTool('highlight'), <Highlighter className="h-4 w-4 text-amber-500" />, 'Highlight', activeTool === 'highlight')}
            {ribbonBtn(() => onSelectTool('underline'), <Underline className="h-4 w-4 text-emerald-600" />, 'Gạch chân', activeTool === 'underline')}
            {ribbonBtn(() => onSelectTool('strike'), <Strikethrough className="h-4 w-4 text-rose-600" />, 'Gạch ngang', activeTool === 'strike')}
            {ribbonBtn(() => onSelectTool('pen'), <PenTool className="h-4 w-4 text-indigo-600" />, 'Bút vẽ', activeTool === 'pen')}
            {ribbonBtn(() => onSelectTool('rect'), <Square className="h-4 w-4 text-blue-700" />, 'Hình chữ nhật', activeTool === 'rect')}
            {ribbonBtn(() => onSelectTool('ellipse'), <Circle className="h-4 w-4 text-teal-600" />, 'Hình elip', activeTool === 'ellipse')}
            {ribbonBtn(() => onSelectTool('arrow'), <ArrowUpRight className="h-4 w-4 text-rose-600" />, 'Mũi tên', activeTool === 'arrow')}
            {ribbonBtn(() => onSelectTool('line'), <Minus className="h-4 w-4 text-slate-700" />, 'Đoạn thẳng', activeTool === 'line')}
            {ribbonBtn(() => onSelectTool('whiteout'), <Eraser className="h-4 w-4 text-slate-500" />, 'Xóa trắng', activeTool === 'whiteout')}
            {ribbonBtn(() => onSelectTool('note'), <StickyNote className="h-4 w-4 text-amber-500" />, 'Ghi chú', activeTool === 'note')}
            {ribbonBtn(() => stampInputRef.current?.click(), <ImagePlus className="h-4 w-4 text-emerald-700" />, 'Chèn ảnh/Chữ ký')}
            {ribbonBtn(() => onSelectTool('watermark'), <Stamp className="h-4 w-4 text-purple-600" />, 'Đóng dấu', activeTool === 'watermark')}
            <input
              ref={stampInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  const reader = new FileReader();
                  reader.onload = () => onInsertImageStamp(String(reader.result));
                  reader.readAsDataURL(file);
                }
                e.target.value = '';
              }}
            />
            <div className="mx-1 h-8 w-px bg-slate-200" />
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs">
              <label className="flex items-center gap-1">
                <span>Màu</span>
                <input
                  type="color"
                  value={toolColor}
                  onChange={(e) => onChangeToolColor(e.target.value)}
                  className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                />
              </label>
              <label className="flex items-center gap-1">
                <span>Nét</span>
                <select
                  value={strokeWidth}
                  onChange={(e) => onChangeStrokeWidth(Number(e.target.value))}
                  className="rounded border border-slate-200 px-1 py-0.5 text-xs"
                >
                  <option value={2}>Mảnh</option>
                  <option value={4}>Vừa</option>
                  <option value={7}>Đậm</option>
                </select>
              </label>
              <label className="flex items-center gap-1">
                <span>Cỡ chữ</span>
                <select
                  value={fontSize}
                  onChange={(e) => onChangeFontSize(Number(e.target.value))}
                  className="rounded border border-slate-200 px-1 py-0.5 text-xs"
                >
                  <option value={14}>14</option>
                  <option value={18}>18</option>
                  <option value={24}>24</option>
                  <option value={32}>32</option>
                </select>
              </label>
            </div>
            {ribbonBtn(onUndoAnnotation, <Undo2 className="h-4 w-4" />, 'Hoàn tác', false, !canUndo)}
            {ribbonBtn(onClearPageAnnotations, <Trash2 className="h-4 w-4 text-rose-600" />, 'Xóa hết nét', false, !hasActivePage)}
            {ribbonBtn(onCleanPdfPages, <Sparkles className="h-4 w-4 text-amber-600" />, 'Xóa WM / H-F', false, pagesCount === 0)}
            {ribbonBtn(onExportEditedPdf, <FileDown className="h-4 w-4 text-blue-600" />, 'Lưu PDF mới', false, pagesCount === 0)}
          </>
        )}

        {activeTab === 'organize' && (
          <>
            {ribbonBtn(onMergeMorePdf, <Layers className="h-4 w-4 text-indigo-600" />, 'Nối thêm PDF')}
            {ribbonBtn(onInsertBlankPage, <FilePlus2 className="h-4 w-4 text-emerald-600" />, 'Chèn trang trắng')}
            {ribbonBtn(onDuplicatePage, <CopyPlus className="h-4 w-4 text-blue-600" />, 'Nhân bản trang', false, !hasActivePage)}
            <div className="mx-1 h-8 w-px bg-slate-200" />
            {ribbonBtn(onRotateLeft, <RotateCcw className="h-4 w-4" />, 'Xoay trái 90°', false, !hasActivePage)}
            {ribbonBtn(onRotateRight, <RotateCw className="h-4 w-4" />, 'Xoay phải 90°', false, !hasActivePage)}
            {ribbonBtn(() => onSelectTool('crop_page'), <Crop className="h-4 w-4 text-amber-600" />, 'Cắt khung trang', activeTool === 'crop_page', !hasActivePage)}
            {ribbonBtn(onResetCropPage, <Undo2 className="h-4 w-4 text-slate-600" />, 'Khôi phục khung', false, !hasActivePage)}
            <div className="mx-1 h-8 w-px bg-slate-200" />
            {ribbonBtn(onMovePageUp, <span className="text-sm font-bold">↑</span>, 'Đưa lên', false, !hasActivePage)}
            {ribbonBtn(onMovePageDown, <span className="text-sm font-bold">↓</span>, 'Đưa xuống', false, !hasActivePage)}
            {ribbonBtn(onDeleteSelectedPages, <Trash2 className="h-4 w-4 text-rose-600" />, `Xóa (${selectedCount})`, false, selectedCount === 0)}
            <div className="mx-1 h-8 w-px bg-slate-200" />
            {ribbonBtn(onExtractSelectedToPdf, <FileDown className="h-4 w-4 text-blue-600" />, `Cắt ${selectedCount} trang → PDF`, false, selectedCount === 0)}
            {ribbonBtn(onSplitPdfZip, <FileArchive className="h-4 w-4 text-purple-600" />, 'Tách PDF (.zip)', false, pagesCount === 0)}
          </>
        )}

        {activeTab === 'api_key' && (
          <div className="flex w-full flex-wrap items-center gap-3 py-1 text-xs">
            {/* Mode Choice */}
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
              <button
                type="button"
                onClick={() => onChangeProvider('offline')}
                className={`rounded-lg px-2.5 py-1.5 font-bold cursor-pointer ${
                  provider === 'offline' ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                ⚡ Đọc trên máy (0 Key)
              </button>
              <button
                type="button"
                onClick={() => onChangeProvider('offline_doc')}
                className={`rounded-lg px-2.5 py-1.5 font-bold cursor-pointer ${
                  provider === 'offline_doc' ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                📄 Văn bản (0 Key)
              </button>
              <button
                type="button"
                onClick={() => onChangeProvider('gemini')}
                className={`rounded-lg px-2.5 py-1.5 font-bold cursor-pointer ${
                  provider === 'gemini' ? 'bg-indigo-600 text-white' : 'text-indigo-700 hover:bg-indigo-50'
                }`}
              >
                ✨ AI Gemini (Chính xác cao công thức &amp; 2 cột)
              </button>
            </div>

            {/* Model Selector */}
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Model:</span>
              <select
                value={geminiPreset}
                onChange={(e) => onChangeGeminiPreset(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
              >
                {GEMINI_MODEL_LABELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                <option value="custom">➕ Tự nhập model…</option>
              </select>
              {geminiPreset === 'custom' && (
                <input
                  type="text"
                  value={customModel}
                  onChange={(e) => onChangeCustomModel(e.target.value)}
                  placeholder="Tên model..."
                  className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              )}
            </div>

            {/* Primary API Key Input + Check */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-2.5 py-1">
              <KeyRound className="h-4 w-4 text-amber-600" />
              <input
                type={showKeyText ? 'text' : 'password'}
                value={primaryKeyValue}
                onChange={(e) => {
                  setKeyCheckMsg('');
                  onChangePrimaryKey(e.target.value);
                }}
                placeholder="Dán Gemini API Key chính (AIzaSy...)"
                className="w-60 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => setShowKeyText((v) => !v)}
                className="rounded-lg border border-slate-300 bg-white p-1.5 hover:bg-slate-100 cursor-pointer"
                title={showKeyText ? 'Ẩn Key' : 'Hiện Key'}
              >
                {showKeyText ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={async () => {
                  setKeyCheckMsg('Đang kiểm tra...');
                  const res = await validateGeminiKey(primaryKeyValue);
                  setKeyCheckMsg(res.message);
                  onUpdatePrimaryKeyStatus(res.status, res.message);
                  if (res.status === 'valid') {
                    onChangeProvider('gemini');
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-bold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Kiểm tra &amp; Bật AI
              </button>
              {keyCheckMsg && (
                <span className="font-semibold text-slate-700">{keyCheckMsg}</span>
              )}
            </div>

            {/* Pool & Guide + Sharpness */}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <select
                value={recognitionOptions.sharpness}
                onChange={(e) =>
                  onUpdateRecognitionOptions({
                    sharpness: e.target.value as RecognitionOptions['sharpness'],
                  })
                }
                title="Độ nét ảnh gửi AI"
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold"
              >
                <option value="medium">Độ nét: Vừa</option>
                <option value="high">Độ nét: Cao</option>
                <option value="ultra">Độ nét: Rất cao</option>
              </select>

              <button
                type="button"
                onClick={onOpenKeyModal}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 font-bold text-white hover:bg-amber-600 cursor-pointer"
              >
                <Zap className="h-3.5 w-3.5" />
                Kho nhiều Key ({validKeyCount}/8)
              </button>

              <button
                type="button"
                onClick={onOpenKeyGuide}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                Lấy Key miễn phí
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
  );
};
