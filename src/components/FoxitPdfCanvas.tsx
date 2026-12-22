import React, { useRef, useState } from 'react';
import type { PageCropBox, PageItem, PdfAnnotation, PdfEditorTool } from '../types';

interface FoxitPdfCanvasProps {
  page: PageItem;
  zoom: number;
  activeTool: PdfEditorTool;
  toolColor: string;
  strokeWidth: number;
  fontSize: number;
  onAddAnnotation: (ann: PdfAnnotation) => void;
  onUpdateAnnotation: (id: string, patch: Partial<PdfAnnotation>) => void;
  onDeleteAnnotation: (id: string) => void;
  onAddFigureCrop: (rect: { x: number; y: number; w: number; h: number }) => void;
  onUpdateFigureRect: (figId: string, rect: { x: number; y: number; w: number; h: number }) => void;
  onDeleteFigure: (figId: string) => void;
  onApplyPageCrop: (cropBox: PageCropBox) => void;
  onFinishSingleTool?: () => void;
}

export const FoxitPdfCanvas: React.FC<FoxitPdfCanvasProps> = ({
  page,
  zoom,
  activeTool,
  toolColor,
  strokeWidth,
  fontSize,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onAddFigureCrop,
  onUpdateFigureRect,
  onDeleteFigure,
  onApplyPageCrop,
  onFinishSingleTool,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    points: Array<{ x: number; y: number }>;
  } | null>(null);

  const [movingAnn, setMovingAnn] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const [figAdjust, setFigAdjust] = useState<{
    id: string;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    orig: { x: number; y: number; w: number; h: number };
    cur: { x: number; y: number; w: number; h: number };
  } | null>(null);

  const getRel = (clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (clientY - r.top) / r.height)),
    };
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (editingTextId) return;
    const pt = getRel(e.clientX, e.clientY);

    if (activeTool === 'select') {
      setSelectedAnnId(null);
      return;
    }

    if (activeTool === 'text') {
      const id = `ann-${Date.now()}`;
      onAddAnnotation({
        id,
        type: 'text',
        x: pt.x,
        y: pt.y,
        w: 0.25,
        h: 0.05,
        color: toolColor,
        strokeWidth: 1,
        opacity: 1,
        text: 'Nhập văn bản...',
        fontSize,
      });
      setSelectedAnnId(id);
      setEditingTextId(id);
      onFinishSingleTool?.();
      return;
    }

    if (activeTool === 'note') {
      const noteText = window.prompt('Nhập nội dung ghi chú (Sticky Note):', 'Cần kiểm tra lại câu này');
      if (noteText !== null && noteText.trim()) {
        onAddAnnotation({
          id: `ann-${Date.now()}`,
          type: 'note',
          x: pt.x,
          y: pt.y,
          w: 0.04,
          h: 0.04,
          color: '#facc15',
          strokeWidth: 1,
          opacity: 1,
          text: noteText.trim(),
        });
      }
      onFinishSingleTool?.();
      return;
    }

    if (activeTool === 'watermark') {
      const wmText = window.prompt('Nhập chữ đóng dấu (Watermark / Stamp):', 'BẢN NHÁP - BHT');
      if (wmText && wmText.trim()) {
        onAddAnnotation({
          id: `ann-${Date.now()}`,
          type: 'watermark',
          x: 0.1,
          y: 0.4,
          w: 0.8,
          h: 0.2,
          color: toolColor,
          strokeWidth: 2,
          opacity: 0.22,
          text: wmText.trim(),
        });
      }
      onFinishSingleTool?.();
      return;
    }

    if (activeTool === 'image') {
      // Triggered via toolbar image upload, ignore plain click
      return;
    }

    setDragState({
      startX: pt.x,
      startY: pt.y,
      curX: pt.x,
      curY: pt.y,
      points: [pt],
    });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const pt = getRel(e.clientX, e.clientY);
    if (figAdjust) {
      const dx = pt.x - figAdjust.startX;
      const dy = pt.y - figAdjust.startY;
      if (figAdjust.mode === 'move') {
        setFigAdjust({
          ...figAdjust,
          cur: {
            ...figAdjust.orig,
            x: Math.min(1 - figAdjust.orig.w, Math.max(0, figAdjust.orig.x + dx)),
            y: Math.min(1 - figAdjust.orig.h, Math.max(0, figAdjust.orig.y + dy)),
          },
        });
      } else {
        setFigAdjust({
          ...figAdjust,
          cur: {
            ...figAdjust.orig,
            w: Math.min(1 - figAdjust.orig.x, Math.max(0.03, figAdjust.orig.w + dx)),
            h: Math.min(1 - figAdjust.orig.y, Math.max(0.03, figAdjust.orig.h + dy)),
          },
        });
      }
      return;
    }
    if (movingAnn) {
      onUpdateAnnotation(movingAnn.id, {
        x: Math.min(0.95, Math.max(0, pt.x - movingAnn.offsetX)),
        y: Math.min(0.95, Math.max(0, pt.y - movingAnn.offsetY)),
      });
      return;
    }
    if (!dragState) return;
    if (activeTool === 'pen') {
      setDragState((prev) =>
        prev ? { ...prev, curX: pt.x, curY: pt.y, points: [...prev.points, pt] } : null
      );
    } else {
      setDragState((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null));
    }
  };

  const handleMouseUp = () => {
    if (figAdjust) {
      onUpdateFigureRect(figAdjust.id, figAdjust.cur);
      setFigAdjust(null);
      return;
    }
    if (movingAnn) {
      setMovingAnn(null);
      return;
    }
    if (!dragState) return;

    const x = Math.min(dragState.startX, dragState.curX);
    const y = Math.min(dragState.startY, dragState.curY);
    const w = Math.abs(dragState.curX - dragState.startX);
    const h = Math.abs(dragState.curY - dragState.startY);
    const pts = dragState.points;
    setDragState(null);

    if (activeTool === 'crop_figure') {
      if (w > 0.02 && h > 0.02) {
        onAddFigureCrop({ x, y, w, h });
        onFinishSingleTool?.();
      }
      return;
    }

    if (activeTool === 'crop_page') {
      if (w > 0.1 && h > 0.1) {
        onApplyPageCrop({ x, y, w, h });
        onFinishSingleTool?.();
      }
      return;
    }

    if (activeTool === 'pen') {
      if (pts.length > 2) {
        onAddAnnotation({
          id: `ann-${Date.now()}`,
          type: 'pen',
          x: 0,
          y: 0,
          w: 1,
          h: 1,
          points: pts,
          color: toolColor,
          strokeWidth,
          opacity: 1,
        });
      }
      return;
    }

    if (activeTool === 'line' || activeTool === 'arrow') {
      if (Math.hypot(dragState.curX - dragState.startX, dragState.curY - dragState.startY) > 0.02) {
        onAddAnnotation({
          id: `ann-${Date.now()}`,
          type: activeTool,
          x: dragState.startX,
          y: dragState.startY,
          w: dragState.curX - dragState.startX,
          h: dragState.curY - dragState.startY,
          points: [
            { x: dragState.startX, y: dragState.startY },
            { x: dragState.curX, y: dragState.curY },
          ],
          color: toolColor,
          strokeWidth,
          opacity: 1,
        });
      }
      return;
    }

    if (w > 0.015 && h > 0.008) {
      if (
        activeTool === 'highlight' ||
        activeTool === 'underline' ||
        activeTool === 'strike' ||
        activeTool === 'rect' ||
        activeTool === 'ellipse' ||
        activeTool === 'whiteout'
      ) {
        onAddAnnotation({
          id: `ann-${Date.now()}`,
          type: activeTool,
          x,
          y,
          w,
          h,
          color: activeTool === 'whiteout' ? '#ffffff' : toolColor,
          strokeWidth,
          opacity: activeTool === 'highlight' ? 0.35 : 1,
        });
      }
    }
  };

  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      style={{ width: `${zoom}%` }}
      className={`relative mx-auto select-none bg-white shadow-md border border-slate-300 ${
        activeTool === 'select' ? 'cursor-default' : 'cursor-crosshair'
      }`}
    >
      <img
        src={page.previewDataUrl}
        alt={page.name}
        draggable={false}
        className="block w-full h-auto"
      />

      {/* SVG Layer for Pen, Shapes, Arrows, Highlights, Underlines, Whiteout */}
      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <defs>
          <marker id="bht-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill={toolColor} />
          </marker>
        </defs>

        {page.annotations.map((ann) => {
          const x = ann.x * 1000;
          const y = ann.y * 1000;
          const w = ann.w * 1000;
          const h = ann.h * 1000;
          const sw = (ann.strokeWidth || 2) * 1.4;

          if (ann.type === 'highlight') {
            return (
              <rect
                key={ann.id}
                x={x}
                y={y}
                width={w}
                height={h}
                fill={ann.color}
                fillOpacity={ann.opacity ?? 0.35}
              />
            );
          }
          if (ann.type === 'whiteout') {
            return <rect key={ann.id} x={x} y={y} width={w} height={h} fill="#ffffff" />;
          }
          if (ann.type === 'underline') {
            return (
              <line
                key={ann.id}
                x1={x}
                y1={y + h}
                x2={x + w}
                y2={y + h}
                stroke={ann.color}
                strokeWidth={sw}
              />
            );
          }
          if (ann.type === 'strike') {
            return (
              <line
                key={ann.id}
                x1={x}
                y1={y + h / 2}
                x2={x + w}
                y2={y + h / 2}
                stroke={ann.color}
                strokeWidth={sw}
              />
            );
          }
          if (ann.type === 'rect') {
            return (
              <rect
                key={ann.id}
                x={x}
                y={y}
                width={w}
                height={h}
                fill="none"
                stroke={ann.color}
                strokeWidth={sw}
              />
            );
          }
          if (ann.type === 'ellipse') {
            return (
              <ellipse
                key={ann.id}
                cx={x + w / 2}
                cy={y + h / 2}
                rx={w / 2}
                ry={h / 2}
                fill="none"
                stroke={ann.color}
                strokeWidth={sw}
              />
            );
          }
          if ((ann.type === 'line' || ann.type === 'arrow') && ann.points && ann.points.length >= 2) {
            return (
              <line
                key={ann.id}
                x1={ann.points[0].x * 1000}
                y1={ann.points[0].y * 1000}
                x2={ann.points[1].x * 1000}
                y2={ann.points[1].y * 1000}
                stroke={ann.color}
                strokeWidth={sw}
                markerEnd={ann.type === 'arrow' ? 'url(#bht-arrow)' : undefined}
              />
            );
          }
          if (ann.type === 'pen' && ann.points && ann.points.length > 1) {
            const d = ann.points
              .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
              .join(' ');
            return (
              <path
                key={ann.id}
                d={d}
                fill="none"
                stroke={ann.color}
                strokeWidth={sw}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          }
          return null;
        })}

        {/* Live preview while dragging */}
        {dragState && activeTool === 'pen' && dragState.points.length > 1 && (
          <path
            d={dragState.points
              .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
              .join(' ')}
            fill="none"
            stroke={toolColor}
            strokeWidth={strokeWidth * 1.4}
            strokeLinecap="round"
          />
        )}
      </svg>

      {/* Interactive HTML Layer for Textboxes, Notes, Watermarks, Images & Delete buttons */}
      {page.annotations.map((ann) => {
        const isSelected = selectedAnnId === ann.id;
        if (ann.type === 'text') {
          return (
            <div
              key={ann.id}
              onMouseDown={(e) => {
                if (activeTool === 'select') {
                  e.stopPropagation();
                  setSelectedAnnId(ann.id);
                  const pt = getRel(e.clientX, e.clientY);
                  setMovingAnn({ id: ann.id, offsetX: pt.x - ann.x, offsetY: pt.y - ann.y });
                }
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditingTextId(ann.id);
              }}
              style={{
                left: `${ann.x * 100}%`,
                top: `${ann.y * 100}%`,
                color: ann.color,
                fontSize: `${Math.round(((ann.fontSize || 16) * zoom) / 100)}px`,
              }}
              className={`absolute rounded px-1 py-0.5 font-serif ${
                isSelected ? 'ring-2 ring-blue-500 bg-blue-50/40' : 'hover:ring-1 hover:ring-blue-300'
              }`}
            >
              {editingTextId === ann.id ? (
                <textarea
                  autoFocus
                  value={ann.text || ''}
                  onChange={(e) => onUpdateAnnotation(ann.id, { text: e.target.value })}
                  onBlur={() => setEditingTextId(null)}
                  rows={2}
                  className="min-w-[160px] rounded border border-blue-500 bg-white px-1.5 py-0.5 text-slate-900 shadow-sm outline-none"
                />
              ) : (
                <div className="whitespace-pre-wrap cursor-move">{ann.text}</div>
              )}
              {isSelected && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteAnnotation(ann.id);
                  }}
                  className="absolute -top-2.5 -right-2.5 h-5 w-5 rounded-full bg-rose-600 text-[10px] font-bold text-white shadow cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          );
        }

        if (ann.type === 'note') {
          return (
            <div
              key={ann.id}
              title={ann.text}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedAnnId(ann.id);
              }}
              style={{ left: `${ann.x * 100}%`, top: `${ann.y * 100}%` }}
              className="absolute flex items-start gap-1"
            >
              <div className="flex h-6 w-6 items-center justify-center rounded border border-amber-500 bg-yellow-200 text-xs shadow cursor-pointer">
                📝
              </div>
              {isSelected && (
                <div className="z-20 max-w-[200px] rounded-lg border border-amber-400 bg-yellow-50 p-2 text-[11px] text-amber-950 shadow-lg">
                  <div className="font-bold mb-1">Ghi chú:</div>
                  <div>{ann.text}</div>
                  <button
                    type="button"
                    onClick={() => onDeleteAnnotation(ann.id)}
                    className="mt-1.5 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                  >
                    Xóa ghi chú
                  </button>
                </div>
              )}
            </div>
          );
        }

        if (ann.type === 'watermark') {
          return (
            <div
              key={ann.id}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedAnnId(ann.id);
              }}
              style={{ color: ann.color, opacity: ann.opacity ?? 0.22 }}
              className="pointer-events-auto absolute inset-0 flex items-center justify-center"
            >
              <div className="-rotate-30 text-4xl font-black tracking-widest select-none">
                {ann.text}
              </div>
              {isSelected && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteAnnotation(ann.id);
                  }}
                  className="absolute top-2 right-2 rounded bg-rose-600 px-2 py-0.5 text-xs font-bold text-white shadow cursor-pointer"
                >
                  Xóa Watermark
                </button>
              )}
            </div>
          );
        }

        if (ann.type === 'image' && ann.imageDataUrl) {
          return (
            <div
              key={ann.id}
              onMouseDown={(e) => {
                if (activeTool === 'select') {
                  e.stopPropagation();
                  setSelectedAnnId(ann.id);
                  const pt = getRel(e.clientX, e.clientY);
                  setMovingAnn({ id: ann.id, offsetX: pt.x - ann.x, offsetY: pt.y - ann.y });
                }
              }}
              style={{
                left: `${ann.x * 100}%`,
                top: `${ann.y * 100}%`,
                width: `${ann.w * 100}%`,
                height: `${ann.h * 100}%`,
              }}
              className={`absolute cursor-move ${isSelected ? 'ring-2 ring-blue-500' : ''}`}
            >
              <img src={ann.imageDataUrl} alt="Stamp" className="h-full w-full object-contain" />
              {isSelected && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteAnnotation(ann.id);
                  }}
                  className="absolute -top-2 -right-2 h-5 w-5 rounded-full bg-rose-600 text-[10px] font-bold text-white cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          );
        }

        // Clickable delete hotspot for vector annotations when in select mode
        if (activeTool === 'select' && ann.type !== 'pen') {
          return (
            <div
              key={ann.id}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedAnnId(ann.id);
              }}
              style={{
                left: `${Math.min(ann.x, ann.x + ann.w) * 100}%`,
                top: `${Math.min(ann.y, ann.y + ann.h) * 100}%`,
                width: `${Math.max(0.03, Math.abs(ann.w)) * 100}%`,
                height: `${Math.max(0.02, Math.abs(ann.h)) * 100}%`,
              }}
              className={`absolute ${isSelected ? 'ring-2 ring-blue-500' : ''}`}
            >
              {isSelected && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteAnnotation(ann.id);
                  }}
                  className="absolute -top-2.5 -right-2.5 h-5 w-5 rounded-full bg-rose-600 text-[10px] font-bold text-white shadow cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          );
        }
        return null;
      })}

      {/* Detected Figure Bounding Boxes (HINH_1, HINH_2) - Drag to move or resize */}
      {page.figures.map((fig) => {
        const box = figAdjust?.id === fig.id ? figAdjust.cur : fig;
        return (
          <div
            key={fig.id}
            style={{
              left: `${box.x * 100}%`,
              top: `${box.y * 100}%`,
              width: `${box.w * 100}%`,
              height: `${box.h * 100}%`,
            }}
            onMouseDown={(e) => {
              if (activeTool === 'select' || activeTool === 'crop_figure') {
                e.stopPropagation();
                const pt = getRel(e.clientX, e.clientY);
                setFigAdjust({
                  id: fig.id,
                  mode: 'move',
                  startX: pt.x,
                  startY: pt.y,
                  orig: { x: fig.x, y: fig.y, w: fig.w, h: fig.h },
                  cur: { x: fig.x, y: fig.y, w: fig.w, h: fig.h },
                });
              }
            }}
            title="Kéo để di chuyển khung hình, kéo góc dưới phải để chỉnh kích thước"
            className="absolute border-2 border-emerald-500 bg-emerald-400/10 cursor-move"
          >
            <div className="flex w-fit items-center gap-1 bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
              <span>{fig.label}</span>
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteFigure(fig.id);
                }}
                className="hover:text-rose-200 cursor-pointer"
                title="Xóa vùng hình này"
              >
                ✕
              </button>
            </div>
            {/* Resize handle */}
            <div
              onMouseDown={(e) => {
                e.stopPropagation();
                const pt = getRel(e.clientX, e.clientY);
                setFigAdjust({
                  id: fig.id,
                  mode: 'resize',
                  startX: pt.x,
                  startY: pt.y,
                  orig: { x: fig.x, y: fig.y, w: fig.w, h: fig.h },
                  cur: { x: fig.x, y: fig.y, w: fig.w, h: fig.h },
                });
              }}
              title="Kéo để chỉnh kích thước vùng cắt hình"
              className="absolute -right-1.5 -bottom-1.5 h-3.5 w-3.5 rounded-sm border border-white bg-emerald-600 cursor-nwse-resize shadow"
            />
          </div>
        );
      })}

      {/* Active Drag Rectangle for Highlight, Crop Page, Crop Figure, Shapes */}
      {dragState && activeTool !== 'pen' && activeTool !== 'line' && activeTool !== 'arrow' && (
        <div
          style={{
            left: `${Math.min(dragState.startX, dragState.curX) * 100}%`,
            top: `${Math.min(dragState.startY, dragState.curY) * 100}%`,
            width: `${Math.abs(dragState.curX - dragState.startX) * 100}%`,
            height: `${Math.abs(dragState.curY - dragState.startY) * 100}%`,
          }}
          className={`pointer-events-none absolute border-2 border-dashed ${
            activeTool === 'crop_page'
              ? 'border-amber-600 bg-amber-400/15'
              : activeTool === 'crop_figure'
              ? 'border-emerald-600 bg-emerald-400/15'
              : 'border-blue-600 bg-blue-400/15'
          }`}
        />
      )}
    </div>
  );
};
