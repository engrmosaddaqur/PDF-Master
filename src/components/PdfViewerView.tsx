import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Crop,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  FolderPlus,
  HardDriveDownload,
  Home,
  Info,
  Layers,
  ListTree,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Moon,
  MoreVertical,
  PanelLeft,
  PanelRight,
  Printer,
  RotateCcw,
  RotateCw,
  Search,
  Share2,
  Sparkles,
  Sun,
  TextCursorInput,
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  DocumentRecord,
  ExtractedTextRun,
  PdfFormFieldDescriptor,
} from '../types';
import { getT } from '../i18n/translations';
import {
  applyPdfEditsToBytes,
  applyPdfFormFieldValues,
  cancelCanvasRender,
  cloneBuffer,
  cropPdfPages,
  extractDocumentPagesText,
  extractPageTextBoxes,
  extractPdfFormFields,
  extractPdfOutline,
  extractSinglePageText,
  getPdfPageDimension,
  isPdfPasswordError,
  type PdfOutlineEntry,
  renderPageThumbnail,
  renderPageToCanvas,
  renderPageToDataUrl,
  rotateAllPages,
  unlockPasswordProtectedPdf,
} from '../services/pdfEngine';
import {
  emitAppToast,
  saveBufferToDeviceStorage,
  shareBufferNativeOrWeb,
} from '../services/deviceFileActions';
import { usePdfPinchZoom } from '../hooks/usePdfPinchZoom';
import {
  emitWorkspaceTelemetry,
  type WorkspaceCommandType,
} from '../services/desktopBridge';

interface PdfViewerViewProps {
  doc: DocumentRecord;
  language: AppLanguage;
  defaultViewMode: 'continuous' | 'single';
  isExternalSession?: boolean;
  onClose: () => void;
  onUpdateDoc: (updated: DocumentRecord) => Promise<void>;
  onSaveExternalToVault?: (doc: DocumentRecord) => Promise<void>;
  onOpenFullApp?: () => void;
  onOpenEditor: () => void;
  onOpenOrganizer: () => void;
}

type ReadingMode = 'normal' | 'sepia' | 'night';

const ThumbGridTile: React.FC<{
  pdfBytes: ArrayBuffer;
  pageNumber: number;
  isActive: boolean;
  isBookmarked: boolean;
  onSelect: (p: number) => void;
}> = React.memo(({ pdfBytes, pageNumber, isActive, isBookmarked, onSelect }) => {
  const hostRef = useRef<HTMLButtonElement | null>(null);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    let active = true;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          obs.disconnect();
          renderPageThumbnail(pdfBytes, pageNumber, 130)
            .then((url) => {
              if (active) setThumbUrl(url);
            })
            .catch(() => {});
        }
      },
      { rootMargin: '200px' }
    );
    obs.observe(el);
    return () => {
      active = false;
      obs.disconnect();
    };
  }, [pdfBytes, pageNumber]);

  return (
    <button
      ref={hostRef}
      type="button"
      onClick={() => onSelect(pageNumber)}
      className={`rounded-xl p-1.5 border-2 text-left transition-all ${
        isActive
          ? 'border-[#2563EB] bg-[#2563EB]/10 shadow-md'
          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70'
      }`}
    >
      <div className="aspect-[3/4] rounded-lg bg-white overflow-hidden relative flex items-center justify-center">
        {thumbUrl ? (
          <img src={thumbUrl} alt={`P${pageNumber}`} className="w-full h-full object-contain" />
        ) : (
          <span className="text-[11px] font-mono-nums text-slate-400">{pageNumber}</span>
        )}
        {isBookmarked && (
          <span className="absolute top-1 right-1 p-0.5 rounded bg-[#2563EB] text-white">
            <Bookmark className="w-2.5 h-2.5 fill-current" />
          </span>
        )}
      </div>
      <p className="mt-1 text-center text-[11px] font-mono-nums font-bold text-slate-700 dark:text-slate-200">
        {pageNumber}
      </p>
    </button>
  );
});

const LazyPageCanvas: React.FC<{
  pdfBytes: ArrayBuffer;
  pageNumber: number;
  scale: number;
  renderScale: number;
  rotation: number;
  readingMode: ReadingMode;
  textSelectEnabled: boolean;
  searchQuery: string;
  formFillMode: boolean;
  pageFormFields: PdfFormFieldDescriptor[];
  formValues: Record<string, { value: string; checked: boolean }>;
  onFormValueChange: (name: string, patch: { value?: string; checked?: boolean }) => void;
  isBookmarked: boolean;
  defaultDims: { width: number; height: number };
  shouldRender: boolean;
  registerPageRef: (pageNumber: number, el: HTMLDivElement | null) => void;
  onPasswordRequired?: () => void;
}> = React.memo(
  ({
    pdfBytes,
    pageNumber,
    scale,
    renderScale,
    rotation,
    readingMode,
    textSelectEnabled,
    searchQuery,
    formFillMode,
    pageFormFields,
    formValues,
    onFormValueChange,
    isBookmarked,
    defaultDims,
    shouldRender,
    registerPageRef,
    onPasswordRequired,
  }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const hasRenderedRef = useRef(false);
    const [rendering, setRendering] = useState(shouldRender);
    const [hasRendered, setHasRendered] = useState(false);
    const [renderError, setRenderError] = useState(false);
    const [retryTick, setRetryTick] = useState(0);
    const [dims, setDims] = useState<{ width: number; height: number }>(defaultDims);
    const [textBoxes, setTextBoxes] = useState<ExtractedTextRun[]>([]);

    useEffect(() => {
      setDims(defaultDims);
    }, [defaultDims.width, defaultDims.height]);

    useEffect(() => {
      hasRenderedRef.current = false;
      setHasRendered(false);
      setRenderError(false);
      setTextBoxes([]);
    }, [pdfBytes, pageNumber]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!shouldRender) {
        if (canvas) {
          cancelCanvasRender(canvas);
          if (canvas.width > 0) {
            canvas.width = 0;
            canvas.height = 0;
          }
        }
        hasRenderedRef.current = false;
        setHasRendered(false);
        setRenderError(false);
        setRendering(false);
        return;
      }

      if (!canvas) return;
      let active = true;
      // Double-buffer onto an offscreen canvas when re-rendering an already painted page
      const useOffscreen = hasRenderedRef.current && canvas.width > 0 && canvas.height > 0;
      const targetCanvas = useOffscreen ? document.createElement('canvas') : canvas;
      setRendering(true);
      setRenderError(false);
      renderPageToCanvas(pdfBytes, pageNumber, targetCanvas, renderScale, rotation)
        .then((res) => {
          if (!active) return;
          if (useOffscreen && canvasRef.current) {
            const visible = canvasRef.current;
            if (visible.width !== targetCanvas.width) visible.width = targetCanvas.width;
            if (visible.height !== targetCanvas.height) visible.height = targetCanvas.height;
            const vctx = visible.getContext('2d');
            if (vctx) {
              vctx.clearRect(0, 0, visible.width, visible.height);
              vctx.drawImage(targetCanvas, 0, 0);
            }
          }
          if (res.unscaledWidth > 0 && res.unscaledHeight > 0) {
            setDims((prev) =>
              Math.abs(prev.width - res.unscaledWidth) < 0.5 &&
              Math.abs(prev.height - res.unscaledHeight) < 0.5
                ? prev
                : { width: res.unscaledWidth, height: res.unscaledHeight }
            );
            hasRenderedRef.current = true;
            setHasRendered(true);
            setRenderError(false);
          } else {
            setRenderError(true);
          }
        })
        .catch((err) => {
          if (!active) return;
          const name = (err as { name?: string })?.name;
          if (name !== 'RenderingCancelledException') {
            if (isPdfPasswordError(err)) {
              onPasswordRequired?.();
            } else {
              console.error(`Failed to render PDF page ${pageNumber}:`, err);
            }
            setRenderError(true);
          }
        })
        .finally(() => {
          if (useOffscreen) {
            targetCanvas.width = 0;
            targetCanvas.height = 0;
          }
          if (active) setRendering(false);
        });
      return () => {
        active = false;
        cancelCanvasRender(targetCanvas);
      };
    }, [shouldRender, pdfBytes, pageNumber, renderScale, rotation, retryTick]);

    const needTextBoxes = shouldRender && (textSelectEnabled || searchQuery.trim().length > 0);
    useEffect(() => {
      if (!needTextBoxes) return;
      let active = true;
      extractPageTextBoxes(pdfBytes, pageNumber, rotation)
        .then((runs) => {
          if (active) setTextBoxes(runs);
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }, [needTextBoxes, pdfBytes, pageNumber, rotation]);

    const searchHighlightRects = useMemo(() => {
      const q = searchQuery.trim().toLowerCase();
      if (!q || textBoxes.length === 0) return [];
      const rects: Array<{ id: string; left: number; top: number; width: number; height: number }> = [];
      for (const box of textBoxes) {
        const lower = box.str.toLowerCase();
        let idx = lower.indexOf(q);
        while (idx !== -1) {
          const totalLen = Math.max(1, box.str.length);
          const startRatio = idx / totalLen;
          const lenRatio = q.length / totalLen;
          rects.push({
            id: `${box.id}_${idx}`,
            left: (box.x + box.width * startRatio) * scale,
            top: box.y * scale,
            width: Math.max(8, box.width * lenRatio * scale),
            height: Math.max(10, box.height * scale),
          });
          idx = lower.indexOf(q, idx + q.length);
        }
      }
      return rects;
    }, [searchQuery, textBoxes, scale]);

    const boxW = Math.max(120, Math.floor(dims.width * scale));
    const boxH = Math.max(160, Math.floor(dims.height * scale));
    const canvasFilter =
      readingMode === 'sepia'
        ? 'sepia(0.32) brightness(0.95) contrast(0.97)'
        : readingMode === 'night'
        ? 'invert(0.9) hue-rotate(180deg) contrast(0.94)'
        : undefined;

    return (
      <div
        data-page={pageNumber}
        ref={(el) => registerPageRef(pageNumber, el)}
        style={{ width: boxW, height: boxH, contain: 'layout style paint' }}
        className="relative mx-auto my-3 bg-white shadow-md rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0"
      >
        {(!shouldRender || (rendering && !hasRendered && !renderError)) && (
          <div className="absolute inset-0 bg-slate-100/70 dark:bg-slate-800/70 flex items-center justify-center z-10 pointer-events-none">
            <span className="text-xs font-mono-nums text-slate-500">Page {pageNumber}</span>
          </div>
        )}
        {renderError && !hasRendered && (
          <div className="absolute inset-0 bg-slate-50 dark:bg-slate-900 flex flex-col items-center justify-center gap-2 z-20 p-4 text-center">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Page {pageNumber} could not be rendered
            </span>
            <button
              type="button"
              onClick={() => setRetryTick((n) => n + 1)}
              className="px-3 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold shadow-sm"
            >
              Retry
            </button>
          </div>
        )}
        {isBookmarked && (
          <div className="absolute top-2 right-2 z-20 p-1.5 rounded-lg bg-[#2563EB] text-white shadow pointer-events-none">
            <Bookmark className="w-3.5 h-3.5 fill-current" />
          </div>
        )}
        {shouldRender && (
          <canvas
            ref={canvasRef}
            style={canvasFilter ? { filter: canvasFilter } : undefined}
            className="block w-full h-full"
          />
        )}

        {/* Visual Search Match Highlights */}
        {searchHighlightRects.length > 0 && (
          <div className="absolute inset-0 pointer-events-none z-10">
            {searchHighlightRects.map((r) => (
              <div
                key={r.id}
                style={{
                  left: r.left,
                  top: r.top,
                  width: r.width,
                  height: r.height,
                }}
                className="absolute bg-amber-300/45 ring-1 ring-amber-500/80 rounded-[2px]"
              />
            ))}
          </div>
        )}

        {/* Direct Text Selection Overlay */}
        {textSelectEnabled && shouldRender && textBoxes.length > 0 && (
          <div
            style={{ userSelect: 'text', WebkitUserSelect: 'text' }}
            className="absolute inset-0 z-20 overflow-hidden select-text cursor-text"
          >
            {textBoxes.map((box) => (
              <span
                key={box.id}
                style={{
                  left: box.x * scale,
                  top: box.y * scale,
                  fontSize: Math.max(6, box.fontSize * scale),
                  lineHeight: 1.05,
                  width: Math.max(8, box.width * scale),
                  height: Math.max(8, box.height * scale),
                }}
                className="absolute whitespace-pre text-transparent selection:bg-blue-500/35 selection:text-transparent"
              >
                {box.str}
              </span>
            ))}
          </div>
        )}

        {/* Interactive AcroForm Fields Overlay */}
        {formFillMode && shouldRender && pageFormFields.length > 0 && (
          <div className="absolute inset-0 z-30 pointer-events-none">
            {pageFormFields.map((field, idx) => {
              const val = formValues[field.name] ?? {
                value: field.value,
                checked: field.checked,
              };
              const style: React.CSSProperties = {
                left: field.x * scale,
                top: field.y * scale,
                width: Math.max(16, field.width * scale),
                height: Math.max(16, field.height * scale),
              };
              if (field.kind === 'checkbox') {
                return (
                  <input
                    key={`${field.name}_${idx}`}
                    type="checkbox"
                    checked={Boolean(val.checked)}
                    onChange={(e) =>
                      onFormValueChange(field.name, {
                        checked: e.target.checked,
                        value: e.target.checked ? 'true' : 'false',
                      })
                    }
                    title={field.name}
                    style={style}
                    className="pointer-events-auto absolute accent-[#2563EB] cursor-pointer ring-2 ring-[#2563EB]/60 rounded bg-white/80"
                  />
                );
              }
              if (field.kind === 'dropdown' || field.kind === 'radio') {
                return (
                  <select
                    key={`${field.name}_${idx}`}
                    value={val.value}
                    onChange={(e) => onFormValueChange(field.name, { value: e.target.value })}
                    title={field.name}
                    style={{ ...style, fontSize: Math.max(10, Math.min(14, field.height * scale * 0.65)) }}
                    className="pointer-events-auto absolute px-1 rounded border-2 border-[#2563EB]/80 bg-blue-50/90 text-slate-900 focus:outline-none"
                  >
                    <option value="">--</option>
                    {(field.options || []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                );
              }
              return (
                <input
                  key={`${field.name}_${idx}`}
                  type="text"
                  value={val.value}
                  onChange={(e) => onFormValueChange(field.name, { value: e.target.value })}
                  placeholder={field.name}
                  title={field.name}
                  style={{ ...style, fontSize: Math.max(10, Math.min(14, field.height * scale * 0.65)) }}
                  className="pointer-events-auto absolute px-1.5 rounded border-2 border-[#2563EB]/80 bg-blue-50/90 text-slate-900 focus:outline-none focus:bg-white"
                />
              );
            })}
          </div>
        )}
      </div>
    );
  }
);

export const PdfViewerView: React.FC<PdfViewerViewProps> = ({
  doc,
  language,
  defaultViewMode,
  isExternalSession = false,
  onClose,
  onUpdateDoc,
  onSaveExternalToVault,
  onOpenFullApp,
  onOpenEditor,
  onOpenOrganizer,
}) => {
  const t = getT(language);
  const initialPage = Math.max(1, Math.min(doc.pageCount, doc.lastReadPage || 1));
  const [viewMode, setViewMode] = useState<'continuous' | 'single' | 'double'>(defaultViewMode);
  const [printingPdf, setPrintingPdf] = useState(false);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [pageJumpInput, setPageJumpInput] = useState(String(initialPage));
  const [scale, setScale] = useState<number>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1024;
    return w < 640 ? Math.max(0.55, Math.min(1.0, (w - 32) / 595)) : 1.05;
  });
  const [renderScale, setRenderScale] = useState(scale);
  const [extraRotation, setExtraRotation] = useState(0);
  const [readingMode, setReadingMode] = useState<ReadingMode>('normal');
  const [textSelectEnabled, setTextSelectEnabled] = useState(false);
  const [defaultPageDims, setDefaultPageDims] = useState({ width: 595, height: 842 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pageTexts, setPageTexts] = useState<Array<{ pageNumber: number; text: string }>>([]);
  const [indexingSearch, setIndexingSearch] = useState(false);
  const [searchMatches, setSearchMatches] = useState<number[]>([]);
  const [showTextModal, setShowTextModal] = useState(false);
  const [currentPageText, setCurrentPageText] = useState('');
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [scrollRootEl, setScrollRootEl] = useState<HTMLDivElement | null>(null);
  const [visiblePages, setVisiblePages] = useState<Set<number>>(
    () => new Set([1, 2, initialPage, Math.min(doc.pageCount, initialPage + 1)])
  );

  // Outline & Thumbnail Drawer
  const [showNavDrawer, setShowNavDrawer] = useState(false);
  const [navDrawerTab, setNavDrawerTab] = useState<'thumbs' | 'outline'>('thumbs');
  const [outlineEntries, setOutlineEntries] = useState<PdfOutlineEntry[]>([]);
  const [outlineLoaded, setOutlineLoaded] = useState(false);

  // AcroForm interactive form filling
  const [formFields, setFormFields] = useState<PdfFormFieldDescriptor[]>([]);
  const [formFillMode, setFormFillMode] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, { value: string; checked: boolean }>>({});
  const [showFormListModal, setShowFormListModal] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showLeftRail, setShowLeftRail] = useState(true);
  const [showRightPane, setShowRightPane] = useState(true);
  const [leftRailTab, setLeftRailTab] = useState<'thumbs' | 'outline' | 'bookmarks'>('thumbs');
  const [viewerContextMenu, setViewerContextMenu] = useState<{ x: number; y: number } | null>(null);

  // Password-protected PDF session unlock
  const [unlockedSession, setUnlockedSession] = useState<{
    docId: string;
    bytes: ArrayBuffer;
  } | null>(null);
  const [needsPasswordUnlock, setNeedsPasswordUnlock] = useState(false);
  const [unlockPwdInput, setUnlockPwdInput] = useState('');
  const [unlockPwdError, setUnlockPwdError] = useState<string | null>(null);
  const [unlockingPdf, setUnlockingPdf] = useState(false);
  const [showUnlockPwd, setShowUnlockPwd] = useState(false);

  const effectivePdfBytes =
    unlockedSession && unlockedSession.docId === doc.id
      ? unlockedSession.bytes
      : doc.pdfBytes;

  useEffect(() => {
    setNeedsPasswordUnlock(false);
    setUnlockPwdInput('');
    setUnlockPwdError(null);
    setUnlockedSession((prev) => (prev && prev.docId === doc.id ? prev : null));
  }, [doc.id]);

  // Interactive PDF Page Crop modal
  const [showCropModal, setShowCropModal] = useState(false);
  const [cropPageNum, setCropPageNum] = useState(initialPage);
  const [cropPreviewUrl, setCropPreviewUrl] = useState<string | null>(null);
  const [cropLoadingPreview, setCropLoadingPreview] = useState(false);
  const [cropBox, setCropBox] = useState({ left: 0.04, top: 0.04, right: 0.96, bottom: 0.96 });
  const [cropScope, setCropScope] = useState<'current' | 'all'>('current');
  const [applyingCrop, setApplyingCrop] = useState(false);
  const cropStageRef = useRef<HTMLDivElement | null>(null);
  const cropDragRef = useRef<{
    handle: 'move' | 'tl' | 'tr' | 'br' | 'bl' | 't' | 'r' | 'b' | 'l';
    startX: number;
    startY: number;
    origBox: { left: number; top: number; right: number; bottom: number };
  } | null>(null);

  const viewerRootRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollContentRef = useRef<HTMLDivElement | null>(null);
  const textModalAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const latestDocRef = useRef(doc);
  latestDocRef.current = doc;
  const latestPageRef = useRef(currentPage);
  latestPageRef.current = currentPage;
  const didInitialJumpRef = useRef(false);

  const [zoomHud, setZoomHud] = useState<{ active: boolean; pct: number }>({
    active: false,
    pct: Math.round(scale * 100),
  });

  // Single debounced renderScale at parent level instead of N per-page timers
  useEffect(() => {
    const id = setTimeout(() => setRenderScale(scale), 110);
    return () => clearTimeout(id);
  }, [scale]);

  usePdfPinchZoom({
    rootRef: viewerRootRef,
    scrollRef: containerRef,
    contentRef: scrollContentRef,
    scale,
    setScale,
    minScale: 0.35,
    maxScale: 4.0,
    dragPan: textSelectEnabled || formFillMode ? false : 'mouse',
    doubleTapZoom: !textSelectEnabled && !formFillMode,
    onZoomGestureChange: (active, previewScale) => {
      setZoomHud({ active, pct: Math.round(previewScale * 100) });
    },
  });

  const registerPageRef = useCallback((pNum: number, el: HTMLDivElement | null) => {
    if (el) {
      pageRefs.current.set(pNum, el);
    } else {
      pageRefs.current.delete(pNum);
    }
  }, []);

  // Jump to lastReadPage on initial mount in continuous mode
  useEffect(() => {
    if (didInitialJumpRef.current || !scrollRootEl || viewMode !== 'continuous') return;
    didInitialJumpRef.current = true;
    if (initialPage > 1) {
      requestAnimationFrame(() => {
        const el = pageRefs.current.get(initialPage);
        el?.scrollIntoView({ behavior: 'auto', block: 'start' });
      });
    }
  }, [scrollRootEl, viewMode, initialPage]);

  // Persist lastReadPage debounced when page changes
  useEffect(() => {
    if (currentPage === (doc.lastReadPage || 1)) return;
    const id = setTimeout(() => {
      void onUpdateDoc({ ...latestDocRef.current, lastReadPage: currentPage });
    }, 1200);
    return () => clearTimeout(id);
  }, [currentPage, doc.id]);

  // Two shared IntersectionObservers instead of 2*N observers for fast 150+ page scrolling
  useEffect(() => {
    if (viewMode !== 'continuous' || !scrollRootEl) return;

    const renderObserver = new IntersectionObserver(
      (entries) => {
        setVisiblePages((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            const p = Number((entry.target as HTMLElement).dataset.page);
            if (!p) continue;
            if (entry.isIntersecting) {
              if (!next.has(p)) {
                next.add(p);
                changed = true;
              }
            } else if (next.has(p) && p > 2) {
              next.delete(p);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      { root: scrollRootEl, rootMargin: '850px 0px' }
    );

    const currentObserver = new IntersectionObserver(
      (entries) => {
        let bestPage: number | null = null;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= bestRatio) {
            const p = Number((entry.target as HTMLElement).dataset.page);
            if (p) {
              bestRatio = entry.intersectionRatio;
              bestPage = p;
            }
          }
        }
        if (bestPage !== null) {
          setCurrentPage(bestPage);
        }
      },
      { root: scrollRootEl, threshold: [0.25, 0.55] }
    );

    pageRefs.current.forEach((el) => {
      renderObserver.observe(el);
      currentObserver.observe(el);
    });

    return () => {
      renderObserver.disconnect();
      currentObserver.disconnect();
    };
  }, [viewMode, scrollRootEl, doc.id, doc.pageCount]);

  useEffect(() => {
    setPageJumpInput(String(currentPage));
  }, [currentPage]);

  // Read page 1 dimensions once and detect interactive form fields
  useEffect(() => {
    let active = true;
    setPageTexts([]);
    setOutlineLoaded(false);
    setOutlineEntries([]);
    getPdfPageDimension(effectivePdfBytes, 1, extraRotation)
      .then((dims) => {
        if (active) {
          setDefaultPageDims(dims);
          setNeedsPasswordUnlock(false);
        }
      })
      .catch((err) => {
        if (active && isPdfPasswordError(err)) {
          setNeedsPasswordUnlock(true);
        }
      });

    extractPdfFormFields(effectivePdfBytes, extraRotation)
      .then((fields) => {
        if (!active) return;
        setFormFields(fields);
        const initVals: Record<string, { value: string; checked: boolean }> = {};
        for (const f of fields) {
          initVals[f.name] = { value: f.value, checked: f.checked };
        }
        setFormValues(initVals);
      })
      .catch(() => {
        if (active) setFormFields([]);
      });

    return () => {
      active = false;
    };
  }, [doc.id, effectivePdfBytes, extraRotation]);

  // Lazy-load PDF Outline when navigation drawer or left rail opens
  useEffect(() => {
    if ((!showNavDrawer && !(showLeftRail && leftRailTab === 'outline')) || outlineLoaded) return;
    let active = true;
    extractPdfOutline(effectivePdfBytes)
      .then((entries) => {
        if (active) {
          setOutlineEntries(entries);
          setOutlineLoaded(true);
        }
      })
      .catch(() => {
        if (active) setOutlineLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [showNavDrawer, showLeftRail, leftRailTab, outlineLoaded, effectivePdfBytes]);

  // Lazy-extract all page texts only when user opens search
  useEffect(() => {
    if (!showSearch || pageTexts.length > 0) return;
    let active = true;
    setIndexingSearch(true);
    extractDocumentPagesText(effectivePdfBytes)
      .then((texts) => {
        if (active) setPageTexts(texts);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIndexingSearch(false);
      });
    return () => {
      active = false;
    };
  }, [showSearch, pageTexts.length, effectivePdfBytes]);

  // Extract current page text on demand when Copy Text modal opens
  useEffect(() => {
    if (!showTextModal) return;
    let active = true;
    const cached = pageTexts.find((p) => p.pageNumber === currentPage)?.text;
    if (cached !== undefined) {
      setCurrentPageText(cached);
      return;
    }
    extractSinglePageText(effectivePdfBytes, currentPage)
      .then((txt) => {
        if (active) setCurrentPageText(txt);
      })
      .catch(() => {
        if (active) setCurrentPageText('');
      });
    return () => {
      active = false;
    };
  }, [showTextModal, currentPage, effectivePdfBytes, pageTexts]);

  const jumpToPage = useCallback(
    (targetPage: number) => {
      const safe = Math.max(1, Math.min(doc.pageCount, targetPage));
      setCurrentPage(safe);
      if (viewMode === 'continuous') {
        const el = pageRefs.current.get(safe);
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [doc.pageCount, viewMode]
  );

  // Render preview image whenever Page Crop modal opens or target page changes
  useEffect(() => {
    if (!showCropModal) return;
    let active = true;
    setCropLoadingPreview(true);
    renderPageToDataUrl(effectivePdfBytes, cropPageNum, 1.5, 'image/jpeg')
      .then((url) => {
        if (active) setCropPreviewUrl(url);
      })
      .catch(() => {
        if (active) setCropPreviewUrl(null);
      })
      .finally(() => {
        if (active) setCropLoadingPreview(false);
      });
    return () => {
      active = false;
    };
  }, [showCropModal, cropPageNum, effectivePdfBytes]);

  const handlePrintPdf = useCallback(async () => {
    if (printingPdf) return;
    setPrintingPdf(true);
    try {
      const pageUrls: string[] = [];
      const total = doc.pageCount;
      const printScale = total > 25 ? 1.4 : 1.75;
      for (let p = 1; p <= total; p++) {
        const url = await renderPageToDataUrl(effectivePdfBytes, p, printScale, 'image/jpeg');
        pageUrls.push(url);
        if (p % 6 === 0) await new Promise((r) => setTimeout(r, 0));
      }

      const imgsHtml = pageUrls
        .map(
          (src, idx) =>
            `<div class="sheet"><img src="${src}" alt="Page ${idx + 1}" /></div>`
        )
        .join('');
      const safeTitle = doc.name.replace(/[<>&"]/g, '');
      const printHtml = `<!DOCTYPE html><html><head><title>${safeTitle}</title><style>
        @page { margin: 0; size: auto; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { background: #fff; }
        .sheet { page-break-after: always; break-after: page; display: flex; align-items: center; justify-content: center; width: 100%; min-height: 100vh; }
        .sheet:last-child { page-break-after: auto; break-after: auto; }
        img { max-width: 100%; max-height: 100vh; width: auto; height: auto; display: block; object-fit: contain; }
      </style></head><body>${imgsHtml}</body></html>`;

      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '1px';
      iframe.style.height = '1px';
      iframe.style.opacity = '0';
      iframe.style.pointerEvents = 'none';
      iframe.setAttribute('aria-hidden', 'true');
      document.body.appendChild(iframe);

      let released = false;
      const releasePrinting = () => {
        if (!released) {
          released = true;
          setPrintingPdf(false);
        }
      };

      const cleanup = () => {
        releasePrinting();
        try {
          iframe.remove();
        } catch {
          // Ignore cleanup errors
        }
      };

      iframe.onerror = () => {
        cleanup();
        emitAppToast({
          message:
            language === 'bn'
              ? 'প্রিন্ট প্রস্তুত করতে সমস্যা হয়েছে।'
              : 'Could not prepare PDF for printing.',
          variant: 'error',
        });
      };

      iframe.onload = () => {
        const cw = iframe.contentWindow;
        if (!cw) {
          cleanup();
          return;
        }
        cw.addEventListener('afterprint', cleanup, { once: true });
        setTimeout(() => {
          try {
            cw.focus();
            cw.print();
          } catch {
            cleanup();
          } finally {
            releasePrinting();
          }
        }, 120);
        setTimeout(cleanup, 60000);
      };
      iframe.srcdoc = printHtml;
    } catch {
      setPrintingPdf(false);
      emitAppToast({
        message:
          language === 'bn'
            ? 'প্রিন্ট প্রস্তুত করতে সমস্যা হয়েছে।'
            : 'Could not prepare PDF for printing.',
        variant: 'error',
      });
    }
  }, [printingPdf, doc.pageCount, effectivePdfBytes, doc.name, language]);

  // Keyboard shortcuts (Ctrl+F search, Ctrl+P print, Ctrl +/-/0 zoom) + arrow/page navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showCropModal && !applyingCrop) {
          e.preventDefault();
          setShowCropModal(false);
          return;
        }
        if (showFormListModal) {
          e.preventDefault();
          setShowFormListModal(false);
          return;
        }
        if (showNavDrawer) {
          e.preventDefault();
          setShowNavDrawer(false);
          return;
        }
        if (showTextModal) {
          e.preventDefault();
          setShowTextModal(false);
          return;
        }
        if (showMoreMenu) {
          e.preventDefault();
          setShowMoreMenu(false);
          return;
        }
        if (showSearch) {
          e.preventDefault();
          setShowSearch(false);
          return;
        }
      }
      if (showTextModal || showNavDrawer || showFormListModal || showCropModal) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod) {
        const k = e.key.toLowerCase();
        if (k === 'f') {
          e.preventDefault();
          setIsFullscreen(false);
          setShowSearch(true);
          return;
        }
        if (k === 'p') {
          e.preventDefault();
          void handlePrintPdf();
          return;
        }
        if (k === '=' || k === '+') {
          e.preventDefault();
          setScale((s) => Math.min(4.0, Number((s + 0.15).toFixed(2))));
          return;
        }
        if (k === '-') {
          e.preventDefault();
          setScale((s) => Math.max(0.35, Number((s - 0.15).toFixed(2))));
          return;
        }
        if (k === '0') {
          e.preventDefault();
          const cw = containerRef.current?.clientWidth || window.innerWidth;
          const denom = viewMode === 'double' ? defaultPageDims.width * 2 + 24 : defaultPageDims.width;
          setScale(Math.max(0.35, Math.min(3.0, Number(((cw - 32) / Math.max(1, denom)).toFixed(2)))));
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const c = containerRef.current;
      const pageStep = viewMode === 'double' ? 2 : 1;

      if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault();
        setIsFullscreen(false);
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (viewMode === 'continuous' && c && c.scrollHeight > c.clientHeight + 4) {
          c.scrollBy({ top: 140, behavior: 'auto' });
        } else {
          jumpToPage(currentPage + pageStep);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (viewMode === 'continuous' && c && c.scrollHeight > c.clientHeight + 4) {
          c.scrollBy({ top: -140, behavior: 'auto' });
        } else {
          jumpToPage(currentPage - pageStep);
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (c && c.scrollWidth > c.clientWidth + 10 && c.scrollLeft + c.clientWidth < c.scrollWidth - 4) {
          c.scrollBy({ left: 100, behavior: 'auto' });
        } else {
          jumpToPage(currentPage + pageStep);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (c && c.scrollWidth > c.clientWidth + 10 && c.scrollLeft > 4) {
          c.scrollBy({ left: -100, behavior: 'auto' });
        } else {
          jumpToPage(currentPage - pageStep);
        }
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        jumpToPage(currentPage + pageStep);
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        jumpToPage(currentPage - pageStep);
      } else if (e.key === 'Home') {
        e.preventDefault();
        jumpToPage(1);
      } else if (e.key === 'End') {
        e.preventDefault();
        jumpToPage(doc.pageCount);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    showTextModal,
    showNavDrawer,
    showFormListModal,
    showCropModal,
    isFullscreen,
    viewMode,
    currentPage,
    doc.pageCount,
    defaultPageDims.width,
    jumpToPage,
    handlePrintPdf,
  ]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchMatches([]);
      return;
    }
    const q = searchQuery.toLowerCase();
    const hits = pageTexts
      .filter((p) => p.text.toLowerCase().includes(q))
      .map((p) => p.pageNumber);
    setSearchMatches(hits);
    if (hits.length > 0 && !hits.includes(currentPage)) {
      jumpToPage(hits[0]);
    }
  }, [searchQuery, pageTexts]);

  const bookmarks = doc.bookmarks || [];
  const isCurrentBookmarked = bookmarks.includes(currentPage);

  const toggleBookmark = async () => {
    const next = isCurrentBookmarked
      ? bookmarks.filter((p) => p !== currentPage)
      : [...bookmarks, currentPage].sort((a, b) => a - b);
    await onUpdateDoc({ ...doc, bookmarks: next, updatedAt: Date.now() });
  };

  const handleUnlockViewerPdf = async () => {
    if (unlockingPdf || !unlockPwdInput) return;
    setUnlockingPdf(true);
    setUnlockPwdError(null);
    try {
      const unlocked = await unlockPasswordProtectedPdf(doc.pdfBytes, unlockPwdInput);
      setUnlockedSession({ docId: doc.id, bytes: unlocked });
      setNeedsPasswordUnlock(false);
      setUnlockPwdInput('');
    } catch (err) {
      setUnlockPwdError(
        err instanceof Error
          ? err.message
          : language === 'bn'
          ? 'পাসওয়ার্ডটি সঠিক নয়।'
          : 'Incorrect PDF password.'
      );
    } finally {
      setUnlockingPdf(false);
    }
  };

  const handleRotateSave = async () => {
    try {
      const rotatedBytes = await rotateAllPages(effectivePdfBytes, 90);
      if (unlockedSession && unlockedSession.docId === doc.id) {
        setUnlockedSession({ docId: doc.id, bytes: cloneBuffer(rotatedBytes) });
      }
      await onUpdateDoc({
        ...doc,
        pdfBytes: rotatedBytes,
        basePdfBytes: undefined,
        editorState: undefined,
        sizeBytes: rotatedBytes.byteLength,
        updatedAt: Date.now(),
      });
      setExtraRotation(0);
    } catch (err) {
      setExtraRotation(0);
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to rotate PDF.',
        variant: 'error',
      });
    }
  };

  const openCropModal = () => {
    setCropPageNum(currentPage);
    setCropBox({ left: 0.04, top: 0.04, right: 0.96, bottom: 0.96 });
    setCropScope(doc.pageCount === 1 ? 'all' : 'current');
    setShowCropModal(true);
  };

  const handleAutoTrimMargins = async () => {
    if (!cropPreviewUrl) return;
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('Preview load failed'));
        im.src = cropPreviewUrl;
      });
      const maxProbe = 320;
      const scale = Math.min(1, maxProbe / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const pw = Math.max(24, Math.round((img.naturalWidth || 300) * scale));
      const ph = Math.max(24, Math.round((img.naturalHeight || 400) * scale));
      const c = document.createElement('canvas');
      c.width = pw;
      c.height = ph;
      let data: Uint8ClampedArray;
      try {
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, pw, ph);
        data = ctx.getImageData(0, 0, pw, ph).data;
      } finally {
        c.width = 0;
        c.height = 0;
      }

      let minX = pw;
      let maxX = 0;
      let minY = ph;
      let maxY = 0;
      let hitCount = 0;

      for (let y = 0; y < ph; y++) {
        for (let x = 0; x < pw; x++) {
          const i = (y * pw + x) * 4;
          const lum = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
          if (lum < 240) {
            hitCount++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      if (hitCount < 12 || maxX <= minX || maxY <= minY) {
        setCropBox({ left: 0.05, top: 0.05, right: 0.95, bottom: 0.95 });
        return;
      }

      const pad = 0.025;
      const left = Math.max(0, minX / pw - pad);
      const right = Math.min(1, (maxX + 1) / pw + pad);
      const top = Math.max(0, minY / ph - pad);
      const bottom = Math.min(1, (maxY + 1) / ph + pad);

      if (right - left < 0.14 || bottom - top < 0.14) {
        setCropBox({ left: 0.05, top: 0.05, right: 0.95, bottom: 0.95 });
        return;
      }
      setCropBox({ left, top, right, bottom });
    } catch {
      setCropBox({ left: 0.05, top: 0.05, right: 0.95, bottom: 0.95 });
    }
  };

  const handleCropStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = cropDragRef.current;
    const stage = cropStageRef.current;
    if (!drag || !stage) return;
    const rect = stage.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const minSpan = 0.1;
    const { origBox, handle } = drag;
    const dx = nx - drag.startX;
    const dy = ny - drag.startY;

    if (handle === 'move') {
      const bw = origBox.right - origBox.left;
      const bh = origBox.bottom - origBox.top;
      const nextLeft = Math.max(0, Math.min(1 - bw, origBox.left + dx));
      const nextTop = Math.max(0, Math.min(1 - bh, origBox.top + dy));
      setCropBox({
        left: nextLeft,
        top: nextTop,
        right: nextLeft + bw,
        bottom: nextTop + bh,
      });
      return;
    }

    let { left, top, right, bottom } = origBox;
    if (handle === 'tl' || handle === 'bl' || handle === 'l') {
      left = Math.max(0, Math.min(right - minSpan, nx));
    }
    if (handle === 'tr' || handle === 'br' || handle === 'r') {
      right = Math.min(1, Math.max(left + minSpan, nx));
    }
    if (handle === 'tl' || handle === 'tr' || handle === 't') {
      top = Math.max(0, Math.min(bottom - minSpan, ny));
    }
    if (handle === 'bl' || handle === 'br' || handle === 'b') {
      bottom = Math.min(1, Math.max(top + minSpan, ny));
    }
    setCropBox({ left, top, right, bottom });
  };

  const handleApplyPdfCrop = async () => {
    if (applyingCrop) return;
    setApplyingCrop(true);
    try {
      const insets = {
        leftPct: cropBox.left,
        topPct: cropBox.top,
        rightPct: Math.max(0, 1 - cropBox.right),
        bottomPct: Math.max(0, 1 - cropBox.bottom),
      };
      const targetPages = cropScope === 'current' ? [cropPageNum] : undefined;
      const croppedBytes = await cropPdfPages(effectivePdfBytes, insets, targetPages);
      if (unlockedSession && unlockedSession.docId === doc.id) {
        setUnlockedSession({ docId: doc.id, bytes: cloneBuffer(croppedBytes) });
      }
      const thumb = await renderPageThumbnail(croppedBytes, 1, 200).catch(
        () => doc.thumbnailDataUrl
      );
      const now = Date.now();
      const note =
        cropScope === 'all'
          ? `Cropped all ${doc.pageCount} page(s)`
          : `Cropped page ${cropPageNum}`;
      await onUpdateDoc({
        ...doc,
        origin: 'edited',
        updatedAt: now,
        lastReadPage: cropPageNum,
        sizeBytes: croppedBytes.byteLength,
        thumbnailDataUrl: thumb,
        pdfBytes: cloneBuffer(croppedBytes),
        basePdfBytes: undefined,
        editorState: undefined,
        versions: [
          {
            id: `ver_${now}`,
            timestamp: now,
            note,
            sizeBytes: croppedBytes.byteLength,
            pdfBytes: cloneBuffer(croppedBytes),
          },
          ...doc.versions,
        ],
      });
      setShowCropModal(false);
      emitAppToast({
        message:
          language === 'bn'
            ? 'পিডিএফ পেজ সফলভাবে ক্রপ হয়েছে।'
            : 'PDF page cropped successfully.',
        variant: 'success',
      });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to crop PDF page.',
        variant: 'error',
      });
    } finally {
      setApplyingCrop(false);
    }
  };

  const handleFitWidth = () => {
    const cw = containerRef.current?.clientWidth || window.innerWidth;
    const denom = viewMode === 'double' ? defaultPageDims.width * 2 + 24 : defaultPageDims.width;
    setScale(Math.max(0.35, Math.min(3.0, Number(((cw - 32) / Math.max(1, denom)).toFixed(2)))));
  };

  const handleFitPage = () => {
    const ch = containerRef.current?.clientHeight || window.innerHeight - 160;
    setScale(Math.max(0.35, Math.min(3.0, Number(((ch - 32) / defaultPageDims.height).toFixed(2)))));
  };

  const handleShare = async () => {
    await shareBufferNativeOrWeb(doc.pdfBytes, doc.name, 'application/pdf');
    await onUpdateDoc({ ...doc, isShared: true });
  };

  const handleClose = () => {
    if (latestPageRef.current !== (latestDocRef.current.lastReadPage || 1)) {
      void onUpdateDoc({ ...latestDocRef.current, lastReadPage: latestPageRef.current });
    }
    onClose();
  };

  const cycleReadingMode = () => {
    setReadingMode((m) => (m === 'normal' ? 'sepia' : m === 'sepia' ? 'night' : 'normal'));
  };

  // Broadcast active viewer state to the bottom Desktop Status Bar
  useEffect(() => {
    emitWorkspaceTelemetry({
      currentPage,
      pageCount: doc.pageCount,
      scale,
      viewMode,
      readingMode,
      pageWidthPt: defaultPageDims.width,
      pageHeightPt: defaultPageDims.height,
      hasUnsavedChanges: false,
    });
  }, [
    currentPage,
    doc.pageCount,
    scale,
    viewMode,
    readingMode,
    defaultPageDims.width,
    defaultPageDims.height,
  ]);

  // Dismiss viewer right-click context menu on Escape
  useEffect(() => {
    if (!viewerContextMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewerContextMenu(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewerContextMenu]);

  const viewerCommandRef = useRef<
    (cmd: WorkspaceCommandType, payload?: { scale?: number }) => void
  >(() => {});
  viewerCommandRef.current = (cmd, payload) => {
    switch (cmd) {
      case 'zoomIn':
        setScale((s) => Math.min(4.0, Number((s + 0.15).toFixed(2))));
        break;
      case 'zoomOut':
        setScale((s) => Math.max(0.35, Number((s - 0.15).toFixed(2))));
        break;
      case 'setScale':
        if (typeof payload?.scale === 'number' && !Number.isNaN(payload.scale)) {
          setScale(Math.max(0.35, Math.min(3.5, Number(payload.scale.toFixed(2)))));
        }
        break;
      case 'fitWidth':
        handleFitWidth();
        break;
      case 'fitPage':
        handleFitPage();
        break;
      case 'print':
        void handlePrintPdf();
        break;
      case 'search':
        setIsFullscreen(false);
        setShowSearch(true);
        break;
      case 'rotate':
        void handleRotateSave();
        break;
      case 'crop':
        openCropModal();
        break;
      case 'share':
        void handleShare();
        break;
      case 'saveCopy':
        void saveBufferToDeviceStorage(doc.pdfBytes, doc.name, 'application/pdf');
        break;
      case 'viewContinuous':
        setViewMode('continuous');
        break;
      case 'viewSingle':
        setViewMode('single');
        break;
      case 'viewDouble':
        setViewMode('double');
        break;
      case 'cycleReadingMode':
        cycleReadingMode();
        break;
      case 'toggleFullscreen':
        setIsFullscreen((v) => !v);
        break;
      case 'toggleLeftRail':
        setShowLeftRail((v) => !v);
        break;
      case 'toggleRightRail':
        setShowRightPane((v) => !v);
        break;
      case 'openProperties':
        window.dispatchEvent(new CustomEvent('pm-open-properties'));
        break;
    }
  };

  useEffect(() => {
    const onCmd = (e: Event) => {
      const detail = (
        e as CustomEvent<{ command?: WorkspaceCommandType; payload?: { scale?: number } }>
      ).detail;
      if (detail?.command) viewerCommandRef.current(detail.command, detail.payload);
    };
    window.addEventListener('pm-workspace-command', onCmd);
    return () => window.removeEventListener('pm-workspace-command', onCmd);
  }, []);

  const handleFormValueChange = useCallback(
    (name: string, patch: { value?: string; checked?: boolean }) => {
      setFormValues((prev) => {
        const cur = prev[name] || { value: '', checked: false };
        return {
          ...prev,
          [name]: {
            value: patch.value !== undefined ? patch.value : cur.value,
            checked: patch.checked !== undefined ? patch.checked : cur.checked,
          },
        };
      });
    },
    []
  );

  const handleSaveFilledForm = async (flatten: boolean) => {
    setSavingForm(true);
    try {
      let nextBase: ArrayBuffer | undefined;
      let filledBytes: ArrayBuffer;
      if (doc.basePdfBytes && doc.editorState) {
        nextBase = await applyPdfFormFieldValues(doc.basePdfBytes, formValues, flatten);
        filledBytes = await applyPdfEditsToBytes(nextBase, doc.editorState);
      } else {
        filledBytes = await applyPdfFormFieldValues(effectivePdfBytes, formValues, flatten);
      }
      const thumb = await renderPageThumbnail(filledBytes, 1, 200).catch(() => doc.thumbnailDataUrl);
      const now = Date.now();
      await onUpdateDoc({
        ...doc,
        origin: 'edited',
        updatedAt: now,
        lastReadPage: currentPage,
        sizeBytes: filledBytes.byteLength,
        thumbnailDataUrl: thumb,
        pdfBytes: cloneBuffer(filledBytes),
        basePdfBytes: nextBase ? cloneBuffer(nextBase) : undefined,
        editorState: nextBase ? doc.editorState : undefined,
        versions: [
          {
            id: `ver_${now}`,
            timestamp: now,
            note: flatten ? 'Saved flattened PDF form' : 'Updated fillable form fields',
            sizeBytes: filledBytes.byteLength,
            pdfBytes: cloneBuffer(filledBytes),
            editorState: nextBase ? doc.editorState : undefined,
          },
          ...doc.versions,
        ],
      });
      setFormFillMode(false);
      setShowFormListModal(false);
      emitAppToast({
        message:
          language === 'bn'
            ? 'পূরণকৃত ফর্ম সফলভাবে সেভ হয়েছে।'
            : 'Filled PDF form saved to Vault.',
        variant: 'success',
      });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to save form values.',
        variant: 'error',
      });
    } finally {
      setSavingForm(false);
    }
  };

  const uniqueFieldDescriptors = useMemo(() => {
    const map = new Map<string, PdfFormFieldDescriptor>();
    for (const f of formFields) {
      if (!map.has(f.name)) map.set(f.name, f);
    }
    return Array.from(map.values());
  }, [formFields]);

  return (
    <div
      ref={viewerRootRef}
      style={{ touchAction: 'pan-x pan-y' }}
      className={`fixed inset-x-0 bottom-[var(--pm-desktop-bottom,0px)] top-[var(--pm-desktop-top,0px)] z-40 flex flex-col ${
        readingMode === 'night'
          ? 'bg-[#090D16]'
          : readingMode === 'sepia'
          ? 'bg-[#EDE3D2]'
          : 'bg-[#E5E9F0] dark:bg-[#0D1118]'
      }`}
    >
      {/* Unified Single-Row Desktop Acrobat Context Ribbon (md+) */}
      {!isFullscreen && (
        <div className="hidden md:flex items-center justify-between gap-2 px-3 h-[42px] bg-[#F5F7FA] dark:bg-[#161A23] border-b border-slate-300/80 dark:border-[#252D3B] shrink-0 relative">
          {/* Left: Panel Toggle, Close/Back, Page Navigation, Zoom & Fit */}
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={handleClose}
              title={language === 'bn' ? 'হোমে ফিরে যান' : 'Back to Home'}
              className="h-7 px-2 rounded-[4px] hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 flex items-center gap-1 text-[11.5px] font-medium shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{language === 'bn' ? 'বন্ধ' : 'Close'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowLeftRail((v) => !v)}
              title={language === 'bn' ? 'বাম নেভিগেশন প্যানেল' : 'Toggle Left Navigation Rail'}
              className={`hidden lg:flex h-7 w-7 items-center justify-center rounded-[4px] transition-colors shrink-0 ${
                showLeftRail
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10'
              }`}
            >
              <PanelLeft className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] shrink-0" />

            {/* Page Prev / Jump / Next */}
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => jumpToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                aria-label="Previous page"
                className="h-7 w-6 flex items-center justify-center rounded-[4px] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10 disabled:opacity-35"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = parseInt(pageJumpInput, 10);
                  if (!Number.isNaN(parsed)) jumpToPage(parsed);
                }}
                className="flex items-center gap-1 text-[11.5px] font-mono-nums text-slate-600 dark:text-slate-300"
              >
                <input
                  type="number"
                  min={1}
                  max={doc.pageCount}
                  value={pageJumpInput}
                  onChange={(e) => setPageJumpInput(e.target.value)}
                  onBlur={() => {
                    const parsed = parseInt(pageJumpInput, 10);
                    if (!Number.isNaN(parsed) && parsed !== currentPage) {
                      jumpToPage(parsed);
                    } else {
                      setPageJumpInput(String(currentPage));
                    }
                  }}
                  aria-label="Jump to page number"
                  className="w-10 h-6 px-1 text-center rounded-[4px] bg-white dark:bg-[#10141C] text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-[#2C3546]"
                />
                <span>/ {doc.pageCount}</span>
              </form>
              <button
                type="button"
                onClick={() => jumpToPage(currentPage + 1)}
                disabled={currentPage >= doc.pageCount}
                aria-label="Next page"
                className="h-7 w-6 flex items-center justify-center rounded-[4px] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10 disabled:opacity-35"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] shrink-0" />

            {/* Zoom & Fit Controls */}
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setScale((s) => Math.max(0.35, Number((s - 0.15).toFixed(2))))}
                title="Zoom Out (Ctrl+-)"
                className="h-7 w-7 flex items-center justify-center rounded-[4px] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="w-11 text-center font-mono-nums text-[11.5px] font-semibold text-slate-700 dark:text-slate-200">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setScale((s) => Math.min(4.0, Number((s + 0.15).toFixed(2))))}
                title="Zoom In (Ctrl+=)"
                className="h-7 w-7 flex items-center justify-center rounded-[4px] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleFitWidth}
                className="h-7 px-2 rounded-[4px] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/10 whitespace-nowrap"
              >
                {t.viewer.fitWidth}
              </button>
              <button
                type="button"
                onClick={handleFitPage}
                className="hidden xl:inline-flex items-center h-7 px-2 rounded-[4px] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/10 whitespace-nowrap"
              >
                {t.viewer.fitPage}
              </button>
            </div>

            <span className="hidden xl:inline-block h-4 w-px bg-slate-300 dark:bg-[#2A3242] shrink-0" />

            {/* View Layout + Eye-Comfort + Text Select */}
            <div className="hidden xl:flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('continuous')}
                title={t.viewer.continuous}
                className={`h-7 px-2 rounded-[4px] text-[11px] font-medium ${
                  viewMode === 'continuous'
                    ? 'bg-white dark:bg-[#242B38] text-[#2563EB] dark:text-cyan-400 shadow-xs border border-slate-300/70 dark:border-[#323C4F]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10'
                }`}
              >
                {t.viewer.continuous}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('single')}
                title={t.viewer.single}
                className={`h-7 px-2 rounded-[4px] text-[11px] font-medium ${
                  viewMode === 'single'
                    ? 'bg-white dark:bg-[#242B38] text-[#2563EB] dark:text-cyan-400 shadow-xs border border-slate-300/70 dark:border-[#323C4F]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10'
                }`}
              >
                {t.viewer.single}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('double')}
                title={language === 'bn' ? '২-পৃষ্ঠা স্প্রেড' : '2-Page Spread'}
                className={`h-7 px-2 rounded-[4px] text-[11px] font-medium flex items-center gap-1 ${
                  viewMode === 'double'
                    ? 'bg-white dark:bg-[#242B38] text-[#2563EB] dark:text-cyan-400 shadow-xs border border-slate-300/70 dark:border-[#323C4F]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={cycleReadingMode}
                title={t.viewer.normalMode}
                className="h-7 w-7 flex items-center justify-center rounded-[4px] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10"
              >
                {readingMode === 'night' ? (
                  <Moon className="w-3.5 h-3.5 text-cyan-400" />
                ) : readingMode === 'sepia' ? (
                  <BookOpen className="w-3.5 h-3.5 text-amber-600" />
                ) : (
                  <Sun className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setTextSelectEnabled((v) => !v)}
                title={t.viewer.textSelect}
                className={`h-7 px-2 rounded-[4px] text-[11px] font-medium flex items-center gap-1 ${
                  textSelectEnabled
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10'
                }`}
              >
                <TextCursorInput className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Right: Acrobat Document Actions */}
          <div className="flex items-center gap-1 shrink-0">
            {formFields.length > 0 && (
              <button
                type="button"
                onClick={() => setFormFillMode((v) => !v)}
                className={`h-7 px-2 rounded-[4px] text-[11px] font-semibold flex items-center gap-1 ${
                  formFillMode
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>
                  {t.viewer.forms} ({uniqueFieldDescriptors.length})
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenEditor}
              className="h-7 px-2.5 rounded-[4px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11.5px] font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{t.viewer.editMode}</span>
            </button>
            <button
              type="button"
              onClick={onOpenOrganizer}
              className="h-7 px-2 rounded-[4px] border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#1E2430] hover:bg-slate-100 dark:hover:bg-[#262E3D] text-[11.5px] font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1"
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{t.viewer.organize}</span>
            </button>
            <button
              type="button"
              onClick={openCropModal}
              title={t.viewer.cropPage}
              className="h-7 px-2 rounded-[4px] border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#1E2430] hover:bg-slate-100 dark:hover:bg-[#262E3D] text-[11.5px] font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1"
            >
              <Crop className="w-3.5 h-3.5 text-cyan-500" />
              <span className="hidden lg:inline">{t.viewer.cropPage}</span>
            </button>
            <button
              type="button"
              onClick={handleRotateSave}
              title={t.viewer.rotate}
              className="h-7 w-7 flex items-center justify-center rounded-[4px] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void saveBufferToDeviceStorage(doc.pdfBytes, doc.name, 'application/pdf')}
              title={t.viewer.saveToLocalStorage}
              className="h-7 w-7 flex items-center justify-center rounded-[4px] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10"
            >
              <HardDriveDownload className="w-3.5 h-3.5 text-[#2563EB]" />
            </button>
            <button
              type="button"
              onClick={() => void handlePrintPdf()}
              disabled={printingPdf}
              title={language === 'bn' ? 'প্রিন্ট পিডিএফ' : 'Print PDF'}
              className="h-7 w-7 flex items-center justify-center rounded-[4px] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10 disabled:opacity-45"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowSearch((v) => !v)}
              title="Find (Ctrl+F)"
              className={`h-7 w-7 flex items-center justify-center rounded-[4px] ${
                showSearch
                  ? 'bg-[#2563EB]/15 text-[#2563EB]'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={toggleBookmark}
              title={t.viewer.bookmark}
              className={`h-7 w-7 flex items-center justify-center rounded-[4px] ${
                isCurrentBookmarked
                  ? 'text-[#2563EB]'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${isCurrentBookmarked ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('pm-open-properties'))}
              title={language === 'bn' ? 'ডকুমেন্ট প্রোপার্টিজ (Ctrl+D)' : 'Document Properties (Ctrl+D)'}
              className="h-7 w-7 flex items-center justify-center rounded-[4px] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowRightPane((v) => !v)}
              title={language === 'bn' ? 'ডানদিকের টুলস প্যানেল' : 'Toggle Quick-Tools Pane'}
              className={`hidden xl:flex h-7 w-7 items-center justify-center rounded-[4px] transition-colors ${
                showRightPane
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10'
              }`}
            >
              <PanelRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen(true)}
              title="Fullscreen (F11)"
              className="h-7 w-7 flex items-center justify-center rounded-[4px] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Top Bar (< md only) */}
      {!isFullscreen && (
        <header className="md:hidden flex items-center justify-between gap-2 px-3 py-2 bg-white/95 dark:bg-[#171B24] backdrop-blur-md border-b border-slate-200 dark:border-[#272F3D] shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              onClick={handleClose}
              aria-label="Back"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-[#142B4A] dark:text-white truncate max-w-[160px] sm:max-w-xs">
                {doc.name}
              </h1>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = parseInt(pageJumpInput, 10);
                  if (!Number.isNaN(parsed)) jumpToPage(parsed);
                }}
                className="flex items-center gap-1 text-[11px] font-mono-nums text-slate-500 dark:text-slate-400"
              >
                <span>{t.viewer.page}</span>
                <input
                  type="number"
                  min={1}
                  max={doc.pageCount}
                  value={pageJumpInput}
                  onChange={(e) => setPageJumpInput(e.target.value)}
                  onBlur={() => {
                    const parsed = parseInt(pageJumpInput, 10);
                    if (!Number.isNaN(parsed) && parsed !== currentPage) {
                      jumpToPage(parsed);
                    } else {
                      setPageJumpInput(String(currentPage));
                    }
                  }}
                  aria-label="Jump to page number"
                  className="w-11 px-1 py-0.5 text-center rounded bg-slate-100 dark:bg-[#10141C] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-[#2C3546]"
                />
                <span>
                  {t.viewer.of} {doc.pageCount} · {Math.round(scale * 100)}%
                </span>
              </form>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0 relative">

            <button
              onClick={() => setShowNavDrawer(true)}
              aria-label={t.viewer.outline}
              className="min-h-[42px] min-w-[40px] md:min-h-[30px] md:min-w-[30px] flex items-center justify-center rounded-xl md:rounded-[5px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <ListTree className="w-5 h-5 md:w-4 md:h-4" />
            </button>
            <button
              onClick={() => setShowSearch((v) => !v)}
              aria-label="Search PDF"
              className={`min-h-[42px] min-w-[40px] md:min-h-[30px] md:min-w-[30px] flex items-center justify-center rounded-xl md:rounded-[5px] transition-colors ${
                showSearch
                  ? 'bg-[#2563EB]/10 text-[#2563EB]'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
              }`}
            >
              <Search className="w-5 h-5 md:w-4 md:h-4" />
            </button>
            <button
              onClick={toggleBookmark}
              aria-label={t.viewer.bookmark}
              className={`min-h-[42px] min-w-[40px] md:min-h-[30px] md:min-w-[30px] flex items-center justify-center rounded-xl md:rounded-[5px] transition-colors ${
                isCurrentBookmarked
                  ? 'text-[#2563EB]'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
              }`}
            >
              <Bookmark className={`w-5 h-5 md:w-4 md:h-4 ${isCurrentBookmarked ? 'fill-current' : ''}`} />
            </button>
            <button
              onClick={() => setIsFullscreen(true)}
              aria-label="Fullscreen"
              className="min-h-[42px] min-w-[40px] md:min-h-[30px] md:min-w-[30px] flex items-center justify-center rounded-xl md:rounded-[5px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <Maximize2 className="w-5 h-5 md:w-4 md:h-4" />
            </button>
            <button
              onClick={() => setShowMoreMenu((v) => !v)}
              aria-label={t.viewer.moreOptions}
              aria-expanded={showMoreMenu}
              className={`min-h-[42px] min-w-[40px] md:min-h-[30px] md:min-w-[30px] flex items-center justify-center rounded-xl md:rounded-[5px] transition-colors ${
                showMoreMenu
                  ? 'bg-[#2563EB]/15 text-[#2563EB]'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10'
              }`}
            >
              <MoreVertical className="w-5 h-5 md:w-4 md:h-4" />
            </button>

            {showMoreMenu && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setShowMoreMenu(false)}
                />
                <div className="absolute right-0 top-10 md:top-9 z-50 w-60 rounded-xl md:rounded-lg bg-white dark:bg-[#171B24] border border-slate-200 dark:border-[#2C3546] shadow-2xl py-1.5 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      void saveBufferToDeviceStorage(doc.pdfBytes, doc.name, 'application/pdf');
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#2563EB] dark:text-cyan-400 hover:bg-slate-100 dark:hover:bg-[#1A243B] flex items-center gap-2.5"
                  >
                    <HardDriveDownload className="w-4 h-4 shrink-0" />
                    <span>{t.viewer.saveToLocalStorage}</span>
                  </button>

                  {isExternalSession && onSaveExternalToVault && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMoreMenu(false);
                        void onSaveExternalToVault(doc);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A243B] flex items-center gap-2.5"
                    >
                      <FolderPlus className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span>{t.viewer.saveToVault}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      onOpenEditor();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A243B] flex items-center gap-2.5"
                  >
                    <Edit3 className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span>{t.viewer.editMode}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      onOpenOrganizer();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A243B] flex items-center gap-2.5"
                  >
                    <Layers className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>{t.viewer.organize}</span>
                  </button>

                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      void handleShare();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A243B] flex items-center gap-2.5"
                  >
                    <Share2 className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>{t.viewer.share}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      void handleRotateSave();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A243B] flex items-center gap-2.5"
                  >
                    <RotateCw className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>{t.viewer.rotate}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      openCropModal();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A243B] flex items-center gap-2.5"
                  >
                    <Crop className="w-4 h-4 text-cyan-500 shrink-0" />
                    <span>{t.viewer.cropPage}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      void handlePrintPdf();
                    }}
                    disabled={printingPdf}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A243B] flex items-center gap-2.5 disabled:opacity-50"
                  >
                    <Printer className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>{language === 'bn' ? 'প্রিন্ট পিডিএফ' : 'Print PDF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShowTextModal(true);
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A243B] flex items-center gap-2.5"
                  >
                    <Copy className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>{t.viewer.copyText}</span>
                  </button>

                  {isExternalSession && onOpenFullApp && (
                    <>
                      <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                      <button
                        type="button"
                        onClick={() => {
                          setShowMoreMenu(false);
                          onOpenFullApp();
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-slate-100 dark:hover:bg-[#1A243B] flex items-center gap-2.5"
                      >
                        <Home className="w-4 h-4 shrink-0" />
                        <span>{t.viewer.openFullApp}</span>
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </header>
      )}

      {/* Search Bar */}
      {showSearch && !isFullscreen && (
        <div className="px-3 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              indexingSearch
                ? language === 'bn'
                  ? 'সার্চের জন্য পৃষ্ঠা তৈরি হচ্ছে...'
                  : 'Indexing pages for search...'
                : t.viewer.searchInPdf
            }
            autoFocus
            className="flex-1 min-h-[38px] bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
          />
          {searchQuery && (
            <span className="text-xs font-mono-nums text-slate-500 whitespace-nowrap">
              {searchMatches.length > 0 && searchMatches.includes(currentPage)
                ? `${searchMatches.indexOf(currentPage) + 1}/`
                : ''}
              {searchMatches.length}{' '}
              {language === 'bn' ? 'পৃষ্ঠায়' : searchMatches.length === 1 ? 'page' : 'pages'}
            </span>
          )}
          {searchMatches.length > 0 && (
            <div className="flex items-center gap-1 shrink-0">
              {searchMatches.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous search match"
                    onClick={() => {
                      const idx = searchMatches.indexOf(currentPage);
                      const prevIdx =
                        idx <= 0 ? searchMatches.length - 1 : idx - 1;
                      jumpToPage(searchMatches[prevIdx]);
                    }}
                    className="min-h-[34px] min-w-[34px] rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next search match"
                    onClick={() => {
                      const idx = searchMatches.indexOf(currentPage);
                      const nextIdx =
                        idx === -1 || idx >= searchMatches.length - 1 ? 0 : idx + 1;
                      jumpToPage(searchMatches[nextIdx]);
                    }}
                    className="min-h-[34px] min-w-[34px] rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}
              {searchMatches.length <= 4 &&
                searchMatches.map((p) => (
                  <button
                    key={p}
                    onClick={() => jumpToPage(p)}
                    className={`px-2 py-1 rounded-md text-xs font-mono-nums font-semibold ${
                      currentPage === p
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    P{p}
                  </button>
                ))}
            </div>
          )}
          <button
            onClick={() => {
              setShowSearch(false);
              setSearchQuery('');
            }}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Secondary Reading Controls (< md mobile only) */}
      {!isFullscreen && (
        <div className="md:hidden flex items-center gap-1.5 px-3 py-1.5 bg-[#F8FAFC] dark:bg-[#141821] border-b border-slate-200 dark:border-[#272F3D] overflow-x-auto no-scrollbar shrink-0">
          <div className="flex items-center bg-slate-100 dark:bg-[#1D232E] border border-slate-200/80 dark:border-[#2C3546] rounded-lg md:rounded-[5px] p-0.5 shrink-0">
            <button
              onClick={() => setViewMode('continuous')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap ${
                viewMode === 'continuous'
                  ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              {t.viewer.continuous}
            </button>
            <button
              onClick={() => setViewMode('single')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap ${
                viewMode === 'single'
                  ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              {t.viewer.single}
            </button>
            <button
              onClick={() => setViewMode('double')}
              title={language === 'bn' ? '২-পৃষ্ঠা বইয়ের মতো ভিউ' : '2-Page Book Spread'}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap flex items-center gap-1 ${
                viewMode === 'double'
                  ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{language === 'bn' ? '২-পেজ' : 'Spread'}</span>
            </button>
          </div>

          <button
            onClick={() => setScale((s) => Math.max(0.35, Number((s - 0.15).toFixed(2))))}
            aria-label="Zoom out"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            onClick={() => setScale((s) => Math.min(4.0, Number((s + 0.15).toFixed(2))))}
            aria-label="Zoom in"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={handleFitWidth}
            className="px-2.5 min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            {t.viewer.fitWidth}
          </button>
          <button
            onClick={handleFitPage}
            className="px-2.5 min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            {t.viewer.fitPage}
          </button>

          {/* Eye-Comfort Reading Mode */}
          <button
            onClick={cycleReadingMode}
            className={`px-2.5 min-h-[36px] rounded-lg text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 ${
              readingMode === 'sepia'
                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                : readingMode === 'night'
                ? 'bg-slate-800 text-cyan-300 border border-cyan-700'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            {readingMode === 'night' ? (
              <Moon className="w-3.5 h-3.5" />
            ) : readingMode === 'sepia' ? (
              <BookOpen className="w-3.5 h-3.5" />
            ) : (
              <Sun className="w-3.5 h-3.5" />
            )}
            <span>
              {readingMode === 'night'
                ? t.viewer.nightMode
                : readingMode === 'sepia'
                ? t.viewer.sepiaMode
                : t.viewer.normalMode}
            </span>
          </button>

          {/* Direct Text Selection Toggle */}
          <button
            onClick={() => setTextSelectEnabled((v) => !v)}
            className={`px-2.5 min-h-[36px] rounded-lg text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 ${
              textSelectEnabled
                ? 'bg-[#2563EB] text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            <TextCursorInput className="w-3.5 h-3.5" />
            <span>{t.viewer.textSelect}</span>
          </button>

          {/* Fillable AcroForm Trigger when detected */}
          {formFields.length > 0 && (
            <button
              onClick={() => setFormFillMode((v) => !v)}
              className={`px-2.5 min-h-[36px] rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                formFillMode
                  ? 'bg-emerald-600 text-white'
                  : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>
                {t.viewer.forms} ({uniqueFieldDescriptors.length})
              </span>
            </button>
          )}

          <button
            onClick={handleRotateSave}
            className="px-2.5 min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <RotateCw className="w-3.5 h-3.5" />
            {t.viewer.rotate}
          </button>
          <button
            onClick={openCropModal}
            className="px-2.5 min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-cyan-50 dark:hover:bg-cyan-950/50 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Crop className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
            {t.viewer.cropPage}
          </button>
          <button
            onClick={() => setShowTextModal(true)}
            className="px-2.5 min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Copy className="w-3.5 h-3.5" />
            {t.viewer.copyText}
          </button>
          <button
            onClick={() => void handlePrintPdf()}
            disabled={printingPdf}
            className="px-2.5 min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {printingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
            {language === 'bn' ? 'প্রিন্ট' : 'Print'}
          </button>
          <button
            onClick={() => void saveBufferToDeviceStorage(doc.pdfBytes, doc.name, 'application/pdf')}
            className="px-2.5 min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            {t.viewer.download}
          </button>
        </div>
      )}

      {/* AcroForm Active Banner */}
      {!isFullscreen && formFillMode && formFields.length > 0 && (
        <div className="px-3 py-2 bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
            <FileCheck2 className="w-4 h-4 shrink-0" />
            {language === 'bn'
              ? `ফর্ম পূরণ চালু আছে (${uniqueFieldDescriptors.length}টি ফিল্ড)`
              : `Form Fill Active (${uniqueFieldDescriptors.length} fields)`}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowFormListModal(true)}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 font-semibold text-slate-700 dark:text-slate-200"
            >
              {language === 'bn' ? 'তালিকায় দেখুন' : 'Field List'}
            </button>
            <button
              type="button"
              disabled={savingForm}
              onClick={() => void handleSaveFilledForm(false)}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold disabled:opacity-50"
            >
              {t.viewer.saveForm}
            </button>
            <button
              type="button"
              disabled={savingForm}
              onClick={() => void handleSaveFilledForm(true)}
              className="px-2.5 py-1.5 rounded-lg bg-[#142B4A] text-white font-semibold disabled:opacity-50"
            >
              {t.viewer.saveFormFlat}
            </button>
          </div>
        </div>
      )}

      {/* Bookmarked Pages Quick Jump Bar */}
      {!isFullscreen && bookmarks.length > 0 && (
        <div className="flex items-center gap-1.5 px-3 py-1 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar shrink-0">
          <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1 shrink-0">
            <Bookmark className="w-3 h-3 text-[#2563EB] fill-current" />
            {language === 'bn' ? 'বুকমার্ক:' : 'Bookmarks:'}
          </span>
          {bookmarks.map((bp) => (
            <button
              key={bp}
              onClick={() => jumpToPage(bp)}
              className={`px-2 py-0.5 rounded-md text-[11px] font-mono-nums font-semibold shrink-0 ${
                currentPage === bp
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              P{bp}
            </button>
          ))}
        </div>
      )}

      {/* Fullscreen Exit Floating Button */}
      {isFullscreen && (
        <button
          onClick={() => setIsFullscreen(false)}
          aria-label="Exit fullscreen"
          className="fixed top-4 right-4 z-50 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-slate-900/80 text-white shadow-lg backdrop-blur"
        >
          <Minimize2 className="w-5 h-5" />
        </button>
      )}

      {/* Live Gesture Zoom HUD */}
      {zoomHud.active && (
        <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 z-50 px-3 py-1 rounded-xl bg-slate-900/85 text-white text-xs font-mono-nums font-bold shadow-lg backdrop-blur">
          {zoomHud.pct}%
        </div>
      )}

      {/* Docked Acrobat Three-Column Reader Workspace (Left Rail + Canvas + Right Quick-Tools) */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Docked Collapsible Left Navigation Rail (Thumbnails / Outline / Bookmarks) on lg+ */}
        {!isFullscreen && showLeftRail && (
          <aside className="hidden lg:flex w-[220px] shrink-0 flex-col bg-[#F5F7FA] dark:bg-[#141821] border-r border-slate-300/80 dark:border-[#252D3B] select-none">
            <div className="p-1.5 border-b border-slate-200 dark:border-[#252D3B] grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => setLeftRailTab('thumbs')}
                className={`h-7 rounded-[4px] text-[11px] font-semibold transition-colors ${
                  leftRailTab === 'thumbs'
                    ? 'bg-white dark:bg-[#232A37] text-[#2563EB] dark:text-cyan-400 shadow-xs border border-slate-200 dark:border-[#323C4F]'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/5'
                }`}
              >
                {language === 'bn' ? 'পৃষ্ঠা' : 'Pages'}
              </button>
              <button
                type="button"
                onClick={() => setLeftRailTab('outline')}
                className={`h-7 rounded-[4px] text-[11px] font-semibold transition-colors ${
                  leftRailTab === 'outline'
                    ? 'bg-white dark:bg-[#232A37] text-[#2563EB] dark:text-cyan-400 shadow-xs border border-slate-200 dark:border-[#323C4F]'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/5'
                }`}
              >
                {t.viewer.outlineTab}
              </button>
              <button
                type="button"
                onClick={() => setLeftRailTab('bookmarks')}
                className={`h-7 rounded-[4px] text-[11px] font-semibold transition-colors ${
                  leftRailTab === 'bookmarks'
                    ? 'bg-white dark:bg-[#232A37] text-[#2563EB] dark:text-cyan-400 shadow-xs border border-slate-200 dark:border-[#323C4F]'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/5'
                }`}
              >
                {language === 'bn' ? `বুক (${bookmarks.length})` : `Marks (${bookmarks.length})`}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
              {leftRailTab === 'thumbs' ? (
                <div className="grid grid-cols-2 gap-2">
                  {Array.from({ length: doc.pageCount }, (_, i) => i + 1).map((pNum) => (
                    <ThumbGridTile
                      key={pNum}
                      pdfBytes={effectivePdfBytes}
                      pageNumber={pNum}
                      isActive={currentPage === pNum}
                      isBookmarked={bookmarks.includes(pNum)}
                      onSelect={(p) => jumpToPage(p)}
                    />
                  ))}
                </div>
              ) : leftRailTab === 'outline' ? (
                outlineEntries.length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center py-8">
                    {t.viewer.noOutline}
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {outlineEntries.map((item, idx) => (
                      <button
                        key={`rail_${item.title}_${idx}`}
                        type="button"
                        onClick={() => jumpToPage(item.pageNumber)}
                        style={{ paddingLeft: `${8 + item.level * 12}px` }}
                        className="w-full py-1.5 pr-2 rounded-[4px] hover:bg-slate-200/70 dark:hover:bg-white/8 text-left flex items-center justify-between gap-2 text-[11.5px]"
                      >
                        <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                          {item.title}
                        </span>
                        <span className="font-mono-nums text-[10px] text-slate-400 shrink-0">
                          P{item.pageNumber}
                        </span>
                      </button>
                    ))}
                  </div>
                )
              ) : bookmarks.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center py-8">
                  {language === 'bn'
                    ? 'কোনো বুকমার্ক করা পৃষ্ঠা নেই।'
                    : 'No bookmarked pages yet.'}
                </p>
              ) : (
                <div className="space-y-1">
                  {bookmarks.map((bp) => (
                    <button
                      key={`rail_bm_${bp}`}
                      type="button"
                      onClick={() => jumpToPage(bp)}
                      className={`w-full px-2.5 py-2 rounded-[5px] flex items-center justify-between text-xs font-medium transition-colors ${
                        currentPage === bp
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-white dark:bg-[#1C222E] text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#252D3C]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <Bookmark className="w-3.5 h-3.5 fill-current" />
                        <span>
                          {language === 'bn' ? `পৃষ্ঠা ${bp}` : `Page ${bp}`}
                        </span>
                      </span>
                      <span className="font-mono-nums text-[10.5px] opacity-80">P{bp}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* PDF Canvas Viewport */}
        <div
          ref={(el) => {
            containerRef.current = el;
            setScrollRootEl(el);
          }}
          onContextMenu={(e) => {
            if (window.innerWidth >= 768) {
              e.preventDefault();
              setViewerContextMenu({
                x: Math.min(e.clientX, window.innerWidth - 220),
                y: Math.min(e.clientY, window.innerHeight - 280),
              });
            }
          }}
          style={{
            touchAction: 'pan-x pan-y',
            overscrollBehavior: 'contain',
            scrollBehavior: 'auto',
            WebkitOverflowScrolling: 'touch',
          }}
          className={`flex-1 overflow-auto ${textSelectEnabled ? 'cursor-text' : 'cursor-grab'}`}
        >
          {viewMode === 'single' ? (
            <div
              ref={scrollContentRef}
              className="min-w-full min-h-full w-fit px-3 sm:px-6 py-4 flex flex-col items-center"
            >
              <LazyPageCanvas
                pdfBytes={effectivePdfBytes}
                pageNumber={currentPage}
                scale={scale}
                renderScale={renderScale}
                rotation={extraRotation}
                readingMode={readingMode}
                textSelectEnabled={textSelectEnabled}
                searchQuery={searchQuery}
                formFillMode={formFillMode}
                pageFormFields={formFields.filter((f) => f.pageNumber === currentPage)}
                formValues={formValues}
                onFormValueChange={handleFormValueChange}
                isBookmarked={isCurrentBookmarked}
                defaultDims={defaultPageDims}
                shouldRender
                registerPageRef={registerPageRef}
                onPasswordRequired={() => setNeedsPasswordUnlock(true)}
              />
            </div>
          ) : viewMode === 'double' ? (
            <div
              ref={scrollContentRef}
              className="min-w-full min-h-full w-fit px-3 sm:px-6 py-4 flex flex-col md:flex-row items-start justify-center gap-4"
            >
              {[currentPage, currentPage + 1]
                .filter((p) => p >= 1 && p <= doc.pageCount)
                .map((pNum) => (
                  <LazyPageCanvas
                    key={pNum}
                    pdfBytes={effectivePdfBytes}
                    pageNumber={pNum}
                    scale={scale}
                    renderScale={renderScale}
                    rotation={extraRotation}
                    readingMode={readingMode}
                    textSelectEnabled={textSelectEnabled}
                    searchQuery={searchQuery}
                    formFillMode={formFillMode}
                    pageFormFields={formFields.filter((f) => f.pageNumber === pNum)}
                    formValues={formValues}
                    onFormValueChange={handleFormValueChange}
                    isBookmarked={bookmarks.includes(pNum)}
                    defaultDims={defaultPageDims}
                    shouldRender
                    registerPageRef={registerPageRef}
                    onPasswordRequired={() => setNeedsPasswordUnlock(true)}
                  />
                ))}
            </div>
          ) : (
            <div
              ref={scrollContentRef}
              className="min-w-full min-h-full w-fit px-3 sm:px-6 py-4 flex flex-col items-center"
            >
              {Array.from({ length: doc.pageCount }, (_, i) => i + 1).map((pNum) => (
                <LazyPageCanvas
                  key={pNum}
                  pdfBytes={effectivePdfBytes}
                  pageNumber={pNum}
                  scale={scale}
                  renderScale={renderScale}
                  rotation={extraRotation}
                  readingMode={readingMode}
                  textSelectEnabled={textSelectEnabled}
                  searchQuery={searchQuery}
                  formFillMode={formFillMode}
                  pageFormFields={formFields.filter((f) => f.pageNumber === pNum)}
                  formValues={formValues}
                  onFormValueChange={handleFormValueChange}
                  isBookmarked={bookmarks.includes(pNum)}
                  defaultDims={defaultPageDims}
                  shouldRender={pNum <= 2 || visiblePages.has(pNum) || Math.abs(pNum - currentPage) <= 1}
                  registerPageRef={registerPageRef}
                  onPasswordRequired={() => setNeedsPasswordUnlock(true)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Docked Right Acrobat Quick-Tools Pane (xl+) */}
        {!isFullscreen && showRightPane && (
          <aside className="hidden xl:flex w-[188px] shrink-0 flex-col bg-[#F5F7FA] dark:bg-[#141821] border-l border-slate-300/80 dark:border-[#252D3B] select-none">
            <div className="px-3 py-2 border-b border-slate-200 dark:border-[#252D3B] flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {language === 'bn' ? 'ডকুমেন্ট টুলস' : 'Quick Tools'}
              </span>
              <button
                type="button"
                onClick={() => setShowRightPane(false)}
                aria-label="Hide tools pane"
                className="w-5 h-5 rounded hover:bg-slate-200 dark:hover:bg-white/10 flex items-center justify-center text-slate-500"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
            <div className="p-2 space-y-1 overflow-y-auto flex-1">
              {[
                {
                  id: 'edit',
                  label: t.viewer.editMode,
                  icon: <Edit3 className="w-3.5 h-3.5 text-[#2563EB]" />,
                  onClick: onOpenEditor,
                },
                {
                  id: 'org',
                  label: t.viewer.organize,
                  icon: <Layers className="w-3.5 h-3.5 text-indigo-500" />,
                  onClick: onOpenOrganizer,
                },
                {
                  id: 'crop',
                  label: t.viewer.cropPage,
                  icon: <Crop className="w-3.5 h-3.5 text-cyan-500" />,
                  onClick: openCropModal,
                },
                {
                  id: 'rotate',
                  label: t.viewer.rotate,
                  icon: <RotateCw className="w-3.5 h-3.5 text-amber-500" />,
                  onClick: handleRotateSave,
                },
                {
                  id: 'copy',
                  label: t.viewer.copyText,
                  icon: <Copy className="w-3.5 h-3.5 text-emerald-500" />,
                  onClick: () => setShowTextModal(true),
                },
                {
                  id: 'print',
                  label: language === 'bn' ? 'প্রিন্ট পিডিএফ' : 'Print PDF',
                  icon: <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />,
                  onClick: () => void handlePrintPdf(),
                },
                {
                  id: 'save',
                  label: language === 'bn' ? 'ডিস্কে সেভ করুন' : 'Save Copy As...',
                  icon: <HardDriveDownload className="w-3.5 h-3.5 text-[#2563EB]" />,
                  onClick: () =>
                    void saveBufferToDeviceStorage(doc.pdfBytes, doc.name, 'application/pdf'),
                },
                {
                  id: 'share',
                  label: t.viewer.share,
                  icon: <Share2 className="w-3.5 h-3.5 text-violet-500" />,
                  onClick: () => void handleShare(),
                },
                {
                  id: 'props',
                  label: language === 'bn' ? 'প্রোপার্টিজ...' : 'Properties...',
                  icon: <Info className="w-3.5 h-3.5 text-slate-500" />,
                  onClick: () => window.dispatchEvent(new CustomEvent('pm-open-properties')),
                },
              ].map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={tool.onClick}
                  className="w-full px-2.5 py-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-2 text-left text-[11.5px] font-medium text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <span className="shrink-0">{tool.icon}</span>
                  <span className="truncate">{tool.label}</span>
                </button>
              ))}

              {isExternalSession && onSaveExternalToVault && (
                <button
                  type="button"
                  onClick={() => void onSaveExternalToVault(doc)}
                  className="w-full mt-2 px-2.5 py-2 rounded-[5px] bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-2 text-left text-[11.5px] font-semibold transition-colors"
                >
                  <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t.viewer.saveToVault}</span>
                </button>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Desktop Right-Click Canvas Context Menu */}
      {viewerContextMenu && (
        <>
          <div
            className="fixed inset-0 z-[75]"
            onClick={() => setViewerContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setViewerContextMenu(null);
            }}
          />
          <div
            style={{ left: viewerContextMenu.x, top: viewerContextMenu.y }}
            className="fixed z-[80] w-52 rounded-md bg-white dark:bg-[#1E2430] border border-slate-300 dark:border-[#323B4D] shadow-2xl py-1 text-[12px]"
          >
            <button
              type="button"
              onClick={() => {
                setViewerContextMenu(null);
                setShowTextModal(true);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{t.viewer.copyText}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewerContextMenu(null);
                setTextSelectEnabled((v) => !v);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <TextCursorInput className="w-3.5 h-3.5" />
              <span>{t.viewer.textSelect}</span>
            </button>
            <div className="my-1 border-t border-slate-200 dark:border-[#2C3546]" />
            <button
              type="button"
              onClick={() => {
                setViewerContextMenu(null);
                setScale((s) => Math.min(4.0, Number((s + 0.15).toFixed(2))));
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <ZoomIn className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'জুম ইন' : 'Zoom In'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewerContextMenu(null);
                setScale((s) => Math.max(0.35, Number((s - 0.15).toFixed(2))));
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <ZoomOut className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'জুম আউট' : 'Zoom Out'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewerContextMenu(null);
                handleFitWidth();
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>{t.viewer.fitWidth}</span>
            </button>
            <div className="my-1 border-t border-slate-200 dark:border-[#2C3546]" />
            <button
              type="button"
              onClick={() => {
                setViewerContextMenu(null);
                void handleRotateSave();
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>{t.viewer.rotate}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewerContextMenu(null);
                openCropModal();
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <Crop className="w-3.5 h-3.5" />
              <span>{t.viewer.cropPage}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewerContextMenu(null);
                void handlePrintPdf();
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'প্রিন্ট পিডিএফ' : 'Print PDF'}</span>
            </button>
            <div className="my-1 border-t border-slate-200 dark:border-[#2C3546]" />
            <button
              type="button"
              onClick={() => {
                setViewerContextMenu(null);
                window.dispatchEvent(new CustomEvent('pm-open-properties'));
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <Info className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'ডকুমেন্ট প্রোপার্টিজ...' : 'Document Properties...'}</span>
            </button>
          </div>
        </>
      )}

      {/* Bottom Action & Page Navigation Bar (Mobile < md only) */}
      {!isFullscreen && (
        <footer className="md:hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-3 py-2 pb-safe shrink-0">
          {doc.pageCount > 1 && (
            <div className="flex items-center justify-between gap-3 pb-2 mb-2 border-b border-slate-100 dark:border-slate-800">
              <button
                onClick={() => jumpToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                className="min-h-[40px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <input
                type="range"
                min={1}
                max={doc.pageCount}
                value={currentPage}
                onChange={(e) => jumpToPage(Number(e.target.value))}
                className="flex-1 accent-[#2563EB]"
              />
              <button
                onClick={() => jumpToPage(currentPage + 1)}
                disabled={currentPage >= doc.pageCount}
                className="min-h-[40px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={onOpenEditor}
              className="min-h-[44px] rounded-xl bg-[#2563EB] text-white text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
            >
              <Edit3 className="w-4 h-4" />
              <span>{t.viewer.editMode}</span>
            </button>
            <button
              onClick={onOpenOrganizer}
              className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-[#142B4A] dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
            >
              <Layers className="w-4 h-4" />
              <span>{t.viewer.organize}</span>
            </button>
          </div>
        </footer>
      )}

      {/* Outline & Thumbnail Grid Drawer */}
      {showNavDrawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-sm"
          onClick={() => setShowNavDrawer(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl"
          >
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setNavDrawerTab('thumbs')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    navDrawerTab === 'thumbs'
                      ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {t.viewer.thumbnails}
                </button>
                <button
                  type="button"
                  onClick={() => setNavDrawerTab('outline')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    navDrawerTab === 'outline'
                      ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {t.viewer.outlineTab}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowNavDrawer(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5">
              {navDrawerTab === 'thumbs' ? (
                <div className="grid grid-cols-3 gap-2.5">
                  {Array.from({ length: doc.pageCount }, (_, i) => i + 1).map((pNum) => (
                    <ThumbGridTile
                      key={pNum}
                      pdfBytes={effectivePdfBytes}
                      pageNumber={pNum}
                      isActive={currentPage === pNum}
                      isBookmarked={bookmarks.includes(pNum)}
                      onSelect={(p) => {
                        setShowNavDrawer(false);
                        jumpToPage(p);
                      }}
                    />
                  ))}
                </div>
              ) : outlineEntries.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-10">{t.viewer.noOutline}</p>
              ) : (
                <div className="space-y-1">
                  {outlineEntries.map((item, idx) => (
                    <button
                      key={`${item.title}_${idx}`}
                      type="button"
                      onClick={() => {
                        setShowNavDrawer(false);
                        jumpToPage(item.pageNumber);
                      }}
                      style={{ paddingLeft: `${10 + item.level * 14}px` }}
                      className="w-full py-2 pr-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-left flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                        {item.title}
                      </span>
                      <span className="font-mono-nums text-[11px] text-slate-400 shrink-0">
                        P{item.pageNumber}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile-Friendly Form Field List Modal */}
      {showFormListModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm"
          onClick={() => setShowFormListModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 shadow-2xl max-h-[82vh] flex flex-col space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white">
                {t.viewer.forms}
              </h3>
              <button
                onClick={() => setShowFormListModal(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {uniqueFieldDescriptors.map((field) => {
                const val = formValues[field.name] ?? { value: field.value, checked: field.checked };
                return (
                  <div
                    key={field.name}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1 text-xs"
                  >
                    <label className="font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-between">
                      <span className="truncate">{field.name}</span>
                      <span className="text-[10px] font-mono-nums text-slate-400">
                        P{field.pageNumber}
                      </span>
                    </label>
                    {field.kind === 'checkbox' ? (
                      <label className="flex items-center gap-2 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={Boolean(val.checked)}
                          onChange={(e) =>
                            handleFormValueChange(field.name, {
                              checked: e.target.checked,
                              value: e.target.checked ? 'true' : 'false',
                            })
                          }
                          className="w-4 h-4 accent-[#2563EB]"
                        />
                        <span>
                          {val.checked
                            ? language === 'bn'
                              ? 'টিক দেওয়া'
                              : 'Checked'
                            : language === 'bn'
                            ? 'টিক ছাড়া'
                            : 'Unchecked'}
                        </span>
                      </label>
                    ) : field.kind === 'dropdown' || field.kind === 'radio' ? (
                      <select
                        value={val.value}
                        onChange={(e) => handleFormValueChange(field.name, { value: e.target.value })}
                        className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="">
                          {language === 'bn' ? '-- নির্বাচন করুন --' : '-- Select --'}
                        </option>
                        {(field.options || []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={val.value}
                        onChange={(e) => handleFormValueChange(field.name, { value: e.target.value })}
                        className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    )}
                  </div>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={savingForm}
                onClick={() => void handleSaveFilledForm(false)}
                className="min-h-[44px] rounded-xl bg-emerald-600 text-white text-xs font-semibold"
              >
                {t.viewer.saveForm}
              </button>
              <button
                type="button"
                disabled={savingForm}
                onClick={() => void handleSaveFilledForm(true)}
                className="min-h-[44px] rounded-xl bg-[#142B4A] text-white text-xs font-semibold"
              >
                {t.viewer.saveFormFlat}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Extract & Copy Text Sheet */}
      {showTextModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 shadow-2xl max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white">
                {t.viewer.page} {currentPage}
              </h3>
              <button
                onClick={() => setShowTextModal(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <textarea
              ref={textModalAreaRef}
              readOnly
              value={
                currentPageText ||
                (language === 'bn'
                  ? 'এই পৃষ্ঠায় সিলেক্টযোগ্য টেক্সট পাওয়া যায়নি। OCR ব্যবহার করুন।'
                  : 'No selectable embedded text on this page. Try running OCR.')
              }
              className="flex-1 min-h-[220px] p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-800 dark:text-slate-200 focus:outline-none"
            />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  textModalAreaRef.current?.focus();
                  textModalAreaRef.current?.select();
                }}
                disabled={!currentPageText}
                className="min-h-[46px] rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-slate-800 dark:text-slate-100 text-sm font-semibold"
              >
                {language === 'bn' ? 'সব সিলেক্ট' : 'Select All'}
              </button>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(currentPageText);
                  setCopiedNotice(true);
                  setTimeout(() => setCopiedNotice(false), 1800);
                }}
                disabled={!currentPageText}
                className="min-h-[46px] rounded-xl bg-[#2563EB] disabled:opacity-40 text-white text-sm font-semibold"
              >
                {copiedNotice
                  ? language === 'bn'
                    ? 'কপি হয়েছে'
                    : 'Copied to Clipboard'
                  : t.viewer.copyText}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive PDF Page Crop Modal */}
      {showCropModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => !applyingCrop && setShowCropModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-2xl max-h-[92vh] flex flex-col gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white flex items-center gap-2">
                  <Crop className="w-4 h-4 text-[#06B6D4]" />
                  <span>{t.viewer.cropPage}</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {language === 'bn'
                    ? 'প্রান্ত বা কোণা টেনে অবাঞ্ছিত মার্জিন কেটে নিন'
                    : 'Drag corners or edges to trim unwanted page margins'}
                </p>
              </div>
              <button
                type="button"
                disabled={applyingCrop}
                onClick={() => setShowCropModal(false)}
                aria-label="Close crop modal"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scope & Page Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              {doc.pageCount > 1 ? (
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setCropScope('current')}
                    className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors ${
                      cropScope === 'current'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {language === 'bn' ? `শুধু পৃষ্ঠা ${cropPageNum}` : `Page ${cropPageNum} Only`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCropScope('all')}
                    className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors ${
                      cropScope === 'all'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {language === 'bn' ? `সব পৃষ্ঠা (${doc.pageCount})` : `All Pages (${doc.pageCount})`}
                  </button>
                </div>
              ) : (
                <span className="text-xs font-mono-nums font-semibold text-slate-500">
                  {t.viewer.page} 1 / 1
                </span>
              )}

              {doc.pageCount > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={cropPageNum <= 1}
                    onClick={() => setCropPageNum((p) => Math.max(1, p - 1))}
                    className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-[11px] font-mono-nums font-bold px-1.5">
                    {cropPageNum}/{doc.pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={cropPageNum >= doc.pageCount}
                    onClick={() => setCropPageNum((p) => Math.min(doc.pageCount, p + 1))}
                    className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center disabled:opacity-40"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Interactive Crop Canvas Area */}
            <div className="flex-1 min-h-[240px] bg-slate-950 rounded-2xl p-3 flex items-center justify-center overflow-hidden">
              {cropLoadingPreview || !cropPreviewUrl ? (
                <div className="flex flex-col items-center gap-2 text-slate-400 text-xs py-16">
                  <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
                  <span>{language === 'bn' ? 'পৃষ্ঠা লোড হচ্ছে...' : 'Loading page preview...'}</span>
                </div>
              ) : (
                <div
                  ref={cropStageRef}
                  onPointerMove={handleCropStagePointerMove}
                  onPointerUp={() => {
                    cropDragRef.current = null;
                  }}
                  onPointerCancel={() => {
                    cropDragRef.current = null;
                  }}
                  className="relative inline-block touch-none select-none shadow-2xl rounded overflow-hidden"
                >
                  <img
                    src={cropPreviewUrl}
                    alt={`Crop preview page ${cropPageNum}`}
                    className="block max-h-[46vh] w-auto max-w-full pointer-events-none select-none"
                  />

                  {/* Dimmed outer overlay masks */}
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 bg-black/55"
                    style={{ height: `${cropBox.top * 100}%` }}
                  />
                  <div
                    className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/55"
                    style={{ height: `${(1 - cropBox.bottom) * 100}%` }}
                  />
                  <div
                    className="pointer-events-none absolute left-0 bg-black/55"
                    style={{
                      top: `${cropBox.top * 100}%`,
                      height: `${(cropBox.bottom - cropBox.top) * 100}%`,
                      width: `${cropBox.left * 100}%`,
                    }}
                  />
                  <div
                    className="pointer-events-none absolute right-0 bg-black/55"
                    style={{
                      top: `${cropBox.top * 100}%`,
                      height: `${(cropBox.bottom - cropBox.top) * 100}%`,
                      width: `${(1 - cropBox.right) * 100}%`,
                    }}
                  />

                  {/* Active Draggable Crop Box */}
                  <div
                    onPointerDown={(e) => {
                      if (!cropStageRef.current) return;
                      e.stopPropagation();
                      cropStageRef.current.setPointerCapture?.(e.pointerId);
                      const r = cropStageRef.current.getBoundingClientRect();
                      cropDragRef.current = {
                        handle: 'move',
                        startX: (e.clientX - r.left) / Math.max(1, r.width),
                        startY: (e.clientY - r.top) / Math.max(1, r.height),
                        origBox: { ...cropBox },
                      };
                    }}
                    style={{
                      left: `${cropBox.left * 100}%`,
                      top: `${cropBox.top * 100}%`,
                      width: `${(cropBox.right - cropBox.left) * 100}%`,
                      height: `${(cropBox.bottom - cropBox.top) * 100}%`,
                    }}
                    className="absolute border-2 border-[#06B6D4] cursor-move shadow-[0_0_0_1px_rgba(255,255,255,0.45)]"
                  >
                    {/* Rule of thirds grid */}
                    <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-35">
                      <div className="border-r border-b border-white/60" />
                      <div className="border-r border-b border-white/60" />
                      <div className="border-b border-white/60" />
                      <div className="border-r border-b border-white/60" />
                      <div className="border-r border-b border-white/60" />
                      <div className="border-b border-white/60" />
                      <div className="border-r border-white/60" />
                      <div className="border-r border-white/60" />
                      <div />
                    </div>

                    {/* 4 Corner Handles */}
                    {(
                      [
                        { h: 'tl', cls: '-top-2.5 -left-2.5 cursor-nwse-resize' },
                        { h: 'tr', cls: '-top-2.5 -right-2.5 cursor-nesw-resize' },
                        { h: 'br', cls: '-bottom-2.5 -right-2.5 cursor-nwse-resize' },
                        { h: 'bl', cls: '-bottom-2.5 -left-2.5 cursor-nesw-resize' },
                      ] as const
                    ).map(({ h, cls }) => (
                      <button
                        key={h}
                        type="button"
                        aria-label={`Resize ${h}`}
                        onPointerDown={(e) => {
                          if (!cropStageRef.current) return;
                          e.stopPropagation();
                          cropStageRef.current.setPointerCapture?.(e.pointerId);
                          const r = cropStageRef.current.getBoundingClientRect();
                          cropDragRef.current = {
                            handle: h,
                            startX: (e.clientX - r.left) / Math.max(1, r.width),
                            startY: (e.clientY - r.top) / Math.max(1, r.height),
                            origBox: { ...cropBox },
                          };
                        }}
                        className={`absolute ${cls} w-5 h-5 rounded-full bg-[#2563EB] border-2 border-white shadow-md`}
                      />
                    ))}

                    {/* 4 Edge Midpoint Handles */}
                    {(
                      [
                        { h: 't', cls: '-top-2 left-1/2 -translate-x-1/2 w-8 h-3.5 cursor-ns-resize' },
                        { h: 'b', cls: '-bottom-2 left-1/2 -translate-x-1/2 w-8 h-3.5 cursor-ns-resize' },
                        { h: 'l', cls: 'top-1/2 -left-2 -translate-y-1/2 w-3.5 h-8 cursor-ew-resize' },
                        { h: 'r', cls: 'top-1/2 -right-2 -translate-y-1/2 w-3.5 h-8 cursor-ew-resize' },
                      ] as const
                    ).map(({ h, cls }) => (
                      <button
                        key={h}
                        type="button"
                        aria-label={`Resize edge ${h}`}
                        onPointerDown={(e) => {
                          if (!cropStageRef.current) return;
                          e.stopPropagation();
                          cropStageRef.current.setPointerCapture?.(e.pointerId);
                          const r = cropStageRef.current.getBoundingClientRect();
                          cropDragRef.current = {
                            handle: h,
                            startX: (e.clientX - r.left) / Math.max(1, r.width),
                            startY: (e.clientY - r.top) / Math.max(1, r.height),
                            origBox: { ...cropBox },
                          };
                        }}
                        className={`absolute ${cls} rounded-full bg-[#06B6D4] border-2 border-white shadow`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Quick Crop Helpers + Live Output Percentage */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!cropPreviewUrl}
                  onClick={() => void handleAutoTrimMargins()}
                  className="px-2.5 py-1.5 rounded-xl bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200 dark:border-cyan-800 text-cyan-700 dark:text-cyan-300 font-semibold flex items-center gap-1 disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'অটো মার্জিন' : 'Auto Margins'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCropBox({ left: 0.05, top: 0.05, right: 0.95, bottom: 0.95 })}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold"
                >
                  {language === 'bn' ? '৫% ট্রিম' : 'Trim 5%'}
                </button>
                <button
                  type="button"
                  onClick={() => setCropBox({ left: 0, top: 0, right: 1, bottom: 1 })}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'রিসেট' : 'Reset'}</span>
                </button>
              </div>
              <span className="font-mono-nums text-[11px] text-slate-500">
                {Math.round((cropBox.right - cropBox.left) * 100)}% ×{' '}
                {Math.round((cropBox.bottom - cropBox.top) * 100)}%
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={applyingCrop}
                onClick={() => setShowCropModal(false)}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold"
              >
                {t.files.cancel}
              </button>
              <button
                type="button"
                disabled={applyingCrop || cropLoadingPreview}
                onClick={() => void handleApplyPdfCrop()}
                className="min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-blue-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {applyingCrop ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>{language === 'bn' ? 'ক্রপ সেভ করুন' : 'Apply Crop'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Password-Protected PDF Unlock Prompt */}
      {needsPasswordUnlock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#2563EB]/15 text-[#2563EB] flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white truncate">
                  {language === 'bn' ? 'পাসওয়ার্ড সুরক্ষিত পিডিএফ' : 'Password Protected PDF'}
                </h3>
                <p className="text-xs text-slate-500 truncate">{doc.name}</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {language === 'bn'
                ? 'এই পিডিএফ ফাইলটি দেখার জন্য পাসওয়ার্ড দিন।'
                : 'Enter the PDF open password to view this document.'}
            </p>

            <div className="relative">
              <input
                type={showUnlockPwd ? 'text' : 'password'}
                value={unlockPwdInput}
                autoFocus
                onChange={(e) => {
                  setUnlockPwdInput(e.target.value);
                  if (unlockPwdError) setUnlockPwdError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !unlockingPdf) {
                    void handleUnlockViewerPdf();
                  }
                }}
                placeholder={language === 'bn' ? 'পিডিএফ পাসওয়ার্ড লিখুন...' : 'Enter PDF password...'}
                className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
              <button
                type="button"
                onClick={() => setShowUnlockPwd((v) => !v)}
                aria-label={showUnlockPwd ? 'Hide password' : 'Show password'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500"
              >
                {showUnlockPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {unlockPwdError && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                {unlockPwdError}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={unlockingPdf}
                onClick={handleClose}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold"
              >
                {t.files.cancel}
              </button>
              <button
                type="button"
                disabled={unlockingPdf || !unlockPwdInput}
                onClick={() => void handleUnlockViewerPdf()}
                className="min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                {unlockingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>{language === 'bn' ? 'আনলক ও দেখুন' : 'Unlock & View'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
