import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Columns2,
  FileEdit,
  FilePlus2,
  FileText,
  FileUp,
  FlaskConical,
  Layers,
  RotateCcw,
  Scissors,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FoxitPdfCanvas } from './components/FoxitPdfCanvas';
import { MathTextRenderer } from './components/MathTextRenderer';
import {
  CoffeeModal,
  KeyGuideModal,
  KeyPoolModal,
  LightboxModal,
  SlideModal,
  UserManualModal,
} from './components/Modals';
import { PageSidebar } from './components/PageSidebar';
import { RibbonBar } from './components/RibbonBar';
import { WordInspectorPanel } from './components/WordInspectorPanel';
import { APP_INFO } from './config/appInfo';
import { generateSingleDocxBlob } from './engines/docxExporter';
import {
  fixFormulaWithGemini,
  recognizePageWithGeminiPool,
  resolveGeminiApiModel,
} from './engines/geminiEngine';
import {
  cropFigureFromDataUrl,
  detectFiguresHeuristic,
  readImageFileToPageData,
  removeShadowsAndWhiten,
} from './engines/imageTools';
import {
  computeTrialStatus,
  isDateExpired,
  loadLocalTrialAnchor,
  loadSavedLicense,
  syncTrialAndLicenseWithHost,
  verifySavedLicenseOnline,
} from './engines/licenseEngine';
import { recognizePageOffline } from './engines/ocrEngine';
import { cleanPageImageDataUrl } from './engines/pdfCleaner';
import { detectPdfPageFigures, loadPdfDocumentPages } from './engines/pdfEngine';
import {
  createBlankPageItem,
  exportPagesToPdfBytes,
  renderTransformedPageDataUrl,
  splitPagesToZipBlob,
} from './engines/pdfManipulator';
import { auditRecognizedPages } from './engines/qaAuditor';
import { buildSampleExamPage } from './engines/sampleExam';
import {
  buildInitialSlideScript,
  exportFiguresOnlyZipBlob,
  exportLatexZipBlob,
  exportMarkdownZipBlob,
} from './engines/slideAndZipExporter';
import type {
  ApiKeyEntry,
  FormulaFormat,
  LicenseActivation,
  PageCropBox,
  PageItem,
  PdfAnnotation,
  PdfEditorTool,
  ProviderMode,
  RecognitionOptions,
  RibbonTab,
  SavedProjectMeta,
  TrialStatus,
  WordExportOptions,
} from './types';
import {
  deleteProjectById,
  listRecentProjects,
  loadProjectById,
  loadSavedKeys,
  saveKeysToLocal,
  saveProjectToDb,
  triggerBlobDownload,
} from './utils/storage';

type WorkspaceViewMode = 'split' | 'pdf_only' | 'word_only' | 'raw_edit';

function parseQuickPageRange(expr: string, maxPage: number): Set<number> {
  const result = new Set<number>();
  for (const part of expr.split(',')) {
    const p = part.trim();
    if (!p) continue;
    const range = p.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const start = Math.max(1, parseInt(range[1], 10));
      const end = Math.min(maxPage, parseInt(range[2], 10));
      for (let i = start; i <= end; i++) result.add(i);
    } else if (/^\d+$/.test(p)) {
      const n = parseInt(p, 10);
      if (n >= 1 && n <= maxPage) result.add(n);
    }
  }
  return result;
}

function renumberPages(list: PageItem[]): PageItem[] {
  return list.map((p, idx) => ({ ...p, pageNumber: idx + 1 }));
}

export function App() {
  const [ribbonTab, setRibbonTab] = useState<RibbonTab>('home');
  const [viewMode, setViewMode] = useState<WorkspaceViewMode>('split');
  const [zoom, setZoom] = useState(100);

  const [provider, setProvider] = useState<ProviderMode>('gemini');
  const [geminiPreset, setGeminiPreset] = useState<string>('gemini-3.5-flash-lite');
  const [customModel, setCustomModel] = useState<string>('');
  const [formulaFormat, setFormulaFormat] = useState<FormulaFormat>('equation');
  const [keys, setKeys] = useState<ApiKeyEntry[]>(() => loadSavedKeys());

  const [pages, setPages] = useState<PageItem[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const sourceDocsMapRef = useRef<Map<string, ArrayBuffer>>(new Map());
  const [projectId, setProjectId] = useState<string>(() => `proj-${Date.now()}`);
  const [recentProjects, setRecentProjects] = useState<SavedProjectMeta[]>([]);

  // Foxit Editor tool state
  const [activeTool, setActiveTool] = useState<PdfEditorTool>('select');
  const [toolColor, setToolColor] = useState('#ef4444');
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [editorFontSize, setEditorFontSize] = useState(18);
  const [undoStack, setUndoStack] = useState<Record<string, PdfAnnotation[][]>>({});

  const [recognitionOptions, setRecognitionOptions] = useState<RecognitionOptions>({
    crossCheckPdfText: true,
    keepSolutions: true,
    parallelKeys: true,
    underlineCorrect: true,
    autoCropOptimize: true,
    sharpness: 'high',
    removeWatermark: true,
    removeHeader: false,
    removeFooter: false,
    headerCutPercent: 8,
    footerCutPercent: 8,
    watermarkKeywords: '',
  });
  const [isCleaningPdf, setIsCleaningPdf] = useState(false);
  const [isVerifyingRenewal, setIsVerifyingRenewal] = useState(false);

  const [wordOptions, setWordOptions] = useState<WordExportOptions>({
    fontFamily: 'Times New Roman',
    fontSize: 12,
    pageSize: 'A4',
    marginPreset: 'normal',
    lineSpacing: 1.15,
    layoutMode: 'preserve_layout',
    imageScalePercent: 80,
    preserveOriginalStyles: true,
    colorizeLabels: true,
    autoTabOptions: true,
    trueFalseTable: false,
    examHeaderBox: false,
    pageNumberFooter: true,
    pageBreakPerPdfPage: false,
  });

  const [isRecognizing, setIsRecognizing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const [reviewedMap, setReviewedMap] = useState<Record<string, boolean>>({});
  const [auditTick, setAuditTick] = useState(0);
  const [copiedToast, setCopiedToast] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [isDraggingHome, setIsDraggingHome] = useState(false);

  // Modals
  const [keyPoolModalOpen, setKeyPoolModalOpen] = useState(false);
  const [slideModalOpen, setSlideModalOpen] = useState(false);
  const [slideScript, setSlideScript] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [keyGuideOpen, setKeyGuideOpen] = useState(false);
  const [coffeeModalOpen, setCoffeeModalOpen] = useState(false);
  const [coffeeAutoCheckUpdate, setCoffeeAutoCheckUpdate] = useState(false);
  const [lightboxPageId, setLightboxPageId] = useState<string | null>(null);

  // 30-day Trial & Google Sheet License State
  const [license, setLicense] = useState<LicenseActivation | null>(() => loadSavedLicense());
  const [trialStatus, setTrialStatus] = useState<TrialStatus>(() => {
    const anchor = loadLocalTrialAnchor();
    return computeTrialStatus({
      deviceId: anchor.deviceId,
      firstRunAt: anchor.firstRunAt,
      lastSeenAt: anchor.lastSeenAt,
      tampered: anchor.tampered,
    });
  });

  const openFileInputRef = useRef<HTMLInputElement>(null);
  const mergeFileInputRef = useRef<HTMLInputElement>(null);
  const qaSectionRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 3800);
  }, []);

  const isLicensed = Boolean(
    license && license.status === 'active' && !isDateExpired(license.expiresAt || '')
  );
  const isLicenseExpiredOrRevoked = Boolean(
    license &&
      (license.status === 'expired' ||
        license.status === 'revoked' ||
        (license.status === 'active' && isDateExpired(license.expiresAt || '')))
  );
  const isAccessBlocked = !isLicensed && (trialStatus.isExpired || isLicenseExpiredOrRevoked);

  const requireActiveTrialOrLicense = useCallback(() => {
    if (!isAccessBlocked) return true;
    showToast(
      isLicenseExpiredOrRevoked
        ? `Key bản quyền đã hết hạn (${license?.expiresAt || ''}). Vui lòng nhập Key mới từ tác giả ${APP_INFO.author} để tiếp tục.`
        : `Đã hết ${APP_INFO.trialDays} ngày dùng thử. Vui lòng nhập Key bản quyền từ tác giả ${APP_INFO.author} để tiếp tục.`
    );
    setCoffeeAutoCheckUpdate(false);
    setCoffeeModalOpen(true);
    return false;
  }, [isAccessBlocked, isLicenseExpiredOrRevoked, license?.expiresAt, showToast]);

  const handleGoHome = useCallback(() => {
    abortRef.current?.abort();
    sourceDocsMapRef.current.clear();
    setPages([]);
    setActivePageId(null);
    setReviewedMap({});
    setUndoStack({});
    setProjectId(`proj-${Date.now()}`);
    setRibbonTab('home');
    setActiveTool('select');
    setSlideModalOpen(false);
    setManualOpen(false);
    setKeyGuideOpen(false);
    setCoffeeModalOpen(false);
    setKeyPoolModalOpen(false);
    setLightboxPageId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    listRecentProjects().then(setRecentProjects);
    syncTrialAndLicenseWithHost().then(({ trial, license: hostLic }) => {
      setTrialStatus(trial);
      if (hostLic) {
        setLicense(hostLic);
        if (hostLic.key) {
          void verifySavedLicenseOnline(hostLic, trial.deviceId).then((verified) => {
            setLicense(verified);
          });
        }
      }
    });
  }, []);

  useEffect(() => {
    const onOpenManual = () => setManualOpen(true);
    const onOpenCoffee = () => {
      setCoffeeAutoCheckUpdate(false);
      setCoffeeModalOpen(true);
    };
    const onOpenCoffeeUpdate = () => {
      setCoffeeAutoCheckUpdate(true);
      setCoffeeModalOpen(true);
    };
    const onGoHomeEv = () => handleGoHome();
    const onOpenApiTab = () => setRibbonTab('api_key');
    const onOpenKeyPool = () => setKeyPoolModalOpen(true);
    const onOpenKeyGuide = () => setKeyGuideOpen(true);
    window.addEventListener('bht-open-manual', onOpenManual);
    window.addEventListener('bht-open-coffee', onOpenCoffee);
    window.addEventListener('bht-open-coffee-update', onOpenCoffeeUpdate);
    window.addEventListener('bht-go-home', onGoHomeEv);
    window.addEventListener('bht-open-api-tab', onOpenApiTab);
    window.addEventListener('bht-open-key-pool', onOpenKeyPool);
    window.addEventListener('bht-open-key-guide', onOpenKeyGuide);
    return () => {
      window.removeEventListener('bht-open-manual', onOpenManual);
      window.removeEventListener('bht-open-coffee', onOpenCoffee);
      window.removeEventListener('bht-open-coffee-update', onOpenCoffeeUpdate);
      window.removeEventListener('bht-go-home', onGoHomeEv);
      window.removeEventListener('bht-open-api-tab', onOpenApiTab);
      window.removeEventListener('bht-open-key-pool', onOpenKeyPool);
      window.removeEventListener('bht-open-key-guide', onOpenKeyGuide);
    };
  }, [handleGoHome]);

  // Auto-save recent project
  useEffect(() => {
    if (pages.length === 0) return;
    const timer = setTimeout(async () => {
      const firstName = pages[0]?.name.split(' - ')[0] || 'Dự án mới';
      await saveProjectToDb({
        id: projectId,
        title: firstName,
        updatedAt: Date.now(),
        pagesCount: pages.length,
        recognizedCount: pages.filter((p) => p.status === 'done').length,
        pages,
        formulaFormat,
        wordOptions,
      });
      setRecentProjects(await listRecentProjects());
    }, 900);
    return () => clearTimeout(timer);
  }, [pages, projectId, formulaFormat, wordOptions]);

  const handleSaveKeys = useCallback((nextKeys: ApiKeyEntry[]) => {
    setKeys(nextKeys);
    saveKeysToLocal(nextKeys);
  }, []);

  const handleKeyStatusChange = useCallback(
    (keyId: string, status: ApiKeyEntry['status'], message?: string) => {
      setKeys((prev) => {
        const next = prev.map((k) => (k.id === keyId ? { ...k, status, message } : k));
        saveKeysToLocal(next);
        return next;
      });
    },
    []
  );

  // Upload / Merge files
  const ingestFiles = useCallback(
    async (inputFiles: FileList | File[], appendMode: boolean) => {
      const sorted = Array.from(inputFiles).sort((a, b) =>
        a.name.localeCompare(b.name, 'vi', { numeric: true })
      );
      if (sorted.length === 0) return;

      const baseStart = appendMode ? pages.length + 1 : 1;
      let nextPageNum = baseStart;
      const newPages: PageItem[] = [];

      if (!appendMode) {
        sourceDocsMapRef.current.clear();
      }

      for (const file of sorted) {
        if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
          showToast(`Đang tải PDF "${file.name}"...`);
          const docId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const { pages: pdfPages, pdfBytes } = await loadPdfDocumentPages(file, nextPageNum, docId);
          sourceDocsMapRef.current.set(docId, pdfBytes);
          newPages.push(...pdfPages);
          nextPageNum += pdfPages.length;
        } else if (file.type.startsWith('image/')) {
          const imgData = await readImageFileToPageData(file);
          newPages.push({
            id: `img-${Date.now()}-${nextPageNum}-${Math.random().toString(36).slice(2, 6)}`,
            pageNumber: nextPageNum,
            name: file.name,
            width: imgData.width,
            height: imgData.height,
            previewDataUrl: imgData.dataUrl,
            originalDataUrl: imgData.dataUrl,
            isBlank: imgData.isBlank,
            selected: !imgData.isBlank,
            status: 'pending',
            hasTextLayer: false,
            figures: [],
            extractedText: '',
            sourceType: 'image',
            rotation: 0,
            cropBox: null,
            annotations: [],
          });
          nextPageNum++;
        }
      }

      if (newPages.length > 0) {
        setPages((prev) => (appendMode ? renumberPages([...prev, ...newPages]) : newPages));
        setActivePageId((cur) => (appendMode && cur ? cur : newPages[0].id));
        showToast(
          appendMode
            ? `Đã nối thêm ${newPages.length} trang vào tài liệu.`
            : `Đã mở ${newPages.length} trang thành công.`
        );
      }
    },
    [pages.length, showToast]
  );

  // Paste image Ctrl+V
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) {
            imageFiles.push(
              new File([f], `Anh_dan_${Date.now()}.png`, { type: f.type })
            );
          }
        }
      }
      if (imageFiles.length > 0) {
        ingestFiles(imageFiles, pages.length > 0);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [ingestFiles, pages.length]);

  const activePage = pages.find((p) => p.id === activePageId) || pages[0] || null;

  const handleLoadDemo = async () => {
    const demoPage = await buildSampleExamPage();
    sourceDocsMapRef.current.clear();
    setProjectId(`demo-${Date.now()}`);
    setPages([demoPage]);
    setActivePageId(demoPage.id);
    setViewMode('split');
    showToast('Đã mở Đề mẫu Toán 12 — sẵn sàng xem song song PDF ↔ Word & chỉnh sửa!');
  };

  // Recognition runner
  const runRecognitionOnPages = async (
    targetPages: PageItem[],
    overrideProvider?: ProviderMode,
    overrideModel?: string
  ) => {
    if (!requireActiveTrialOrLicense()) return;
    if (targetPages.length === 0) return;
    const activeProvider = overrideProvider || provider;
    const activeModel = overrideModel || resolveGeminiApiModel(geminiPreset, customModel);

    if (activeProvider === 'gemini') {
      const usableKeys = keys.filter((k) => k.key.trim() && k.status !== 'invalid');
      if (usableKeys.length === 0) {
        setRibbonTab('api_key');
        showToast('Hệ thống đang dùng AI phân tích để tránh lỗi công thức. Hãy nhập Gemini API Key (hoặc chuyển sang Đọc trên máy 0 Key).');
        return;
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsRecognizing(true);
    setViewMode((cur) => (cur === 'pdf_only' ? 'split' : cur));
    if (!targetPages.some((p) => p.id === activePageId)) {
      setActivePageId(targetPages[0].id);
    }
    let completed = 0;

    const updateOnePage = (id: string, patch: Partial<PageItem>) => {
      setPages((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    };

    try {
      const usableKeyCount = Math.max(
        1,
        keys.filter((k) => k.key.trim() && k.status !== 'invalid').length
      );
      const concurrency =
        activeProvider === 'gemini' && recognitionOptions.parallelKeys
          ? Math.min(8, usableKeyCount)
          : 1;

      let cursor = 0;
      const workerTask = async (workerIdx: number) => {
        while (cursor < targetPages.length) {
          if (controller.signal.aborted) break;
          const idx = cursor++;
          const pg = targetPages[idx];
          updateOnePage(pg.id, { status: 'processing', errorMessage: undefined });
          setProgressText(`${completed}/${targetPages.length}`);

          try {
            const pdfBytes = pg.sourceDocId ? sourceDocsMapRef.current.get(pg.sourceDocId) || null : null;
            const pageIndex1Based = (pg.sourcePageIndex ?? 0) + 1;

            let figs = pg.figures;
            if (figs.length === 0 && activeProvider !== 'offline_doc') {
              figs =
                pg.sourceType === 'pdf' && pdfBytes && !pg.cropBox && pg.rotation === 0
                  ? await detectPdfPageFigures(pdfBytes, pageIndex1Based, pg.previewDataUrl, pg.pageNumber)
                  : await detectFiguresHeuristic(pg.previewDataUrl, pg.pageNumber);
            }

            let resultText = '';
            if (activeProvider === 'gemini') {
              resultText = await recognizePageWithGeminiPool(
                pg,
                figs,
                keys,
                activeModel,
                recognitionOptions,
                workerIdx,
                handleKeyStatusChange,
                controller.signal
              );

              // Auto-crop any [[HINH_AUTO:x,y,w,h]] coordinates returned by AI into real 300 DPI figures
              const autoRegex = /\[\[HINH_AUTO:\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\]\]/g;
              const matches = Array.from(resultText.matchAll(autoRegex));
              for (const m of matches) {
                const rx = Math.max(0, Math.min(0.95, parseFloat(m[1]) / 100));
                const ry = Math.max(0, Math.min(0.95, parseFloat(m[2]) / 100));
                const rw = Math.max(0.04, Math.min(1 - rx, parseFloat(m[3]) / 100));
                const rh = Math.max(0.04, Math.min(1 - ry, parseFloat(m[4]) / 100));
                const nextLabel = `HINH_${figs.length + 1}`;
                const newCrop = await cropFigureFromDataUrl(
                  pg.previewDataUrl,
                  { x: rx, y: ry, w: rw, h: rh },
                  pg.pageNumber,
                  nextLabel,
                  'auto'
                );
                figs = [...figs, newCrop];
                resultText = resultText.replace(m[0], `[[${nextLabel}]]`);
              }
            } else {
              const res = await recognizePageOffline(
                { ...pg, figures: figs },
                pdfBytes,
                pageIndex1Based,
                activeProvider,
                recognitionOptions
              );
              resultText = res.text;
              figs = res.figures;
            }

            const safeText =
              resultText.trim().length > 0
                ? resultText
                : figs.length > 0
                ? figs.map((f) => `[[${f.label}]]`).join('\n')
                : '(Trang không có văn bản nhận diện được)';

            updateOnePage(pg.id, {
              status: 'done',
              extractedText: safeText,
              figures: figs,
            });
            completed++;
            setProgressText(`${completed}/${targetPages.length}`);
          } catch (err) {
            updateOnePage(pg.id, {
              status: 'error',
              errorMessage: err instanceof Error ? err.message : 'Lỗi nhận diện',
            });
            completed++;
            setProgressText(`${completed}/${targetPages.length}`);
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, (_, i) => workerTask(i)));
      showToast(`Đã chuyển đổi xong ${completed}/${targetPages.length} trang.`);
    } finally {
      setIsRecognizing(false);
      setProgressText('');
      abortRef.current = null;
    }
  };

  // Foxit Annotation helpers with Undo
  const pushUndoSnapshot = (pageId: string, prevAnns: PdfAnnotation[]) => {
    setUndoStack((prev) => ({
      ...prev,
      [pageId]: [...(prev[pageId] || []).slice(-19), prevAnns],
    }));
  };

  const handleAddAnnotation = (ann: PdfAnnotation) => {
    if (!activePage) return;
    pushUndoSnapshot(activePage.id, activePage.annotations);
    setPages((prev) =>
      prev.map((p) =>
        p.id === activePage.id ? { ...p, annotations: [...p.annotations, ann] } : p
      )
    );
  };

  const handleUpdateAnnotation = (annId: string, patch: Partial<PdfAnnotation>) => {
    if (!activePage) return;
    setPages((prev) =>
      prev.map((p) =>
        p.id === activePage.id
          ? {
              ...p,
              annotations: p.annotations.map((a) => (a.id === annId ? { ...a, ...patch } : a)),
            }
          : p
      )
    );
  };

  const handleDeleteAnnotation = (annId: string) => {
    if (!activePage) return;
    pushUndoSnapshot(activePage.id, activePage.annotations);
    setPages((prev) =>
      prev.map((p) =>
        p.id === activePage.id
          ? { ...p, annotations: p.annotations.filter((a) => a.id !== annId) }
          : p
      )
    );
  };

  const handleUndoAnnotation = () => {
    if (!activePage) return;
    const stack = undoStack[activePage.id] || [];
    if (stack.length === 0) return;
    const prevState = stack[stack.length - 1];
    setUndoStack((prev) => ({ ...prev, [activePage.id]: stack.slice(0, -1) }));
    setPages((prev) =>
      prev.map((p) => (p.id === activePage.id ? { ...p, annotations: prevState } : p))
    );
  };

  // Page Manipulation: Rotate, Crop, Reorder, Duplicate, Insert Blank, Split, Extract, Merge
  const applyPageTransform = async (
    pageId: string,
    nextRotation: 0 | 90 | 180 | 270,
    nextCropBox: PageCropBox | null
  ) => {
    const target = pages.find((p) => p.id === pageId);
    if (!target) return;
    const baseUrl = target.originalDataUrl || target.previewDataUrl;
    const transformed = await renderTransformedPageDataUrl(baseUrl, nextRotation, nextCropBox);
    setPages((prev) =>
      prev.map((p) =>
        p.id === pageId
          ? {
              ...p,
              rotation: nextRotation,
              cropBox: nextCropBox,
              previewDataUrl: transformed.dataUrl,
              width: transformed.width,
              height: transformed.height,
            }
          : p
      )
    );
  };

  const handleRotatePage = async (pageId: string, delta: 90 | -90) => {
    const target = pages.find((p) => p.id === pageId);
    if (!target) return;
    const nextRot = (((target.rotation + delta) % 360) + 360) % 360 as 0 | 90 | 180 | 270;
    await applyPageTransform(pageId, nextRot, target.cropBox || null);
    showToast(`Đã xoay Trang ${target.pageNumber} (${nextRot}°).`);
  };

  const handleApplyPageCrop = async (cropBox: PageCropBox) => {
    if (!activePage) return;
    await applyPageTransform(activePage.id, activePage.rotation, cropBox);
    setActiveTool('select');
    showToast(`Đã cắt khung Trang ${activePage.pageNumber}.`);
  };

  const handleResetCropPage = async () => {
    if (!activePage) return;
    await applyPageTransform(activePage.id, activePage.rotation, null);
    showToast(`Đã khôi phục khung gốc Trang ${activePage.pageNumber}.`);
  };

  const handleMovePage = (pageId: string, dir: -1 | 1) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === pageId);
      if (idx < 0) return prev;
      const targetIdx = idx + dir;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, moved);
      return renumberPages(copy);
    });
  };

  const handleDuplicatePage = () => {
    if (!activePage) return;
    const clone: PageItem = {
      ...activePage,
      id: `${activePage.id}-copy-${Date.now()}`,
      figures: activePage.figures.map((f) => ({ ...f, id: `${f.id}-${Date.now()}` })),
      annotations: activePage.annotations.map((a) => ({ ...a, id: `${a.id}-${Date.now()}` })),
    };
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === activePage.id);
      const copy = [...prev];
      copy.splice(idx + 1, 0, clone);
      return renumberPages(copy);
    });
    setActivePageId(clone.id);
    showToast(`Đã nhân bản Trang ${activePage.pageNumber}.`);
  };

  const handleInsertBlankPage = () => {
    const blank = createBlankPageItem(pages.length + 1);
    setPages((prev) => {
      const idx = activePage ? prev.findIndex((p) => p.id === activePage.id) : prev.length - 1;
      const copy = [...prev];
      copy.splice(idx + 1, 0, blank);
      return renumberPages(copy);
    });
    setActivePageId(blank.id);
    showToast('Đã chèn thêm 1 trang trắng.');
  };

  const handleExportPdfPages = async (targetPages: PageItem[], filename: string) => {
    if (!requireActiveTrialOrLicense()) return;
    if (targetPages.length === 0) return;
    showToast('Đang xuất tệp PDF...');
    const bytes = await exportPagesToPdfBytes(targetPages, sourceDocsMapRef.current);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
    triggerBlobDownload(blob, filename);
    showToast(`Đã xuất "${filename}" thành công!`);
  };

  const handleSplitPdfZip = async () => {
    if (!requireActiveTrialOrLicense()) return;
    if (pages.length === 0) return;
    const raw = window.prompt('Nhập số trang cho mỗi tệp PDF sau khi tách (mặc định 1 trang/tệp):', '1');
    if (raw === null) return;
    const chunk = Math.max(1, parseInt(raw, 10) || 1);
    const blob = await splitPagesToZipBlob(pages, sourceDocsMapRef.current, chunk);
    triggerBlobDownload(blob, 'BHT_Tach_PDF.zip');
    showToast(`Đã tách PDF thành từng phần (${chunk} trang/tệp) dạng .zip!`);
  };

  // Figure & Shadow tools
  const handleAutoDetectFigures = async () => {
    if (!activePage) return;
    const pdfBytes = activePage.sourceDocId
      ? sourceDocsMapRef.current.get(activePage.sourceDocId) || null
      : null;
    const figs =
      activePage.sourceType === 'pdf' && pdfBytes && !activePage.cropBox
        ? await detectPdfPageFigures(
            pdfBytes,
            (activePage.sourcePageIndex ?? 0) + 1,
            activePage.previewDataUrl,
            activePage.pageNumber
          )
        : await detectFiguresHeuristic(activePage.previewDataUrl, activePage.pageNumber);
    setPages((prev) =>
      prev.map((p) => (p.id === activePage.id ? { ...p, figures: figs } : p))
    );
    showToast(`Đã tự tách ${figs.length} hình ở Trang ${activePage.pageNumber}.`);
  };

  const handleAddFigureCrop = async (rect: { x: number; y: number; w: number; h: number }) => {
    if (!activePage) return;
    const label = `HINH_${activePage.figures.length + 1}`;
    const crop = await cropFigureFromDataUrl(
      activePage.previewDataUrl,
      rect,
      activePage.pageNumber,
      label,
      'manual'
    );
    setPages((prev) =>
      prev.map((p) =>
        p.id === activePage.id
          ? {
              ...p,
              figures: [...p.figures, crop],
              extractedText: p.extractedText ? `${p.extractedText}\n[[${label}]]` : p.extractedText,
            }
          : p
      )
    );
    showToast(`Đã khoanh thêm [[${label}]].`);
  };

  const handleRemoveShadows = async () => {
    if (!activePage) return;
    showToast('Đang khử bóng & làm trắng nền...');
    const cleaned = await removeShadowsAndWhiten(activePage.previewDataUrl);
    setPages((prev) =>
      prev.map((p) =>
        p.id === activePage.id ? { ...p, previewDataUrl: cleaned, shadowRemoved: true } : p
      )
    );
    showToast(`Đã khử bóng sáng đẹp cho Trang ${activePage.pageNumber}.`);
  };

  const handleCleanPdfPages = async () => {
    if (pages.length === 0) return;
    if (!requireActiveTrialOrLicense()) return;
    if (
      !recognitionOptions.removeWatermark &&
      !recognitionOptions.removeHeader &&
      !recognitionOptions.removeFooter
    ) {
      showToast('Vui lòng tick chọn ít nhất 1 mục (Watermark, Header hoặc Footer) để xóa.');
      return;
    }

    const selected = pages.filter((p) => p.selected);
    const targets = selected.length > 0 ? selected : pages;
    const targetIds = new Set(targets.map((p) => p.id));

    setIsCleaningPdf(true);
    showToast(`Đang xóa Watermark / Header / Footer cho ${targets.length} trang...`);

    try {
      const cleanedMap = new Map<string, { cleanUrl: string; origUrl: string }>();
      for (const p of targets) {
        const origUrl = p.originalDataUrl || p.previewDataUrl;
        const cleanUrl = await cleanPageImageDataUrl(origUrl, {
          removeWatermark: recognitionOptions.removeWatermark,
          removeHeader: recognitionOptions.removeHeader,
          removeFooter: recognitionOptions.removeFooter,
          headerCutPercent: recognitionOptions.headerCutPercent,
          footerCutPercent: recognitionOptions.footerCutPercent,
          watermarkKeywords: recognitionOptions.watermarkKeywords,
        });
        cleanedMap.set(p.id, { cleanUrl, origUrl });
      }

      setPages((prev) =>
        prev.map((p) => {
          const res = cleanedMap.get(p.id);
          if (!res || !targetIds.has(p.id)) return p;
          return {
            ...p,
            originalDataUrl: res.origUrl,
            previewDataUrl: res.cleanUrl,
            watermarkCleaned: true,
          };
        })
      );

      const parts = [
        recognitionOptions.removeWatermark ? 'Watermark' : '',
        recognitionOptions.removeHeader ? 'Header' : '',
        recognitionOptions.removeFooter ? 'Footer' : '',
      ].filter(Boolean);
      showToast(
        `Đã xóa ${parts.join(', ')} cho ${targets.length} trang PDF! Có thể lưu PDF mới hoặc chuyển sang Word ngay.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi khi làm sạch PDF.');
    } finally {
      setIsCleaningPdf(false);
    }
  };

  const handleRestoreCleanedPages = () => {
    setPages((prev) =>
      prev.map((p) =>
        p.watermarkCleaned && p.originalDataUrl
          ? { ...p, previewDataUrl: p.originalDataUrl, watermarkCleaned: false }
          : p
      )
    );
    showToast('Đã khôi phục ảnh PDF gốc trước khi xóa Watermark / Header / Footer.');
  };

  // QA Audit
  const auditSummary = useMemo(
    () => auditRecognizedPages(pages, reviewedMap),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pages, reviewedMap, auditTick]
  );

  const questionCountsByPage = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const q of auditSummary.questions) {
      if (!q.reviewed && (q.issues.length > 0 || q.confidence < 88)) {
        counts[q.pageNumber] = (counts[q.pageNumber] || 0) + 1;
      }
    }
    return counts;
  }, [auditSummary]);

  const handleFixFormulaWithAi = async (questionId: string) => {
    if (!requireActiveTrialOrLicense()) return;
    const q = auditSummary.questions.find((item) => item.id === questionId);
    if (!q) return;
    try {
      const fixed = await fixFormulaWithGemini(
        q.rawText,
        q.issues.map((i) => i.message).join('; '),
        keys,
        resolveGeminiApiModel(geminiPreset, customModel)
      );
      setPages((prev) =>
        prev.map((p) =>
          p.pageNumber === q.pageNumber
            ? { ...p, extractedText: p.extractedText.replace(q.rawText, fixed) }
            : p
        )
      );
      showToast(`Đã sửa công thức ${q.indexLabel}!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không gọi được AI sửa lỗi');
    }
  };

  const handleExportWord = async () => {
    if (!requireActiveTrialOrLicense()) return;
    setIsExporting(true);
    try {
      if (formulaFormat === 'both') {
        const b1 = await generateSingleDocxBlob(pages, 'equation', wordOptions);
        const b2 = await generateSingleDocxBlob(pages, 'latex', wordOptions);
        triggerBlobDownload(b1, 'BHT_Word_Equation.docx');
        setTimeout(() => triggerBlobDownload(b2, 'BHT_Word_LaTeX.docx'), 350);
        showToast('Đã xuất đủ 2 tệp Word (Equation + LaTeX)!');
      } else {
        const blob = await generateSingleDocxBlob(pages, formulaFormat, wordOptions);
        triggerBlobDownload(blob, `BHT_Chuyen_Doi_${formulaFormat}.docx`);
        showToast('Đã xuất tệp Word (.docx) thành công!');
      }
    } finally {
      setIsExporting(false);
    }
  };

  const selectedCount = pages.filter((p) => p.selected).length;
  const donePages = pages.filter((p) => p.status === 'done' && p.extractedText.trim());
  const validKeyCount = keys.filter((k) => k.key.trim() && k.status !== 'invalid').length;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
      <RibbonBar
        activeTab={ribbonTab}
        onSelectTab={setRibbonTab}
        onGoHome={handleGoHome}
        onOpenFiles={() => openFileInputRef.current?.click()}
        onMergeMorePdf={() => mergeFileInputRef.current?.click()}
        onLoadDemo={handleLoadDemo}
        provider={provider}
        onChangeProvider={setProvider}
        geminiPreset={geminiPreset}
        onChangeGeminiPreset={setGeminiPreset}
        customModel={customModel}
        onChangeCustomModel={setCustomModel}
        validKeyCount={validKeyCount}
        totalKeyCount={keys.length}
        primaryKeyValue={keys[0]?.key || ''}
        onChangePrimaryKey={(val) => {
          const next = [...keys];
          if (next.length === 0) {
            next.push({ id: 'k1', key: val, status: 'untested' });
          } else {
            next[0] = { ...next[0], key: val, status: 'untested' };
          }
          handleSaveKeys(next);
        }}
        onUpdatePrimaryKeyStatus={(status, message) => {
          if (keys[0]) {
            handleKeyStatusChange(keys[0].id, status, message);
          }
        }}
        recognitionOptions={recognitionOptions}
        onUpdateRecognitionOptions={(patch) =>
          setRecognitionOptions((prev) => ({ ...prev, ...patch }))
        }
        onOpenKeyModal={() => setKeyPoolModalOpen(true)}
        onRecognizeWithGemini={() => {
          const targets = pages.filter((p) => p.selected);
          const finalTargets = targets.length > 0 ? targets : activePage ? [activePage] : [];
          if (finalTargets.length === 0) return;
          if (validKeyCount === 0) {
            setRibbonTab('api_key');
            showToast('Hãy nhập Gemini API Key để đọc chính xác công thức phức tạp!');
            return;
          }
          runRecognitionOnPages(finalTargets, 'gemini');
        }}
        imageScalePercent={wordOptions.imageScalePercent}
        onChangeImageScalePercent={(pct) =>
          setWordOptions((prev) => ({ ...prev, imageScalePercent: pct }))
        }
        formulaFormat={formulaFormat}
        onChangeFormulaFormat={setFormulaFormat}
        layoutMode={wordOptions.layoutMode}
        onChangeLayoutMode={(layoutMode) =>
          setWordOptions((prev) => ({ ...prev, layoutMode }))
        }
        activeTool={activeTool}
        onSelectTool={(t) => {
          setActiveTool(t);
          if (t !== 'crop_figure' && viewMode === 'word_only') {
            setViewMode('split');
          }
        }}
        toolColor={toolColor}
        onChangeToolColor={setToolColor}
        strokeWidth={strokeWidth}
        onChangeStrokeWidth={setStrokeWidth}
        fontSize={editorFontSize}
        onChangeFontSize={setEditorFontSize}
        onInsertImageStamp={(dataUrl) => {
          handleAddAnnotation({
            id: `ann-${Date.now()}`,
            type: 'image',
            x: 0.35,
            y: 0.72,
            w: 0.22,
            h: 0.14,
            color: toolColor,
            strokeWidth: 1,
            opacity: 1,
            imageDataUrl: dataUrl,
          });
          setActiveTool('select');
          showToast('Đã chèn ảnh / chữ ký lên trang (kéo để di chuyển).');
        }}
        onUndoAnnotation={handleUndoAnnotation}
        onClearPageAnnotations={() => {
          if (!activePage) return;
          pushUndoSnapshot(activePage.id, activePage.annotations);
          setPages((prev) =>
            prev.map((p) => (p.id === activePage.id ? { ...p, annotations: [] } : p))
          );
        }}
        canUndo={!!(activePage && (undoStack[activePage.id]?.length || 0) > 0)}
        hasActivePage={!!activePage}
        selectedCount={selectedCount}
        pagesCount={pages.length}
        doneCount={donePages.length}
        onRotateLeft={() => activePage && handleRotatePage(activePage.id, -90)}
        onRotateRight={() => activePage && handleRotatePage(activePage.id, 90)}
        onResetCropPage={handleResetCropPage}
        onMovePageUp={() => activePage && handleMovePage(activePage.id, -1)}
        onMovePageDown={() => activePage && handleMovePage(activePage.id, 1)}
        onDuplicatePage={handleDuplicatePage}
        onInsertBlankPage={handleInsertBlankPage}
        onDeleteSelectedPages={() => {
          setPages((prev) => {
            const kept = renumberPages(prev.filter((p) => !p.selected));
            setActivePageId(kept[0]?.id || null);
            return kept;
          });
        }}
        onExtractSelectedToPdf={() =>
          handleExportPdfPages(pages.filter((p) => p.selected), 'BHT_Trich_Xuat_Trang.pdf')
        }
        onSplitPdfZip={handleSplitPdfZip}
        onExportEditedPdf={() => handleExportPdfPages(pages, 'BHT_PDF_Da_Chinh_Sua.pdf')}
        isRecognizing={isRecognizing}
        progressText={progressText}
        onRecognizeCurrent={() => activePage && runRecognitionOnPages([activePage])}
        onRecognizeSelected={() => runRecognitionOnPages(pages.filter((p) => p.selected))}
        onStopRecognition={() => abortRef.current?.abort()}
        onAutoDetectFigures={handleAutoDetectFigures}
        onRemoveShadows={handleRemoveShadows}
        onCleanPdfPages={handleCleanPdfPages}
        onOpenSlideModal={() => {
          if (!requireActiveTrialOrLicense()) return;
          setSlideScript(buildInitialSlideScript(pages));
          setSlideModalOpen(true);
        }}
        onExportWord={handleExportWord}
        onExportMarkdownZip={async () => {
          if (!requireActiveTrialOrLicense()) return;
          triggerBlobDownload(await exportMarkdownZipBlob(pages), 'BHT_Markdown_Hinh.zip');
        }}
        onExportLatexZip={async () => {
          if (!requireActiveTrialOrLicense()) return;
          triggerBlobDownload(await exportLatexZipBlob(pages), 'BHT_XeLaTeX_Hinh.zip');
        }}
        onOpenManual={() => setManualOpen(true)}
        onOpenKeyGuide={() => setKeyGuideOpen(true)}
        onOpenCoffee={() => {
          setCoffeeAutoCheckUpdate(false);
          setCoffeeModalOpen(true);
        }}
        onScrollToQa={() => qaSectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
        license={license}
        trialStatus={trialStatus}
      />

      {isAccessBlocked && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-rose-200 bg-white p-6 text-center shadow-2xl space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-2xl">
              🔒
            </div>
            <h2 className="text-lg font-extrabold text-slate-900">
              {isLicenseExpiredOrRevoked
                ? license?.status === 'revoked'
                  ? 'Key bản quyền đã bị khóa'
                  : 'Key bản quyền đã hết hạn'
                : `Đã hết ${trialStatus.totalDays} ngày dùng thử`}
            </h2>
            <p className="text-xs leading-relaxed text-slate-600">
              {isLicenseExpiredOrRevoked ? (
                <>
                  Mã Key <code className="font-mono font-bold text-rose-700">{license?.key}</code>{' '}
                  {license?.status === 'revoked'
                    ? 'đã bị khóa.'
                    : `đã hết hạn vào ${license?.expiresAt || 'trước đó'}.`}{' '}
                  Phần mềm tạm khóa tất cả tính năng cho đến khi được kích hoạt Key mới.
                </>
              ) : (
                <>
                  Thời hạn dùng thử {trialStatus.totalDays} ngày trên máy này đã kết thúc. Vui lòng
                  nhập Key bản quyền từ tác giả <strong>{APP_INFO.author}</strong> để tiếp tục sử
                  dụng.
                </>
              )}
            </p>
            <div className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              Mã máy (HWID): <code className="font-mono font-bold text-slate-800">{trialStatus.deviceId}</code>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setCoffeeAutoCheckUpdate(false);
                  setCoffeeModalOpen(true);
                }}
                className="w-full rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-rose-700 cursor-pointer"
              >
                🔑 Nhập Key bản quyền để mở khóa
              </button>
              {isLicenseExpiredOrRevoked && license?.key && (
                <button
                  type="button"
                  disabled={isVerifyingRenewal}
                  onClick={async () => {
                    setIsVerifyingRenewal(true);
                    try {
                      const verified = await verifySavedLicenseOnline(license, trialStatus.deviceId);
                      setLicense(verified);
                      if (verified.status === 'active' && !isDateExpired(verified.expiresAt || '')) {
                        showToast(
                          `✅ Đã gia hạn thành công (${verified.tier}) · Hạn dùng: ${verified.expiresAt || 'Vĩnh viễn'}`
                        );
                      } else {
                        showToast(
                          verified.message ||
                            'Key hiện tại vẫn đang hết hạn/bị khóa trên hệ thống. Vui lòng liên hệ tác giả Bùi Hoàng Thuấn.'
                        );
                      }
                    } finally {
                      setIsVerifyingRenewal(false);
                    }
                  }}
                  className="w-full rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                >
                  {isVerifyingRenewal
                    ? '⏳ Đang kiểm tra gia hạn từ máy chủ...'
                    : '🔄 Kiểm tra gia hạn Key hiện tại'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Hidden File Inputs */}
      <input
        ref={openFileInputRef}
        type="file"
        multiple
        accept=".pdf,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) ingestFiles(e.target.files, false);
          e.target.value = '';
        }}
      />
      <input
        ref={mergeFileInputRef}
        type="file"
        multiple
        accept=".pdf,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) ingestFiles(e.target.files, true);
          e.target.value = '';
        }}
      />

      {toastMsg && (
        <div className="fixed right-4 bottom-4 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg">
          {toastMsg}
        </div>
      )}

      {/* ==================== HOME SCREEN WHEN NO DOCUMENT LOADED ==================== */}
      {pages.length === 0 ? (
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-6 px-4 py-8">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingHome(true);
            }}
            onDragLeave={() => setIsDraggingHome(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingHome(false);
              if (e.dataTransfer.files?.length) ingestFiles(e.dataTransfer.files, false);
            }}
            className={`rounded-3xl border-2 border-dashed p-8 text-center transition bg-white shadow-sm ${
              isDraggingHome ? 'border-blue-600 bg-blue-50/70' : 'border-slate-300'
            }`}
          >
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-teal-600 text-white shadow">
              <FileUp className="h-7 w-7" />
            </div>
            <h1 className="text-xl font-extrabold text-slate-900">
              BHT pdf to word — Chỉnh sửa PDF &amp; Chuyển đổi sang Word chuẩn bố cục
            </h1>
            <p className="mx-auto mt-2 max-w-2xl text-xs leading-relaxed text-slate-600">
              Kéo thả một hoặc nhiều tệp <strong>PDF / Ảnh chụp</strong> vào đây, hoặc nhấn{' '}
              <kbd className="rounded border bg-slate-100 px-1.5 py-0.5 font-mono">Ctrl + V</kbd> để dán ảnh trực tiếp.
              Hỗ trợ chọn, cắt, xoay, nối trang PDF, chỉnh sửa kiểu Foxit PhantomPDF và xem trước song song PDF gốc ↔ Word trước khi xuất.
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => openFileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow hover:bg-blue-700 cursor-pointer"
              >
                <FileUp className="h-4 w-4" />
                Mở tệp PDF / Ảnh từ máy
              </button>
              <button
                type="button"
                onClick={handleLoadDemo}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-5 py-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              >
                <FlaskConical className="h-4 w-4" />
                Mở Đề mẫu Toán 12 (0 Key)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="mb-1.5 flex items-center gap-2 text-xs font-extrabold text-blue-700">
                <FileEdit className="h-4 w-4" /> Chỉnh sửa PDF kiểu Foxit
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Thêm chữ tiếng Việt, Highlight, Gạch chân, Bút vẽ, Hình khối, Xóa trắng (Whiteout), Ghi chú, Chèn ảnh/Chữ ký, Đóng dấu và xuất lại thành tệp PDF mới.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="mb-1.5 flex items-center gap-2 text-xs font-extrabold text-indigo-700">
                <Layers className="h-4 w-4" /> Chọn · Cắt · Xoay · Nối trang
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Nối nhiều file PDF, chèn trang trắng, xoay trái/phải, cắt khung trang (Crop), đảo thứ tự và trích xuất/tách từng phần thành tệp PDF riêng biệt.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="mb-1.5 flex items-center gap-2 text-xs font-extrabold text-emerald-700">
                <Scissors className="h-4 w-4" /> Giữ bố cục, công thức &amp; tiếng Việt
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Chuẩn hóa font TCVN3/VNI/Unicode NFC, sửa công thức OMML/MathType không lỗi, tách hình 300 DPI và xem trước song song PDF gốc ↔ Word trước khi xuất.
              </p>
            </div>
          </div>

          {recentProjects.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <RotateCcw className="h-3.5 w-3.5 text-blue-600" />
                Dự án gần đây (tự động lưu trên máy)
              </div>
              <div className="flex flex-wrap gap-2">
                {recentProjects.map((proj) => (
                  <div
                    key={proj.id}
                    className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        const loaded = await loadProjectById(proj.id);
                        if (loaded) {
                          setProjectId(loaded.id);
                          setPages(loaded.pages);
                          setActivePageId(loaded.pages[0]?.id || null);
                          setFormulaFormat(loaded.formulaFormat);
                          setWordOptions(loaded.wordOptions);
                        }
                      }}
                      className="font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      {proj.title} ({proj.recognizedCount}/{proj.pagesCount} trang)
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteProjectById(proj.id);
                        setRecentProjects(await listRecentProjects());
                      }}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      ) : (
        /* ==================== ACTIVE 3-COLUMN STUDIO WORKSPACE ==================== */
        <div className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col gap-3 p-3 lg:flex-row">
          <PageSidebar
            pages={pages}
            activePageId={activePage?.id || null}
            onSelectActivePage={setActivePageId}
            onToggleSelect={(id) => {
              const target = pages.find((p) => p.id === id);
              if (target && !target.selected) {
                setActivePageId(id);
              }
              setPages((prev) =>
                prev.map((p) => (p.id === id ? { ...p, selected: !p.selected } : p))
              );
            }}
            onBatchSelect={(mode) =>
              setPages((prev) =>
                prev.map((p) => {
                  if (mode === 'all') return { ...p, selected: true };
                  if (mode === 'none') return { ...p, selected: false };
                  if (mode === 'invert') return { ...p, selected: !p.selected };
                  if (mode === 'pending') return { ...p, selected: p.status !== 'done' };
                  return { ...p, selected: !p.isBlank };
                })
              )
            }
            onQuickRangeSelect={(expr) => {
              const target = parseQuickPageRange(expr, pages.length);
              const firstMatched = pages.find((p) => target.has(p.pageNumber));
              if (firstMatched) setActivePageId(firstMatched.id);
              setPages((prev) =>
                prev.map((p) => ({ ...p, selected: target.has(p.pageNumber) }))
              );
            }}
            onMovePage={handleMovePage}
            onRotatePage={handleRotatePage}
            onDeletePage={(id) => {
              setPages((prev) => {
                const kept = renumberPages(prev.filter((p) => p.id !== id));
                if (activePageId === id) setActivePageId(kept[0]?.id || null);
                return kept;
              });
            }}
            onOpenLightbox={setLightboxPageId}
            questionCountsByPage={questionCountsByPage}
          />

          {/* Center Canvas: Dual Side-by-Side PDF <-> Word Preview */}
          <section className="flex min-w-0 flex-1 flex-col rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden lg:max-h-[calc(100vh-145px)]">
            {/* Workspace View Switcher Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
                {(
                  [
                    { id: 'split', label: 'Song song: PDF gốc ↔ Word', icon: Columns2 },
                    { id: 'pdf_only', label: 'Chỉ PDF (Chỉnh sửa)', icon: FileEdit },
                    { id: 'word_only', label: 'Chỉ xem trước Word', icon: FileText },
                    { id: 'raw_edit', label: 'Sửa nội dung thô', icon: FilePlus2 },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setViewMode(m.id)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold cursor-pointer ${
                        viewMode === m.id
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {m.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                {activeTool !== 'select' && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                    Đang bật công cụ: {activeTool === 'crop_page' ? 'Cắt khung trang' : activeTool === 'crop_figure' ? 'Khoanh thêm hình' : activeTool}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(50, z - 15))}
                  className="rounded-lg border border-slate-300 bg-white p-1 hover:bg-slate-100 cursor-pointer"
                  title="Thu nhỏ"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="w-10 text-center font-mono text-[11px] font-bold">{zoom}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(180, z + 15))}
                  className="rounded-lg border border-slate-300 bg-white p-1 hover:bg-slate-100 cursor-pointer"
                  title="Phóng to"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Dual / Single Pane Content */}
            <div
              className={`grid flex-1 overflow-hidden ${
                viewMode === 'split' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {/* Left: PDF Original + Foxit Editor */}
              {(viewMode === 'split' || viewMode === 'pdf_only') && activePage && (
                <div className="flex flex-col overflow-auto border-r border-slate-200 bg-slate-200/70 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-bold text-slate-600">
                    <span className="truncate max-w-[210px]">
                      Trang PDF #{activePage.pageNumber}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isRecognizing}
                        onClick={() => {
                          const targets = pages.filter((p) => p.selected);
                          runRecognitionOnPages(targets.length > 0 ? targets : [activePage]);
                        }}
                        className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                      >
                        {selectedCount > 1
                          ? `⚡ Chuyển ${selectedCount} trang chọn`
                          : '⚡ Chuyển trang này'}
                      </button>
                      <button
                        type="button"
                        disabled={isRecognizing}
                        onClick={() => {
                          if (validKeyCount === 0) {
                            setRibbonTab('api_key');
                            showToast('Hãy cấu hình API Key ở menu "🔑 Cấu hình API Key" để dùng AI Gemini!');
                            return;
                          }
                          const targets = pages.filter((p) => p.selected);
                          runRecognitionOnPages(targets.length > 0 ? targets : [activePage], 'gemini');
                        }}
                        title="Dùng AI Gemini (API Key) đọc chính xác công thức phức tạp & PDF 2 cột"
                        className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
                      >
                        {selectedCount > 1 ? `✨ AI (${selectedCount} tr.)` : '✨ Đọc bằng AI'}
                      </button>
                    </div>
                  </div>
                  <FoxitPdfCanvas
                    page={activePage}
                    zoom={zoom}
                    activeTool={activeTool}
                    toolColor={toolColor}
                    strokeWidth={strokeWidth}
                    fontSize={editorFontSize}
                    onAddAnnotation={handleAddAnnotation}
                    onUpdateAnnotation={handleUpdateAnnotation}
                    onDeleteAnnotation={handleDeleteAnnotation}
                    onAddFigureCrop={handleAddFigureCrop}
                    onUpdateFigureRect={async (figId, rect) => {
                      const existing = activePage.figures.find((f) => f.id === figId);
                      if (!existing) return;
                      const recropped = await cropFigureFromDataUrl(
                        activePage.previewDataUrl,
                        rect,
                        activePage.pageNumber,
                        existing.label,
                        'manual'
                      );
                      setPages((prev) =>
                        prev.map((p) =>
                          p.id === activePage.id
                            ? {
                                ...p,
                                figures: p.figures.map((f) =>
                                  f.id === figId
                                    ? { ...recropped, id: figId, displayScalePercent: f.displayScalePercent }
                                    : f
                                ),
                              }
                            : p
                        )
                      );
                    }}
                    onDeleteFigure={(figId) =>
                      setPages((prev) =>
                        prev.map((p) =>
                          p.id === activePage.id
                            ? { ...p, figures: p.figures.filter((f) => f.id !== figId) }
                            : p
                        )
                      )
                    }
                    onApplyPageCrop={handleApplyPageCrop}
                    onFinishSingleTool={() => setActiveTool('select')}
                  />
                </div>
              )}

              {/* Right: Word Live Preview */}
              {(viewMode === 'split' || viewMode === 'word_only') && (
                <div className="flex flex-col overflow-auto bg-slate-100 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-bold text-slate-600">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>Xem trước file Word kết quả ({wordOptions.pageSize})</span>
                      <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                        {wordOptions.layoutMode === 'exact_page_image'
                          ? 'Bố cục: 100% trang gốc (Word sửa được)'
                          : wordOptions.layoutMode === 'exam_standard'
                          ? 'Bố cục: Chuẩn hóa đề thi'
                          : 'Bố cục: Giữ bố cục PDF'}
                      </span>
                      <span className="rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                        {formulaFormat === 'equation'
                          ? 'Công thức: Equation (OMML)'
                          : formulaFormat === 'mathtype'
                          ? 'Công thức: ⭐ MathType OLE'
                          : formulaFormat === 'latex'
                          ? 'Công thức: Mã LaTeX ($...$)'
                          : formulaFormat === 'inline_code'
                          ? 'Công thức: Equation + Mã LaTeX'
                          : 'Công thức: Cả 2 (Equation & LaTeX)'}
                      </span>
                    </div>
                    <span>
                      {donePages.length}/{pages.length} trang đã chuyển đổi
                    </span>
                  </div>

                  {(() => {
                    const previewPages =
                      donePages.filter((p) => p.selected).length > 0
                        ? donePages.filter((p) => p.selected)
                        : donePages;

                    if (activePage?.status === 'processing') {
                      return (
                        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-blue-200 bg-blue-50/60 p-6 text-center text-xs text-blue-800">
                          <p className="font-bold">Đang chuyển đổi nội dung &amp; công thức...</p>
                          <p className="mt-1 text-[11px]">Tiến độ: {progressText || 'đang xử lý'}</p>
                        </div>
                      );
                    }

                    if (activePage?.status === 'error') {
                      return (
                        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-rose-200 bg-rose-50 p-6 text-center text-xs text-rose-800">
                          <p className="font-bold">Không thể đọc Trang {activePage.pageNumber}</p>
                          <p className="mt-1">{activePage.errorMessage || 'Lỗi nhận diện'}</p>
                        </div>
                      );
                    }

                    if (previewPages.length > 0) {
                      return (
                        <div className="space-y-4">
                          {provider !== 'gemini' && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-950">
                              <span>
                                💡 Tài liệu có công thức phân số nhiều tầng hoặc ký hiệu đặc biệt? Chọn <strong>AI Gemini</strong> để nhận diện chuẩn xác hơn.
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (validKeyCount === 0) {
                                      setRibbonTab('api_key');
                                      showToast('Nhập API Key miễn phí để AI đọc chính xác mọi công thức!');
                                      return;
                                    }
                                    const targets = pages.filter((p) => p.selected);
                                    runRecognitionOnPages(targets.length > 0 ? targets : previewPages, 'gemini');
                                  }}
                                  className="rounded-lg bg-indigo-600 px-2.5 py-1 font-bold text-white hover:bg-indigo-700 cursor-pointer"
                                >
                                  ✨ Đọc lại bằng AI
                                </button>
                              </div>
                            </div>
                          )}
                          {previewPages.map((pg, idx) => (
                            <div
                              key={pg.id}
                              className={
                                activePage?.id === pg.id
                                  ? 'ring-2 ring-blue-500 rounded-xl'
                                  : ''
                              }
                            >
                              <div className="mb-1 flex items-center justify-between px-1 text-[10px] font-bold text-slate-500">
                                <span>Trang PDF #{pg.pageNumber}</span>
                                {activePage?.id === pg.id && (
                                  <span className="text-blue-600">Đang chọn xem</span>
                                )}
                              </div>
                              <MathTextRenderer
                                text={pg.extractedText}
                                figures={pg.figures}
                                wordOptions={wordOptions}
                                formulaFormat={formulaFormat}
                                pageNumber={idx + 1}
                                totalPages={previewPages.length}
                                pageImageUrl={pg.previewDataUrl}
                                onClickPage={() => setActivePageId(pg.id)}
                              />
                            </div>
                          ))}
                        </div>
                      );
                    }

                    return (
                      <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white/80 p-6 text-center text-xs text-slate-500">
                        <FileText className="mb-2 h-8 w-8 text-slate-300" />
                        <p className="font-bold text-slate-700">Chưa có trang nào được chuyển sang Word</p>
                        <p className="mt-1">
                          Tích chọn các trang ở cột trái rồi bấm <strong>⚡ Chuyển {selectedCount || 1} trang chọn</strong>.
                        </p>
                        {activePage && (
                          <button
                            type="button"
                            disabled={isRecognizing}
                            onClick={() => {
                              const targets = pages.filter((p) => p.selected);
                              runRecognitionOnPages(targets.length > 0 ? targets : [activePage]);
                            }}
                            className="mt-3 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                          >
                            {selectedCount > 1
                              ? `⚡ Chuyển ${selectedCount} trang đã chọn ngay`
                              : `⚡ Chuyển Trang ${activePage.pageNumber} ngay`}
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Raw Editor View */}
              {viewMode === 'raw_edit' && activePage && (
                <div className="flex flex-col p-4 bg-white overflow-auto">
                  <div className="mb-2 text-xs text-slate-600">
                    Chỉnh sửa nội dung thô <strong>Trang {activePage.pageNumber}</strong> (dùng <code>$...$</code> cho công thức, <code>[[HINH_n]]</code> cho hình ảnh, <code>[CENTER]</code> / <code>[COLS2]</code> cho căn lề):
                  </div>
                  <textarea
                    value={activePage.extractedText}
                    onChange={(e) =>
                      setPages((prev) =>
                        prev.map((p) =>
                          p.id === activePage.id ? { ...p, extractedText: e.target.value, status: 'done' } : p
                        )
                      )
                    }
                    className="flex-1 min-h-[420px] w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs leading-relaxed focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
              )}
            </div>
          </section>

          <WordInspectorPanel
            pages={pages}
            activePage={activePage}
            wordOptions={wordOptions}
            onUpdateWordOptions={(patch) =>
              setWordOptions((prev) => ({ ...prev, ...patch }))
            }
            recognitionOptions={recognitionOptions}
            onUpdateRecognitionOptions={(patch) =>
              setRecognitionOptions((prev) => ({ ...prev, ...patch }))
            }
            formulaFormat={formulaFormat}
            onChangeFormulaFormat={setFormulaFormat}
            auditSummary={auditSummary}
            onToggleReviewed={(qId) =>
              setReviewedMap((prev) => ({ ...prev, [qId]: !prev[qId] }))
            }
            onReaudit={() => setAuditTick((t) => t + 1)}
            onFixFormulaWithAi={handleFixFormulaWithAi}
            onExportWord={handleExportWord}
            onExportEditedPdf={() => handleExportPdfPages(pages, 'BHT_PDF_Da_Chinh_Sua.pdf')}
            onOpenSlideModal={() => {
              if (!requireActiveTrialOrLicense()) return;
              setSlideScript(buildInitialSlideScript(pages));
              setSlideModalOpen(true);
            }}
            onExportMarkdownZip={async () => {
              if (!requireActiveTrialOrLicense()) return;
              triggerBlobDownload(await exportMarkdownZipBlob(pages), 'BHT_Markdown_Hinh.zip');
            }}
            onExportLatexZip={async () => {
              if (!requireActiveTrialOrLicense()) return;
              triggerBlobDownload(await exportLatexZipBlob(pages), 'BHT_XeLaTeX_Hinh.zip');
            }}
            onExportFiguresZip={async () => {
              if (!requireActiveTrialOrLicense()) return;
              triggerBlobDownload(await exportFiguresOnlyZipBlob(pages), 'BHT_Hinh_Cat.zip');
            }}
            onCopyAllText={async () => {
              const txt = donePages.map((p) => p.extractedText).join('\n\n');
              await navigator.clipboard.writeText(txt);
              setCopiedToast(true);
              setTimeout(() => setCopiedToast(false), 2000);
            }}
            copiedToast={copiedToast}
            isExporting={isExporting}
            isCleaningPdf={isCleaningPdf}
            onCleanPdfPages={handleCleanPdfPages}
            onRestoreCleanedPages={handleRestoreCleanedPages}
            qaSectionRef={qaSectionRef}
            onUpdateFigureScale={(figId, scalePercent) => {
              if (!activePage) return;
              setPages((prev) =>
                prev.map((p) =>
                  p.id === activePage.id
                    ? {
                        ...p,
                        figures: p.figures.map((f) =>
                          f.id === figId ? { ...f, displayScalePercent: scalePercent } : f
                        ),
                      }
                    : p
                )
              );
            }}
          />
        </div>
      )}

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white px-4 py-2 text-xs text-slate-500">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-2">
          <span>
            <strong>BHT pdf to word</strong> · Xử lý 100% cục bộ — dữ liệu PDF &amp; API Key không gửi qua máy chủ trung gian.
          </span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setManualOpen(true)}
              className="font-semibold text-slate-700 hover:underline cursor-pointer"
            >
              📖 Hướng dẫn chi tiết
            </button>
            <button
              type="button"
              onClick={() => {
                setCoffeeAutoCheckUpdate(false);
                setCoffeeModalOpen(true);
              }}
              className="font-semibold text-amber-700 hover:underline cursor-pointer"
            >
              ☕ Mời ly cafe
            </button>
          </div>
        </div>
      </footer>

      {/* Modals */}
      <KeyPoolModal
        open={keyPoolModalOpen}
        onClose={() => setKeyPoolModalOpen(false)}
        keys={keys}
        onSaveKeys={handleSaveKeys}
      />

      <SlideModal
        open={slideModalOpen}
        onClose={() => setSlideModalOpen(false)}
        script={slideScript}
        onChangeScript={setSlideScript}
        pages={pages}
      />

      <UserManualModal open={manualOpen} onClose={() => setManualOpen(false)} />
      <KeyGuideModal open={keyGuideOpen} onClose={() => setKeyGuideOpen(false)} />
      <CoffeeModal
        open={coffeeModalOpen}
        autoCheckUpdate={coffeeAutoCheckUpdate}
        license={license}
        trialStatus={trialStatus}
        onLicenseChange={setLicense}
        onClose={() => {
          setCoffeeModalOpen(false);
          setCoffeeAutoCheckUpdate(false);
        }}
      />

      <LightboxModal
        pages={pages}
        pageId={lightboxPageId}
        onClose={() => setLightboxPageId(null)}
        onNavigate={(id) => setLightboxPageId(id)}
        onToggleSelect={(id) =>
          setPages((prev) =>
            prev.map((p) => (p.id === id ? { ...p, selected: !p.selected } : p))
          )
        }
        onDeletePage={(id) => setPages((prev) => renumberPages(prev.filter((p) => p.id !== id)))}
      />
    </div>
  );
}

export default App;
