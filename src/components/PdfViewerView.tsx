import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowLeft,
  ArrowUpDown,
  Bookmark,
  BookOpen,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Columns2,
  Copy,
  CopyPlus,
  Crop,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileCheck2,
  FilePlus2,
  FileText,
  FolderPlus,
  Hand,
  HardDriveDownload,
  Hash,
  Home,
  Image as ImageIcon,
  Images,
  Info,
  Layers,
  LayoutGrid,
  ListTree,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Moon,
  MoveHorizontal,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  Printer,
  RotateCcw,
  RotateCw,
  Rows3,
  Scan,
  Scissors,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  TextCursorInput,
  Trash2,
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react';
import type {
  ActiveWorkspace,
  AppLanguage,
  DocumentRecord,
  ExtractedTextRun,
  PdfFormFieldDescriptor,
} from '../types';
import { getT } from '../i18n/translations';
import {
  applyBatesNumberingToPdf,
  applyPdfEditsToBytes,
  applyPdfFormFieldValues,
  type BlankPageSizeSpec,
  cancelCanvasRender,
  cloneBuffer,
  cropPdfPages,
  extractDocumentPagesText,
  extractPageTextBoxes,
  extractPdfFormFields,
  extractPdfOutline,
  extractSinglePageText,
  getPdfDocumentInfo,
  getPdfPageDimension,
  insertBlankPagesIntoPdf,
  insertPdfIntoDocument,
  isPdfPasswordError,
  organizePdfPages,
  type PageNumberPosition,
  parsePageSelectionSpec,
  type PdfOutlineEntry,
  remapBookmarksAfterPlan,
  renderPageThumbnail,
  renderPageToCanvas,
  renderPageToDataUrl,
  rotateAllPages,
  splitPdfByMaxSize,
  splitPdfByRanges,
  unlockPasswordProtectedPdf,
} from '../services/pdfEngine';
import { imagesToPdf } from '../services/conversionService';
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
import { ViewerThumbnailPanel } from './ViewerThumbnailPanel';
import { useUiMode } from '../hooks/useUiMode';
import {
  BatesStampModal,
  DeletePagesConfirmModal,
  ExtractPagesModal,
  type InsertModalInitialConfig,
  InsertPageModal,
  MovePagesModal,
  SplitByMbModal,
} from './ViewerPageModals';

interface PdfViewerViewProps {
  doc: DocumentRecord;
  allDocs?: DocumentRecord[];
  language: AppLanguage;
  defaultViewMode: 'continuous' | 'single';
  isExternalSession?: boolean;
  onClose: () => void;
  onUpdateDoc: (updated: DocumentRecord) => Promise<void>;
  onCreateExtractedDoc?: (newDoc: DocumentRecord) => Promise<void>;
  onSaveExternalToVault?: (doc: DocumentRecord) => Promise<void>;
  onOpenFullApp?: () => void;
  onOpenEditor: () => void;
  onOpenOrganizer: () => void;
  onOpenUniversalWorkspace?: (ws: ActiveWorkspace) => Promise<void> | void;
  onOpenAllTools?: () => void;
}

type ReadingMode = 'normal' | 'sepia' | 'night';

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
  allDocs = [],
  language,
  defaultViewMode,
  isExternalSession = false,
  onClose,
  onUpdateDoc,
  onCreateExtractedDoc,
  onSaveExternalToVault,
  onOpenFullApp,
  onOpenEditor,
  onOpenOrganizer,
  onOpenUniversalWorkspace,
  onOpenAllTools,
}) => {
  const t = getT(language);
  const { isDesktopMode, isTabletMode, isMobileMode } = useUiMode();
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

  // AcroForm interactive form filling
  const [formFields, setFormFields] = useState<PdfFormFieldDescriptor[]>([]);
  const [formFillMode, setFormFillMode] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, { value: string; checked: boolean }>>({});
  const [showFormListModal, setShowFormListModal] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const [showLeftRail, setShowLeftRail] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true
  );
  const [showRightPane, setShowRightPane] = useState(false);
  const [rightPaneTab, setRightPaneTab] = useState<'controls' | 'outline' | 'marks'>('controls');
  const [outlineEntries, setOutlineEntries] = useState<PdfOutlineEntry[]>([]);
  const [outlineLoaded, setOutlineLoaded] = useState(false);
  const [loadingOutline, setLoadingOutline] = useState(false);
  const [viewerContextMenu, setViewerContextMenu] = useState<{ x: number; y: number } | null>(null);

  // Left Thumbnail Panel Customization State
  const [selectedThumbPages, setSelectedThumbPages] = useState<number[]>([]);
  const [lastSelectedThumbPage, setLastSelectedThumbPage] = useState<number | null>(null);
  const [thumbBusy, setThumbBusy] = useState(false);
  const [insertModalState, setInsertModalState] = useState<{
    open: boolean;
    config: InsertModalInitialConfig;
  }>({
    open: false,
    config: { mode: 'blank', anchorPage: initialPage, position: 'after' },
  });
  const [extractModalPages, setExtractModalPages] = useState<number[] | null>(null);
  const [moveModalPages, setMoveModalPages] = useState<number[] | null>(null);
  const [deleteConfirmPages, setDeleteConfirmPages] = useState<number[] | null>(null);
  const [showThumbBatesModal, setShowThumbBatesModal] = useState(false);
  const [showThumbSplitMbModal, setShowThumbSplitMbModal] = useState(false);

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

  const thumbRevisionKey = `${doc.id}_${doc.updatedAt}_${doc.pageCount}_${effectivePdfBytes.byteLength}`;

  useEffect(() => {
    setNeedsPasswordUnlock(false);
    setUnlockPwdInput('');
    setUnlockPwdError(null);
    setUnlockedSession((prev) => (prev && prev.docId === doc.id ? prev : null));
    setSelectedThumbPages([]);
    setLastSelectedThumbPage(null);
  }, [doc.id]);

  useEffect(() => {
    setSelectedThumbPages((prev) => prev.filter((p) => p >= 1 && p <= doc.pageCount));
  }, [doc.pageCount]);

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

  useEffect(() => {
    setOutlineEntries([]);
    setOutlineLoaded(false);
  }, [thumbRevisionKey]);

  useEffect(() => {
    if (!showRightPane || rightPaneTab !== 'outline' || outlineLoaded) return;
    let active = true;
    setLoadingOutline(true);
    extractPdfOutline(effectivePdfBytes)
      .then((list) => {
        if (active) {
          setOutlineEntries(list);
          setOutlineLoaded(true);
        }
      })
      .catch(() => {
        if (active) {
          setOutlineEntries([]);
          setOutlineLoaded(true);
        }
      })
      .finally(() => {
        if (active) setLoadingOutline(false);
      });
    return () => {
      active = false;
    };
  }, [showRightPane, rightPaneTab, outlineLoaded, effectivePdfBytes]);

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
        if (!thumbBusy) {
          if (insertModalState.open) {
            e.preventDefault();
            setInsertModalState((s) => ({ ...s, open: false }));
            return;
          }
          if (extractModalPages !== null) {
            e.preventDefault();
            setExtractModalPages(null);
            return;
          }
          if (moveModalPages !== null) {
            e.preventDefault();
            setMoveModalPages(null);
            return;
          }
          if (deleteConfirmPages !== null) {
            e.preventDefault();
            setDeleteConfirmPages(null);
            return;
          }
          if (showThumbBatesModal) {
            e.preventDefault();
            setShowThumbBatesModal(false);
            return;
          }
          if (showThumbSplitMbModal) {
            e.preventDefault();
            setShowThumbSplitMbModal(false);
            return;
          }
        }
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
        if (showTextModal) {
          e.preventDefault();
          setShowTextModal(false);
          return;
        }
        if (showSearch) {
          e.preventDefault();
          setShowSearch(false);
          return;
        }
      }
      if (
        showTextModal ||
        showFormListModal ||
        showCropModal ||
        insertModalState.open ||
        extractModalPages !== null ||
        moveModalPages !== null ||
        deleteConfirmPages !== null ||
        showThumbBatesModal ||
        showThumbSplitMbModal
      )
        return;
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
    showFormListModal,
    showCropModal,
    insertModalState.open,
    extractModalPages,
    moveModalPages,
    deleteConfirmPages,
    showThumbBatesModal,
    showThumbSplitMbModal,
    thumbBusy,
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

  const commitStructuralPdfUpdate = async ({
    nextBytes,
    nextPageCount,
    nextCurrentPage,
    nextBookmarks,
    note,
    nextSelected = [],
    toastMessage,
  }: {
    nextBytes: ArrayBuffer;
    nextPageCount: number;
    nextCurrentPage: number;
    nextBookmarks: number[];
    note: string;
    nextSelected?: number[];
    toastMessage: string;
  }) => {
    const safePage = Math.max(1, Math.min(nextPageCount, nextCurrentPage));
    if (unlockedSession && unlockedSession.docId === doc.id) {
      setUnlockedSession({ docId: doc.id, bytes: cloneBuffer(nextBytes) });
    }
    const thumb = await renderPageThumbnail(nextBytes, 1, 200).catch(
      () => doc.thumbnailDataUrl
    );
    const now = Date.now();
    setPageTexts([]);
    setExtraRotation(0);
    setSelectedThumbPages(nextSelected.filter((p) => p >= 1 && p <= nextPageCount));
    setCurrentPage(safePage);
    setVisiblePages(new Set([1, safePage, Math.min(nextPageCount, safePage + 1)]));

    await onUpdateDoc({
      ...doc,
      origin: 'edited',
      pageCount: nextPageCount,
      lastReadPage: safePage,
      bookmarks: nextBookmarks,
      sizeBytes: nextBytes.byteLength,
      updatedAt: now,
      thumbnailDataUrl: thumb,
      pdfBytes: cloneBuffer(nextBytes),
      basePdfBytes: undefined,
      editorState: undefined,
      versions: [
        {
          id: `ver_${now}`,
          timestamp: now,
          note,
          sizeBytes: nextBytes.byteLength,
          pdfBytes: cloneBuffer(nextBytes),
        },
        ...doc.versions,
      ],
    });

    if (viewMode === 'continuous') {
      requestAnimationFrame(() => {
        pageRefs.current.get(safePage)?.scrollIntoView({ behavior: 'auto', block: 'start' });
      });
    }
    emitAppToast({ message: toastMessage, variant: 'success' });
  };

  const handleThumbToggleSelect = useCallback(
    (pageNumber: number, shiftKey: boolean) => {
      if (
        shiftKey &&
        lastSelectedThumbPage !== null &&
        lastSelectedThumbPage >= 1 &&
        lastSelectedThumbPage <= doc.pageCount
      ) {
        const lo = Math.min(lastSelectedThumbPage, pageNumber);
        const hi = Math.max(lastSelectedThumbPage, pageNumber);
        setSelectedThumbPages((prev) => {
          const set = new Set(prev);
          for (let p = lo; p <= hi; p++) set.add(p);
          return Array.from(set).sort((a, b) => a - b);
        });
        setLastSelectedThumbPage(pageNumber);
        return;
      }
      setSelectedThumbPages((prev) => {
        const exists = prev.includes(pageNumber);
        return exists
          ? prev.filter((p) => p !== pageNumber)
          : [...prev, pageNumber].sort((a, b) => a - b);
      });
      setLastSelectedThumbPage(pageNumber);
    },
    [lastSelectedThumbPage, doc.pageCount]
  );

  const handleThumbSelectPreset = useCallback(
    (preset: 'all' | 'none' | 'current' | 'odd' | 'even') => {
      if (preset === 'none') {
        setSelectedThumbPages([]);
        return;
      }
      if (preset === 'all') {
        setSelectedThumbPages(Array.from({ length: doc.pageCount }, (_, i) => i + 1));
        return;
      }
      if (preset === 'current') {
        setSelectedThumbPages([currentPage]);
        return;
      }
      if (preset === 'odd') {
        setSelectedThumbPages(
          Array.from({ length: doc.pageCount }, (_, i) => i + 1).filter((p) => p % 2 === 1)
        );
        return;
      }
      setSelectedThumbPages(
        Array.from({ length: doc.pageCount }, (_, i) => i + 1).filter((p) => p % 2 === 0)
      );
    },
    [doc.pageCount, currentPage]
  );

  const handleThumbRotatePages = async (pages: number[], angleDelta: 90 | -90 | 180) => {
    const valid = Array.from(new Set(pages))
      .filter((p) => p >= 1 && p <= doc.pageCount)
      .sort((a, b) => a - b);
    if (valid.length === 0 || thumbBusy) return;
    setThumbBusy(true);
    try {
      const nextBytes = await rotateAllPages(effectivePdfBytes, angleDelta, valid);
      await commitStructuralPdfUpdate({
        nextBytes,
        nextPageCount: doc.pageCount,
        nextCurrentPage: currentPage,
        nextBookmarks: doc.bookmarks || [],
        nextSelected: selectedThumbPages,
        note: `Rotated page(s) ${valid.join(', ')} by ${angleDelta}°`,
        toastMessage:
          language === 'bn'
            ? `${valid.length}টি পৃষ্ঠা ঘোরানো হয়েছে।`
            : `Rotated ${valid.length} page(s).`,
      });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to rotate page(s).',
        variant: 'error',
      });
    } finally {
      setThumbBusy(false);
    }
  };

  const handleThumbInsertBlank = async ({
    atIndex,
    count,
    size,
  }: {
    atIndex: number;
    count: number;
    size: BlankPageSizeSpec;
  }) => {
    if (thumbBusy) return;
    setThumbBusy(true);
    try {
      const nextBytes = await insertBlankPagesIntoPdf(effectivePdfBytes, atIndex, count, size);
      const info = await getPdfDocumentInfo(nextBytes);
      const planIndices: Array<number | null> = [];
      for (let i = 0; i < doc.pageCount; i++) {
        if (i === atIndex) {
          for (let k = 0; k < count; k++) planIndices.push(null);
        }
        planIndices.push(i);
      }
      if (atIndex >= doc.pageCount) {
        for (let k = 0; k < count; k++) planIndices.push(null);
      }
      const nextBookmarks = remapBookmarksAfterPlan(doc.bookmarks || [], planIndices);
      setInsertModalState((s) => ({ ...s, open: false }));
      await commitStructuralPdfUpdate({
        nextBytes,
        nextPageCount: info.pageCount,
        nextCurrentPage: Math.min(info.pageCount, atIndex + 1),
        nextBookmarks,
        note: `Inserted ${count} blank page(s) at position ${atIndex + 1}`,
        toastMessage:
          language === 'bn'
            ? `${count}টি খালি পৃষ্ঠা যুক্ত হয়েছে।`
            : `Inserted ${count} blank page(s).`,
      });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to insert blank page(s).',
        variant: 'error',
      });
    } finally {
      setThumbBusy(false);
    }
  };

  const handleThumbInsertPdf = async ({
    atIndex,
    sourceDoc,
    pageRangeSpec,
  }: {
    atIndex: number;
    sourceDoc: DocumentRecord;
    pageRangeSpec: string;
  }) => {
    if (thumbBusy) return;
    setThumbBusy(true);
    try {
      const chosenPages = pageRangeSpec.trim()
        ? parsePageSelectionSpec(pageRangeSpec, sourceDoc.pageCount)
        : undefined;
      if (pageRangeSpec.trim() && (!chosenPages || chosenPages.length === 0)) {
        throw new Error(
          language === 'bn'
            ? 'নির্বাচিত পিডিএফ-এর পৃষ্ঠা নম্বর সঠিক নয়।'
            : 'Invalid page range for selected PDF.'
        );
      }
      const nextBytes = await insertPdfIntoDocument(
        effectivePdfBytes,
        sourceDoc.pdfBytes,
        atIndex,
        chosenPages
      );
      const info = await getPdfDocumentInfo(nextBytes);
      const insertedCount = Math.max(0, info.pageCount - doc.pageCount);
      const planIndices: Array<number | null> = [];
      for (let i = 0; i < doc.pageCount; i++) {
        if (i === atIndex) {
          for (let k = 0; k < insertedCount; k++) planIndices.push(null);
        }
        planIndices.push(i);
      }
      if (atIndex >= doc.pageCount) {
        for (let k = 0; k < insertedCount; k++) planIndices.push(null);
      }
      const nextBookmarks = remapBookmarksAfterPlan(doc.bookmarks || [], planIndices);
      setInsertModalState((s) => ({ ...s, open: false }));
      await commitStructuralPdfUpdate({
        nextBytes,
        nextPageCount: info.pageCount,
        nextCurrentPage: Math.min(info.pageCount, atIndex + 1),
        nextBookmarks,
        note: `Inserted ${insertedCount} page(s) from ${sourceDoc.name}`,
        toastMessage:
          language === 'bn'
            ? `${insertedCount}টি পৃষ্ঠা যুক্ত হয়েছে।`
            : `Inserted ${insertedCount} page(s) from "${sourceDoc.name}".`,
      });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to insert PDF pages.',
        variant: 'error',
      });
    } finally {
      setThumbBusy(false);
    }
  };

  const handleThumbInsertImages = async ({
    atIndex,
    files,
    fitMode,
  }: {
    atIndex: number;
    files: File[];
    fitMode: 'a4-fit' | 'auto';
  }) => {
    if (thumbBusy || files.length === 0) return;
    setThumbBusy(true);
    try {
      const imgPdfBytes = await imagesToPdf(files, {
        fitMode,
        marginPt: fitMode === 'auto' ? 0 : 18,
      });
      const nextBytes = await insertPdfIntoDocument(effectivePdfBytes, imgPdfBytes, atIndex);
      const info = await getPdfDocumentInfo(nextBytes);
      const insertedCount = Math.max(0, info.pageCount - doc.pageCount);
      const planIndices: Array<number | null> = [];
      for (let i = 0; i < doc.pageCount; i++) {
        if (i === atIndex) {
          for (let k = 0; k < insertedCount; k++) planIndices.push(null);
        }
        planIndices.push(i);
      }
      if (atIndex >= doc.pageCount) {
        for (let k = 0; k < insertedCount; k++) planIndices.push(null);
      }
      const nextBookmarks = remapBookmarksAfterPlan(doc.bookmarks || [], planIndices);
      setInsertModalState((s) => ({ ...s, open: false }));
      await commitStructuralPdfUpdate({
        nextBytes,
        nextPageCount: info.pageCount,
        nextCurrentPage: Math.min(info.pageCount, atIndex + 1),
        nextBookmarks,
        note: `Inserted ${insertedCount} image page(s)`,
        toastMessage:
          language === 'bn'
            ? `${insertedCount}টি ছবি পৃষ্ঠা যুক্ত হয়েছে।`
            : `Inserted ${insertedCount} image page(s).`,
      });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to insert image pages.',
        variant: 'error',
      });
    } finally {
      setThumbBusy(false);
    }
  };

  const applyPageOrderPlan = async (
    planSourceIndices0Based: number[],
    nextCurrentPage: number,
    note: string,
    toastMessage: string,
    nextSelected: number[] = []
  ) => {
    const plan = planSourceIndices0Based.map((idx) => ({
      sourcePageIndex: idx,
      rotationDelta: 0,
    }));
    const nextBytes = await organizePdfPages(effectivePdfBytes, plan);
    const nextBookmarks = remapBookmarksAfterPlan(doc.bookmarks || [], planSourceIndices0Based);
    await commitStructuralPdfUpdate({
      nextBytes,
      nextPageCount: plan.length,
      nextCurrentPage,
      nextBookmarks,
      nextSelected,
      note,
      toastMessage,
    });
  };

  const handleThumbRequestDeletePages = (pages: number[]) => {
    const valid = Array.from(new Set(pages))
      .filter((p) => p >= 1 && p <= doc.pageCount)
      .sort((a, b) => a - b);
    if (valid.length === 0) return;
    if (valid.length >= doc.pageCount) {
      emitAppToast({
        message:
          language === 'bn'
            ? 'ডকুমেন্টের সব পৃষ্ঠা একসাথে মুছে ফেলা যাবে না (অন্তত ১টি পৃষ্ঠা থাকতে হবে)।'
            : 'Cannot delete all pages. At least one page must remain.',
        variant: 'error',
      });
      return;
    }
    setDeleteConfirmPages(valid);
  };

  const handleThumbDeleteConfirm = async () => {
    if (!deleteConfirmPages || thumbBusy) return;
    const delSet = new Set(deleteConfirmPages);
    const remaining: number[] = [];
    for (let i = 0; i < doc.pageCount; i++) {
      if (!delSet.has(i + 1)) remaining.push(i);
    }
    if (remaining.length === 0) return;
    setThumbBusy(true);
    try {
      const removedBeforeCurrent = deleteConfirmPages.filter((p) => p < currentPage).length;
      const nextPage = Math.max(1, Math.min(remaining.length, currentPage - removedBeforeCurrent));
      const countDeleted = deleteConfirmPages.length;
      setDeleteConfirmPages(null);
      await applyPageOrderPlan(
        remaining,
        nextPage,
        `Deleted ${countDeleted} page(s)`,
        language === 'bn'
          ? `${countDeleted}টি পৃষ্ঠা মুছে ফেলা হয়েছে।`
          : `Deleted ${countDeleted} page(s).`
      );
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to delete page(s).',
        variant: 'error',
      });
    } finally {
      setThumbBusy(false);
    }
  };

  const handleThumbDuplicatePages = async (pages: number[]) => {
    const dupSet = new Set(pages.filter((p) => p >= 1 && p <= doc.pageCount));
    if (dupSet.size === 0 || thumbBusy) return;
    setThumbBusy(true);
    try {
      const plan: number[] = [];
      let firstDupOutputPage = 1;
      let capturedFirst = false;
      for (let i = 0; i < doc.pageCount; i++) {
        plan.push(i);
        if (dupSet.has(i + 1)) {
          plan.push(i);
          if (!capturedFirst) {
            firstDupOutputPage = plan.length;
            capturedFirst = true;
          }
        }
      }
      await applyPageOrderPlan(
        plan,
        firstDupOutputPage,
        `Duplicated ${dupSet.size} page(s)`,
        language === 'bn'
          ? `${dupSet.size}টি পৃষ্ঠা ডুপ্লিকেট হয়েছে।`
          : `Duplicated ${dupSet.size} page(s).`
      );
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to duplicate page(s).',
        variant: 'error',
      });
    } finally {
      setThumbBusy(false);
    }
  };

  const handleThumbReorderDragDrop = async (
    fromPage: number,
    toPage: number,
    insertAfter: boolean
  ) => {
    if (thumbBusy || fromPage === toPage || doc.pageCount < 2) return;
    setThumbBusy(true);
    try {
      const indices = Array.from({ length: doc.pageCount }, (_, i) => i);
      const fromIdx = fromPage - 1;
      const toIdx = toPage - 1;
      const [moved] = indices.splice(fromIdx, 1);
      const adjustedTarget = indices.indexOf(toIdx);
      const insertPos = insertAfter ? adjustedTarget + 1 : adjustedTarget;
      indices.splice(Math.max(0, insertPos), 0, moved);
      const newMovedPage = indices.indexOf(fromIdx) + 1;
      await applyPageOrderPlan(
        indices,
        newMovedPage,
        `Moved page ${fromPage} to position ${newMovedPage}`,
        language === 'bn'
          ? `পৃষ্ঠা ${fromPage} কে ${newMovedPage}-এ সরানো হয়েছে।`
          : `Moved page ${fromPage} to position ${newMovedPage}.`
      );
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to reorder page.',
        variant: 'error',
      });
    } finally {
      setThumbBusy(false);
    }
  };

  const handleThumbMoveSingle = async (fromPage: number, direction: 'up' | 'down') => {
    const targetPage = direction === 'up' ? fromPage - 1 : fromPage + 1;
    if (targetPage < 1 || targetPage > doc.pageCount || thumbBusy) return;
    await handleThumbReorderDragDrop(fromPage, targetPage, direction === 'down');
  };

  const handleThumbMoveTo = async (targetPage: number, position: 'before' | 'after') => {
    if (!moveModalPages || moveModalPages.length === 0 || thumbBusy) return;
    const movingSet = new Set(moveModalPages.map((p) => p - 1));
    const movingIndices = Array.from(movingSet).sort((a, b) => a - b);
    const remaining = Array.from({ length: doc.pageCount }, (_, i) => i).filter(
      (idx) => !movingSet.has(idx)
    );
    if (remaining.length === 0) {
      setMoveModalPages(null);
      return;
    }
    setThumbBusy(true);
    try {
      const anchorZero = targetPage - 1;
      let insertAt = remaining.indexOf(anchorZero);
      if (insertAt === -1) {
        insertAt = position === 'before' ? 0 : remaining.length;
      } else if (position === 'after') {
        insertAt += 1;
      }
      remaining.splice(insertAt, 0, ...movingIndices);
      const firstMovedPos = remaining.indexOf(movingIndices[0]) + 1;
      setMoveModalPages(null);
      await applyPageOrderPlan(
        remaining,
        firstMovedPos,
        `Moved ${movingIndices.length} page(s)`,
        language === 'bn'
          ? `${movingIndices.length}টি পৃষ্ঠা সরানো হয়েছে।`
          : `Moved ${movingIndices.length} page(s).`
      );
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to move page(s).',
        variant: 'error',
      });
    } finally {
      setThumbBusy(false);
    }
  };

  const handleThumbExtractConfirm = async ({
    pages,
    fileName,
    saveToVault,
    downloadCopy,
    deleteFromSource,
  }: {
    pages: number[];
    fileName: string;
    saveToVault: boolean;
    downloadCopy: boolean;
    deleteFromSource: boolean;
  }) => {
    if (pages.length === 0 || thumbBusy) return;
    setThumbBusy(true);
    try {
      const extractedBytes = await splitPdfByRanges(effectivePdfBytes, pages);
      const safeName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;

      if (saveToVault && onCreateExtractedDoc) {
        const now = Date.now();
        const thumb = await renderPageThumbnail(extractedBytes, 1, 200).catch(() => undefined);
        const extractedDoc: DocumentRecord = {
          id: `doc_ext_${now}_${Math.random().toString(36).slice(2, 6)}`,
          name: safeName,
          origin: 'edited',
          createdAt: now,
          updatedAt: now,
          lastOpenedAt: now,
          sizeBytes: extractedBytes.byteLength,
          pageCount: pages.length,
          isStarred: false,
          isShared: false,
          isTrashed: false,
          folderId: doc.folderId ?? null,
          thumbnailDataUrl: thumb,
          pdfBytes: cloneBuffer(extractedBytes),
          versions: [
            {
              id: `ver_${now}`,
              timestamp: now,
              note: `Extracted ${pages.length} page(s) from ${doc.name}`,
              sizeBytes: extractedBytes.byteLength,
              pdfBytes: cloneBuffer(extractedBytes),
            },
          ],
        };
        await onCreateExtractedDoc(extractedDoc);
      }

      if (downloadCopy) {
        await saveBufferToDeviceStorage(extractedBytes, safeName, 'application/pdf');
      }

      if (deleteFromSource && pages.length < doc.pageCount) {
        const delSet = new Set(pages);
        const remaining: number[] = [];
        for (let i = 0; i < doc.pageCount; i++) {
          if (!delSet.has(i + 1)) remaining.push(i);
        }
        const removedBeforeCurrent = pages.filter((p) => p < currentPage).length;
        const nextPage = Math.max(1, Math.min(remaining.length, currentPage - removedBeforeCurrent));
        await applyPageOrderPlan(
          remaining,
          nextPage,
          `Extracted and removed ${pages.length} page(s)`,
          language === 'bn'
            ? `${pages.length}টি পৃষ্ঠা এক্সট্র্যাক্ট ও মূল ডকুমেন্ট থেকে সরানো হয়েছে।`
            : `Extracted ${pages.length} page(s) and removed from source.`
        );
      } else {
        emitAppToast({
          message:
            language === 'bn'
              ? `${pages.length}টি পৃষ্ঠা "${safeName}" হিসেবে এক্সট্র্যাক্ট হয়েছে।`
              : `Extracted ${pages.length} page(s) to "${safeName}".`,
          variant: 'success',
        });
      }
      setExtractModalPages(null);
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to extract pages.',
        variant: 'error',
      });
    } finally {
      setThumbBusy(false);
    }
  };

  const handleThumbCropPage = (targetPage: number) => {
    setCropPageNum(Math.max(1, Math.min(doc.pageCount, targetPage)));
    setCropBox({ left: 0.04, top: 0.04, right: 0.96, bottom: 0.96 });
    setCropScope('current');
    setShowCropModal(true);
  };

  const handleThumbToggleBookmark = async (targetPage: number) => {
    const existing = doc.bookmarks || [];
    const next = existing.includes(targetPage)
      ? existing.filter((p) => p !== targetPage)
      : [...existing, targetPage].sort((a, b) => a - b);
    await onUpdateDoc({ ...doc, bookmarks: next, updatedAt: Date.now() });
  };

  const handleThumbApplyBates = async (opts: {
    prefix: string;
    suffix: string;
    startNumber: number;
    digits: number;
    position: PageNumberPosition;
  }) => {
    if (thumbBusy) return;
    setThumbBusy(true);
    try {
      const stamped = await applyBatesNumberingToPdf(effectivePdfBytes, {
        prefix: opts.prefix,
        suffix: opts.suffix,
        startNumber: Math.max(0, opts.startNumber),
        digits: Math.max(1, Math.min(10, opts.digits)),
        position: opts.position,
      });
      const info = await getPdfDocumentInfo(stamped);
      setShowThumbBatesModal(false);
      await commitStructuralPdfUpdate({
        nextBytes: stamped,
        nextPageCount: info.pageCount,
        nextCurrentPage: currentPage,
        nextBookmarks: doc.bookmarks || [],
        nextSelected: selectedThumbPages,
        note: `Applied Bates stamp (${opts.prefix}${String(opts.startNumber).padStart(opts.digits, '0')}${opts.suffix})`,
        toastMessage:
          language === 'bn'
            ? `${info.pageCount}টি পৃষ্ঠায় বেটস স্ট্যাম্প যোগ হয়েছে।`
            : `Applied Bates numbering across ${info.pageCount} page(s).`,
      });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to apply Bates numbering.',
        variant: 'error',
      });
    } finally {
      setThumbBusy(false);
    }
  };

  const handleThumbSplitByMb = async ({
    maxMb,
    savePartsToVault,
  }: {
    maxMb: number;
    savePartsToVault: boolean;
  }) => {
    if (thumbBusy) return;
    setThumbBusy(true);
    try {
      const parts = await splitPdfByMaxSize(
        effectivePdfBytes,
        Math.round(Math.max(0.25, maxMb) * 1024 * 1024)
      );
      const base = doc.name.replace(/\.pdf$/i, '') || 'document';
      if (parts.length <= 1) {
        const single = parts[0] || cloneBuffer(effectivePdfBytes);
        await saveBufferToDeviceStorage(single, `${base}_part1.pdf`, 'application/pdf');
        setShowThumbSplitMbModal(false);
        emitAppToast({
          message:
            language === 'bn'
              ? `ফাইলটি ইতিমধ্যেই ${maxMb} MB-এর নিচে রয়েছে।`
              : `Document already fits in 1 file under ${maxMb} MB.`,
          variant: 'info',
        });
        return;
      }

      const zip = new JSZip();
      for (let i = 0; i < parts.length; i++) {
        const partBytes = parts[i];
        const partName = `${base}_part${i + 1}.pdf`;
        zip.file(partName, new Uint8Array(partBytes));
        if (savePartsToVault && onCreateExtractedDoc && i < 8) {
          const info = await getPdfDocumentInfo(partBytes).catch(() => ({ pageCount: 1 }));
          const thumb = await renderPageThumbnail(partBytes, 1, 180).catch(() => undefined);
          const now = Date.now() + i;
          await onCreateExtractedDoc({
            id: `doc_split_${now}`,
            name: partName,
            origin: 'edited',
            createdAt: now,
            updatedAt: now,
            lastOpenedAt: now,
            sizeBytes: partBytes.byteLength,
            pageCount: info.pageCount,
            isStarred: false,
            isShared: false,
            isTrashed: false,
            folderId: doc.folderId ?? null,
            thumbnailDataUrl: thumb,
            pdfBytes: cloneBuffer(partBytes),
            versions: [
              {
                id: `ver_${now}`,
                timestamp: now,
                note: `Split part ${i + 1}/${parts.length} (<= ${maxMb} MB)`,
                sizeBytes: partBytes.byteLength,
                pdfBytes: cloneBuffer(partBytes),
              },
            ],
          });
        }
      }
      const zipBuf = await zip.generateAsync({ type: 'arraybuffer' });
      await saveBufferToDeviceStorage(zipBuf, `${base}_split_${maxMb}MB.zip`, 'application/zip');
      setShowThumbSplitMbModal(false);
      emitAppToast({
        message:
          language === 'bn'
            ? `${parts.length}টি অংশে ভাগ করে ZIP এক্সপোর্ট হয়েছে।`
            : `Split into ${parts.length} parts (<= ${maxMb} MB) and exported ZIP.`,
        variant: 'success',
      });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to split PDF by max size.',
        variant: 'error',
      });
    } finally {
      setThumbBusy(false);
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

  const launchWorkspace = (ws: ActiveWorkspace) => {
    if (onOpenUniversalWorkspace) {
      void onOpenUniversalWorkspace(ws);
    } else {
      onOpenAllTools?.();
    }
  };

  const controlTargetPages =
    selectedThumbPages.length > 0 ? selectedThumbPages : [currentPage];
  const scalePercent = Math.round(scale * 100);
  const presetZoomPercents = [50, 75, 100, 125, 150, 200, 300];
  const isPresetZoom = presetZoomPercents.includes(scalePercent);
  const pageWidthMm = Math.round((defaultPageDims.width * 25.4) / 72);
  const pageHeightMm = Math.round((defaultPageDims.height * 25.4) / 72);
  const ribbonIconBtnCls =
    'h-7 w-7 rounded-[5px] flex items-center justify-center shrink-0 transition-colors disabled:opacity-35';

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
      {/* Slim Document Bar for Tablet & Mobile Modes */}
      {!isFullscreen && !isDesktopMode && (
        <header className="flex items-center justify-between gap-2 px-2.5 h-[40px] bg-white dark:bg-[#141821] border-b border-slate-200 dark:border-[#252D3B] shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={handleClose}
              aria-label="Back"
              className="h-7 px-2 rounded-md hover:bg-slate-100 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 flex items-center gap-1 text-xs font-semibold shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              {isTabletMode && <span>{language === 'bn' ? 'বন্ধ' : 'Close'}</span>}
            </button>
            <h1 className="text-xs sm:text-sm font-bold text-[#142B4A] dark:text-white truncate max-w-[170px] sm:max-w-[320px]">
              {doc.name}
            </h1>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[11px] font-mono-nums text-slate-500 dark:text-slate-400 px-1.5 whitespace-nowrap">
              {pageWidthMm}×{pageHeightMm} mm
            </span>
            <button
              type="button"
              onClick={() => setShowSearch((v) => !v)}
              aria-label="Search in PDF"
              className={`h-7 w-7 flex items-center justify-center rounded-md ${
                showSearch
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowRightPane((v) => !v)}
              aria-label={language === 'bn' ? 'কন্ট্রোল প্যানেল' : 'Control Panel'}
              className={`h-7 w-7 flex items-center justify-center rounded-md ${
                showRightPane
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {/* Standard Universal PDF Viewer & Control Icon Ribbon (Desktop, Tablet, Mobile) */}
      {!isFullscreen && (
        <div
          role="toolbar"
          aria-label={language === 'bn' ? 'ইউনিভার্সাল পিডিএফ কন্ট্রোল রিবন' : 'Universal PDF Viewer Ribbon'}
          className="flex items-center justify-between gap-1 px-2 h-[40px] bg-[#F5F7FA] dark:bg-[#161A23] border-b border-slate-300/80 dark:border-[#252D3B] shrink-0 overflow-x-auto no-scrollbar select-none"
        >
          {/* Left Group: Thumbnail Panel Toggle & Cursor Mode */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowLeftRail((v) => !v)}
              title={language === 'bn' ? 'থাম্বনেইল প্যানেল টগল' : 'Toggle Thumbnail Panel'}
              aria-label="Toggle Thumbnail Panel"
              className={`${ribbonIconBtnCls} ${
                showLeftRail
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <PanelLeft className="w-4 h-4" />
            </button>

            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0" />

            <button
              type="button"
              onClick={() => setTextSelectEnabled(false)}
              title={language === 'bn' ? 'হ্যান্ড প্যান টুল' : 'Hand Pan Tool'}
              aria-label="Hand Pan Tool"
              className={`${ribbonIconBtnCls} ${
                !textSelectEnabled
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTextSelectEnabled(true)}
              title={t.viewer.textSelect}
              aria-label={t.viewer.textSelect}
              className={`${ribbonIconBtnCls} ${
                textSelectEnabled
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <TextCursorInput className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Center Group: Page Navigation, Zoom & Fit, Page Layout, Rotation, Reading Theme */}
          <div className="flex items-center gap-0.5 shrink-0">
            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0" />

            <button
              type="button"
              onClick={() => jumpToPage(1)}
              disabled={currentPage <= 1}
              title={language === 'bn' ? 'প্রথম পৃষ্ঠা' : 'First Page'}
              aria-label="First Page"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => jumpToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              title={language === 'bn' ? 'পূর্ববর্তী পৃষ্ঠা' : 'Previous Page'}
              aria-label="Previous Page"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = parseInt(pageJumpInput, 10);
                if (!Number.isNaN(parsed)) jumpToPage(parsed);
              }}
              className="flex items-center gap-1 px-0.5 text-[11px] font-mono-nums text-slate-600 dark:text-slate-300 shrink-0"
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
                aria-label="Current page number"
                className="w-10 h-[26px] px-1 text-center rounded-[4px] bg-white dark:bg-[#10141C] text-slate-800 dark:text-slate-100 border border-slate-300/80 dark:border-[#2C3546] focus:outline-none focus:border-[#2563EB]"
              />
              <span className="whitespace-nowrap">/ {doc.pageCount}</span>
            </form>

            <button
              type="button"
              onClick={() => jumpToPage(currentPage + 1)}
              disabled={currentPage >= doc.pageCount}
              title={language === 'bn' ? 'পরবর্তী পৃষ্ঠা' : 'Next Page'}
              aria-label="Next Page"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => jumpToPage(doc.pageCount)}
              disabled={currentPage >= doc.pageCount}
              title={language === 'bn' ? 'শেষ পৃষ্ঠা' : 'Last Page'}
              aria-label="Last Page"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0" />

            <button
              type="button"
              onClick={() => setScale((s) => Math.max(0.35, Number((s - 0.15).toFixed(2))))}
              title={language === 'bn' ? 'জুম আউট (Ctrl+-)' : 'Zoom Out (Ctrl+-)'}
              aria-label="Zoom Out"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>

            <select
              value={String(scalePercent)}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'fit-width') {
                  handleFitWidth();
                } else if (v === 'fit-page') {
                  handleFitPage();
                } else {
                  const n = Number(v);
                  if (!Number.isNaN(n) && n >= 35 && n <= 400) {
                    setScale(Number((n / 100).toFixed(2)));
                  }
                }
              }}
              aria-label={language === 'bn' ? 'জুম শতাংশ' : 'Zoom Percentage'}
              title={language === 'bn' ? 'জুম স্তর নির্বাচন' : 'Select Zoom Level'}
              className="h-[26px] px-1.5 rounded-[4px] bg-white dark:bg-[#10141C] border border-slate-300/80 dark:border-[#2C3546] text-[11px] font-mono-nums font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#2563EB] cursor-pointer shrink-0"
            >
              {!isPresetZoom && <option value={String(scalePercent)}>{scalePercent}%</option>}
              {presetZoomPercents.map((pct) => (
                <option key={pct} value={String(pct)}>
                  {pct}%
                </option>
              ))}
              <option value="fit-width">{t.viewer.fitWidth}</option>
              <option value="fit-page">{t.viewer.fitPage}</option>
            </select>

            <button
              type="button"
              onClick={() => setScale((s) => Math.min(4.0, Number((s + 0.15).toFixed(2))))}
              title={language === 'bn' ? 'জুম ইন (Ctrl+=)' : 'Zoom In (Ctrl+=)'}
              aria-label="Zoom In"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleFitWidth}
              title={t.viewer.fitWidth}
              aria-label={t.viewer.fitWidth}
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <MoveHorizontal className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFitPage}
              title={t.viewer.fitPage}
              aria-label={t.viewer.fitPage}
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Scan className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0" />

            <button
              type="button"
              onClick={() => setViewMode('continuous')}
              title={t.viewer.continuous}
              aria-label={t.viewer.continuous}
              className={`${ribbonIconBtnCls} ${
                viewMode === 'continuous'
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <Rows3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('single')}
              title={t.viewer.single}
              aria-label={t.viewer.single}
              className={`${ribbonIconBtnCls} ${
                viewMode === 'single'
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <Square className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('double')}
              title={language === 'bn' ? '২-পৃষ্ঠা স্প্রেড' : '2-Page Spread'}
              aria-label="2-Page Spread"
              className={`${ribbonIconBtnCls} ${
                viewMode === 'double'
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0" />

            <button
              type="button"
              disabled={thumbBusy}
              onClick={() => void handleThumbRotatePages(controlTargetPages, -90)}
              title={language === 'bn' ? 'বামে ৯০° ঘোরান' : 'Rotate Left 90°'}
              aria-label="Rotate Left 90°"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={thumbBusy}
              onClick={() => void handleThumbRotatePages(controlTargetPages, 90)}
              title={language === 'bn' ? 'ডানে ৯০° ঘোরান' : 'Rotate Right 90°'}
              aria-label="Rotate Right 90°"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={openCropModal}
              title={t.viewer.cropPage}
              aria-label={t.viewer.cropPage}
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Crop className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={cycleReadingMode}
              title={
                readingMode === 'night'
                  ? t.viewer.nightMode
                  : readingMode === 'sepia'
                  ? t.viewer.sepiaMode
                  : t.viewer.normalMode
              }
              aria-label="Cycle Reading Mode"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              {readingMode === 'night' ? (
                <Moon className="w-3.5 h-3.5 text-cyan-400" />
              ) : readingMode === 'sepia' ? (
                <BookOpen className="w-3.5 h-3.5 text-amber-600" />
              ) : (
                <Sun className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {/* Right Group: Document Actions, Viewer Studio Launchers, & Right Control Panel Toggle */}
          <div className="flex items-center gap-0.5 shrink-0">
            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0" />

            <button
              type="button"
              onClick={() => setShowSearch((v) => !v)}
              title={language === 'bn' ? 'খুঁজুন (Ctrl+F)' : 'Find in PDF (Ctrl+F)'}
              aria-label="Find in PDF"
              className={`${ribbonIconBtnCls} ${
                showSearch
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void toggleBookmark()}
              title={t.viewer.bookmark}
              aria-label={t.viewer.bookmark}
              className={`${ribbonIconBtnCls} ${
                isCurrentBookmarked
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${isCurrentBookmarked ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setShowTextModal(true)}
              title={t.viewer.copyText}
              aria-label={t.viewer.copyText}
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0" />

            <button
              type="button"
              disabled={printingPdf}
              onClick={() => void handlePrintPdf()}
              title={language === 'bn' ? 'প্রিন্ট (Ctrl+P)' : 'Print PDF (Ctrl+P)'}
              aria-label="Print PDF"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              {printingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => void saveBufferToDeviceStorage(doc.pdfBytes, doc.name, 'application/pdf')}
              title={language === 'bn' ? 'ডাউনলোড / সেভ কপি' : 'Download / Save Copy'}
              aria-label="Download PDF"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              title={t.viewer.share}
              aria-label={t.viewer.share}
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0" />

            <button
              type="button"
              onClick={onOpenEditor}
              title={t.viewer.editMode}
              aria-label={t.viewer.editMode}
              className={`${ribbonIconBtnCls} text-[#2563EB] dark:text-cyan-400 hover:bg-[#2563EB]/12`}
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenOrganizer}
              title={t.viewer.organize}
              aria-label={t.viewer.organize}
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Layers className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('pm-open-properties'))}
              title={language === 'bn' ? 'ডকুমেন্ট প্রোপার্টিজ' : 'Document Properties'}
              aria-label="Document Properties"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Info className="w-3.5 h-3.5" />
            </button>

            {formFields.length > 0 && (
              <button
                type="button"
                onClick={() => setFormFillMode((v) => !v)}
                title={`${t.viewer.forms} (${uniqueFieldDescriptors.length})`}
                aria-label={t.viewer.forms}
                className={`${ribbonIconBtnCls} ${
                  formFillMode
                    ? 'bg-emerald-600 text-white'
                    : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
              </button>
            )}

            {isExternalSession && onSaveExternalToVault && (
              <button
                type="button"
                onClick={() => void onSaveExternalToVault(doc)}
                title={t.viewer.saveToVault}
                aria-label={t.viewer.saveToVault}
                className={`${ribbonIconBtnCls} text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15`}
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            )}

            {isExternalSession && onOpenFullApp && (
              <button
                type="button"
                onClick={onOpenFullApp}
                title={t.viewer.openFullApp}
                aria-label={t.viewer.openFullApp}
                className={`${ribbonIconBtnCls} text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/15`}
              >
                <Home className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsFullscreen(true)}
              title={language === 'bn' ? 'পূর্ণ স্ক্রিন' : 'Fullscreen'}
              aria-label="Fullscreen"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0" />

            <button
              type="button"
              onClick={() => setShowRightPane((v) => !v)}
              title={language === 'bn' ? 'কন্ট্রোল প্যানেল টগল' : 'Toggle Control Panel'}
              aria-label="Toggle Control Panel"
              className={`${ribbonIconBtnCls} ${
                showRightPane
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <PanelRight className="w-4 h-4" />
            </button>
          </div>
        </div>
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

      {/* Search Bar */}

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
        {/* Collapsible Left Thumbnail Rail (ON = single-column Thumbnail strip, OFF = left Thumbnail icon) */}
        {!isFullscreen &&
          (showLeftRail ? (
            <aside className="flex w-[148px] sm:w-[168px] shrink-0 flex-col bg-[#F5F7FA] dark:bg-[#141821] border-r border-slate-300/80 dark:border-[#252D3B] select-none">
              <div className="px-2.5 py-2 border-b border-slate-200 dark:border-[#252D3B] flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Images className="w-3.5 h-3.5 text-[#2563EB] dark:text-cyan-400 shrink-0" />
                  <span className="text-[12px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {language === 'bn' ? 'থাম্বনেইল' : 'Thumbnail'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLeftRail(false)}
                  title={language === 'bn' ? 'থাম্বনেইল বন্ধ করুন' : 'Hide Thumbnail'}
                  aria-label="Hide Thumbnail"
                  className="h-6 w-6 flex items-center justify-center rounded-[4px] text-slate-500 dark:text-slate-400 hover:bg-slate-200/80 dark:hover:bg-white/10 shrink-0"
                >
                  <PanelLeftClose className="w-3.5 h-3.5" />
                </button>
              </div>

              <ViewerThumbnailPanel
                pdfBytes={effectivePdfBytes}
                revisionKey={thumbRevisionKey}
                pageCount={doc.pageCount}
                currentPage={currentPage}
                bookmarks={bookmarks}
                selectedPages={selectedThumbPages}
                selectionMode={false}
                busy={thumbBusy}
                language={language}
                onJumpToPage={(p) => jumpToPage(p)}
                onTogglePageSelected={handleThumbToggleSelect}
                onSelectPreset={handleThumbSelectPreset}
                onOpenInsertModal={(mode, anchorPage, position) =>
                  setInsertModalState({ open: true, config: { mode, anchorPage, position } })
                }
                onRotatePages={(pages, angleDelta) => void handleThumbRotatePages(pages, angleDelta)}
                onRequestDeletePages={handleThumbRequestDeletePages}
                onOpenExtractModal={(pages) => setExtractModalPages(pages)}
                onDuplicatePages={(pages) => void handleThumbDuplicatePages(pages)}
                onReorderDragDrop={(fromPage, toPage, insertAfter) =>
                  void handleThumbReorderDragDrop(fromPage, toPage, insertAfter)
                }
                onMoveSinglePage={(fromPage, dir) => void handleThumbMoveSingle(fromPage, dir)}
                onOpenMoveToModal={(pages) => setMoveModalPages(pages)}
                onCropPage={handleThumbCropPage}
                onToggleBookmarkPage={(p) => void handleThumbToggleBookmark(p)}
                onOpenBatesModal={() => setShowThumbBatesModal(true)}
                onOpenSplitByMbModal={() => setShowThumbSplitMbModal(true)}
              />
            </aside>
          ) : (
            <aside className="flex w-[40px] shrink-0 flex-col items-center py-2.5 bg-[#F5F7FA] dark:bg-[#141821] border-r border-slate-300/80 dark:border-[#252D3B] select-none">
              <button
                type="button"
                onClick={() => setShowLeftRail(true)}
                title={language === 'bn' ? 'থাম্বনেইল চালু করুন' : 'Show Thumbnail'}
                aria-label="Show Thumbnail"
                className="w-8 h-8 flex items-center justify-center rounded-md bg-white dark:bg-[#1D2432] border border-slate-200 dark:border-[#2E3749] text-[#2563EB] dark:text-cyan-400 hover:bg-[#2563EB]/10 dark:hover:bg-cyan-500/15 shadow-xs transition-colors"
              >
                <Images className="w-4 h-4" />
              </button>
            </aside>
          ))}

        {/* PDF Canvas Viewport */}
        <div
          ref={(el) => {
            containerRef.current = el;
            setScrollRootEl(el);
          }}
          onContextMenu={(e) => {
            if (!isMobileMode) {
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

        {/* Collapsible Right Control Panel (Controls / Outline / Marks across Desktop, Tablet, and Mobile) */}
        {!isFullscreen && showRightPane && (
          <>
            <div
              onClick={() => setShowRightPane(false)}
              className="fixed inset-0 z-40 bg-black/40 sm:hidden"
            />
            <aside className="fixed inset-y-0 right-0 z-50 w-[260px] sm:static sm:z-auto sm:w-[244px] shrink-0 flex flex-col bg-[#F5F7FA] dark:bg-[#141821] border-l border-slate-300/80 dark:border-[#252D3B] select-none shadow-2xl sm:shadow-none">
              <div className="px-2 py-1.5 border-b border-slate-200 dark:border-[#252D3B] flex items-center justify-between gap-1">
                <div className="flex items-center gap-0.5 bg-slate-200/70 dark:bg-[#1B212E] p-0.5 rounded-md flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setRightPaneTab('controls')}
                    className={`flex-1 h-6 px-1.5 rounded-[4px] text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                      rightPaneTab === 'controls'
                        ? 'bg-white dark:bg-[#262F40] text-[#2563EB] dark:text-cyan-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3 shrink-0" />
                    <span className="truncate">{language === 'bn' ? 'কন্ট্রোল' : 'Controls'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPaneTab('outline')}
                    className={`flex-1 h-6 px-1.5 rounded-[4px] text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                      rightPaneTab === 'outline'
                        ? 'bg-white dark:bg-[#262F40] text-[#2563EB] dark:text-cyan-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <ListTree className="w-3 h-3 shrink-0" />
                    <span className="truncate">{language === 'bn' ? 'সূচিপত্র' : 'Outline'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPaneTab('marks')}
                    className={`flex-1 h-6 px-1.5 rounded-[4px] text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                      rightPaneTab === 'marks'
                        ? 'bg-white dark:bg-[#262F40] text-[#2563EB] dark:text-cyan-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Bookmark className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {language === 'bn' ? `চিহ্ন (${bookmarks.length})` : `Marks (${bookmarks.length})`}
                    </span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRightPane(false)}
                  aria-label="Hide control panel"
                  className="w-6 h-6 rounded-[4px] hover:bg-slate-200 dark:hover:bg-white/10 flex items-center justify-center text-slate-500 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {rightPaneTab === 'controls' ? (
                <div className="p-2.5 space-y-3 overflow-y-auto flex-1">
                  {/* View & Display Controls */}
                  <section className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <span>{language === 'bn' ? 'ভিউ ও জুম' : 'View & Zoom'}</span>
                      <span className="font-mono-nums text-[#2563EB] dark:text-cyan-400">
                        {scalePercent}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={35}
                      max={300}
                      step={5}
                      value={Math.max(35, Math.min(300, scalePercent))}
                      onChange={(e) => setScale(Number((Number(e.target.value) / 100).toFixed(2)))}
                      aria-label="Control panel zoom slider"
                      className="w-full h-1.5 accent-[#2563EB] cursor-pointer"
                    />
                    <div className="grid grid-cols-4 gap-1">
                      <button
                        type="button"
                        onClick={() => setTextSelectEnabled(false)}
                        title={language === 'bn' ? 'হ্যান্ড টুল' : 'Hand Pan'}
                        className={`h-8 rounded-[5px] border flex items-center justify-center transition-colors ${
                          !textSelectEnabled
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-white dark:bg-[#1B202B] border-slate-200/80 dark:border-[#293141] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232A38]'
                        }`}
                      >
                        <Hand className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setTextSelectEnabled(true)}
                        title={t.viewer.textSelect}
                        className={`h-8 rounded-[5px] border flex items-center justify-center transition-colors ${
                          textSelectEnabled
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-white dark:bg-[#1B202B] border-slate-200/80 dark:border-[#293141] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232A38]'
                        }`}
                      >
                        <TextCursorInput className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleFitWidth}
                        title={t.viewer.fitWidth}
                        className="h-8 rounded-[5px] border bg-white dark:bg-[#1B202B] border-slate-200/80 dark:border-[#293141] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232A38] flex items-center justify-center"
                      >
                        <MoveHorizontal className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleFitPage}
                        title={t.viewer.fitPage}
                        className="h-8 rounded-[5px] border bg-white dark:bg-[#1B202B] border-slate-200/80 dark:border-[#293141] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232A38] flex items-center justify-center"
                      >
                        <Scan className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('continuous')}
                        title={t.viewer.continuous}
                        className={`h-8 rounded-[5px] border flex items-center justify-center transition-colors ${
                          viewMode === 'continuous'
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-white dark:bg-[#1B202B] border-slate-200/80 dark:border-[#293141] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232A38]'
                        }`}
                      >
                        <Rows3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('single')}
                        title={t.viewer.single}
                        className={`h-8 rounded-[5px] border flex items-center justify-center transition-colors ${
                          viewMode === 'single'
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-white dark:bg-[#1B202B] border-slate-200/80 dark:border-[#293141] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232A38]'
                        }`}
                      >
                        <Square className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('double')}
                        title={language === 'bn' ? '২-পৃষ্ঠা স্প্রেড' : '2-Page Spread'}
                        className={`h-8 rounded-[5px] border flex items-center justify-center transition-colors ${
                          viewMode === 'double'
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-white dark:bg-[#1B202B] border-slate-200/80 dark:border-[#293141] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232A38]'
                        }`}
                      >
                        <Columns2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={cycleReadingMode}
                        title={
                          readingMode === 'night'
                            ? t.viewer.nightMode
                            : readingMode === 'sepia'
                            ? t.viewer.sepiaMode
                            : t.viewer.normalMode
                        }
                        className="h-8 rounded-[5px] border bg-white dark:bg-[#1B202B] border-slate-200/80 dark:border-[#293141] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232A38] flex items-center justify-center"
                      >
                        {readingMode === 'night' ? (
                          <Moon className="w-3.5 h-3.5 text-cyan-400" />
                        ) : readingMode === 'sepia' ? (
                          <BookOpen className="w-3.5 h-3.5 text-amber-600" />
                        ) : (
                          <Sun className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </section>

                  {/* Page Control Tools */}
                  <section className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-[#252D3B]">
                    <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <span>{language === 'bn' ? 'পৃষ্ঠা কন্ট্রোল' : 'Page Controls'}</span>
                      <span className="font-mono-nums text-[10px] text-slate-500 dark:text-slate-400">
                        {selectedThumbPages.length > 0
                          ? `${selectedThumbPages.length} sel`
                          : `P${currentPage}`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        disabled={thumbBusy}
                        onClick={() => void handleThumbRotatePages(controlTargetPages, -90)}
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 disabled:opacity-45"
                      >
                        <RotateCcw className="w-3 h-3 text-amber-500 shrink-0" />
                        <span className="truncate">{language === 'bn' ? 'বামে -৯০°' : 'Rot -90°'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={thumbBusy}
                        onClick={() => void handleThumbRotatePages(controlTargetPages, 90)}
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 disabled:opacity-45"
                      >
                        <RotateCw className="w-3 h-3 text-amber-500 shrink-0" />
                        <span className="truncate">{language === 'bn' ? 'ডানে +৯০°' : 'Rot +90°'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleThumbCropPage(controlTargetPages[0])}
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                      >
                        <Crop className="w-3 h-3 text-cyan-500 shrink-0" />
                        <span className="truncate">{language === 'bn' ? 'ক্রপ' : 'Crop'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={thumbBusy}
                        onClick={() => void handleThumbDuplicatePages(controlTargetPages)}
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 disabled:opacity-45"
                      >
                        <CopyPlus className="w-3 h-3 text-emerald-500 shrink-0" />
                        <span className="truncate">{language === 'bn' ? 'ডুপ্লিকেট' : 'Duplicate'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={thumbBusy}
                        onClick={() => setExtractModalPages(controlTargetPages)}
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 disabled:opacity-45"
                      >
                        <Scissors className="w-3 h-3 text-indigo-500 shrink-0" />
                        <span className="truncate">{language === 'bn' ? 'এক্সট্র্যাক্ট' : 'Extract'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={thumbBusy || doc.pageCount < 2}
                        onClick={() => setMoveModalPages(controlTargetPages)}
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 disabled:opacity-45"
                      >
                        <ArrowUpDown className="w-3 h-3 text-sky-500 shrink-0" />
                        <span className="truncate">{language === 'bn' ? 'মুভ' : 'Move'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={thumbBusy}
                        onClick={() =>
                          setInsertModalState({
                            open: true,
                            config: { mode: 'blank', anchorPage: currentPage, position: 'after' },
                          })
                        }
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 disabled:opacity-45"
                      >
                        <FilePlus2 className="w-3 h-3 text-[#2563EB] shrink-0" />
                        <span className="truncate">{language === 'bn' ? 'খালি পেজ' : 'Blank Page'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={thumbBusy}
                        onClick={() =>
                          setInsertModalState({
                            open: true,
                            config: { mode: 'pdf', anchorPage: currentPage, position: 'after' },
                          })
                        }
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 disabled:opacity-45"
                      >
                        <FileText className="w-3 h-3 text-[#2563EB] shrink-0" />
                        <span className="truncate">{language === 'bn' ? 'পিডিএফ যুক্ত' : 'Insert PDF'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={thumbBusy}
                        onClick={() =>
                          setInsertModalState({
                            open: true,
                            config: { mode: 'image', anchorPage: currentPage, position: 'after' },
                          })
                        }
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 disabled:opacity-45"
                      >
                        <ImageIcon className="w-3 h-3 text-purple-500 shrink-0" />
                        <span className="truncate">{language === 'bn' ? 'ছবি যুক্ত' : 'Insert Img'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={thumbBusy || doc.pageCount <= 1}
                        onClick={() => handleThumbRequestDeletePages(controlTargetPages)}
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-slate-200/80 dark:border-[#293141] flex items-center gap-1.5 text-[11px] font-medium text-rose-600 dark:text-rose-400 disabled:opacity-45"
                      >
                        <Trash2 className="w-3 h-3 shrink-0" />
                        <span className="truncate">{language === 'bn' ? 'মুছুন' : 'Delete'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowThumbBatesModal(true)}
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                      >
                        <Hash className="w-3 h-3 text-violet-500 shrink-0" />
                        <span className="truncate">{language === 'bn' ? 'বেটস' : 'Bates'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowThumbSplitMbModal(true)}
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                      >
                        <Scissors className="w-3 h-3 text-rose-500 shrink-0" />
                        <span className="truncate">{language === 'bn' ? 'MB বিভক্ত' : 'Split MB'}</span>
                      </button>
                    </div>
                  </section>

                  {/* Document Actions & Properties */}
                  <section className="space-y-1 pt-2 border-t border-slate-200 dark:border-[#252D3B]">
                    <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 pb-0.5">
                      <span>{language === 'bn' ? 'ডকুমেন্ট কন্ট্রোল' : 'Document Controls'}</span>
                      <span className="font-mono-nums text-[10px]">
                        {pageWidthMm}×{pageHeightMm}
                      </span>
                    </div>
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
                        label: language === 'bn' ? 'ডকুমেন্ট প্রোপার্টিজ...' : 'Document Properties...',
                        icon: <Info className="w-3.5 h-3.5 text-slate-500" />,
                        onClick: () => window.dispatchEvent(new CustomEvent('pm-open-properties')),
                      },
                    ].map((tool) => (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={tool.onClick}
                        className="w-full h-8 px-2.5 rounded-[5px] bg-white dark:bg-[#1B202B] hover:bg-slate-100 dark:hover:bg-[#232A38] border border-slate-200/80 dark:border-[#293141] flex items-center gap-2 text-left text-[11.5px] font-medium text-slate-700 dark:text-slate-200 transition-colors"
                      >
                        <span className="shrink-0">{tool.icon}</span>
                        <span className="truncate">{tool.label}</span>
                      </button>
                    ))}

                    {(onOpenAllTools || onOpenUniversalWorkspace) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenAllTools) {
                            onOpenAllTools();
                          } else {
                            launchWorkspace({ type: 'ocr', docId: doc.id });
                          }
                        }}
                        className="w-full h-8 mt-1 px-2.5 rounded-[5px] bg-[#2563EB]/10 hover:bg-[#2563EB]/20 border border-[#2563EB]/25 flex items-center gap-2 text-left text-[11.5px] font-semibold text-[#2563EB] dark:text-cyan-400 transition-colors"
                      >
                        <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {language === 'bn' ? 'সকল পিডিএফ টুলস' : 'All PDF Tools'}
                        </span>
                      </button>
                    )}

                    {isExternalSession && onSaveExternalToVault && (
                      <button
                        type="button"
                        onClick={() => void onSaveExternalToVault(doc)}
                        className="w-full h-8 mt-1 px-2.5 rounded-[5px] bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-2 text-left text-[11.5px] font-semibold transition-colors"
                      >
                        <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{t.viewer.saveToVault}</span>
                      </button>
                    )}
                  </section>
                </div>
              ) : rightPaneTab === 'outline' ? (
                <div className="p-2 overflow-y-auto flex-1 space-y-1">
                  {loadingOutline ? (
                    <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
                      <span>{language === 'bn' ? 'সূচিপত্র লোড হচ্ছে...' : 'Loading outline...'}</span>
                    </div>
                  ) : outlineEntries.length === 0 ? (
                    <p className="py-8 px-2 text-center text-xs text-slate-500 dark:text-slate-400">
                      {language === 'bn'
                        ? 'এই পিডিএফ-এ কোনো সূচিপত্র (Outline) যুক্ত নেই।'
                        : 'No embedded outline in this PDF.'}
                    </p>
                  ) : (
                    outlineEntries.map((entry, idx) => (
                      <button
                        key={`${entry.pageNumber}_${idx}`}
                        type="button"
                        onClick={() => jumpToPage(entry.pageNumber)}
                        style={{ paddingLeft: `${8 + Math.min(entry.level, 4) * 12}px` }}
                        className={`w-full pr-2 py-1.5 rounded-[5px] text-left text-[11.5px] flex items-center justify-between gap-2 transition-colors ${
                          currentPage === entry.pageNumber
                            ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400 font-semibold'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/10'
                        }`}
                      >
                        <span className="truncate">{entry.title}</span>
                        <span className="font-mono-nums text-[10px] text-slate-400 shrink-0">
                          {entry.pageNumber}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : (
                <div className="p-2.5 overflow-y-auto flex-1 space-y-2">
                  <button
                    type="button"
                    onClick={() => void toggleBookmark()}
                    className={`w-full h-8 px-2.5 rounded-[5px] border flex items-center justify-center gap-1.5 text-[11.5px] font-semibold transition-colors ${
                      isCurrentBookmarked
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-[#1B202B] border-slate-200/80 dark:border-[#293141] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232A38]'
                    }`}
                  >
                    <Bookmark className={`w-3.5 h-3.5 ${isCurrentBookmarked ? 'fill-current' : ''}`} />
                    <span>
                      {isCurrentBookmarked
                        ? language === 'bn'
                          ? `পৃষ্ঠা ${currentPage} বুকমার্ক সরান`
                          : `Remove Page ${currentPage} Mark`
                        : language === 'bn'
                        ? `পৃষ্ঠা ${currentPage} বুকমার্ক করুন`
                        : `Bookmark Page ${currentPage}`}
                    </span>
                  </button>

                  {bookmarks.length === 0 ? (
                    <p className="py-6 px-2 text-center text-xs text-slate-500 dark:text-slate-400">
                      {language === 'bn'
                        ? 'এখনো কোনো পৃষ্ঠা বুকমার্ক করা হয়নি।'
                        : 'No bookmarked pages yet.'}
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {bookmarks.map((bp) => (
                        <div
                          key={bp}
                          className={`h-8 px-2 rounded-[5px] border flex items-center justify-between gap-2 text-[11.5px] ${
                            currentPage === bp
                              ? 'bg-[#2563EB]/15 border-[#2563EB]/30 text-[#2563EB] dark:text-cyan-400 font-semibold'
                              : 'bg-white dark:bg-[#1B202B] border-slate-200/80 dark:border-[#293141] text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => jumpToPage(bp)}
                            className="flex-1 text-left font-mono-nums flex items-center gap-1.5 truncate"
                          >
                            <Bookmark className="w-3 h-3 fill-current shrink-0" />
                            <span>
                              {language === 'bn' ? `পৃষ্ঠা ${bp}` : `Page ${bp}`}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleThumbToggleBookmark(bp)}
                            aria-label={`Remove bookmark page ${bp}`}
                            className="w-5 h-5 rounded hover:bg-slate-200 dark:hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-rose-500"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </aside>
          </>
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

      {/* Compact Bottom Page & View Bar (Mobile Mode only) */}
      {!isFullscreen && isMobileMode && (
        <footer className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-3 py-2 pb-safe shrink-0 space-y-1.5">
          {doc.pageCount > 1 && (
            <div className="flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => jumpToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                aria-label="Previous page"
                className="min-h-[36px] min-w-[40px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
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
                type="button"
                onClick={() => jumpToPage(currentPage + 1)}
                disabled={currentPage >= doc.pageCount}
                aria-label="Next page"
                className="min-h-[36px] min-w-[40px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center bg-slate-100 dark:bg-[#1D232E] border border-slate-200/80 dark:border-[#2C3546] rounded-lg p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('continuous')}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap ${
                  viewMode === 'continuous'
                    ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                {t.viewer.continuous}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('single')}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap ${
                  viewMode === 'single'
                    ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                {t.viewer.single}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('double')}
                title={language === 'bn' ? '২-পৃষ্ঠা স্প্রেড' : '2-Page Spread'}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap flex items-center gap-1 ${
                  viewMode === 'double'
                    ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setScale((s) => Math.max(0.35, Number((s - 0.15).toFixed(2))))}
                aria-label="Zoom out"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="w-10 text-center font-mono-nums text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setScale((s) => Math.min(4.0, Number((s + 0.15).toFixed(2))))}
                aria-label="Zoom in"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </footer>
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

      {/* Thumbnail Page Customization Modals */}
      <InsertPageModal
        open={insertModalState.open}
        config={insertModalState.config}
        pageCount={doc.pageCount}
        currentDocId={doc.id}
        allDocs={allDocs}
        busy={thumbBusy}
        language={language}
        onClose={() => setInsertModalState((s) => ({ ...s, open: false }))}
        onInsertBlank={handleThumbInsertBlank}
        onInsertPdf={handleThumbInsertPdf}
        onInsertImages={handleThumbInsertImages}
      />

      <ExtractPagesModal
        open={extractModalPages !== null}
        initialPages={extractModalPages || [currentPage]}
        pageCount={doc.pageCount}
        docName={doc.name}
        canSaveToVault={Boolean(onCreateExtractedDoc)}
        busy={thumbBusy}
        language={language}
        onClose={() => setExtractModalPages(null)}
        onExtract={handleThumbExtractConfirm}
      />

      <MovePagesModal
        open={moveModalPages !== null}
        pagesToMove={moveModalPages || [currentPage]}
        pageCount={doc.pageCount}
        busy={thumbBusy}
        language={language}
        onClose={() => setMoveModalPages(null)}
        onMove={handleThumbMoveTo}
      />

      <DeletePagesConfirmModal
        open={deleteConfirmPages !== null}
        pagesToDelete={deleteConfirmPages || []}
        pageCount={doc.pageCount}
        busy={thumbBusy}
        language={language}
        onClose={() => setDeleteConfirmPages(null)}
        onConfirm={handleThumbDeleteConfirm}
      />

      <BatesStampModal
        open={showThumbBatesModal}
        pageCount={doc.pageCount}
        busy={thumbBusy}
        language={language}
        onClose={() => setShowThumbBatesModal(false)}
        onApply={handleThumbApplyBates}
      />

      <SplitByMbModal
        open={showThumbSplitMbModal}
        canSaveToVault={Boolean(onCreateExtractedDoc)}
        busy={thumbBusy}
        language={language}
        onClose={() => setShowThumbSplitMbModal(false)}
        onSplit={handleThumbSplitByMb}
      />
    </div>
  );
};
