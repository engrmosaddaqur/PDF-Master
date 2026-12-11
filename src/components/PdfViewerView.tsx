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
  Crosshair,
  Download,
  Edit3,
  Eraser,
  Eye,
  EyeOff,
  FileCheck2,
  FilePlus2,
  FileText,
  FolderPlus,
  Grid3x3,
  Hand,
  HardDriveDownload,
  Hash,
  Highlighter,
  Home,
  Image as ImageIcon,
  Images,
  Info,
  Layers,
  LayoutGrid,
  ListTree,
  Loader2,
  Lock,
  Magnet,
  Maximize2,
  MessageSquare,
  Minimize2,
  Moon,
  MoreHorizontal,
  MoveHorizontal,
  PanelLeft,
  PanelRight,
  PenTool,
  Pin,
  Printer,
  Redo2,
  RotateCcw,
  RotateCw,
  Rows3,
  Ruler,
  Scan,
  Scissors,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SplitSquareHorizontal,
  Square,
  Sun,
  TextCursorInput,
  Trash2,
  Underline,
  Undo2,
  Unlock,
  Volume2,
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react';
import type {
  ActiveWorkspace,
  AnnotationOverlay,
  AppLanguage,
  AppSettings,
  DocumentRecord,
  ExtractedTextRun,
  MeasurementUnit,
  PdfFormFieldDescriptor,
  PdfMeasurementItem,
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
import {
  computeDistanceUnits,
  computePolygonAreaUnits,
  computePolylineLengthUnits,
  extractDocumentOcgGroups,
  extractDocumentReviewAnnotations,
  formatMeasurementLabel,
  type PdfOcgLayerItem,
  type SignatureVerificationResult,
  trueRedactPdfBytes,
  type TrueRedactionBox,
  type UnifiedReviewCommentItem,
  verifyDigitalSignature,
} from '../services/universalSecurityAndCompliance';
import { imagesToPdf } from '../services/conversionService';
import {
  emitAppToast,
  saveBufferToDeviceStorage,
  shareBufferNativeOrWeb,
} from '../services/deviceFileActions';
import { usePdfPinchZoom } from '../hooks/usePdfPinchZoom';
import {
  emitWorkspaceTelemetry,
  type WorkspaceCommandPayload,
  type WorkspaceCommandType,
} from '../services/desktopBridge';
import { formatBytes } from '../services/storageService';
import { ViewerThumbnailPanel } from './ViewerThumbnailPanel';
import { ViewerPrintModal } from './ViewerPrintModal';
import { ViewerReflowTtsModal } from './ViewerReflowTtsModal';
import { ViewerLayersPanelTab, ViewerReviewPanelTab } from './ViewerExtrasPanelTabs';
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
import {
  CustomizeRibbonModal,
  DEFAULT_PINNED_VIEWER_TOOLS,
  DEFAULT_STYLUS_RADIAL_SLOTS,
  handleToolbarArrowKeyDown,
  PageRulersAndGridOverlay,
  pdfPointsToUnit,
  snapNormalizedToOrtho,
  StylusRadialPalette,
  ZoomMiniMap,
  type RadialToolAction,
} from './UniversalControlWidgets';

interface PdfViewerViewProps {
  doc: DocumentRecord;
  allDocs?: DocumentRecord[];
  language: AppLanguage;
  defaultViewMode: 'continuous' | 'single';
  panelDockSide?: 'left' | 'right';
  stylusPalmRejection?: boolean;
  toolbarDensity?: 'compact' | 'touch';
  viewerPreset?: 'reader' | 'reviewer' | 'cad' | 'forms';
  pinnedViewerTools?: string[];
  showRulersDefault?: boolean;
  showGridDefault?: boolean;
  orthoSnapDefault?: boolean;
  onUpdateSettings?: (patch: Partial<AppSettings>) => void;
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

type ViewerInteractiveTool =
  | 'none'
  | 'markup-highlight'
  | 'markup-underline'
  | 'markup-note'
  | 'markup-ink'
  | 'markup-redact'
  | 'measure-distance'
  | 'measure-perimeter'
  | 'measure-area'
  | 'measure-calibrate'
  | 'loupe';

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
  hiddenOcgGroupIds?: string[];
  pageAnnotations?: AnnotationOverlay[];
  pageMeasurements?: PdfMeasurementItem[];
  pendingRedactions?: TrueRedactionBox[];
  activeTool?: ViewerInteractiveTool;
  stylusPalmRejection?: boolean;
  measureUnit?: MeasurementUnit;
  unitsPerPdfPoint?: number;
  showRulers?: boolean;
  showGrid?: boolean;
  orthoSnap?: boolean;
  markupColor?: string;
  markupStrokeWidth?: number;
  markupOpacity?: number;
  selectedAnnotationId?: string | null;
  onSelectAnnotation?: (id: string | null) => void;
  onUpdateAnnotationStyle?: (
    id: string,
    patch: { color?: string; status?: 'open' | 'accepted' | 'rejected' | 'resolved' }
  ) => void;
  onDeleteAnnotation?: (id: string) => void;
  onOpenReviewForAnnotation?: () => void;
  onCursorMoveUnit?: (info: { x: number; y: number; unit: MeasurementUnit } | null) => void;
  onLongPressRadial?: (pos: { x: number; y: number }) => void;
  onCreateAnnotation?: (overlay: Omit<AnnotationOverlay, 'id'>) => void;
  onCompleteDistanceMeasure?: (
    pageNumber: number,
    p1: { xPct: number; yPct: number },
    p2: { xPct: number; yPct: number },
    dims: { width: number; height: number }
  ) => void;
  onAddPolyVertex?: (
    pageNumber: number,
    pt: { xPct: number; yPct: number },
    dims: { width: number; height: number },
    finish?: boolean
  ) => void;
  activePolyPoints?: Array<{ xPct: number; yPct: number }>;
  activePolyPage?: number;
  onQueueRedactionBox?: (box: TrueRedactionBox) => void;
  onLoupeInspect?: (
    info: {
      pageNumber: number;
      clientX: number;
      clientY: number;
      xPct: number;
      yPct: number;
      sourceCanvas: HTMLCanvasElement;
    } | null
  ) => void;
  onTextSelectionUp?: (pageNumber: number, e: React.MouseEvent | React.TouchEvent) => void;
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
    hiddenOcgGroupIds = [],
    pageAnnotations = [],
    pageMeasurements = [],
    pendingRedactions = [],
    activeTool = 'none',
    stylusPalmRejection = false,
    measureUnit = 'mm',
    unitsPerPdfPoint,
    showRulers = false,
    showGrid = false,
    orthoSnap = false,
    markupColor = '#FACC15',
    markupStrokeWidth = 2.5,
    markupOpacity = 0.9,
    selectedAnnotationId = null,
    onSelectAnnotation,
    onUpdateAnnotationStyle,
    onDeleteAnnotation,
    onOpenReviewForAnnotation,
    onCursorMoveUnit,
    onLongPressRadial,
    onCreateAnnotation,
    onCompleteDistanceMeasure,
    onAddPolyVertex,
    activePolyPoints = [],
    activePolyPage = 0,
    onQueueRedactionBox,
    onLoupeInspect,
    onTextSelectionUp,
    registerPageRef,
    onPasswordRequired,
  }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const hasRenderedRef = useRef(false);
    const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
    const [rendering, setRendering] = useState(shouldRender);
    const [hasRendered, setHasRendered] = useState(false);
    const [renderError, setRenderError] = useState(false);
    const [retryTick, setRetryTick] = useState(0);
    const [dims, setDims] = useState<{ width: number; height: number }>(defaultDims);
    const [textBoxes, setTextBoxes] = useState<ExtractedTextRun[]>([]);
    const [dragBox, setDragBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
    const [inkPoints, setInkPoints] = useState<Array<{ x: number; y: number }>>([]);
    const [measureStart, setMeasureStart] = useState<{ xPct: number; yPct: number } | null>(null);
    const [measureHover, setMeasureHover] = useState<{ xPct: number; yPct: number } | null>(null);
    const hiddenOcgKey = hiddenOcgGroupIds.join('|');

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
      renderPageToCanvas(
        pdfBytes,
        pageNumber,
        targetCanvas,
        renderScale,
        rotation,
        false,
        hiddenOcgGroupIds
      )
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
    }, [shouldRender, pdfBytes, pageNumber, renderScale, rotation, retryTick, hiddenOcgKey]);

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

    const clearLongPress = () => {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      longPressOriginRef.current = null;
    };

    const selectedAnn = useMemo(
      () => pageAnnotations.find((a) => a.id === selectedAnnotationId) || null,
      [pageAnnotations, selectedAnnotationId]
    );

    const selectedAnnBoundsPct = useMemo(() => {
      if (!selectedAnn) return null;
      const safeW = Math.max(1, dims.width);
      const safeH = Math.max(1, dims.height);
      if (selectedAnn.kind === 'freehand' && selectedAnn.points && selectedAnn.points.length > 0) {
        const xs = selectedAnn.points.map((p) => p.x);
        const ys = selectedAnn.points.map((p) => p.y);
        return {
          leftPct: (Math.min(...xs) / safeW) * 100,
          topPct: (Math.min(...ys) / safeH) * 100,
        };
      }
      return {
        leftPct: (selectedAnn.x / safeW) * 100,
        topPct: (selectedAnn.y / safeH) * 100,
      };
    }, [selectedAnn, dims.width, dims.height]);

    return (
      <div
        data-page={pageNumber}
        ref={(el) => registerPageRef(pageNumber, el)}
        onPointerDown={(e) => {
          // Stylus barrel/secondary button opens radial quick-tool menu immediately
          if (e.pointerType === 'pen' && ((e.buttons & 2) !== 0 || e.button === 5)) {
            onLongPressRadial?.({ x: e.clientX, y: e.clientY });
            return;
          }
          if (activeTool === 'none' && onLongPressRadial && (e.pointerType === 'touch' || e.pointerType === 'pen')) {
            clearLongPress();
            longPressOriginRef.current = { x: e.clientX, y: e.clientY };
            const cx = e.clientX;
            const cy = e.clientY;
            longPressTimerRef.current = setTimeout(() => {
              onLongPressRadial({ x: cx, y: cy });
              longPressTimerRef.current = null;
            }, 520);
          }
        }}
        onPointerMove={(e) => {
          if (longPressOriginRef.current) {
            const dist = Math.hypot(
              e.clientX - longPressOriginRef.current.x,
              e.clientY - longPressOriginRef.current.y
            );
            if (dist > 8) clearLongPress();
          }
          if (onCursorMoveUnit) {
            const rect = e.currentTarget.getBoundingClientRect();
            const xPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            const yPct = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
            onCursorMoveUnit({
              x: pdfPointsToUnit(xPct * dims.width, measureUnit, unitsPerPdfPoint),
              y: pdfPointsToUnit(yPct * dims.height, measureUnit, unitsPerPdfPoint),
              unit: measureUnit,
            });
          }
        }}
        onPointerUp={clearLongPress}
        onPointerCancel={clearLongPress}
        onPointerLeave={() => {
          clearLongPress();
          onCursorMoveUnit?.(null);
        }}
        onClick={() => {
          if (activeTool === 'none' && selectedAnnotationId) {
            onSelectAnnotation?.(null);
          }
        }}
        style={{ width: boxW, height: boxH, contain: 'layout style paint' }}
        className="relative mx-auto my-3 bg-white shadow-md rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0"
      >
        <PageRulersAndGridOverlay
          pageWidthPt={dims.width}
          pageHeightPt={dims.height}
          scale={scale}
          unit={measureUnit}
          unitsPerPdfPoint={unitsPerPdfPoint}
          showRulers={showRulers}
          showGrid={showGrid}
        />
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
            onMouseUp={(e) => onTextSelectionUp?.(pageNumber, e)}
            onTouchEnd={(e) => onTextSelectionUp?.(pageNumber, e)}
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

        {/* Saved Viewer Annotations & Pending Redaction Previews */}
        {(pageAnnotations.length > 0 || pendingRedactions.length > 0) && (
          <div className="absolute inset-0 pointer-events-none z-25">
            {pageAnnotations.map((ov) => {
              if (ov.visible === false) return null;
              const safeW = Math.max(1, dims.width);
              const safeH = Math.max(1, dims.height);
              const canSelectOv = activeTool === 'none' && !textSelectEnabled && !formFillMode;
              const isSelectedOv = ov.id === selectedAnnotationId;
              const handleSelectOv = (ev: React.MouseEvent) => {
                if (!canSelectOv) return;
                ev.stopPropagation();
                onSelectAnnotation?.(isSelectedOv ? null : ov.id);
              };

              if (ov.kind === 'freehand' && ov.points && ov.points.length > 1) {
                const pathD = ov.points
                  .map(
                    (p, idx) =>
                      `${idx === 0 ? 'M' : 'L'} ${(p.x / safeW) * 100} ${(p.y / safeH) * 100}`
                  )
                  .join(' ');
                return (
                  <svg
                    key={ov.id}
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  >
                    <path
                      d={pathD}
                      fill="none"
                      stroke={ov.color || '#2563EB'}
                      strokeWidth={Math.max(0.35, (ov.strokeWidth || 2.5) * 0.16)}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={ov.opacity ?? 0.9}
                      onClick={handleSelectOv}
                      style={{ pointerEvents: canSelectOv ? 'stroke' : 'none' }}
                      className={canSelectOv ? 'cursor-pointer' : undefined}
                    />
                  </svg>
                );
              }
              if (ov.kind === 'highlight' || ov.kind === 'underline') {
                const isUnderline =
                  ov.kind === 'underline' ||
                  ov.lineStyle === 'dashed' ||
                  ov.layerName === 'underline';
                return (
                  <div
                    key={ov.id}
                    onClick={handleSelectOv}
                    style={{
                      left: `${(ov.x / safeW) * 100}%`,
                      top: `${(ov.y / safeH) * 100}%`,
                      width: `${Math.max(1, (ov.width / safeW) * 100)}%`,
                      height: `${Math.max(0.8, (ov.height / safeH) * 100)}%`,
                      backgroundColor: isUnderline ? 'transparent' : ov.color || '#FACC15',
                      opacity: isUnderline ? 1 : ov.opacity ?? 0.35,
                      borderBottom: isUnderline
                        ? `${Math.max(2, ov.strokeWidth || 2.5)}px solid ${ov.color || '#EF4444'}`
                        : undefined,
                      pointerEvents: canSelectOv ? 'auto' : 'none',
                    }}
                    className={`absolute rounded-[2px] ${canSelectOv ? 'cursor-pointer' : ''} ${
                      isSelectedOv ? 'ring-2 ring-[#2563EB] ring-offset-1' : ''
                    }`}
                  />
                );
              }
              if (ov.kind === 'sticky') {
                return (
                  <button
                    key={ov.id}
                    type="button"
                    onClick={handleSelectOv}
                    title={ov.comment || 'Review Note'}
                    style={{
                      left: `${(ov.x / safeW) * 100}%`,
                      top: `${(ov.y / safeH) * 100}%`,
                      backgroundColor: ov.color || '#F59E0B',
                      pointerEvents: canSelectOv ? 'auto' : 'none',
                    }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-md text-slate-900 shadow flex items-center justify-center border border-black/20 ${
                      isSelectedOv ? 'ring-2 ring-[#2563EB] scale-110' : ''
                    }`}
                  >
                    <MessageSquare className="w-3 h-3" />
                  </button>
                );
              }
              if (ov.kind === 'redact') {
                return (
                  <div
                    key={ov.id}
                    style={{
                      left: `${(ov.x / safeW) * 100}%`,
                      top: `${(ov.y / safeH) * 100}%`,
                      width: `${(ov.width / safeW) * 100}%`,
                      height: `${(ov.height / safeH) * 100}%`,
                    }}
                    className="absolute bg-black"
                  />
                );
              }
              return null;
            })}

            {pendingRedactions.map((rb, idx) => (
              <div
                key={`pend_red_${idx}`}
                style={{
                  left: `${rb.xPct * 100}%`,
                  top: `${rb.yPct * 100}%`,
                  width: `${rb.wPct * 100}%`,
                  height: `${rb.hPct * 100}%`,
                }}
                className="absolute bg-black/75 border-2 border-rose-500"
              />
            ))}

            {/* Inline Canvas Annotation Action Pill */}
            {selectedAnn && selectedAnnBoundsPct && activeTool === 'none' && (
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  left: `${Math.max(4, Math.min(68, selectedAnnBoundsPct.leftPct))}%`,
                  top: `${Math.max(4, selectedAnnBoundsPct.topPct - 7)}%`,
                }}
                className="pointer-events-auto absolute z-40 flex items-center gap-1 px-1.5 py-1 rounded-lg bg-slate-900 text-white shadow-xl border border-slate-700 text-[10.5px]"
              >
                {(['#FACC15', '#2563EB', '#EF4444', '#10B981'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => onUpdateAnnotationStyle?.(selectedAnn.id, { color: c })}
                    style={{ backgroundColor: c }}
                    aria-label={`Recolor ${c}`}
                    className={`w-3.5 h-3.5 rounded-full border ${
                      selectedAnn.color === c ? 'border-white scale-115' : 'border-white/40'
                    }`}
                  />
                ))}
                <span className="h-3 w-px bg-slate-700 mx-0.5" />
                <button
                  type="button"
                  onClick={() => {
                    const order: Array<'open' | 'accepted' | 'resolved'> = ['open', 'accepted', 'resolved'];
                    const curIdx = order.indexOf(
                      (selectedAnn.status === 'rejected' ? 'open' : selectedAnn.status || 'open') as
                        | 'open'
                        | 'accepted'
                        | 'resolved'
                    );
                    const nextStatus = order[(curIdx + 1) % order.length];
                    onUpdateAnnotationStyle?.(selectedAnn.id, { status: nextStatus });
                  }}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 font-semibold capitalize whitespace-nowrap"
                >
                  {selectedAnn.status || 'open'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenReviewForAnnotation?.()}
                  title="Open Review Thread"
                  className="p-1 rounded hover:bg-slate-700 text-cyan-300"
                >
                  <MessageSquare className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteAnnotation?.(selectedAnn.id);
                    onSelectAnnotation?.(null);
                  }}
                  aria-label="Delete annotation"
                  className="p-1 rounded hover:bg-rose-600 text-rose-300 hover:text-white"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onSelectAnnotation?.(null)}
                  aria-label="Dismiss annotation actions"
                  className="p-1 rounded hover:bg-slate-700 text-slate-400"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* CAD Measurements SVG Overlay */}
        {(pageMeasurements.length > 0 ||
          measureStart ||
          (activePolyPage === pageNumber && activePolyPoints.length > 0)) && (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none z-25"
          >
            {pageMeasurements.map((m) => {
              if (m.points.length < 2) return null;
              const ptsAttr = m.points.map((p) => `${p.x * 100},${p.y * 100}`).join(' ');
              const mid = m.points[Math.floor(m.points.length / 2)];
              return (
                <g key={m.id}>
                  {m.kind === 'area' ? (
                    <polygon
                      points={ptsAttr}
                      fill="rgba(37, 99, 235, 0.14)"
                      stroke="#2563EB"
                      strokeWidth="0.4"
                    />
                  ) : (
                    <polyline
                      points={ptsAttr}
                      fill="none"
                      stroke={m.color || '#2563EB'}
                      strokeWidth="0.45"
                    />
                  )}
                  {m.points.map((pt, i) => (
                    <circle
                      key={i}
                      cx={pt.x * 100}
                      cy={pt.y * 100}
                      r="0.7"
                      fill="#2563EB"
                    />
                  ))}
                  {m.label && mid && (
                    <text
                      x={mid.x * 100}
                      y={Math.max(3, mid.y * 100 - 1.2)}
                      fontSize="2.3"
                      fontWeight="bold"
                      fill="#1D4ED8"
                      textAnchor="middle"
                    >
                      {m.label}
                    </text>
                  )}
                </g>
              );
            })}
            {measureStart && measureHover && (
              <line
                x1={measureStart.xPct * 100}
                y1={measureStart.yPct * 100}
                x2={measureHover.xPct * 100}
                y2={measureHover.yPct * 100}
                stroke="#0EA5E9"
                strokeWidth="0.45"
                strokeDasharray="1 1"
              />
            )}
            {activePolyPage === pageNumber && activePolyPoints.length > 0 && (
              <polyline
                points={activePolyPoints.map((p) => `${p.xPct * 100},${p.yPct * 100}`).join(' ')}
                fill="none"
                stroke="#0EA5E9"
                strokeWidth="0.45"
              />
            )}
          </svg>
        )}

        {/* Interactive Overlay Surface for Markup / CAD Measurement / Loupe */}
        {activeTool !== 'none' && shouldRender && (
          <div
            onPointerDown={(e) => {
              if (activeTool === 'markup-ink' && stylusPalmRejection && e.pointerType === 'touch') {
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const xPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
              const yPct = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));

              if (activeTool === 'markup-note') {
                onCreateAnnotation?.({
                  kind: 'sticky',
                  pageNumber,
                  x: xPct * dims.width,
                  y: yPct * dims.height,
                  width: 24,
                  height: 24,
                  color: markupColor === '#FACC15' ? '#F59E0B' : markupColor,
                  comment: `Note on P${pageNumber}`,
                  author: 'You',
                  dateStr: new Date().toLocaleDateString(),
                  status: 'open',
                  replies: [],
                });
                return;
              }

              if (activeTool === 'measure-distance' || activeTool === 'measure-calibrate') {
                if (!measureStart) {
                  setMeasureStart({ xPct, yPct });
                  setMeasureHover({ xPct, yPct });
                } else {
                  const target =
                    orthoSnap || e.shiftKey
                      ? snapNormalizedToOrtho(measureStart, { xPct, yPct }, dims.width, dims.height)
                      : { xPct, yPct };
                  onCompleteDistanceMeasure?.(pageNumber, measureStart, target, dims);
                  setMeasureStart(null);
                  setMeasureHover(null);
                }
                return;
              }

              if (activeTool === 'measure-perimeter' || activeTool === 'measure-area') {
                const prevPt =
                  activePolyPage === pageNumber && activePolyPoints.length > 0
                    ? activePolyPoints[activePolyPoints.length - 1]
                    : null;
                const target =
                  prevPt && (orthoSnap || e.shiftKey)
                    ? snapNormalizedToOrtho(prevPt, { xPct, yPct }, dims.width, dims.height)
                    : { xPct, yPct };
                onAddPolyVertex?.(pageNumber, target, dims, e.detail >= 2);
                return;
              }

              if (activeTool === 'markup-ink') {
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                setInkPoints([{ x: xPct, y: yPct }]);
                return;
              }

              if (
                activeTool === 'markup-highlight' ||
                activeTool === 'markup-underline' ||
                activeTool === 'markup-redact'
              ) {
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                setDragBox({ x1: xPct, y1: yPct, x2: xPct, y2: yPct });
              }
            }}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const rawXPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
              const rawYPct = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));

              if (onCursorMoveUnit) {
                onCursorMoveUnit({
                  x: pdfPointsToUnit(rawXPct * dims.width, measureUnit, unitsPerPdfPoint),
                  y: pdfPointsToUnit(rawYPct * dims.height, measureUnit, unitsPerPdfPoint),
                  unit: measureUnit,
                });
              }

              if (activeTool === 'loupe' && canvasRef.current) {
                onLoupeInspect?.({
                  pageNumber,
                  clientX: e.clientX,
                  clientY: e.clientY,
                  xPct: rawXPct,
                  yPct: rawYPct,
                  sourceCanvas: canvasRef.current,
                });
                return;
              }

              if ((activeTool === 'measure-distance' || activeTool === 'measure-calibrate') && measureStart) {
                const target =
                  orthoSnap || e.shiftKey
                    ? snapNormalizedToOrtho(measureStart, { xPct: rawXPct, yPct: rawYPct }, dims.width, dims.height)
                    : { xPct: rawXPct, yPct: rawYPct };
                setMeasureHover(target);
                return;
              }

              if (activeTool === 'markup-ink' && inkPoints.length > 0) {
                if (stylusPalmRejection && e.pointerType === 'touch') return;
                setInkPoints((prev) => [...prev, { x: rawXPct, y: rawYPct }]);
                return;
              }

              if (dragBox) {
                setDragBox((prev) => (prev ? { ...prev, x2: rawXPct, y2: rawYPct } : null));
              }
            }}
            onPointerUp={() => {
              if (activeTool === 'markup-ink' && inkPoints.length > 1) {
                // Midpoint smoothing pass
                const smoothed = inkPoints.map((p, idx, arr) =>
                  idx === 0 || idx === arr.length - 1
                    ? p
                    : {
                        x: (arr[idx - 1].x + p.x * 2 + arr[idx + 1].x) / 4,
                        y: (arr[idx - 1].y + p.y * 2 + arr[idx + 1].y) / 4,
                      }
                );
                onCreateAnnotation?.({
                  kind: 'freehand',
                  pageNumber,
                  x: 0,
                  y: 0,
                  width: dims.width,
                  height: dims.height,
                  color: markupColor,
                  strokeWidth: markupStrokeWidth,
                  opacity: markupOpacity,
                  points: smoothed.map((p) => ({
                    x: p.x * dims.width,
                    y: p.y * dims.height,
                  })),
                  author: 'You',
                  dateStr: new Date().toLocaleDateString(),
                  status: 'open',
                });
                setInkPoints([]);
                return;
              }

              if (dragBox) {
                const xPct = Math.min(dragBox.x1, dragBox.x2);
                const yPct = Math.min(dragBox.y1, dragBox.y2);
                const wPct = Math.abs(dragBox.x2 - dragBox.x1);
                const hPct = Math.abs(dragBox.y2 - dragBox.y1);
                setDragBox(null);
                if (wPct > 0.01 && hPct > 0.006) {
                  if (activeTool === 'markup-redact') {
                    onQueueRedactionBox?.({ pageNumber, xPct, yPct, wPct, hPct });
                  } else if (activeTool === 'markup-underline') {
                    onCreateAnnotation?.({
                      kind: 'underline',
                      pageNumber,
                      x: xPct * dims.width,
                      y: (yPct + hPct * 0.72) * dims.height,
                      width: wPct * dims.width,
                      height: Math.max(0.012, hPct * 0.25) * dims.height,
                      color: markupColor === '#FACC15' ? '#EF4444' : markupColor,
                      strokeWidth: markupStrokeWidth,
                      opacity: markupOpacity,
                      layerName: 'underline',
                      author: 'You',
                      dateStr: new Date().toLocaleDateString(),
                      status: 'open',
                    });
                  } else {
                    onCreateAnnotation?.({
                      kind: 'highlight',
                      pageNumber,
                      x: xPct * dims.width,
                      y: yPct * dims.height,
                      width: wPct * dims.width,
                      height: hPct * dims.height,
                      color: markupColor,
                      opacity: Math.min(0.55, Math.max(0.22, markupOpacity * 0.4)),
                      author: 'You',
                      dateStr: new Date().toLocaleDateString(),
                      status: 'open',
                    });
                  }
                }
              }
            }}
            onPointerLeave={() => {
              onCursorMoveUnit?.(null);
              if (activeTool === 'loupe') {
                onLoupeInspect?.(null);
              }
            }}
            style={{ touchAction: activeTool === 'loupe' ? 'pan-y' : 'none' }}
            className={`absolute inset-0 z-28 ${
              activeTool === 'loupe' ? 'cursor-zoom-in' : 'cursor-crosshair'
            }`}
          >
            {dragBox && (
              <div
                style={{
                  left: `${Math.min(dragBox.x1, dragBox.x2) * 100}%`,
                  top: `${Math.min(dragBox.y1, dragBox.y2) * 100}%`,
                  width: `${Math.abs(dragBox.x2 - dragBox.x1) * 100}%`,
                  height: `${Math.abs(dragBox.y2 - dragBox.y1) * 100}%`,
                }}
                className={`absolute ${
                  activeTool === 'markup-redact'
                    ? 'bg-black/65 border-2 border-rose-500'
                    : activeTool === 'markup-underline'
                    ? 'border-b-2 border-rose-500 bg-rose-500/10'
                    : 'bg-amber-300/45 border border-amber-500'
                }`}
              />
            )}
            {inkPoints.length > 1 && (
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="w-full h-full">
                <path
                  d={inkPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x * 100} ${p.y * 100}`).join(' ')}
                  fill="none"
                  stroke={markupColor}
                  strokeWidth={Math.max(0.35, markupStrokeWidth * 0.16)}
                  strokeOpacity={markupOpacity}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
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
  panelDockSide = 'left',
  stylusPalmRejection = false,
  toolbarDensity,
  viewerPreset = 'reader',
  pinnedViewerTools,
  showRulersDefault = false,
  showGridDefault = false,
  orthoSnapDefault = false,
  onUpdateSettings,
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
  const { isDesktopMode, isMobileMode } = useUiMode();
  const initialPage = Math.max(1, Math.min(doc.pageCount, doc.lastReadPage || 1));
  const [viewMode, setViewMode] = useState<'continuous' | 'single' | 'double'>(defaultViewMode);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showReflowModal, setShowReflowModal] = useState(false);
  const [reflowInitialText, setReflowInitialText] = useState<string | null>(null);
  const [viewerTool, setViewerTool] = useState<ViewerInteractiveTool>('none');
  const [showMarkupBar, setShowMarkupBar] = useState(false);
  const [showMeasureBar, setShowMeasureBar] = useState(false);
  const [localPalmRejection, setLocalPalmRejection] = useState(stylusPalmRejection);
  const [toolbarDensityState, setToolbarDensityState] = useState<'compact' | 'touch'>(
    toolbarDensity ?? (isMobileMode ? 'touch' : 'compact')
  );
  const [activePreset, setActivePreset] = useState<'reader' | 'reviewer' | 'cad' | 'forms'>(
    viewerPreset
  );
  const [pinnedTools, setPinnedTools] = useState<string[]>(
    pinnedViewerTools && pinnedViewerTools.length > 0
      ? pinnedViewerTools
      : DEFAULT_PINNED_VIEWER_TOOLS
  );
  const [showOverflowMenu, setShowOverflowMenu] = useState(false);
  const [showCustomizeRibbon, setShowCustomizeRibbon] = useState(false);
  const [showRulers, setShowRulers] = useState(showRulersDefault);
  const [showGrid, setShowGrid] = useState(showGridDefault);
  const [orthoSnap, setOrthoSnap] = useState(orthoSnapDefault);
  const [keepToolActive, setKeepToolActive] = useState(true);
  const [markupColor, setMarkupColor] = useState('#FACC15');
  const [markupStrokeWidth, setMarkupStrokeWidth] = useState(2.5);
  const [markupOpacity, setMarkupOpacity] = useState(0.9);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [cursorUnitPos, setCursorUnitPos] = useState<{
    x: number;
    y: number;
    unit: MeasurementUnit;
  } | null>(null);
  const [radialMenu, setRadialMenu] = useState<{ open: boolean; x: number; y: number } | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [viewerUndoStack, setViewerUndoStack] = useState<
    Array<{
      annotations: AnnotationOverlay[];
      measurements: PdfMeasurementItem[];
      pendingRedactions: TrueRedactionBox[];
    }>
  >([]);
  const [viewerRedoStack, setViewerRedoStack] = useState<
    Array<{
      annotations: AnnotationOverlay[];
      measurements: PdfMeasurementItem[];
      pendingRedactions: TrueRedactionBox[];
    }>
  >([]);
  const [measureUnit, setMeasureUnit] = useState<MeasurementUnit>(
    doc.measurementCalibration?.unit || 'mm'
  );
  const [activePolyPoints, setActivePolyPoints] = useState<Array<{ xPct: number; yPct: number }>>([]);
  const [activePolyPage, setActivePolyPage] = useState<number>(0);
  const [calibrationDraft, setCalibrationDraft] = useState<{
    pageNumber: number;
    p1: { xPct: number; yPct: number };
    p2: { xPct: number; yPct: number };
    dims: { width: number; height: number };
  } | null>(null);
  const [calibrationDistanceInput, setCalibrationDistanceInput] = useState('100');
  const [pendingRedactions, setPendingRedactions] = useState<TrueRedactionBox[]>([]);
  const [applyingRedaction, setApplyingRedaction] = useState(false);
  const [splitViewEnabled, setSplitViewEnabled] = useState(false);
  const [splitPage, setSplitPage] = useState(Math.min(doc.pageCount, initialPage + 1));
  const [loupeInfo, setLoupeInfo] = useState<{
    pageNumber: number;
    clientX: number;
    clientY: number;
    xPct: number;
    yPct: number;
    sourceCanvas: HTMLCanvasElement;
  } | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [textSelectionPopover, setTextSelectionPopover] = useState<{
    text: string;
    x: number;
    y: number;
    pageNumber: number;
  } | null>(null);
  const [sigVerifyResult, setSigVerifyResult] = useState<SignatureVerificationResult | null>(null);
  const [ocgLayers, setOcgLayers] = useState<PdfOcgLayerItem[]>([]);
  const [hiddenOcgIds, setHiddenOcgIds] = useState<string[]>([]);
  const [reviewComments, setReviewComments] = useState<UnifiedReviewCommentItem[]>([]);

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
    () => new Set([initialPage, Math.min(doc.pageCount, initialPage + 1)])
  );

  // AcroForm interactive form filling
  const [formFields, setFormFields] = useState<PdfFormFieldDescriptor[]>([]);
  const [formFillMode, setFormFillMode] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, { value: string; checked: boolean }>>({});
  const [showFormListModal, setShowFormListModal] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const [showLeftRail, setShowLeftRail] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [showRightPane, setShowRightPane] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1120 : false
  );
  const [rightPaneTab, setRightPaneTab] = useState<
    'info' | 'controls' | 'outline' | 'marks' | 'review' | 'layers'
  >('info');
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
            } else if (next.has(p)) {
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

  useEffect(() => {
    setLocalPalmRejection(stylusPalmRejection);
  }, [stylusPalmRejection]);

  useEffect(() => {
    if (toolbarDensity) setToolbarDensityState(toolbarDensity);
  }, [toolbarDensity]);

  useEffect(() => {
    setActivePreset(viewerPreset);
  }, [viewerPreset]);

  useEffect(() => {
    if (pinnedViewerTools && pinnedViewerTools.length > 0) {
      setPinnedTools(pinnedViewerTools);
    }
  }, [pinnedViewerTools]);

  useEffect(() => {
    setShowRulers(showRulersDefault);
  }, [showRulersDefault]);

  useEffect(() => {
    setShowGrid(showGridDefault);
  }, [showGridDefault]);

  useEffect(() => {
    setOrthoSnap(orthoSnapDefault);
  }, [orthoSnapDefault]);

  const overflowBtnRef = useRef<HTMLButtonElement | null>(null);
  const [overflowAnchor, setOverflowAnchor] = useState<{ top: number; right: number } | null>(null);

  const announceAction = useCallback((msg: string) => {
    setLiveAnnouncement('');
    requestAnimationFrame(() => setLiveAnnouncement(msg));
  }, []);

  const pushViewerUndo = useCallback(() => {
    const snap = {
      annotations: [...(doc.editorState?.annotations || [])],
      measurements: [...(doc.measurements || [])],
      pendingRedactions: [...pendingRedactions],
    };
    setViewerUndoStack((prev) => [...prev.slice(-24), snap]);
    setViewerRedoStack([]);
  }, [doc.editorState?.annotations, doc.measurements, pendingRedactions]);

  const handleViewerUndo = useCallback(async () => {
    if (viewerUndoStack.length === 0) return;
    const prevSnap = viewerUndoStack[viewerUndoStack.length - 1];
    const curSnap = {
      annotations: [...(doc.editorState?.annotations || [])],
      measurements: [...(doc.measurements || [])],
      pendingRedactions: [...pendingRedactions],
    };
    setViewerUndoStack((s) => s.slice(0, -1));
    setViewerRedoStack((s) => [...s.slice(-24), curSnap]);
    setPendingRedactions(prevSnap.pendingRedactions);
    setSelectedAnnotationId(null);
    await onUpdateDoc({
      ...doc,
      updatedAt: Date.now(),
      measurements: prevSnap.measurements,
      editorState: {
        replacements: doc.editorState?.replacements || [],
        addedTexts: doc.editorState?.addedTexts || [],
        addedImages: doc.editorState?.addedImages || [],
        annotations: prevSnap.annotations,
      },
    });
    announceAction(language === 'bn' ? 'আন্ডু সম্পন্ন' : 'Undid last viewer action');
  }, [announceAction, doc, language, onUpdateDoc, pendingRedactions, viewerUndoStack]);

  const handleViewerRedo = useCallback(async () => {
    if (viewerRedoStack.length === 0) return;
    const nextSnap = viewerRedoStack[viewerRedoStack.length - 1];
    const curSnap = {
      annotations: [...(doc.editorState?.annotations || [])],
      measurements: [...(doc.measurements || [])],
      pendingRedactions: [...pendingRedactions],
    };
    setViewerRedoStack((s) => s.slice(0, -1));
    setViewerUndoStack((s) => [...s.slice(-24), curSnap]);
    setPendingRedactions(nextSnap.pendingRedactions);
    setSelectedAnnotationId(null);
    await onUpdateDoc({
      ...doc,
      updatedAt: Date.now(),
      measurements: nextSnap.measurements,
      editorState: {
        replacements: doc.editorState?.replacements || [],
        addedTexts: doc.editorState?.addedTexts || [],
        addedImages: doc.editorState?.addedImages || [],
        annotations: nextSnap.annotations,
      },
    });
    announceAction(language === 'bn' ? 'রিডু সম্পন্ন' : 'Redid viewer action');
  }, [announceAction, doc, language, onUpdateDoc, pendingRedactions, viewerRedoStack]);

  const applyWorkspacePreset = useCallback(
    (preset: 'reader' | 'reviewer' | 'cad' | 'forms') => {
      setActivePreset(preset);
      onUpdateSettings?.({ viewerPreset: preset });
      if (preset === 'reader') {
        setShowMarkupBar(false);
        setShowMeasureBar(false);
        setViewerTool('none');
        setTextSelectEnabled(false);
        setFormFillMode(false);
      } else if (preset === 'reviewer') {
        setShowMeasureBar(false);
        setShowMarkupBar(true);
        setTextSelectEnabled(false);
        setViewerTool('markup-highlight');
        setShowRightPane(true);
        setRightPaneTab('review');
      } else if (preset === 'cad') {
        setShowMarkupBar(false);
        setShowMeasureBar(true);
        setTextSelectEnabled(false);
        setViewerTool('measure-distance');
        setShowRulers(true);
        setShowGrid(true);
        setOrthoSnap(true);
        onUpdateSettings?.({
          viewerPreset: preset,
          showRulers: true,
          showGrid: true,
          orthoSnap: true,
        });
      } else if (preset === 'forms') {
        setShowMarkupBar(false);
        setShowMeasureBar(false);
        setViewerTool('none');
        setTextSelectEnabled(false);
        setFormFillMode(true);
      }
      announceAction(`Workspace preset switched to ${preset}`);
    },
    [announceAction, onUpdateSettings]
  );

  const handleUpdateAnnotationStyle = useCallback(
    async (id: string, patch: Partial<AnnotationOverlay>) => {
      pushViewerUndo();
      const existing = doc.editorState?.annotations || [];
      const next = existing.map((ov) => (ov.id === id ? { ...ov, ...patch } : ov));
      await onUpdateDoc({
        ...doc,
        updatedAt: Date.now(),
        editorState: {
          replacements: doc.editorState?.replacements || [],
          addedTexts: doc.editorState?.addedTexts || [],
          addedImages: doc.editorState?.addedImages || [],
          annotations: next,
        },
      });
    },
    [doc, onUpdateDoc, pushViewerUndo]
  );

  const radialActions: RadialToolAction[] = useMemo(
    () => [
      {
        id: 'pan',
        label: language === 'bn' ? 'হ্যান্ড প্যান' : 'Hand Pan',
        icon: DEFAULT_STYLUS_RADIAL_SLOTS[0].icon,
        active: viewerTool === 'none' && !textSelectEnabled,
        onSelect: () => {
          setViewerTool('none');
          setTextSelectEnabled(false);
        },
      },
      {
        id: 'highlight',
        label: language === 'bn' ? 'হাইলাইট' : 'Highlight',
        icon: DEFAULT_STYLUS_RADIAL_SLOTS[1].icon,
        active: viewerTool === 'markup-highlight',
        onSelect: () => {
          setShowMeasureBar(false);
          setShowMarkupBar(true);
          setTextSelectEnabled(false);
          setViewerTool('markup-highlight');
        },
      },
      {
        id: 'ink',
        label: language === 'bn' ? 'ফ্রিহ্যান্ড কলম' : 'Ink Pen',
        icon: DEFAULT_STYLUS_RADIAL_SLOTS[2].icon,
        active: viewerTool === 'markup-ink',
        onSelect: () => {
          setShowMeasureBar(false);
          setShowMarkupBar(true);
          setTextSelectEnabled(false);
          setViewerTool('markup-ink');
        },
      },
      {
        id: 'note',
        label: language === 'bn' ? 'রিভিউ নোট' : 'Review Note',
        icon: DEFAULT_STYLUS_RADIAL_SLOTS[3].icon,
        active: viewerTool === 'markup-note',
        onSelect: () => {
          setShowMeasureBar(false);
          setShowMarkupBar(true);
          setTextSelectEnabled(false);
          setViewerTool('markup-note');
        },
      },
      {
        id: 'eraser',
        label: language === 'bn' ? 'আন্ডু' : 'Undo Last',
        icon: <Undo2 className="w-4 h-4" />,
        onSelect: () => {
          void handleViewerUndo();
        },
      },
      {
        id: 'loupe',
        label: language === 'bn' ? 'লুপ জুম ২.৫x' : 'Loupe 2.5x',
        icon: DEFAULT_STYLUS_RADIAL_SLOTS[5].icon,
        active: viewerTool === 'loupe',
        onSelect: () => {
          setTextSelectEnabled(false);
          setLoupeInfo(null);
          setViewerTool((cur) => (cur === 'loupe' ? 'none' : 'loupe'));
        },
      },
    ],
    [handleViewerUndo, language, textSelectEnabled, viewerTool]
  );

  useEffect(() => {
    if (!doc.digitalSignature) {
      setSigVerifyResult(null);
      return;
    }
    let active = true;
    verifyDigitalSignature(effectivePdfBytes, doc.digitalSignature)
      .then((res) => {
        if (active) setSigVerifyResult(res);
      })
      .catch(() => {
        if (active) setSigVerifyResult(null);
      });
    return () => {
      active = false;
    };
  }, [doc.digitalSignature, effectivePdfBytes]);

  useEffect(() => {
    let active = true;
    extractDocumentOcgGroups(effectivePdfBytes)
      .then((groups) => {
        if (active) {
          setOcgLayers(groups);
          setHiddenOcgIds([]);
        }
      })
      .catch(() => {
        if (active) setOcgLayers([]);
      });
    return () => {
      active = false;
    };
  }, [doc.id, effectivePdfBytes]);

  useEffect(() => {
    let active = true;
    extractDocumentReviewAnnotations(effectivePdfBytes, doc.editorState?.annotations || [])
      .then((list) => {
        if (active) setReviewComments(list);
      })
      .catch(() => {
        if (active) setReviewComments([]);
      });
    return () => {
      active = false;
    };
  }, [doc.id, effectivePdfBytes, doc.editorState?.annotations]);

  useEffect(() => {
    if (!loupeInfo || !loupeCanvasRef.current) return;
    const dst = loupeCanvasRef.current;
    const src = loupeInfo.sourceCanvas;
    if (!src || src.width === 0 || src.height === 0) return;
    const ctx = dst.getContext('2d');
    if (!ctx) return;
    const size = 152;
    dst.width = size;
    dst.height = size;
    const zoomFactor = 2.5;
    const sampleW = size / zoomFactor;
    const sampleH = size / zoomFactor;
    const cx = loupeInfo.xPct * src.width;
    const cy = loupeInfo.yPct * src.height;
    const sx = Math.max(0, Math.min(src.width - sampleW, cx - sampleW / 2));
    const sy = Math.max(0, Math.min(src.height - sampleH, cy - sampleH / 2));
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(src, sx, sy, sampleW, sampleH, 0, 0, size, size);
  }, [loupeInfo]);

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

  const handlePrintPdf = useCallback(() => {
    setShowPrintModal(true);
  }, []);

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
        if (radialMenu?.open) {
          e.preventDefault();
          setRadialMenu(null);
          return;
        }
        if (showOverflowMenu) {
          e.preventDefault();
          setShowOverflowMenu(false);
          return;
        }
        if (showCustomizeRibbon) {
          e.preventDefault();
          setShowCustomizeRibbon(false);
          return;
        }
        if (selectedAnnotationId) {
          e.preventDefault();
          setSelectedAnnotationId(null);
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
        showThumbSplitMbModal ||
        showCustomizeRibbon
      )
        return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod) {
        const k = e.key.toLowerCase();
        if (k === 'z' && !e.shiftKey) {
          if (viewerUndoStack.length > 0) {
            e.preventDefault();
            void handleViewerUndo();
            return;
          }
        }
        if (k === 'y' || (k === 'z' && e.shiftKey)) {
          if (viewerRedoStack.length > 0) {
            e.preventDefault();
            void handleViewerRedo();
            return;
          }
        }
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
      } else if (!mod && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setShowMarkupBar(true);
        setTextSelectEnabled(false);
        setViewerTool((cur) => (cur === 'markup-highlight' ? 'none' : 'markup-highlight'));
      } else if (!mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setViewerTool('none');
        setTextSelectEnabled(false);
      } else if (!mod && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setShowMeasureBar((v) => !v);
        setTextSelectEnabled(false);
        setViewerTool((cur) => (cur === 'measure-distance' ? 'none' : 'measure-distance'));
      } else if (!mod && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setTextSelectEnabled(false);
        setViewerTool((cur) => (cur === 'loupe' ? 'none' : 'loupe'));
      } else if (!mod && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setReflowInitialText(null);
        setShowReflowModal(true);
      } else if (!mod && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        const nextR = !(showRulers || showGrid);
        setShowRulers(nextR);
        setShowGrid(nextR);
        onUpdateSettings?.({ showRulers: nextR, showGrid: nextR });
        announceAction(nextR ? 'Rulers and grid enabled' : 'Rulers and grid disabled');
      } else if (e.key === ' ') {
        e.preventDefault();
        if (viewMode === 'continuous' && c) {
          c.scrollBy({ top: e.shiftKey ? -420 : 420, behavior: 'smooth' });
        } else {
          jumpToPage(currentPage + (e.shiftKey ? -pageStep : pageStep));
        }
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
    showCustomizeRibbon,
    showOverflowMenu,
    radialMenu,
    selectedAnnotationId,
    thumbBusy,
    isFullscreen,
    viewMode,
    currentPage,
    doc.pageCount,
    defaultPageDims.width,
    jumpToPage,
    handlePrintPdf,
    viewerUndoStack.length,
    viewerRedoStack.length,
    handleViewerUndo,
    handleViewerRedo,
    showRulers,
    showGrid,
    onUpdateSettings,
    announceAction,
  ]);

  const handleQuickOverlayCreate = useCallback(
    async (overlay: Omit<AnnotationOverlay, 'id'>) => {
      pushViewerUndo();
      const id = `ov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const existing = doc.editorState?.annotations || [];
      const nextAnnotations: AnnotationOverlay[] = [...existing, { ...overlay, id }];
      await onUpdateDoc({
        ...doc,
        updatedAt: Date.now(),
        editorState: {
          replacements: doc.editorState?.replacements || [],
          addedTexts: doc.editorState?.addedTexts || [],
          addedImages: doc.editorState?.addedImages || [],
          annotations: nextAnnotations,
        },
      });
      if (overlay.kind === 'sticky') {
        setShowRightPane(true);
        setRightPaneTab('review');
      }
      if (!keepToolActive) {
        setViewerTool('none');
      }
      announceAction(language === 'bn' ? 'অ্যানোটেশন যুক্ত হয়েছে' : 'Annotation added');
    },
    [announceAction, doc, keepToolActive, language, onUpdateDoc, pushViewerUndo]
  );

  const handleUpdateReviewStatus = useCallback(
    async (id: string, status: 'open' | 'accepted' | 'rejected' | 'resolved') => {
      pushViewerUndo();
      const existing = doc.editorState?.annotations || [];
      const next = existing.map((ov) => (ov.id === id ? { ...ov, status } : ov));
      await onUpdateDoc({
        ...doc,
        updatedAt: Date.now(),
        editorState: {
          replacements: doc.editorState?.replacements || [],
          addedTexts: doc.editorState?.addedTexts || [],
          addedImages: doc.editorState?.addedImages || [],
          annotations: next,
        },
      });
    },
    [doc, onUpdateDoc, pushViewerUndo]
  );

  const handleAddReviewReply = useCallback(
    async (id: string, replyText: string) => {
      const existing = doc.editorState?.annotations || [];
      const next = existing.map((ov) =>
        ov.id === id
          ? {
              ...ov,
              replies: [
                ...(ov.replies || []),
                { id: `rep_${Date.now()}`, author: 'You', text: replyText, createdAt: Date.now() },
              ],
            }
          : ov
      );
      await onUpdateDoc({
        ...doc,
        updatedAt: Date.now(),
        editorState: {
          replacements: doc.editorState?.replacements || [],
          addedTexts: doc.editorState?.addedTexts || [],
          addedImages: doc.editorState?.addedImages || [],
          annotations: next,
        },
      });
    },
    [doc, onUpdateDoc]
  );

  const handleDeleteOverlayNote = useCallback(
    async (id: string) => {
      pushViewerUndo();
      const existing = doc.editorState?.annotations || [];
      const next = existing.filter((ov) => ov.id !== id);
      if (selectedAnnotationId === id) setSelectedAnnotationId(null);
      await onUpdateDoc({
        ...doc,
        updatedAt: Date.now(),
        editorState: {
          replacements: doc.editorState?.replacements || [],
          addedTexts: doc.editorState?.addedTexts || [],
          addedImages: doc.editorState?.addedImages || [],
          annotations: next,
        },
      });
      announceAction(language === 'bn' ? 'অ্যানোটেশন মুছে ফেলা হয়েছে' : 'Annotation deleted');
    },
    [announceAction, doc, language, onUpdateDoc, pushViewerUndo, selectedAnnotationId]
  );

  const handleCompleteDistanceMeasure = useCallback(
    async (
      pageNumber: number,
      p1: { xPct: number; yPct: number },
      p2: { xPct: number; yPct: number },
      dims: { width: number; height: number }
    ) => {
      if (viewerTool === 'measure-calibrate') {
        setCalibrationDraft({ pageNumber, p1, p2, dims });
        return;
      }
      pushViewerUndo();
      const pt1 = { x: p1.xPct, y: p1.yPct };
      const pt2 = { x: p2.xPct, y: p2.yPct };
      const calUnitsPerPt = doc.measurementCalibration?.unitsPerPdfPoint;
      const pointsPerUnit = calUnitsPerPt && calUnitsPerPt > 0 ? 1 / calUnitsPerPt : undefined;
      const val = computeDistanceUnits(
        pt1,
        pt2,
        dims.width,
        dims.height,
        measureUnit,
        pointsPerUnit
      );
      const item: PdfMeasurementItem = {
        id: `meas_${Date.now()}`,
        pageNumber,
        kind: 'distance',
        points: [pt1, pt2],
        unit: measureUnit,
        unitsPerPdfPoint: calUnitsPerPt || 0,
        label: formatMeasurementLabel(val, measureUnit, 'distance'),
        createdAt: Date.now(),
      };
      await onUpdateDoc({
        ...doc,
        updatedAt: Date.now(),
        measurements: [...(doc.measurements || []), item],
      });
      if (!keepToolActive) {
        setViewerTool('none');
      }
      announceAction(`Measured ${item.label}`);
    },
    [announceAction, viewerTool, measureUnit, doc, keepToolActive, onUpdateDoc, pushViewerUndo]
  );

  const handleAddPolyVertex = useCallback(
    async (
      pageNumber: number,
      pt: { xPct: number; yPct: number },
      dims: { width: number; height: number },
      finish = false
    ) => {
      const basePts = activePolyPage === pageNumber ? activePolyPoints : [];
      const nextPts = [...basePts, pt];
      if (!finish) {
        setActivePolyPage(pageNumber);
        setActivePolyPoints(nextPts);
        return;
      }
      setActivePolyPoints([]);
      setActivePolyPage(0);
      const kind = viewerTool === 'measure-area' ? 'area' : 'perimeter';
      if (kind === 'area' && nextPts.length < 3) return;
      if (kind === 'perimeter' && nextPts.length < 2) return;
      pushViewerUndo();
      const normPts = nextPts.map((p) => ({ x: p.xPct, y: p.yPct }));
      const calUnitsPerPt = doc.measurementCalibration?.unitsPerPdfPoint;
      const pointsPerUnit = calUnitsPerPt && calUnitsPerPt > 0 ? 1 / calUnitsPerPt : undefined;
      const val =
        kind === 'area'
          ? computePolygonAreaUnits(
              normPts,
              dims.width,
              dims.height,
              measureUnit,
              pointsPerUnit
            )
          : computePolylineLengthUnits(
              normPts,
              dims.width,
              dims.height,
              measureUnit,
              pointsPerUnit
            );
      const item: PdfMeasurementItem = {
        id: `meas_${Date.now()}`,
        pageNumber,
        kind,
        points: normPts,
        unit: measureUnit,
        unitsPerPdfPoint: calUnitsPerPt || 0,
        label: formatMeasurementLabel(val, measureUnit, kind),
        createdAt: Date.now(),
      };
      await onUpdateDoc({
        ...doc,
        updatedAt: Date.now(),
        measurements: [...(doc.measurements || []), item],
      });
      if (!keepToolActive) {
        setViewerTool('none');
      }
      announceAction(`Measured ${item.label}`);
    },
    [
      activePolyPage,
      activePolyPoints,
      announceAction,
      doc,
      keepToolActive,
      measureUnit,
      onUpdateDoc,
      pushViewerUndo,
      viewerTool,
    ]
  );

  const handleApplyTrueRedactions = async () => {
    if (pendingRedactions.length === 0 || applyingRedaction) return;
    pushViewerUndo();
    setApplyingRedaction(true);
    try {
      const res = await trueRedactPdfBytes(effectivePdfBytes, pendingRedactions);
      const thumb = await renderPageThumbnail(res.bytes, 1, 200).catch(() => doc.thumbnailDataUrl);
      const now = Date.now();
      setPendingRedactions([]);
      await onUpdateDoc({
        ...doc,
        origin: 'edited',
        updatedAt: now,
        sizeBytes: res.bytes.byteLength,
        thumbnailDataUrl: thumb,
        pdfBytes: cloneBuffer(res.bytes),
        basePdfBytes: undefined,
        editorState: undefined,
        versions: [
          {
            id: `ver_redact_${now}`,
            timestamp: now,
            note: `True Redacted ${res.redactionCount} region(s) across ${res.redactedPages.length} page(s)`,
            sizeBytes: res.bytes.byteLength,
            pdfBytes: cloneBuffer(res.bytes),
          },
          ...doc.versions,
        ],
      });
      setViewerTool('none');
      setShowMarkupBar(false);
      emitAppToast({
        message:
          language === 'bn'
            ? `${res.redactionCount}টি অংশ স্থায়ীভাবে রিড্যাক্ট হয়েছে।`
            : `Permanently redacted ${res.redactionCount} region(s) & purged underlying text.`,
        variant: 'success',
      });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'True redaction failed.',
        variant: 'error',
      });
    } finally {
      setApplyingRedaction(false);
    }
  };

  const handleTextSelectionUp = useCallback((pageNumber: number, e: React.MouseEvent | React.TouchEvent) => {
    setTimeout(() => {
      const sel = window.getSelection();
      const text = sel?.toString().trim() || '';
      if (!text) {
        setTextSelectionPopover(null);
        return;
      }
      const clientX = 'clientX' in e ? e.clientX : e.changedTouches?.[0]?.clientX || 180;
      const clientY = 'clientY' in e ? e.clientY : e.changedTouches?.[0]?.clientY || 140;
      setTextSelectionPopover({
        text: text.slice(0, 1200),
        x: Math.max(16, Math.min(window.innerWidth - 260, clientX - 110)),
        y: Math.max(54, clientY - 50),
        pageNumber,
      });
    }, 10);
  }, []);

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
    const cadScaleLabel = doc.measurementCalibration?.unitsPerPdfPoint
      ? `Cal · ${doc.measurementCalibration.unit}`
      : `1:1 · ${measureUnit}`;
    const signatureStatus =
      sigVerifyResult?.status || (doc.digitalSignature ? 'valid' : 'unsigned');
    emitWorkspaceTelemetry({
      currentPage,
      pageCount: doc.pageCount,
      scale,
      viewMode,
      readingMode,
      pageWidthPt: defaultPageDims.width,
      pageHeightPt: defaultPageDims.height,
      fileSizeBytes: doc.sizeBytes || effectivePdfBytes.byteLength,
      hasUnsavedChanges: false,
      showRulers,
      showGrid,
      orthoSnap,
      cadScaleLabel,
      ocgTotalCount: ocgLayers.length,
      ocgHiddenCount: hiddenOcgIds.length,
      signatureStatus,
      cursorUnitPos,
      activePreset,
      canUndo: viewerUndoStack.length > 0,
      canRedo: viewerRedoStack.length > 0,
      activeTool: textSelectEnabled && viewerTool === 'none' ? 'selectText' : viewerTool === 'none' ? 'hand' : viewerTool,
      leftRailOpen: showLeftRail,
      rightPaneOpen: showRightPane,
      splitViewEnabled,
      formFillMode,
      formFieldCount: formFields.length,
      textSelectEnabled,
    });
  }, [
    currentPage,
    doc.pageCount,
    doc.sizeBytes,
    doc.measurementCalibration,
    doc.digitalSignature,
    effectivePdfBytes.byteLength,
    measureUnit,
    scale,
    viewMode,
    readingMode,
    defaultPageDims.width,
    defaultPageDims.height,
    showRulers,
    showGrid,
    orthoSnap,
    ocgLayers.length,
    hiddenOcgIds.length,
    sigVerifyResult?.status,
    cursorUnitPos,
    activePreset,
    viewerUndoStack.length,
    viewerRedoStack.length,
    viewerTool,
    textSelectEnabled,
    showLeftRail,
    showRightPane,
    splitViewEnabled,
    formFillMode,
    formFields.length,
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
    (cmd: WorkspaceCommandType, payload?: WorkspaceCommandPayload) => void
  >(() => {});
  viewerCommandRef.current = (cmd, payload) => {
    switch (cmd) {
      case 'undo':
        void handleViewerUndo();
        break;
      case 'redo':
        void handleViewerRedo();
        break;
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
      case 'prevPage':
        jumpToPage(currentPage - 1);
        break;
      case 'nextPage':
        jumpToPage(currentPage + 1);
        break;
      case 'jumpPage': {
        const targetPage = payload?.page ?? payload?.pageNumber;
        if (typeof targetPage === 'number' && !Number.isNaN(targetPage)) {
          jumpToPage(targetPage);
        }
        break;
      }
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
        setShowSearch((v) => !v);
        break;
      case 'rotate':
      case 'rotateRight':
        void handleThumbRotatePages(controlTargetPages, 90);
        break;
      case 'rotateLeft':
        void handleThumbRotatePages(controlTargetPages, -90);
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
      case 'copyPageText':
        setShowTextModal(true);
        break;
      case 'openReflow':
        setReflowInitialText(null);
        setShowReflowModal(true);
        break;
      case 'toggleBookmark':
        void toggleBookmark();
        break;
      case 'toggleSplitView':
        setSplitViewEnabled((v) => !v);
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
      case 'toggleRulers': {
        const nextR = !showRulers;
        setShowRulers(nextR);
        onUpdateSettings?.({ showRulers: nextR });
        break;
      }
      case 'toggleGrid': {
        const nextG = !showGrid;
        setShowGrid(nextG);
        onUpdateSettings?.({ showGrid: nextG });
        break;
      }
      case 'toggleOrthoSnap': {
        const nextO = !orthoSnap;
        setOrthoSnap(nextO);
        onUpdateSettings?.({ orthoSnap: nextO });
        break;
      }
      case 'openMeasureCalibrate':
        setShowMarkupBar(false);
        setShowMeasureBar(true);
        setTextSelectEnabled(false);
        setViewerTool('measure-calibrate');
        break;
      case 'openInfoTab':
        setShowRightPane(true);
        setRightPaneTab('info');
        break;
      case 'openOutlineTab':
        setShowRightPane(true);
        setRightPaneTab('outline');
        break;
      case 'openMarksTab':
        setShowRightPane(true);
        setRightPaneTab('marks');
        break;
      case 'openLayersTab':
        setShowRightPane(true);
        setRightPaneTab('layers');
        break;
      case 'openReviewTab':
        setShowRightPane(true);
        setRightPaneTab('review');
        break;
      case 'openCustomizeRibbon':
        setShowCustomizeRibbon(true);
        break;
      case 'insertBlankPage':
        setInsertModalState({
          open: true,
          config: { mode: 'blank', anchorPage: currentPage, position: 'after' },
        });
        break;
      case 'insertPdfPage':
        setInsertModalState({
          open: true,
          config: { mode: 'pdf', anchorPage: currentPage, position: 'after' },
        });
        break;
      case 'insertImagePage':
        setInsertModalState({
          open: true,
          config: { mode: 'image', anchorPage: currentPage, position: 'after' },
        });
        break;
      case 'deleteCurrentPage':
        if (doc.pageCount > 1) handleThumbRequestDeletePages(controlTargetPages);
        break;
      case 'extractCurrentPage':
        setExtractModalPages(controlTargetPages);
        break;
      case 'toggleFormFill':
        setFormFillMode((v) => !v);
        break;
      case 'openFormList':
        setShowFormListModal(true);
        break;
      case 'saveFilledForm':
        void handleSaveFilledForm(false);
        break;
      case 'applyPreset':
        if (payload?.preset) applyWorkspacePreset(payload.preset);
        break;
      case 'setViewerTool': {
        const tool = payload?.tool || 'hand';
        if (tool === 'hand') {
          setViewerTool('none');
          setTextSelectEnabled(false);
        } else if (tool === 'selectText') {
          setViewerTool('none');
          setTextSelectEnabled(true);
        } else if (tool === 'loupe') {
          setTextSelectEnabled(false);
          setLoupeInfo(null);
          setViewerTool('loupe');
        } else if (tool === 'highlight') {
          setShowMeasureBar(false);
          setShowMarkupBar(true);
          setTextSelectEnabled(false);
          setViewerTool('markup-highlight');
        } else if (tool === 'underline') {
          setShowMeasureBar(false);
          setShowMarkupBar(true);
          setTextSelectEnabled(false);
          setViewerTool('markup-underline');
        } else if (tool === 'note') {
          setShowMeasureBar(false);
          setShowMarkupBar(true);
          setTextSelectEnabled(false);
          setViewerTool('markup-note');
        } else if (tool === 'ink') {
          setShowMeasureBar(false);
          setShowMarkupBar(true);
          setTextSelectEnabled(false);
          setViewerTool('markup-ink');
        } else if (tool === 'redact') {
          setShowMeasureBar(false);
          setShowMarkupBar(true);
          setTextSelectEnabled(false);
          setViewerTool('markup-redact');
        } else if (tool === 'measure_distance') {
          setShowMarkupBar(false);
          setShowMeasureBar(true);
          setTextSelectEnabled(false);
          setViewerTool('measure-distance');
        } else if (tool === 'measure_area') {
          setShowMarkupBar(false);
          setShowMeasureBar(true);
          setTextSelectEnabled(false);
          setViewerTool('measure-area');
        }
        break;
      }
    }
  };

  useEffect(() => {
    const onCmd = (e: Event) => {
      const detail = (
        e as CustomEvent<{ command?: WorkspaceCommandType; payload?: WorkspaceCommandPayload }>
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
  const isTouchRibbon = toolbarDensityState === 'touch' || isMobileMode;
  const ribbonIconBtnCls = `${
    isTouchRibbon ? 'h-9 w-9 min-w-[36px]' : 'h-7 w-7'
  } rounded-[5px] flex items-center justify-center shrink-0 transition-colors disabled:opacity-35`;
  const isPinned = (id: string) => pinnedTools.includes(id);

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
      {/* Slim Mobile/Tablet Quick Canvas Bar (Desktop uses top 10-Tab Ribbon + Bottom Status Bar) */}
      {!isFullscreen && !isDesktopMode && (
        <header className="flex items-center justify-between gap-2 px-2.5 h-[38px] bg-white dark:bg-[#131823] border-b border-slate-200 dark:border-[#222A3A] shrink-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close document"
              className="h-8 px-2 rounded-md hover:bg-slate-100 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 flex items-center gap-1 text-xs font-semibold shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowLeftRail((v) => !v)}
              aria-label="Toggle Pages Panel"
              className={`h-8 w-8 rounded-md flex items-center justify-center ${
                showLeftRail
                  ? 'bg-[#4F46E5]/15 text-[#4F46E5] dark:text-[#A5B4FC]'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1 text-xs font-mono-nums text-slate-700 dark:text-slate-200">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => jumpToPage(currentPage - 1)}
              aria-label="Previous Page"
              className="w-7 h-7 rounded-md flex items-center justify-center disabled:opacity-35"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-1 font-semibold">
              {currentPage} / {doc.pageCount}
            </span>
            <button
              type="button"
              disabled={currentPage >= doc.pageCount}
              onClick={() => jumpToPage(currentPage + 1)}
              aria-label="Next Page"
              className="w-7 h-7 rounded-md flex items-center justify-center disabled:opacity-35"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowSearch((v) => !v)}
              aria-label="Search in PDF"
              className={`h-8 w-8 flex items-center justify-center rounded-md ${
                showSearch
                  ? 'bg-[#4F46E5]/15 text-[#4F46E5] dark:text-[#A5B4FC]'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowRightPane((v) => !v)}
              aria-label={language === 'bn' ? 'তথ্য ও কন্ট্রোল' : 'Document Info'}
              className={`h-8 w-8 flex items-center justify-center rounded-md ${
                showRightPane
                  ? 'bg-[#4F46E5] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
              }`}
            >
              <Info className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {/* Hide duplicate viewer ribbon since Windows Desktop & Android Shell now provide the unified 10-Tab Ribbon */}
      {false && !isFullscreen && (
        <div
          role="toolbar"
          aria-label={language === 'bn' ? 'ইউনিভার্সাল পিডিএফ কন্ট্রোল রিবন' : 'Universal PDF Viewer Ribbon'}
          onKeyDown={handleToolbarArrowKeyDown}
          className={`flex items-center justify-between gap-1 px-2 ${
            isTouchRibbon ? 'h-[46px]' : 'h-[40px]'
          } bg-[#F5F7FA] dark:bg-[#161A23] border-b border-slate-300/80 dark:border-[#252D3B] shrink-0 overflow-x-auto no-scrollbar select-none`}
        >
          {/* Left Group: Thumbnail Panel, Undo/Redo, Cursor Mode, Markup, CAD Measure, Rulers */}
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

            <button
              type="button"
              disabled={viewerUndoStack.length === 0}
              onClick={() => void handleViewerUndo()}
              title={language === 'bn' ? 'আন্ডু (Ctrl+Z)' : 'Undo Viewer Action (Ctrl+Z)'}
              aria-label="Undo"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={viewerRedoStack.length === 0}
              onClick={() => void handleViewerRedo()}
              title={language === 'bn' ? 'রিডু (Ctrl+Y)' : 'Redo Viewer Action (Ctrl+Y)'}
              aria-label="Redo"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0" />

            <button
              type="button"
              onClick={() => {
                setViewerTool('none');
                setTextSelectEnabled(false);
              }}
              title={language === 'bn' ? 'হ্যান্ড প্যান টুল (V)' : 'Hand Pan Tool (V)'}
              aria-label="Hand Pan Tool"
              className={`${ribbonIconBtnCls} ${
                !textSelectEnabled && viewerTool === 'none'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setViewerTool('none');
                setTextSelectEnabled(true);
              }}
              title={t.viewer.textSelect}
              aria-label={t.viewer.textSelect}
              className={`${ribbonIconBtnCls} ${
                textSelectEnabled && viewerTool === 'none'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <TextCursorInput className="w-3.5 h-3.5" />
            </button>

            {isPinned('markup') && (
              <button
                type="button"
                onClick={() => {
                  const next = !showMarkupBar;
                  setShowMarkupBar(next);
                  setTextSelectEnabled(false);
                  if (next) {
                    setShowMeasureBar(false);
                    if (!viewerTool.startsWith('markup-')) setViewerTool('markup-highlight');
                  } else if (viewerTool.startsWith('markup-')) {
                    setViewerTool('none');
                  }
                }}
                title={language === 'bn' ? 'কুইক মার্কআপ ও রিড্যাক্ট (H)' : 'Quick Markup & Redact (H)'}
                aria-label="Quick Markup"
                className={`${ribbonIconBtnCls} ${
                  showMarkupBar
                    ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
              </button>
            )}
            {isPinned('measure') && (
              <button
                type="button"
                onClick={() => {
                  const next = !showMeasureBar;
                  setShowMeasureBar(next);
                  setTextSelectEnabled(false);
                  if (next) {
                    setShowMarkupBar(false);
                    if (!viewerTool.startsWith('measure-')) setViewerTool('measure-distance');
                  } else if (viewerTool.startsWith('measure-')) {
                    setViewerTool('none');
                  }
                }}
                title={language === 'bn' ? 'CAD মাপজোক ও স্কেল (M)' : 'CAD Measure & Scale (M)'}
                aria-label="CAD Measure"
                className={`${ribbonIconBtnCls} ${
                  showMeasureBar
                    ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
                }`}
              >
                <Ruler className="w-3.5 h-3.5" />
              </button>
            )}
            {isPinned('loupe') && (
              <button
                type="button"
                onClick={() => {
                  setTextSelectEnabled(false);
                  setLoupeInfo(null);
                  setViewerTool((cur) => (cur === 'loupe' ? 'none' : 'loupe'));
                }}
                title={language === 'bn' ? 'লুপ জুম ২.৫x (L)' : 'Loupe Magnifier 2.5x (L)'}
                aria-label="Loupe Magnifier"
                className={`${ribbonIconBtnCls} ${
                  viewerTool === 'loupe'
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
            )}
            {isPinned('rulers') && (
              <button
                type="button"
                onClick={() => {
                  const next = !showRulers;
                  setShowRulers(next);
                  setShowGrid(next);
                  onUpdateSettings?.({ showRulers: next, showGrid: next });
                }}
                title={language === 'bn' ? 'রুলার ও গ্রিড (G)' : 'Rulers & Grid (G)'}
                aria-label="Toggle Rulers and Grid"
                className={`${ribbonIconBtnCls} ${
                  showRulers || showGrid
                    ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
                }`}
              >
                <Grid3x3 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Center Group: Page Navigation, Zoom & Fit, Page Layout, Rotation, Reading Theme */}
          <div className="flex items-center gap-0.5 shrink-0">
            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0 hidden sm:block" />

            <button
              type="button"
              onClick={() => jumpToPage(1)}
              disabled={currentPage <= 1}
              title={language === 'bn' ? 'প্রথম পৃষ্ঠা' : 'First Page'}
              aria-label="First Page"
              className={`${ribbonIconBtnCls} hidden md:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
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
              className={`${ribbonIconBtnCls} hidden md:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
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
              className={`${ribbonIconBtnCls} hidden sm:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <MoveHorizontal className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFitPage}
              title={t.viewer.fitPage}
              aria-label={t.viewer.fitPage}
              className={`${ribbonIconBtnCls} hidden sm:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Scan className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0 hidden md:block" />

            <button
              type="button"
              onClick={() => setViewMode('continuous')}
              title={t.viewer.continuous}
              aria-label={t.viewer.continuous}
              className={`${ribbonIconBtnCls} hidden md:flex ${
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
              className={`${ribbonIconBtnCls} hidden md:flex ${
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
              className={`${ribbonIconBtnCls} hidden md:flex ${
                viewMode === 'double'
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
            </button>

            {isPinned('rotate') && (
              <>
                <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-1 shrink-0 hidden lg:block" />
                <button
                  type="button"
                  disabled={thumbBusy}
                  onClick={() => void handleThumbRotatePages(controlTargetPages, -90)}
                  title={language === 'bn' ? 'বামে ৯০° ঘোরান' : 'Rotate Left 90°'}
                  aria-label="Rotate Left 90°"
                  className={`${ribbonIconBtnCls} hidden lg:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={thumbBusy}
                  onClick={() => void handleThumbRotatePages(controlTargetPages, 90)}
                  title={language === 'bn' ? 'ডানে ৯০° ঘোরান' : 'Rotate Right 90°'}
                  aria-label="Rotate Right 90°"
                  className={`${ribbonIconBtnCls} hidden lg:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            {isPinned('crop') && (
              <button
                type="button"
                onClick={openCropModal}
                title={t.viewer.cropPage}
                aria-label={t.viewer.cropPage}
                className={`${ribbonIconBtnCls} hidden lg:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
              >
                <Crop className="w-3.5 h-3.5" />
              </button>
            )}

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

          {/* Right Group: Mode Preset, Document Actions, Pinned Studio Tools, Overflow Menu, Right Panel */}
          <div className="flex items-center gap-0.5 shrink-0">
            <select
              value={activePreset}
              onChange={(e) =>
                applyWorkspacePreset(e.target.value as 'reader' | 'reviewer' | 'cad' | 'forms')
              }
              aria-label={language === 'bn' ? 'ওয়ার্কস্পেস প্রিসেট' : 'Workspace Mode Preset'}
              title={language === 'bn' ? 'কাজের ধরন প্রিসেট' : 'Workspace Mode Preset'}
              className="hidden sm:block h-[26px] px-1.5 mr-0.5 rounded-[4px] bg-white dark:bg-[#10141C] border border-slate-300/80 dark:border-[#2C3546] text-[11px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#2563EB] cursor-pointer shrink-0"
            >
              <option value="reader">{language === 'bn' ? 'রিডার মোড' : 'Reader'}</option>
              <option value="reviewer">{language === 'bn' ? 'রিভিউ মোড' : 'Reviewer'}</option>
              <option value="cad">{language === 'bn' ? 'CAD / প্রকৌশলী' : 'CAD / Engineer'}</option>
              <option value="forms">{language === 'bn' ? 'ফর্ম পূরণ' : 'Forms'}</option>
            </select>

            <button
              type="button"
              onClick={() => setShowSearch((v) => !v)}
              title={language === 'bn' ? 'খুঁজুন (Ctrl+F)' : 'Find in PDF (Ctrl+F)'}
              aria-label="Find in PDF"
              className={`${ribbonIconBtnCls} hidden sm:flex ${
                showSearch
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
            </button>

            {isPinned('bookmark') && (
              <button
                type="button"
                onClick={() => void toggleBookmark()}
                title={t.viewer.bookmark}
                aria-label={t.viewer.bookmark}
                className={`${ribbonIconBtnCls} hidden md:flex ${
                  isCurrentBookmarked
                    ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
                }`}
              >
                <Bookmark className={`w-3.5 h-3.5 ${isCurrentBookmarked ? 'fill-current' : ''}`} />
              </button>
            )}
            {isPinned('copyText') && (
              <button
                type="button"
                onClick={() => setShowTextModal(true)}
                title={t.viewer.copyText}
                aria-label={t.viewer.copyText}
                className={`${ribbonIconBtnCls} hidden md:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            )}
            {isPinned('split') && (
              <button
                type="button"
                onClick={() => setSplitViewEnabled((v) => !v)}
                title={language === 'bn' ? 'ডুয়াল স্প্লিট ভিউ' : 'Dual-Pane Split View'}
                aria-label="Split View"
                className={`${ribbonIconBtnCls} hidden md:flex ${
                  splitViewEnabled
                    ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
                }`}
              >
                <SplitSquareHorizontal className="w-3.5 h-3.5" />
              </button>
            )}
            {isPinned('reflow') && (
              <button
                type="button"
                onClick={() => {
                  setReflowInitialText(null);
                  setShowReflowModal(true);
                }}
                title={language === 'bn' ? 'রিফ্লো রিডার ও ভয়েস পাঠ (R)' : 'Reflow & Read Aloud (R)'}
                aria-label="Reflow and Read Aloud"
                className={`${ribbonIconBtnCls} hidden md:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
            )}
            {isPinned('print') && (
              <button
                type="button"
                onClick={() => handlePrintPdf()}
                title={language === 'bn' ? 'প্রিন্ট (Ctrl+P)' : 'Print PDF (Ctrl+P)'}
                aria-label="Print PDF"
                className={`${ribbonIconBtnCls} hidden lg:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
              >
                <Printer className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => void saveBufferToDeviceStorage(doc.pdfBytes, doc.name, 'application/pdf')}
              title={language === 'bn' ? 'ডাউনলোড / সেভ কপি' : 'Download / Save Copy'}
              aria-label="Download PDF"
              className={`${ribbonIconBtnCls} text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Download className="w-3.5 h-3.5" />
            </button>

            {isPinned('share') && (
              <button
                type="button"
                onClick={() => void handleShare()}
                title={t.viewer.share}
                aria-label={t.viewer.share}
                className={`${ribbonIconBtnCls} hidden lg:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
            )}

            {isPinned('edit') && (
              <button
                type="button"
                onClick={onOpenEditor}
                title={t.viewer.editMode}
                aria-label={t.viewer.editMode}
                className={`${ribbonIconBtnCls} text-[#2563EB] dark:text-cyan-400 hover:bg-[#2563EB]/12`}
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}
            {isPinned('organize') && (
              <button
                type="button"
                onClick={onOpenOrganizer}
                title={t.viewer.organize}
                aria-label={t.viewer.organize}
                className={`${ribbonIconBtnCls} hidden lg:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
              >
                <Layers className="w-3.5 h-3.5" />
              </button>
            )}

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
                onClick={() => void onSaveExternalToVault?.(doc)}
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
              ref={overflowBtnRef}
              type="button"
              onClick={() => {
                if (showOverflowMenu) {
                  setShowOverflowMenu(false);
                } else {
                  const rect = overflowBtnRef.current?.getBoundingClientRect();
                  setOverflowAnchor(
                    rect
                      ? {
                          top: rect.bottom + 4,
                          right: Math.max(8, window.innerWidth - rect.right),
                        }
                      : { top: 80, right: 12 }
                  );
                  setShowOverflowMenu(true);
                }
              }}
              aria-expanded={showOverflowMenu}
              title={language === 'bn' ? 'আরও কন্ট্রোল ও রিবন সেটিংস' : 'More Controls & Ribbon'}
              aria-label="More Controls"
              className={`${ribbonIconBtnCls} ${
                showOverflowMenu
                  ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-cyan-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10'
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen(true)}
              title={language === 'bn' ? 'পূর্ণ স্ক্রিন' : 'Fullscreen'}
              aria-label="Fullscreen"
              className={`${ribbonIconBtnCls} hidden sm:flex text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10`}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-300 dark:bg-[#2A3242] mx-0.5 shrink-0" />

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

      {/* Digital Signature Cryptographic Integrity Banner */}
      {!isFullscreen && sigVerifyResult && sigVerifyResult.status !== 'unsigned' && (
        <div
          className={`px-3 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium shrink-0 ${
            sigVerifyResult.status === 'valid'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            {sigVerifyResult.status === 'valid' ? (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            )}
            <span className="truncate">
              {sigVerifyResult.status === 'valid'
                ? `${language === 'bn' ? 'ডিজিটাল সিল যাচাইকৃত:' : 'Verified Signature:'} ${
                    sigVerifyResult.signerName
                  }${sigVerifyResult.signerOrg ? ` (${sigVerifyResult.signerOrg})` : ''}`
                : `${language === 'bn' ? 'সতর্কতা:' : 'Integrity Warning:'} ${sigVerifyResult.reason}`}
            </span>
          </span>
          {sigVerifyResult.keyFingerprint && (
            <span className="font-mono-nums text-[10px] opacity-80 shrink-0">
              ECDSA P-256 · {sigVerifyResult.keyFingerprint.slice(0, 14)}
            </span>
          )}
        </div>
      )}

      {/* Contextual Slim Quick-Markup Sub-Bar (with Swatches, Stroke, Opacity, Tool Lock, Undo/Redo) */}
      {!isFullscreen && showMarkupBar && (
        <div
          role="toolbar"
          aria-label={language === 'bn' ? 'মার্কআপ কন্ট্রোল বার' : 'Quick Markup Sub-bar'}
          onKeyDown={handleToolbarArrowKeyDown}
          className="px-3 min-h-[38px] py-1 bg-white dark:bg-[#121620] border-b border-slate-200 dark:border-[#252D3B] flex items-center justify-between gap-2 overflow-x-auto no-scrollbar shrink-0 text-[11px]"
        >
          <div className="flex items-center gap-1 shrink-0">
            {(
              [
                {
                  id: 'markup-highlight',
                  icon: <Highlighter className="w-3.5 h-3.5 text-amber-500" />,
                  label: language === 'bn' ? 'হাইলাইট' : 'Highlight',
                },
                {
                  id: 'markup-underline',
                  icon: <Underline className="w-3.5 h-3.5 text-rose-500" />,
                  label: language === 'bn' ? 'আন্ডারলাইন' : 'Underline',
                },
                {
                  id: 'markup-note',
                  icon: <MessageSquare className="w-3.5 h-3.5 text-amber-600" />,
                  label: language === 'bn' ? 'নোট' : 'Note',
                },
                {
                  id: 'markup-ink',
                  icon: <PenTool className="w-3.5 h-3.5 text-[#2563EB]" />,
                  label: language === 'bn' ? 'ফ্রিহ্যান্ড' : 'Ink Pen',
                },
                {
                  id: 'markup-redact',
                  icon: <Eraser className="w-3.5 h-3.5 text-slate-900 dark:text-slate-100" />,
                  label: language === 'bn' ? 'রিড্যাক্ট বক্স' : 'Redact Box',
                },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setViewerTool(btn.id)}
                className={`h-7 px-2 rounded-md border flex items-center gap-1 font-semibold transition-colors ${
                  viewerTool === btn.id
                    ? 'border-[#2563EB] bg-[#2563EB]/12 text-[#2563EB] dark:text-cyan-400'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {btn.icon}
                <span>{btn.label}</span>
              </button>
            ))}

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1 shrink-0" />

            <div className="flex items-center gap-1 px-1 shrink-0" aria-label="Markup color swatches">
              {['#FACC15', '#2563EB', '#EF4444', '#10B981', '#111827'].map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setMarkupColor(col)}
                  aria-label={`Select color ${col}`}
                  style={{ backgroundColor: col }}
                  className={`w-4 h-4 rounded-full border transition-transform ${
                    markupColor === col
                      ? 'ring-2 ring-[#2563EB] ring-offset-1 scale-110 border-white'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                />
              ))}
            </div>

            <select
              value={String(markupStrokeWidth)}
              onChange={(e) => setMarkupStrokeWidth(Number(e.target.value))}
              aria-label="Stroke Width"
              className="h-7 px-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] font-mono-nums text-slate-700 dark:text-slate-200"
            >
              {[1.5, 2.5, 4, 6].map((w) => (
                <option key={w} value={w}>
                  {w}px
                </option>
              ))}
            </select>

            <select
              value={String(markupOpacity)}
              onChange={(e) => setMarkupOpacity(Number(e.target.value))}
              aria-label="Markup Opacity"
              className="h-7 px-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] font-mono-nums text-slate-700 dark:text-slate-200"
            >
              <option value="0.35">35%</option>
              <option value="0.7">70%</option>
              <option value="0.9">90%</option>
              <option value="1">100%</option>
            </select>

            <button
              type="button"
              onClick={() => setKeepToolActive((v) => !v)}
              title={language === 'bn' ? 'টুল লক রাখুন' : 'Keep Tool Active'}
              className={`h-7 px-2 rounded-md border flex items-center gap-1 font-semibold ${
                keepToolActive
                  ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-cyan-400'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {keepToolActive ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              <span>{language === 'bn' ? 'লক' : 'Keep Active'}</span>
            </button>

            <label className="ml-0.5 flex items-center gap-1 px-2 h-7 rounded-md border border-slate-200 dark:border-slate-700 cursor-pointer text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={localPalmRejection}
                onChange={(e) => setLocalPalmRejection(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#2563EB]"
              />
              <span>{language === 'bn' ? 'পাম রিজেক্ট' : 'Stylus Only'}</span>
            </label>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={viewerUndoStack.length === 0}
              onClick={() => void handleViewerUndo()}
              title="Undo"
              aria-label="Undo Markup"
              className="h-7 w-7 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 disabled:opacity-35"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={viewerRedoStack.length === 0}
              onClick={() => void handleViewerRedo()}
              title="Redo"
              aria-label="Redo Markup"
              className="h-7 w-7 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 disabled:opacity-35"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            {pendingRedactions.length > 0 && (
              <button
                type="button"
                disabled={applyingRedaction}
                onClick={() => void handleApplyTrueRedactions()}
                className="h-7 px-2.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-bold flex items-center gap-1"
              >
                {applyingRedaction && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>
                  {language === 'bn'
                    ? `স্থায়ী রিড্যাক্ট (${pendingRedactions.length})`
                    : `Burn Redactions (${pendingRedactions.length})`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowMarkupBar(false);
                setViewerTool('none');
                setPendingRedactions([]);
              }}
              className="h-7 px-2 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold"
            >
              {language === 'bn' ? 'শেষ' : 'Done'}
            </button>
          </div>
        </div>
      )}

      {/* Contextual Slim CAD Measurement & Calibration Sub-Bar (with Ortho Snap, Rulers, Grid) */}
      {!isFullscreen && showMeasureBar && (
        <div
          role="toolbar"
          aria-label={language === 'bn' ? 'CAD মাপজোক কন্ট্রোল' : 'CAD Measure Sub-bar'}
          onKeyDown={handleToolbarArrowKeyDown}
          className="px-3 min-h-[38px] py-1 bg-white dark:bg-[#121620] border-b border-slate-200 dark:border-[#252D3B] flex items-center justify-between gap-2 overflow-x-auto no-scrollbar shrink-0 text-[11px]"
        >
          <div className="flex items-center gap-1 shrink-0">
            {(
              [
                { id: 'measure-distance', label: language === 'bn' ? 'দূরত্ব' : 'Distance' },
                { id: 'measure-perimeter', label: language === 'bn' ? 'পরিসীমা' : 'Perimeter' },
                { id: 'measure-area', label: language === 'bn' ? 'ক্ষেত্রফল' : 'Area' },
                { id: 'measure-calibrate', label: language === 'bn' ? 'স্কেল সেট' : 'Calibrate' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setActivePolyPoints([]);
                  setViewerTool(opt.id);
                }}
                className={`h-7 px-2 rounded-md border font-semibold ${
                  viewerTool === opt.id
                    ? 'border-[#2563EB] bg-[#2563EB]/12 text-[#2563EB] dark:text-cyan-400'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}

            <select
              value={measureUnit}
              onChange={(e) => setMeasureUnit(e.target.value as MeasurementUnit)}
              className="h-7 px-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-slate-800 dark:text-slate-200 font-mono-nums font-semibold"
            >
              {(['mm', 'cm', 'm', 'in', 'ft'] as MeasurementUnit[]).map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1 shrink-0" />

            <button
              type="button"
              onClick={() => {
                const next = !orthoSnap;
                setOrthoSnap(next);
                onUpdateSettings?.({ orthoSnap: next });
              }}
              title={language === 'bn' ? '৪৫°/৯০° অর্থো স্ন্যাপ (Shift)' : 'Ortho 45°/90° Snap (Shift)'}
              className={`h-7 px-2 rounded-md border flex items-center gap-1 font-semibold ${
                orthoSnap
                  ? 'border-[#2563EB] bg-[#2563EB]/12 text-[#2563EB] dark:text-cyan-400'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Magnet className="w-3 h-3" />
              <span>Ortho</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !showRulers;
                setShowRulers(next);
                onUpdateSettings?.({ showRulers: next });
              }}
              title={language === 'bn' ? 'পৃষ্ঠা রুলার' : 'Page Rulers'}
              className={`h-7 px-2 rounded-md border flex items-center gap-1 font-semibold ${
                showRulers
                  ? 'border-[#2563EB] bg-[#2563EB]/12 text-[#2563EB] dark:text-cyan-400'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Ruler className="w-3 h-3" />
              <span>{language === 'bn' ? 'রুলার' : 'Rulers'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !showGrid;
                setShowGrid(next);
                onUpdateSettings?.({ showGrid: next });
              }}
              title={language === 'bn' ? 'পৃষ্ঠা গ্রিড' : 'Page Grid'}
              className={`h-7 px-2 rounded-md border flex items-center gap-1 font-semibold ${
                showGrid
                  ? 'border-[#2563EB] bg-[#2563EB]/12 text-[#2563EB] dark:text-cyan-400'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Grid3x3 className="w-3 h-3" />
              <span>{language === 'bn' ? 'গ্রিড' : 'Grid'}</span>
            </button>

            {activePolyPoints.length >= 2 && (
              <button
                type="button"
                onClick={() =>
                  void handleAddPolyVertex(
                    activePolyPage || currentPage,
                    activePolyPoints[activePolyPoints.length - 1],
                    defaultPageDims,
                    true
                  )
                }
                className="h-7 px-2 rounded-md bg-emerald-600 text-white font-semibold"
              >
                {language === 'bn' ? 'মাপ শেষ করুন' : 'Finish Shape'}
              </button>
            )}

            {calibrationDraft && (
              <div className="flex items-center gap-1 ml-1 pl-2 border-l border-slate-200 dark:border-slate-700">
                <input
                  type="number"
                  step="any"
                  value={calibrationDistanceInput}
                  onChange={(e) => setCalibrationDistanceInput(e.target.value)}
                  className="w-16 h-7 px-1.5 rounded border border-[#2563EB] bg-white dark:bg-[#0B1120] font-mono-nums"
                />
                <span className="font-mono-nums">{measureUnit}</span>
                <button
                  type="button"
                  onClick={async () => {
                    const known = parseFloat(calibrationDistanceInput);
                    if (!known || known <= 0 || !calibrationDraft) return;
                    const distPt = Math.hypot(
                      (calibrationDraft.p2.xPct - calibrationDraft.p1.xPct) *
                        calibrationDraft.dims.width,
                      (calibrationDraft.p2.yPct - calibrationDraft.p1.yPct) *
                        calibrationDraft.dims.height
                    );
                    const unitsPerPdfPoint = known / Math.max(0.0001, distPt);
                    await onUpdateDoc({
                      ...doc,
                      updatedAt: Date.now(),
                      measurementCalibration: {
                        unitsPerPdfPoint,
                        unit: measureUnit,
                      },
                    });
                    setCalibrationDraft(null);
                    setViewerTool('measure-distance');
                    emitAppToast({
                      message:
                        language === 'bn'
                          ? 'CAD স্কেল ক্যালিব্রেশন সেভ হয়েছে।'
                          : `CAD scale calibrated (${known} ${measureUnit}).`,
                      variant: 'success',
                    });
                  }}
                  className="h-7 px-2 rounded bg-[#2563EB] text-white font-semibold"
                >
                  Apply
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(doc.measurements?.length || 0) > 0 && (
              <button
                type="button"
                onClick={() => {
                  pushViewerUndo();
                  void onUpdateDoc({ ...doc, measurements: [], updatedAt: Date.now() });
                }}
                className="h-7 px-2 rounded-md text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50 font-semibold"
              >
                {language === 'bn' ? `মুছুন (${doc.measurements?.length})` : `Clear (${doc.measurements?.length})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowMeasureBar(false);
                setViewerTool('none');
                setActivePolyPoints([]);
              }}
              className="h-7 px-2 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold"
            >
              {language === 'bn' ? 'শেষ' : 'Done'}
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

      {/* Docked Acrobat Three-Column Reader Workspace (Honors panelDockSide left/right) */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Sidebar: Pages Panel + Mini Action Toolbar */}
        {!isFullscreen &&
          (showLeftRail ? (
            <aside
              className={`flex w-[166px] sm:w-[188px] shrink-0 flex-col bg-[#F5F7FA] dark:bg-[#141924] border-slate-300/80 dark:border-[#242C3D] select-none ${
                panelDockSide === 'right' ? 'order-3 border-l' : 'order-1 border-r'
              }`}
            >
              <div className="px-2.5 py-2 border-b border-slate-200 dark:border-[#242C3D] flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[12.5px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {language === 'bn' ? 'পৃষ্ঠাসমূহ' : 'Pages'}
                  </span>
                  <span className="text-[10.5px] font-mono-nums text-slate-500 dark:text-slate-400">
                    ({doc.pageCount})
                  </span>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings?.({
                        panelDockSide: panelDockSide === 'right' ? 'left' : 'right',
                      })
                    }
                    title={language === 'bn' ? 'প্যানেল পাশে সরান' : 'Flip Panel Dock Side'}
                    aria-label="Flip dock side"
                    className="h-6 w-6 flex items-center justify-center rounded-[4px] text-slate-500 dark:text-slate-400 hover:bg-slate-200/80 dark:hover:bg-white/10"
                  >
                    <Pin className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLeftRail(false)}
                    title={language === 'bn' ? 'পৃষ্ঠা প্যানেল বন্ধ করুন' : 'Close Pages Panel'}
                    aria-label="Close Pages Panel"
                    className="h-6 w-6 flex items-center justify-center rounded-[4px] text-slate-500 dark:text-slate-400 hover:bg-slate-200/80 dark:hover:bg-white/10"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Pages Mini Toolbar matching reference design: Insert | Delete | Rot- | Rot+ | Organize */}
              <div className="px-2 py-1.5 border-b border-slate-200 dark:border-[#242C3D] flex items-center justify-between gap-0.5 bg-white/50 dark:bg-[#111620]">
                <button
                  type="button"
                  disabled={thumbBusy}
                  onClick={() =>
                    setInsertModalState({
                      open: true,
                      config: { mode: 'blank', anchorPage: currentPage, position: 'after' },
                    })
                  }
                  title={language === 'bn' ? 'নতুন পৃষ্ঠা যুক্ত করুন' : 'Insert Page'}
                  aria-label="Insert Page"
                  className="h-6 px-1.5 rounded-[4px] hover:bg-slate-200/80 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 flex items-center gap-0.5 disabled:opacity-40"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-[#4F46E5] dark:text-[#A5B4FC]" />
                </button>
                <button
                  type="button"
                  disabled={thumbBusy || doc.pageCount <= 1}
                  onClick={() => handleThumbRequestDeletePages(controlTargetPages)}
                  title={language === 'bn' ? 'পৃষ্ঠা মুছুন' : 'Delete Selected Page'}
                  aria-label="Delete Page"
                  className="h-6 w-6 rounded-[4px] hover:bg-rose-500/12 text-slate-600 dark:text-slate-300 hover:text-rose-500 flex items-center justify-center disabled:opacity-35"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={thumbBusy}
                  onClick={() => void handleThumbRotatePages(controlTargetPages, -90)}
                  title={language === 'bn' ? 'বামে ৯০° ঘোরান' : 'Rotate Left 90°'}
                  aria-label="Rotate Left 90°"
                  className="h-6 w-6 rounded-[4px] hover:bg-slate-200/80 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 flex items-center justify-center disabled:opacity-40"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={thumbBusy}
                  onClick={() => void handleThumbRotatePages(controlTargetPages, 90)}
                  title={language === 'bn' ? 'ডানে ৯০° ঘোরান' : 'Rotate Right 90°'}
                  aria-label="Rotate Right 90°"
                  className="h-6 w-6 rounded-[4px] hover:bg-slate-200/80 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 flex items-center justify-center disabled:opacity-40"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onOpenOrganizer}
                  title={language === 'bn' ? 'পেজ অর্গানাইজার স্টুডিও' : 'Open Page Organizer'}
                  aria-label="More Page Tools"
                  className="h-6 w-6 rounded-[4px] hover:bg-slate-200/80 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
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
            <aside
              className={`hidden sm:flex w-[40px] shrink-0 flex-col items-center py-2.5 gap-2 bg-[#F5F7FA] dark:bg-[#141924] border-slate-300/80 dark:border-[#242C3D] select-none ${
                panelDockSide === 'right' ? 'order-3 border-l' : 'order-1 border-r'
              }`}
            >
              <button
                type="button"
                onClick={() => setShowLeftRail(true)}
                title={language === 'bn' ? 'পৃষ্ঠাসমূহ খুলুন' : 'Show Pages Panel'}
                aria-label="Show Pages Panel"
                className="w-8 h-8 flex items-center justify-center rounded-md bg-white dark:bg-[#1B2230] border border-slate-200 dark:border-[#2A3346] text-[#4F46E5] dark:text-[#A5B4FC] hover:bg-[#4F46E5]/10 shadow-xs transition-colors"
              >
                <Images className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowRightPane(true);
                  setRightPaneTab('marks');
                }}
                title={language === 'bn' ? 'বুকমার্কস' : 'Bookmarks'}
                aria-label="Show Bookmarks"
                className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-black/8 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400 transition-colors"
              >
                <Bookmark className="w-4 h-4" />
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
          className={`order-2 flex-1 overflow-auto ${textSelectEnabled ? 'cursor-text' : 'cursor-grab'}`}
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
                hiddenOcgGroupIds={hiddenOcgIds}
                pageAnnotations={(doc.editorState?.annotations || []).filter(
                  (ov) => ov.pageNumber === currentPage
                )}
                pageMeasurements={(doc.measurements || []).filter(
                  (m) => m.pageNumber === currentPage
                )}
                pendingRedactions={pendingRedactions.filter((r) => r.pageNumber === currentPage)}
                activeTool={viewerTool}
                stylusPalmRejection={localPalmRejection}
                measureUnit={measureUnit}
                unitsPerPdfPoint={doc.measurementCalibration?.unitsPerPdfPoint}
                showRulers={showRulers}
                showGrid={showGrid}
                orthoSnap={orthoSnap}
                markupColor={markupColor}
                markupStrokeWidth={markupStrokeWidth}
                markupOpacity={markupOpacity}
                selectedAnnotationId={selectedAnnotationId}
                onSelectAnnotation={setSelectedAnnotationId}
                onUpdateAnnotationStyle={(id, patch) => void handleUpdateAnnotationStyle(id, patch)}
                onDeleteAnnotation={(id) => void handleDeleteOverlayNote(id)}
                onOpenReviewForAnnotation={() => {
                  setShowRightPane(true);
                  setRightPaneTab('review');
                }}
                onCursorMoveUnit={setCursorUnitPos}
                onLongPressRadial={(pos) => setRadialMenu({ open: true, x: pos.x, y: pos.y })}
                onCreateAnnotation={(ov) => void handleQuickOverlayCreate(ov)}
                onCompleteDistanceMeasure={(pn, p1, p2, d) =>
                  void handleCompleteDistanceMeasure(pn, p1, p2, d)
                }
                onAddPolyVertex={(pn, pt, d, fin) => void handleAddPolyVertex(pn, pt, d, fin)}
                activePolyPoints={activePolyPoints}
                activePolyPage={activePolyPage}
                onQueueRedactionBox={(b) => {
                  pushViewerUndo();
                  setPendingRedactions((prev) => [...prev, b]);
                }}
                onLoupeInspect={setLoupeInfo}
                onTextSelectionUp={handleTextSelectionUp}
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
                    hiddenOcgGroupIds={hiddenOcgIds}
                    pageAnnotations={(doc.editorState?.annotations || []).filter(
                      (ov) => ov.pageNumber === pNum
                    )}
                    pageMeasurements={(doc.measurements || []).filter(
                      (m) => m.pageNumber === pNum
                    )}
                    pendingRedactions={pendingRedactions.filter((r) => r.pageNumber === pNum)}
                    activeTool={viewerTool}
                    stylusPalmRejection={localPalmRejection}
                    measureUnit={measureUnit}
                    unitsPerPdfPoint={doc.measurementCalibration?.unitsPerPdfPoint}
                    showRulers={showRulers}
                    showGrid={showGrid}
                    orthoSnap={orthoSnap}
                    markupColor={markupColor}
                    markupStrokeWidth={markupStrokeWidth}
                    markupOpacity={markupOpacity}
                    selectedAnnotationId={selectedAnnotationId}
                    onSelectAnnotation={setSelectedAnnotationId}
                    onUpdateAnnotationStyle={(id, patch) => void handleUpdateAnnotationStyle(id, patch)}
                    onDeleteAnnotation={(id) => void handleDeleteOverlayNote(id)}
                    onOpenReviewForAnnotation={() => {
                      setShowRightPane(true);
                      setRightPaneTab('review');
                    }}
                    onCursorMoveUnit={setCursorUnitPos}
                    onLongPressRadial={(pos) => setRadialMenu({ open: true, x: pos.x, y: pos.y })}
                    onCreateAnnotation={(ov) => void handleQuickOverlayCreate(ov)}
                    onCompleteDistanceMeasure={(pn, p1, p2, d) =>
                      void handleCompleteDistanceMeasure(pn, p1, p2, d)
                    }
                    onAddPolyVertex={(pn, pt, d, fin) => void handleAddPolyVertex(pn, pt, d, fin)}
                    activePolyPoints={activePolyPoints}
                    activePolyPage={activePolyPage}
                    onQueueRedactionBox={(b) => {
                      pushViewerUndo();
                      setPendingRedactions((prev) => [...prev, b]);
                    }}
                    onLoupeInspect={setLoupeInfo}
                    onTextSelectionUp={handleTextSelectionUp}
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
                  shouldRender={Math.abs(pNum - currentPage) <= 2 || visiblePages.has(pNum)}
                  hiddenOcgGroupIds={hiddenOcgIds}
                  pageAnnotations={(doc.editorState?.annotations || []).filter(
                    (ov) => ov.pageNumber === pNum
                  )}
                  pageMeasurements={(doc.measurements || []).filter(
                    (m) => m.pageNumber === pNum
                  )}
                  pendingRedactions={pendingRedactions.filter((r) => r.pageNumber === pNum)}
                  activeTool={viewerTool}
                  stylusPalmRejection={localPalmRejection}
                  measureUnit={measureUnit}
                  unitsPerPdfPoint={doc.measurementCalibration?.unitsPerPdfPoint}
                  showRulers={showRulers}
                  showGrid={showGrid}
                  orthoSnap={orthoSnap}
                  markupColor={markupColor}
                  markupStrokeWidth={markupStrokeWidth}
                  markupOpacity={markupOpacity}
                  selectedAnnotationId={selectedAnnotationId}
                  onSelectAnnotation={setSelectedAnnotationId}
                  onUpdateAnnotationStyle={(id, patch) => void handleUpdateAnnotationStyle(id, patch)}
                  onDeleteAnnotation={(id) => void handleDeleteOverlayNote(id)}
                  onOpenReviewForAnnotation={() => {
                    setShowRightPane(true);
                    setRightPaneTab('review');
                  }}
                  onCursorMoveUnit={setCursorUnitPos}
                  onLongPressRadial={(pos) => setRadialMenu({ open: true, x: pos.x, y: pos.y })}
                  onCreateAnnotation={(ov) => void handleQuickOverlayCreate(ov)}
                  onCompleteDistanceMeasure={(pn, p1, p2, d) =>
                    void handleCompleteDistanceMeasure(pn, p1, p2, d)
                  }
                  onAddPolyVertex={(pn, pt, d, fin) => void handleAddPolyVertex(pn, pt, d, fin)}
                  activePolyPoints={activePolyPoints}
                  activePolyPage={activePolyPage}
                  onQueueRedactionBox={(b) => {
                    pushViewerUndo();
                    setPendingRedactions((prev) => [...prev, b]);
                  }}
                  onLoupeInspect={setLoupeInfo}
                  onTextSelectionUp={handleTextSelectionUp}
                  registerPageRef={registerPageRef}
                  onPasswordRequired={() => setNeedsPasswordUnlock(true)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Independent Secondary Dual-Pane Split View */}
        {!isFullscreen && splitViewEnabled && (
          <div className="hidden md:flex order-2 flex-col w-[42%] max-w-[540px] border-l border-slate-300/80 dark:border-[#252D3B] bg-slate-100/70 dark:bg-[#0B0F17] overflow-hidden">
            <div className="px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141821] flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <SplitSquareHorizontal className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>{language === 'bn' ? 'স্প্লিট রেফারেন্স' : 'Split Reference'}</span>
              </span>
              <div className="flex items-center gap-1 font-mono-nums">
                <button
                  type="button"
                  disabled={splitPage <= 1}
                  onClick={() => setSplitPage((p) => Math.max(1, p - 1))}
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span>
                  {splitPage} / {doc.pageCount}
                </span>
                <button
                  type="button"
                  disabled={splitPage >= doc.pageCount}
                  onClick={() => setSplitPage((p) => Math.min(doc.pageCount, p + 1))}
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSplitViewEnabled(false)}
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-3 flex flex-col items-center">
              <LazyPageCanvas
                pdfBytes={effectivePdfBytes}
                pageNumber={Math.max(1, Math.min(doc.pageCount, splitPage))}
                scale={Math.min(1.1, scale)}
                renderScale={Math.min(1.1, renderScale)}
                rotation={extraRotation}
                readingMode={readingMode}
                textSelectEnabled={false}
                searchQuery=""
                formFillMode={false}
                pageFormFields={[]}
                formValues={{}}
                onFormValueChange={handleFormValueChange}
                isBookmarked={bookmarks.includes(splitPage)}
                defaultDims={defaultPageDims}
                shouldRender
                hiddenOcgGroupIds={hiddenOcgIds}
                registerPageRef={() => {}}
              />
            </div>
          </div>
        )}

        {/* Collapsible Right Inspector (Document Info / Controls / Outline / Marks / Review / Layers) */}
        {!isFullscreen && showRightPane && (
          <>
            <div
              onClick={() => setShowRightPane(false)}
              className="fixed inset-0 z-40 bg-black/45 sm:hidden"
            />
            <aside
              className={`fixed inset-y-0 z-50 w-[278px] sm:static sm:z-auto sm:w-[272px] shrink-0 flex flex-col bg-[#F5F7FA] dark:bg-[#141924] border-slate-300/80 dark:border-[#242C3D] select-none shadow-2xl sm:shadow-none ${
                panelDockSide === 'right'
                  ? 'left-0 order-1 border-r'
                  : 'right-0 order-3 border-l'
              }`}
            >
              <div className="px-3 py-2 border-b border-slate-200 dark:border-[#242C3D] flex items-center justify-between gap-1.5">
                <span className="text-[12.5px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {rightPaneTab === 'info'
                    ? language === 'bn'
                      ? 'ডকুমেন্ট তথ্য'
                      : 'Document Info'
                    : rightPaneTab === 'controls'
                    ? language === 'bn'
                      ? 'কন্ট্রোলসমূহ'
                      : 'Controls'
                    : rightPaneTab === 'outline'
                    ? language === 'bn'
                      ? 'সূচিপত্র'
                      : 'Outline'
                    : rightPaneTab === 'marks'
                    ? language === 'bn'
                      ? 'বুকমার্ক'
                      : 'Bookmarks'
                    : rightPaneTab === 'review'
                    ? language === 'bn'
                      ? 'মন্তব্য'
                      : 'Comments'
                    : language === 'bn'
                    ? 'লেয়ার'
                    : 'Layers'}
                </span>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings?.({
                        panelDockSide: panelDockSide === 'right' ? 'left' : 'right',
                      })
                    }
                    title={language === 'bn' ? 'ডক দিক পরিবর্তন' : 'Swap Dock Side'}
                    aria-label="Swap dock side"
                    className="w-6 h-6 rounded-[4px] hover:bg-slate-200 dark:hover:bg-white/10 flex items-center justify-center text-slate-500"
                  >
                    <Pin className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRightPane(false)}
                    aria-label="Close inspector panel"
                    className="w-6 h-6 rounded-[4px] hover:bg-slate-200 dark:hover:bg-white/10 flex items-center justify-center text-slate-500"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="px-2 py-1.5 border-b border-slate-200 dark:border-[#242C3D] flex items-center gap-0.5 bg-white/50 dark:bg-[#111620]">
                {(
                  [
                    {
                      id: 'info',
                      icon: <Info className="w-3 h-3 shrink-0" />,
                      label: language === 'bn' ? 'তথ্য' : 'Info',
                    },
                    {
                      id: 'controls',
                      icon: <SlidersHorizontal className="w-3 h-3 shrink-0" />,
                      label: language === 'bn' ? 'টুল' : 'Ctrl',
                    },
                    {
                      id: 'outline',
                      icon: <ListTree className="w-3 h-3 shrink-0" />,
                      label: language === 'bn' ? 'সূচি' : 'Out',
                    },
                    {
                      id: 'marks',
                      icon: <Bookmark className="w-3 h-3 shrink-0" />,
                      label: `${bookmarks.length}`,
                    },
                    {
                      id: 'review',
                      icon: <MessageSquare className="w-3 h-3 shrink-0" />,
                      label: `${reviewComments.length}`,
                    },
                    {
                      id: 'layers',
                      icon: <Layers className="w-3 h-3 shrink-0" />,
                      label: `${ocgLayers.length}`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRightPaneTab(tab.id)}
                    className={`flex-1 h-6 px-1 rounded-[4px] text-[10px] font-semibold flex items-center justify-center gap-0.5 transition-colors ${
                      rightPaneTab === tab.id
                        ? 'bg-[#4F46E5]/15 dark:bg-[#4F46E5]/30 text-[#4F46E5] dark:text-[#C7D2FE]'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab.icon}
                    <span className="truncate">{tab.label}</span>
                  </button>
                ))}
              </div>

              {rightPaneTab === 'info' ? (
                <div className="p-3 space-y-4 overflow-y-auto flex-1">
                  {/* File Summary Card */}
                  <div className="p-3 rounded-[10px] bg-white dark:bg-[#1B2230] border border-slate-200 dark:border-[#2A3346] flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-[8px] bg-[#4F46E5]/15 text-[#4F46E5] dark:text-[#A5B4FC] flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                    <p className="text-[12.5px] font-semibold text-slate-900 dark:text-white truncate">
                      {doc.name}
                    </p>
                  </div>

                  {/* Document Metadata Table */}
                  <div className="space-y-2 text-[11.5px]">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">
                        {language === 'bn' ? 'নাম:' : 'Name:'}
                      </span>
                      <span className="font-medium text-slate-900 dark:text-slate-100 text-right truncate max-w-[165px]">
                        {doc.name}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">
                        {language === 'bn' ? 'পৃষ্ঠা:' : 'Pages:'}
                      </span>
                      <span className="font-mono-nums font-semibold text-slate-900 dark:text-slate-100">
                        {doc.pageCount}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">
                        {language === 'bn' ? 'মাপ:' : 'Page Size:'}
                      </span>
                      <span className="font-mono-nums text-slate-900 dark:text-slate-100 text-right">
                        {(defaultPageDims.width / 72).toFixed(2)} ×{' '}
                        {(defaultPageDims.height / 72).toFixed(2)} in
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">
                        {language === 'bn' ? 'ফাইল সাইজ:' : 'File Size:'}
                      </span>
                      <span className="font-mono-nums text-slate-900 dark:text-slate-100">
                        {formatBytes(doc.sizeBytes || effectivePdfBytes.byteLength)}
                      </span>
                    </div>
                  </div>

                  {/* Quick Actions List */}
                  <div className="pt-3 border-t border-slate-200 dark:border-[#242C3D] space-y-2">
                    <h4 className="text-[12px] font-semibold text-slate-900 dark:text-slate-100">
                      {language === 'bn' ? 'দ্রুত কাজ' : 'Quick Actions'}
                    </h4>
                    <div className="space-y-1.5">
                      {[
                        {
                          id: 'qa-edit',
                          label: language === 'bn' ? 'টেক্সট এডিট করুন' : 'Edit Text',
                          icon: <Edit3 className="w-4 h-4 text-[#6366F1]" />,
                          onClick: onOpenEditor,
                        },
                        {
                          id: 'qa-extract',
                          label: language === 'bn' ? 'পৃষ্ঠা আলাদা করুন' : 'Extract Pages',
                          icon: <CopyPlus className="w-4 h-4 text-sky-500" />,
                          onClick: () => setExtractModalPages(controlTargetPages),
                        },
                        {
                          id: 'qa-word',
                          label: language === 'bn' ? 'ওয়ার্ডে রূপান্তর' : 'Export to Word',
                          icon: <FileText className="w-4 h-4 text-blue-500" />,
                          onClick: () =>
                            launchWorkspace({
                              type: 'toolRunner',
                              toolId: 'pdfToDocx',
                              preselectedDocId: doc.id,
                            }),
                        },
                        {
                          id: 'qa-organize',
                          label: language === 'bn' ? 'পৃষ্ঠা বিন্যাস' : 'Organize Pages',
                          icon: <Layers className="w-4 h-4 text-emerald-500" />,
                          onClick: onOpenOrganizer,
                        },
                        {
                          id: 'qa-props',
                          label: language === 'bn' ? 'ফাইল বৈশিষ্ট্য' : 'Document Properties',
                          icon: <Info className="w-4 h-4 text-slate-400" />,
                          onClick: () =>
                            window.dispatchEvent(new CustomEvent('pm-open-properties')),
                        },
                      ].map((qa) => (
                        <button
                          key={qa.id}
                          type="button"
                          onClick={qa.onClick}
                          className="w-full h-10 px-3 rounded-[8px] bg-white dark:bg-[#1B2230] hover:bg-slate-100 dark:hover:bg-[#232B3D] border border-slate-200 dark:border-[#2A3346] flex items-center justify-between gap-2 text-[12px] font-medium text-slate-800 dark:text-slate-100 transition-colors"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span className="w-6 h-6 rounded-[6px] bg-slate-100 dark:bg-[#141924] flex items-center justify-center shrink-0">
                              {qa.icon}
                            </span>
                            <span className="truncate">{qa.label}</span>
                          </span>
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : rightPaneTab === 'controls' ? (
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
              ) : rightPaneTab === 'marks' ? (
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
              ) : rightPaneTab === 'review' ? (
                <div className="p-2.5 overflow-y-auto flex-1">
                  <ViewerReviewPanelTab
                    items={reviewComments}
                    currentPage={currentPage}
                    language={language}
                    onJumpToPage={jumpToPage}
                    onAddNote={(txt, pageNum) =>
                      void handleQuickOverlayCreate({
                        kind: 'sticky',
                        pageNumber: pageNum,
                        x: defaultPageDims.width * 0.5,
                        y: defaultPageDims.height * 0.25,
                        width: 24,
                        height: 24,
                        color: '#F59E0B',
                        comment: txt,
                        author: 'You',
                        dateStr: new Date().toLocaleDateString(),
                        status: 'open',
                        replies: [],
                      })
                    }
                    onUpdateStatus={(id, st) => void handleUpdateReviewStatus(id, st)}
                    onAddReply={(id, txt) => void handleAddReviewReply(id, txt)}
                    onDeleteOverlayNote={(id) => void handleDeleteOverlayNote(id)}
                  />
                </div>
              ) : (
                <div className="p-2.5 overflow-y-auto flex-1">
                  <ViewerLayersPanelTab
                    layers={ocgLayers}
                    hiddenLayerIds={hiddenOcgIds}
                    language={language}
                    onToggleLayer={(id) =>
                      setHiddenOcgIds((prev) =>
                        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                      )
                    }
                    onShowAllLayers={() => setHiddenOcgIds([])}
                  />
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
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setRadialMenu({ open: true, x: r.left + r.width / 2, y: r.top - 80 });
                }}
                aria-label="Quick Radial Tools"
                title={language === 'bn' ? 'কুইক রেডিয়াল টুলস' : 'Quick Radial Tools'}
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-[#2563EB]/12 text-[#2563EB] dark:text-cyan-400"
              >
                <Sparkles className="w-3.5 h-3.5" />
              </button>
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

      {/* Loupe 2.5x Circular Magnifier Overlay */}
      {viewerTool === 'loupe' && loupeInfo && (
        <div
          style={{
            left: Math.min(window.innerWidth - 170, Math.max(12, loupeInfo.clientX + 22)),
            top: Math.min(window.innerHeight - 170, Math.max(54, loupeInfo.clientY - 76)),
          }}
          className="fixed z-50 pointer-events-none rounded-full border-2 border-[#2563EB] shadow-2xl overflow-hidden bg-white"
        >
          <canvas ref={loupeCanvasRef} className="block w-[152px] h-[152px]" />
          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[9px] font-mono-nums">
            2.5x
          </span>
        </div>
      )}

      {/* Floating Text-Selection Action Popover */}
      {textSelectionPopover && (
        <div
          style={{ left: textSelectionPopover.x, top: textSelectionPopover.y }}
          className="fixed z-50 flex items-center gap-1 p-1 rounded-xl bg-slate-900 text-white shadow-xl border border-slate-700 text-[11px] font-semibold"
        >
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(textSelectionPopover.text).catch(() => {});
              setTextSelectionPopover(null);
              emitAppToast({
                message: language === 'bn' ? 'টেক্সট কপি হয়েছে।' : 'Copied selected text.',
                variant: 'success',
              });
            }}
            className="px-2 py-1 rounded-lg hover:bg-white/15"
          >
            Copy
          </button>
          <button
            type="button"
            onClick={() => {
              void handleQuickOverlayCreate({
                kind: 'sticky',
                pageNumber: textSelectionPopover.pageNumber,
                x: defaultPageDims.width * 0.25,
                y: defaultPageDims.height * 0.25,
                width: 24,
                height: 24,
                color: '#FACC15',
                comment: textSelectionPopover.text,
                author: 'You',
                dateStr: new Date().toLocaleDateString(),
                status: 'open',
              });
              setTextSelectionPopover(null);
            }}
            className="px-2 py-1 rounded-lg hover:bg-white/15 text-amber-300"
          >
            Note
          </button>
          <button
            type="button"
            onClick={() => {
              setReflowInitialText(textSelectionPopover.text);
              setShowReflowModal(true);
              setTextSelectionPopover(null);
            }}
            className="px-2 py-1 rounded-lg hover:bg-white/15 text-cyan-300"
          >
            Speak
          </button>
          <button
            type="button"
            onClick={() => {
              setShowSearch(true);
              setSearchQuery(textSelectionPopover.text.slice(0, 60));
              setTextSelectionPopover(null);
            }}
            className="px-2 py-1 rounded-lg hover:bg-white/15"
          >
            Find
          </button>
          <button
            type="button"
            onClick={() => setTextSelectionPopover(null)}
            className="p-1 rounded-lg hover:bg-white/15 text-slate-400"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Universal Print & Plot Preview Modal */}
      <ViewerPrintModal
        open={showPrintModal}
        pdfBytes={effectivePdfBytes}
        docTitle={doc.name}
        totalPages={doc.pageCount}
        currentPage={currentPage}
        language={language}
        annotations={doc.editorState?.annotations || []}
        onClose={() => setShowPrintModal(false)}
      />

      {/* Mobile Text Reflow & Browser Read-Aloud Modal */}
      <ViewerReflowTtsModal
        open={showReflowModal}
        pdfBytes={effectivePdfBytes}
        totalPages={doc.pageCount}
        initialPage={currentPage}
        initialReadAloudText={reflowInitialText}
        language={language}
        onJumpToPage={jumpToPage}
        onClose={() => {
          setShowReflowModal(false);
          setReflowInitialText(null);
        }}
      />

      {/* Interactive Zoom Viewport Mini-Map */}
      {!isFullscreen && (
        <ZoomMiniMap
          scrollContainerRef={containerRef}
          scale={scale}
          pageWidthPt={defaultPageDims.width}
          pageHeightPt={defaultPageDims.height}
          dockSide={panelDockSide}
          currentPage={currentPage}
          totalPages={doc.pageCount}
          bottomOffsetClass={isMobileMode ? 'bottom-24' : 'bottom-8'}
        />
      )}

      {/* Fixed Ribbon Overflow Popover (unclipped by horizontal ribbon scroll) */}
      {showOverflowMenu && overflowAnchor && (
        <>
          <div
            className="fixed inset-0 z-[78]"
            onClick={() => setShowOverflowMenu(false)}
          />
          <div
            style={{ top: overflowAnchor.top, right: overflowAnchor.right }}
            className="fixed z-[79] w-60 rounded-xl bg-white dark:bg-[#131720] border border-slate-200 dark:border-[#2C3546] shadow-2xl p-1.5 text-xs space-y-0.5"
          >
            <button
              type="button"
              onClick={() => {
                setShowOverflowMenu(false);
                const next = !(showRulers || showGrid);
                setShowRulers(next);
                setShowGrid(next);
                onUpdateSettings?.({ showRulers: next, showGrid: next });
              }}
              className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between text-slate-700 dark:text-slate-200"
            >
              <span className="flex items-center gap-2">
                <Grid3x3 className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>{language === 'bn' ? 'রুলার ও গ্রিড (G)' : 'Rulers & Grid (G)'}</span>
              </span>
              {(showRulers || showGrid) && <Check className="w-3.5 h-3.5 text-[#2563EB]" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowOverflowMenu(false);
                const next = !orthoSnap;
                setOrthoSnap(next);
                onUpdateSettings?.({ orthoSnap: next });
              }}
              className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between text-slate-700 dark:text-slate-200"
            >
              <span className="flex items-center gap-2">
                <Magnet className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>{language === 'bn' ? 'অর্থো ৪৫°/৯০° স্ন্যাপ' : 'Ortho 45°/90° Snap'}</span>
              </span>
              {orthoSnap && <Check className="w-3.5 h-3.5 text-[#2563EB]" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowOverflowMenu(false);
                const next = toolbarDensityState === 'compact' ? 'touch' : 'compact';
                setToolbarDensityState(next);
                onUpdateSettings?.({ toolbarDensity: next });
              }}
              className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between text-slate-700 dark:text-slate-200"
            >
              <span className="flex items-center gap-2">
                <LayoutGrid className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  {toolbarDensityState === 'compact'
                    ? language === 'bn'
                      ? 'টাচ কমফোর্টেবল ডেনসিটি'
                      : 'Switch to Touch Density'
                    : language === 'bn'
                    ? 'কম্প্যাক্ট ডেস্কটপ ডেনসিটি'
                    : 'Switch to Compact Density'}
                </span>
              </span>
            </button>

            <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

            <button
              type="button"
              onClick={() => {
                setShowOverflowMenu(false);
                void handleThumbRotatePages(controlTargetPages, -90);
              }}
              className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'বামে ৯০° ঘোরান' : 'Rotate Left 90°'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowOverflowMenu(false);
                void handleThumbRotatePages(controlTargetPages, 90);
              }}
              className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'ডানে ৯০° ঘোরান' : 'Rotate Right 90°'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowOverflowMenu(false);
                openCropModal();
              }}
              className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
            >
              <Crop className="w-3.5 h-3.5" />
              <span>{t.viewer.cropPage}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowOverflowMenu(false);
                setSplitViewEnabled((v) => !v);
              }}
              className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
            >
              <SplitSquareHorizontal className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'ডুয়াল স্প্লিট ভিউ' : 'Dual-Pane Split View'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowOverflowMenu(false);
                handlePrintPdf();
              }}
              className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'প্রিন্ট পিডিএফ (Ctrl+P)' : 'Print PDF (Ctrl+P)'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowOverflowMenu(false);
                void handleShare();
              }}
              className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{t.viewer.share}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowOverflowMenu(false);
                window.dispatchEvent(new CustomEvent('pm-open-properties'));
              }}
              className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200"
            >
              <Info className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'ডকুমেন্ট প্রোপার্টিজ' : 'Document Properties'}</span>
            </button>

            <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

            <button
              type="button"
              onClick={() => {
                setShowOverflowMenu(false);
                setShowCustomizeRibbon(true);
              }}
              className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-[#2563EB]/10 text-[#2563EB] dark:text-cyan-400 font-semibold flex items-center gap-2"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'রিবন কাস্টমাইজ করুন...' : 'Customize Ribbon...'}</span>
            </button>
          </div>
        </>
      )}

      {/* Stylus & Touch Radial Quick-Tool Palette */}
      <StylusRadialPalette
        open={Boolean(radialMenu?.open)}
        x={radialMenu?.x || 0}
        y={radialMenu?.y || 0}
        actions={radialActions}
        onClose={() => setRadialMenu(null)}
      />

      {/* Quick-Access Ribbon Customizer Modal */}
      <CustomizeRibbonModal
        open={showCustomizeRibbon}
        language={language}
        pinnedTools={pinnedTools}
        density={toolbarDensityState}
        onSave={(nextPinned, nextDensity) => {
          setPinnedTools(nextPinned);
          setToolbarDensityState(nextDensity);
          onUpdateSettings?.({
            pinnedViewerTools: nextPinned,
            toolbarDensity: nextDensity,
          });
          announceAction('Ribbon customization saved');
        }}
        onClose={() => setShowCustomizeRibbon(false)}
      />

      <span className="sr-only" aria-live="polite">
        {liveAnnouncement}
      </span>
    </div>
  );
};
