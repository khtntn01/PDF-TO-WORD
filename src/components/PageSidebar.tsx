import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RotateCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { PageItem } from '../types';

interface PageSidebarProps {
  pages: PageItem[];
  activePageId: string | null;
  onSelectActivePage: (id: string) => void;
  onToggleSelect: (id: string) => void;
  onBatchSelect: (mode: 'all' | 'none' | 'invert' | 'nonblank' | 'pending') => void;
  onQuickRangeSelect: (expr: string) => void;
  onMovePage: (id: string, dir: -1 | 1) => void;
  onRotatePage: (id: string, delta: 90 | -90) => void;
  onDeletePage: (id: string) => void;
  onOpenLightbox: (id: string) => void;
  questionCountsByPage: Record<number, number>;
}

export const PageSidebar: React.FC<PageSidebarProps> = ({
  pages,
  activePageId,
  onSelectActivePage,
  onToggleSelect,
  onBatchSelect,
  onQuickRangeSelect,
  onMovePage,
  onRotatePage,
  onDeletePage,
  onOpenLightbox,
  questionCountsByPage,
}) => {
  const [rangeText, setRangeText] = useState('');
  const selectedCount = pages.filter((p) => p.selected).length;

  return (
    <aside className="flex w-full shrink-0 flex-col rounded-2xl border border-slate-200 bg-white p-3 shadow-xs lg:w-[235px] lg:max-h-[calc(100vh-145px)]">
      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
        <span className="text-xs font-extrabold text-slate-800">
          Trang tài liệu ({selectedCount}/{pages.length})
        </span>
      </div>

      {/* Quick Range & Selection Pills */}
      <div className="mt-2 flex flex-wrap gap-1">
        {[
          { k: 'all' as const, label: 'Hết' },
          { k: 'none' as const, label: 'Bỏ' },
          { k: 'invert' as const, label: 'Đảo' },
          { k: 'nonblank' as const, label: 'Bỏ trắng' },
          { k: 'pending' as const, label: 'Chưa đọc' },
        ].map((b) => (
          <button
            key={b.k}
            type="button"
            onClick={() => onBatchSelect(b.k)}
            className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-blue-50 hover:border-blue-300 cursor-pointer"
          >
            {b.label}
          </button>
        ))}
      </div>

      <div className="mt-1.5 flex items-center gap-1">
        <input
          type="text"
          value={rangeText}
          onChange={(e) => setRangeText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && rangeText.trim()) {
              onQuickRangeSelect(rangeText);
            }
          }}
          placeholder="Chọn nhanh: 1-3, 5"
          className="w-full rounded-lg border border-slate-200 px-2 py-1 text-[11px] focus:border-blue-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => rangeText.trim() && onQuickRangeSelect(rangeText)}
          className="rounded-lg bg-slate-800 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
        >
          OK
        </button>
      </div>

      {/* Vertical Thumbnail List */}
      <div className="mt-2.5 flex-1 space-y-2 overflow-y-auto pr-1">
        {pages.map((p, idx) => {
          const isActive = p.id === activePageId;
          const qCount = questionCountsByPage[p.pageNumber] || 0;
          return (
            <div
              key={p.id}
              onClick={() => onSelectActivePage(p.id)}
              className={`group relative rounded-xl border-2 p-2 transition cursor-pointer ${
                isActive
                  ? 'border-blue-600 bg-blue-50/40 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="relative h-32 w-full overflow-hidden rounded-lg bg-slate-100 border border-slate-200">
                <img
                  src={p.previewDataUrl}
                  alt={p.name}
                  className="h-full w-full object-contain bg-white"
                />
                <input
                  type="checkbox"
                  checked={p.selected}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => onToggleSelect(p.id)}
                  className="absolute top-1.5 left-1.5 h-4 w-4 accent-blue-600 cursor-pointer"
                />
                {p.status === 'done' && (
                  <span className="absolute top-1.5 right-1.5 rounded-full bg-emerald-600 p-0.5 text-white shadow">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  </span>
                )}
                {p.annotations.length > 0 && (
                  <span className="absolute bottom-1.5 left-1.5 rounded bg-indigo-600/90 px-1 py-0.5 text-[9px] font-bold text-white">
                    {p.annotations.length} nét sửa
                  </span>
                )}
                {p.cropBox && (
                  <span className="absolute bottom-1.5 right-7 rounded bg-amber-500/90 px-1 py-0.5 text-[9px] font-bold text-white">
                    Đã cắt
                  </span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenLightbox(p.id);
                  }}
                  title="Xem lớn"
                  className="absolute bottom-1.5 right-1.5 hidden rounded bg-slate-900/75 p-1 text-white group-hover:flex cursor-pointer"
                >
                  <Search className="h-3 w-3" />
                </button>
              </div>

              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <span className="font-bold text-slate-700 truncate">
                  Trang {p.pageNumber}
                  {p.rotation ? ` (${p.rotation}°)` : ''}
                  {p.isBlank ? ' · Trắng' : ''}
                </span>
                {qCount > 0 && (
                  <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white">
                    {qCount}
                  </span>
                )}
              </div>

              {/* Hover Page Reorder / Rotate / Delete Controls */}
              <div className="mt-1 flex items-center justify-between gap-1 border-t border-slate-100 pt-1">
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMovePage(p.id, -1);
                    }}
                    title="Đưa trang lên"
                    className="rounded p-0.5 text-slate-500 hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === pages.length - 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMovePage(p.id, 1);
                    }}
                    title="Đưa trang xuống"
                    className="rounded p-0.5 text-slate-500 hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRotatePage(p.id, 90);
                    }}
                    title="Xoay phải 90°"
                    className="rounded p-0.5 text-slate-500 hover:bg-slate-200 cursor-pointer"
                  >
                    <RotateCw className="h-3 w-3" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeletePage(p.id);
                  }}
                  title="Xóa trang này"
                  className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
