import React, { useEffect, useState } from 'react';
import katex from 'katex';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Maximize2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import { APP_INFO } from '../config/appInfo';
import { validateGeminiKey } from '../engines/geminiEngine';
import {
  activateLicenseWithGoogleSheet,
  buildKeysCsvContent,
  checkForAppUpdate,
  clearSavedLicense,
  createKeysInGoogleSheet,
  fetchKeysFromGoogleSheet,
  generateLicenseBatch,
  getOrCreateDeviceId,
  GOOGLE_APPS_SCRIPT_TEMPLATE,
  isAppsScriptUrl,
  loadLicenseConfig,
  loadSavedLicense,
  saveLicenseConfig,
  updateKeyStatusInGoogleSheet,
} from '../engines/licenseEngine';
import {
  exportSlidesToPptxBlob,
  generateOfflineRevealHtml,
  parseSlideScript,
} from '../engines/slideAndZipExporter';
import type {
  ApiKeyEntry,
  AppUpdateCheckResult,
  GoogleSheetKeyRecord,
  GoogleSheetLicenseConfig,
  LicenseActivation,
  PageItem,
  SlideTheme,
} from '../types';
import { triggerBlobDownload } from '../utils/storage';

/* ==================== 1. MULTI-KEY POOL MODAL ==================== */
interface KeyPoolModalProps {
  open: boolean;
  onClose: () => void;
  keys: ApiKeyEntry[];
  onSaveKeys: (keys: ApiKeyEntry[]) => void;
}

export const KeyPoolModal: React.FC<KeyPoolModalProps> = ({
  open,
  onClose,
  keys,
  onSaveKeys,
}) => {
  const [draft, setDraft] = useState<ApiKeyEntry[]>(keys);
  const [bulkText, setBulkText] = useState('');
  const [showBulk, setShowBulk] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(keys.length > 0 ? keys : [{ id: 'k1', key: '', status: 'untested' }]);
      setBulkText(keys.map((k) => k.key).filter(Boolean).join('\n'));
    }
  }, [open, keys]);

  if (!open) return null;

  const handleAddKey = () => {
    if (draft.length >= 8) return;
    setDraft([...draft, { id: `k-${Date.now()}`, key: '', status: 'untested' }]);
  };

  const handleCheckAll = async () => {
    setChecking(true);
    const updated = await Promise.all(
      draft.map(async (entry) => {
        if (!entry.key.trim()) return entry;
        const res = await validateGeminiKey(entry.key);
        return { ...entry, status: res.status, message: res.message };
      })
    );
    setDraft(updated);
    setChecking(false);
  };

  const applyBulk = () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 8);
    setDraft(
      lines.length > 0
        ? lines.map((k, idx) => ({ id: `kb-${idx}-${Date.now()}`, key: k, status: 'untested' }))
        : [{ id: 'k1', key: '', status: 'untested' }]
    );
    setShowBulk(false);
  };

  const handleSave = () => {
    const clean = draft.filter((k) => k.key.trim().length > 0).slice(0, 8);
    onSaveKeys(clean);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-amber-500" />
            <h3 className="text-base font-bold text-slate-900">
              Quản lý API Key &amp; Key dự phòng (Tối đa 8 Key song song)
            </h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-3 rounded-xl bg-blue-50 p-3 text-xs text-blue-900">
          Mỗi Key chạy 1 trang song song và tự động chuyển Key dự phòng khi gặp lỗi hết hạn mức (429).
          Nên tạo Key từ các tài khoản Gmail cá nhân khác nhau tại{' '}
          <a
            href="https://aistudio.google.com/app/apikey"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 font-bold underline"
          >
            Google AI Studio <ExternalLink className="h-3 w-3" />
          </a>
          . Key chỉ lưu trong trình duyệt trên máy bạn.
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={draft.length >= 8}
            onClick={handleAddKey}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Thêm Key ({draft.length}/8)
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={handleCheckAll}
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
          >
            <Search className="h-3.5 w-3.5" /> {checking ? 'Đang kiểm tra...' : 'Kiểm tra tất cả Key'}
          </button>
          <button
            type="button"
            onClick={() => setShowBulk(!showBulk)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            {showBulk ? 'Ẩn nhập nhanh' : 'Dán / sửa nhanh dạng văn bản (mỗi dòng 1 Key)'}
          </button>
          <button
            type="button"
            onClick={() => setDraft([{ id: 'k1', key: '', status: 'untested' }])}
            className="ml-auto inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" /> Xóa tất cả
          </button>
        </div>

        {showBulk ? (
          <div className="mt-3 flex flex-col gap-2">
            <textarea
              rows={6}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder="AIzaSy...&#10;AIzaSy..."
              className="w-full rounded-xl border border-slate-300 p-2.5 font-mono text-xs"
            />
            <button
              type="button"
              onClick={applyBulk}
              className="self-end rounded-xl bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              Áp dụng danh sách
            </button>
          </div>
        ) : (
          <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
            {draft.map((item, idx) => (
              <div key={item.id} className="flex items-center gap-2">
                <span className="w-12 text-xs font-semibold text-slate-500">Key #{idx + 1}</span>
                <input
                  type="password"
                  value={item.key}
                  onChange={(e) => {
                    const next = [...draft];
                    next[idx] = { ...item, key: e.target.value, status: 'untested', message: undefined };
                    setDraft(next);
                  }}
                  placeholder="Dán Gemini API Key (AIzaSy...)"
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 font-mono text-xs"
                />
                {item.status === 'valid' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" /> Hợp lệ
                  </span>
                )}
                {item.status === 'invalid' && (
                  <span title={item.message} className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600">
                    <XCircle className="h-4 w-4" /> Lỗi
                  </span>
                )}
                {item.status === 'quota' && (
                  <span className="text-[11px] font-semibold text-amber-600">Hết 429</span>
                )}
                <button
                  type="button"
                  onClick={() => setDraft(draft.filter((_, i) => i !== idx))}
                  className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
          >
            Lưu danh sách Key
          </button>
        </div>
      </div>
    </div>
  );
};

/* ==================== 2. SLIDE PRESENTATION MODAL ==================== */
interface SlideModalProps {
  open: boolean;
  onClose: () => void;
  script: string;
  onChangeScript: (s: string) => void;
  pages: PageItem[];
}

export const SlideModal: React.FC<SlideModalProps> = ({
  open,
  onClose,
  script,
  onChangeScript,
  pages,
}) => {
  const [theme, setTheme] = useState<SlideTheme>('deep_sea');
  const [hideAnswers, setHideAnswers] = useState(false);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);
  const [isExportingPptx, setIsExportingPptx] = useState(false);
  const stageRef = React.useRef<HTMLDivElement>(null);

  if (!open) return null;

  const slides = parseSlideScript(script, pages, hideAnswers);
  const cur = slides[Math.min(slideIdx, Math.max(0, slides.length - 1))];
  const origPage = cur?.sourcePageNumber
    ? pages.find((p) => p.pageNumber === cur.sourcePageNumber)
    : pages[0];

  const themeClass =
    theme === 'deep_sea'
      ? 'bg-slate-900 text-slate-50'
      : theme === 'emerald'
      ? 'bg-emerald-950 text-emerald-50'
      : 'bg-purple-950 text-purple-50';

  const renderMathHtml = (text: string) =>
    text
      .replace(/\$\$([\s\S]+?)\$\$/g, (_, e) =>
        katex.renderToString(e, { displayMode: true, throwOnError: false })
      )
      .replace(/\$([^$\n]+?)\$/g, (_, e) =>
        katex.renderToString(e, { displayMode: false, throwOnError: false })
      );

  const renderMathLine = (line: string) => {
    return (
      <div
        className="my-1.5 text-base leading-relaxed"
        dangerouslySetInnerHTML={{ __html: renderMathHtml(line) }}
      />
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3">
      <div className="flex h-[90vh] w-full max-w-6xl flex-col rounded-2xl bg-white shadow-2xl overflow-hidden">
        {/* Top Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-800">Trình chiếu &amp; Chỉnh sửa Slide</h3>
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
              {(
                [
                  { id: 'deep_sea', label: 'Biển sâu' },
                  { id: 'emerald', label: 'Xanh lá' },
                  { id: 'plum', label: 'Tím mận' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTheme(t.id)}
                  className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                    theme === t.id ? 'bg-blue-600 text-white' : 'text-slate-600'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setHideAnswers((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                hideAnswers
                  ? 'border-amber-400 bg-amber-50 text-amber-800'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {hideAnswers ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              Giấu đáp án
            </button>
            <button
              type="button"
              onClick={() => setCompareOriginal((v) => !v)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                compareOriginal
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              Đối chiếu bản gốc
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => stageRef.current?.requestFullscreen?.()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" /> ▶ Toàn màn hình
            </button>
            <button
              type="button"
              onClick={() => {
                const html = generateOfflineRevealHtml(script, pages, theme, hideAnswers);
                triggerBlobDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), 'trinh_chieu_de_thi.html');
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> HTML (Reveal.js)
            </button>
            <button
              type="button"
              disabled={isExportingPptx}
              onClick={async () => {
                setIsExportingPptx(true);
                try {
                  const blob = await exportSlidesToPptxBlob(script, pages, theme, hideAnswers);
                  triggerBlobDownload(blob, 'trinh_chieu_de_thi.pptx');
                } finally {
                  setIsExportingPptx(false);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> {isExportingPptx ? 'Đang xuất...' : 'PowerPoint (.pptx)'}
            </button>
            <button onClick={onClose} className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 cursor-pointer">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
          {/* Left Editor */}
          <div className="flex flex-col border-r border-slate-200 p-3 lg:col-span-4 overflow-hidden">
            <div className="mb-1.5 text-xs font-semibold text-slate-600">
              Sửa trực tiếp nội dung slide (dùng <code>---slide---</code> để ngắt slide)
            </div>
            <textarea
              value={script}
              onChange={(e) => onChangeScript(e.target.value)}
              className="flex-1 resize-none rounded-xl border border-slate-300 bg-slate-50 p-2.5 font-mono text-xs focus:border-blue-500 focus:bg-white focus:outline-none"
            />
          </div>

          {/* Right Stage */}
          <div className="flex flex-col p-4 lg:col-span-8 overflow-auto bg-slate-100">
            <div className={`grid flex-1 gap-3 ${compareOriginal ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <div
                ref={stageRef}
                className={`flex flex-col justify-between rounded-2xl p-7 shadow-lg ${themeClass}`}
              >
                <div>
                  <h4
                    className="mb-4 text-xl font-bold text-sky-300"
                    dangerouslySetInnerHTML={{ __html: renderMathHtml(cur?.title || 'Trống') }}
                  />
                  <div className="space-y-1">
                    {cur?.bodyLines.map((line, i) => (
                      <React.Fragment key={i}>{renderMathLine(line)}</React.Fragment>
                    ))}
                  </div>
                  {cur && cur.figures.length > 0 && (
                    <div className="mt-4 flex flex-wrap justify-center gap-3">
                      {cur.figures.map((f) => (
                        <img
                          key={f.id}
                          src={f.dataUrl}
                          alt={f.label}
                          className="max-h-52 rounded-xl bg-white p-2"
                        />
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-6 flex items-center justify-between border-t border-white/15 pt-3 text-xs opacity-80">
                  <span>
                    Slide {Math.min(slideIdx + 1, Math.max(1, slides.length))} / {Math.max(1, slides.length)}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={slideIdx <= 0}
                      onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                      className="rounded-lg bg-white/15 px-3 py-1 hover:bg-white/25 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="inline h-4 w-4" /> Trước
                    </button>
                    <button
                      type="button"
                      disabled={slideIdx >= slides.length - 1}
                      onClick={() => setSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
                      className="rounded-lg bg-white/15 px-3 py-1 hover:bg-white/25 disabled:opacity-40 cursor-pointer"
                    >
                      Tiếp <ChevronRight className="inline h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              {compareOriginal && origPage && (
                <div className="overflow-auto rounded-2xl border border-slate-300 bg-white p-2">
                  <div className="mb-1 text-center text-xs font-semibold text-slate-500">
                    Bản gốc Trang {origPage.pageNumber}
                  </div>
                  <img src={origPage.previewDataUrl} alt="Original" className="w-full h-auto" />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ==================== 3. 7-TAB USER MANUAL MODAL ==================== */
export const UserManualModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const [tab, setTab] = useState(0);
  if (!open) return null;

  const tabs = [
    {
      title: '🧭 Chi tiết các Menu & Nút',
      body: (
        <div className="space-y-2.5 text-xs leading-relaxed text-slate-700">
          <div className="rounded-lg border border-slate-200 bg-white p-2.5">
            <p className="font-bold text-blue-700">1. Thanh menu cửa sổ (Trên cùng ứng dụng Windows)</p>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li><strong>Tệp:</strong> gồm <em>Về trang chủ</em> (đưa màn hình về trạng thái ban đầu), <em>Tải lại ứng dụng</em> (<code>Ctrl+R</code>), <em>Thoát</em> (<code>Alt+F4</code>).</li>
              <li><strong>Trợ giúp:</strong> mở cửa sổ <em>Hướng dẫn chi tiết từng chức năng, từng menu</em> và thông tin phiên bản <strong>BHT pdf to word</strong>.</li>
              <li><strong>Mời ly cafe:</strong> hiển thị thông tin phiên bản, nút kiểm tra cập nhật, khung nhập Key kích hoạt bản quyền, công cụ tạo &amp; quản lý Key qua Google Sheet cùng mã BIDV VietQR ủng hộ tác giả Bùi Hoàng Thuận.</li>
            </ul>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-2.5">
            <p className="font-bold text-blue-700">2. Thanh công cụ Ribbon kiểu Foxit PhantomPDF</p>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li><strong>Logo BHT pdf to word:</strong> bấm vào bất kỳ lúc nào để quay về màn hình trang chủ ban đầu.</li>
              <li><strong>Tab Trang chủ:</strong> Mở PDF/Ảnh, Nối thêm PDF, Đề mẫu, Đọc trang/nhiều trang, Đọc bằng AI, Tự tách hình, Khoanh/Kéo hình, Khử bóng ảnh, Cỡ hình Word, Soát lỗi câu, Slide HTML/PPTX, Markdown/XeLaTeX (.zip), Xuất PDF đã sửa, Xuất Word (.docx) và phần <em>Cài đặt xuất kết quả · Công thức</em> (Equation, ⭐ MathType, LaTeX, Kèm mã, Cả 2 — cập nhật trực tiếp lên khung xem trước).</li>
              <li><strong>Tab Chỉnh sửa PDF (Foxit):</strong> Chọn/Kéo, Thêm chữ (TextBox tiếng Việt), Highlight, Gạch chân, Gạch ngang, Bút vẽ tự do, Hình chữ nhật/Elip/Mũi tên/Đoạn thẳng, Xóa trắng (Whiteout), Ghi chú (Sticky Note), Chèn ảnh/Chữ ký, Đóng dấu Watermark, Hoàn tác, Lưu PDF mới.</li>
              <li><strong>Tab Chọn · Cắt · Nối trang:</strong> Nối nhiều file PDF, Chèn trang trắng, Nhân bản trang, Xoay trái/phải 90°, Cắt khung trang (Crop Page), Đưa lên/xuống thứ tự trang, Xóa trang, Trích xuất trang chọn thành PDF mới, Tách PDF theo phần (.zip).</li>
              <li><strong>Tab 🔑 Cấu hình API Key (menu riêng):</strong> Chuyển nhanh giữa <em>Đọc trên máy (0 Key)</em> và <em>AI Gemini</em>, dán/kiểm tra API Key chính, chọn Model Gemini, mở kho 8 Key song song và hướng dẫn lấy Key miễn phí.</li>
            </ul>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-2.5">
            <p className="font-bold text-blue-700">3. Không gian làm việc 3 vùng &amp; Xem trước song song</p>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li><strong>Cột trái (Trang tài liệu):</strong> chọn trang, nhập khoảng trang (<code>1-3, 5</code>), xoay/sắp xếp lại trang, xem lớn (🔍).</li>
              <li><strong>Giữa (Xem trước song song PDF gốc ↔ Word chuyển đổi):</strong> đối chiếu trực tiếp trang PDF gốc bên trái với trang Word đã căn lề, bảng, công thức KaTeX và hình cắt bên phải trước khi xuất file, hoặc chuyển sang chế độ <em>Chỉ PDF</em> / <em>Chỉ Word</em> / <em>Sửa nội dung thô</em>.</li>
              <li><strong>Cột phải (Tùy chọn Word &amp; Soát lỗi):</strong> chọn khổ giấy A4/Letter, lề trang, phông/cỡ chữ, giãn dòng, giữ nguyên bố cục hoặc chuẩn hóa đề thi, soát lỗi câu hỏi.</li>
            </ul>
          </div>
        </div>
      ),
    },
    {
      title: '🚀 Bắt đầu nhanh',
      body: (
        <div className="space-y-2 text-xs leading-relaxed text-slate-700">
          <p><strong>Bước 1:</strong> Kéo thả tệp PDF hoặc ảnh chụp đề thi (PNG/JPG/WEBP), hoặc nhấn <code>Ctrl + V</code> dán ảnh chụp màn hình.</p>
          <p><strong>Bước 2:</strong> Chế độ mặc định <strong>⚡ Đọc trên máy · 0 Key</strong> chạy hoàn toàn offline cho PDF 2D và bản scan rõ. Với ảnh chụp mờ/viết tay, chọn <strong>✨ AI Gemini</strong> và dán API Key miễn phí.</p>
          <p><strong>Bước 3:</strong> Kiểm tra lại kết quả ở cột phải, bấm <strong>Xuất Word</strong> (Equation hoặc MathType thật) hoặc tạo <strong>Slide HTML / PowerPoint</strong>.</p>
        </div>
      ),
    },
    {
      title: '📄 Chuyển PDF',
      body: (
        <div className="space-y-2 text-xs leading-relaxed text-slate-700">
          <p>Hỗ trợ cả <strong>PDF vector 2D</strong> (trích lớp chữ + dựng lại phân số, chỉ số trên/dưới + cắt hình ảnh độ nét 300 DPI) và <strong>PDF scan</strong>.</p>
          <p>Trang trắng được tự động phát hiện và bỏ chọn. Dùng ô <strong>Nhập nhanh</strong> (vd: <code>1-5, 8</code>) để chọn nhanh trang cần xử lý.</p>
        </div>
      ),
    },
    {
      title: '🖼️ Chuyển ảnh chụp',
      body: (
        <div className="space-y-2 text-xs leading-relaxed text-slate-700">
          <p>Dùng nút <strong>✨ Khử bóng hình</strong> để làm trắng nền xám/vàng của ảnh chụp điện thoại trước khi nhận diện.</p>
          <p>Dùng <strong>✂️ Tự tách hình</strong> hoặc <strong>🎯 Khoanh thêm</strong> (kéo chuột trực tiếp lên ảnh) để cắt đồ thị, hình học không gian.</p>
        </div>
      ),
    },
    {
      title: '🛠️ Chỉnh & soát lỗi',
      body: (
        <div className="space-y-2 text-xs leading-relaxed text-slate-700">
          <p>Hệ thống tự động chấm <strong>Điểm tin cậy 0–100%</strong> từng câu: kiểm tra cân bằng dấu <code>$</code>, cú pháp KaTeX, thiếu phương án A–D hoặc a–d, nhảy số câu, thiếu thẻ <code>[[HINH_n]]</code>.</p>
          <p>Bấm <strong>Nhờ AI sửa công thức lỗi</strong> để tự động chuẩn hóa câu bị lỗi cú pháp.</p>
        </div>
      ),
    },
    {
      title: '💾 Tùy chọn xuất Word',
      body: (
        <div className="space-y-2 text-xs leading-relaxed text-slate-700">
          <p><strong>⭐ MathType thật:</strong> Nhúng đối tượng OLE MathType kèm ảnh xem trước. Công thức phức tạp tự chuyển sang Word Equation.</p>
          <p><strong>Equation (OMML):</strong> Công thức chuẩn gốc của Microsoft Word, sửa trực tiếp ngay trong Word không cần cài thêm phần mềm.</p>
          <p>Hỗ trợ tự căn tab 4/2/1 cột A–D, kẻ bảng 3 cột Đúng/Sai, khung tiêu đề đề thi và đánh số trang.</p>
        </div>
      ),
    },
    {
      title: '✍️ Dùng tệp trong Word',
      body: (
        <div className="space-y-2 text-xs leading-relaxed text-slate-700">
          <p>Nếu xuất dạng <strong>LaTeX</strong> (<code>$...$</code>), trong Word cài MathType chỉ cần chọn khối văn bản và nhấn phím tắt <code>Alt + \</code> để chuyển toàn bộ sang công thức MathType.</p>
          <p>Nếu xuất dạng <strong>Equation</strong>, mở tệp bằng Microsoft Word 2016 trở lên để chỉnh sửa trực tiếp.</p>
        </div>
      ),
    },
    {
      title: '💡 Mẹo & lỗi thường gặp',
      body: (
        <div className="space-y-2 text-xs leading-relaxed text-slate-700">
          <details open className="rounded-lg border border-slate-200 p-2">
            <summary className="font-bold cursor-pointer">1. Lỗi 429 / Hết hạn mức Gemini?</summary>
            <p className="mt-1">Thêm từ 2–8 API Key từ các tài khoản Gmail khác nhau vào Kho Key để phần mềm tự động xoay vòng.</p>
          </details>
          <details className="rounded-lg border border-slate-200 p-2">
            <summary className="font-bold cursor-pointer">2. PDF bị thiếu hình khi xuất Word?</summary>
            <p className="mt-1">Bấm <strong>🎯 Khoanh thêm</strong> ở cột trái để khoanh thủ công, rồi đảm bảo trong phần nội dung có thẻ <code>[[HINH_1]]</code> đúng tên hình.</p>
          </details>
          <details className="rounded-lg border border-slate-200 p-2">
            <summary className="font-bold cursor-pointer">3. Dữ liệu có bị mất khi đóng phần mềm?</summary>
            <p className="mt-1">Không. Dự án được tự động lưu vào bộ nhớ cục bộ (IndexedDB) dưới mục Dự án gần đây.</p>
          </details>
        </div>
      ),
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-4xl rounded-2xl bg-white p-5 shadow-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h3 className="text-base font-bold text-slate-900">
            📖 Hướng dẫn chi tiết từng chức năng &amp; menu — BHT pdf to word
          </h3>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {tabs.map((t, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setTab(i)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                tab === i ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {t.title}
            </button>
          ))}
        </div>
        <div className="mt-4 flex-1 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-4">
          {tabs[tab].body}
        </div>
      </div>
    </div>
  );
};

/* ==================== 4. API KEY 1-MINUTE GUIDE MODAL ==================== */
export const KeyGuideModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h3 className="text-base font-bold text-slate-900">❓ Hướng dẫn lấy Gemini API Key miễn phí trong 1 phút</h3>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-xs text-slate-700">
          <li>Truy cập <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer" className="font-bold text-blue-600 underline">Google AI Studio</a> và đăng nhập Gmail cá nhân.</li>
          <li>Nhấn nút <strong>Create API key</strong> (Tạo khóa API).</li>
          <li>Chọn dự án mặc định hoặc tạo Project mới rồi nhấn xác nhận.</li>
          <li>Sao chép chuỗi Key bắt đầu bằng <code>AIzaSy...</code>.</li>
          <li>Dán vào mục <strong>🔑 API Key</strong> trên thanh điều hướng phần mềm.</li>
          <li>Khuyên dùng thêm 2–4 Key từ các Gmail khác nhau để chạy song song nhiều trang siêu nhanh.</li>
        </ol>
        <div className="mt-4 flex justify-end">
          <button onClick={onClose} className="rounded-xl bg-blue-600 px-4 py-1.5 text-xs font-bold text-white cursor-pointer">
            Đã hiểu
          </button>
        </div>
      </div>
    </div>
  );
};

/* ==================== 5. COFFEE / VERSION / UPDATE / GOOGLE SHEET LICENSE MODAL ==================== */
export type CoffeeModalTab = 'overview' | 'google_sheet';

export const CoffeeModal: React.FC<{
  open: boolean;
  initialTab?: CoffeeModalTab;
  autoCheckUpdate?: boolean;
  onClose: () => void;
}> = ({ open, initialTab = 'overview', autoCheckUpdate = false, onClose }) => {
  const [modalTab, setModalTab] = useState<CoffeeModalTab>(initialTab);
  const [copiedStk, setCopiedStk] = useState(false);

  // Version & Update state
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<AppUpdateCheckResult | null>(null);
  const [updateError, setUpdateError] = useState('');

  // License & Google Sheet Config state
  const [deviceId] = useState<string>(() => getOrCreateDeviceId());
  const [license, setLicense] = useState<LicenseActivation | null>(() => loadSavedLicense());
  const [licenseKeyInput, setLicenseKeyInput] = useState<string>(() => loadSavedLicense()?.key || '');
  const [activating, setActivating] = useState(false);
  const [licenseFeedback, setLicenseFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const [cfg, setCfg] = useState<GoogleSheetLicenseConfig>(() => loadLicenseConfig());
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  // Google Sheet Key Generator & Manager state
  const [genCount, setGenCount] = useState(5);
  const [genTier, setGenTier] = useState('PRO');
  const [genExpires, setGenExpires] = useState('Vĩnh viễn');
  const [genMaxDevices, setGenMaxDevices] = useState(2);
  const [genNote, setGenNote] = useState('');
  const [sheetKeys, setSheetKeys] = useState<GoogleSheetKeyRecord[]>([]);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetMsg, setSheetMsg] = useState<string>('');
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setModalTab(initialTab);
  }, [open, initialTab]);

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateError('');
    try {
      const res = await checkForAppUpdate(cfg);
      setUpdateResult(res);
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Lỗi kiểm tra cập nhật');
    } finally {
      setCheckingUpdate(false);
    }
  };

  useEffect(() => {
    if (open && autoCheckUpdate) {
      void handleCheckUpdate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoCheckUpdate]);

  if (!open) return null;

  const updateCfg = (patch: Partial<GoogleSheetLicenseConfig>) => {
    setCfg((prev) => {
      const next = { ...prev, ...patch };
      saveLicenseConfig(next);
      return next;
    });
  };

  const handleActivateKey = async () => {
    setActivating(true);
    setLicenseFeedback(null);
    try {
      const res = await activateLicenseWithGoogleSheet({
        key: licenseKeyInput,
        sheetUrl: cfg.sheetUrl,
        deviceId,
      });
      if (res.status === 'active') {
        setLicense(res);
        setLicenseFeedback({ ok: true, msg: res.message || 'Kích hoạt bản quyền thành công!' });
      } else {
        setLicenseFeedback({ ok: false, msg: res.message || 'Key không hợp lệ hoặc đã hết hạn.' });
      }
    } catch (err) {
      setLicenseFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Không kích hoạt được bản quyền',
      });
    } finally {
      setActivating(false);
    }
  };

  const handleDeactivate = () => {
    clearSavedLicense();
    setLicense(null);
    setLicenseFeedback({ ok: true, msg: 'Đã gỡ kích hoạt bản quyền khỏi máy này.' });
  };

  const handleGenerateKeys = async () => {
    setSheetLoading(true);
    setSheetMsg('');
    const batch = generateLicenseBatch({
      count: genCount,
      prefix: 'BHT',
      tier: genTier,
      expiresAt: genExpires,
      maxDevices: genMaxDevices,
      note: genNote,
    });

    try {
      if (isAppsScriptUrl(cfg.sheetUrl)) {
        const res = await createKeysInGoogleSheet({
          scriptUrl: cfg.sheetUrl,
          adminSecret: cfg.adminSecret,
          records: batch,
        });
        setSheetKeys((prev) => [...batch, ...prev]);
        setSheetMsg(res.message);
      } else {
        setSheetKeys((prev) => [...batch, ...prev]);
        setSheetMsg(
          `Đã tạo ${batch.length} Key mới ở bảng bên dưới. Bấm "Xuất CSV" để nhập vào Google Sheet hoặc kết nối Apps Script (/exec) để ghi tự động.`
        );
      }
    } catch (err) {
      setSheetKeys((prev) => [...batch, ...prev]);
      setSheetMsg(err instanceof Error ? err.message : 'Lỗi ghi lên Google Sheet');
    } finally {
      setSheetLoading(false);
    }
  };

  const handleLoadFromSheet = async () => {
    setSheetLoading(true);
    setSheetMsg('');
    try {
      const list = await fetchKeysFromGoogleSheet(cfg.sheetUrl, cfg.adminSecret);
      setSheetKeys(list);
      setSheetMsg(`Đã tải ${list.length} Key từ Google Sheet.`);
    } catch (err) {
      setSheetMsg(err instanceof Error ? err.message : 'Không tải được dữ liệu Google Sheet');
    } finally {
      setSheetLoading(false);
    }
  };

  const handleToggleKeyStatus = async (rec: GoogleSheetKeyRecord) => {
    const nextStatus: 'ACTIVE' | 'REVOKED' = rec.status === 'REVOKED' ? 'ACTIVE' : 'REVOKED';
    setSheetLoading(true);
    try {
      await updateKeyStatusInGoogleSheet({
        scriptUrl: cfg.sheetUrl,
        adminSecret: cfg.adminSecret,
        key: rec.key,
        status: nextStatus,
      });
      setSheetKeys((prev) =>
        prev.map((item) => (item.key === rec.key ? { ...item, status: nextStatus } : item))
      );
      setSheetMsg(`Đã chuyển Key ${rec.key} sang trạng thái ${nextStatus}.`);
    } catch (err) {
      setSheetMsg(err instanceof Error ? err.message : 'Không cập nhật được trạng thái Key');
    } finally {
      setSheetLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-4xl rounded-3xl bg-white p-5 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <Coffee className="h-5 w-5 text-amber-600" />
            <h3 className="text-base font-bold text-slate-900">
              Mời ly cafe · Phiên bản &amp; Bản quyền {APP_INFO.name}
            </h3>
            <span className="rounded-lg bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-800">
              v{APP_INFO.version}
            </span>
            {license?.status === 'active' ? (
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5" /> Đã kích hoạt ({license.tier})
              </span>
            ) : (
              <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                Chưa nhập Key bản quyền
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation tabs inside Mời ly cafe */}
        <div className="mt-3 flex flex-wrap gap-1.5 border-b border-slate-100 pb-2.5 text-xs">
          <button
            type="button"
            onClick={() => setModalTab('overview')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-bold cursor-pointer ${
              modalTab === 'overview'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Coffee className="h-3.5 w-3.5" />
            Mời cafe · Phiên bản · Kích hoạt Key
          </button>
          <button
            type="button"
            onClick={() => setModalTab('google_sheet')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-bold cursor-pointer ${
              modalTab === 'google_sheet'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Tạo mã Key &amp; Quản lý Google Sheet
          </button>
        </div>

        {modalTab === 'overview' ? (
          <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-12 items-start">
            {/* Left column: Intro + Version + Update + License Activation + Coffee msg */}
            <div className="md:col-span-7 space-y-3 text-xs leading-relaxed text-slate-700">
              {/* Version & Check Update Card */}
              <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 font-extrabold text-blue-900">
                      <span>{APP_INFO.name}</span>
                      <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] text-white">
                        v{APP_INFO.version}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-blue-800">
                      Ngày phát hành: <strong>{APP_INFO.releaseDate}</strong> · Tác giả:{' '}
                      <strong>{APP_INFO.author}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={checkingUpdate}
                    onClick={handleCheckUpdate}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                    {checkingUpdate ? 'Đang kiểm tra...' : 'Kiểm tra cập nhật'}
                  </button>
                </div>

                {updateResult && (
                  <div
                    className={`mt-2 rounded-xl border px-2.5 py-2 text-[11px] ${
                      updateResult.hasUpdate
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : 'border-blue-200 bg-white text-slate-700'
                    }`}
                  >
                    <div className="font-bold">{updateResult.message}</div>
                    {updateResult.releaseNotes && (
                      <div className="mt-0.5 text-slate-600">{updateResult.releaseNotes}</div>
                    )}
                    {updateResult.hasUpdate && updateResult.downloadUrl && (
                      <a
                        href={updateResult.downloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-bold text-white hover:bg-emerald-700"
                      >
                        <Download className="h-3.5 w-3.5" /> Tải bản cập nhật v{updateResult.latestVersion}
                      </a>
                    )}
                  </div>
                )}
                {updateError && (
                  <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
                    {updateError}
                  </div>
                )}
              </div>

              {/* License Key Activation Card */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-extrabold text-emerald-900">
                    <KeyRound className="h-4 w-4 text-emerald-700" />
                    Key kích hoạt bản quyền (Google Sheet)
                  </div>
                  <span className="rounded bg-white px-2 py-0.5 font-mono text-[10px] text-slate-600 border border-slate-200">
                    Mã máy: {deviceId}
                  </span>
                </div>

                {license?.status === 'active' ? (
                  <div className="rounded-xl border border-emerald-300 bg-white p-2.5 text-[11px] text-emerald-900 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-emerald-700">
                        ✅ Bản quyền đang hoạt động ({license.tier})
                      </span>
                      <button
                        type="button"
                        onClick={handleDeactivate}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                      >
                        Gỡ Key khỏi máy này
                      </button>
                    </div>
                    <div>
                      Key: <code className="font-mono font-bold">{license.key}</code> · Hạn dùng:{' '}
                      <strong>{license.expiresAt || 'Vĩnh viễn'}</strong>
                      {license.ownerName ? ` · Chủ sở hữu: ${license.ownerName}` : ''}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={licenseKeyInput}
                      onChange={(e) => setLicenseKeyInput(e.target.value.toUpperCase())}
                      placeholder="Nhập Key (VD: BHT-XXXX-XXXX-XXXX)"
                      className="flex-1 min-w-[200px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs uppercase"
                    />
                    <button
                      type="button"
                      disabled={activating || !licenseKeyInput.trim()}
                      onClick={handleActivateKey}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-45 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {activating ? 'Đang kích hoạt...' : 'Kích hoạt Key'}
                    </button>
                  </div>
                )}

                {licenseFeedback && (
                  <div
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                      licenseFeedback.ok
                        ? 'bg-emerald-100 text-emerald-900'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {licenseFeedback.msg}
                  </div>
                )}

                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {cfg.sheetUrl
                      ? 'Đã kết nối nguồn kiểm tra Google Sheet.'
                      : 'Chưa gắn link Google Sheet kiểm tra Key.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setModalTab('google_sheet')}
                    className="font-bold text-emerald-700 hover:underline cursor-pointer"
                  >
                    ⚙️ Cấu hình / Tạo Key Google Sheet →
                  </button>
                </div>
              </div>

              <p>
                <strong>{APP_INFO.name}</strong> hỗ trợ giáo viên và người soạn thảo chuyển đổi nhanh tài liệu, đề thi PDF &amp; ảnh chụp sang tệp <strong>Word (.docx)</strong> giữ nguyên bố cục, công thức Toán/Lý/Hóa (OMML, MathType, LaTeX), màu chữ, cỡ chữ và hình vẽ độ nét cao.
              </p>

              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                <p className="font-bold">☕ Mời tác giả ly cafe</p>
                <p className="mt-1 text-[11px]">
                  Nếu phần mềm giúp ích cho công việc giảng dạy và soạn tài liệu của bạn, bạn có thể quét mã VietQR bên cạnh để gửi tặng tác giả một ly cafe ủng hộ phát triển các bản cập nhật mới. Trân trọng cảm ơn!
                </p>
              </div>
            </div>

            {/* Right column: VietQR Card */}
            <div className="md:col-span-5 flex flex-col items-center">
              <div className="w-full max-w-[285px] overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-md">
                <img
                  src="/vietqr-bht.jpg"
                  alt="VietQR BUI HOANG THUAN - BIDV 8856390841"
                  className="block w-full h-auto"
                />
              </div>

              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(APP_INFO.bankAccount);
                  setCopiedStk(true);
                  setTimeout(() => setCopiedStk(false), 2000);
                }}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                {copiedStk ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Đã sao chép STK: {APP_INFO.bankAccount}
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-blue-600" />
                    Sao chép STK: {APP_INFO.bankAccount} (BIDV)
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          /* Tab 2: Google Sheet License Generator & Key Manager */
          <div className="mt-4 space-y-4 text-xs">
            {/* Step 1: Google Sheet / Apps Script connection */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-extrabold text-slate-800">
                  1. Kết nối Google Sheet tạo &amp; quản lý mã Key
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_TEMPLATE);
                    setCopiedScript(true);
                    setTimeout(() => setCopiedScript(false), 2500);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                >
                  {copiedScript ? (
                    <>
                      <Check className="h-3.5 w-3.5" /> Đã sao chép mã Google Apps Script!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" /> Sao chép mã Google Apps Script (Code.gs)
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
                <label className="md:col-span-6">
                  <span className="text-[11px] font-semibold text-slate-600">
                    URL Google Apps Script (/exec) hoặc link Google Sheet chia sẻ CSV
                  </span>
                  <input
                    type="text"
                    value={cfg.sheetUrl}
                    onChange={(e) => updateCfg({ sheetUrl: e.target.value })}
                    placeholder="https://script.google.com/macros/s/.../exec hoặc https://docs.google.com/spreadsheets/d/..."
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-[11px]"
                  />
                </label>

                <label className="md:col-span-3">
                  <span className="text-[11px] font-semibold text-slate-600">
                    URL cập nhật (tùy chọn)
                  </span>
                  <input
                    type="text"
                    value={cfg.updateUrl}
                    onChange={(e) => updateCfg({ updateUrl: e.target.value })}
                    placeholder="Mặc định lấy từ Apps Script"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                  />
                </label>

                <label className="md:col-span-3">
                  <span className="text-[11px] font-semibold text-slate-600">
                    Mật khẩu quản trị (nếu đặt)
                  </span>
                  <div className="mt-1 flex items-center gap-1">
                    <input
                      type={showAdminPass ? 'text' : 'password'}
                      value={cfg.adminSecret}
                      onChange={(e) => updateCfg({ adminSecret: e.target.value })}
                      placeholder="Để trống nếu không đặt"
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPass((v) => !v)}
                      className="rounded-lg border border-slate-300 bg-white p-1.5 hover:bg-slate-100 cursor-pointer"
                    >
                      {showAdminPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </label>
              </div>

              <details className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
                <summary className="font-bold text-slate-800 cursor-pointer">
                  Hướng dẫn thiết lập Google Sheet tự tạo Key &amp; quản lý Key trong 1 phút
                </summary>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>Tạo 1 Google Sheet mới → vào menu <strong>Tiện ích mở rộng → Apps Script</strong>.</li>
                  <li>Bấm nút <strong>Sao chép mã Google Apps Script (Code.gs)</strong> ở trên, dán vào Apps Script và Lưu (<code>Ctrl+S</code>).</li>
                  <li>Tải lại trang Google Sheet để thấy menu <strong>🔑 BHT License Manager</strong> → chọn <strong>Khởi tạo Sheet Keys &amp; Config chuẩn</strong> (hoặc tạo nhanh Key ngay trên Sheet).</li>
                  <li>Trong Apps Script bấm <strong>Triển khai → Tệp triển khai mới → Ứng dụng web</strong> (Thực thi: <em>Tôi</em>, Quyền truy cập: <em>Bất kỳ ai</em>) rồi dán link <code>.../exec</code> vào ô phía trên.</li>
                </ol>
              </details>
            </div>

            {/* Step 2: Generate new License Keys */}
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-2.5">
              <div className="font-extrabold text-emerald-900">
                2. Tạo mã Key bản quyền mới
              </div>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                <label>
                  <span className="text-[11px] font-semibold text-slate-600">Số lượng Key</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={genCount}
                    onChange={(e) => setGenCount(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </label>
                <label>
                  <span className="text-[11px] font-semibold text-slate-600">Gói bản quyền</span>
                  <select
                    value={genTier}
                    onChange={(e) => setGenTier(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="PRO">PRO</option>
                    <option value="VIP">VIP</option>
                    <option value="PRO-1Y">PRO 1 Năm</option>
                    <option value="TRIAL">Dùng thử</option>
                  </select>
                </label>
                <label>
                  <span className="text-[11px] font-semibold text-slate-600">Ngày hết hạn</span>
                  <input
                    type="text"
                    value={genExpires}
                    onChange={(e) => setGenExpires(e.target.value)}
                    placeholder="Vĩnh viễn hoặc 2027-12-31"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </label>
                <label>
                  <span className="text-[11px] font-semibold text-slate-600">Số máy tối đa</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={genMaxDevices}
                    onChange={(e) => setGenMaxDevices(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </label>
                <label>
                  <span className="text-[11px] font-semibold text-slate-600">Ghi chú / Khách hàng</span>
                  <input
                    type="text"
                    value={genNote}
                    onChange={(e) => setGenNote(e.target.value)}
                    placeholder="VD: Thầy Nam - Cafe"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={sheetLoading}
                  onClick={handleGenerateKeys}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {isAppsScriptUrl(cfg.sheetUrl)
                    ? `Tạo ${genCount} Key & Ghi lên Google Sheet`
                    : `Tạo nhanh ${genCount} Key`}
                </button>
                <button
                  type="button"
                  disabled={sheetLoading || !cfg.sheetUrl.trim()}
                  onClick={handleLoadFromSheet}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-45 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${sheetLoading ? 'animate-spin' : ''}`} />
                  Tải danh sách Key từ Google Sheet
                </button>
                {sheetKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const csv = buildKeysCsvContent(sheetKeys);
                      triggerBlobDownload(
                        new Blob([csv], { type: 'text/csv;charset=utf-8' }),
                        'BHT_License_Keys.csv'
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" /> Xuất CSV nhập Google Sheet
                  </button>
                )}
              </div>

              {sheetMsg && (
                <div className="rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700">
                  {sheetMsg}
                </div>
              )}
            </div>

            {/* Step 3: Key List Table */}
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3.5 py-2 font-bold text-slate-800">
                <span>3. Danh sách Key ({sheetKeys.length})</span>
                {sheetKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(sheetKeys.map((k) => k.key).join('\n'));
                      setSheetMsg(`Đã sao chép ${sheetKeys.length} mã Key vào Clipboard.`);
                    }}
                    className="text-[11px] font-bold text-blue-700 hover:underline cursor-pointer"
                  >
                    📋 Sao chép toàn bộ Key
                  </button>
                )}
              </div>

              {sheetKeys.length === 0 ? (
                <div className="p-6 text-center text-[11px] text-slate-500">
                  Chưa có Key nào trong bảng. Hãy bấm <strong>Tạo nhanh Key</strong> hoặc dán link Google Sheet rồi bấm <strong>Tải danh sách Key từ Google Sheet</strong>.
                </div>
              ) : (
                <div className="max-h-60 overflow-auto">
                  <table className="w-full border-collapse text-[11px]">
                    <thead className="sticky top-0 bg-slate-100 text-left text-slate-600">
                      <tr>
                        <th className="px-3 py-1.5">Mã Key</th>
                        <th className="px-2 py-1.5">Trạng thái</th>
                        <th className="px-2 py-1.5">Gói</th>
                        <th className="px-2 py-1.5">Hạn dùng</th>
                        <th className="px-2 py-1.5">Máy</th>
                        <th className="px-2 py-1.5">Ghi chú</th>
                        <th className="px-2 py-1.5 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sheetKeys.map((rec) => (
                        <tr key={rec.key} className="border-t border-slate-100 hover:bg-slate-50">
                          <td className="px-3 py-1.5 font-mono font-bold text-slate-900">
                            {rec.key}
                          </td>
                          <td className="px-2 py-1.5">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                rec.status === 'REVOKED'
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-emerald-100 text-emerald-700'
                              }`}
                            >
                              {rec.status}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 font-semibold">{rec.tier}</td>
                          <td className="px-2 py-1.5 text-slate-600">{rec.expiresAt}</td>
                          <td className="px-2 py-1.5 text-slate-600">
                            {rec.usedDevices.length}/{rec.maxDevices}
                          </td>
                          <td className="px-2 py-1.5 text-slate-600">{rec.note || '—'}</td>
                          <td className="px-2 py-1.5 text-right whitespace-nowrap space-x-1">
                            <button
                              type="button"
                              onClick={async () => {
                                await navigator.clipboard.writeText(rec.key);
                                setCopiedKeyId(rec.key);
                                setTimeout(() => setCopiedKeyId(null), 1500);
                              }}
                              className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-semibold hover:bg-slate-100 cursor-pointer"
                            >
                              {copiedKeyId === rec.key ? '✓ Chép' : 'Copy'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setLicenseKeyInput(rec.key);
                                setModalTab('overview');
                              }}
                              className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                            >
                              Dùng thử
                            </button>
                            {isAppsScriptUrl(cfg.sheetUrl) && (
                              <button
                                type="button"
                                onClick={() => handleToggleKeyStatus(rec)}
                                className="inline-flex items-center gap-0.5 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                              >
                                {rec.status === 'REVOKED' ? (
                                  <>
                                    <Unlock className="h-2.5 w-2.5" /> Mở
                                  </>
                                ) : (
                                  <>
                                    <Lock className="h-2.5 w-2.5" /> Khóa
                                  </>
                                )}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ==================== 6. LIGHTBOX PAGE VIEWER ==================== */
export const LightboxModal: React.FC<{
  pages: PageItem[];
  pageId: string | null;
  onClose: () => void;
  onNavigate: (id: string) => void;
  onToggleSelect: (id: string) => void;
  onDeletePage: (id: string) => void;
}> = ({ pages, pageId, onClose, onNavigate, onToggleSelect, onDeletePage }) => {
  const idx = pages.findIndex((p) => p.id === pageId);
  const page = idx >= 0 ? pages[idx] : null;

  useEffect(() => {
    if (!page) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && idx > 0) onNavigate(pages[idx - 1].id);
      if (e.key === 'ArrowRight' && idx < pages.length - 1) onNavigate(pages[idx + 1].id);
      if (e.key === ' ') {
        e.preventDefault();
        onToggleSelect(page.id);
      }
      if (e.key === 'Delete') {
        onDeletePage(page.id);
        onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [page, idx, pages, onClose, onNavigate, onToggleSelect, onDeletePage]);

  if (!page) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950/90 p-4">
      <div className="mb-3 flex items-center justify-between text-xs text-white">
        <div className="flex items-center gap-3">
          <strong>Trang {page.pageNumber} / {pages.length}</strong>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={page.selected}
              onChange={() => onToggleSelect(page.id)}
              className="accent-blue-500"
            />
            Chọn trang (Space)
          </label>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={idx <= 0}
            onClick={() => onNavigate(pages[idx - 1].id)}
            className="rounded-lg bg-white/15 px-3 py-1 disabled:opacity-30 cursor-pointer"
          >
            ← Trước
          </button>
          <button
            type="button"
            disabled={idx >= pages.length - 1}
            onClick={() => onNavigate(pages[idx + 1].id)}
            className="rounded-lg bg-white/15 px-3 py-1 disabled:opacity-30 cursor-pointer"
          >
            Tiếp →
          </button>
          <button onClick={onClose} className="rounded-lg bg-white/15 p-1.5 hover:bg-white/25 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-auto flex justify-center">
        <img src={page.previewDataUrl} alt={page.name} className="max-h-full w-auto rounded-lg bg-white shadow-2xl" />
      </div>
    </div>
  );
};
