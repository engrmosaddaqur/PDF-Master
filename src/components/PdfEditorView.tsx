import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpRight,
  ArrowUpToLine,
  Bold,
  Calendar,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  ClipboardPaste,
  Copy,
  Crop,
  Droplet,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  FolderKanban,
  FormInput,
  Hand,
  Highlighter,
  ImagePlus,
  Italic,
  Layers,
  LayoutGrid,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  MousePointer,
  MousePointer2,
  Move,
  PaintBucket,
  Paintbrush,
  PanelLeft,
  PanelRight,
  Pen,
  Pencil,
  PenTool,
  Pin,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  ScanText,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  Strikethrough,
  Trash2,
  Type as TypeIcon,
  Underline,
  Undo2,
  Ungroup,
  Unlock,
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react';
import type {
  AddedImageOverlay,
  AddedTextBox,
  AnnotationOverlay,
  AppLanguage,
  AppSettings,
  DocumentRecord,
  ExtractedTextRun,
  MeasurementUnit,
  PdfEditorState,
  PdfFontFamily,
  TextReplacementEdit,
} from '../types';
import { getT } from '../i18n/translations';
import { cloneEditorState } from '../services/storageService';
import {
  OFFICIAL_FONT_OPTIONS,
  applyPdfEditsToBytes,
  cancelCanvasRender,
  cloneBuffer,
  computeSha256Hex,
  computeStickyArrowGeometry,
  extractPageTextRuns,
  getFontCssStack,
  inferOfficialFontFromPdfName,
  isCorruptedOrLegacyBengaliRun,
  renderPageThumbnail,
  renderPageToCanvas,
} from '../services/pdfEngine';
import { detectOcrLineRuns } from '../services/ocrService';
import { saveBufferToDeviceStorage } from '../services/deviceFileActions';
import { SignatureModal } from './SignatureModal';
import {
  EditorLayerPanel,
  type SelectedElementRef,
  type UnifiedOverlayItem,
} from './EditorLayerPanel';
import {
  handleToolbarArrowKeyDown,
  PageRulersAndGridOverlay,
  pdfPointsToUnit,
  snapPointToGrid,
  snapPointToOrtho,
  StylusRadialPalette,
  ZoomMiniMap,
  type RadialToolAction,
} from './UniversalControlWidgets';
import { usePdfPinchZoom } from '../hooks/usePdfPinchZoom';
import { createEmptyEditorState, useEditorHistory } from '../hooks/useEditorHistory';
import { useUiMode } from '../hooks/useUiMode';
import {
  emitWorkspaceTelemetry,
  type WorkspaceCommandPayload,
  type WorkspaceCommandType,
} from '../services/desktopBridge';

interface PdfEditorViewProps {
  doc: DocumentRecord;
  language: AppLanguage;
  stylusPalmRejectionDefault?: boolean;
  panelDockSide?: 'left' | 'right';
  showRulersDefault?: boolean;
  showGridDefault?: boolean;
  orthoSnapDefault?: boolean;
  onUpdateSettings?: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
  onSaveNewVersion: (updatedDoc: DocumentRecord) => Promise<void>;
  onSaveAsCopy: (newDoc: DocumentRecord) => Promise<void>;
}

type EditorTool =
  | 'select'
  | 'pan'
  | 'editText'
  | 'addText'
  | 'addImage'
  | 'draw'
  | 'eraser'
  | 'highlight'
  | 'underline'
  | 'strike'
  | 'rect'
  | 'circle'
  | 'arrow'
  | 'whiteout'
  | 'redact'
  | 'sticky'
  | 'signature'
  | 'stamp'
  | 'formField';

type LayerAction =
  | 'forward'
  | 'backward'
  | 'front'
  | 'back'
  | 'behindContent'
  | 'frontContent';

function expandSelectionByGroups(
  snap: PdfEditorState,
  pg: number,
  baseRefs: SelectedElementRef[],
  opts?: { unlockedOnly?: boolean; visibleOnly?: boolean }
): SelectedElementRef[] {
  const unlockedOnly = opts?.unlockedOnly ?? true;
  const visibleOnly = opts?.visibleOnly ?? true;
  const groupIds = new Set<string>();
  const outMap = new Map<string, SelectedElementRef>();

  const canInclude = (item: { pageNumber: number; locked?: boolean; visible?: boolean }) => {
    if (item.pageNumber !== pg) return false;
    if (visibleOnly && item.visible === false) return false;
    if (unlockedOnly && item.locked) return false;
    return true;
  };

  for (const r of baseRefs) {
    if (r.kind === 'image') {
      const im = snap.addedImages.find((x) => x.id === r.id);
      if (!im || !canInclude(im)) continue;
      outMap.set(`image:${im.id}`, r);
      if (im.groupId) groupIds.add(im.groupId);
    } else if (r.kind === 'textBox') {
      const tb = snap.addedTexts.find((x) => x.id === r.id);
      if (!tb || !canInclude(tb)) continue;
      outMap.set(`textBox:${tb.id}`, r);
      if (tb.groupId) groupIds.add(tb.groupId);
    } else {
      const an = snap.annotations.find((x) => x.id === r.id);
      if (!an || !canInclude(an)) continue;
      outMap.set(`annotation:${an.id}`, r);
      if (an.groupId) groupIds.add(an.groupId);
    }
  }

  if (groupIds.size > 0) {
    for (const tb of snap.addedTexts) {
      if (tb.groupId && groupIds.has(tb.groupId) && canInclude(tb)) {
        outMap.set(`textBox:${tb.id}`, { kind: 'textBox', id: tb.id });
      }
    }
    for (const im of snap.addedImages) {
      if (im.groupId && groupIds.has(im.groupId) && canInclude(im)) {
        outMap.set(`image:${im.id}`, { kind: 'image', id: im.id });
      }
    }
    for (const an of snap.annotations) {
      if (an.groupId && groupIds.has(an.groupId) && canInclude(an)) {
        outMap.set(`annotation:${an.id}`, { kind: 'annotation', id: an.id });
      }
    }
  }

  return Array.from(outMap.values());
}

function getElementBounds(
  kind: SelectedElementRef['kind'],
  item: AddedTextBox | AddedImageOverlay | AnnotationOverlay
): { x: number; y: number; w: number; h: number } {
  if (kind === 'textBox') {
    const tb = item as AddedTextBox;
    const lineCount = Math.max(1, (tb.text || '').split('\n').length);
    return {
      x: tb.x,
      y: tb.y,
      w: Math.max(24, tb.width),
      h: Math.max(18, tb.fontSize * 1.42 * lineCount),
    };
  }
  if (kind === 'image') {
    const im = item as AddedImageOverlay;
    return { x: im.x, y: im.y, w: im.width, h: im.height };
  }
  const an = item as AnnotationOverlay;
  if (an.kind === 'freehand' && an.points && an.points.length > 0) {
    const xs = an.points.map((p) => p.x);
    const ys = an.points.map((p) => p.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    return {
      x: minX,
      y: minY,
      w: Math.max(10, Math.max(...xs) - minX),
      h: Math.max(10, Math.max(...ys) - minY),
    };
  }
  if (an.kind === 'arrow') {
    return {
      x: Math.min(an.x, an.x + an.width),
      y: Math.min(an.y, an.y + an.height),
      w: Math.max(10, Math.abs(an.width)),
      h: Math.max(10, Math.abs(an.height)),
    };
  }
  if (an.kind === 'sticky') {
    return { x: an.x, y: an.y, w: Math.max(84, an.width || 165), h: Math.max(44, an.height || 76) };
  }
  if (an.kind === 'stamp') {
    return { x: an.x, y: an.y, w: Math.max(72, an.width || 96), h: Math.max(22, an.height || 28) };
  }
  if (an.kind === 'formField') {
    return { x: an.x, y: an.y, w: Math.max(16, an.width || 140), h: Math.max(16, an.height || 24) };
  }
  return {
    x: an.x,
    y: an.y,
    w: Math.max(10, Math.abs(an.width)),
    h: Math.max(8, Math.abs(an.height)),
  };
}

function buildUnifiedPageItems(snap: PdfEditorState, pg: number): UnifiedOverlayItem[] {
  const items: UnifiedOverlayItem[] = [];
  snap.addedTexts.forEach((tb, i) => {
    if (tb.pageNumber === pg) {
      items.push({
        kind: 'textBox',
        id: tb.id,
        z: tb.zIndex ?? 1000 + i,
        order: i,
        behind: tb.layerPlacement === 'behind',
        item: tb,
      });
    }
  });
  snap.addedImages.forEach((im, i) => {
    if (im.pageNumber === pg) {
      items.push({
        kind: 'image',
        id: im.id,
        z: im.zIndex ?? 2000 + i,
        order: 100000 + i,
        behind: im.layerPlacement === 'behind',
        item: im,
      });
    }
  });
  snap.annotations.forEach((an, i) => {
    if (an.pageNumber === pg) {
      items.push({
        kind: 'annotation',
        id: an.id,
        z: an.zIndex ?? 3000 + i,
        order: 200000 + i,
        behind: an.layerPlacement === 'behind',
        item: an,
      });
    }
  });
  items.sort((a, b) => a.z - b.z || a.order - b.order);
  return items;
}

function getNextTopZIndex(snap: PdfEditorState, pg: number): number {
  const items = buildUnifiedPageItems(snap, pg);
  let maxZ = 3000;
  for (const it of items) {
    if (it.z > maxZ) maxZ = it.z;
  }
  return maxZ + 10;
}

function doesSnapContainElement(snap: PdfEditorState, sel: SelectedElementRef): boolean {
  if (sel.kind === 'image') return snap.addedImages.some((x) => x.id === sel.id);
  if (sel.kind === 'textBox') return snap.addedTexts.some((x) => x.id === sel.id);
  return snap.annotations.some((x) => x.id === sel.id);
}

function applyLayerActionToState(
  prev: PdfEditorState,
  pg: number,
  targets: SelectedElementRef[],
  action: LayerAction
): PdfEditorState {
  if (targets.length === 0) return prev;
  const targetKeys = new Set(targets.map((t) => `${t.kind}:${t.id}`));
  const isTarget = (u: UnifiedOverlayItem) => targetKeys.has(`${u.kind}:${u.id}`);

  const unified = buildUnifiedPageItems(prev, pg);
  let behindList = unified.filter((u) => u.behind);
  let frontList = unified.filter((u) => !u.behind);

  const placementUpdates = new Map<string, 'front' | 'behind'>();
  if (action === 'behindContent' || action === 'frontContent') {
    const nextPlacement = action === 'behindContent' ? 'behind' : 'front';
    for (const u of unified) {
      if (isTarget(u)) {
        placementUpdates.set(`${u.kind}:${u.id}`, nextPlacement);
        u.behind = nextPlacement === 'behind';
      }
    }
    const merged = [...behindList, ...frontList].sort((a, b) => a.z - b.z || a.order - b.order);
    behindList = merged.filter((u) => u.behind);
    frontList = merged.filter((u) => !u.behind);
  } else {
    const reorderPartition = (list: UnifiedOverlayItem[]): UnifiedOverlayItem[] => {
      if (list.length <= 1 || !list.some(isTarget)) return list;
      const arr = [...list];
      if (action === 'front') {
        return [...arr.filter((u) => !isTarget(u)), ...arr.filter(isTarget)];
      }
      if (action === 'back') {
        return [...arr.filter(isTarget), ...arr.filter((u) => !isTarget(u))];
      }
      if (action === 'forward') {
        for (let i = arr.length - 2; i >= 0; i--) {
          if (isTarget(arr[i]) && !isTarget(arr[i + 1])) {
            const tmp = arr[i];
            arr[i] = arr[i + 1];
            arr[i + 1] = tmp;
          }
        }
        return arr;
      }
      for (let i = 1; i < arr.length; i++) {
        if (isTarget(arr[i]) && !isTarget(arr[i - 1])) {
          const tmp = arr[i];
          arr[i] = arr[i - 1];
          arr[i - 1] = tmp;
        }
      }
      return arr;
    };
    behindList = reorderPartition(behindList);
    frontList = reorderPartition(frontList);
  }

  const zUpdates = new Map<string, number>();
  [...behindList, ...frontList].forEach((u, idx) => {
    zUpdates.set(`${u.kind}:${u.id}`, 100 + idx * 10);
  });

  return {
    ...prev,
    addedTexts: prev.addedTexts.map((tb) => {
      if (tb.pageNumber !== pg) return tb;
      const key = `textBox:${tb.id}`;
      const nz = zUpdates.get(key);
      const np = placementUpdates.get(key);
      if (nz === undefined && !np) return tb;
      return { ...tb, zIndex: nz ?? tb.zIndex, layerPlacement: np ?? tb.layerPlacement };
    }),
    addedImages: prev.addedImages.map((im) => {
      if (im.pageNumber !== pg) return im;
      const key = `image:${im.id}`;
      const nz = zUpdates.get(key);
      const np = placementUpdates.get(key);
      if (nz === undefined && !np) return im;
      return { ...im, zIndex: nz ?? im.zIndex, layerPlacement: np ?? im.layerPlacement };
    }),
    annotations: prev.annotations.map((an) => {
      if (an.pageNumber !== pg) return an;
      const key = `annotation:${an.id}`;
      const nz = zUpdates.get(key);
      const np = placementUpdates.get(key);
      if (nz === undefined && !np) return an;
      return { ...an, zIndex: nz ?? an.zIndex, layerPlacement: np ?? an.layerPlacement };
    }),
  };
}

const STAMP_PRESETS = [
  { id: 'DATE', label: 'DATE', color: '#2563EB' },
  { id: 'APPROVED', label: 'APPROVED', color: '#16A34A' },
  { id: 'CONFIDENTIAL', label: 'CONFIDENTIAL', color: '#DC2626' },
  { id: 'PAID', label: 'PAID', color: '#059669' },
  { id: 'DRAFT', label: 'DRAFT', color: '#D97706' },
  { id: 'RECEIVED', label: 'RECEIVED', color: '#0891B2' },
];

const PALETTE_COLORS = [
  '#0F172A',
  '#142B4A',
  '#2563EB',
  '#06B6D4',
  '#16A34A',
  '#FACC15',
  '#EA580C',
  '#DC2626',
  '#7C3AED',
];

const STICKY_THEMES = [
  { id: 'amber', bg: '#FEF3C7', accent: '#D97706', name: 'Amber' },
  { id: 'yellow', bg: '#FEF9C3', accent: '#CA8A04', name: 'Yellow' },
  { id: 'blue', bg: '#DBEAFE', accent: '#2563EB', name: 'Blue' },
  { id: 'green', bg: '#DCFCE7', accent: '#16A34A', name: 'Green' },
  { id: 'pink', bg: '#FCE7F3', accent: '#DB2777', name: 'Pink' },
  { id: 'slate', bg: '#F1F5F9', accent: '#475569', name: 'Slate' },
];

const TEXTBOX_BG_OPTIONS = [
  { value: 'transparent', label: 'None' },
  { value: '#FFFFFF', label: 'White' },
  { value: '#FEF9C3', label: 'Yellow' },
  { value: '#DBEAFE', label: 'Blue' },
];

type StickyArrowSide = NonNullable<AnnotationOverlay['stickyArrow']>;

function computeDefaultStickyTip(
  x: number,
  y: number,
  w: number,
  h: number,
  side: StickyArrowSide,
  len: number,
  pageW: number,
  pageH: number
): { tipX?: number; tipY?: number } {
  if (side === 'none') return {};
  const diag = Math.round(len / Math.SQRT2);
  let tx = x - diag;
  let ty = y - diag;
  switch (side) {
    case 'top-left':
      tx = x - diag;
      ty = y - diag;
      break;
    case 'top-right':
      tx = x + w + diag;
      ty = y - diag;
      break;
    case 'bottom-left':
      tx = x - diag;
      ty = y + h + diag;
      break;
    case 'bottom-right':
      tx = x + w + diag;
      ty = y + h + diag;
      break;
    case 'left':
      tx = x - len;
      ty = y + h / 2;
      break;
    case 'right':
      tx = x + w + len;
      ty = y + h / 2;
      break;
    case 'top':
      tx = x + w / 2;
      ty = y - len;
      break;
    case 'bottom':
      tx = x + w / 2;
      ty = y + h + len;
      break;
  }
  return {
    tipX: Math.round(Math.max(8, Math.min(pageW - 8, tx))),
    tipY: Math.round(Math.max(8, Math.min(pageH - 8, ty))),
  };
}

function buildSmoothSvgPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y} L ${pts[0].x + 0.01} ${pts[0].y}`;
  if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = ((pts[i].x + pts[i + 1].x) / 2).toFixed(2);
    const midY = ((pts[i].y + pts[i + 1].y) / 2).toFixed(2);
    d += ` Q ${pts[i].x.toFixed(2)} ${pts[i].y.toFixed(2)}, ${midX} ${midY}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
  return d;
}

function distPointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function tryCapturePointer(el: HTMLElement | null, pointerId: number): void {
  try {
    el?.setPointerCapture?.(pointerId);
  } catch {
    // Ignore unsupported or synthetic pointer capture
  }
}

function isErasableAnnotation(ann: AnnotationOverlay, includeAll = false): boolean {
  if (includeAll) return true;
  return (
    ann.kind === 'freehand' ||
    ann.kind === 'rect' ||
    ann.kind === 'circle' ||
    ann.kind === 'arrow' ||
    ann.kind === 'highlight' ||
    ann.kind === 'underline' ||
    ann.kind === 'strikethrough' ||
    ann.kind === 'whiteout' ||
    ann.kind === 'redact'
  );
}

function doesEraserHitAnnotation(
  ann: AnnotationOverlay,
  px: number,
  py: number,
  radius: number,
  includeAll = false
): boolean {
  if (!isErasableAnnotation(ann, includeAll)) return false;
  const pad = radius + (ann.strokeWidth || 2.5) / 2;

  if (ann.kind === 'freehand' && ann.points && ann.points.length > 0) {
    if (ann.points.length === 1) {
      return Math.hypot(px - ann.points[0].x, py - ann.points[0].y) <= pad;
    }
    for (let i = 1; i < ann.points.length; i++) {
      if (
        distPointToSegment(
          px,
          py,
          ann.points[i - 1].x,
          ann.points[i - 1].y,
          ann.points[i].x,
          ann.points[i].y
        ) <= pad
      ) {
        return true;
      }
    }
    return false;
  }

  if (ann.kind === 'arrow') {
    return (
      distPointToSegment(px, py, ann.x, ann.y, ann.x + ann.width, ann.y + ann.height) <= pad
    );
  }
  if (ann.kind === 'underline') {
    return (
      distPointToSegment(
        px,
        py,
        ann.x,
        ann.y + ann.height,
        ann.x + ann.width,
        ann.y + ann.height
      ) <= pad
    );
  }
  if (ann.kind === 'strikethrough') {
    return (
      distPointToSegment(
        px,
        py,
        ann.x,
        ann.y + ann.height / 2,
        ann.x + ann.width,
        ann.y + ann.height / 2
      ) <= pad
    );
  }

  const minX = Math.min(ann.x, ann.x + ann.width);
  const maxX = Math.max(ann.x, ann.x + ann.width);
  const minY = Math.min(ann.y, ann.y + ann.height);
  const maxY = Math.max(ann.y, ann.y + ann.height);

  // Hollow rect: check border edges so erasing strokes inside a frame leaves the frame intact
  if (ann.kind === 'rect' && !ann.fillColor) {
    return (
      distPointToSegment(px, py, minX, minY, maxX, minY) <= pad ||
      distPointToSegment(px, py, maxX, minY, maxX, maxY) <= pad ||
      distPointToSegment(px, py, maxX, maxY, minX, maxY) <= pad ||
      distPointToSegment(px, py, minX, maxY, minX, minY) <= pad
    );
  }

  // Hollow circle/ellipse: check perimeter band
  if (ann.kind === 'circle' && !ann.fillColor) {
    const rx = Math.max(2, (maxX - minX) / 2);
    const ry = Math.max(2, (maxY - minY) / 2);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const norm = Math.hypot((px - cx) / rx, (py - cy) / ry);
    const approxDist = Math.abs(norm - 1) * Math.min(rx, ry);
    return approxDist <= pad;
  }

  return px >= minX - pad && px <= maxX + pad && py >= minY - pad && py <= maxY + pad;
}

interface EditTextRunsLayerProps {
  runs: ExtractedTextRun[];
  replacedRunIds: Set<string>;
  scale: number;
  disabled?: boolean;
  moveMode?: boolean;
  onSelectRun: (run: ExtractedTextRun) => void;
  onPointerDownRun?: (e: React.PointerEvent<HTMLButtonElement>, run: ExtractedTextRun) => void;
}

const EditTextRunsLayer = React.memo<EditTextRunsLayerProps>(
  ({ runs, replacedRunIds, scale, disabled, moveMode, onSelectRun, onPointerDownRun }) => {
    const untouched = useMemo(
      () => runs.filter((r) => !replacedRunIds.has(r.id)),
      [runs, replacedRunIds]
    );
    const runById = useMemo(() => {
      const m = new Map<string, ExtractedTextRun>();
      for (const r of untouched) m.set(r.id, r);
      return m;
    }, [untouched]);

    if (untouched.length === 0) return null;

    return (
      <div
        onClick={(e) => {
          if (disabled) return;
          const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-run-id]');
          if (!btn) return;
          e.stopPropagation();
          const run = runById.get(btn.dataset.runId || '');
          if (run) onSelectRun(run);
        }}
        className="pointer-events-none absolute inset-0"
      >
        {untouched.map((run) => (
          <button
            key={run.id}
            type="button"
            data-run-id={run.id}
            onPointerDown={(e) => onPointerDownRun?.(e, run)}
            style={{
              left: run.x * scale,
              top: run.y * scale,
              minWidth: Math.max(14, run.width * scale),
              minHeight: Math.max(12, run.height * scale),
              touchAction: moveMode ? 'none' : 'pan-x pan-y',
              pointerEvents: disabled ? 'none' : 'auto',
            }}
            className={`absolute text-left rounded border border-dashed transition-colors ${
              moveMode
                ? 'cursor-move bg-[#2563EB]/[0.08] border-[#2563EB]/65 active:bg-[#2563EB]/25'
                : 'bg-[#2563EB]/[0.03] active:bg-[#2563EB]/20 border-[#2563EB]/35'
            }`}
          />
        ))}
      </div>
    );
  }
);

export const PdfEditorView: React.FC<PdfEditorViewProps> = ({
  doc,
  language,
  stylusPalmRejectionDefault = false,
  panelDockSide = 'right',
  showRulersDefault = false,
  showGridDefault = false,
  orthoSnapDefault = false,
  onUpdateSettings,
  onClose,
  onSaveNewVersion,
  onSaveAsCopy,
}) => {
  const t = getT(language);
  const { isDesktopMode } = useUiMode();
  const [pageNumber, setPageNumber] = useState(1);
  const [showPagesPanel, setShowPagesPanel] = useState<boolean>(() =>
    typeof window === 'undefined' || window.innerWidth >= 900
  );
  const [showPropertiesPanel, setShowPropertiesPanel] = useState<boolean>(() =>
    typeof window === 'undefined' || window.innerWidth >= 1024
  );
  const [propertiesTab, setPropertiesTab] = useState<'text' | 'objects'>('text');
  const [pageThumbs, setPageThumbs] = useState<Record<number, string>>({});
  const [scale, setScale] = useState<number>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1024;
    return w < 640 ? Math.max(0.55, Math.min(1.0, (w - 28) / 595)) : 1.05;
  });
  const [pageSize, setPageSize] = useState({ width: 595, height: 842 });
  const [textRuns, setTextRuns] = useState<ExtractedTextRun[]>([]);
  const [runsLoadedPage, setRunsLoadedPage] = useState<number | null>(null);
  const [ocrScannedPages, setOcrScannedPages] = useState<Record<number, ExtractedTextRun[]>>({});
  const [ocrScanning, setOcrScanning] = useState(false);
  const [editBoxDrawMode, setEditBoxDrawMode] = useState(false);
  const [moveTextMode, setMoveTextMode] = useState(false);
  const [activeTool, setActiveTool] = useState<EditorTool>('editText');
  const [activeColor, setActiveColor] = useState('#2563EB');

  // Fine-grained drawing, shape, arrow & sticky options
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [drawMode, setDrawMode] = useState<'pen' | 'marker'>('pen');
  const [penOpacity, setPenOpacity] = useState(1);
  const [stylusPalmRejection, setStylusPalmRejection] = useState(stylusPalmRejectionDefault);
  const [shapeFilled, setShapeFilled] = useState(false);
  const [lineStyle, setLineStyle] = useState<'solid' | 'dashed'>('solid');
  const [arrowStyle, setArrowStyle] = useState<'single' | 'double' | 'line'>('single');
  const [highlightOpacity, setHighlightOpacity] = useState(0.36);
  const [eraserRadius, setEraserRadius] = useState(14);
  const [eraserIncludeAll, setEraserIncludeAll] = useState(false);
  const [eraserCursor, setEraserCursor] = useState<{ x: number; y: number } | null>(null);
  const [whiteoutColor, setWhiteoutColor] = useState('#FFFFFF');
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [stampPreset, setStampPreset] = useState<string>('DATE');
  const [customStampText, setCustomStampText] = useState('');
  const [stampSolidFill, setStampSolidFill] = useState(false);
  const [showToolGrid, setShowToolGrid] = useState(false);
  const [showPageJump, setShowPageJump] = useState(false);
  const [pageJumpInput, setPageJumpInput] = useState('1');
  const [keepToolActive, setKeepToolActive] = useState(false);
  const [snapGuides, setSnapGuides] = useState<{ x?: number; y?: number } | null>(null);
  const [showRulers, setShowRulers] = useState(showRulersDefault);
  const [showGrid, setShowGrid] = useState(showGridDefault);
  const [orthoSnap, setOrthoSnap] = useState(orthoSnapDefault);
  const [gridSnap] = useState(false);
  const measureUnit: MeasurementUnit = doc.measurementCalibration?.unit || 'mm';
  const [cursorUnitPos, setCursorUnitPos] = useState<{
    x: number;
    y: number;
    unit: MeasurementUnit;
  } | null>(null);
  const lastCursorKeyRef = useRef('');
  const [radialMenu, setRadialMenu] = useState<{ open: boolean; x: number; y: number } | null>(null);
  const radialHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const radialHoldOriginRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setShowRulers(showRulersDefault);
  }, [showRulersDefault]);

  useEffect(() => {
    setShowGrid(showGridDefault);
  }, [showGridDefault]);

  useEffect(() => {
    setOrthoSnap(orthoSnapDefault);
  }, [orthoSnapDefault]);

  // Preserve original unbaked base PDF buffer & persisted edit layer across saves and re-opens
  const basePdfRef = useRef<{ docId: string; bytes: ArrayBuffer }>({
    docId: doc.id,
    bytes: cloneBuffer(doc.basePdfBytes || doc.pdfBytes),
  });
  if (basePdfRef.current.docId !== doc.id) {
    basePdfRef.current = { docId: doc.id, bytes: cloneBuffer(doc.basePdfBytes || doc.pdfBytes) };
  }

  // Restore persisted edits once per mounted session so previously added items stay live & re-editable
  const initialSessionRef = useRef<PdfEditorState>(
    cloneEditorState(doc.editorState) || createEmptyEditorState()
  );
  const history = useEditorHistory(initialSessionRef.current);
  const {
    state,
    stateRef,
    undoCount,
    redoCount,
    canUndo,
    canRedo,
    commit: commitState,
    beginTransaction,
    updateLive: updateStateLive,
    commitTransaction,
    cancelTransaction,
    undo: undoHistory,
    redo: redoHistory,
  } = history;
  const [savedSnapshot, setSavedSnapshot] = useState<PdfEditorState | null>(() =>
    doc.editorState ? initialSessionRef.current : null
  );
  const [showLayerPanel, setShowLayerPanel] = useState(false);
  const lastBoxPrefsRef = useRef<{ fontSize: number; fontFamily: PdfFontFamily }>({
    fontSize: 14,
    fontFamily: 'arial',
  });
  const idSeqRef = useRef(0);
  const nextElementId = useCallback((prefix: string) => {
    idSeqRef.current += 1;
    return `${prefix}_${Date.now()}_${idSeqRef.current}`;
  }, []);
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // In-place canvas editing states (no blocking dialog boxes)
  const [editingRun, setEditingRun] = useState<ExtractedTextRun | null>(null);
  const [runDraft, setRunDraft] = useState({
    text: '',
    fontSize: 12,
    fontFamily: 'arial' as PdfFontFamily,
    color: '#1E293B',
    backgroundColor: '#FFFFFF',
    bold: false,
    italic: false,
    underline: false,
    align: 'left' as 'left' | 'center' | 'right',
    letterSpacing: 0,
    dx: 0,
    dy: 0,
  });
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  const [inlineEditTarget, setInlineEditTarget] = useState<{
    kind: 'textBox' | 'sticky' | 'stamp' | 'formField';
    id: string;
    isNew?: boolean;
  } | null>(null);
  const [newBoxDraft, setNewBoxDraft] = useState({
    text: '',
    fontSize: 14,
    fontFamily: 'arial' as PdfFontFamily,
    color: '#142B4A',
    backgroundColor: 'transparent',
    border: false,
    rotation: 0,
    bold: false,
    italic: false,
    underline: false,
    align: 'left' as 'left' | 'center' | 'right',
    letterSpacing: 0,
  });

  // AcroForm interactive field builder state
  const [formFieldType, setFormFieldType] = useState<'text' | 'checkbox' | 'dropdown'>('text');

  // Cross-page Clipboard state
  const [copiedElements, setCopiedElements] = useState<
    Array<
      | { kind: 'image'; sourcePage: number; payload: AddedImageOverlay }
      | { kind: 'textBox'; sourcePage: number; payload: AddedTextBox }
      | { kind: 'annotation'; sourcePage: number; payload: AnnotationOverlay }
    >
  >([]);

  // Format Painter state
  const [copiedTextFormat, setCopiedTextFormat] = useState<{
    fontSize: number;
    fontFamily: PdfFontFamily;
    color: string;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    align: 'left' | 'center' | 'right';
  } | null>(null);
  const [formatPainterActive, setFormatPainterActive] = useState(false);

  // Document-wide Find & Replace + Pattern Redact state
  const [showFindModal, setShowFindModal] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [findRegexMode, setFindRegexMode] = useState(false);
  const [findScanning, setFindScanning] = useState(false);
  const [findMatches, setFindMatches] = useState<
    Array<{
      pageNumber: number;
      run: ExtractedTextRun;
      effectiveText: string;
      source: 'native' | 'addedText';
      addedTextId?: string;
    }>
  >([]);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const [showSigModal, setShowSigModal] = useState(false);
  const [pendingSig, setPendingSig] = useState<{
    dataUrl: string;
    signerName: string;
    dateStr: string;
    attachIntegritySeal: boolean;
  } | null>(null);

  const [selectedElements, setSelectedElements] = useState<SelectedElementRef[]>([]);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [marqueeBox, setMarqueeBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const marqueeBoxRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

  const selectedElement: SelectedElementRef | null =
    selectedElements.length === 1 ? selectedElements[0] : null;
  const setSelectedElement = useCallback((sel: SelectedElementRef | null) => {
    setSelectedElements(sel ? [sel] : []);
  }, []);
  const selectedImageId = selectedElement?.kind === 'image' ? selectedElement.id : null;
  const setSelectedImageId = useCallback((id: string | null) => {
    setSelectedElements(id ? [{ kind: 'image', id }] : []);
  }, []);
  const isElementSelected = useCallback(
    (kind: SelectedElementRef['kind'], id: string) =>
      selectedElements.some((s) => s.kind === kind && s.id === id),
    [selectedElements]
  );

  const [croppingImageId, setCroppingImageId] = useState<string | null>(null);
  const [cropInsets, setCropInsets] = useState({ top: 0, right: 0, bottom: 0, left: 0 });
  const [cropDragHandle, setCropDragHandle] = useState<{
    imageId: string;
    side: 'top' | 'right' | 'bottom' | 'left';
    startClientX: number;
    startClientY: number;
    origInsets: { top: number; right: number; bottom: number; left: number };
    imgW: number;
    imgH: number;
  } | null>(null);
  const [draggingItem, setDraggingItem] = useState<{
    kind: 'image' | 'textBox' | 'annotation';
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    wasSelectedBeforeDown?: boolean;
    toggleOffOnTap?: boolean;
    origPoints?: Array<{ x: number; y: number }>;
    origTipX?: number;
    origTipY?: number;
    multiOrigs?: Array<{
      kind: 'image' | 'textBox' | 'annotation';
      id: string;
      origX: number;
      origY: number;
      origPoints?: Array<{ x: number; y: number }>;
      origTipX?: number;
      origTipY?: number;
    }>;
  } | null>(null);
  const [resizingImage, setResizingImage] = useState<{
    id: string;
    handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
    lockAspect: boolean;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);
  const [resizingTextBox, setResizingTextBox] = useState<{
    id: string;
    startClientX: number;
    origW: number;
  } | null>(null);
  const [resizingAnnotation, setResizingAnnotation] = useState<{
    id: string;
    handle: 'nw' | 'ne' | 'sw' | 'se' | 'start' | 'end';
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);
  const [draggingStickyTip, setDraggingStickyTip] = useState<{
    id: string;
  } | null>(null);
  const [selectedRepId, setSelectedRepId] = useState<string | null>(null);
  const [draggingReplacement, setDraggingReplacement] = useState<{
    repId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    wasSelectedBeforeDown: boolean;
    runForTap: ExtractedTextRun;
  } | null>(null);
  const pendingRunDragRef = useRef<{
    run: ExtractedTextRun;
    startClientX: number;
    startClientY: number;
    capturedByOverlay: boolean;
  } | null>(null);
  const autoOcrAttemptedRef = useRef<{ docId: string; pages: Set<number> }>({
    docId: doc.id,
    pages: new Set(),
  });
  if (autoOcrAttemptedRef.current.docId !== doc.id) {
    autoOcrAttemptedRef.current = { docId: doc.id, pages: new Set() };
  }

  const pointerMovedRef = useRef(false);
  const lastGestureEndTsRef = useRef(0);
  const erasingActiveRef = useRef(false);
  const erasedAnythingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flashStatus = useCallback((msg: string, ms = 2400) => {
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    setStatusMessage(msg);
    statusTimerRef.current = setTimeout(() => {
      setStatusMessage(null);
      statusTimerRef.current = null;
    }, ms);
  }, []);

  // Drawing & modal textarea refs
  const editorRootRef = useRef<HTMLDivElement | null>(null);
  const canvasScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollContentRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const runTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const inlineInputRef = useRef<HTMLTextAreaElement | HTMLInputElement | HTMLSelectElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const liveFreehandRef = useRef<Array<{ x: number; y: number }>>([]);
  const [liveFreehand, setLiveFreehand] = useState<Array<{ x: number; y: number }>>([]);
  const [liveBox, setLiveBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const liveBoxRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

  useEffect(() => {
    setSelectedElements([]);
    setSelectedRepId(null);
    setInlineEditTarget(null);
    setEditingRun(null);
    setCroppingImageId(null);
    setCropDragHandle(null);
    setSnapGuides(null);
    setEraserCursor(null);
    setEyedropperActive(false);
    setLiveBox(null);
    setLiveFreehand([]);
    setMarqueeBox(null);
    marqueeBoxRef.current = null;
    pendingRunDragRef.current = null;
    setPageJumpInput(String(pageNumber));
  }, [pageNumber]);

  // Lazy-render thumbnails for Left Pages Rail
  useEffect(() => {
    if (!showPagesPanel) return;
    let active = true;
    const maxThumbs = Math.min(doc.pageCount, 50);
    const loadThumbs = async () => {
      for (let p = 1; p <= maxThumbs; p++) {
        if (!active) return;
        if (pageThumbs[p]) continue;
        try {
          const url = await renderPageThumbnail(basePdfRef.current.bytes, p, 128);
          if (active && url) {
            setPageThumbs((prev) => (prev[p] ? prev : { ...prev, [p]: url }));
          }
        } catch {
          // ignore thumbnail error
        }
      }
    };
    void loadThumbs();
    return () => {
      active = false;
    };
  }, [doc.id, doc.pageCount, showPagesPanel]);

  const closeActiveModals = useCallback(() => {
    setEditingRun(null);
    setInlineEditTarget(null);
    setCroppingImageId(null);
    setCropDragHandle(null);
    setShowFindModal(false);
    setShowSigModal(false);
    setShowToolGrid(false);
    setShowPageJump(false);
  }, []);

  const openImagePicker = useCallback(() => {
    closeActiveModals();
    setShowLayerPanel(false);
    setEyedropperActive(false);
    setDraggingItem(null);
    setResizingImage(null);
    setResizingTextBox(null);
    setResizingAnnotation(null);
    setDraggingStickyTip(null);
    dragStartRef.current = null;
    liveFreehandRef.current = [];
    liveBoxRef.current = null;
    marqueeBoxRef.current = null;
    setLiveFreehand([]);
    setLiveBox(null);
    setMarqueeBox(null);
    setSelectedElements([]);
    imageInputRef.current?.click();
  }, [closeActiveModals]);

  const handleUndo = useCallback(() => {
    undoHistory((prevSnap) => {
      setSelectedElements((cur) => cur.filter((s) => doesSnapContainElement(prevSnap, s)));
      setSelectedRepId((cur) =>
        cur && prevSnap.replacements.some((r) => r.id === cur) ? cur : null
      );
    });
  }, [undoHistory]);

  const handleRedo = useCallback(() => {
    redoHistory((nextSnap) => {
      setSelectedElements((cur) => cur.filter((s) => doesSnapContainElement(nextSnap, s)));
      setSelectedRepId((cur) =>
        cur && nextSnap.replacements.some((r) => r.id === cur) ? cur : null
      );
    });
  }, [redoHistory]);

  const selectAllOnCurrentPage = useCallback(() => {
    const snap = stateRef.current;
    const refs: SelectedElementRef[] = [
      ...snap.addedTexts
        .filter((x) => x.pageNumber === pageNumber && x.visible !== false && !x.locked)
        .map((x) => ({ kind: 'textBox' as const, id: x.id })),
      ...snap.addedImages
        .filter((x) => x.pageNumber === pageNumber && x.visible !== false && !x.locked)
        .map((x) => ({ kind: 'image' as const, id: x.id })),
      ...snap.annotations
        .filter((x) => x.pageNumber === pageNumber && x.visible !== false && !x.locked)
        .map((x) => ({ kind: 'annotation' as const, id: x.id })),
    ];
    setSelectedElements(refs);
    if (refs.length > 0) setActiveTool('select');
  }, [pageNumber, stateRef]);

  const [zoomHud, setZoomHud] = useState<{ active: boolean; pct: number }>({
    active: false,
    pct: Math.round(scale * 100),
  });

  // CRITICAL: Only enable 1-finger/left-mouse drag-pan when Pan tool is selected.
  // Spacebar + Drag & Middle-mouse drag & 2-finger pinch still work in all tools!
  usePdfPinchZoom({
    rootRef: editorRootRef,
    scrollRef: canvasScrollRef,
    contentRef: scrollContentRef,
    scale,
    setScale,
    minScale: 0.4,
    maxScale: 4.0,
    dragPan: activeTool === 'pan' ? 'all' : false,
    onZoomGestureChange: (active, previewScale) => {
      setZoomHud({ active, pct: Math.round(previewScale * 100) });
    },
  });

  useEffect(() => {
    const onMultiTouchCap = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        if (dragStartRef.current || erasingActiveRef.current) {
          handleOverlayPointerCancel();
        }
        setDraggingItem(null);
        setResizingImage(null);
        setResizingTextBox(null);
        setResizingAnnotation(null);
        setDraggingStickyTip(null);
        marqueeBoxRef.current = null;
        setMarqueeBox(null);
      }
    };
    document.addEventListener('touchstart', onMultiTouchCap, { capture: true, passive: true });
    return () => {
      document.removeEventListener('touchstart', onMultiTouchCap, { capture: true });
    };
  }, []);

  const shortcutActionsRef = useRef<{
    copy: () => void;
    paste: () => void;
  }>({ copy: () => {}, paste: () => {} });

  // Keyboard arrow / PageUp / PageDown / Delete / Escape / Ctrl+Z navigation & nudging
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showSigModal) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        if (e.key === 'Escape') {
          if (showFindModal) setShowFindModal(false);
          if (editingRun) setEditingRun(null);
          if (inlineEditTarget) commitInlineEdit(true);
        }
        return;
      }
      if (e.key === 'Escape' && (editingRun || inlineEditTarget || croppingImageId)) {
        e.preventDefault();
        setEditingRun(null);
        if (inlineEditTarget) commitInlineEdit(true);
        setCroppingImageId(null);
        setCropDragHandle(null);
        return;
      }
      if (editingRun || inlineEditTarget || croppingImageId) return;

      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'h' || e.key.toLowerCase() === 'f')) {
        e.preventDefault();
        setShowFindModal(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selectedElements.length > 0) {
        e.preventDefault();
        shortcutActionsRef.current.copy();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        shortcutActionsRef.current.paste();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave('version');
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectAllOnCurrentPage();
        return;
      }

      if (
        e.key === 'Escape' &&
        (selectedElements.length > 0 ||
          multiSelectMode ||
          showLayerPanel ||
          formatPainterActive ||
          showFindModal ||
          Boolean(radialMenu?.open))
      ) {
        e.preventDefault();
        setSelectedElements([]);
        setMultiSelectMode(false);
        setShowLayerPanel(false);
        setFormatPainterActive(false);
        setShowFindModal(false);
        setRadialMenu(null);
        return;
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        const next = !(showRulers || showGrid);
        setShowRulers(next);
        setShowGrid(next);
        onUpdateSettings?.({ showRulers: next, showGrid: next });
        return;
      }

      // Smooth 1pt (or 8pt with Shift) nudging for single or multi-selected elements
      if (
        selectedElements.length > 0 &&
        (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 8 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const imgIds = new Set(selectedElements.filter((s) => s.kind === 'image').map((s) => s.id));
        const tbIds = new Set(selectedElements.filter((s) => s.kind === 'textBox').map((s) => s.id));
        const annIds = new Set(selectedElements.filter((s) => s.kind === 'annotation').map((s) => s.id));
        commitState((prev) => ({
          ...prev,
          addedImages: prev.addedImages.map((im) =>
            imgIds.has(im.id)
              ? {
                  ...im,
                  x: Math.max(0, Math.min(pageSize.width - 10, im.x + dx)),
                  y: Math.max(0, Math.min(pageSize.height - 10, im.y + dy)),
                }
              : im
          ),
          addedTexts: prev.addedTexts.map((tb) =>
            tbIds.has(tb.id)
              ? {
                  ...tb,
                  x: Math.max(0, Math.min(pageSize.width - 10, tb.x + dx)),
                  y: Math.max(0, Math.min(pageSize.height - 10, tb.y + dy)),
                }
              : tb
          ),
          annotations: prev.annotations.map((an) => {
            if (!annIds.has(an.id)) return an;
            if (an.kind === 'freehand' && an.points) {
              return {
                ...an,
                points: an.points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })),
              };
            }
            return {
              ...an,
              x: Math.max(0, Math.min(pageSize.width - 10, an.x + dx)),
              y: Math.max(0, Math.min(pageSize.height - 10, an.y + dy)),
              ...(an.kind === 'sticky' && an.stickyTipX !== undefined && an.stickyTipY !== undefined
                ? { stickyTipX: an.stickyTipX + dx, stickyTipY: an.stickyTipY + dy }
                : {}),
            };
          }),
        }));
        return;
      }

      const sc = canvasScrollRef.current;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (sc && sc.scrollHeight > sc.clientHeight + 4 && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 4) {
          sc.scrollBy({ top: 110, behavior: 'auto' });
        } else {
          setPageNumber((p) => Math.min(doc.pageCount, p + 1));
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (sc && sc.scrollHeight > sc.clientHeight + 4 && sc.scrollTop > 4) {
          sc.scrollBy({ top: -110, behavior: 'auto' });
        } else {
          setPageNumber((p) => Math.max(1, p - 1));
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (sc && sc.scrollWidth > sc.clientWidth + 10 && sc.scrollLeft + sc.clientWidth < sc.scrollWidth - 4) {
          sc.scrollBy({ left: 100, behavior: 'auto' });
        } else {
          setPageNumber((p) => Math.min(doc.pageCount, p + 1));
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (sc && sc.scrollWidth > sc.clientWidth + 10 && sc.scrollLeft > 4) {
          sc.scrollBy({ left: -100, behavior: 'auto' });
        } else {
          setPageNumber((p) => Math.max(1, p - 1));
        }
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        setPageNumber((p) => Math.min(doc.pageCount, p + 1));
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        setPageNumber((p) => Math.max(1, p - 1));
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedElements.length > 0) {
        e.preventDefault();
        const imgIds = new Set(selectedElements.filter((s) => s.kind === 'image').map((s) => s.id));
        const tbIds = new Set(selectedElements.filter((s) => s.kind === 'textBox').map((s) => s.id));
        const annIds = new Set(selectedElements.filter((s) => s.kind === 'annotation').map((s) => s.id));
        commitState((prev) => ({
          ...prev,
          addedImages: prev.addedImages.filter((im) => !imgIds.has(im.id)),
          addedTexts: prev.addedTexts.filter((tb) => !tbIds.has(tb.id)),
          annotations: prev.annotations.filter((an) => !annIds.has(an.id)),
        }));
        setSelectedElements([]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    editingRun,
    inlineEditTarget,
    croppingImageId,
    showSigModal,
    showFindModal,
    selectedElements,
    multiSelectMode,
    showLayerPanel,
    radialMenu,
    showRulers,
    showGrid,
    onUpdateSettings,
    doc.pageCount,
    pageSize.width,
    pageSize.height,
    commitState,
    handleUndo,
    handleRedo,
    selectAllOnCurrentPage,
  ]);

  const [renderScale, setRenderScale] = useState(scale);
  const hasRenderedPageRef = useRef(false);
  const [pageRenderError, setPageRenderError] = useState(false);
  const [renderRetryTick, setRenderRetryTick] = useState(0);

  useEffect(() => {
    const id = setTimeout(() => setRenderScale(scale), 160);
    return () => clearTimeout(id);
  }, [scale]);

  useEffect(() => {
    hasRenderedPageRef.current = false;
    setPageRenderError(false);
  }, [doc.id, pageNumber]);

  useEffect(() => {
    let active = true;
    const visibleCanvas = canvasRef.current;
    if (!visibleCanvas) return;
    const useOffscreen = hasRenderedPageRef.current && visibleCanvas.width > 0 && visibleCanvas.height > 0;
    const targetCanvas = useOffscreen ? document.createElement('canvas') : visibleCanvas;
    setPageRenderError(false);
    const loadPageCanvas = async () => {
      const res = await renderPageToCanvas(basePdfRef.current.bytes, pageNumber, targetCanvas, renderScale, 0, true);
      if (!active) return;
      if (useOffscreen && canvasRef.current) {
        const cur = canvasRef.current;
        if (cur.width !== targetCanvas.width) cur.width = targetCanvas.width;
        if (cur.height !== targetCanvas.height) cur.height = targetCanvas.height;
        const vctx = cur.getContext('2d');
        if (vctx) {
          vctx.clearRect(0, 0, cur.width, cur.height);
          vctx.drawImage(targetCanvas, 0, 0);
        }
      }
      hasRenderedPageRef.current = true;
      setPageRenderError(false);
      setPageSize({ width: res.unscaledWidth, height: res.unscaledHeight });
    };
    loadPageCanvas()
      .catch((err) => {
        if (!active) return;
        const name = (err as { name?: string })?.name;
        if (name !== 'RenderingCancelledException') {
          console.error(`Editor failed to render page ${pageNumber}:`, err);
          if (!hasRenderedPageRef.current) setPageRenderError(true);
        }
      })
      .finally(() => {
        if (useOffscreen) {
          targetCanvas.width = 0;
          targetCanvas.height = 0;
        }
      });
    return () => {
      active = false;
      cancelCanvasRender(targetCanvas);
    };
  }, [doc.id, pageNumber, renderScale, renderRetryTick]);

  useEffect(() => {
    let active = true;
    setRunsLoadedPage(null);
    extractPageTextRuns(basePdfRef.current.bytes, pageNumber)
      .then(({ runs }) => {
        if (active) {
          setTextRuns(runs);
          setRunsLoadedPage(pageNumber);
        }
      })
      .catch(() => {
        if (active) {
          setTextRuns([]);
          setRunsLoadedPage(pageNumber);
        }
      });
    return () => {
      active = false;
    };
  }, [doc.id, pageNumber]);

  const toUnscaledCoords = (clientX: number, clientY: number) => {
    const rect = overlayRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(pageSize.width, (clientX - rect.left) / scale)),
      y: Math.max(0, Math.min(pageSize.height, (clientY - rect.top) / scale)),
    };
  };

  const commitInlineEdit = useCallback(
    (cancelIfEmpty = true) => {
      if (!inlineEditTarget) return;
      const tgt = inlineEditTarget;
      let discardEmpty = false;
      if (tgt.kind === 'textBox') {
        const tb = stateRef.current.addedTexts.find((x) => x.id === tgt.id);
        if (tb && cancelIfEmpty && !tb.text.trim()) {
          discardEmpty = true;
          updateStateLive((prev) => ({
            ...prev,
            addedTexts: prev.addedTexts.filter((x) => x.id !== tgt.id),
          }));
          setSelectedElements([]);
        } else if (tb) {
          lastBoxPrefsRef.current = { fontSize: tb.fontSize, fontFamily: tb.fontFamily };
        }
      } else if (tgt.kind === 'sticky') {
        const an = stateRef.current.annotations.find((x) => x.id === tgt.id);
        if (an && cancelIfEmpty && !(an.comment || '').trim()) {
          discardEmpty = true;
          updateStateLive((prev) => ({
            ...prev,
            annotations: prev.annotations.filter((x) => x.id !== tgt.id),
          }));
          setSelectedElements([]);
        }
      }
      if (discardEmpty && tgt.isNew) {
        cancelTransaction();
      } else {
        commitTransaction(
          tgt.kind === 'textBox'
            ? tgt.isNew
              ? 'Add text box'
              : 'Edit text box'
            : tgt.kind === 'sticky'
            ? tgt.isNew
              ? 'Add sticky note'
              : 'Edit sticky note'
            : tgt.kind === 'stamp'
            ? 'Edit stamp'
            : 'Edit form field'
        );
      }
      setInlineEditTarget(null);
      if (tgt.isNew && !keepToolActive) {
        setActiveTool('select');
      }
    },
    [cancelTransaction, commitTransaction, inlineEditTarget, keepToolActive, stateRef, updateStateLive]
  );

  const openEditAddedTextBox = (tb: AddedTextBox) => {
    setEditingRun(null);
    setCroppingImageId(null);
    beginTransaction('Edit text box');
    setSelectedElement({ kind: 'textBox', id: tb.id });
    setPropertiesTab('text');
    setInlineEditTarget({ kind: 'textBox', id: tb.id });
    setTimeout(() => inlineInputRef.current?.focus(), 0);
  };

  const openEditStickyNote = (ann: AnnotationOverlay) => {
    setEditingRun(null);
    setCroppingImageId(null);
    beginTransaction('Edit sticky note');
    setSelectedElement({ kind: 'annotation', id: ann.id });
    setPropertiesTab('objects');
    setInlineEditTarget({ kind: 'sticky', id: ann.id });
    setTimeout(() => inlineInputRef.current?.focus(), 0);
  };

  const openEditStamp = (ann: AnnotationOverlay) => {
    setEditingRun(null);
    setCroppingImageId(null);
    beginTransaction('Edit stamp');
    setSelectedElement({ kind: 'annotation', id: ann.id });
    setPropertiesTab('objects');
    setInlineEditTarget({ kind: 'stamp', id: ann.id });
    setTimeout(() => inlineInputRef.current?.focus(), 0);
  };

  const openEditFormField = (ann: AnnotationOverlay) => {
    setEditingRun(null);
    setCroppingImageId(null);
    setSelectedElement({ kind: 'annotation', id: ann.id });
    setPropertiesTab('objects');
    if (ann.fieldType === 'checkbox') {
      commitState((prev) => ({
        ...prev,
        annotations: prev.annotations.map((a) =>
          a.id === ann.id ? { ...a, fieldDefault: a.fieldDefault === 'true' ? 'false' : 'true' } : a
        ),
      }), 'Toggle checkbox');
      return;
    }
    beginTransaction('Edit form field');
    setInlineEditTarget({ kind: 'formField', id: ann.id });
    setTimeout(() => inlineInputRef.current?.focus(), 0);
  };

  const startInPlaceImageCrop = (img: AddedImageOverlay) => {
    setEditingRun(null);
    setInlineEditTarget(null);
    setSelectedElement({ kind: 'image', id: img.id });
    setPropertiesTab('objects');
    setCropInsets({ top: 0, right: 0, bottom: 0, left: 0 });
    setCroppingImageId(img.id);
  };

  const applyInPlaceImageCrop = () => {
    const imgItem = stateRef.current.addedImages.find((im) => im.id === croppingImageId);
    if (!imgItem) {
      setCroppingImageId(null);
      return;
    }
    if (
      cropInsets.top === 0 &&
      cropInsets.right === 0 &&
      cropInsets.bottom === 0 &&
      cropInsets.left === 0
    ) {
      setCroppingImageId(null);
      return;
    }
    const img = new Image();
    img.onerror = () => flashStatus('Unable to load image for cropping.', 2800);
    img.onload = () => {
      const sx = Math.round((cropInsets.left / 100) * img.naturalWidth);
      const sy = Math.round((cropInsets.top / 100) * img.naturalHeight);
      const sw = Math.max(
        20,
        Math.round(((100 - cropInsets.left - cropInsets.right) / 100) * img.naturalWidth)
      );
      const sh = Math.max(
        20,
        Math.round(((100 - cropInsets.top - cropInsets.bottom) / 100) * img.naturalHeight)
      );
      const c = document.createElement('canvas');
      c.width = sw;
      c.height = sh;
      let croppedUrl = '';
      try {
        const ctx = c.getContext('2d');
        if (!ctx) {
          flashStatus('Unable to crop image on this device.', 2800);
          return;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
        croppedUrl = c.toDataURL('image/png');
      } finally {
        c.width = 0;
        c.height = 0;
      }
      const nextX = imgItem.x + (cropInsets.left / 100) * imgItem.width;
      const nextY = imgItem.y + (cropInsets.top / 100) * imgItem.height;
      const nextW = Math.max(20, ((100 - cropInsets.left - cropInsets.right) / 100) * imgItem.width);
      const nextH = Math.max(20, ((100 - cropInsets.top - cropInsets.bottom) / 100) * imgItem.height);
      commitState((prev) => ({
        ...prev,
        addedImages: prev.addedImages.map((im) =>
          im.id === imgItem.id
            ? {
                ...im,
                dataUrl: croppedUrl,
                x: Math.round(nextX),
                y: Math.round(nextY),
                width: Math.round(nextW),
                height: Math.round(nextH),
              }
            : im
        ),
      }), 'Crop image');
      setCroppingImageId(null);
      setCropDragHandle(null);
    };
    img.src = imgItem.dataUrl;
  };

  const isDragStrokeTool =
    activeTool === 'draw' ||
    activeTool === 'highlight' ||
    activeTool === 'underline' ||
    activeTool === 'strike' ||
    activeTool === 'rect' ||
    activeTool === 'circle' ||
    activeTool === 'arrow' ||
    activeTool === 'whiteout' ||
    activeTool === 'redact' ||
    activeTool === 'formField';

  const isPlacementTool =
    activeTool === 'addText' ||
    activeTool === 'sticky' ||
    activeTool === 'stamp' ||
    activeTool === 'signature';

  const sampleCanvasPointHex = (pt: { x: number; y: number }): string => {
    const canvas = canvasRef.current;
    if (!canvas || !pageSize.width || !pageSize.height) return '#FFFFFF';
    const ctx = canvas.getContext('2d');
    if (!ctx) return '#FFFFFF';
    const sx = canvas.width / pageSize.width;
    const sy = canvas.height / pageSize.height;
    const px = Math.max(0, Math.min(canvas.width - 1, Math.round(pt.x * sx)));
    const py = Math.max(0, Math.min(canvas.height - 1, Math.round(pt.y * sy)));
    try {
      const d = ctx.getImageData(px, py, 1, 1).data;
      if (d[3] < 20) return '#FFFFFF';
      const toHex = (n: number) =>
        Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
      return `#${toHex(d[0])}${toHex(d[1])}${toHex(d[2])}`.toUpperCase();
    } catch {
      return '#FFFFFF';
    }
  };

  const eraseAtPoint = (pt: { x: number; y: number }) => {
    updateStateLive((prev) => {
      const nextAnns = prev.annotations.filter(
        (an) =>
          an.pageNumber !== pageNumber ||
          an.visible === false ||
          Boolean(an.locked) ||
          !doesEraserHitAnnotation(an, pt.x, pt.y, eraserRadius, eraserIncludeAll)
      );
      const nextTexts = eraserIncludeAll
        ? prev.addedTexts.filter((tb) => {
            if (tb.pageNumber !== pageNumber || tb.visible === false || tb.locked) return true;
            const estH = Math.max(24, tb.fontSize * 1.6);
            return !(
              pt.x >= tb.x - eraserRadius &&
              pt.x <= tb.x + tb.width + eraserRadius &&
              pt.y >= tb.y - eraserRadius &&
              pt.y <= tb.y + estH + eraserRadius
            );
          })
        : prev.addedTexts;
      const nextImgs = eraserIncludeAll
        ? prev.addedImages.filter((im) => {
            if (im.pageNumber !== pageNumber || im.visible === false || im.locked) return true;
            return !(
              pt.x >= im.x - eraserRadius &&
              pt.x <= im.x + im.width + eraserRadius &&
              pt.y >= im.y - eraserRadius &&
              pt.y <= im.y + im.height + eraserRadius
            );
          })
        : prev.addedImages;

      if (
        nextAnns.length !== prev.annotations.length ||
        nextTexts.length !== prev.addedTexts.length ||
        nextImgs.length !== prev.addedImages.length
      ) {
        erasedAnythingRef.current = true;
        return {
          ...prev,
          annotations: nextAnns,
          addedTexts: nextTexts,
          addedImages: nextImgs,
        };
      }
      return prev;
    });
  };

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (showToolGrid) setShowToolGrid(false);
    if (showPageJump) setShowPageJump(false);
    if (performance.now() - lastGestureEndTsRef.current < 260) return;
    if (e.target !== overlayRef.current) return;
    setSelectedRepId(null);
    if (!multiSelectMode && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      setSelectedElements([]);
    }
    const pt = toUnscaledCoords(e.clientX, e.clientY);

    if (activeTool === 'whiteout' && eyedropperActive) {
      const picked = sampleCanvasPointHex(pt);
      setWhiteoutColor(picked);
      setEyedropperActive(false);
      flashStatus(`${language === 'bn' ? 'রঙ নির্বাচিত:' : 'Color picked:'} ${picked}`, 2000);
      return;
    }

    if (inlineEditTarget) {
      commitInlineEdit(true);
      return;
    }

    if (editingRun) {
      const origStr = editingRun.str;
      if (runDraft.text !== origStr || runDraft.dx !== 0 || runDraft.dy !== 0) {
        handleApplyRunReplacement(runDraft.text.trim().length === 0 && origStr.trim().length > 0);
      } else {
        setEditingRun(null);
      }
      return;
    }

    if (croppingImageId) {
      setCroppingImageId(null);
      setCropDragHandle(null);
      return;
    }

    if (activeTool === 'addText') {
      const boxW = 240;
      const placedX = Math.max(8, Math.min(pageSize.width - 80, pt.x));
      const placedY = Math.max(8, Math.min(pageSize.height - 28, pt.y - 8));
      const newId = nextElementId('tb');
      const prefs = lastBoxPrefsRef.current;
      beginTransaction('Add text box');
      updateStateLive((prev) => ({
        ...prev,
        addedTexts: [
          ...prev.addedTexts,
          {
            id: newId,
            pageNumber,
            text: '',
            x: placedX,
            y: placedY,
            width: Math.min(boxW, Math.max(120, pageSize.width - placedX - 12)),
            fontSize: prefs.fontSize,
            fontFamily: prefs.fontFamily,
            color: activeColor,
            backgroundColor: 'transparent',
            rotation: 0,
            bold: false,
            italic: false,
            underline: false,
            align: 'left',
            letterSpacing: 0,
            zIndex: getNextTopZIndex(prev, pageNumber),
          },
        ],
      }));
      setSelectedElement({ kind: 'textBox', id: newId });
      setPropertiesTab('text');
      setInlineEditTarget({ kind: 'textBox', id: newId, isNew: true });
      setTimeout(() => inlineInputRef.current?.focus(), 0);
      return;
    }

    if (activeTool === 'sticky') {
      const boxW = 165;
      const boxH = 76;
      const placedX = Math.max(12, Math.min(pageSize.width - boxW - 12, pt.x));
      const placedY = Math.max(12, Math.min(pageSize.height - boxH - 12, pt.y));
      const tip = computeDefaultStickyTip(
        placedX,
        placedY,
        boxW,
        boxH,
        'top-left',
        44,
        pageSize.width,
        pageSize.height
      );
      const newId = nextElementId('sticky');
      beginTransaction('Add sticky note');
      updateStateLive((prev) => ({
        ...prev,
        annotations: [
          ...prev.annotations,
          {
            id: newId,
            pageNumber,
            kind: 'sticky',
            x: placedX,
            y: placedY,
            width: boxW,
            height: boxH,
            color: '#D97706',
            fillColor: '#FEF3C7',
            fontSize: 10,
            comment: '',
            stickyArrow: 'top-left',
            stickyTipX: tip.tipX,
            stickyTipY: tip.tipY,
            zIndex: getNextTopZIndex(prev, pageNumber),
          },
        ],
      }));
      setSelectedElement({ kind: 'annotation', id: newId });
      setPropertiesTab('objects');
      setInlineEditTarget({ kind: 'sticky', id: newId, isNew: true });
      setTimeout(() => inlineInputRef.current?.focus(), 0);
      return;
    }

    if (activeTool === 'stamp') {
      const chosenLabel =
        stampPreset === 'CUSTOM'
          ? customStampText.trim() || 'CUSTOM'
          : stampPreset === 'DATE'
          ? new Date().toLocaleDateString()
          : stampPreset;
      const stampFont = 10;
      const stampW = Math.max(96, chosenLabel.length * 7.2 + 24);
      const stampH = 28;
      const newId = nextElementId('ann');
      commitState((prev) => ({
        ...prev,
        annotations: [
          ...prev.annotations,
          {
            id: newId,
            pageNumber,
            kind: 'stamp',
            x: Math.max(4, Math.min(pageSize.width - stampW - 4, pt.x - stampW / 2)),
            y: Math.max(4, Math.min(pageSize.height - stampH - 4, pt.y - stampH / 2)),
            width: stampW,
            height: stampH,
            fontSize: stampFont,
            color: activeColor,
            fillColor: stampSolidFill ? activeColor : undefined,
            dateStr: new Date().toLocaleDateString(),
            comment: chosenLabel,
            zIndex: getNextTopZIndex(prev, pageNumber),
          },
        ],
      }));
      setSelectedElement({ kind: 'annotation', id: newId });
      if (!keepToolActive) setActiveTool('select');
      return;
    }

    if (activeTool === 'signature') {
      if (!pendingSig) {
        setShowSigModal(true);
        return;
      }
      const newId = nextElementId('sig');
      commitState((prev) => ({
        ...prev,
        annotations: [
          ...prev.annotations,
          {
            id: newId,
            pageNumber,
            kind: 'signature',
            x: Math.max(4, Math.min(pageSize.width - 154, pt.x - 75)),
            y: Math.max(4, Math.min(pageSize.height - 68, pt.y - 32)),
            width: 150,
            height: 64,
            color: activeColor,
            signatureDataUrl: pendingSig.dataUrl,
            signerName: pendingSig.signerName,
            dateStr: pendingSig.dateStr,
            zIndex: getNextTopZIndex(prev, pageNumber),
          },
        ],
      }));
      setSelectedElement({ kind: 'annotation', id: newId });
      if (!keepToolActive) setActiveTool('select');
      flashStatus(language === 'bn' ? 'স্বাক্ষর যুক্ত হয়েছে' : 'Signature placed on page', 2000);
    }
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) {
      handleOverlayPointerCancel();
      return;
    }

    // Stylus barrel button opens quick radial palette immediately
    if (
      e.pointerType === 'pen' &&
      ((e.buttons & 32) === 32 || e.button === 5 || e.button === 2)
    ) {
      e.preventDefault();
      e.stopPropagation();
      setRadialMenu({ open: true, x: e.clientX, y: e.clientY });
      return;
    }

    // Long-press on touch/stylus when tapping empty background opens radial palette
    if (radialHoldTimerRef.current) {
      clearTimeout(radialHoldTimerRef.current);
      radialHoldTimerRef.current = null;
    }
    if (
      e.target === overlayRef.current &&
      (e.pointerType === 'touch' || e.pointerType === 'pen') &&
      (activeTool === 'select' || activeTool === 'editText')
    ) {
      const cx = e.clientX;
      const cy = e.clientY;
      radialHoldOriginRef.current = { x: cx, y: cy };
      radialHoldTimerRef.current = setTimeout(() => {
        radialHoldTimerRef.current = null;
        setMarqueeBox(null);
        marqueeBoxRef.current = null;
        dragStartRef.current = null;
        setRadialMenu({ open: true, x: cx, y: cy });
      }, 520);
    }

    if (activeTool === 'whiteout' && eyedropperActive) {
      e.preventDefault();
      e.stopPropagation();
      const pt = toUnscaledCoords(e.clientX, e.clientY);
      const picked = sampleCanvasPointHex(pt);
      setWhiteoutColor(picked);
      setEyedropperActive(false);
      flashStatus(`${language === 'bn' ? 'রঙ নির্বাচিত:' : 'Color picked:'} ${picked}`, 2000);
      return;
    }

    if (activeTool === 'eraser') {
      e.preventDefault();
      e.stopPropagation();
      tryCapturePointer(e.currentTarget, e.pointerId);
      beginTransaction('Erase');
      erasingActiveRef.current = true;
      erasedAnythingRef.current = false;
      const pt = toUnscaledCoords(e.clientX, e.clientY);
      setEraserCursor(pt);
      eraseAtPoint(pt);
      return;
    }

    if (
      activeTool === 'editText' &&
      e.target === overlayRef.current &&
      (editBoxDrawMode || e.pointerType === 'mouse')
    ) {
      e.preventDefault();
      e.stopPropagation();
      setSelectedElements([]);
      const rawPt = toUnscaledCoords(e.clientX, e.clientY);
      const pt = gridSnap ? snapPointToGrid(rawPt, 14.1732) : rawPt;
      tryCapturePointer(e.currentTarget, e.pointerId);
      dragStartRef.current = pt;
      const initialBox = { x: pt.x, y: pt.y, w: 0, h: 0 };
      liveBoxRef.current = initialBox;
      setLiveBox(initialBox);
      return;
    }

    if (activeTool === 'select' && e.target === overlayRef.current) {
      e.preventDefault();
      e.stopPropagation();
      const pt = toUnscaledCoords(e.clientX, e.clientY);
      tryCapturePointer(e.currentTarget, e.pointerId);
      dragStartRef.current = pt;
      const initMarquee = { x: pt.x, y: pt.y, w: 0, h: 0 };
      marqueeBoxRef.current = initMarquee;
      setMarqueeBox(initMarquee);
      return;
    }

    if (!isDragStrokeTool) return;
    if (
      stylusPalmRejection &&
      (activeTool === 'draw' || activeTool === 'highlight' || activeTool === 'underline' || activeTool === 'strike') &&
      e.pointerType === 'touch'
    ) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    setSelectedElements([]);
    const rawPt = toUnscaledCoords(e.clientX, e.clientY);
    const pt =
      gridSnap && activeTool !== 'draw' ? snapPointToGrid(rawPt, 14.1732) : rawPt;

    tryCapturePointer(e.currentTarget, e.pointerId);
    dragStartRef.current = pt;
    if (activeTool === 'draw') {
      const initialPts = [pt];
      liveFreehandRef.current = initialPts;
      setLiveFreehand(initialPts);
    } else {
      const initialBox = { x: pt.x, y: pt.y, w: 0, h: 0 };
      liveBoxRef.current = initialBox;
      setLiveBox(initialBox);
    }
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (radialHoldTimerRef.current && radialHoldOriginRef.current) {
      const dist = Math.hypot(
        e.clientX - radialHoldOriginRef.current.x,
        e.clientY - radialHoldOriginRef.current.y
      );
      if (dist > 8) {
        clearTimeout(radialHoldTimerRef.current);
        radialHoldTimerRef.current = null;
      }
    }

    if (overlayRef.current) {
      const hoverPt = toUnscaledCoords(e.clientX, e.clientY);
      const cal = doc.measurementCalibration?.unitsPerPdfPoint;
      const ux = pdfPointsToUnit(hoverPt.x, measureUnit, cal);
      const uy = pdfPointsToUnit(hoverPt.y, measureUnit, cal);
      const key = `${ux.toFixed(1)},${uy.toFixed(1)},${measureUnit}`;
      if (key !== lastCursorKeyRef.current) {
        lastCursorKeyRef.current = key;
        setCursorUnitPos({ x: ux, y: uy, unit: measureUnit });
      }
    }
    if (cropDragHandle) {
      pointerMovedRef.current = true;
      const dxPt = (e.clientX - cropDragHandle.startClientX) / scale;
      const dyPt = (e.clientY - cropDragHandle.startClientY) / scale;
      const { side, origInsets, imgW, imgH } = cropDragHandle;
      setCropInsets(() => {
        const next = { ...origInsets };
        if (side === 'left') {
          const maxLeft = Math.max(0, 88 - origInsets.right);
          next.left = Math.round(Math.max(0, Math.min(maxLeft, origInsets.left + (dxPt / Math.max(1, imgW)) * 100)));
        } else if (side === 'right') {
          const maxRight = Math.max(0, 88 - origInsets.left);
          next.right = Math.round(Math.max(0, Math.min(maxRight, origInsets.right - (dxPt / Math.max(1, imgW)) * 100)));
        } else if (side === 'top') {
          const maxTop = Math.max(0, 88 - origInsets.bottom);
          next.top = Math.round(Math.max(0, Math.min(maxTop, origInsets.top + (dyPt / Math.max(1, imgH)) * 100)));
        } else if (side === 'bottom') {
          const maxBottom = Math.max(0, 88 - origInsets.top);
          next.bottom = Math.round(Math.max(0, Math.min(maxBottom, origInsets.bottom - (dyPt / Math.max(1, imgH)) * 100)));
        }
        return next;
      });
      return;
    }
    if (draggingStickyTip) {
      pointerMovedRef.current = true;
      const pt = toUnscaledCoords(e.clientX, e.clientY);
      updateStateLive((prev) => ({
        ...prev,
        annotations: prev.annotations.map((an) =>
          an.id === draggingStickyTip.id
            ? {
                ...an,
                stickyTipX: Math.round(pt.x),
                stickyTipY: Math.round(pt.y),
                stickyArrow: an.stickyArrow === 'none' ? 'top-left' : an.stickyArrow,
              }
            : an
        ),
      }));
      return;
    }

    if (resizingTextBox) {
      pointerMovedRef.current = true;
      const dx = (e.clientX - resizingTextBox.startClientX) / scale;
      const newW = Math.round(Math.max(70, Math.min(pageSize.width - 20, resizingTextBox.origW + dx)));
      updateStateLive((prev) => ({
        ...prev,
        addedTexts: prev.addedTexts.map((tb) =>
          tb.id === resizingTextBox.id ? { ...tb, width: newW } : tb
        ),
      }));
      return;
    }

    if (resizingImage) {
      pointerMovedRef.current = true;
      const dx = (e.clientX - resizingImage.startClientX) / scale;
      const dy = (e.clientY - resizingImage.startClientY) / scale;
      const { handle, lockAspect, origX, origY, origW, origH } = resizingImage;
      const aspect = origW / Math.max(1, origH);
      const isEdge = handle === 'n' || handle === 's' || handle === 'e' || handle === 'w';

      let newX = origX;
      let newY = origY;
      let newW = origW;
      let newH = origH;

      if (isEdge || !lockAspect) {
        if (handle.includes('e')) {
          newW = Math.max(20, Math.min(pageSize.width - origX, origW + dx));
        }
        if (handle.includes('s')) {
          newH = Math.max(20, Math.min(pageSize.height - origY, origH + dy));
        }
        if (handle.includes('w')) {
          const clampedX = Math.max(0, Math.min(origX + origW - 20, origX + dx));
          newW = origW + (origX - clampedX);
          newX = clampedX;
        }
        if (handle.includes('n')) {
          const clampedY = Math.max(0, Math.min(origY + origH - 20, origY + dy));
          newH = origH + (origY - clampedY);
          newY = clampedY;
        }
      } else {
        if (handle === 'se') {
          newW = Math.max(
            24,
            Math.min(
              pageSize.width - origX,
              origW + (Math.abs(dx) >= Math.abs(dy) ? dx : dy * aspect)
            )
          );
        } else if (handle === 'ne') {
          newW = Math.max(
            24,
            Math.min(
              pageSize.width - origX,
              origW + (Math.abs(dx) >= Math.abs(dy) ? dx : -dy * aspect)
            )
          );
        } else if (handle === 'sw') {
          const deltaW = Math.abs(dx) >= Math.abs(dy) ? -dx : dy * aspect;
          newW = Math.max(24, Math.min(origX + origW, origW + deltaW));
          newX = origX + (origW - newW);
        } else if (handle === 'nw') {
          const deltaW = Math.abs(dx) >= Math.abs(dy) ? -dx : -dy * aspect;
          newW = Math.max(24, Math.min(origX + origW, origW + deltaW));
          newX = origX + (origW - newW);
        }
        newH = Math.max(24, newW / aspect);
        if (handle === 'ne' || handle === 'nw') {
          newY = Math.max(0, origY + (origH - newH));
        }
      }

      updateStateLive((prev) => ({
        ...prev,
        addedImages: prev.addedImages.map((im) =>
          im.id === resizingImage.id
            ? {
                ...im,
                x: Math.round(newX),
                y: Math.round(newY),
                width: Math.round(newW),
                height: Math.round(newH),
              }
            : im
        ),
      }));
      return;
    }

    if (resizingAnnotation) {
      pointerMovedRef.current = true;
      const dx = (e.clientX - resizingAnnotation.startClientX) / scale;
      const dy = (e.clientY - resizingAnnotation.startClientY) / scale;
      const { id, handle, origX, origY, origW, origH } = resizingAnnotation;

      updateStateLive((prev) => ({
        ...prev,
        annotations: prev.annotations.map((an) => {
          if (an.id !== id) return an;
          if (an.kind === 'arrow' || an.kind === 'underline' || an.kind === 'strikethrough') {
            if (handle === 'start') {
              const nextX = Math.max(0, Math.min(pageSize.width, origX + dx));
              const nextY = an.kind === 'arrow' ? Math.max(0, Math.min(pageSize.height, origY + dy)) : origY;
              return {
                ...an,
                x: nextX,
                y: nextY,
                width: origW - (nextX - origX),
                height: an.kind === 'arrow' ? origH - (nextY - origY) : origH,
              };
            }
            const nextEndX = Math.max(0, Math.min(pageSize.width, origX + origW + dx));
            const nextEndY = Math.max(0, Math.min(pageSize.height, origY + origH + dy));
            return {
              ...an,
              width: nextEndX - origX,
              height: an.kind === 'arrow' ? nextEndY - origY : origH,
            };
          }

          if (an.kind === 'signature') {
            const aspect = origW / Math.max(1, origH);
            const nw = Math.max(40, Math.min(pageSize.width - origX, origW + (Math.abs(dx) >= Math.abs(dy) ? dx : dy * aspect)));
            const nh = Math.max(20, nw / aspect);
            return { ...an, width: Math.round(nw), height: Math.round(nh) };
          }

          const minW = an.kind === 'sticky' ? 92 : an.kind === 'stamp' ? 68 : an.kind === 'formField' ? 18 : 14;
          const minH = an.kind === 'sticky' ? 44 : an.kind === 'stamp' ? 22 : an.kind === 'formField' ? 16 : 10;
          let nx = origX;
          let ny = origY;
          let nw = origW;
          let nh = origH;
          if (handle.includes('e')) {
            nw = Math.max(minW, Math.min(pageSize.width - origX, origW + dx));
          }
          if (handle.includes('s')) {
            nh = Math.max(minH, Math.min(pageSize.height - origY, origH + dy));
          }
          if (handle.includes('w')) {
            const clampedX = Math.max(0, Math.min(origX + origW - minW, origX + dx));
            nw = origW + (origX - clampedX);
            nx = clampedX;
          }
          if (handle.includes('n')) {
            const clampedY = Math.max(0, Math.min(origY + origH - minH, origY + dy));
            nh = origH + (origY - clampedY);
            ny = clampedY;
          }
          return { ...an, x: nx, y: ny, width: nw, height: nh };
        }),
      }));
      return;
    }

    if (pendingRunDragRef.current) {
      const pending = pendingRunDragRef.current;
      const rawDx = e.clientX - pending.startClientX;
      const rawDy = e.clientY - pending.startClientY;
      if (Math.hypot(rawDx, rawDy) > 5) {
        const run = pending.run;
        pendingRunDragRef.current = null;
        pointerMovedRef.current = true;
        const newRepId = nextElementId('rep');
        const bgHex = sampleCanvasBgHex(run);
        const inferredFont = inferOfficialFontFromPdfName(run.fontName, run.str);
        const dxPt = rawDx / scale;
        const dyPt = rawDy / scale;
        const nextX = Math.round(Math.max(0, Math.min(pageSize.width - 16, run.x + dxPt)));
        const nextY = Math.round(Math.max(0, Math.min(pageSize.height - 12, run.y + dyPt)));

        beginTransaction('Move PDF text');
        updateStateLive((prev) => {
          const existing = prev.replacements.find((r) => r.runId === run.id);
          if (existing) {
            return {
              ...prev,
              replacements: prev.replacements.map((r) =>
                r.id === existing.id ? { ...r, x: nextX, y: nextY } : r
              ),
            };
          }
          return {
            ...prev,
            replacements: [
              ...prev.replacements,
              {
                id: newRepId,
                runId: run.id,
                pageNumber,
                originalText: run.str,
                newText: run.str,
                deleted: false,
                maskX: run.x,
                maskY: run.y,
                maskWidth: run.width,
                maskHeight: run.height,
                x: nextX,
                y: nextY,
                width: run.width,
                height: run.height,
                fontSize: Math.round(run.fontSize),
                fontFamily: inferredFont,
                color: '#1E293B',
                backgroundColor: bgHex,
                bold: false,
                italic: false,
                underline: false,
                align: 'left',
                letterSpacing: 0,
              },
            ],
          };
        });
        setSelectedRepId(newRepId);
        setDraggingReplacement({
          repId: newRepId,
          startClientX: pending.startClientX,
          startClientY: pending.startClientY,
          origX: run.x,
          origY: run.y,
          wasSelectedBeforeDown: true,
          runForTap: run,
        });
      }
      return;
    }

    if (draggingReplacement) {
      const rawDx = e.clientX - draggingReplacement.startClientX;
      const rawDy = e.clientY - draggingReplacement.startClientY;
      if (Math.hypot(rawDx, rawDy) > 4) {
        pointerMovedRef.current = true;
      }
      const dx = rawDx / scale;
      const dy = rawDy / scale;
      let nx = Math.max(0, Math.min(pageSize.width - 16, draggingReplacement.origX + dx));
      let ny = Math.max(0, Math.min(pageSize.height - 12, draggingReplacement.origY + dy));

      const repItem = stateRef.current.replacements.find((r) => r.id === draggingReplacement.repId);
      const itemW = repItem?.width || draggingReplacement.runForTap.width || 40;
      const itemH = repItem?.height || draggingReplacement.runForTap.height || 16;
      let gx: number | undefined;
      let gy: number | undefined;
      if (pointerMovedRef.current) {
        const cx = nx + itemW / 2;
        const pageCx = pageSize.width / 2;
        if (Math.abs(cx - pageCx) <= 4.5) {
          nx = pageCx - itemW / 2;
          gx = pageCx;
        } else if (Math.abs(nx - 24) <= 4) {
          nx = 24;
          gx = 24;
        } else if (Math.abs(nx + itemW - (pageSize.width - 24)) <= 4) {
          nx = pageSize.width - 24 - itemW;
          gx = pageSize.width - 24;
        }
        const cy = ny + itemH / 2;
        const pageCy = pageSize.height / 2;
        if (Math.abs(cy - pageCy) <= 4.5) {
          ny = pageCy - itemH / 2;
          gy = pageCy;
        }
      }
      setSnapGuides(gx !== undefined || gy !== undefined ? { x: gx, y: gy } : null);

      const finalX = Math.round(nx);
      const finalY = Math.round(ny);
      updateStateLive((prev) => ({
        ...prev,
        replacements: prev.replacements.map((r) =>
          r.id === draggingReplacement.repId ? { ...r, x: finalX, y: finalY } : r
        ),
      }));
      return;
    }

    if (draggingItem) {
      const rawDx = e.clientX - draggingItem.startClientX;
      const rawDy = e.clientY - draggingItem.startClientY;
      if (Math.hypot(rawDx, rawDy) > 4) {
        pointerMovedRef.current = true;
      }
      const dx = rawDx / scale;
      const dy = rawDy / scale;
      let nx = Math.max(0, Math.min(pageSize.width - 20, draggingItem.origX + dx));
      let ny = Math.max(0, Math.min(pageSize.height - 20, draggingItem.origY + dy));

      // Gentle magnetic snap to page center & 24pt margins for crisp placement
      let itemW = 0;
      let itemH = 0;
      let canSnap = true;
      if (draggingItem.kind === 'image') {
        const im = stateRef.current.addedImages.find((x) => x.id === draggingItem.id);
        itemW = im?.width || 0;
        itemH = im?.height || 0;
      } else if (draggingItem.kind === 'textBox') {
        const tb = stateRef.current.addedTexts.find((x) => x.id === draggingItem.id);
        itemW = tb?.width || 0;
        itemH = tb ? tb.fontSize * 1.4 : 0;
      } else {
        const an = stateRef.current.annotations.find((x) => x.id === draggingItem.id);
        if (!an || an.kind === 'freehand' || an.kind === 'arrow') canSnap = false;
        else {
          itemW = Math.abs(an.width || 0);
          itemH = Math.abs(an.height || 0);
        }
      }

      let gx: number | undefined;
      let gy: number | undefined;
      if (canSnap && itemW > 0 && pointerMovedRef.current) {
        if (gridSnap) {
          const snapped = snapPointToGrid({ x: nx, y: ny }, 14.1732);
          nx = snapped.x;
          ny = snapped.y;
        }
        const cx = nx + itemW / 2;
        const pageCx = pageSize.width / 2;
        if (Math.abs(cx - pageCx) <= 4.5) {
          nx = pageCx - itemW / 2;
          gx = pageCx;
        } else if (Math.abs(nx - 24) <= 4) {
          nx = 24;
          gx = 24;
        } else if (Math.abs(nx + itemW - (pageSize.width - 24)) <= 4) {
          nx = pageSize.width - 24 - itemW;
          gx = pageSize.width - 24;
        }
        const cy = ny + itemH / 2;
        const pageCy = pageSize.height / 2;
        if (itemH > 0 && Math.abs(cy - pageCy) <= 4.5) {
          ny = pageCy - itemH / 2;
          gy = pageCy;
        }
      }
      setSnapGuides(gx !== undefined || gy !== undefined ? { x: gx, y: gy } : null);

      const actualDx = nx - draggingItem.origX;
      const actualDy = ny - draggingItem.origY;
      const origsList =
        draggingItem.multiOrigs && draggingItem.multiOrigs.length > 0
          ? draggingItem.multiOrigs
          : [
              {
                kind: draggingItem.kind,
                id: draggingItem.id,
                origX: draggingItem.origX,
                origY: draggingItem.origY,
                origPoints: draggingItem.origPoints,
                origTipX: draggingItem.origTipX,
                origTipY: draggingItem.origTipY,
              },
            ];
      const imgOrigMap = new Map(origsList.filter((o) => o.kind === 'image').map((o) => [o.id, o]));
      const tbOrigMap = new Map(origsList.filter((o) => o.kind === 'textBox').map((o) => [o.id, o]));
      const annOrigMap = new Map(origsList.filter((o) => o.kind === 'annotation').map((o) => [o.id, o]));

      updateStateLive((prev) => ({
        ...prev,
        addedImages:
          imgOrigMap.size > 0
            ? prev.addedImages.map((im) => {
                const o = imgOrigMap.get(im.id);
                if (!o) return im;
                return {
                  ...im,
                  x: Math.round(Math.max(0, Math.min(pageSize.width - 10, o.origX + actualDx))),
                  y: Math.round(Math.max(0, Math.min(pageSize.height - 10, o.origY + actualDy))),
                };
              })
            : prev.addedImages,
        addedTexts:
          tbOrigMap.size > 0
            ? prev.addedTexts.map((tb) => {
                const o = tbOrigMap.get(tb.id);
                if (!o) return tb;
                return {
                  ...tb,
                  x: Math.round(Math.max(0, Math.min(pageSize.width - 10, o.origX + actualDx))),
                  y: Math.round(Math.max(0, Math.min(pageSize.height - 10, o.origY + actualDy))),
                };
              })
            : prev.addedTexts,
        annotations:
          annOrigMap.size > 0
            ? prev.annotations.map((an) => {
                const o = annOrigMap.get(an.id);
                if (!o) return an;
                if (an.kind === 'freehand' && o.origPoints) {
                  return {
                    ...an,
                    points: o.origPoints.map((pt) => ({
                      x: pt.x + actualDx,
                      y: pt.y + actualDy,
                    })),
                  };
                }
                if (an.kind === 'sticky') {
                  return {
                    ...an,
                    x: Math.round(Math.max(0, Math.min(pageSize.width - 10, o.origX + actualDx))),
                    y: Math.round(Math.max(0, Math.min(pageSize.height - 10, o.origY + actualDy))),
                    ...(o.origTipX !== undefined && o.origTipY !== undefined
                      ? {
                          stickyTipX: Math.max(4, Math.min(pageSize.width - 4, o.origTipX + actualDx)),
                          stickyTipY: Math.max(4, Math.min(pageSize.height - 4, o.origTipY + actualDy)),
                        }
                      : {}),
                  };
                }
                return {
                  ...an,
                  x: Math.round(Math.max(0, Math.min(pageSize.width - 10, o.origX + actualDx))),
                  y: Math.round(Math.max(0, Math.min(pageSize.height - 10, o.origY + actualDy))),
                };
              })
            : prev.annotations,
      }));
      return;
    }

    if (activeTool === 'eraser') {
      const pt = toUnscaledCoords(e.clientX, e.clientY);
      setEraserCursor(pt);
      if (erasingActiveRef.current) {
        eraseAtPoint(pt);
      }
      return;
    }

    if (!dragStartRef.current) return;
    if (activeTool === 'select') {
      const pt = toUnscaledCoords(e.clientX, e.clientY);
      const sx = dragStartRef.current.x;
      const sy = dragStartRef.current.y;
      const mBox = {
        x: Math.min(sx, pt.x),
        y: Math.min(sy, pt.y),
        w: Math.abs(pt.x - sx),
        h: Math.abs(pt.y - sy),
      };
      marqueeBoxRef.current = mBox;
      setMarqueeBox(mBox);
      return;
    }
    if (activeTool === 'draw') {
      if (stylusPalmRejection && e.pointerType === 'touch') return;
      const nativeEvt = e.nativeEvent as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] };
      const coalesced = typeof nativeEvt.getCoalescedEvents === 'function' ? nativeEvt.getCoalescedEvents() : null;
      const events = coalesced && coalesced.length > 0 ? coalesced : [e.nativeEvent];
      const nextPts = [...liveFreehandRef.current];
      let added = false;
      for (const ev of events) {
        const pt = toUnscaledCoords(ev.clientX, ev.clientY);
        const last = nextPts[nextPts.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.5) {
          nextPts.push(pt);
          added = true;
        }
      }
      if (added) {
        liveFreehandRef.current = nextPts;
        setLiveFreehand(nextPts);
      }
    } else {
      const rawPt = toUnscaledCoords(e.clientX, e.clientY);
      const sx = dragStartRef.current.x;
      const sy = dragStartRef.current.y;
      let pt = gridSnap ? snapPointToGrid(rawPt, 14.1732) : rawPt;
      if (activeTool === 'arrow' && (orthoSnap || e.shiftKey)) {
        pt = snapPointToOrtho({ x: sx, y: sy }, pt);
      }
      let box: { x: number; y: number; w: number; h: number };
      if (activeTool === 'arrow') {
        box = { x: sx, y: sy, w: pt.x - sx, h: pt.y - sy };
      } else if (activeTool === 'underline') {
        // Keep underline strictly horizontal at the traced finger/cursor Y line
        box = {
          x: Math.min(sx, pt.x),
          y: pt.y - 2,
          w: Math.abs(pt.x - sx),
          h: 2,
        };
      } else if (activeTool === 'strike') {
        box = {
          x: Math.min(sx, pt.x),
          y: pt.y - 1,
          w: Math.abs(pt.x - sx),
          h: 2,
        };
      } else {
        box = {
          x: Math.min(sx, pt.x),
          y: Math.min(sy, pt.y),
          w: Math.abs(pt.x - sx),
          h: Math.abs(pt.y - sy),
        };
      }
      liveBoxRef.current = box;
      setLiveBox(box);
    }
  };

  const handleOverlayPointerCancel = () => {
    if (radialHoldTimerRef.current) {
      clearTimeout(radialHoldTimerRef.current);
      radialHoldTimerRef.current = null;
    }
    setCropDragHandle(null);
    setDraggingStickyTip(null);
    setResizingTextBox(null);
    setResizingImage(null);
    setResizingAnnotation(null);
    setDraggingReplacement(null);
    pendingRunDragRef.current = null;
    setDraggingItem(null);
    setSnapGuides(null);
    erasingActiveRef.current = false;
    erasedAnythingRef.current = false;
    setEraserCursor(null);
    cancelTransaction();
    dragStartRef.current = null;
    liveFreehandRef.current = [];
    liveBoxRef.current = null;
    marqueeBoxRef.current = null;
    setLiveFreehand([]);
    setLiveBox(null);
    setMarqueeBox(null);
  };

  const handleOverlayPointerUp = (e?: React.PointerEvent<HTMLDivElement>) => {
    if (radialHoldTimerRef.current) {
      clearTimeout(radialHoldTimerRef.current);
      radialHoldTimerRef.current = null;
    }
    setSnapGuides(null);
    if (pendingRunDragRef.current) {
      const pending = pendingRunDragRef.current;
      pendingRunDragRef.current = null;
      if (pending.capturedByOverlay) {
        lastGestureEndTsRef.current = performance.now();
        handleOpenTextRunEditor(pending.run);
        return;
      }
    }
    if (draggingReplacement) {
      lastGestureEndTsRef.current = performance.now();
      const wasTap = !pointerMovedRef.current;
      const dr = draggingReplacement;
      if (!wasTap) {
        commitTransaction('Move edited text');
      } else {
        cancelTransaction();
      }
      setDraggingReplacement(null);
      if (wasTap) {
        if (activeTool === 'editText' && !moveTextMode) {
          handleOpenTextRunEditor(dr.runForTap);
        } else if (dr.wasSelectedBeforeDown) {
          handleOpenTextRunEditor(dr.runForTap);
        } else {
          setSelectedRepId(dr.repId);
        }
      }
      return;
    }
    if (cropDragHandle) {
      lastGestureEndTsRef.current = performance.now();
      setCropDragHandle(null);
      return;
    }
    if (draggingStickyTip) {
      lastGestureEndTsRef.current = performance.now();
      if (pointerMovedRef.current) commitTransaction('Move sticky note arrow');
      else cancelTransaction();
      setDraggingStickyTip(null);
      return;
    }
    if (resizingTextBox) {
      lastGestureEndTsRef.current = performance.now();
      if (pointerMovedRef.current) commitTransaction('Resize text box');
      else cancelTransaction();
      setResizingTextBox(null);
      return;
    }
    if (resizingImage) {
      lastGestureEndTsRef.current = performance.now();
      if (pointerMovedRef.current) commitTransaction('Resize image');
      else cancelTransaction();
      setResizingImage(null);
      return;
    }
    if (resizingAnnotation) {
      lastGestureEndTsRef.current = performance.now();
      if (pointerMovedRef.current) commitTransaction('Resize annotation');
      else cancelTransaction();
      setResizingAnnotation(null);
      return;
    }
    if (draggingItem) {
      lastGestureEndTsRef.current = performance.now();
      const wasTap = !pointerMovedRef.current;
      const item = draggingItem;
      if (!wasTap) commitTransaction('Move element');
      else cancelTransaction();
      setDraggingItem(null);
      if (wasTap) {
        if (item.toggleOffOnTap) {
          const gid = (() => {
            const s = stateRef.current;
            if (item.kind === 'image') return s.addedImages.find((x) => x.id === item.id)?.groupId;
            if (item.kind === 'textBox') return s.addedTexts.find((x) => x.id === item.id)?.groupId;
            return s.annotations.find((x) => x.id === item.id)?.groupId;
          })();
          setSelectedElements((prev) =>
            prev.filter((s) => {
              if (s.kind === item.kind && s.id === item.id) return false;
              if (!gid) return true;
              const snap = stateRef.current;
              const siblingGid =
                s.kind === 'image'
                  ? snap.addedImages.find((x) => x.id === s.id)?.groupId
                  : s.kind === 'textBox'
                  ? snap.addedTexts.find((x) => x.id === s.id)?.groupId
                  : snap.annotations.find((x) => x.id === s.id)?.groupId;
              return siblingGid !== gid;
            })
          );
          return;
        }
        const clickedGroupSel = expandSelectionByGroups(
          stateRef.current,
          pageNumber,
          [{ kind: item.kind, id: item.id }]
        );
        if (!multiSelectMode && selectedElements.length > 1 && clickedGroupSel.length <= 1) {
          setSelectedElement({ kind: item.kind, id: item.id });
          return;
        }
        if (!multiSelectMode) {
          if (clickedGroupSel.length > 1) {
            setSelectedElements(clickedGroupSel);
            return;
          }
          setSelectedElement({ kind: item.kind, id: item.id });
          // Tap once to select & reveal resize/editing controls; tap again (already selected) to edit in place
          if (item.wasSelectedBeforeDown) {
            if (item.kind === 'image') {
              setPropertiesTab('objects');
              setShowPropertiesPanel(true);
            } else if (item.kind === 'textBox') {
              const tb = stateRef.current.addedTexts.find((x) => x.id === item.id);
              if (tb) openEditAddedTextBox(tb);
            } else if (item.kind === 'annotation') {
              const ann = stateRef.current.annotations.find((x) => x.id === item.id);
              if (ann?.kind === 'sticky') openEditStickyNote(ann);
              else if (ann?.kind === 'stamp') openEditStamp(ann);
              else if (ann?.kind === 'formField') openEditFormField(ann);
              else if (ann) {
                setPropertiesTab('objects');
                setShowPropertiesPanel(true);
              }
            }
          }
        }
      }
      return;
    }
    if (erasingActiveRef.current) {
      lastGestureEndTsRef.current = performance.now();
      erasingActiveRef.current = false;
      if (erasedAnythingRef.current) commitTransaction('Erase');
      else cancelTransaction();
      erasedAnythingRef.current = false;
      return;
    }

    if (!dragStartRef.current) return;
    if (activeTool === 'select') {
      const mBox = marqueeBoxRef.current;
      dragStartRef.current = null;
      marqueeBoxRef.current = null;
      setMarqueeBox(null);
      if (mBox && (mBox.w > 6 || mBox.h > 6)) {
        lastGestureEndTsRef.current = performance.now();
        const unified = buildUnifiedPageItems(stateRef.current, pageNumber);
        const rawHits: SelectedElementRef[] = [];
        for (const u of unified) {
          if (u.item.visible === false || u.item.locked) continue;
          const b = getElementBounds(u.kind, u.item);
          const overlaps =
            b.x <= mBox.x + mBox.w &&
            b.x + b.w >= mBox.x &&
            b.y <= mBox.y + mBox.h &&
            b.y + b.h >= mBox.y;
          if (overlaps) rawHits.push({ kind: u.kind, id: u.id });
        }
        const hits = expandSelectionByGroups(stateRef.current, pageNumber, rawHits);
        if (e?.shiftKey || multiSelectMode) {
          setSelectedElements((prev) => {
            const seen = new Set(prev.map((s) => `${s.kind}:${s.id}`));
            const merged = [...prev];
            for (const h of hits) {
              if (!seen.has(`${h.kind}:${h.id}`)) merged.push(h);
            }
            return merged;
          });
        } else {
          setSelectedElements(hits);
        }
      } else if (!multiSelectMode && !e?.shiftKey) {
        setSelectedElements([]);
      }
      return;
    }

    const finalPts = liveFreehandRef.current;
    const finalBox = liveBoxRef.current;

    if (activeTool === 'editText' && finalBox && Math.abs(finalBox.w) > 8 && Math.abs(finalBox.h) > 6) {
      lastGestureEndTsRef.current = performance.now();
      const bx = Math.min(finalBox.x, finalBox.x + finalBox.w);
      const by = Math.min(finalBox.y, finalBox.y + finalBox.h);
      const bw = Math.abs(finalBox.w);
      const bh = Math.abs(finalBox.h);
      const customRun: ExtractedTextRun = {
        id: nextElementId(`custom_run_${pageNumber}`),
        pageNumber,
        str: '',
        x: bx,
        y: by,
        width: Math.max(14, bw),
        height: Math.max(10, bh),
        fontSize: Math.max(6, Math.min(44, Math.round(bh * 0.78))),
        fontName: 'Arial',
      };
      dragStartRef.current = null;
      liveFreehandRef.current = [];
      liveBoxRef.current = null;
      setLiveFreehand([]);
      setLiveBox(null);
      handleOpenTextRunEditor(customRun);
      return;
    }

    if (activeTool === 'draw' && finalPts.length >= 1) {
      lastGestureEndTsRef.current = performance.now();
      const rawPts =
        finalPts.length === 1
          ? [finalPts[0], { x: finalPts[0].x + 0.5, y: finalPts[0].y + 0.5 }]
          : finalPts;
      // Midpoint smoothing pass for crisp stylus/mouse curves
      const strokePts =
        rawPts.length >= 3
          ? rawPts.map((p, idx, arr) =>
              idx === 0 || idx === arr.length - 1
                ? p
                : {
                    x: (arr[idx - 1].x + p.x * 2 + arr[idx + 1].x) / 4,
                    y: (arr[idx - 1].y + p.y * 2 + arr[idx + 1].y) / 4,
                  }
            )
          : rawPts;
      commitState((prev) => ({
        ...prev,
        annotations: [
          ...prev.annotations,
          {
            id: nextElementId('ann'),
            pageNumber,
            kind: 'freehand',
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            color: activeColor,
            strokeWidth,
            opacity: penOpacity,
            points: strokePts,
            zIndex: getNextTopZIndex(prev, pageNumber),
          },
        ],
      }));
    } else if (activeTool === 'formField' && finalBox) {
      lastGestureEndTsRef.current = performance.now();
      const draggedEnough = Math.abs(finalBox.w) > 10 || Math.abs(finalBox.h) > 10;
      const defaultW = formFieldType === 'checkbox' ? 22 : 160;
      const defaultH = formFieldType === 'checkbox' ? 22 : 26;
      const fx = draggedEnough
        ? Math.max(4, Math.min(pageSize.width - 20, finalBox.x))
        : Math.max(4, Math.min(pageSize.width - defaultW - 4, finalBox.x - defaultW / 2));
      const fy = draggedEnough
        ? Math.max(4, Math.min(pageSize.height - 20, finalBox.y))
        : Math.max(4, Math.min(pageSize.height - defaultH - 4, finalBox.y - defaultH / 2));
      const fw = draggedEnough ? Math.max(18, Math.abs(finalBox.w)) : defaultW;
      const fh = draggedEnough ? Math.max(16, Math.abs(finalBox.h)) : defaultH;
      const newFieldId = nextElementId('fld');
      const countExisting = stateRef.current.annotations.filter((a) => a.kind === 'formField').length + 1;
      const fName = `${formFieldType}_${countExisting}`;
      commitState((prev) => ({
        ...prev,
        annotations: [
          ...prev.annotations,
          {
            id: newFieldId,
            pageNumber,
            kind: 'formField',
            x: fx,
            y: fy,
            width: fw,
            height: fh,
            color: activeColor || '#2563EB',
            fontSize: 11,
            fieldType: formFieldType,
            fieldName: fName,
            fieldDefault: formFieldType === 'checkbox' ? 'false' : '',
            fieldOptions: formFieldType === 'dropdown' ? ['Option 1', 'Option 2', 'Option 3'] : undefined,
            zIndex: getNextTopZIndex(prev, pageNumber),
          },
        ],
      }), 'Add form field');
      setSelectedElement({ kind: 'annotation', id: newFieldId });
      if (!keepToolActive) {
        setActiveTool('select');
      }
    } else if (finalBox && (Math.abs(finalBox.w) > 5 || Math.abs(finalBox.h) > 5)) {
      lastGestureEndTsRef.current = performance.now();
      const kindMap: Record<string, AnnotationOverlay['kind']> = {
        highlight: 'highlight',
        underline: 'underline',
        strike: 'strikethrough',
        rect: 'rect',
        circle: 'circle',
        arrow: 'arrow',
        whiteout: 'whiteout',
        redact: 'redact',
      };
      const kind = kindMap[activeTool];
      if (kind) {
        const finalH =
          kind === 'highlight'
            ? Math.max(12, finalBox.h)
            : kind === 'underline' || kind === 'strikethrough'
            ? 2
            : kind === 'arrow'
            ? finalBox.h
            : Math.max(10, finalBox.h);
        const newAnnId = nextElementId('ann');
        commitState((prev) => ({
          ...prev,
          annotations: [
            ...prev.annotations,
            {
              id: newAnnId,
              pageNumber,
              kind,
              x: finalBox.x,
              y: finalBox.y,
              width: kind === 'arrow' ? finalBox.w : Math.max(10, finalBox.w),
              height: finalH,
              color:
                kind === 'redact'
                  ? '#000000'
                  : kind === 'whiteout'
                  ? whiteoutColor
                  : activeColor,
              strokeWidth,
              opacity: kind === 'highlight' ? highlightOpacity : 1,
              lineStyle:
                kind === 'rect' || kind === 'circle' || kind === 'arrow' ? lineStyle : undefined,
              arrowStyle: kind === 'arrow' ? arrowStyle : undefined,
              fillColor:
                kind === 'redact'
                  ? '#000000'
                  : kind === 'whiteout'
                  ? whiteoutColor
                  : (kind === 'rect' || kind === 'circle') && shapeFilled
                  ? activeColor
                  : undefined,
              zIndex: getNextTopZIndex(prev, pageNumber),
            },
          ],
        }));
        setSelectedElement({ kind: 'annotation', id: newAnnId });
        if (!keepToolActive) {
          setActiveTool('select');
        }
      }
    }
    dragStartRef.current = null;
    liveFreehandRef.current = [];
    liveBoxRef.current = null;
    setLiveFreehand([]);
    setLiveBox(null);
  };

  const sampleCanvasBgHex = (run: ExtractedTextRun): string => {
    const canvas = canvasRef.current;
    if (!canvas || !pageSize.width || !pageSize.height) return '#FFFFFF';
    const ctx = canvas.getContext('2d');
    if (!ctx) return '#FFFFFF';
    const sx = canvas.width / pageSize.width;
    const sy = canvas.height / pageSize.height;
    const x1 = Math.max(0, Math.min(canvas.width - 1, Math.round((run.x - 2) * sx)));
    const x2 = Math.max(0, Math.min(canvas.width - 1, Math.round((run.x + run.width + 2) * sx)));
    const y1 = Math.max(0, Math.min(canvas.height - 1, Math.round((run.y - 2) * sy)));
    const y2 = Math.max(0, Math.min(canvas.height - 1, Math.round((run.y + run.height + 2) * sy)));
    const pts: Array<[number, number]> = [
      [x1, y1],
      [x2, y1],
      [x1, y2],
      [x2, y2],
    ];
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    for (const [px, py] of pts) {
      try {
        const d = ctx.getImageData(px, py, 1, 1).data;
        if (d[3] > 20) {
          rSum += d[0];
          gSum += d[1];
          bSum += d[2];
          count += 1;
        }
      } catch {
        // Ignore read error
      }
    }
    if (count === 0) return '#FFFFFF';
    const toHex = (n: number) =>
      Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${toHex(rSum / count)}${toHex(gSum / count)}${toHex(bSum / count)}`;
  };

  const handleOpenTextRunEditor = (run: ExtractedTextRun) => {
    const existing = stateRef.current.replacements.find((r) => r.runId === run.id);
    const originX = existing?.maskX ?? run.x;
    const originY = existing?.maskY ?? run.y;
    setInlineEditTarget(null);
    setCroppingImageId(null);
    setPropertiesTab('text');
    setEditingRun(run);
    setRunDraft({
      text: existing ? existing.newText : run.str,
      fontSize: existing ? existing.fontSize : Math.round(run.fontSize),
      fontFamily: existing?.fontFamily || inferOfficialFontFromPdfName(run.fontName, run.str),
      color: existing?.color || '#1E293B',
      backgroundColor: existing?.backgroundColor || sampleCanvasBgHex(run),
      bold: existing?.bold || false,
      italic: existing?.italic || false,
      underline: existing?.underline || false,
      align: existing?.align || 'left',
      letterSpacing: existing?.letterSpacing || 0,
      dx: existing ? Math.round(existing.x - originX) : 0,
      dy: existing ? Math.round(existing.y - originY) : 0,
    });
    setTimeout(() => runTextareaRef.current?.focus(), 0);
  };

  const handleOpenTextRunEditorWithPainter = (run: ExtractedTextRun) => {
    if (formatPainterActive && copiedTextFormat) {
      const existing = stateRef.current.replacements.find((r) => r.runId === run.id);
      const nextRepId = nextElementId('rep');
      const bgColor = existing?.backgroundColor || sampleCanvasBgHex(run);
      commitState((prev) => ({
        ...prev,
        replacements: [
          ...prev.replacements.filter((r) => r.runId !== run.id),
          {
            id: nextRepId,
            runId: run.id,
            pageNumber,
            originalText: run.str,
            newText: existing ? existing.newText : run.str,
            deleted: false,
            maskX: existing?.maskX ?? run.x,
            maskY: existing?.maskY ?? run.y,
            maskWidth: existing?.maskWidth ?? run.width,
            maskHeight: existing?.maskHeight ?? run.height,
            x: existing?.x ?? run.x,
            y: existing?.y ?? run.y,
            width: existing?.width ?? run.width,
            height: existing?.height ?? run.height,
            fontSize: copiedTextFormat.fontSize,
            fontFamily: copiedTextFormat.fontFamily,
            color: copiedTextFormat.color,
            backgroundColor: bgColor,
            bold: copiedTextFormat.bold,
            italic: copiedTextFormat.italic,
            underline: copiedTextFormat.underline,
            align: copiedTextFormat.align,
            letterSpacing: existing?.letterSpacing ?? 0,
          },
        ],
      }), 'Apply format painter');
      flashStatus(language === 'bn' ? 'ফরম্যাট প্রয়োগ হয়েছে' : 'Format style applied', 1600);
      return;
    }
    handleOpenTextRunEditor(run);
  };

  const openRunEditorRef = useRef(handleOpenTextRunEditorWithPainter);
  openRunEditorRef.current = handleOpenTextRunEditorWithPainter;
  const handleSelectRunStable = useCallback((run: ExtractedTextRun) => {
    if (performance.now() - lastGestureEndTsRef.current < 160) return;
    openRunEditorRef.current(run);
  }, []);

  const handleRunPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>, run: ExtractedTextRun) => {
      if (activeTool !== 'editText' || editBoxDrawMode || eyedropperActive) return;
      if (!moveTextMode && e.pointerType === 'touch') return;
      if (!e.isPrimary) return;
      const captured = Boolean(moveTextMode);
      if (captured) {
        e.stopPropagation();
        tryCapturePointer(overlayRef.current, e.pointerId);
      }
      pointerMovedRef.current = false;
      pendingRunDragRef.current = {
        run,
        startClientX: e.clientX,
        startClientY: e.clientY,
        capturedByOverlay: captured,
      };
    },
    [activeTool, editBoxDrawMode, eyedropperActive, moveTextMode]
  );

  const runMissingTextOcr = useCallback(
    async (silentIfEmpty = false) => {
      if (ocrScanning) return;
      const targetPage = pageNumber;
      setOcrScanning(true);
      setStatusMessage(
        silentIfEmpty
          ? t.editor.detectingText
          : language === 'bn'
          ? 'অদৃশ্য/বাংলা টেক্সট স্ক্যান হচ্ছে...'
          : 'Scanning missing text...'
      );
      try {
        const offscreen = document.createElement('canvas');
        const res = await renderPageToCanvas(basePdfRef.current.bytes, targetPage, offscreen, 2.5);
        const usableExisting = [
          ...textRuns.filter((r) => !isCorruptedOrLegacyBengaliRun(r.str, r.fontName)),
          ...(ocrScannedPages[targetPage] || []),
        ];
        const found = await detectOcrLineRuns(
          offscreen,
          targetPage,
          res.unscaledWidth,
          res.unscaledHeight,
          usableExisting,
          'eng+ben'
        );
        if (!isMountedRef.current) return;
        if (found.length > 0) {
          setOcrScannedPages((prev) => ({
            ...prev,
            [targetPage]: [...(prev[targetPage] || []), ...found],
          }));
          flashStatus(
            language === 'bn'
              ? `${found.length}টি এডিটযোগ্য টেক্সট লাইন পাওয়া গেছে`
              : `Found ${found.length} editable text lines`,
            2800
          );
        } else if (!silentIfEmpty) {
          flashStatus(
            language === 'bn'
              ? 'সব টেক্সট চিহ্নিত আছে — প্রয়োজনে "বক্স এঁকে এডিট" ব্যবহার করুন'
              : 'All text detected — use Box Select for any custom area',
            3200
          );
        } else {
          setStatusMessage(null);
        }
      } catch {
        if (!silentIfEmpty) {
          flashStatus(language === 'bn' ? 'টেক্সট স্ক্যান ব্যর্থ হয়েছে' : 'OCR scan failed', 2600);
        } else {
          setStatusMessage(null);
        }
      } finally {
        if (isMountedRef.current) setOcrScanning(false);
      }
    },
    [flashStatus, language, ocrScannedPages, ocrScanning, pageNumber, t.editor.detectingText, textRuns]
  );

  const handleScanMissingTextOcr = () => {
    void runMissingTextOcr(false);
  };

  useEffect(() => {
    if (activeTool !== 'editText') return;
    if (runsLoadedPage !== pageNumber) return;
    if (ocrScanning) return;
    if (autoOcrAttemptedRef.current.pages.has(pageNumber)) return;
    const usableNative = textRuns.filter((r) => !isCorruptedOrLegacyBengaliRun(r.str, r.fontName));
    const hasCorruptedNative = usableNative.length < textRuns.length;
    if (usableNative.length > 0 && !hasCorruptedNative) return;
    autoOcrAttemptedRef.current.pages.add(pageNumber);
    void runMissingTextOcr(true);
  }, [activeTool, ocrScanning, pageNumber, runMissingTextOcr, runsLoadedPage, textRuns]);

  const handleApplyRunReplacement = (deleted: boolean) => {
    if (!editingRun) return;
    const baseRun =
      textRuns.find((r) => r.id === editingRun.id) ||
      (ocrScannedPages[pageNumber] || []).find((r) => r.id === editingRun.id) ||
      editingRun;
    const nextRepId = nextElementId('rep');
    commitState((prev) => {
      const existing = prev.replacements.find((r) => r.runId === editingRun.id);
      const maskX = existing?.maskX ?? baseRun.x;
      const maskY = existing?.maskY ?? baseRun.y;
      const maskWidth = existing?.maskWidth ?? baseRun.width;
      const maskHeight = existing?.maskHeight ?? baseRun.height;
      const filtered = prev.replacements.filter((r) => r.runId !== editingRun.id);
      return {
        ...prev,
        replacements: [
          ...filtered,
          {
            id: nextRepId,
            runId: editingRun.id,
            pageNumber,
            originalText: baseRun.str,
            newText: runDraft.text,
            deleted,
            maskX,
            maskY,
            maskWidth,
            maskHeight,
            x: Math.max(0, maskX + runDraft.dx),
            y: Math.max(0, maskY + runDraft.dy),
            width: editingRun.width,
            height: editingRun.height,
            fontSize: runDraft.fontSize,
            fontFamily: runDraft.fontFamily,
            color: runDraft.color,
            backgroundColor: runDraft.backgroundColor,
            bold: runDraft.bold,
            italic: runDraft.italic,
            underline: runDraft.underline,
            align: runDraft.align,
            letterSpacing: runDraft.letterSpacing,
          },
        ],
      };
    });
    setSelectedRepId(deleted ? null : nextRepId);
    setEditingRun(null);
  };

  const handleRestoreRunOriginal = () => {
    if (!editingRun) return;
    commitState((prev) => ({
      ...prev,
      replacements: prev.replacements.filter((r) => r.runId !== editingRun.id),
    }));
    setSelectedRepId(null);
    setEditingRun(null);
  };

  const handleImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const targetPage = pageNumber;
    const targetPageW = pageSize.width;
    const targetPageH = pageSize.height;
    const reader = new FileReader();
    reader.onerror = () => {
      if (isMountedRef.current) {
        flashStatus('Unable to read image file.', 2800);
      }
    };
    reader.onload = () => {
      if (!isMountedRef.current) return;
      const rawUrl = reader.result as string;
      const img = new Image();
      img.onerror = () => {
        if (isMountedRef.current) {
          flashStatus('Selected image is corrupted or unsupported.', 2800);
        }
      };
      img.onload = () => {
        if (!isMountedRef.current) return;
        const natW = Math.max(1, img.naturalWidth || 180);
        const natH = Math.max(1, img.naturalHeight || 140);
        const maxDim = 1800;
        const ratio = Math.min(1, maxDim / Math.max(natW, natH));
        const cw = Math.max(1, Math.round(natW * ratio));
        const ch = Math.max(1, Math.round(natH * ratio));
        let finalUrl = rawUrl;
        if ((!rawUrl.startsWith('data:image/png') && !rawUrl.startsWith('data:image/jpeg')) || ratio < 1) {
          const c = document.createElement('canvas');
          c.width = cw;
          c.height = ch;
          try {
            const ctx = c.getContext('2d');
            if (!ctx) {
              flashStatus('Unable to process image canvas.', 2800);
              return;
            }
            ctx.drawImage(img, 0, 0, cw, ch);
            finalUrl = c.toDataURL('image/png');
          } finally {
            c.width = 0;
            c.height = 0;
          }
        }
        const w = Math.min(220, natW);
        const h = Math.max(24, Math.round((w / natW) * natH));
        const newId = nextElementId('img');
        closeActiveModals();
        commitState((prev) => ({
          ...prev,
          addedImages: [
            ...prev.addedImages,
            {
              id: newId,
              pageNumber: targetPage,
              dataUrl: finalUrl,
              x: Math.max(16, Math.round((targetPageW - w) / 2)),
              y: Math.max(24, Math.round((targetPageH - h) / 3)),
              width: w,
              height: h,
              rotation: 0,
              zIndex: getNextTopZIndex(prev, targetPage),
            },
          ],
        }));
        setSelectedElement({ kind: 'image', id: newId });
        setActiveTool('select');
        flashStatus(t.editor.tapSelectedHint, 2400);
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (mode: 'version' | 'copy' | 'download', closeAfter = false) => {
    setSaving(true);
    try {
      const baseBytesSnapshot = cloneBuffer(basePdfRef.current.bytes);
      const stateSnapshot = cloneEditorState(stateRef.current) || {
        replacements: [],
        addedTexts: [],
        addedImages: [],
        annotations: [],
      };
      const editedBytes = await applyPdfEditsToBytes(baseBytesSnapshot, stateSnapshot);
      const seal = pendingSig?.attachIntegritySeal
        ? await computeSha256Hex(editedBytes)
        : doc.sha256Seal;

      if (mode === 'download') {
        await saveBufferToDeviceStorage(
          editedBytes,
          doc.name.replace(/\.pdf$/i, '_edited.pdf'),
          'application/pdf'
        );
        flashStatus(language === 'bn' ? 'এক্সপোর্ট সম্পন্ন হয়েছে' : 'Exported modified PDF', 2600);
        return;
      }

      const thumb = await renderPageThumbnail(editedBytes, 1, 200).catch(() => doc.thumbnailDataUrl);
      const now = Date.now();
      const summaryCounts = `${stateSnapshot.replacements.length} text edits, ${stateSnapshot.addedTexts.length} text boxes, ${stateSnapshot.addedImages.length} images, ${stateSnapshot.annotations.length} annotations`;

      if (mode === 'version') {
        const updated: DocumentRecord = {
          ...doc,
          origin: 'edited',
          updatedAt: now,
          sizeBytes: editedBytes.byteLength,
          thumbnailDataUrl: thumb,
          pdfBytes: cloneBuffer(editedBytes),
          basePdfBytes: cloneBuffer(baseBytesSnapshot),
          editorState: cloneEditorState(stateSnapshot),
          sha256Seal: seal,
          versions: [
            {
              id: `ver_${now}`,
              timestamp: now,
              note: `Edited (${summaryCounts})`,
              sizeBytes: editedBytes.byteLength,
              pdfBytes: cloneBuffer(editedBytes),
              editorState: cloneEditorState(stateSnapshot),
            },
            ...doc.versions,
          ],
        };
        await onSaveNewVersion(updated);
        setSavedSnapshot(stateRef.current);
        if (closeAfter) {
          onClose();
        } else {
          flashStatus(t.editor.savedStayHint, 3200);
        }
      } else {
        const copyDoc: DocumentRecord = {
          ...doc,
          id: `doc_${now}`,
          name: doc.name.replace(/\.pdf$/i, '') + ' (Edited Copy).pdf',
          origin: 'edited',
          createdAt: now,
          updatedAt: now,
          lastOpenedAt: now,
          sizeBytes: editedBytes.byteLength,
          thumbnailDataUrl: thumb,
          pdfBytes: cloneBuffer(editedBytes),
          basePdfBytes: cloneBuffer(baseBytesSnapshot),
          editorState: cloneEditorState(stateSnapshot),
          sha256Seal: seal,
          versions: [
            {
              id: `ver_${now}`,
              timestamp: now,
              note: 'Saved as edited copy',
              sizeBytes: editedBytes.byteLength,
              pdfBytes: cloneBuffer(editedBytes),
              editorState: cloneEditorState(stateSnapshot),
            },
          ],
        };
        await onSaveAsCopy(copyDoc);
        if (closeAfter) {
          onClose();
        } else {
          flashStatus(t.editor.savedCopyStayHint, 3200);
        }
      }
    } catch (err) {
      flashStatus(err instanceof Error ? err.message : 'Failed to save PDF edits', 3200);
    } finally {
      setSaving(false);
    }
  };

  const hasAnyEdits =
    state.replacements.length > 0 ||
    state.addedTexts.length > 0 ||
    state.addedImages.length > 0 ||
    state.annotations.length > 0;
  const hasUnsavedChanges = savedSnapshot
    ? state.replacements !== savedSnapshot.replacements ||
      state.addedTexts !== savedSnapshot.addedTexts ||
      state.addedImages !== savedSnapshot.addedImages ||
      state.annotations !== savedSnapshot.annotations
    : hasAnyEdits;

  const handleRequestClose = () => {
    if (hasUnsavedChanges) {
      setShowExitConfirm(true);
    } else {
      onClose();
    }
  };

  const pageReplacements = useMemo(
    () => state.replacements.filter((r) => r.pageNumber === pageNumber),
    [state.replacements, pageNumber]
  );
  const replacedRunIds = useMemo(
    () => new Set(pageReplacements.map((r) => r.runId)),
    [pageReplacements]
  );
  const displayedTextRuns = useMemo(() => {
    const ocrRuns = ocrScannedPages[pageNumber] || [];
    const usableNative =
      ocrRuns.length > 0
        ? textRuns.filter((r) => !isCorruptedOrLegacyBengaliRun(r.str, r.fontName))
        : textRuns;
    return [...usableNative, ...ocrRuns];
  }, [textRuns, ocrScannedPages, pageNumber]);
  const pageAddedTexts = state.addedTexts.filter((tb) => tb.pageNumber === pageNumber);
  const pageAddedImages = state.addedImages.filter((im) => im.pageNumber === pageNumber);
  const pageAnnotations = state.annotations.filter((an) => an.pageNumber === pageNumber);
  const pageErasableCount = pageAnnotations.filter((a) => isErasableAnnotation(a, eraserIncludeAll)).length;

  const selectedImg = pageAddedImages.find((i) => i.id === selectedImageId);
  const selectedTextBox =
    selectedElement?.kind === 'textBox'
      ? pageAddedTexts.find((tb) => tb.id === selectedElement.id)
      : undefined;
  const selectedAnn =
    selectedElement?.kind === 'annotation'
      ? pageAnnotations.find((an) => an.id === selectedElement.id)
      : undefined;
  const selectedRep = selectedRepId
    ? pageReplacements.find((r) => r.id === selectedRepId)
    : undefined;

  const toolsList: Array<{ id: EditorTool; label: string; category: 'core' | 'draw' | 'markup' | 'shapes' | 'insert'; icon: React.ReactNode }> = [
    { id: 'select', label: t.editor.tools.select, category: 'core', icon: <MousePointer2 className="w-4 h-4" /> },
    { id: 'pan', label: t.editor.tools.pan, category: 'core', icon: <Hand className="w-4 h-4" /> },
    { id: 'editText', label: t.editor.tools.selectText, category: 'core', icon: <MousePointer className="w-4 h-4" /> },
    { id: 'addText', label: t.editor.tools.addText, category: 'core', icon: <TypeIcon className="w-4 h-4" /> },
    { id: 'draw', label: t.editor.tools.draw, category: 'draw', icon: <Pen className="w-4 h-4" /> },
    { id: 'eraser', label: t.editor.tools.eraser, category: 'draw', icon: <Eraser className="w-4 h-4" /> },
    { id: 'highlight', label: t.editor.tools.highlight, category: 'markup', icon: <Highlighter className="w-4 h-4" /> },
    { id: 'underline', label: t.editor.tools.underline, category: 'markup', icon: <Underline className="w-4 h-4" /> },
    { id: 'strike', label: t.editor.tools.strike, category: 'markup', icon: <Strikethrough className="w-4 h-4" /> },
    { id: 'rect', label: t.editor.tools.rect, category: 'shapes', icon: <Square className="w-4 h-4" /> },
    { id: 'circle', label: t.editor.tools.circle, category: 'shapes', icon: <Circle className="w-4 h-4" /> },
    { id: 'arrow', label: t.editor.tools.arrow, category: 'shapes', icon: <ArrowUpRight className="w-4 h-4" /> },
    { id: 'whiteout', label: t.editor.tools.whiteout, category: 'shapes', icon: <Square className="w-4 h-4 fill-current" /> },
    { id: 'redact', label: language === 'bn' ? 'স্থায়ী গোপন' : 'Redact', category: 'shapes', icon: <EyeOff className="w-4 h-4" /> },
    { id: 'addImage', label: t.editor.tools.addImage, category: 'insert', icon: <ImagePlus className="w-4 h-4" /> },
    { id: 'sticky', label: t.editor.tools.sticky, category: 'insert', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'signature', label: t.editor.tools.signature, category: 'insert', icon: <PenTool className="w-4 h-4" /> },
    { id: 'stamp', label: t.editor.tools.stamp, category: 'insert', icon: <Calendar className="w-4 h-4" /> },
    { id: 'formField', label: language === 'bn' ? 'ফর্ম ফিল্ড' : 'Form Field', category: 'insert', icon: <FormInput className="w-4 h-4" /> },
  ];

  const handleFitWidth = () => {
    const sc = canvasScrollRef.current;
    const avail = sc ? Math.max(240, sc.clientWidth - 28) : (typeof window !== 'undefined' ? window.innerWidth - 28 : 595);
    const next = Math.max(0.4, Math.min(2.5, Number((avail / Math.max(100, pageSize.width)).toFixed(2))));
    setScale(next);
  };

  const handleFitPage = () => {
    const sc = canvasScrollRef.current;
    const availW = sc ? Math.max(240, sc.clientWidth - 36) : 595;
    const availH = sc ? Math.max(240, sc.clientHeight - 36) : 842;
    const sW = availW / Math.max(100, pageSize.width);
    const sH = availH / Math.max(100, pageSize.height);
    const next = Math.max(0.4, Math.min(2.5, Number(Math.min(sW, sH).toFixed(2))));
    setScale(next);
  };

  useEffect(() => {
    if (selectedElement?.kind === 'textBox') {
      setPropertiesTab('text');
    } else if (selectedElement?.kind === 'image' || selectedElement?.kind === 'annotation') {
      setPropertiesTab('objects');
    }
  }, [selectedElement?.id, selectedElement?.kind]);

  useEffect(() => {
    const cadScaleLabel = doc.measurementCalibration?.unitsPerPdfPoint
      ? `Cal · ${doc.measurementCalibration.unit}`
      : `1:1 · ${measureUnit}`;
    const reportedTool = activeTool === 'editText' ? 'selectText' : activeTool;
    emitWorkspaceTelemetry({
      currentPage: pageNumber,
      pageCount: doc.pageCount,
      scale,
      viewMode: 'single',
      readingMode: 'normal',
      pageWidthPt: pageSize.width,
      pageHeightPt: pageSize.height,
      fileSizeBytes: doc.sizeBytes,
      hasUnsavedChanges,
      canUndo,
      canRedo,
      activeTool: reportedTool,
      selectionCount: selectedElements.length,
      leftRailOpen: showPagesPanel,
      rightPaneOpen: showPropertiesPanel,
      showRulers,
      showGrid,
      orthoSnap,
      cadScaleLabel,
      cursorUnitPos,
    });
  }, [
    pageNumber,
    doc.pageCount,
    doc.sizeBytes,
    doc.measurementCalibration,
    measureUnit,
    scale,
    pageSize.width,
    pageSize.height,
    hasUnsavedChanges,
    canUndo,
    canRedo,
    activeTool,
    selectedElements.length,
    showPagesPanel,
    showPropertiesPanel,
    showRulers,
    showGrid,
    orthoSnap,
    cursorUnitPos,
  ]);

  const alignSelectedElementsRef = useRef<
    (dir: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => void
  >(() => {});

  const editorCommandRef = useRef<
    (cmd: WorkspaceCommandType, payload?: WorkspaceCommandPayload) => void
  >(() => {});
  editorCommandRef.current = (cmd, payload) => {
    switch (cmd) {
      case 'zoomIn':
        setScale((s) => Math.min(4.0, Number((s + 0.15).toFixed(2))));
        break;
      case 'zoomOut':
        setScale((s) => Math.max(0.4, Number((s - 0.15).toFixed(2))));
        break;
      case 'setScale':
        if (typeof payload?.scale === 'number' && !Number.isNaN(payload.scale)) {
          setScale(Math.max(0.4, Math.min(3.5, Number(payload.scale.toFixed(2)))));
        }
        break;
      case 'fitWidth':
        handleFitWidth();
        break;
      case 'fitPage':
        handleFitPage();
        break;
      case 'prevPage':
        setPageNumber((p) => Math.max(1, p - 1));
        break;
      case 'nextPage':
        setPageNumber((p) => Math.min(doc.pageCount, p + 1));
        break;
      case 'jumpPage': {
        const targetPage = payload?.page ?? payload?.pageNumber;
        if (typeof targetPage === 'number' && !Number.isNaN(targetPage)) {
          setPageNumber(Math.max(1, Math.min(doc.pageCount, Math.round(targetPage))));
        }
        break;
      }
      case 'saveVersion':
        void handleSave('version');
        break;
      case 'saveCopy':
        void handleSave('download');
        break;
      case 'undo':
        handleUndo();
        break;
      case 'redo':
        handleRedo();
        break;
      case 'search':
      case 'findReplace':
        setShowFindModal(true);
        break;
      case 'toggleLeftRail':
        setShowPagesPanel((v) => !v);
        break;
      case 'toggleRightRail':
        setShowPropertiesPanel((v) => !v);
        break;
      case 'openInfoTab':
        setShowPropertiesPanel(true);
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
      case 'openLayersTab':
        setShowToolGrid(false);
        setShowLayerPanel(true);
        break;
      case 'openProperties':
        window.dispatchEvent(new CustomEvent('pm-open-properties'));
        break;
      case 'openImagePicker':
        openImagePicker();
        break;
      case 'openSignatureModal':
        setActiveTool('signature');
        setShowSigModal(true);
        break;
      case 'ocrCurrentPage':
        void handleScanMissingTextOcr();
        break;
      case 'toggleMultiSelect':
        setMultiSelectMode((v) => !v);
        setActiveTool('select');
        break;
      case 'selectAllOnPage':
        selectAllOnCurrentPage();
        break;
      case 'alignSelected':
        alignSelectedElementsRef.current(payload?.align || 'left');
        break;
      case 'arrangeSelected':
        applyLayerAction(payload?.arrange || 'front');
        break;
      case 'groupSelected':
        groupSelectedElements();
        break;
      case 'ungroupSelected':
        ungroupSelectedElements();
        break;
      case 'setEditorTool': {
        const rawTool = payload?.tool || 'select';
        setEyedropperActive(false);
        if (rawTool === 'addImage') {
          openImagePicker();
          break;
        }
        if (rawTool === 'line') {
          setArrowStyle('line');
          setActiveTool('arrow');
          setPropertiesTab('objects');
          break;
        }
        if (rawTool === 'arrow') {
          setArrowStyle('single');
          setActiveTool('arrow');
          setPropertiesTab('objects');
          break;
        }
        if (rawTool === 'formField') {
          if (payload?.formFieldType) setFormFieldType(payload.formFieldType);
          setActiveTool('formField');
          setPropertiesTab('objects');
          break;
        }
        if (rawTool === 'signature') {
          setActiveTool('signature');
          if (!pendingSig) setShowSigModal(true);
          else flashStatus(t.editor.tapToPlaceSig, 2200);
          break;
        }
        if (rawTool === 'highlight' && activeColor === '#2563EB') {
          setActiveColor('#FACC15');
        }
        if (rawTool === 'editText' || rawTool === 'addText') {
          setPropertiesTab('text');
        } else if (rawTool !== 'select' && rawTool !== 'pan') {
          setPropertiesTab('objects');
        }
        if (rawTool === 'addText') flashStatus(t.editor.tapToPlaceText, 2000);
        else if (rawTool === 'sticky') flashStatus(t.editor.tapToPlaceSticky, 2000);
        else if (rawTool === 'stamp') flashStatus(t.editor.tapToPlaceStamp, 2000);
        setActiveTool(rawTool as EditorTool);
        break;
      }
    }
  };

  useEffect(() => {
    const onCmd = (e: Event) => {
      const detail = (
        e as CustomEvent<{ command?: WorkspaceCommandType; payload?: { scale?: number } }>
      ).detail;
      if (detail?.command) editorCommandRef.current(detail.command, detail.payload);
    };
    window.addEventListener('pm-workspace-command', onCmd);
    return () => window.removeEventListener('pm-workspace-command', onCmd);
  }, []);

  // Existing elements ignore pointers while drawing/stroking/erasing/eyedropper so you can draw smoothly over anything
  const lockExistingElements = isDragStrokeTool || activeTool === 'eraser';

  const unifiedPageItems = useMemo(
    () => buildUnifiedPageItems(state, pageNumber),
    [state, pageNumber]
  );
  const behindPageItems = useMemo(
    () => unifiedPageItems.filter((u) => u.behind),
    [unifiedPageItems]
  );
  const frontPageItems = useMemo(
    () => unifiedPageItems.filter((u) => !u.behind),
    [unifiedPageItems]
  );
  const visibleBehindPageItems = useMemo(
    () => behindPageItems.filter((u) => u.item.visible !== false),
    [behindPageItems]
  );
  const visibleFrontPageItems = useMemo(
    () => frontPageItems.filter((u) => u.item.visible !== false),
    [frontPageItems]
  );
  const hasMultiSelection = selectedElements.length > 1;
  const showContextualSubBar =
    Boolean(hasMultiSelection || selectedImg || selectedTextBox || selectedAnn) || activeTool !== 'pan';
  const multiSelectedTextCount = selectedElements.filter((s) => s.kind === 'textBox').length;
  const multiSelectedImgCount = selectedElements.filter((s) => s.kind === 'image').length;
  const multiSelectedAnnCount = selectedElements.filter((s) => s.kind === 'annotation').length;
  const selectedGroupMetrics = useMemo(() => {
    const groupIds = new Set<string>();
    let anyUnGrouped = false;
    let unlockedCount = 0;
    for (const s of selectedElements) {
      const item =
        s.kind === 'textBox'
          ? pageAddedTexts.find((x) => x.id === s.id)
          : s.kind === 'image'
          ? pageAddedImages.find((x) => x.id === s.id)
          : pageAnnotations.find((x) => x.id === s.id);
      if (!item) continue;
      if (!item.locked) unlockedCount += 1;
      if (item.groupId) groupIds.add(item.groupId);
      else anyUnGrouped = true;
    }
    return {
      canGroup: unlockedCount >= 2 && (groupIds.size !== 1 || anyUnGrouped),
      anyGrouped: groupIds.size > 0,
    };
  }, [selectedElements, pageAddedTexts, pageAddedImages, pageAnnotations]);
  const allSelectedBehind = useMemo(() => {
    if (selectedElements.length === 0) return false;
    return selectedElements.every((s) => {
      if (s.kind === 'textBox') return pageAddedTexts.find((x) => x.id === s.id)?.layerPlacement === 'behind';
      if (s.kind === 'image') return pageAddedImages.find((x) => x.id === s.id)?.layerPlacement === 'behind';
      return pageAnnotations.find((x) => x.id === s.id)?.layerPlacement === 'behind';
    });
  }, [selectedElements, pageAddedTexts, pageAddedImages, pageAnnotations]);

  const startElementPointerDown = (
    e: React.PointerEvent,
    kind: SelectedElementRef['kind'],
    id: string,
    origX: number,
    origY: number,
    opts?: { origPoints?: Array<{ x: number; y: number }>; origTipX?: number; origTipY?: number }
  ) => {
    if (lockExistingElements || eyedropperActive) return;
    const snapCheck = stateRef.current;
    const clickedItem =
      kind === 'image'
        ? snapCheck.addedImages.find((x) => x.id === id)
        : kind === 'textBox'
        ? snapCheck.addedTexts.find((x) => x.id === id)
        : snapCheck.annotations.find((x) => x.id === id);
    if (!clickedItem || clickedItem.visible === false || clickedItem.locked) return;

    e.stopPropagation();
    setSelectedRepId(null);

    if (formatPainterActive && copiedTextFormat && kind === 'textBox') {
      commitState((prev) => ({
        ...prev,
        addedTexts: prev.addedTexts.map((tb) =>
          tb.id === id
            ? {
                ...tb,
                fontSize: copiedTextFormat.fontSize,
                fontFamily: copiedTextFormat.fontFamily,
                color: copiedTextFormat.color,
                bold: copiedTextFormat.bold,
                italic: copiedTextFormat.italic,
                underline: copiedTextFormat.underline,
                align: copiedTextFormat.align,
              }
            : tb
        ),
      }), 'Apply format painter');
      setSelectedElements([{ kind: 'textBox', id }]);
      flashStatus(language === 'bn' ? 'ফরম্যাট প্রয়োগ হয়েছে' : 'Format style applied', 1600);
      return;
    }

    pointerMovedRef.current = false;
    beginTransaction('Move element');
    const toggleRequested = e.shiftKey || e.ctrlKey || e.metaKey || multiSelectMode;
    const wasSelected = isElementSelected(kind, id);
    const groupExpanded = expandSelectionByGroups(snapCheck, pageNumber, [{ kind, id }]);
    let activeSel: SelectedElementRef[];
    if (wasSelected) {
      activeSel = selectedElements;
    } else if (toggleRequested) {
      const seen = new Set(selectedElements.map((s) => `${s.kind}:${s.id}`));
      activeSel = [...selectedElements];
      for (const g of groupExpanded) {
        if (!seen.has(`${g.kind}:${g.id}`)) activeSel.push(g);
      }
      setSelectedElements(activeSel);
    } else {
      activeSel = groupExpanded.length > 0 ? groupExpanded : [{ kind, id }];
      setSelectedElements(activeSel);
    }
    const curSnap = stateRef.current;
    const multiOrigs = activeSel.map((sel) => {
      if (sel.kind === 'image') {
        const im = curSnap.addedImages.find((x) => x.id === sel.id);
        return { kind: 'image' as const, id: sel.id, origX: im?.x ?? 0, origY: im?.y ?? 0 };
      }
      if (sel.kind === 'textBox') {
        const tb = curSnap.addedTexts.find((x) => x.id === sel.id);
        return { kind: 'textBox' as const, id: sel.id, origX: tb?.x ?? 0, origY: tb?.y ?? 0 };
      }
      const an = curSnap.annotations.find((x) => x.id === sel.id);
      return {
        kind: 'annotation' as const,
        id: sel.id,
        origX: an?.x ?? 0,
        origY: an?.y ?? 0,
        origPoints: an?.points ? an.points.map((p) => ({ ...p })) : undefined,
        origTipX: an?.stickyTipX,
        origTipY: an?.stickyTipY,
      };
    });
    tryCapturePointer(overlayRef.current, e.pointerId);
    setDraggingItem({
      kind,
      id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX,
      origY,
      wasSelectedBeforeDown: wasSelected,
      toggleOffOnTap: wasSelected && toggleRequested,
      origPoints: opts?.origPoints,
      origTipX: opts?.origTipX,
      origTipY: opts?.origTipY,
      multiOrigs,
    });
  };

  const duplicateSelectedElement = () => {
    if (selectedElements.length === 0) return;
    const newRefs: SelectedElementRef[] = [];
    const groupRemap = new Map<string, string>();
    const mapGroup = (oldGid?: string) => {
      if (!oldGid) return undefined;
      let nextG = groupRemap.get(oldGid);
      if (!nextG) {
        nextG = nextElementId('grp');
        groupRemap.set(oldGid, nextG);
      }
      return nextG;
    };
    commitState((prev) => {
      let nextZ = getNextTopZIndex(prev, pageNumber);
      const addedImgs: AddedImageOverlay[] = [];
      const addedTbs: AddedTextBox[] = [];
      const addedAnns: AnnotationOverlay[] = [];

      for (const sel of selectedElements) {
        if (sel.kind === 'image') {
          const src = prev.addedImages.find((im) => im.id === sel.id);
          if (!src) continue;
          const newId = nextElementId('img');
          newRefs.push({ kind: 'image', id: newId });
          addedImgs.push({
            ...src,
            id: newId,
            groupId: mapGroup(src.groupId),
            locked: false,
            visible: true,
            x: Math.min(pageSize.width - 40, src.x + 18),
            y: Math.min(pageSize.height - 40, src.y + 18),
            zIndex: nextZ,
          });
          nextZ += 10;
        } else if (sel.kind === 'textBox') {
          const src = prev.addedTexts.find((tb) => tb.id === sel.id);
          if (!src) continue;
          const newId = nextElementId('tb');
          newRefs.push({ kind: 'textBox', id: newId });
          addedTbs.push({
            ...src,
            id: newId,
            groupId: mapGroup(src.groupId),
            locked: false,
            visible: true,
            x: Math.min(pageSize.width - 40, src.x + 18),
            y: Math.min(pageSize.height - 40, src.y + 18),
            zIndex: nextZ,
          });
          nextZ += 10;
        } else {
          const src = prev.annotations.find((an) => an.id === sel.id);
          if (!src) continue;
          const newId = nextElementId('ann');
          newRefs.push({ kind: 'annotation', id: newId });
          addedAnns.push({
            ...src,
            id: newId,
            groupId: mapGroup(src.groupId),
            locked: false,
            visible: true,
            x: Math.min(pageSize.width - 30, src.x + 18),
            y: Math.min(pageSize.height - 30, src.y + 18),
            points: src.points?.map((p) => ({ x: p.x + 18, y: p.y + 18 })),
            stickyTipX:
              src.stickyTipX !== undefined ? Math.min(pageSize.width - 8, src.stickyTipX + 18) : undefined,
            stickyTipY:
              src.stickyTipY !== undefined ? Math.min(pageSize.height - 8, src.stickyTipY + 18) : undefined,
            zIndex: nextZ,
          });
          nextZ += 10;
        }
      }
      return {
        ...prev,
        addedImages: [...prev.addedImages, ...addedImgs],
        addedTexts: [...prev.addedTexts, ...addedTbs],
        annotations: [...prev.annotations, ...addedAnns],
      };
    }, 'Duplicate selection');
    if (newRefs.length > 0) setSelectedElements(newRefs);
  };

  const batchDeleteSelected = () => {
    if (selectedElements.length === 0) return;
    const imgIds = new Set(selectedElements.filter((s) => s.kind === 'image').map((s) => s.id));
    const tbIds = new Set(selectedElements.filter((s) => s.kind === 'textBox').map((s) => s.id));
    const annIds = new Set(selectedElements.filter((s) => s.kind === 'annotation').map((s) => s.id));
    commitState((prev) => ({
      ...prev,
      addedImages: prev.addedImages.filter((im) => !imgIds.has(im.id)),
      addedTexts: prev.addedTexts.filter((tb) => !tbIds.has(tb.id)),
      annotations: prev.annotations.filter((an) => !annIds.has(an.id)),
    }), 'Delete selection');
    setSelectedElements([]);
  };

  const handleCopySelected = () => {
    if (selectedElements.length === 0) return;
    const cur = stateRef.current;
    const items: Array<
      | { kind: 'image'; sourcePage: number; payload: AddedImageOverlay }
      | { kind: 'textBox'; sourcePage: number; payload: AddedTextBox }
      | { kind: 'annotation'; sourcePage: number; payload: AnnotationOverlay }
    > = [];
    for (const sel of selectedElements) {
      if (sel.kind === 'image') {
        const im = cur.addedImages.find((x) => x.id === sel.id);
        if (im) items.push({ kind: 'image', sourcePage: im.pageNumber, payload: { ...im } });
      } else if (sel.kind === 'textBox') {
        const tb = cur.addedTexts.find((x) => x.id === sel.id);
        if (tb) items.push({ kind: 'textBox', sourcePage: tb.pageNumber, payload: { ...tb } });
      } else {
        const an = cur.annotations.find((x) => x.id === sel.id);
        if (an) {
          items.push({
            kind: 'annotation',
            sourcePage: an.pageNumber,
            payload: {
              ...an,
              points: an.points?.map((p) => ({ ...p })),
              fieldOptions: an.fieldOptions ? [...an.fieldOptions] : undefined,
            },
          });
        }
      }
    }
    if (items.length === 0) return;
    setCopiedElements(items);
    flashStatus(
      language === 'bn'
        ? `${items.length}টি আইটেম কপি হয়েছে (যেকোনো পাতায় Paste করুন)`
        : `Copied ${items.length} item${items.length > 1 ? 's' : ''} — switch page & Ctrl+V to paste`,
      2400
    );
  };

  const handlePasteCopied = () => {
    if (copiedElements.length === 0) return;
    const newRefs: SelectedElementRef[] = [];
    const groupRemap = new Map<string, string>();
    const mapGroup = (oldGid?: string) => {
      if (!oldGid) return undefined;
      let nextG = groupRemap.get(oldGid);
      if (!nextG) {
        nextG = nextElementId('grp');
        groupRemap.set(oldGid, nextG);
      }
      return nextG;
    };

    commitState((prev) => {
      let nextZ = getNextTopZIndex(prev, pageNumber);
      const addedImgs: AddedImageOverlay[] = [];
      const addedTbs: AddedTextBox[] = [];
      const addedAnns: AnnotationOverlay[] = [];

      for (const item of copiedElements) {
        const offset = item.sourcePage === pageNumber ? 18 : 0;
        if (item.kind === 'image') {
          const newId = nextElementId('img');
          newRefs.push({ kind: 'image', id: newId });
          addedImgs.push({
            ...item.payload,
            id: newId,
            pageNumber,
            groupId: mapGroup(item.payload.groupId),
            locked: false,
            visible: true,
            x: Math.max(4, Math.min(pageSize.width - 30, item.payload.x + offset)),
            y: Math.max(4, Math.min(pageSize.height - 30, item.payload.y + offset)),
            zIndex: nextZ,
          });
          nextZ += 10;
        } else if (item.kind === 'textBox') {
          const newId = nextElementId('tb');
          newRefs.push({ kind: 'textBox', id: newId });
          addedTbs.push({
            ...item.payload,
            id: newId,
            pageNumber,
            groupId: mapGroup(item.payload.groupId),
            locked: false,
            visible: true,
            x: Math.max(4, Math.min(pageSize.width - 30, item.payload.x + offset)),
            y: Math.max(4, Math.min(pageSize.height - 30, item.payload.y + offset)),
            zIndex: nextZ,
          });
          nextZ += 10;
        } else {
          const newId = nextElementId('ann');
          newRefs.push({ kind: 'annotation', id: newId });
          addedAnns.push({
            ...item.payload,
            id: newId,
            pageNumber,
            groupId: mapGroup(item.payload.groupId),
            locked: false,
            visible: true,
            x: Math.max(4, Math.min(pageSize.width - 24, item.payload.x + offset)),
            y: Math.max(4, Math.min(pageSize.height - 24, item.payload.y + offset)),
            points: item.payload.points?.map((p) => ({ x: p.x + offset, y: p.y + offset })),
            stickyTipX:
              item.payload.stickyTipX !== undefined
                ? Math.max(4, Math.min(pageSize.width - 8, item.payload.stickyTipX + offset))
                : undefined,
            stickyTipY:
              item.payload.stickyTipY !== undefined
                ? Math.max(4, Math.min(pageSize.height - 8, item.payload.stickyTipY + offset))
                : undefined,
            zIndex: nextZ,
          });
          nextZ += 10;
        }
      }

      return {
        ...prev,
        addedImages: [...prev.addedImages, ...addedImgs],
        addedTexts: [...prev.addedTexts, ...addedTbs],
        annotations: [...prev.annotations, ...addedAnns],
      };
    }, 'Paste selection');

    if (newRefs.length > 0) {
      setSelectedElements(newRefs);
      setActiveTool('select');
    }
  };

  shortcutActionsRef.current = {
    copy: handleCopySelected,
    paste: handlePasteCopied,
  };

  const buildFindRegExp = (query: string, caseSensitive: boolean, regexMode: boolean): RegExp | null => {
    if (!query) return null;
    try {
      const pattern = regexMode
        ? query
        : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(pattern, caseSensitive ? 'g' : 'gi');
    } catch {
      return null;
    }
  };

  const handleRunDocumentSearch = async (overrideQuery?: string, overrideRegex?: boolean) => {
    const q = overrideQuery ?? findQuery;
    const isRegex = overrideRegex ?? findRegexMode;
    const rx = buildFindRegExp(q.trim(), findCaseSensitive, isRegex);
    if (!rx) {
      setFindMatches([]);
      setActiveMatchIdx(0);
      return;
    }
    setFindScanning(true);
    try {
      const results: Array<{
        pageNumber: number;
        run: ExtractedTextRun;
        effectiveText: string;
        source: 'native' | 'addedText';
        addedTextId?: string;
      }> = [];
      const curState = stateRef.current;
      for (let p = 1; p <= doc.pageCount; p++) {
        const res = await extractPageTextRuns(basePdfRef.current.bytes, p);
        const pageRuns = [...res.runs, ...(ocrScannedPages[p] || [])];
        for (const r of pageRuns) {
          const rep = curState.replacements.find((rp) => rp.runId === r.id);
          if (rep?.deleted) continue;
          const eff = rep ? rep.newText : r.str;
          rx.lastIndex = 0;
          if (rx.test(eff)) {
            results.push({
              pageNumber: p,
              run: r,
              effectiveText: eff,
              source: 'native',
            });
          }
        }
        for (const tb of curState.addedTexts) {
          if (tb.pageNumber !== p) continue;
          rx.lastIndex = 0;
          if (rx.test(tb.text)) {
            results.push({
              pageNumber: p,
              run: {
                id: tb.id,
                pageNumber: p,
                str: tb.text,
                x: tb.x,
                y: tb.y,
                width: tb.width,
                height: Math.max(16, tb.fontSize * 1.4),
                fontSize: tb.fontSize,
                fontName: tb.fontFamily,
              },
              effectiveText: tb.text,
              source: 'addedText',
              addedTextId: tb.id,
            });
          }
        }
      }
      if (!isMountedRef.current) return;
      setFindMatches(results);
      setActiveMatchIdx(0);
      if (results.length > 0) {
        setPageNumber(results[0].pageNumber);
      }
    } finally {
      if (isMountedRef.current) setFindScanning(false);
    }
  };

  const handleReplaceMatches = (replaceAll: boolean) => {
    const q = findQuery.trim();
    const rx = buildFindRegExp(q, findCaseSensitive, findRegexMode);
    if (!rx || findMatches.length === 0) return;

    const targets = replaceAll ? findMatches : [findMatches[activeMatchIdx]].filter(Boolean);
    if (targets.length === 0) return;

    commitState((prev) => {
      let nextReplacements = [...prev.replacements];
      let nextTexts = [...prev.addedTexts];

      for (const m of targets) {
        rx.lastIndex = 0;
        const replaced = m.effectiveText.replace(rx, replaceQuery);
        if (replaced === m.effectiveText) continue;

        if (m.source === 'addedText' && m.addedTextId) {
          nextTexts = nextTexts.map((tb) =>
            tb.id === m.addedTextId ? { ...tb, text: replaced } : tb
          );
        } else {
          const existing = nextReplacements.find((r) => r.runId === m.run.id);
          const bg =
            existing?.backgroundColor ||
            (m.pageNumber === pageNumber ? sampleCanvasBgHex(m.run) : '#FFFFFF');
          nextReplacements = nextReplacements.filter((r) => r.runId !== m.run.id);
          nextReplacements.push({
            id: nextElementId('rep'),
            runId: m.run.id,
            pageNumber: m.pageNumber,
            originalText: m.run.str,
            newText: replaced,
            deleted: replaced.trim().length === 0,
            maskX: existing?.maskX ?? m.run.x,
            maskY: existing?.maskY ?? m.run.y,
            maskWidth: existing?.maskWidth ?? m.run.width,
            maskHeight: existing?.maskHeight ?? m.run.height,
            x: existing?.x ?? m.run.x,
            y: existing?.y ?? m.run.y,
            width: existing?.width ?? m.run.width,
            height: existing?.height ?? m.run.height,
            fontSize: existing?.fontSize ?? Math.round(m.run.fontSize),
            fontFamily: existing?.fontFamily || inferOfficialFontFromPdfName(m.run.fontName, replaced),
            color: existing?.color || '#1E293B',
            backgroundColor: bg,
            bold: existing?.bold || false,
            italic: existing?.italic || false,
            underline: existing?.underline || false,
            align: existing?.align || 'left',
            letterSpacing: existing?.letterSpacing || 0,
          });
        }
      }

      return {
        ...prev,
        replacements: nextReplacements,
        addedTexts: nextTexts,
      };
    }, replaceAll ? 'Replace all matches' : 'Replace match');

    flashStatus(
      language === 'bn'
        ? `${targets.length}টি অংশ পরিবর্তন হয়েছে`
        : `Replaced ${targets.length} match${targets.length > 1 ? 'es' : ''}`,
      2400
    );
    void handleRunDocumentSearch();
  };

  const handleRedactAllMatches = () => {
    const q = findQuery.trim();
    const rx = buildFindRegExp(q, findCaseSensitive, findRegexMode);
    if (!rx || findMatches.length === 0) return;

    const createdBoxes: AnnotationOverlay[] = [];
    for (const m of findMatches) {
      const localRx = buildFindRegExp(q, findCaseSensitive, findRegexMode);
      if (!localRx) continue;
      let match: RegExpExecArray | null;
      const totalLen = Math.max(1, m.effectiveText.length);
      while ((match = localRx.exec(m.effectiveText)) !== null) {
        const matchedStr = match[0];
        if (!matchedStr) {
          localRx.lastIndex += 1;
          continue;
        }
        const startRatio = match.index / totalLen;
        const widthRatio = matchedStr.length / totalLen;
        const bx = Math.max(0, m.run.x + m.run.width * startRatio - 1.5);
        const bw = Math.max(12, m.run.width * widthRatio + 3);
        const by = Math.max(0, m.run.y - 1);
        const bh = Math.max(10, m.run.height + 2);
        createdBoxes.push({
          id: nextElementId('ann'),
          pageNumber: m.pageNumber,
          kind: 'redact',
          x: bx,
          y: by,
          width: bw,
          height: bh,
          color: '#000000',
          fillColor: '#000000',
          opacity: 1,
        });
      }
    }

    if (createdBoxes.length === 0) return;
    commitState((prev) => ({
      ...prev,
      annotations: [
        ...prev.annotations,
        ...createdBoxes.map((b, i) => ({
          ...b,
          zIndex: getNextTopZIndex(prev, b.pageNumber) + i * 10,
        })),
      ],
    }), 'Search & Redact pattern matches');

    setShowFindModal(false);
    setPageNumber(createdBoxes[0].pageNumber);
    flashStatus(
      language === 'bn'
        ? `${createdBoxes.length}টি গোপন বক্স যুক্ত হয়েছে`
        : `Placed ${createdBoxes.length} permanent redaction box${createdBoxes.length > 1 ? 'es' : ''}`,
      3000
    );
  };

  const groupSelectedElements = () => {
    if (selectedElements.length < 2) return;
    const unlockedIds = new Set<string>();
    const curSnap = stateRef.current;
    for (const s of selectedElements) {
      const item =
        s.kind === 'image'
          ? curSnap.addedImages.find((x) => x.id === s.id)
          : s.kind === 'textBox'
          ? curSnap.addedTexts.find((x) => x.id === s.id)
          : curSnap.annotations.find((x) => x.id === s.id);
      if (item && !item.locked && item.visible !== false) {
        unlockedIds.add(`${s.kind}:${s.id}`);
      }
    }
    if (unlockedIds.size < 2) return;
    const newGroupId = nextElementId('grp');
    commitState((prev) => ({
      ...prev,
      addedTexts: prev.addedTexts.map((tb) =>
        unlockedIds.has(`textBox:${tb.id}`) ? { ...tb, groupId: newGroupId } : tb
      ),
      addedImages: prev.addedImages.map((im) =>
        unlockedIds.has(`image:${im.id}`) ? { ...im, groupId: newGroupId } : im
      ),
      annotations: prev.annotations.map((an) =>
        unlockedIds.has(`annotation:${an.id}`) ? { ...an, groupId: newGroupId } : an
      ),
    }), 'Group elements');
  };

  const ungroupSelectedElements = () => {
    if (selectedElements.length === 0) return;
    const keys = new Set(selectedElements.map((s) => `${s.kind}:${s.id}`));
    commitState((prev) => {
      const targetGids = new Set<string>();
      prev.addedTexts.forEach((tb) => {
        if (keys.has(`textBox:${tb.id}`) && tb.groupId) targetGids.add(tb.groupId);
      });
      prev.addedImages.forEach((im) => {
        if (keys.has(`image:${im.id}`) && im.groupId) targetGids.add(im.groupId);
      });
      prev.annotations.forEach((an) => {
        if (keys.has(`annotation:${an.id}`) && an.groupId) targetGids.add(an.groupId);
      });
      if (targetGids.size === 0) return prev;
      return {
        ...prev,
        addedTexts: prev.addedTexts.map((tb) =>
          tb.groupId && targetGids.has(tb.groupId) ? { ...tb, groupId: undefined } : tb
        ),
        addedImages: prev.addedImages.map((im) =>
          im.groupId && targetGids.has(im.groupId) ? { ...im, groupId: undefined } : im
        ),
        annotations: prev.annotations.map((an) =>
          an.groupId && targetGids.has(an.groupId) ? { ...an, groupId: undefined } : an
        ),
      };
    }, 'Ungroup elements');
  };

  const handleToggleLayerVisibility = (ref: SelectedElementRef) => {
    let becameHidden = false;
    commitState((prev) => {
      if (ref.kind === 'textBox') {
        return {
          ...prev,
          addedTexts: prev.addedTexts.map((tb) => {
            if (tb.id !== ref.id) return tb;
            const nextVis = tb.visible === false;
            becameHidden = !nextVis;
            return { ...tb, visible: nextVis };
          }),
        };
      }
      if (ref.kind === 'image') {
        return {
          ...prev,
          addedImages: prev.addedImages.map((im) => {
            if (im.id !== ref.id) return im;
            const nextVis = im.visible === false;
            becameHidden = !nextVis;
            return { ...im, visible: nextVis };
          }),
        };
      }
      return {
        ...prev,
        annotations: prev.annotations.map((an) => {
          if (an.id !== ref.id) return an;
          const nextVis = an.visible === false;
          becameHidden = !nextVis;
          return { ...an, visible: nextVis };
        }),
      };
    }, 'Toggle layer visibility');
    if (becameHidden) {
      setSelectedElements((cur) => cur.filter((s) => !(s.kind === ref.kind && s.id === ref.id)));
    }
  };

  const handleToggleLayerLock = (ref: SelectedElementRef) => {
    let becameLocked = false;
    commitState((prev) => {
      if (ref.kind === 'textBox') {
        return {
          ...prev,
          addedTexts: prev.addedTexts.map((tb) => {
            if (tb.id !== ref.id) return tb;
            becameLocked = !tb.locked;
            return { ...tb, locked: becameLocked };
          }),
        };
      }
      if (ref.kind === 'image') {
        return {
          ...prev,
          addedImages: prev.addedImages.map((im) => {
            if (im.id !== ref.id) return im;
            becameLocked = !im.locked;
            return { ...im, locked: becameLocked };
          }),
        };
      }
      return {
        ...prev,
        annotations: prev.annotations.map((an) => {
          if (an.id !== ref.id) return an;
          becameLocked = !an.locked;
          return { ...an, locked: becameLocked };
        }),
      };
    }, 'Toggle layer lock');
    if (becameLocked) {
      setSelectedElements((cur) => cur.filter((s) => !(s.kind === ref.kind && s.id === ref.id)));
    }
  };

  const handleDeleteSingleLayer = (ref: SelectedElementRef) => {
    commitState((prev) => ({
      ...prev,
      addedTexts: ref.kind === 'textBox' ? prev.addedTexts.filter((x) => x.id !== ref.id) : prev.addedTexts,
      addedImages: ref.kind === 'image' ? prev.addedImages.filter((x) => x.id !== ref.id) : prev.addedImages,
      annotations: ref.kind === 'annotation' ? prev.annotations.filter((x) => x.id !== ref.id) : prev.annotations,
    }), 'Delete layer');
    setSelectedElements((cur) => cur.filter((s) => !(s.kind === ref.kind && s.id === ref.id)));
  };

  const handleReorderLayers = (
    frontBottomToTop: SelectedElementRef[],
    behindBottomToTop: SelectedElementRef[]
  ) => {
    const zMap = new Map<string, number>();
    const placementMap = new Map<string, 'front' | 'behind'>();
    behindBottomToTop.forEach((ref, idx) => {
      const k = `${ref.kind}:${ref.id}`;
      zMap.set(k, 100 + idx * 10);
      placementMap.set(k, 'behind');
    });
    const offset = behindBottomToTop.length;
    frontBottomToTop.forEach((ref, idx) => {
      const k = `${ref.kind}:${ref.id}`;
      zMap.set(k, 100 + (offset + idx) * 10);
      placementMap.set(k, 'front');
    });

    commitState((prev) => ({
      ...prev,
      addedTexts: prev.addedTexts.map((tb) => {
        if (tb.pageNumber !== pageNumber) return tb;
        const k = `textBox:${tb.id}`;
        const nz = zMap.get(k);
        const np = placementMap.get(k);
        if (nz === undefined && !np) return tb;
        return { ...tb, zIndex: nz ?? tb.zIndex, layerPlacement: np ?? tb.layerPlacement };
      }),
      addedImages: prev.addedImages.map((im) => {
        if (im.pageNumber !== pageNumber) return im;
        const k = `image:${im.id}`;
        const nz = zMap.get(k);
        const np = placementMap.get(k);
        if (nz === undefined && !np) return im;
        return { ...im, zIndex: nz ?? im.zIndex, layerPlacement: np ?? im.layerPlacement };
      }),
      annotations: prev.annotations.map((an) => {
        if (an.pageNumber !== pageNumber) return an;
        const k = `annotation:${an.id}`;
        const nz = zMap.get(k);
        const np = placementMap.get(k);
        if (nz === undefined && !np) return an;
        return { ...an, zIndex: nz ?? an.zIndex, layerPlacement: np ?? an.layerPlacement };
      }),
    }), 'Reorder layers');
  };

  const handleSelectLayerFromPanel = (ref: SelectedElementRef, additive: boolean) => {
    const cur = stateRef.current;
    const item =
      ref.kind === 'image'
        ? cur.addedImages.find((x) => x.id === ref.id)
        : ref.kind === 'textBox'
        ? cur.addedTexts.find((x) => x.id === ref.id)
        : cur.annotations.find((x) => x.id === ref.id);
    if (!item || item.visible === false || item.locked) {
      if (item?.locked) flashStatus(t.editor.layerLockedBadge, 1500);
      return;
    }
    const expanded = expandSelectionByGroups(cur, pageNumber, [ref]);
    const targets = expanded.length > 0 ? expanded : [ref];
    if (additive) {
      setSelectedElements((prev) => {
        const exists = prev.some((s) => s.kind === ref.kind && s.id === ref.id);
        if (exists) {
          const rm = new Set(targets.map((x) => `${x.kind}:${x.id}`));
          return prev.filter((s) => !rm.has(`${s.kind}:${s.id}`));
        }
        const seen = new Set(prev.map((s) => `${s.kind}:${s.id}`));
        return [...prev, ...targets.filter((x) => !seen.has(`${x.kind}:${x.id}`))];
      });
    } else {
      setSelectedElements(targets);
    }
    setActiveTool('select');
  };

  const applyLayerAction = (action: LayerAction) => {
    if (selectedElements.length === 0) return;
    commitState((prev) => applyLayerActionToState(prev, pageNumber, selectedElements, action), 'Change layer order');
    if (action === 'behindContent') {
      flashStatus(t.editor.behindPageContent, 1600);
    } else if (action === 'frontContent') {
      flashStatus(t.editor.frontOfPageContent, 1600);
    }
  };

  const alignSelectedElements = (dir: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => {
    const cur = stateRef.current;
    const targets: Array<{
      kind: SelectedElementRef['kind'];
      id: string;
      bounds: { x: number; y: number; w: number; h: number };
    }> = [];
    for (const s of selectedElements) {
      const item =
        s.kind === 'image'
          ? cur.addedImages.find((x) => x.id === s.id)
          : s.kind === 'textBox'
          ? cur.addedTexts.find((x) => x.id === s.id)
          : cur.annotations.find((x) => x.id === s.id);
      if (!item || item.locked || item.visible === false || item.pageNumber !== pageNumber) continue;
      targets.push({ kind: s.kind, id: s.id, bounds: getElementBounds(s.kind, item) });
    }
    if (targets.length === 0) {
      flashStatus(
        language === 'bn' ? 'অ্যালাইন করতে অবজেক্ট নির্বাচন করুন' : 'Select object(s) first to align',
        2000
      );
      return;
    }

    let refX = 0;
    let refY = 0;
    let refW = pageSize.width;
    let refH = pageSize.height;
    if (targets.length > 1) {
      const minX = Math.min(...targets.map((t) => t.bounds.x));
      const minY = Math.min(...targets.map((t) => t.bounds.y));
      const maxX = Math.max(...targets.map((t) => t.bounds.x + t.bounds.w));
      const maxY = Math.max(...targets.map((t) => t.bounds.y + t.bounds.h));
      refX = minX;
      refY = minY;
      refW = Math.max(1, maxX - minX);
      refH = Math.max(1, maxY - minY);
    }

    const deltas = new Map<string, { dx: number; dy: number }>();
    for (const item of targets) {
      let dx = 0;
      let dy = 0;
      if (dir === 'left') dx = refX - item.bounds.x;
      else if (dir === 'center') dx = refX + (refW - item.bounds.w) / 2 - item.bounds.x;
      else if (dir === 'right') dx = refX + refW - item.bounds.w - item.bounds.x;
      else if (dir === 'top') dy = refY - item.bounds.y;
      else if (dir === 'middle') dy = refY + (refH - item.bounds.h) / 2 - item.bounds.y;
      else if (dir === 'bottom') dy = refY + refH - item.bounds.h - item.bounds.y;
      deltas.set(`${item.kind}:${item.id}`, { dx, dy });
    }

    commitState((prev) => ({
      ...prev,
      addedImages: prev.addedImages.map((im) => {
        const d = deltas.get(`image:${im.id}`);
        if (!d) return im;
        return {
          ...im,
          x: Math.max(0, Math.min(pageSize.width - 10, Math.round((im.x + d.dx) * 10) / 10)),
          y: Math.max(0, Math.min(pageSize.height - 10, Math.round((im.y + d.dy) * 10) / 10)),
        };
      }),
      addedTexts: prev.addedTexts.map((tb) => {
        const d = deltas.get(`textBox:${tb.id}`);
        if (!d) return tb;
        return {
          ...tb,
          x: Math.max(0, Math.min(pageSize.width - 10, Math.round((tb.x + d.dx) * 10) / 10)),
          y: Math.max(0, Math.min(pageSize.height - 10, Math.round((tb.y + d.dy) * 10) / 10)),
        };
      }),
      annotations: prev.annotations.map((an) => {
        const d = deltas.get(`annotation:${an.id}`);
        if (!d) return an;
        if (an.kind === 'freehand' && an.points) {
          return {
            ...an,
            points: an.points.map((pt) => ({ x: pt.x + d.dx, y: pt.y + d.dy })),
          };
        }
        return {
          ...an,
          x: Math.max(0, Math.min(pageSize.width - 8, an.x + d.dx)),
          y: Math.max(0, Math.min(pageSize.height - 8, an.y + d.dy)),
          ...(an.kind === 'sticky' && an.stickyTipX !== undefined && an.stickyTipY !== undefined
            ? { stickyTipX: an.stickyTipX + d.dx, stickyTipY: an.stickyTipY + d.dy }
            : {}),
        };
      }),
    }), `Align ${dir}`);
  };
  alignSelectedElementsRef.current = alignSelectedElements;

  const batchChangeColor = (color: string) => {
    if (selectedElements.length === 0) return;
    const tbIds = new Set(selectedElements.filter((s) => s.kind === 'textBox').map((s) => s.id));
    const annIds = new Set(selectedElements.filter((s) => s.kind === 'annotation').map((s) => s.id));
    commitState((prev) => ({
      ...prev,
      addedTexts: prev.addedTexts.map((tb) => (tbIds.has(tb.id) ? { ...tb, color } : tb)),
      annotations: prev.annotations.map((an) =>
        annIds.has(an.id) && an.kind !== 'whiteout' && an.kind !== 'signature'
          ? {
              ...an,
              color,
              fillColor: an.kind === 'sticky' ? an.fillColor : an.fillColor ? color : undefined,
            }
          : an
      ),
    }), 'Batch change color');
  };

  const batchAdjustFontSize = (delta: number) => {
    if (selectedElements.length === 0) return;
    const tbIds = new Set(selectedElements.filter((s) => s.kind === 'textBox').map((s) => s.id));
    const annIds = new Set(selectedElements.filter((s) => s.kind === 'annotation').map((s) => s.id));
    commitState((prev) => ({
      ...prev,
      addedTexts: prev.addedTexts.map((tb) =>
        tbIds.has(tb.id)
          ? { ...tb, fontSize: Math.max(8, Math.min(64, tb.fontSize + delta)) }
          : tb
      ),
      annotations: prev.annotations.map((an) => {
        if (!annIds.has(an.id)) return an;
        if (an.kind === 'sticky') {
          return { ...an, fontSize: Math.max(7, Math.min(22, (an.fontSize || 10) + delta)) };
        }
        if (an.kind === 'stamp') {
          const nextFs = Math.max(8, Math.min(24, (an.fontSize || 10) + delta));
          const sf = nextFs / (an.fontSize || 10);
          return {
            ...an,
            fontSize: nextFs,
            width: Math.max(72, Math.round((an.width || 96) * sf)),
            height: Math.max(22, Math.round((an.height || 28) * sf)),
          };
        }
        return an;
      }),
    }), 'Batch font size');
  };

  const batchToggleTextStyle = (prop: 'bold' | 'italic') => {
    if (selectedElements.length === 0) return;
    const tbIds = new Set(selectedElements.filter((s) => s.kind === 'textBox').map((s) => s.id));
    if (tbIds.size === 0) return;
    commitState((prev) => {
      const selectedTbs = prev.addedTexts.filter((tb) => tbIds.has(tb.id));
      const allActive = selectedTbs.length > 0 && selectedTbs.every((tb) => Boolean(tb[prop]));
      const nextVal = !allActive;
      return {
        ...prev,
        addedTexts: prev.addedTexts.map((tb) => (tbIds.has(tb.id) ? { ...tb, [prop]: nextVal } : tb)),
      };
    }, 'Batch text style');
  };

  const batchCycleOpacity = () => {
    if (selectedElements.length === 0) return;
    const imgIds = new Set(selectedElements.filter((s) => s.kind === 'image').map((s) => s.id));
    const annIds = new Set(selectedElements.filter((s) => s.kind === 'annotation').map((s) => s.id));
    const steps = [1, 0.75, 0.5, 0.25];
    commitState((prev) => {
      const firstImg = prev.addedImages.find((im) => imgIds.has(im.id));
      const firstAnn = prev.annotations.find((an) => annIds.has(an.id));
      const curOp = firstImg?.opacity ?? firstAnn?.opacity ?? 1;
      const idx = steps.findIndex((s) => Math.abs(s - curOp) < 0.08);
      const nextOp = steps[(idx + 1) % steps.length];
      return {
        ...prev,
        addedImages: prev.addedImages.map((im) => (imgIds.has(im.id) ? { ...im, opacity: nextOp } : im)),
        annotations: prev.annotations.map((an) => (annIds.has(an.id) ? { ...an, opacity: nextOp } : an)),
      };
    }, 'Batch opacity');
  };

  const renderLayerControls = (isBehind: boolean) => (
    <div className="flex items-center gap-1 pl-1 border-l border-slate-200 dark:border-slate-700 shrink-0">
      <button
        type="button"
        onClick={() => applyLayerAction('forward')}
        title={t.editor.bringForward}
        aria-label={t.editor.bringForward}
        className="px-1.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] shrink-0"
      >
        <ChevronUp className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => applyLayerAction('backward')}
        title={t.editor.sendBackward}
        aria-label={t.editor.sendBackward}
        className="px-1.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] shrink-0"
      >
        <ChevronDown className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => applyLayerAction('front')}
        title={t.editor.bringFront}
        aria-label={t.editor.bringFront}
        className="px-1.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] shrink-0"
      >
        <ArrowUpToLine className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => applyLayerAction('back')}
        title={t.editor.sendToBack}
        aria-label={t.editor.sendToBack}
        className="px-1.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] shrink-0"
      >
        <ArrowDownToLine className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => applyLayerAction(isBehind ? 'frontContent' : 'behindContent')}
        title={isBehind ? t.editor.frontOfPageContent : t.editor.behindPageContent}
        className={`px-2 py-1 rounded-lg border flex items-center gap-1 font-semibold whitespace-nowrap shrink-0 ${
          isBehind
            ? 'bg-amber-500 text-white border-amber-500'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
        }`}
      >
        {isBehind ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        <span>{isBehind ? t.editor.frontOfPageContent : t.editor.behindPageContent}</span>
      </button>
    </div>
  );

  return (
    <div
      ref={editorRootRef}
      style={{ touchAction: 'pan-x pan-y' }}
      className="fixed inset-x-0 bottom-[var(--pm-desktop-bottom,0px)] top-[var(--pm-desktop-top,0px)] z-40 flex flex-col bg-[#E2E8F0] dark:bg-[#0D1118]"
    >
      {/* Mobile & Tablet Slim Header (hidden in Windows Desktop Mode where 10-Tab Ribbon owns actions) */}
      {!isDesktopMode && (
        <header className="flex items-center justify-between gap-2 px-2.5 h-[40px] bg-white dark:bg-[#141A24] border-b border-slate-200 dark:border-[#242C3D] shrink-0">
          <div className="flex items-center gap-1 min-w-0">
            <button
              onClick={handleRequestClose}
              aria-label="Back"
              className="h-8 w-8 flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowPagesPanel((v) => !v)}
              aria-label="Toggle Pages"
              className={`h-8 w-8 flex items-center justify-center rounded-lg ${
                showPagesPanel
                  ? 'bg-[#4F46E5] text-white'
                  : 'hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300'
              }`}
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setPageJumpInput(String(pageNumber));
                  setShowPageJump((v) => !v);
                }}
                className="text-[11px] font-mono-nums text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded bg-slate-100 dark:bg-[#10141C] border border-slate-200 dark:border-[#2C3546]"
              >
                {pageNumber}/{doc.pageCount}
              </button>
              {showPageJump && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = parseInt(pageJumpInput, 10);
                    if (!Number.isNaN(parsed)) {
                      setPageNumber(Math.max(1, Math.min(doc.pageCount, parsed)));
                    }
                    setShowPageJump(false);
                  }}
                  className="absolute left-0 top-full mt-1.5 z-40 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl flex items-center gap-1.5"
                >
                  <input
                    type="number"
                    min={1}
                    max={doc.pageCount}
                    value={pageJumpInput}
                    onChange={(e) => setPageJumpInput(e.target.value)}
                    autoFocus
                    className="w-16 h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono-nums"
                  />
                  <button
                    type="submit"
                    aria-label="Go to page"
                    className="h-8 px-2.5 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold flex items-center justify-center"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={handleUndo}
              disabled={!canUndo}
              aria-label={`${t.editor.undo} (${undoCount})`}
              className="h-8 px-1.5 flex items-center justify-center gap-0.5 rounded-lg disabled:opacity-30 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              onClick={handleRedo}
              disabled={!canRedo}
              aria-label={`${t.editor.redo} (${redoCount})`}
              className="h-8 px-1.5 flex items-center justify-center gap-0.5 rounded-lg disabled:opacity-30 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowPropertiesPanel((v) => !v)}
              aria-label="Toggle Properties"
              className={`h-8 w-8 flex items-center justify-center rounded-lg ${
                showPropertiesPanel
                  ? 'bg-[#4F46E5] text-white'
                  : 'hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300'
              }`}
            >
              <PanelRight className="w-4 h-4" />
            </button>
            <button
              onClick={() => handleSave('version')}
              disabled={saving}
              className="h-8 px-2.5 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold flex items-center gap-1"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? t.editor.saving : t.editor.save}</span>
            </button>
          </div>
        </header>
      )}

      {/* Compact Diagnostic & Precision Notice Strip */}
      <div className="px-3 py-1 bg-[#F8FAFC] dark:bg-[#121722] border-b border-slate-200 dark:border-[#242C3D] flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
        <span className="truncate font-medium flex items-center gap-2">
          {formatPainterActive && copiedTextFormat ? (
            <>
              <span className="font-semibold text-amber-600 dark:text-amber-300 flex items-center gap-1">
                <Paintbrush className="w-3.5 h-3.5" />
                {language === 'bn'
                  ? 'ফরম্যাট পেইন্টার সক্রিয়: যেকোনো টেক্সটে ট্যাপ করুন'
                  : 'Format Painter Active: tap any text box or PDF line to apply style'}
              </span>
              <button
                type="button"
                onClick={() => setFormatPainterActive(false)}
                className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 text-[10px] font-bold"
              >
                {language === 'bn' ? 'বন্ধ করুন' : 'Cancel'}
              </button>
            </>
          ) : statusMessage ? (
            <span className="font-semibold text-[#4F46E5] dark:text-indigo-400">{statusMessage}</span>
          ) : eyedropperActive ? (
            <span className="font-semibold text-[#4F46E5] dark:text-indigo-400">{t.editor.pickFromPageHint}</span>
          ) : hasMultiSelection ? (
            <span className="font-semibold text-[#4F46E5] dark:text-indigo-400">
              {selectedElements.length} {t.editor.selectedCount}
            </span>
          ) : selectedElement ? (
            t.editor.tapSelectedHint
          ) : textRuns.length > 0 ? (
            t.editor.nativeTextDetected
          ) : (
            t.editor.scannedOnlyNotice
          )}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowPagesPanel((v) => !v)}
            className={`hidden md:inline-flex h-6 px-2 rounded border text-[10px] font-semibold items-center gap-1 ${
              showPagesPanel
                ? 'bg-[#4F46E5]/15 text-indigo-700 dark:text-indigo-300 border-[#4F46E5]/40'
                : 'border-slate-300 dark:border-[#2C3546] hover:bg-slate-200/60 dark:hover:bg-white/10'
            }`}
          >
            <PanelLeft className="w-3 h-3" />
            <span>{language === 'bn' ? 'পৃষ্ঠা' : 'Pages'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPropertiesPanel((v) => !v)}
            className={`hidden md:inline-flex h-6 px-2 rounded border text-[10px] font-semibold items-center gap-1 ${
              showPropertiesPanel
                ? 'bg-[#4F46E5]/15 text-indigo-700 dark:text-indigo-300 border-[#4F46E5]/40'
                : 'border-slate-300 dark:border-[#2C3546] hover:bg-slate-200/60 dark:hover:bg-white/10'
            }`}
          >
            <PanelRight className="w-3 h-3" />
            <span>{language === 'bn' ? 'প্রোপার্টিজ' : 'Properties'}</span>
          </button>
          {!isDesktopMode && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setScale((s) => Math.max(0.4, Number((s - 0.15).toFixed(2))))}
                aria-label="Zoom out PDF"
                className="h-6 w-6 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center"
              >
                <ZoomOut className="w-3 h-3" />
              </button>
              <span className="font-mono-nums text-[10px] min-w-[32px] text-center">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setScale((s) => Math.min(4.0, Number((s + 0.15).toFixed(2))))}
                aria-label="Zoom in PDF"
                className="h-6 w-6 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center"
              >
                <ZoomIn className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 3-Column Studio Body: Left Pages Panel | Center Editable Canvas | Right Properties Inspector */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Left Column: Pages Thumbnail Panel */}
        {showPagesPanel && (
          <aside
            className={`${
              isDesktopMode
                ? 'w-[172px] shrink-0 relative border-r'
                : 'fixed left-0 top-[calc(var(--pm-desktop-top,0px)+40px)] bottom-[var(--pm-desktop-bottom,0px)] w-[210px] z-40 shadow-2xl border-r'
            } flex flex-col bg-[#F1F5F9] dark:bg-[#141A24] border-slate-300 dark:border-[#242C3D]`}
          >
            <div className="h-[34px] px-2.5 flex items-center justify-between border-b border-slate-300/80 dark:border-[#242C3D] shrink-0">
              <span className="text-[12px] font-semibold text-slate-800 dark:text-slate-100">
                {language === 'bn' ? 'পৃষ্ঠাসমূহ' : 'Pages'}
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings?.({ panelDockSide: panelDockSide === 'left' ? 'right' : 'left' })
                  }
                  title={language === 'bn' ? 'ডক পজিশন' : 'Toggle Dock Pin'}
                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400"
                >
                  <Pin className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowPagesPanel(false)}
                  aria-label="Close pages panel"
                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="h-[30px] px-1.5 flex items-center justify-between gap-0.5 border-b border-slate-200 dark:border-[#222A3A] text-slate-600 dark:text-slate-300 shrink-0">
              <button
                type="button"
                onClick={() => setPageNumber(1)}
                disabled={pageNumber <= 1}
                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-white/10 disabled:opacity-30"
                aria-label="First page"
              >
                <ChevronFirst className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                disabled={pageNumber <= 1}
                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-white/10 disabled:opacity-30"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-[10px] font-mono-nums font-semibold">
                {pageNumber}/{doc.pageCount}
              </span>
              <button
                type="button"
                onClick={() => setPageNumber((p) => Math.min(doc.pageCount, p + 1))}
                disabled={pageNumber >= doc.pageCount}
                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-white/10 disabled:opacity-30"
                aria-label="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPageNumber(doc.pageCount)}
                disabled={pageNumber >= doc.pageCount}
                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-white/10 disabled:opacity-30"
                aria-label="Last page"
              >
                <ChevronLast className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
              {Array.from({ length: doc.pageCount }, (_, idx) => idx + 1).map((pNum) => {
                const isActive = pNum === pageNumber;
                const thumbUrl = pageThumbs[pNum];
                return (
                  <button
                    key={pNum}
                    type="button"
                    onClick={() => setPageNumber(pNum)}
                    className="w-full flex flex-col items-center gap-1 group text-center"
                  >
                    <div
                      className={`w-[116px] min-h-[148px] rounded-md overflow-hidden border transition-all bg-white dark:bg-[#0D1118] flex items-center justify-center ${
                        isActive
                          ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/50 shadow-md'
                          : 'border-slate-300 dark:border-[#2C3546] group-hover:border-[#4F46E5]/60'
                      }`}
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={`Page ${pNum}`}
                          className="w-full h-auto object-contain block"
                        />
                      ) : (
                        <span className="text-[11px] font-mono-nums text-slate-400">{pNum}</span>
                      )}
                    </div>
                    <span
                      className={`text-[11px] font-mono-nums px-2 py-0.5 rounded ${
                        isActive
                          ? 'bg-[#4F46E5] text-white font-bold'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {pNum}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>
        )}

      {/* Main Editable Page Canvas Area */}
      <div className="relative flex-1 flex flex-col min-w-0 overflow-hidden">
        {zoomHud.active && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-50 px-3 py-1 rounded-xl bg-slate-900/85 text-white text-xs font-mono-nums font-bold shadow-lg backdrop-blur">
            {zoomHud.pct}%
          </div>
        )}
        <div
          ref={canvasScrollRef}
          style={{
            touchAction: activeTool === 'pan' ? 'none' : 'pan-x pan-y',
            overscrollBehavior: 'contain',
            scrollBehavior: 'auto',
            WebkitOverflowScrolling: 'touch',
          }}
          className={`flex-1 overflow-auto ${activeTool === 'pan' ? 'cursor-grab' : ''}`}
        >
          <div
            ref={scrollContentRef}
            className="min-w-full min-h-full w-fit p-3 sm:p-6 flex items-start justify-center"
          >
            <div
              className="relative bg-white shadow-xl rounded-md overflow-visible select-none shrink-0"
              style={{ width: pageSize.width * scale, height: pageSize.height * scale }}
            >
              <PageRulersAndGridOverlay
                pageWidthPt={pageSize.width}
                pageHeightPt={pageSize.height}
                scale={scale}
                unit={measureUnit}
                unitsPerPdfPoint={doc.measurementCalibration?.unitsPerPdfPoint}
                showRulers={showRulers}
                showGrid={showGrid}
              />
              {/* Elements positioned BEHIND original PDF page content */}
              {visibleBehindPageItems.length > 0 && (
                <div className="absolute inset-0 rounded-md overflow-hidden pointer-events-none z-[1]">
                  {(() => {
                    const nodes: React.ReactNode[] = [];
                    let svgBatch: AnnotationOverlay[] = [];
                    let svgZ = 10;
                    const flushSvg = (keySuffix: string | number) => {
                      if (svgBatch.length === 0) return;
                      const captured = svgBatch;
                      const zVal = svgZ;
                      svgBatch = [];
                      nodes.push(
                        <svg
                          key={`behind_svg_${keySuffix}`}
                          style={{ zIndex: zVal }}
                          className="pointer-events-none absolute inset-0 w-full h-full"
                          viewBox={`0 0 ${pageSize.width} ${pageSize.height}`}
                        >
                          {captured.map((ann) => {
                            const sw = ann.strokeWidth || 2.5;
                            const op = ann.opacity ?? 1;
                            if (ann.kind === 'highlight') {
                              return (
                                <rect
                                  key={ann.id}
                                  x={ann.x}
                                  y={ann.y}
                                  width={ann.width}
                                  height={ann.height}
                                  fill={ann.color}
                                  fillOpacity={ann.opacity ?? 0.36}
                                />
                              );
                            }
                            if (ann.kind === 'whiteout') {
                              return (
                                <rect
                                  key={ann.id}
                                  x={ann.x}
                                  y={ann.y}
                                  width={ann.width}
                                  height={ann.height}
                                  fill={ann.fillColor || ann.color || '#FFFFFF'}
                                />
                              );
                            }
                            if (ann.kind === 'redact') {
                              return (
                                <rect
                                  key={ann.id}
                                  x={ann.x}
                                  y={ann.y}
                                  width={ann.width}
                                  height={ann.height}
                                  fill="#000000"
                                  stroke="#EF4444"
                                  strokeWidth={0.8}
                                  strokeDasharray="3 2"
                                />
                              );
                            }
                            if (ann.kind === 'underline') {
                              return (
                                <line
                                  key={ann.id}
                                  x1={ann.x}
                                  y1={ann.y + ann.height}
                                  x2={ann.x + ann.width}
                                  y2={ann.y + ann.height}
                                  stroke={ann.color}
                                  strokeWidth={sw}
                                  strokeLinecap="round"
                                  strokeOpacity={op}
                                />
                              );
                            }
                            if (ann.kind === 'strikethrough') {
                              return (
                                <line
                                  key={ann.id}
                                  x1={ann.x}
                                  y1={ann.y + ann.height / 2}
                                  x2={ann.x + ann.width}
                                  y2={ann.y + ann.height / 2}
                                  stroke={ann.color}
                                  strokeWidth={sw}
                                  strokeLinecap="round"
                                  strokeOpacity={op}
                                />
                              );
                            }
                            if (ann.kind === 'rect') {
                              return (
                                <rect
                                  key={ann.id}
                                  x={ann.x}
                                  y={ann.y}
                                  width={ann.width}
                                  height={ann.height}
                                  fill={ann.fillColor || 'none'}
                                  fillOpacity={ann.fillColor ? 0.18 : 0}
                                  stroke={ann.color}
                                  strokeWidth={sw}
                                  strokeDasharray={ann.lineStyle === 'dashed' ? '6 4' : undefined}
                                  strokeOpacity={op}
                                />
                              );
                            }
                            if (ann.kind === 'circle') {
                              return (
                                <ellipse
                                  key={ann.id}
                                  cx={ann.x + ann.width / 2}
                                  cy={ann.y + ann.height / 2}
                                  rx={Math.max(1, ann.width / 2)}
                                  ry={Math.max(1, ann.height / 2)}
                                  fill={ann.fillColor || 'none'}
                                  fillOpacity={ann.fillColor ? 0.18 : 0}
                                  stroke={ann.color}
                                  strokeWidth={sw}
                                  strokeDasharray={ann.lineStyle === 'dashed' ? '6 4' : undefined}
                                  strokeOpacity={op}
                                />
                              );
                            }
                            if (ann.kind === 'arrow') {
                              const sx = ann.x;
                              const sy = ann.y;
                              const ex = ann.x + ann.width;
                              const ey = ann.y + ann.height;
                              const ang = Math.atan2(ey - sy, ex - sx);
                              const headLen = Math.max(9, sw * 3.4);
                              const aStyle = ann.arrowStyle || 'single';
                              const revAng = ang + Math.PI;
                              return (
                                <g key={ann.id} strokeOpacity={op}>
                                  <line
                                    x1={sx}
                                    y1={sy}
                                    x2={ex}
                                    y2={ey}
                                    stroke={ann.color}
                                    strokeWidth={sw}
                                    strokeDasharray={ann.lineStyle === 'dashed' ? '6 4' : undefined}
                                    strokeLinecap="round"
                                  />
                                  {aStyle !== 'line' && (
                                    <path
                                      d={`M ${ex - headLen * Math.cos(ang - Math.PI / 6)} ${ey - headLen * Math.sin(ang - Math.PI / 6)} L ${ex} ${ey} L ${ex - headLen * Math.cos(ang + Math.PI / 6)} ${ey - headLen * Math.sin(ang + Math.PI / 6)}`}
                                      fill="none"
                                      stroke={ann.color}
                                      strokeWidth={sw}
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />
                                  )}
                                  {aStyle === 'double' && (
                                    <path
                                      d={`M ${sx - headLen * Math.cos(revAng - Math.PI / 6)} ${sy - headLen * Math.sin(revAng - Math.PI / 6)} L ${sx} ${sy} L ${sx - headLen * Math.cos(revAng + Math.PI / 6)} ${sy - headLen * Math.sin(revAng + Math.PI / 6)}`}
                                      fill="none"
                                      stroke={ann.color}
                                      strokeWidth={sw}
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />
                                  )}
                                </g>
                              );
                            }
                            if (ann.kind === 'sticky') {
                              const geo = computeStickyArrowGeometry(ann);
                              if (!geo.hasArrow) return null;
                              const accent = ann.color && ann.color !== '#FACC15' ? ann.color : '#D97706';
                              const ang = Math.atan2(geo.tipY - geo.startY, geo.tipX - geo.startX);
                              const headLen = Math.max(8, Math.min(13, (ann.strokeWidth || 2.2) * 3.8));
                              return (
                                <g key={`sarrow_${ann.id}`}>
                                  <line
                                    x1={geo.startX}
                                    y1={geo.startY}
                                    x2={geo.tipX}
                                    y2={geo.tipY}
                                    stroke={accent}
                                    strokeWidth={ann.strokeWidth || 2.2}
                                    strokeLinecap="round"
                                  />
                                  <path
                                    d={`M ${geo.tipX - headLen * Math.cos(ang - Math.PI / 6)} ${geo.tipY - headLen * Math.sin(ang - Math.PI / 6)} L ${geo.tipX} ${geo.tipY} L ${geo.tipX - headLen * Math.cos(ang + Math.PI / 6)} ${geo.tipY - headLen * Math.sin(ang + Math.PI / 6)}`}
                                    fill="none"
                                    stroke={accent}
                                    strokeWidth={ann.strokeWidth || 2.2}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </g>
                              );
                            }
                            if (ann.kind === 'freehand' && ann.points && ann.points.length > 0) {
                              return (
                                <path
                                  key={ann.id}
                                  d={buildSmoothSvgPath(ann.points)}
                                  fill="none"
                                  stroke={ann.color}
                                  strokeWidth={sw}
                                  strokeOpacity={op}
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              );
                            }
                            return null;
                          })}
                        </svg>
                      );
                    };

                    visibleBehindPageItems.forEach((entry, idx) => {
                      const cssZ = 10 + idx * 2;
                      if (entry.kind === 'annotation') {
                        const ann = entry.item;
                        if (ann.kind === 'sticky' || ann.kind === 'stamp' || ann.kind === 'signature' || ann.kind === 'formField') {
                          if (ann.kind === 'sticky') {
                            if (svgBatch.length === 0) svgZ = cssZ;
                            svgBatch.push(ann);
                          }
                          flushSvg(`pre_${entry.id}`);
                          if (ann.kind === 'sticky') {
                            const boxW = Math.max(84, ann.width || 165);
                            const boxH = Math.max(44, ann.height || 76);
                            nodes.push(
                              <div
                                key={`behind_${ann.id}`}
                                style={{
                                  left: ann.x * scale,
                                  top: ann.y * scale,
                                  width: boxW * scale,
                                  height: boxH * scale,
                                  backgroundColor: ann.fillColor || '#FEF3C7',
                                  borderColor: ann.color && ann.color !== '#FACC15' ? ann.color : '#D97706',
                                  fontSize: Math.max(7, Math.min(24, ann.fontSize || 10)) * scale,
                                  zIndex: cssZ + 1,
                                }}
                                className="absolute p-2 rounded-lg border-2 text-slate-900 overflow-hidden leading-snug break-words whitespace-pre-wrap"
                              >
                                {ann.comment}
                              </div>
                            );
                          } else if (ann.kind === 'stamp') {
                            const isSolid = Boolean(ann.fillColor);
                            nodes.push(
                              <div
                                key={`behind_${ann.id}`}
                                style={{
                                  left: ann.x * scale,
                                  top: ann.y * scale,
                                  minWidth: (ann.width || 96) * scale,
                                  height: (ann.height || 28) * scale,
                                  borderColor: ann.color,
                                  backgroundColor: isSolid ? ann.fillColor : 'rgba(255,255,255,0.95)',
                                  color: isSolid ? '#FFFFFF' : ann.color,
                                  fontSize: Math.max(8, Math.min(26, ann.fontSize || 10)) * scale,
                                  transform: ann.rotation ? `rotate(${ann.rotation}deg)` : undefined,
                                  transformOrigin: 'center center',
                                  zIndex: cssZ,
                                }}
                                className="absolute px-2.5 rounded border-2 font-extrabold tracking-wide flex items-center justify-center whitespace-nowrap"
                              >
                                {ann.comment || ann.dateStr || ''}
                              </div>
                            );
                          } else if (ann.kind === 'formField') {
                            const fType = ann.fieldType || 'text';
                            nodes.push(
                              <div
                                key={`behind_${ann.id}`}
                                style={{
                                  left: ann.x * scale,
                                  top: ann.y * scale,
                                  width: Math.max(18, ann.width || 140) * scale,
                                  height: Math.max(16, ann.height || 24) * scale,
                                  borderColor: ann.color || '#2563EB',
                                  fontSize: Math.max(8, Math.min(18, ann.fontSize || 11)) * scale,
                                  zIndex: cssZ,
                                }}
                                className="absolute rounded border border-indigo-400 bg-indigo-50/70 px-1.5 flex items-center justify-between text-slate-700 overflow-hidden"
                              >
                                <span className="truncate font-mono-nums">
                                  {fType === 'checkbox'
                                    ? ann.fieldDefault === 'true'
                                      ? '☑'
                                      : '☐'
                                    : ann.fieldDefault || ann.fieldName || fType}
                                </span>
                                {fType === 'dropdown' && <ChevronDown className="w-3 h-3 shrink-0" />}
                              </div>
                            );
                          } else {
                            nodes.push(
                              <div
                                key={`behind_${ann.id}`}
                                style={{
                                  left: ann.x * scale,
                                  top: ann.y * scale,
                                  width: ann.width * scale,
                                  transform: ann.rotation ? `rotate(${ann.rotation}deg)` : undefined,
                                  transformOrigin: 'center center',
                                  zIndex: cssZ,
                                }}
                                className="absolute"
                              >
                                <img
                                  src={ann.signatureDataUrl}
                                  alt="Signature"
                                  style={{ width: ann.width * scale, height: ann.height * scale }}
                                  className="object-contain"
                                />
                              </div>
                            );
                          }
                        } else {
                          if (svgBatch.length === 0) svgZ = cssZ;
                          svgBatch.push(ann);
                        }
                        return;
                      }

                      flushSvg(`pre_${entry.id}`);
                      if (entry.kind === 'textBox') {
                        const tb = entry.item;
                        const bgStyle =
                          tb.backgroundColor && tb.backgroundColor !== 'transparent'
                            ? tb.backgroundColor
                            : 'transparent';
                        nodes.push(
                          <div
                            key={`behind_${tb.id}`}
                            style={{
                              left: tb.x * scale,
                              top: tb.y * scale,
                              width: tb.width * scale,
                              padding: `${2 * scale}px ${4 * scale}px`,
                              lineHeight: 1.32,
                              fontSize: tb.fontSize * scale,
                              fontFamily: getFontCssStack(tb.fontFamily),
                              color: tb.color,
                              backgroundColor: bgStyle,
                              borderColor: tb.borderColor || 'transparent',
                              borderStyle: tb.borderColor ? 'solid' : 'none',
                              borderWidth: tb.borderColor ? 1 : 0,
                              transform: tb.rotation ? `rotate(${tb.rotation}deg)` : undefined,
                              transformOrigin: 'center center',
                              fontWeight: tb.bold ? 700 : 400,
                              fontStyle: tb.italic ? 'italic' : 'normal',
                              textDecoration: tb.underline ? 'underline' : 'none',
                              textAlign: tb.align,
                              letterSpacing: `${tb.letterSpacing * scale}px`,
                              zIndex: cssZ,
                            }}
                            className="absolute rounded whitespace-pre-wrap"
                          >
                            {tb.text}
                          </div>
                        );
                      } else {
                        const im = entry.item;
                        const radiusPx = Math.min(im.width, im.height) * ((im.borderRadius || 0) / 100) * scale;
                        const filters: string[] = [];
                        if ((im.brightness ?? 100) !== 100) filters.push(`brightness(${im.brightness}%)`);
                        if ((im.contrast ?? 100) !== 100) filters.push(`contrast(${im.contrast}%)`);
                        if (im.grayscale) filters.push('grayscale(100%)');
                        nodes.push(
                          <div
                            key={`behind_${im.id}`}
                            style={{
                              left: im.x * scale,
                              top: im.y * scale,
                              width: im.width * scale,
                              height: im.height * scale,
                              zIndex: cssZ,
                            }}
                            className="absolute"
                          >
                            <div
                              style={{
                                opacity: im.opacity ?? 1,
                                transform: `rotate(${im.rotation || 0}deg)`,
                                borderRadius: `${radiusPx}px`,
                                border:
                                  im.borderWidth && im.borderWidth > 0
                                    ? `${im.borderWidth * scale}px solid ${im.borderColor || '#142B4A'}`
                                    : undefined,
                                overflow: 'hidden',
                              }}
                              className="w-full h-full"
                            >
                              <img
                                src={im.dataUrl}
                                alt="Inserted"
                                draggable={false}
                                style={{
                                  transform: `scale(${im.flipX ? -1 : 1}, ${im.flipY ? -1 : 1})`,
                                  filter: filters.length > 0 ? filters.join(' ') : undefined,
                                }}
                                className="w-full h-full object-fill block"
                              />
                            </div>
                          </div>
                        );
                      }
                    });
                    flushSvg('tail');
                    return nodes;
                  })()}
                </div>
              )}

              <div className="absolute inset-0 rounded-md overflow-hidden pointer-events-none z-[5]">
                <canvas
                  ref={canvasRef}
                  className={`block w-full h-full ${visibleBehindPageItems.length > 0 ? 'mix-blend-multiply' : ''}`}
                />
              </div>
              {pageRenderError && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-slate-50/95 text-slate-600 p-4 rounded-md">
                  <span className="text-xs font-medium">Page {pageNumber} could not be rendered</span>
                  <button
                    type="button"
                    onClick={() => setRenderRetryTick((n) => n + 1)}
                    className="px-3 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold shadow-sm"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Interactive Vector & Text Overlay Layer */}
              <div
                ref={overlayRef}
                onClick={handleOverlayClick}
                onPointerDown={handleOverlayPointerDown}
                onPointerMove={handleOverlayPointerMove}
                onPointerUp={handleOverlayPointerUp}
                onPointerCancel={handleOverlayPointerCancel}
                onPointerLeave={() => {
                  setCursorUnitPos(null);
                  if (radialHoldTimerRef.current) {
                    clearTimeout(radialHoldTimerRef.current);
                    radialHoldTimerRef.current = null;
                  }
                  if (activeTool === 'eraser' && !erasingActiveRef.current) setEraserCursor(null);
                }}
                style={{
                  touchAction:
                    activeTool === 'pan' ||
                    activeTool === 'select' ||
                    isDragStrokeTool ||
                    activeTool === 'eraser' ||
                    eyedropperActive ||
                    (activeTool === 'editText' && editBoxDrawMode)
                      ? 'none'
                      : 'pan-x pan-y',
                  pointerEvents: activeTool === 'pan' ? 'none' : 'auto',
                  cursor:
                    eyedropperActive ||
                    isDragStrokeTool ||
                    activeTool === 'eraser' ||
                    (activeTool === 'editText' && editBoxDrawMode)
                      ? 'crosshair'
                      : isPlacementTool
                      ? 'copy'
                      : 'default',
                }}
                className="absolute inset-0 z-[10]"
              >
                {/* Always render committed native text replacements across all tools (masks + movable text) */}
                {pageReplacements.map((rep) => {
                  const runMatch = displayedTextRuns.find((r) => r.id === rep.runId);
                  const maskX = rep.maskX ?? rep.x;
                  const maskY = rep.maskY ?? rep.y;
                  const maskW = rep.maskWidth ?? rep.width;
                  const maskH = rep.maskHeight ?? rep.height;
                  const hasMoved = Math.hypot(rep.x - maskX, rep.y - maskY) >= 2;
                  const runForTap: ExtractedTextRun = runMatch || {
                    id: rep.runId,
                    pageNumber: rep.pageNumber,
                    str: rep.originalText,
                    x: maskX,
                    y: maskY,
                    width: maskW,
                    height: maskH,
                    fontSize: rep.fontSize,
                    fontName: rep.fontFamily === 'bengali' ? 'Noto Sans Bengali' : 'Arial',
                  };
                  const isRepSelected = selectedRepId === rep.id;
                  const canInteract = !lockExistingElements && !isPlacementTool && !eyedropperActive;

                  return (
                    <React.Fragment key={rep.id}>
                      {(hasMoved || rep.deleted) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (activeTool === 'editText') handleOpenTextRunEditor(runForTap);
                          }}
                          title={
                            rep.deleted
                              ? language === 'bn'
                                ? 'মুছে ফেলা অংশ — পুনরুদ্ধার বা পরিবর্তন করতে ট্যাপ করুন'
                                : 'Deleted text mask — tap to restore or edit'
                              : language === 'bn'
                              ? 'মূল লেখার অবস্থান (সরিয়ে নেওয়া হয়েছে)'
                              : 'Original text mask'
                          }
                          style={{
                            left: maskX * scale,
                            top: maskY * scale,
                            width: Math.max(16, maskW * scale),
                            height: Math.max(14, maskH * scale),
                            backgroundColor: rep.backgroundColor || '#FFFFFF',
                            pointerEvents:
                              canInteract && activeTool === 'editText' ? 'auto' : 'none',
                          }}
                          className={`absolute rounded z-[9] ${
                            activeTool === 'editText'
                              ? 'border border-dashed border-slate-400/70'
                              : 'border-0'
                          }`}
                        />
                      )}

                      {!rep.deleted && (
                        <div
                          onPointerDown={(e) => {
                            if (!canInteract) return;
                            if (!e.isPrimary) return;
                            e.stopPropagation();
                            pointerMovedRef.current = false;
                            beginTransaction('Move edited text');
                            tryCapturePointer(overlayRef.current, e.pointerId);
                            const wasSel = selectedRepId === rep.id;
                            setSelectedElements([]);
                            setSelectedRepId(rep.id);
                            setDraggingReplacement({
                              repId: rep.id,
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              origX: rep.x,
                              origY: rep.y,
                              wasSelectedBeforeDown: wasSel,
                              runForTap,
                            });
                          }}
                          title={
                            language === 'bn'
                              ? 'সরাতে টেনে নিন · পরিবর্তন করতে ট্যাপ করুন'
                              : 'Drag to move · Tap to edit text'
                          }
                          style={{
                            left: rep.x * scale,
                            top: rep.y * scale,
                            minWidth: Math.max(16, rep.width * scale),
                            minHeight: Math.max(14, rep.height * scale),
                            backgroundColor: hasMoved
                              ? 'transparent'
                              : rep.backgroundColor || '#FFFFFF',
                            touchAction: 'none',
                            pointerEvents: canInteract ? 'auto' : 'none',
                            zIndex: isRepSelected ? 32 : 12,
                          }}
                          className={`absolute text-left rounded cursor-move select-none ${
                            isRepSelected
                              ? 'ring-2 ring-[#2563EB] bg-[#2563EB]/[0.04]'
                              : activeTool === 'editText'
                              ? 'border border-[#2563EB]/85'
                              : 'border border-transparent hover:border-[#2563EB]/60'
                          }`}
                        >
                          <span
                            style={{
                              fontSize: rep.fontSize * scale,
                              fontFamily: getFontCssStack(rep.fontFamily),
                              color: rep.color,
                              fontWeight: rep.bold ? 700 : 400,
                              fontStyle: rep.italic ? 'italic' : 'normal',
                              textDecoration: rep.underline ? 'underline' : 'none',
                              letterSpacing: `${(rep.letterSpacing || 0) * scale}px`,
                              textAlign: rep.align,
                            }}
                            className="block leading-[1.38] whitespace-pre-wrap px-0.5"
                          >
                            {rep.newText}
                          </span>

                          {isRepSelected && (
                            <div
                              onPointerDown={(e) => e.stopPropagation()}
                              className="absolute -top-7 left-0 flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-[#142B4A] text-white text-[10px] font-semibold shadow-md whitespace-nowrap z-40"
                            >
                              <Move className="w-3 h-3 text-cyan-300" />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenTextRunEditor(runForTap);
                                }}
                                className="px-1 py-0.5 rounded hover:bg-white/15 flex items-center gap-0.5"
                                title={language === 'bn' ? 'টেক্সট পরিবর্তন' : 'Edit text'}
                              >
                                <Pencil className="w-2.5 h-2.5" />
                                <span>{language === 'bn' ? 'এডিট' : 'Edit'}</span>
                              </button>
                              {hasMoved && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    commitState((prev) => ({
                                      ...prev,
                                      replacements: prev.replacements.map((r) =>
                                        r.id === rep.id ? { ...r, x: maskX, y: maskY } : r
                                      ),
                                    }), 'Reset text position');
                                  }}
                                  className="px-1 py-0.5 rounded hover:bg-white/15 text-amber-300"
                                  title={language === 'bn' ? 'পূর্বের স্থানে নিন' : 'Reset position'}
                                >
                                  <RotateCcw className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}

                {/* Merged, memoized native + OCR text lines */}
                {activeTool === 'editText' && (
                  <EditTextRunsLayer
                    runs={displayedTextRuns}
                    replacedRunIds={replacedRunIds}
                    scale={scale}
                    disabled={editBoxDrawMode}
                    moveMode={moveTextMode}
                    onSelectRun={handleSelectRunStable}
                    onPointerDownRun={handleRunPointerDown}
                  />
                )}

                {/* In-Place Canvas Editor for Native/OCR PDF Text Runs */}
                {editingRun && (() => {
                  const existingRep = pageReplacements.find((r) => r.runId === editingRun.id);
                  const maskX = existingRep?.maskX ?? editingRun.x;
                  const maskY = existingRep?.maskY ?? editingRun.y;
                  const maskW = existingRep?.maskWidth ?? editingRun.width;
                  const maskH = existingRep?.maskHeight ?? editingRun.height;
                  const editLeft = Math.max(0, maskX + runDraft.dx) * scale;
                  const editTop = Math.max(0, maskY + runDraft.dy) * scale;
                  const placeAbove = editTop > 44;
                  const lineCount = Math.max(1, runDraft.text.split('\n').length);
                  return (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        left: editLeft,
                        top: editTop,
                        minWidth: Math.max(88, maskW * scale + 16),
                        minHeight: Math.max(20, maskH * scale),
                        zIndex: 4500,
                      }}
                      className="absolute"
                    >
                      {(runDraft.dx !== 0 || runDraft.dy !== 0) && (
                        <div
                          style={{
                            left: (maskX - Math.max(0, maskX + runDraft.dx)) * scale,
                            top: (maskY - Math.max(0, maskY + runDraft.dy)) * scale,
                            width: Math.max(16, maskW * scale),
                            height: Math.max(14, maskH * scale),
                            backgroundColor: runDraft.backgroundColor || '#FFFFFF',
                          }}
                          className="pointer-events-none absolute rounded border border-dashed border-slate-400/70"
                        />
                      )}
                      <textarea
                        ref={runTextareaRef}
                        rows={lineCount}
                        lang={/[\u0980-\u09FF]/.test(runDraft.text) ? 'bn' : undefined}
                        value={runDraft.text}
                        onChange={(e) => setRunDraft((d) => ({ ...d, text: e.target.value }))}
                        onKeyDown={(e) => {
                          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                            e.preventDefault();
                            handleApplyRunReplacement(
                              runDraft.text.trim().length === 0 && editingRun.str.trim().length > 0
                            );
                          }
                        }}
                        placeholder={t.editor.textPlaceholder}
                        autoFocus
                        style={{
                          width: Math.max(96, maskW * scale + 28),
                          minHeight: Math.max(22, maskH * scale + 4),
                          fontSize: runDraft.fontSize * scale,
                          fontFamily: getFontCssStack(runDraft.fontFamily),
                          color: runDraft.color,
                          backgroundColor: runDraft.backgroundColor || '#FFFFFF',
                          fontWeight: runDraft.bold ? 700 : 400,
                          fontStyle: runDraft.italic ? 'italic' : 'normal',
                          textDecoration: runDraft.underline ? 'underline' : 'none',
                          letterSpacing: `${(runDraft.letterSpacing || 0) * scale}px`,
                          textAlign: runDraft.align,
                          lineHeight: 1.35,
                        }}
                        className="block rounded px-1 py-0.5 ring-2 ring-[#4F46E5] shadow-lg outline-none resize overflow-hidden"
                      />
                      <div
                        className={`absolute left-0 flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#142B4A] text-white text-[10px] font-semibold shadow-xl border border-white/15 whitespace-nowrap z-50 ${
                          placeAbove ? '-top-8' : 'top-full mt-1.5'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            handleApplyRunReplacement(
                              runDraft.text.trim().length === 0 && editingRun.str.trim().length > 0
                            )
                          }
                          className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-0.5"
                        >
                          <Check className="w-3 h-3" />
                          <span>{language === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPropertiesTab('text');
                            setShowPropertiesPanel(true);
                          }}
                          className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25"
                          title={language === 'bn' ? 'ফন্ট ও স্টাইল' : 'Style & Properties'}
                        >
                          {language === 'bn' ? 'স্টাইল' : 'Style'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setRunDraft((d) => ({ ...d, backgroundColor: sampleCanvasBgHex(editingRun) }))
                          }
                          className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20"
                          title={t.editor.autoSampleBg}
                        >
                          {language === 'bn' ? 'BG' : 'BG'}
                        </button>
                        {replacedRunIds.has(editingRun.id) && (
                          <button
                            type="button"
                            onClick={handleRestoreRunOriginal}
                            className="px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 hover:bg-amber-500/40"
                            title={t.editor.restoreOriginal}
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleApplyRunReplacement(true)}
                          className="px-1.5 py-0.5 rounded bg-rose-500/30 text-rose-200 hover:bg-rose-500/50"
                          title={t.editor.deleteText}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingRun(null)}
                          className="px-1 py-0.5 rounded hover:bg-white/15 text-slate-300"
                          title={t.files.cancel}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* Search Match Highlights for Current Page */}
                {showFindModal &&
                  findMatches
                    .map((m, idx) => ({ m, idx }))
                    .filter((item) => item.m.pageNumber === pageNumber)
                    .map(({ m, idx }) => (
                      <div
                        key={`find_hl_${idx}_${m.run.id}`}
                        style={{
                          left: m.run.x * scale,
                          top: m.run.y * scale,
                          width: Math.max(12, m.run.width * scale),
                          height: Math.max(10, m.run.height * scale),
                          zIndex: 45,
                        }}
                        className={`pointer-events-none absolute rounded-sm ${
                          idx === activeMatchIdx
                            ? 'bg-orange-400/45 ring-2 ring-orange-500'
                            : 'bg-yellow-300/45 ring-1 ring-amber-400'
                        }`}
                      />
                    ))}

                {/* Interactive hitboxes for BEHIND-PDF HTML items (text boxes, images, sticky, stamp, sig, formField) */}
                {!lockExistingElements &&
                  activeTool !== 'pan' &&
                  visibleBehindPageItems
                    .filter(
                      (u) =>
                        !u.item.locked &&
                        (u.kind !== 'annotation' ||
                          u.item.kind === 'sticky' ||
                          u.item.kind === 'stamp' ||
                          u.item.kind === 'signature' ||
                          u.item.kind === 'formField')
                    )
                    .map((entry) => {
                      const isSel = isElementSelected(entry.kind, entry.id);
                      const isSingleSel = selectedElement?.kind === entry.kind && selectedElement.id === entry.id;
                      const b = getElementBounds(entry.kind, entry.item);
                      const annSticky =
                        entry.kind === 'annotation' && entry.item.kind === 'sticky' ? entry.item : null;
                      return (
                        <div
                          key={`behind_hit_${entry.kind}_${entry.id}`}
                          onPointerDown={(e) =>
                            startElementPointerDown(e, entry.kind, entry.id, b.x, b.y, {
                              origTipX: annSticky?.stickyTipX,
                              origTipY: annSticky?.stickyTipY,
                            })
                          }
                          style={{
                            left: b.x * scale,
                            top: b.y * scale,
                            width: b.w * scale,
                            height: b.h * scale,
                            touchAction: 'none',
                            pointerEvents:
                              lockExistingElements || isPlacementTool || eyedropperActive || entry.item.locked
                                ? 'none'
                                : 'auto',
                            zIndex: isSel ? 25 : 4,
                          }}
                          title="Behind PDF content · Drag or tap to select"
                          className={`absolute cursor-move rounded ${
                            isSel
                              ? 'ring-2 ring-dashed ring-[#2563EB] bg-[#2563EB]/10'
                              : 'hover:ring-1 hover:ring-dashed hover:ring-[#2563EB]/55'
                          }`}
                        >
                          {isSel && (
                            <span className="pointer-events-none absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-slate-900/90 text-white text-[9px] font-bold whitespace-nowrap shadow">
                              {t.editor.layerBehindBadge}
                            </span>
                          )}
                          {isSingleSel && (
                            <button
                              type="button"
                              style={{ touchAction: 'none' }}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                batchDeleteSelected();
                              }}
                              aria-label="Delete behind item"
                              className="absolute -top-3 -right-2.5 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-md z-30"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}

                {/* Unified z-index interleaved rendering of ALL front overlay elements */}
                {(() => {
                  const nodes: React.ReactNode[] = [];
                  let svgBatch: AnnotationOverlay[] = [];
                  let svgZ = 100;

                  const flushFrontSvg = (keySuffix: string | number) => {
                    if (svgBatch.length === 0) return;
                    const captured = svgBatch;
                    const zVal = svgZ;
                    svgBatch = [];
                    nodes.push(
                      <svg
                        key={`front_svg_${keySuffix}`}
                        style={{ zIndex: zVal }}
                        className="pointer-events-none absolute inset-0 w-full h-full"
                        viewBox={`0 0 ${pageSize.width} ${pageSize.height}`}
                      >
                        {captured.map((ann) => {
                          const isSel = isElementSelected('annotation', ann.id);
                          const sw = ann.strokeWidth || 2.5;
                          const op = ann.opacity ?? 1;
                          if (ann.kind === 'highlight') {
                            return (
                              <rect
                                key={ann.id}
                                x={ann.x}
                                y={ann.y}
                                width={ann.width}
                                height={ann.height}
                                fill={ann.color}
                                fillOpacity={ann.opacity ?? 0.36}
                                stroke={isSel ? '#2563EB' : undefined}
                                strokeWidth={isSel ? 1.5 : undefined}
                                strokeDasharray={isSel ? '4 2' : undefined}
                              />
                            );
                          }
                          if (ann.kind === 'whiteout') {
                            return (
                              <rect
                                key={ann.id}
                                x={ann.x}
                                y={ann.y}
                                width={ann.width}
                                height={ann.height}
                                fill={ann.fillColor || ann.color || '#FFFFFF'}
                                stroke={isSel ? '#2563EB' : '#CBD5E1'}
                                strokeWidth={isSel ? 1.5 : 0.5}
                                strokeDasharray={isSel ? '4 2' : '2 2'}
                              />
                            );
                          }
                          if (ann.kind === 'redact') {
                            return (
                              <rect
                                key={ann.id}
                                x={ann.x}
                                y={ann.y}
                                width={ann.width}
                                height={ann.height}
                                fill="#000000"
                                stroke={isSel ? '#38BDF8' : '#EF4444'}
                                strokeWidth={isSel ? 1.8 : 0.9}
                                strokeDasharray={isSel ? '4 2' : '3 2'}
                              />
                            );
                          }
                          if (ann.kind === 'underline') {
                            return (
                              <line
                                key={ann.id}
                                x1={ann.x}
                                y1={ann.y + ann.height}
                                x2={ann.x + ann.width}
                                y2={ann.y + ann.height}
                                stroke={ann.color}
                                strokeWidth={sw + (isSel ? 1.5 : 0)}
                                strokeLinecap="round"
                                strokeOpacity={op}
                              />
                            );
                          }
                          if (ann.kind === 'strikethrough') {
                            return (
                              <line
                                key={ann.id}
                                x1={ann.x}
                                y1={ann.y + ann.height / 2}
                                x2={ann.x + ann.width}
                                y2={ann.y + ann.height / 2}
                                stroke={ann.color}
                                strokeWidth={sw + (isSel ? 1.5 : 0)}
                                strokeLinecap="round"
                                strokeOpacity={op}
                              />
                            );
                          }
                          if (ann.kind === 'rect') {
                            return (
                              <rect
                                key={ann.id}
                                x={ann.x}
                                y={ann.y}
                                width={ann.width}
                                height={ann.height}
                                fill={ann.fillColor || 'none'}
                                fillOpacity={ann.fillColor ? 0.18 : 0}
                                stroke={ann.color}
                                strokeWidth={sw + (isSel ? 1.5 : 0)}
                                strokeDasharray={ann.lineStyle === 'dashed' ? '6 4' : undefined}
                                strokeOpacity={op}
                              />
                            );
                          }
                          if (ann.kind === 'circle') {
                            return (
                              <ellipse
                                key={ann.id}
                                cx={ann.x + ann.width / 2}
                                cy={ann.y + ann.height / 2}
                                rx={Math.max(1, ann.width / 2)}
                                ry={Math.max(1, ann.height / 2)}
                                fill={ann.fillColor || 'none'}
                                fillOpacity={ann.fillColor ? 0.18 : 0}
                                stroke={ann.color}
                                strokeWidth={sw + (isSel ? 1.5 : 0)}
                                strokeDasharray={ann.lineStyle === 'dashed' ? '6 4' : undefined}
                                strokeOpacity={op}
                              />
                            );
                          }
                          if (ann.kind === 'arrow') {
                            const sx = ann.x;
                            const sy = ann.y;
                            const ex = ann.x + ann.width;
                            const ey = ann.y + ann.height;
                            const ang = Math.atan2(ey - sy, ex - sx);
                            const headLen = Math.max(9, sw * 3.4);
                            const aStyle = ann.arrowStyle || 'single';
                            const revAng = ang + Math.PI;
                            return (
                              <g key={ann.id} strokeOpacity={op}>
                                <line
                                  x1={sx}
                                  y1={sy}
                                  x2={ex}
                                  y2={ey}
                                  stroke={ann.color}
                                  strokeWidth={sw + (isSel ? 1.5 : 0)}
                                  strokeDasharray={ann.lineStyle === 'dashed' ? '6 4' : undefined}
                                  strokeLinecap="round"
                                />
                                {aStyle !== 'line' && (
                                  <path
                                    d={`M ${ex - headLen * Math.cos(ang - Math.PI / 6)} ${ey - headLen * Math.sin(ang - Math.PI / 6)} L ${ex} ${ey} L ${ex - headLen * Math.cos(ang + Math.PI / 6)} ${ey - headLen * Math.sin(ang + Math.PI / 6)}`}
                                    fill="none"
                                    stroke={ann.color}
                                    strokeWidth={sw + (isSel ? 1.5 : 0)}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                )}
                                {aStyle === 'double' && (
                                  <path
                                    d={`M ${sx - headLen * Math.cos(revAng - Math.PI / 6)} ${sy - headLen * Math.sin(revAng - Math.PI / 6)} L ${sx} ${sy} L ${sx - headLen * Math.cos(revAng + Math.PI / 6)} ${sy - headLen * Math.sin(revAng + Math.PI / 6)}`}
                                    fill="none"
                                    stroke={ann.color}
                                    strokeWidth={sw + (isSel ? 1.5 : 0)}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                )}
                              </g>
                            );
                          }
                          if (ann.kind === 'sticky') {
                            const geo = computeStickyArrowGeometry(ann);
                            if (!geo.hasArrow) return null;
                            const accent = ann.color && ann.color !== '#FACC15' ? ann.color : '#D97706';
                            const ang = Math.atan2(geo.tipY - geo.startY, geo.tipX - geo.startX);
                            const headLen = Math.max(8, Math.min(13, (ann.strokeWidth || 2.2) * 3.8));
                            return (
                              <g key={`sarrow_${ann.id}`}>
                                <line
                                  x1={geo.startX}
                                  y1={geo.startY}
                                  x2={geo.tipX}
                                  y2={geo.tipY}
                                  stroke={accent}
                                  strokeWidth={ann.strokeWidth || 2.2}
                                  strokeLinecap="round"
                                />
                                <path
                                  d={`M ${geo.tipX - headLen * Math.cos(ang - Math.PI / 6)} ${geo.tipY - headLen * Math.sin(ang - Math.PI / 6)} L ${geo.tipX} ${geo.tipY} L ${geo.tipX - headLen * Math.cos(ang + Math.PI / 6)} ${geo.tipY - headLen * Math.sin(ang + Math.PI / 6)}`}
                                  fill="none"
                                  stroke={accent}
                                  strokeWidth={ann.strokeWidth || 2.2}
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </g>
                            );
                          }
                          if (ann.kind === 'freehand' && ann.points && ann.points.length > 0) {
                            return (
                              <path
                                key={ann.id}
                                d={buildSmoothSvgPath(ann.points)}
                                fill="none"
                                stroke={ann.color}
                                strokeWidth={sw + (isSel ? 1.5 : 0)}
                                strokeOpacity={op}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            );
                          }
                          return null;
                        })}
                      </svg>
                    );
                  };

                  visibleFrontPageItems.forEach((entry, idx) => {
                    const cssZ = 100 + idx * 4;
                    if (entry.kind === 'textBox') {
                      flushFrontSvg(`pre_${entry.id}`);
                      const tb = entry.item;
                      const isSel = isElementSelected('textBox', tb.id);
                      const isSingleSel = selectedElement?.kind === 'textBox' && selectedElement.id === tb.id;
                      const isEditingInline =
                        inlineEditTarget?.kind === 'textBox' && inlineEditTarget.id === tb.id;
                      const bgStyle =
                        tb.backgroundColor && tb.backgroundColor !== 'transparent'
                          ? tb.backgroundColor
                          : isEditingInline
                          ? 'rgba(255,255,255,0.92)'
                          : 'rgba(255,255,255,0.12)';
                      const placeAbove = tb.y * scale > 40;
                      nodes.push(
                        <div
                          key={tb.id}
                          onPointerDown={(e) => {
                            if (isEditingInline) {
                              e.stopPropagation();
                              return;
                            }
                            startElementPointerDown(e, 'textBox', tb.id, tb.x, tb.y);
                          }}
                          onClick={(e) => {
                            if (isEditingInline) e.stopPropagation();
                          }}
                          style={{
                            left: tb.x * scale,
                            top: tb.y * scale,
                            width: tb.width * scale,
                            padding: `${2 * scale}px ${4 * scale}px`,
                            lineHeight: 1.32,
                            fontSize: tb.fontSize * scale,
                            fontFamily: getFontCssStack(tb.fontFamily),
                            color: tb.color,
                            backgroundColor: bgStyle,
                            borderColor: isEditingInline
                              ? '#4F46E5'
                              : isSel
                              ? '#2563EB'
                              : tb.borderColor || 'rgba(37,99,235,0.55)',
                            borderStyle: tb.borderColor || isSel || isEditingInline ? 'solid' : 'dashed',
                            borderWidth: isSel || isEditingInline ? 2 : 1,
                            transform: tb.rotation ? `rotate(${tb.rotation}deg)` : undefined,
                            transformOrigin: 'center center',
                            fontWeight: tb.bold ? 700 : 400,
                            fontStyle: tb.italic ? 'italic' : 'normal',
                            textDecoration: tb.underline ? 'underline' : 'none',
                            textAlign: tb.align,
                            letterSpacing: `${tb.letterSpacing * scale}px`,
                            touchAction: isEditingInline ? 'auto' : 'none',
                            pointerEvents: lockExistingElements || eyedropperActive || tb.locked ? 'none' : 'auto',
                            zIndex: isEditingInline ? 4500 : cssZ,
                          }}
                          title="Drag to move · Tap again to edit text"
                          className={`group absolute rounded whitespace-pre-wrap ${
                            isEditingInline
                              ? 'cursor-text ring-2 ring-[#4F46E5]/35 shadow-lg'
                              : isSel
                              ? 'cursor-move ring-2 ring-[#2563EB]/30'
                              : 'cursor-move'
                          }`}
                        >
                          {isEditingInline ? (
                            <>
                              <textarea
                                ref={(el) => {
                                  if (el) inlineInputRef.current = el;
                                }}
                                rows={Math.max(2, tb.text.split('\n').length)}
                                value={tb.text}
                                lang={/[\u0980-\u09FF]/.test(tb.text) ? 'bn' : undefined}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  updateStateLive((prev) => ({
                                    ...prev,
                                    addedTexts: prev.addedTexts.map((x) =>
                                      x.id === tb.id ? { ...x, text: nextVal } : x
                                    ),
                                  }));
                                }}
                                onKeyDown={(e) => {
                                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                    e.preventDefault();
                                    commitInlineEdit(true);
                                  }
                                }}
                                placeholder={t.editor.textPlaceholder}
                                autoFocus
                                style={{
                                  fontSize: tb.fontSize * scale,
                                  fontFamily: getFontCssStack(tb.fontFamily),
                                  color: tb.color,
                                  fontWeight: tb.bold ? 700 : 400,
                                  fontStyle: tb.italic ? 'italic' : 'normal',
                                  textDecoration: tb.underline ? 'underline' : 'none',
                                  textAlign: tb.align,
                                  letterSpacing: `${tb.letterSpacing * scale}px`,
                                  lineHeight: 1.32,
                                }}
                                className="w-full bg-transparent outline-none resize-none overflow-hidden block"
                              />
                              <div
                                onPointerDown={(e) => e.stopPropagation()}
                                className={`absolute left-0 flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#142B4A] text-white text-[10px] font-semibold shadow-xl border border-white/15 whitespace-nowrap z-50 ${
                                  placeAbove ? '-top-8' : 'top-full mt-1.5'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    commitInlineEdit(true);
                                  }}
                                  className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-0.5"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>{language === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPropertiesTab('text');
                                    setShowPropertiesPanel(true);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25"
                                >
                                  {language === 'bn' ? 'স্টাইল' : 'Style'}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    cancelTransaction();
                                    setInlineEditTarget(null);
                                    commitState((prev) => ({
                                      ...prev,
                                      addedTexts: prev.addedTexts.filter((x) => x.id !== tb.id),
                                    }), 'Delete text box');
                                    setSelectedElements([]);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-rose-500/30 text-rose-200 hover:bg-rose-500/50"
                                  title={t.editor.deleteText}
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </>
                          ) : (
                            tb.text || (isSel ? '' : ' ')
                          )}
                          {isSingleSel && !isEditingInline && !lockExistingElements && !tb.locked && (
                            <>
                              <button
                                type="button"
                                style={{ touchAction: 'none' }}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEditAddedTextBox(tb);
                                }}
                                aria-label="Edit text box"
                                className="absolute -top-3 right-5 w-6 h-6 rounded-full bg-[#2563EB] text-white flex items-center justify-center shadow-md z-30"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                style={{ touchAction: 'none' }}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  commitState((prev) => ({
                                    ...prev,
                                    addedTexts: prev.addedTexts.filter((x) => x.id !== tb.id),
                                  }));
                                  setSelectedElements([]);
                                }}
                                aria-label="Delete text box"
                                className="absolute -top-3 -right-2.5 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-md z-30"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                              <div
                                style={{ touchAction: 'none' }}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  pointerMovedRef.current = false;
                                  beginTransaction('Resize text box');
                                  setSelectedElement({ kind: 'textBox', id: tb.id });
                                  tryCapturePointer(overlayRef.current, e.pointerId);
                                  setResizingTextBox({
                                    id: tb.id,
                                    startClientX: e.clientX,
                                    origW: tb.width,
                                  });
                                }}
                                title="Drag to resize text box width"
                                className="absolute top-1/2 -right-2 -translate-y-1/2 w-4 h-7 rounded-full bg-white border-2 border-[#2563EB] shadow cursor-ew-resize z-30"
                              />
                            </>
                          )}
                        </div>
                      );
                      return;
                    }

                    if (entry.kind === 'image') {
                      flushFrontSvg(`pre_${entry.id}`);
                      const im = entry.item;
                      const isSel = isElementSelected('image', im.id);
                      const isSingleSel = selectedImageId === im.id;
                      const isCroppingThis = croppingImageId === im.id;
                      const radiusPx =
                        Math.min(im.width, im.height) * ((im.borderRadius || 0) / 100) * scale;
                      const filters: string[] = [];
                      if ((im.brightness ?? 100) !== 100) filters.push(`brightness(${im.brightness}%)`);
                      if ((im.contrast ?? 100) !== 100) filters.push(`contrast(${im.contrast}%)`);
                      if (im.grayscale) filters.push('grayscale(100%)');
                      const handleList: Array<{
                        handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
                        cls: string;
                      }> = [
                        { handle: 'nw', cls: '-top-2.5 -left-2.5 w-5 h-5 rounded-full cursor-nwse-resize' },
                        { handle: 'ne', cls: '-top-2.5 -right-2.5 w-5 h-5 rounded-full cursor-nesw-resize' },
                        { handle: 'sw', cls: '-bottom-2.5 -left-2.5 w-5 h-5 rounded-full cursor-nesw-resize' },
                        { handle: 'se', cls: '-bottom-2.5 -right-2.5 w-5 h-5 rounded-full cursor-nwse-resize' },
                        { handle: 'n', cls: '-top-2 left-1/2 -translate-x-1/2 w-6 h-3.5 rounded-full cursor-ns-resize' },
                        { handle: 's', cls: '-bottom-2 left-1/2 -translate-x-1/2 w-6 h-3.5 rounded-full cursor-ns-resize' },
                        { handle: 'w', cls: 'top-1/2 -left-2 -translate-y-1/2 w-3.5 h-6 rounded-full cursor-ew-resize' },
                        { handle: 'e', cls: 'top-1/2 -right-2 -translate-y-1/2 w-3.5 h-6 rounded-full cursor-ew-resize' },
                      ];
                      nodes.push(
                        <div
                          key={im.id}
                          onPointerDown={(e) => {
                            if (isCroppingThis) {
                              e.stopPropagation();
                              return;
                            }
                            startElementPointerDown(e, 'image', im.id, im.x, im.y);
                          }}
                          onClick={(e) => {
                            if (isCroppingThis) e.stopPropagation();
                          }}
                          style={{
                            left: im.x * scale,
                            top: im.y * scale,
                            width: im.width * scale,
                            height: im.height * scale,
                            touchAction: 'none',
                            pointerEvents: lockExistingElements || eyedropperActive || im.locked ? 'none' : 'auto',
                            zIndex: isCroppingThis ? 4500 : cssZ,
                          }}
                          className={`group absolute select-none ${
                            isCroppingThis
                              ? 'cursor-default ring-2 ring-[#4F46E5]'
                              : isSel
                              ? 'cursor-move ring-2 ring-[#2563EB]'
                              : 'cursor-move hover:ring-1 hover:ring-[#2563EB]/60'
                          }`}
                        >
                          <div
                            style={{
                              opacity: im.opacity ?? 1,
                              transform: `rotate(${im.rotation || 0}deg)`,
                              borderRadius: `${radiusPx}px`,
                              border:
                                im.borderWidth && im.borderWidth > 0
                                  ? `${im.borderWidth * scale}px solid ${im.borderColor || '#142B4A'}`
                                  : undefined,
                              overflow: 'hidden',
                            }}
                            className="w-full h-full pointer-events-none"
                          >
                            <img
                              src={im.dataUrl}
                              alt="Inserted"
                              draggable={false}
                              style={{
                                transform: `scale(${im.flipX ? -1 : 1}, ${im.flipY ? -1 : 1})`,
                                filter: filters.length > 0 ? filters.join(' ') : undefined,
                              }}
                              className="w-full h-full object-fill pointer-events-none block"
                            />
                          </div>

                          {/* In-Place On-Canvas Image Cropping Frame & 4 Edge Handles */}
                          {isCroppingThis && (
                            <>
                              <div
                                style={{ height: `${cropInsets.top}%` }}
                                className="pointer-events-none absolute inset-x-0 top-0 bg-slate-950/55"
                              />
                              <div
                                style={{ height: `${cropInsets.bottom}%` }}
                                className="pointer-events-none absolute inset-x-0 bottom-0 bg-slate-950/55"
                              />
                              <div
                                style={{
                                  top: `${cropInsets.top}%`,
                                  bottom: `${cropInsets.bottom}%`,
                                  width: `${cropInsets.left}%`,
                                }}
                                className="pointer-events-none absolute left-0 bg-slate-950/55"
                              />
                              <div
                                style={{
                                  top: `${cropInsets.top}%`,
                                  bottom: `${cropInsets.bottom}%`,
                                  width: `${cropInsets.right}%`,
                                }}
                                className="pointer-events-none absolute right-0 bg-slate-950/55"
                              />
                              <div
                                style={{
                                  top: `${cropInsets.top}%`,
                                  bottom: `${cropInsets.bottom}%`,
                                  left: `${cropInsets.left}%`,
                                  right: `${cropInsets.right}%`,
                                }}
                                className="pointer-events-none absolute border-2 border-dashed border-white shadow-[0_0_0_1px_rgba(79,70,229,0.9)]"
                              />
                              {(['top', 'right', 'bottom', 'left'] as const).map((side) => {
                                const posStyle: React.CSSProperties =
                                  side === 'top'
                                    ? {
                                        top: `${cropInsets.top}%`,
                                        left: `${cropInsets.left + (100 - cropInsets.left - cropInsets.right) / 2}%`,
                                        transform: 'translate(-50%, -50%)',
                                      }
                                    : side === 'bottom'
                                    ? {
                                        bottom: `${cropInsets.bottom}%`,
                                        left: `${cropInsets.left + (100 - cropInsets.left - cropInsets.right) / 2}%`,
                                        transform: 'translate(-50%, 50%)',
                                      }
                                    : side === 'left'
                                    ? {
                                        left: `${cropInsets.left}%`,
                                        top: `${cropInsets.top + (100 - cropInsets.top - cropInsets.bottom) / 2}%`,
                                        transform: 'translate(-50%, -50%)',
                                      }
                                    : {
                                        right: `${cropInsets.right}%`,
                                        top: `${cropInsets.top + (100 - cropInsets.top - cropInsets.bottom) / 2}%`,
                                        transform: 'translate(50%, -50%)',
                                      };
                                const isHoriz = side === 'top' || side === 'bottom';
                                return (
                                  <div
                                    key={`crop_${side}`}
                                    style={{ ...posStyle, touchAction: 'none' }}
                                    onPointerDown={(e) => {
                                      e.stopPropagation();
                                      pointerMovedRef.current = false;
                                      tryCapturePointer(overlayRef.current, e.pointerId);
                                      setCropDragHandle({
                                        imageId: im.id,
                                        side,
                                        startClientX: e.clientX,
                                        startClientY: e.clientY,
                                        origInsets: { ...cropInsets },
                                        imgW: im.width,
                                        imgH: im.height,
                                      });
                                    }}
                                    title={`Drag ${side} crop edge`}
                                    className={`absolute z-40 bg-white border-2 border-[#4F46E5] shadow-md rounded-full ${
                                      isHoriz ? 'w-7 h-3 cursor-ns-resize' : 'w-3 h-7 cursor-ew-resize'
                                    }`}
                                  />
                                );
                              })}

                              <div
                                onPointerDown={(e) => e.stopPropagation()}
                                className={`absolute left-0 flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#142B4A] text-white text-[10px] font-semibold shadow-xl border border-white/15 whitespace-nowrap z-50 ${
                                  im.y * scale > 44 ? '-top-9' : 'top-full mt-2'
                                }`}
                              >
                                {[
                                  { id: 'free', label: 'Free', ratio: null },
                                  { id: '1:1', label: '1:1', ratio: 1 },
                                  { id: '3:4', label: '3:4', ratio: 3 / 4 },
                                  { id: '4:3', label: '4:3', ratio: 4 / 3 },
                                  { id: '16:9', label: '16:9', ratio: 16 / 9 },
                                ].map((preset) => (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => {
                                      if (!preset.ratio) {
                                        setCropInsets({ top: 0, right: 0, bottom: 0, left: 0 });
                                        return;
                                      }
                                      const curRatio = im.width / Math.max(1, im.height);
                                      if (curRatio > preset.ratio) {
                                        const keepW = preset.ratio / curRatio;
                                        const insetPct = Math.min(40, Math.max(0, Math.round(((1 - keepW) / 2) * 100)));
                                        setCropInsets({ top: 0, bottom: 0, left: insetPct, right: insetPct });
                                      } else {
                                        const keepH = curRatio / preset.ratio;
                                        const insetPct = Math.min(40, Math.max(0, Math.round(((1 - keepH) / 2) * 100)));
                                        setCropInsets({ left: 0, right: 0, top: insetPct, bottom: insetPct });
                                      }
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/25"
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={applyInPlaceImageCrop}
                                  className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-0.5"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>{t.editor.applyCrop}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCroppingImageId(null);
                                    setCropDragHandle(null);
                                  }}
                                  className="px-1 py-0.5 rounded hover:bg-white/15 text-slate-300"
                                  title={t.files.cancel}
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            </>
                          )}

                          {isSingleSel && !isCroppingThis && !lockExistingElements && !im.locked && (
                            <>
                              <button
                                type="button"
                                style={{ touchAction: 'none' }}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  startInPlaceImageCrop(im);
                                }}
                                aria-label="Crop image"
                                title={language === 'bn' ? 'ক্রপ' : 'Crop'}
                                className="absolute -top-3 right-12 z-30 w-6 h-6 rounded-full bg-[#142B4A] text-white flex items-center justify-center shadow-md"
                              >
                                <Crop className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                style={{ touchAction: 'none' }}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedElement({ kind: 'image', id: im.id });
                                  setPropertiesTab('objects');
                                  setShowPropertiesPanel(true);
                                }}
                                aria-label="Adjust image"
                                title={t.editor.adjustImage}
                                className="absolute -top-3 right-5 z-30 w-6 h-6 rounded-full bg-[#2563EB] text-white flex items-center justify-center shadow-md"
                              >
                                <SlidersHorizontal className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                style={{ touchAction: 'none' }}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  commitState((prev) => ({
                                    ...prev,
                                    addedImages: prev.addedImages.filter((x) => x.id !== im.id),
                                  }));
                                  setSelectedElements([]);
                                }}
                                aria-label="Delete image"
                                className="absolute -top-3 -right-2.5 z-30 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-md"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>

                              {handleList.map(({ handle, cls }) => (
                                <div
                                  key={handle}
                                  style={{ touchAction: 'none' }}
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    pointerMovedRef.current = false;
                                    beginTransaction('Resize image');
                                    setSelectedImageId(im.id);
                                    tryCapturePointer(overlayRef.current, e.pointerId);
                                    setResizingImage({
                                      id: im.id,
                                      handle,
                                      lockAspect: im.lockAspect !== false,
                                      startClientX: e.clientX,
                                      startClientY: e.clientY,
                                      origX: im.x,
                                      origY: im.y,
                                      origW: im.width,
                                      origH: im.height,
                                    });
                                  }}
                                  title="Drag to resize picture"
                                  className={`absolute ${cls} z-30 bg-white border-2 border-[#2563EB] shadow-md`}
                                />
                              ))}
                            </>
                          )}
                        </div>
                      );
                      return;
                    }

                    const ann = entry.item;
                    if (ann.kind === 'sticky' || ann.kind === 'stamp' || ann.kind === 'signature' || ann.kind === 'formField') {
                      if (ann.kind === 'sticky') {
                        if (svgBatch.length === 0) svgZ = cssZ;
                        svgBatch.push(ann);
                      }
                      flushFrontSvg(`pre_${entry.id}`);
                      const isSel = isElementSelected('annotation', ann.id);
                      const isSingleSel = selectedElement?.kind === 'annotation' && selectedElement.id === ann.id;
                      const startDrag = (e: React.PointerEvent) =>
                        startElementPointerDown(e, 'annotation', ann.id, ann.x, ann.y, {
                          origTipX: ann.stickyTipX,
                          origTipY: ann.stickyTipY,
                        });
                      const removeBtn = isSingleSel && !lockExistingElements && (
                        <button
                          type="button"
                          style={{ touchAction: 'none' }}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            commitState((prev) => ({
                              ...prev,
                              annotations: prev.annotations.filter((x) => x.id !== ann.id),
                            }));
                            setSelectedElements([]);
                          }}
                          aria-label="Delete annotation"
                          className="absolute -top-3 -right-3 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-md z-30"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      );

                      if (ann.kind === 'sticky') {
                        const boxW = Math.max(84, ann.width || 165);
                        const boxH = Math.max(44, ann.height || 76);
                        const noteBg = ann.fillColor || '#FEF3C7';
                        const noteAccent = ann.color && ann.color !== '#FACC15' ? ann.color : '#D97706';
                        const fontSize = Math.max(7, Math.min(24, ann.fontSize || 10));
                        const geo = computeStickyArrowGeometry(ann);
                        const isEditingInline =
                          inlineEditTarget?.kind === 'sticky' && inlineEditTarget.id === ann.id;
                        nodes.push(
                          <React.Fragment key={ann.id}>
                            <div
                              onPointerDown={(e) => {
                                if (isEditingInline) {
                                  e.stopPropagation();
                                  return;
                                }
                                startDrag(e);
                              }}
                              onClick={(e) => {
                                if (isEditingInline) e.stopPropagation();
                              }}
                              style={{
                                left: ann.x * scale,
                                top: ann.y * scale,
                                width: boxW * scale,
                                height: boxH * scale,
                                backgroundColor: noteBg,
                                borderColor: isEditingInline ? '#4F46E5' : isSel ? '#2563EB' : noteAccent,
                                fontSize: fontSize * scale,
                                touchAction: isEditingInline ? 'auto' : 'none',
                                pointerEvents: lockExistingElements || eyedropperActive || ann.locked ? 'none' : 'auto',
                                zIndex: isEditingInline ? 4500 : cssZ + 1,
                              }}
                              title="Drag to move · Tap again to edit note · Pull corners to resize"
                              className={`absolute p-2 rounded-lg border-2 text-slate-900 shadow-md overflow-visible ${
                                isEditingInline
                                  ? 'cursor-text ring-2 ring-[#4F46E5]/35'
                                  : isSel
                                  ? 'cursor-move ring-2 ring-[#2563EB]/30'
                                  : 'cursor-move'
                              }`}
                            >
                              {isEditingInline ? (
                                <>
                                  <textarea
                                    ref={(el) => {
                                      if (el) inlineInputRef.current = el;
                                    }}
                                    value={ann.comment || ''}
                                    lang={/[\u0980-\u09FF]/.test(ann.comment || '') ? 'bn' : undefined}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      updateStateLive((prev) => ({
                                        ...prev,
                                        annotations: prev.annotations.map((x) =>
                                          x.id === ann.id ? { ...x, comment: val } : x
                                        ),
                                      }));
                                    }}
                                    onKeyDown={(e) => {
                                      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                        e.preventDefault();
                                        commitInlineEdit(true);
                                      }
                                    }}
                                    placeholder={t.editor.stickyPlaceholder}
                                    autoFocus
                                    style={{ fontSize: fontSize * scale }}
                                    className="w-full h-full bg-transparent outline-none resize-none leading-snug text-slate-900 block"
                                  />
                                  <div
                                    onPointerDown={(e) => e.stopPropagation()}
                                    className={`absolute left-0 flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#142B4A] text-white text-[10px] font-semibold shadow-xl border border-white/15 whitespace-nowrap z-50 ${
                                      ann.y * scale > 40 ? '-top-8' : 'top-full mt-1.5'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        commitInlineEdit(true);
                                      }}
                                      className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-0.5"
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>{language === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setPropertiesTab('objects');
                                        setShowPropertiesPanel(true);
                                      }}
                                      className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25"
                                    >
                                      {language === 'bn' ? 'থিম / তীর' : 'Theme'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        cancelTransaction();
                                        setInlineEditTarget(null);
                                        commitState((prev) => ({
                                          ...prev,
                                          annotations: prev.annotations.filter((x) => x.id !== ann.id),
                                        }), 'Delete sticky note');
                                        setSelectedElements([]);
                                      }}
                                      className="px-1.5 py-0.5 rounded bg-rose-500/30 text-rose-200 hover:bg-rose-500/50"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                </>
                              ) : (
                                <div className="w-full h-full overflow-hidden leading-snug break-words whitespace-pre-wrap">
                                  {ann.comment}
                                </div>
                              )}
                              {isSingleSel && !isEditingInline && !lockExistingElements && !ann.locked && (
                                <button
                                  type="button"
                                  style={{ touchAction: 'none' }}
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditStickyNote(ann);
                                  }}
                                  aria-label="Edit sticky note"
                                  className="absolute -top-3 right-5 w-6 h-6 rounded-full bg-[#2563EB] text-white flex items-center justify-center shadow-md z-30"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              )}
                              {isSingleSel &&
                                !lockExistingElements &&
                                !ann.locked &&
                                (['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                                  const posClass =
                                    corner === 'nw'
                                      ? '-top-2.5 -left-2.5 cursor-nwse-resize'
                                      : corner === 'ne'
                                      ? '-top-2.5 -right-2.5 cursor-nesw-resize'
                                      : corner === 'sw'
                                      ? '-bottom-2.5 -left-2.5 cursor-nesw-resize'
                                      : '-bottom-2.5 -right-2.5 cursor-nwse-resize';
                                  return (
                                    <div
                                      key={corner}
                                      style={{ touchAction: 'none' }}
                                      onPointerDown={(e) => {
                                        e.stopPropagation();
                                        pointerMovedRef.current = false;
                                        beginTransaction('Resize sticky note');
                                        tryCapturePointer(overlayRef.current, e.pointerId);
                                        setResizingAnnotation({
                                          id: ann.id,
                                          handle: corner,
                                          startClientX: e.clientX,
                                          startClientY: e.clientY,
                                          origX: ann.x,
                                          origY: ann.y,
                                          origW: boxW,
                                          origH: boxH,
                                        });
                                      }}
                                      title="Drag corner to resize sticky note"
                                      className={`absolute ${posClass} w-5 h-5 rounded-full bg-white border-2 border-[#2563EB] shadow-md z-30`}
                                    />
                                  );
                                })}
                              {!isEditingInline && removeBtn}
                            </div>

                            {isSingleSel && !lockExistingElements && !ann.locked && geo.hasArrow && (
                              <div
                                style={{
                                  touchAction: 'none',
                                  left: geo.tipX * scale - 16,
                                  top: geo.tipY * scale - 16,
                                  zIndex: cssZ + 2,
                                }}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  pointerMovedRef.current = false;
                                  beginTransaction('Move sticky note arrow');
                                  tryCapturePointer(overlayRef.current, e.pointerId);
                                  setDraggingStickyTip({ id: ann.id });
                                }}
                                title={t.editor.dragTipHint}
                                className="absolute w-8 h-8 cursor-crosshair flex items-center justify-center"
                              >
                                <span
                                  style={{ borderColor: noteAccent }}
                                  className="w-5 h-5 rounded-full bg-white border-[2.5px] shadow-lg flex items-center justify-center"
                                >
                                  <span
                                    className="w-2 h-2 rounded-full"
                                    style={{ backgroundColor: noteAccent }}
                                  />
                                </span>
                                {draggingStickyTip?.id === ann.id && (
                                  <span className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-slate-900/90 text-white font-mono-nums text-[9px] whitespace-nowrap shadow">
                                    {geo.angleDeg}° · {Math.round(geo.length)}pt
                                  </span>
                                )}
                              </div>
                            )}
                          </React.Fragment>
                        );
                      } else if (ann.kind === 'stamp') {
                        const label = ann.comment || ann.dateStr || '';
                        const stampFont = Math.max(8, Math.min(26, ann.fontSize || 10));
                        const isSolid = Boolean(ann.fillColor);
                        const isEditingInline =
                          inlineEditTarget?.kind === 'stamp' && inlineEditTarget.id === ann.id;
                        nodes.push(
                          <div
                            key={ann.id}
                            onPointerDown={(e) => {
                              if (isEditingInline) {
                                e.stopPropagation();
                                return;
                              }
                              startDrag(e);
                            }}
                            onClick={(e) => {
                              if (isEditingInline) e.stopPropagation();
                            }}
                            style={{
                              left: ann.x * scale,
                              top: ann.y * scale,
                              minWidth: (ann.width || 96) * scale,
                              height: (ann.height || 28) * scale,
                              borderColor: isEditingInline ? '#4F46E5' : ann.color,
                              backgroundColor: isSolid ? ann.fillColor : 'rgba(255,255,255,0.95)',
                              color: isSolid ? '#FFFFFF' : ann.color,
                              fontSize: stampFont * scale,
                              transform: ann.rotation ? `rotate(${ann.rotation}deg)` : undefined,
                              transformOrigin: 'center center',
                              touchAction: isEditingInline ? 'auto' : 'none',
                              pointerEvents: lockExistingElements || eyedropperActive || ann.locked ? 'none' : 'auto',
                              zIndex: isEditingInline ? 4500 : cssZ,
                            }}
                            className={`absolute px-2.5 rounded border-2 font-extrabold tracking-wide flex items-center justify-center whitespace-nowrap ${
                              isEditingInline ? 'cursor-text ring-2 ring-[#4F46E5]/40' : 'cursor-move'
                            } ${isSel && !isEditingInline ? 'ring-2 ring-[#2563EB]' : ''}`}
                          >
                            {isEditingInline ? (
                              <>
                                <input
                                  ref={(el) => {
                                    if (el) inlineInputRef.current = el;
                                  }}
                                  type="text"
                                  value={ann.comment ?? label}
                                  onChange={(e) => {
                                    const txt = e.target.value;
                                    const nextW = Math.max(84, (txt.trim().length || 4) * (stampFont * 0.72) + 24);
                                    updateStateLive((prev) => ({
                                      ...prev,
                                      annotations: prev.annotations.map((x) =>
                                        x.id === ann.id
                                          ? { ...x, comment: txt, width: Math.round(nextW) }
                                          : x
                                      ),
                                    }));
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      if (!ann.comment?.trim()) {
                                        updateStateLive((prev) => ({
                                          ...prev,
                                          annotations: prev.annotations.map((x) =>
                                            x.id === ann.id ? { ...x, comment: 'APPROVED', width: 96 } : x
                                          ),
                                        }));
                                      }
                                      commitInlineEdit(false);
                                    }
                                  }}
                                  autoFocus
                                  style={{ fontSize: stampFont * scale, color: isSolid ? '#FFFFFF' : ann.color }}
                                  className="bg-transparent outline-none text-center font-extrabold tracking-wide w-full min-w-[70px]"
                                />
                                <div
                                  onPointerDown={(e) => e.stopPropagation()}
                                  className="absolute -top-8 left-0 flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-[#142B4A] text-white text-[10px] font-semibold shadow-xl border border-white/15 whitespace-nowrap z-50"
                                >
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      commitInlineEdit(false);
                                    }}
                                    className="px-2 py-0.5 rounded bg-emerald-600 text-white flex items-center gap-0.5"
                                  >
                                    <Check className="w-3 h-3" />
                                    <span>{language === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPropertiesTab('objects');
                                      setShowPropertiesPanel(true);
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25"
                                  >
                                    {language === 'bn' ? 'স্টাইল' : 'Style'}
                                  </button>
                                </div>
                              </>
                            ) : (
                              <>
                                {label}
                                {isSingleSel && !lockExistingElements && !ann.locked && (
                                  <button
                                    type="button"
                                    style={{ touchAction: 'none' }}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openEditStamp(ann);
                                    }}
                                    aria-label="Edit stamp"
                                    className="absolute -top-3 right-5 w-6 h-6 rounded-full bg-[#2563EB] text-white flex items-center justify-center shadow-md z-30"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                )}
                                {removeBtn}
                              </>
                            )}
                          </div>
                        );
                      } else if (ann.kind === 'formField') {
                        const fType = ann.fieldType || 'text';
                        const fw = Math.max(18, ann.width || 140);
                        const fh = Math.max(16, ann.height || 24);
                        const isEditingInline =
                          inlineEditTarget?.kind === 'formField' && inlineEditTarget.id === ann.id;
                        nodes.push(
                          <div
                            key={ann.id}
                            onPointerDown={(e) => {
                              if (isEditingInline) {
                                e.stopPropagation();
                                return;
                              }
                              startDrag(e);
                            }}
                            onClick={(e) => {
                              if (isEditingInline) e.stopPropagation();
                            }}
                            style={{
                              left: ann.x * scale,
                              top: ann.y * scale,
                              width: fw * scale,
                              height: fh * scale,
                              borderColor: isEditingInline ? '#4F46E5' : isSel ? '#2563EB' : ann.color || '#4F46E5',
                              fontSize: Math.max(8, Math.min(18, ann.fontSize || 11)) * scale,
                              touchAction: isEditingInline ? 'auto' : 'none',
                              pointerEvents: lockExistingElements || eyedropperActive || ann.locked ? 'none' : 'auto',
                              zIndex: isEditingInline ? 4500 : cssZ,
                            }}
                            title="Interactive AcroForm field · Tap again to edit · Pull corners to resize"
                            className={`absolute rounded border-2 bg-indigo-50/90 text-slate-800 px-1.5 flex items-center justify-between overflow-visible shadow-sm ${
                              isEditingInline ? 'cursor-text ring-2 ring-[#4F46E5]/35' : 'cursor-move'
                            } ${isSel && !isEditingInline ? 'ring-2 ring-[#2563EB]/35' : ''}`}
                          >
                            {isEditingInline ? (
                              <>
                                {fType === 'dropdown' ? (
                                  <select
                                    ref={(el) => {
                                      if (el) inlineInputRef.current = el;
                                    }}
                                    value={ann.fieldDefault || ''}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      updateStateLive((prev) => ({
                                        ...prev,
                                        annotations: prev.annotations.map((x) =>
                                          x.id === ann.id ? { ...x, fieldDefault: v } : x
                                        ),
                                      }));
                                    }}
                                    className="w-full bg-transparent outline-none font-mono-nums text-[0.95em] text-slate-900"
                                  >
                                    <option value="">{`[${ann.fieldName || 'Select'}]`}</option>
                                    {(ann.fieldOptions || ['Option 1', 'Option 2']).map((opt, oi) => (
                                      <option key={`${opt}_${oi}`} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    ref={(el) => {
                                      if (el) inlineInputRef.current = el;
                                    }}
                                    type="text"
                                    value={ann.fieldDefault || ''}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      updateStateLive((prev) => ({
                                        ...prev,
                                        annotations: prev.annotations.map((x) =>
                                          x.id === ann.id ? { ...x, fieldDefault: v } : x
                                        ),
                                      }));
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        commitInlineEdit(false);
                                      }
                                    }}
                                    placeholder={ann.fieldName || 'Default value'}
                                    autoFocus
                                    className="w-full bg-transparent outline-none font-mono-nums text-[0.95em] text-slate-900"
                                  />
                                )}
                                <div
                                  onPointerDown={(e) => e.stopPropagation()}
                                  className="absolute -top-8 left-0 flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-[#142B4A] text-white text-[10px] font-semibold shadow-xl border border-white/15 whitespace-nowrap z-50"
                                >
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      commitInlineEdit(false);
                                    }}
                                    className="px-2 py-0.5 rounded bg-emerald-600 text-white flex items-center gap-0.5"
                                  >
                                    <Check className="w-3 h-3" />
                                    <span>{language === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPropertiesTab('objects');
                                      setShowPropertiesPanel(true);
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25"
                                  >
                                    {language === 'bn' ? 'অপশন' : 'Field Props'}
                                  </button>
                                </div>
                              </>
                            ) : (
                              <>
                                <span className="truncate font-mono-nums text-[0.95em] pointer-events-none">
                                  {fType === 'checkbox'
                                    ? ann.fieldDefault === 'true'
                                      ? '☑'
                                      : '☐'
                                    : ann.fieldDefault || `[${ann.fieldName || fType}]`}
                                </span>
                                {fType === 'dropdown' && (
                                  <ChevronDown className="w-3.5 h-3.5 shrink-0 text-indigo-700 pointer-events-none" />
                                )}
                              </>
                            )}
                            {isSel && !isEditingInline && (
                              <span className="pointer-events-none -top-4 left-0 absolute px-1 py-0.5 rounded bg-indigo-700 text-white text-[8px] font-bold uppercase tracking-wider whitespace-nowrap">
                                {ann.fieldName || fType}
                              </span>
                            )}
                            {isSingleSel && !isEditingInline && !lockExistingElements && !ann.locked && (
                              <button
                                type="button"
                                style={{ touchAction: 'none' }}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEditFormField(ann);
                                }}
                                aria-label="Edit form field"
                                className="absolute -top-3 right-5 w-6 h-6 rounded-full bg-[#2563EB] text-white flex items-center justify-center shadow-md z-30"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                            {isSingleSel &&
                              !isEditingInline &&
                              !lockExistingElements &&
                              !ann.locked &&
                              (['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                                const posClass =
                                  corner === 'nw'
                                    ? '-top-2 -left-2 cursor-nwse-resize'
                                    : corner === 'ne'
                                    ? '-top-2 -right-2 cursor-nesw-resize'
                                    : corner === 'sw'
                                    ? '-bottom-2 -left-2 cursor-nesw-resize'
                                    : '-bottom-2 -right-2 cursor-nwse-resize';
                                return (
                                  <div
                                    key={corner}
                                    style={{ touchAction: 'none' }}
                                    onPointerDown={(e) => {
                                      e.stopPropagation();
                                      pointerMovedRef.current = false;
                                      beginTransaction('Resize form field');
                                      tryCapturePointer(overlayRef.current, e.pointerId);
                                      setResizingAnnotation({
                                        id: ann.id,
                                        handle: corner,
                                        startClientX: e.clientX,
                                        startClientY: e.clientY,
                                        origX: ann.x,
                                        origY: ann.y,
                                        origW: fw,
                                        origH: fh,
                                      });
                                    }}
                                    title="Drag corner to resize form field"
                                    className={`absolute ${posClass} w-4 h-4 rounded-full bg-white border-2 border-[#2563EB] shadow-md z-30`}
                                  />
                                );
                              })}
                            {!isEditingInline && removeBtn}
                          </div>
                        );
                      } else {
                        nodes.push(
                          <div
                            key={ann.id}
                            onPointerDown={startDrag}
                            style={{
                              left: ann.x * scale,
                              top: ann.y * scale,
                              width: ann.width * scale,
                              transform: ann.rotation ? `rotate(${ann.rotation}deg)` : undefined,
                              transformOrigin: 'center center',
                              touchAction: 'none',
                              pointerEvents: lockExistingElements || eyedropperActive || ann.locked ? 'none' : 'auto',
                              zIndex: cssZ,
                            }}
                            className={`absolute cursor-move ${
                              isSel ? 'ring-2 ring-[#2563EB] rounded' : ''
                            }`}
                          >
                            <img
                              src={ann.signatureDataUrl}
                              alt="Signature"
                              style={{ width: ann.width * scale, height: ann.height * scale }}
                              className="object-contain pointer-events-none"
                            />
                            {(ann.signerName || ann.dateStr) && (
                              <p className="text-[8px] text-slate-600 truncate">
                                {ann.signerName} {ann.dateStr ? `· ${ann.dateStr}` : ''}
                              </p>
                            )}
                            {isSingleSel && !lockExistingElements && !ann.locked && (
                              <div
                                style={{ touchAction: 'none' }}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  pointerMovedRef.current = false;
                                  beginTransaction('Resize signature');
                                  tryCapturePointer(overlayRef.current, e.pointerId);
                                  setResizingAnnotation({
                                    id: ann.id,
                                    handle: 'se',
                                    startClientX: e.clientX,
                                    startClientY: e.clientY,
                                    origX: ann.x,
                                    origY: ann.y,
                                    origW: ann.width,
                                    origH: ann.height,
                                  });
                                }}
                                title="Drag to resize signature"
                                className="absolute -bottom-2.5 -right-2.5 w-5 h-5 rounded-full bg-white border-2 border-[#2563EB] shadow-md cursor-nwse-resize z-30"
                              />
                            )}
                            {removeBtn}
                          </div>
                        );
                      }
                      return;
                    }

                    if (svgBatch.length === 0) svgZ = cssZ;
                    svgBatch.push(ann);
                  });

                  flushFrontSvg('tail');

                  // If an item currently in "behind PDF" layer is actively edited inline or cropped, render its interactive editor on top
                  const behindActiveText =
                    inlineEditTarget?.kind === 'textBox'
                      ? visibleBehindPageItems.find(
                          (u) => u.kind === 'textBox' && u.id === inlineEditTarget.id
                        )?.item as AddedTextBox | undefined
                      : undefined;
                  if (behindActiveText) {
                    nodes.push(
                      <div
                        key={`behind_inline_tb_${behindActiveText.id}`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          left: behindActiveText.x * scale,
                          top: behindActiveText.y * scale,
                          width: behindActiveText.width * scale,
                          padding: `${2 * scale}px ${4 * scale}px`,
                          backgroundColor:
                            behindActiveText.backgroundColor && behindActiveText.backgroundColor !== 'transparent'
                              ? behindActiveText.backgroundColor
                              : 'rgba(255,255,255,0.94)',
                          borderColor: '#4F46E5',
                          borderWidth: 2,
                          borderStyle: 'solid',
                          zIndex: 4500,
                        }}
                        className="absolute rounded shadow-lg ring-2 ring-[#4F46E5]/35"
                      >
                        <textarea
                          ref={(el) => {
                            if (el) inlineInputRef.current = el;
                          }}
                          rows={Math.max(2, behindActiveText.text.split('\n').length)}
                          value={behindActiveText.text}
                          onChange={(e) => {
                            const v = e.target.value;
                            updateStateLive((prev) => ({
                              ...prev,
                              addedTexts: prev.addedTexts.map((x) =>
                                x.id === behindActiveText.id ? { ...x, text: v } : x
                              ),
                            }));
                          }}
                          onKeyDown={(e) => {
                            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                              e.preventDefault();
                              commitInlineEdit(true);
                            }
                          }}
                          placeholder={t.editor.textPlaceholder}
                          autoFocus
                          style={{
                            fontSize: behindActiveText.fontSize * scale,
                            fontFamily: getFontCssStack(behindActiveText.fontFamily),
                            color: behindActiveText.color,
                            fontWeight: behindActiveText.bold ? 700 : 400,
                            fontStyle: behindActiveText.italic ? 'italic' : 'normal',
                            textDecoration: behindActiveText.underline ? 'underline' : 'none',
                            textAlign: behindActiveText.align,
                            letterSpacing: `${behindActiveText.letterSpacing * scale}px`,
                            lineHeight: 1.32,
                          }}
                          className="w-full bg-transparent outline-none resize-none overflow-hidden block"
                        />
                        <div className="absolute -top-8 left-0 flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#142B4A] text-white text-[10px] font-semibold shadow-xl border border-white/15 whitespace-nowrap z-50">
                          <button
                            type="button"
                            onClick={() => commitInlineEdit(true)}
                            className="px-2 py-0.5 rounded bg-emerald-600 text-white flex items-center gap-0.5"
                          >
                            <Check className="w-3 h-3" />
                            <span>{language === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  }

                  const behindActiveCropImg = croppingImageId
                    ? (visibleBehindPageItems.find(
                        (u) => u.kind === 'image' && u.id === croppingImageId
                      )?.item as AddedImageOverlay | undefined)
                    : undefined;
                  if (behindActiveCropImg) {
                    nodes.push(
                      <div
                        key={`behind_crop_${behindActiveCropImg.id}`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          left: behindActiveCropImg.x * scale,
                          top: behindActiveCropImg.y * scale,
                          width: behindActiveCropImg.width * scale,
                          height: behindActiveCropImg.height * scale,
                          zIndex: 4500,
                        }}
                        className="absolute ring-2 ring-[#4F46E5]"
                      >
                        <div
                          style={{
                            top: `${cropInsets.top}%`,
                            bottom: `${cropInsets.bottom}%`,
                            left: `${cropInsets.left}%`,
                            right: `${cropInsets.right}%`,
                          }}
                          className="pointer-events-none absolute border-2 border-dashed border-white shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]"
                        />
                        {(['top', 'right', 'bottom', 'left'] as const).map((side) => {
                          const posStyle: React.CSSProperties =
                            side === 'top'
                              ? {
                                  top: `${cropInsets.top}%`,
                                  left: `${cropInsets.left + (100 - cropInsets.left - cropInsets.right) / 2}%`,
                                  transform: 'translate(-50%, -50%)',
                                }
                              : side === 'bottom'
                              ? {
                                  bottom: `${cropInsets.bottom}%`,
                                  left: `${cropInsets.left + (100 - cropInsets.left - cropInsets.right) / 2}%`,
                                  transform: 'translate(-50%, 50%)',
                                }
                              : side === 'left'
                              ? {
                                  left: `${cropInsets.left}%`,
                                  top: `${cropInsets.top + (100 - cropInsets.top - cropInsets.bottom) / 2}%`,
                                  transform: 'translate(-50%, -50%)',
                                }
                              : {
                                  right: `${cropInsets.right}%`,
                                  top: `${cropInsets.top + (100 - cropInsets.top - cropInsets.bottom) / 2}%`,
                                  transform: 'translate(50%, -50%)',
                                };
                          const isHoriz = side === 'top' || side === 'bottom';
                          return (
                            <div
                              key={`behind_crop_h_${side}`}
                              style={{ ...posStyle, touchAction: 'none' }}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                pointerMovedRef.current = false;
                                tryCapturePointer(overlayRef.current, e.pointerId);
                                setCropDragHandle({
                                  imageId: behindActiveCropImg.id,
                                  side,
                                  startClientX: e.clientX,
                                  startClientY: e.clientY,
                                  origInsets: { ...cropInsets },
                                  imgW: behindActiveCropImg.width,
                                  imgH: behindActiveCropImg.height,
                                });
                              }}
                              className={`absolute z-40 bg-white border-2 border-[#4F46E5] shadow-md rounded-full ${
                                isHoriz ? 'w-7 h-3 cursor-ns-resize' : 'w-3 h-7 cursor-ew-resize'
                              }`}
                            />
                          );
                        })}
                        <div className="absolute -top-9 left-0 flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#142B4A] text-white text-[10px] font-semibold shadow-xl whitespace-nowrap z-50">
                          <button
                            type="button"
                            onClick={applyInPlaceImageCrop}
                            className="px-2 py-0.5 rounded bg-emerald-600 text-white flex items-center gap-0.5"
                          >
                            <Check className="w-3 h-3" />
                            <span>{t.editor.applyCrop}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCroppingImageId(null);
                              setCropDragHandle(null);
                            }}
                            className="px-1 py-0.5 rounded hover:bg-white/15 text-slate-300"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  }

                  const behindActiveAnn =
                    inlineEditTarget && inlineEditTarget.kind !== 'textBox'
                      ? (visibleBehindPageItems.find(
                          (u) => u.kind === 'annotation' && u.id === inlineEditTarget.id
                        )?.item as AnnotationOverlay | undefined)
                      : undefined;
                  if (behindActiveAnn) {
                    nodes.push(
                      <div
                        key={`behind_inline_ann_${behindActiveAnn.id}`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          left: behindActiveAnn.x * scale,
                          top: behindActiveAnn.y * scale,
                          width: Math.max(84, behindActiveAnn.width || 160) * scale,
                          minHeight: Math.max(26, behindActiveAnn.height || 36) * scale,
                          zIndex: 4500,
                        }}
                        className="absolute p-1.5 rounded-lg border-2 border-[#4F46E5] bg-white/95 text-slate-900 shadow-lg"
                      >
                        {behindActiveAnn.kind === 'sticky' ? (
                          <textarea
                            ref={(el) => {
                              if (el) inlineInputRef.current = el;
                            }}
                            rows={3}
                            value={behindActiveAnn.comment || ''}
                            onChange={(e) => {
                              const v = e.target.value;
                              updateStateLive((prev) => ({
                                ...prev,
                                annotations: prev.annotations.map((x) =>
                                  x.id === behindActiveAnn.id ? { ...x, comment: v } : x
                                ),
                              }));
                            }}
                            autoFocus
                            className="w-full bg-transparent outline-none resize-none text-xs"
                          />
                        ) : (
                          <input
                            ref={(el) => {
                              if (el) inlineInputRef.current = el;
                            }}
                            type="text"
                            value={
                              behindActiveAnn.kind === 'stamp'
                                ? behindActiveAnn.comment || ''
                                : behindActiveAnn.fieldDefault || ''
                            }
                            onChange={(e) => {
                              const v = e.target.value;
                              updateStateLive((prev) => ({
                                ...prev,
                                annotations: prev.annotations.map((x) =>
                                  x.id === behindActiveAnn.id
                                    ? behindActiveAnn.kind === 'stamp'
                                      ? { ...x, comment: v }
                                      : { ...x, fieldDefault: v }
                                    : x
                                ),
                              }));
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitInlineEdit(false);
                              }
                            }}
                            autoFocus
                            className="w-full bg-transparent outline-none text-xs font-semibold"
                          />
                        )}
                        <div className="absolute -top-8 left-0 flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-[#142B4A] text-white text-[10px] font-semibold shadow-xl whitespace-nowrap z-50">
                          <button
                            type="button"
                            onClick={() => commitInlineEdit(behindActiveAnn.kind === 'sticky')}
                            className="px-2 py-0.5 rounded bg-emerald-600 text-white flex items-center gap-0.5"
                          >
                            <Check className="w-3 h-3" />
                            <span>{language === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  }
                  return nodes;
                })()}

                {/* Live drawing, snap guides, eraser cursor & marquee box SVG layer */}
                <svg
                  style={{ zIndex: 5000 }}
                  className="pointer-events-none absolute inset-0 w-full h-full"
                  viewBox={`0 0 ${pageSize.width} ${pageSize.height}`}
                >
                  {liveFreehand.length >= 1 && (
                    <path
                      d={buildSmoothSvgPath(liveFreehand)}
                      fill="none"
                      stroke={activeColor}
                      strokeWidth={strokeWidth}
                      strokeOpacity={penOpacity}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {liveBox && activeTool === 'arrow' && (
                    <g>
                      <line
                        x1={liveBox.x}
                        y1={liveBox.y}
                        x2={liveBox.x + liveBox.w}
                        y2={liveBox.y + liveBox.h}
                        stroke={activeColor}
                        strokeWidth={strokeWidth}
                        strokeDasharray={lineStyle === 'dashed' ? '6 4' : undefined}
                        strokeLinecap="round"
                      />
                      {Math.hypot(liveBox.w, liveBox.h) > 6 && (() => {
                        const sx = liveBox.x;
                        const sy = liveBox.y;
                        const ex = liveBox.x + liveBox.w;
                        const ey = liveBox.y + liveBox.h;
                        const ang = Math.atan2(liveBox.h, liveBox.w);
                        const revAng = ang + Math.PI;
                        const hl = Math.max(9, strokeWidth * 3.4);
                        return (
                          <>
                            {arrowStyle !== 'line' && (
                              <path
                                d={`M ${ex - hl * Math.cos(ang - Math.PI / 6)} ${ey - hl * Math.sin(ang - Math.PI / 6)} L ${ex} ${ey} L ${ex - hl * Math.cos(ang + Math.PI / 6)} ${ey - hl * Math.sin(ang + Math.PI / 6)}`}
                                fill="none"
                                stroke={activeColor}
                                strokeWidth={strokeWidth}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            )}
                            {arrowStyle === 'double' && (
                              <path
                                d={`M ${sx - hl * Math.cos(revAng - Math.PI / 6)} ${sy - hl * Math.sin(revAng - Math.PI / 6)} L ${sx} ${sy} L ${sx - hl * Math.cos(revAng + Math.PI / 6)} ${sy - hl * Math.sin(revAng + Math.PI / 6)}`}
                                fill="none"
                                stroke={activeColor}
                                strokeWidth={strokeWidth}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            )}
                          </>
                        );
                      })()}
                    </g>
                  )}

                  {liveBox && activeTool === 'highlight' && (
                    <rect
                      x={liveBox.x}
                      y={liveBox.y}
                      width={Math.abs(liveBox.w)}
                      height={Math.max(12, Math.abs(liveBox.h))}
                      fill={activeColor}
                      fillOpacity={highlightOpacity}
                      stroke={activeColor}
                      strokeWidth={1}
                      strokeDasharray="3 2"
                    />
                  )}

                  {liveBox && activeTool === 'whiteout' && (
                    <rect
                      x={liveBox.x}
                      y={liveBox.y}
                      width={Math.abs(liveBox.w)}
                      height={Math.max(10, Math.abs(liveBox.h))}
                      fill={whiteoutColor}
                      stroke="#94A3B8"
                      strokeWidth={1}
                      strokeDasharray="3 2"
                    />
                  )}

                  {liveBox && activeTool === 'redact' && (
                    <rect
                      x={liveBox.x}
                      y={liveBox.y}
                      width={Math.abs(liveBox.w)}
                      height={Math.max(10, Math.abs(liveBox.h))}
                      fill="#000000"
                      fillOpacity={0.85}
                      stroke="#EF4444"
                      strokeWidth={1.2}
                      strokeDasharray="4 2"
                    />
                  )}

                  {liveBox && activeTool === 'underline' && (
                    <line
                      x1={liveBox.x}
                      y1={liveBox.y + liveBox.h}
                      x2={liveBox.x + liveBox.w}
                      y2={liveBox.y + liveBox.h}
                      stroke={activeColor}
                      strokeWidth={strokeWidth}
                      strokeLinecap="round"
                    />
                  )}

                  {liveBox && activeTool === 'strike' && (
                    <line
                      x1={liveBox.x}
                      y1={liveBox.y + liveBox.h / 2}
                      x2={liveBox.x + liveBox.w}
                      y2={liveBox.y + liveBox.h / 2}
                      stroke={activeColor}
                      strokeWidth={strokeWidth}
                      strokeLinecap="round"
                    />
                  )}

                  {liveBox && activeTool === 'circle' && (
                    <ellipse
                      cx={liveBox.x + Math.abs(liveBox.w) / 2}
                      cy={liveBox.y + Math.abs(liveBox.h) / 2}
                      rx={Math.max(1, Math.abs(liveBox.w) / 2)}
                      ry={Math.max(1, Math.abs(liveBox.h) / 2)}
                      fill={shapeFilled ? activeColor : 'none'}
                      fillOpacity={shapeFilled ? 0.18 : 0}
                      stroke={activeColor}
                      strokeWidth={strokeWidth}
                      strokeDasharray={lineStyle === 'dashed' ? '6 4' : undefined}
                    />
                  )}

                  {liveBox && activeTool === 'rect' && (
                    <rect
                      x={liveBox.x}
                      y={liveBox.y}
                      width={Math.abs(liveBox.w)}
                      height={Math.abs(liveBox.h)}
                      fill={shapeFilled ? activeColor : 'none'}
                      fillOpacity={shapeFilled ? 0.18 : 0}
                      stroke={activeColor}
                      strokeWidth={strokeWidth}
                      strokeDasharray={lineStyle === 'dashed' ? '6 4' : undefined}
                    />
                  )}

                  {liveBox && activeTool === 'editText' && (
                    <rect
                      x={liveBox.x}
                      y={liveBox.y}
                      width={Math.abs(liveBox.w)}
                      height={Math.abs(liveBox.h)}
                      fill="rgba(37,99,235,0.12)"
                      stroke="#2563EB"
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                    />
                  )}

                  {liveBox && activeTool === 'formField' && (
                    <rect
                      x={liveBox.x}
                      y={liveBox.y}
                      width={Math.max(16, Math.abs(liveBox.w))}
                      height={Math.max(16, Math.abs(liveBox.h))}
                      fill="rgba(79,70,229,0.15)"
                      stroke="#4F46E5"
                      strokeWidth={1.5}
                      strokeDasharray="4 2"
                    />
                  )}

                  {marqueeBox && (
                    <rect
                      x={marqueeBox.x}
                      y={marqueeBox.y}
                      width={marqueeBox.w}
                      height={marqueeBox.h}
                      fill="rgba(37,99,235,0.12)"
                      stroke="#2563EB"
                      strokeWidth={1.4}
                      strokeDasharray="4 3"
                    />
                  )}

                  {activeTool === 'eraser' && eraserCursor && (
                    <circle
                      cx={eraserCursor.x}
                      cy={eraserCursor.y}
                      r={eraserRadius}
                      fill="rgba(244,63,94,0.12)"
                      stroke="#E11D48"
                      strokeWidth={1.2}
                      strokeDasharray="3 2"
                    />
                  )}

                  {snapGuides?.x !== undefined && (
                    <line
                      x1={snapGuides.x}
                      y1={0}
                      x2={snapGuides.x}
                      y2={pageSize.height}
                      stroke="#2563EB"
                      strokeWidth={1.2}
                      strokeDasharray="5 3"
                    />
                  )}
                  {snapGuides?.y !== undefined && (
                    <line
                      x1={0}
                      y1={snapGuides.y}
                      x2={pageSize.width}
                      y2={snapGuides.y}
                      stroke="#2563EB"
                      strokeWidth={1.2}
                      strokeDasharray="5 3"
                    />
                  )}
                </svg>

                {/* Live Angle & Length Readout Badge when drawing arrow */}
                {(liveBox && activeTool === 'arrow' && Math.hypot(liveBox.w, liveBox.h) > 6) && (
                  <div
                    style={{
                      left: Math.min(pageSize.width - 95, Math.max(8, liveBox.x + liveBox.w)) * scale,
                      top: Math.max(6, (liveBox.y + liveBox.h) * scale - 28),
                      zIndex: 5010,
                    }}
                    className="pointer-events-none absolute px-2 py-0.5 rounded-full bg-slate-900/90 text-white font-mono-nums text-[10px] shadow"
                  >
                    {Math.round((Math.atan2(liveBox.h, liveBox.w) * 180) / Math.PI)}° · {Math.round(Math.hypot(liveBox.w, liveBox.h))}pt
                  </div>
                )}

                {/* Live Image Resize & Position HUD */}
                {resizingImage && selectedImg && (
                  <div
                    style={{
                      left: Math.min(pageSize.width - 110, Math.max(6, selectedImg.x)) * scale,
                      top: Math.max(6, selectedImg.y * scale - 26),
                      zIndex: 5010,
                    }}
                    className="pointer-events-none absolute px-2 py-0.5 rounded-full bg-[#142B4A]/95 text-white font-mono-nums text-[10px] shadow"
                  >
                    {Math.round(selectedImg.width)} × {Math.round(selectedImg.height)} pt
                  </div>
                )}
                {draggingItem?.kind === 'image' && selectedImg && pointerMovedRef.current && (
                  <div
                    style={{
                      left: Math.min(pageSize.width - 100, Math.max(6, selectedImg.x)) * scale,
                      top: Math.max(6, selectedImg.y * scale - 26),
                      zIndex: 5010,
                    }}
                    className="pointer-events-none absolute px-2 py-0.5 rounded-full bg-[#142B4A]/95 text-white font-mono-nums text-[10px] shadow"
                  >
                    {Math.round(selectedImg.x)}, {Math.round(selectedImg.y)} pt
                  </div>
                )}

                {/* Interactive hitboxes for drawn vector annotations + 4-corner/endpoint resize handles */}
                {!lockExistingElements &&
                  activeTool !== 'pan' &&
                  unifiedPageItems
                    .filter(
                      (u): u is UnifiedOverlayItem & { kind: 'annotation' } =>
                        u.kind === 'annotation' &&
                        u.item.visible !== false &&
                        !u.item.locked &&
                        u.item.kind !== 'sticky' &&
                        u.item.kind !== 'stamp' &&
                        u.item.kind !== 'signature' &&
                        u.item.kind !== 'formField'
                    )
                    .map((entry) => {
                      const ann = entry.item;
                      const isSel = isElementSelected('annotation', ann.id);
                      const isSingleSel = selectedElement?.kind === 'annotation' && selectedElement.id === ann.id;
                      const isBehind = entry.behind;
                      const frontIdx = visibleFrontPageItems.indexOf(entry);
                      const hitZ = isBehind
                        ? isSel
                          ? 25
                          : 5
                        : 100 + Math.max(0, frontIdx) * 4 + 1;

                      let bx = ann.x;
                      let by = ann.y;
                      let bw = Math.max(20, Math.abs(ann.width));
                      let bh = Math.max(16, Math.abs(ann.height));
                      if (ann.kind === 'arrow') {
                        bx = Math.min(ann.x, ann.x + ann.width) - 6;
                        by = Math.min(ann.y, ann.y + ann.height) - 6;
                        bw = Math.max(20, Math.abs(ann.width) + 12);
                        bh = Math.max(20, Math.abs(ann.height) + 12);
                      } else if (ann.kind === 'freehand' && ann.points && ann.points.length > 0) {
                        const xs = ann.points.map((p) => p.x);
                        const ys = ann.points.map((p) => p.y);
                        bx = Math.min(...xs) - 6;
                        by = Math.min(...ys) - 6;
                        bw = Math.max(20, Math.max(...xs) - Math.min(...xs) + 12);
                        bh = Math.max(20, Math.max(...ys) - Math.min(...ys) + 12);
                      }
                      const isBoxResizable =
                        ann.kind === 'rect' ||
                        ann.kind === 'circle' ||
                        ann.kind === 'highlight' ||
                        ann.kind === 'whiteout' ||
                        ann.kind === 'redact';
                      const isLineResizable =
                        ann.kind === 'arrow' || ann.kind === 'underline' || ann.kind === 'strikethrough';

                      return (
                        <div
                          key={`hit_${ann.id}`}
                          onPointerDown={(e) =>
                            startElementPointerDown(e, 'annotation', ann.id, ann.x, ann.y, {
                              origPoints: ann.points ? ann.points.map((p) => ({ ...p })) : undefined,
                            })
                          }
                          style={{
                            left: bx * scale,
                            top: by * scale,
                            width: bw * scale,
                            height: bh * scale,
                            touchAction: 'none',
                            pointerEvents:
                              lockExistingElements || isPlacementTool || eyedropperActive || ann.locked
                                ? 'none'
                                : 'auto',
                            zIndex: hitZ,
                          }}
                          className={`absolute cursor-move ${
                            isSel
                              ? `ring-2 ${isBehind ? 'ring-dashed' : ''} ring-[#2563EB] rounded bg-[#2563EB]/5`
                              : ''
                          }`}
                        >
                          {isSel && isBehind && (
                            <span className="pointer-events-none absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-slate-900/90 text-white text-[9px] font-bold whitespace-nowrap shadow">
                              {t.editor.layerBehindBadge}
                            </span>
                          )}
                          {isSingleSel && (
                            <button
                              type="button"
                              style={{ touchAction: 'none' }}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                commitState((prev) => ({
                                  ...prev,
                                  annotations: prev.annotations.filter((x) => x.id !== ann.id),
                                }));
                                setSelectedElements([]);
                              }}
                              aria-label="Delete shape"
                              className="absolute -top-3 -right-3 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-md z-30"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {isSingleSel &&
                            isBoxResizable &&
                            (['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                              const posClass =
                                corner === 'nw'
                                  ? '-top-2.5 -left-2.5 cursor-nwse-resize'
                                  : corner === 'ne'
                                  ? '-top-2.5 -right-2.5 cursor-nesw-resize'
                                  : corner === 'sw'
                                  ? '-bottom-2.5 -left-2.5 cursor-nesw-resize'
                                  : '-bottom-2.5 -right-2.5 cursor-nwse-resize';
                              return (
                                <div
                                  key={corner}
                                  style={{ touchAction: 'none' }}
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    pointerMovedRef.current = false;
                                    beginTransaction('Resize annotation');
                                    tryCapturePointer(overlayRef.current, e.pointerId);
                                    setResizingAnnotation({
                                      id: ann.id,
                                      handle: corner,
                                      startClientX: e.clientX,
                                      startClientY: e.clientY,
                                      origX: ann.x,
                                      origY: ann.y,
                                      origW: ann.width,
                                      origH: ann.height,
                                    });
                                  }}
                                  title="Drag to resize"
                                  className={`absolute ${posClass} w-5 h-5 rounded-full bg-white border-2 border-[#2563EB] shadow-md z-30`}
                                />
                              );
                            })}

                          {isSingleSel && isLineResizable && (
                            <>
                              <div
                                style={{
                                  touchAction: 'none',
                                  left:
                                    ann.kind === 'arrow'
                                      ? (ann.x - bx) * scale - 10
                                      : -10,
                                  top:
                                    ann.kind === 'arrow'
                                      ? (ann.y - by) * scale - 10
                                      : (bh * scale) / 2 - 10,
                                }}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  pointerMovedRef.current = false;
                                  beginTransaction('Resize annotation');
                                  tryCapturePointer(overlayRef.current, e.pointerId);
                                  setResizingAnnotation({
                                    id: ann.id,
                                    handle: 'start',
                                    startClientX: e.clientX,
                                    startClientY: e.clientY,
                                    origX: ann.x,
                                    origY: ann.y,
                                    origW: ann.width,
                                    origH: ann.height,
                                  });
                                }}
                                className="absolute w-5 h-5 rounded-full bg-white border-2 border-[#2563EB] shadow cursor-grab z-30"
                              />
                              <div
                                style={{
                                  touchAction: 'none',
                                  left:
                                    ann.kind === 'arrow'
                                      ? (ann.x + ann.width - bx) * scale - 10
                                      : bw * scale - 10,
                                  top:
                                    ann.kind === 'arrow'
                                      ? (ann.y + ann.height - by) * scale - 10
                                      : (bh * scale) / 2 - 10,
                                }}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  pointerMovedRef.current = false;
                                  beginTransaction('Resize annotation');
                                  tryCapturePointer(overlayRef.current, e.pointerId);
                                  setResizingAnnotation({
                                    id: ann.id,
                                    handle: 'end',
                                    startClientX: e.clientX,
                                    startClientY: e.clientY,
                                    origX: ann.x,
                                    origY: ann.y,
                                    origW: ann.width,
                                    origH: ann.height,
                                  });
                                }}
                                className="absolute w-5 h-5 rounded-full bg-white border-2 border-[#2563EB] shadow cursor-grab z-30"
                              />
                              {ann.kind === 'arrow' && (
                                <div className="pointer-events-none -bottom-6 left-1/2 -translate-x-1/2 absolute px-1.5 py-0.5 rounded bg-slate-900/85 text-white font-mono-nums text-[9px] whitespace-nowrap">
                                  {Math.round((Math.atan2(ann.height, ann.width) * 180) / Math.PI)}° · {Math.round(Math.hypot(ann.width, ann.height))}pt
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
              </div>
            </div>
          </div>
        </div>
      </div>

        {/* Right Column: Properties Inspector (Text | Objects + Page Objects) */}
        {showPropertiesPanel && (
          <aside
            className={`${
              isDesktopMode
                ? 'w-[272px] shrink-0 relative border-l'
                : 'fixed right-0 top-[calc(var(--pm-desktop-top,0px)+40px)] bottom-[var(--pm-desktop-bottom,0px)] w-[280px] z-40 shadow-2xl border-l'
            } flex flex-col bg-[#F1F5F9] dark:bg-[#141A24] border-slate-300 dark:border-[#242C3D] text-xs`}
          >
            {/* Header */}
            <div className="h-[34px] px-3 flex items-center justify-between border-b border-slate-300/80 dark:border-[#242C3D] shrink-0">
              <span className="text-[12px] font-semibold text-slate-800 dark:text-slate-100">
                {language === 'bn' ? 'প্রোপার্টিজ' : 'Properties'}
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings?.({ panelDockSide: panelDockSide === 'left' ? 'right' : 'left' })
                  }
                  title={language === 'bn' ? 'ডক পজিশন' : 'Toggle Dock Pin'}
                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400"
                >
                  <Pin className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowPropertiesPanel(false)}
                  aria-label="Close properties panel"
                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Text | Objects Sub-Tabs */}
            <div className="grid grid-cols-2 border-b border-slate-300/80 dark:border-[#242C3D] shrink-0 bg-slate-100/80 dark:bg-[#121722]">
              {(['text', 'objects'] as const).map((tabKey) => {
                const active = propertiesTab === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setPropertiesTab(tabKey)}
                    className={`h-8 text-[11px] font-semibold border-b-2 transition-colors ${
                      active
                        ? 'border-[#4F46E5] text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-[#192030]'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {tabKey === 'text'
                      ? language === 'bn'
                        ? 'টেক্সট'
                        : 'Text'
                      : language === 'bn'
                      ? 'অবজেক্ট'
                      : 'Objects'}
                  </button>
                );
              })}
            </div>

            {/* Active Properties Controls */}
            <div className="p-3 space-y-3 overflow-y-auto flex-1">
              {propertiesTab === 'text' ? (
                (() => {
                  const isEditingRunTarget = Boolean(editingRun);
                  const isRepTarget = !isEditingRunTarget && Boolean(selectedRep);
                  const isTextBoxTarget = !isEditingRunTarget && !isRepTarget && Boolean(selectedTextBox);
                  const isLiveInlineBox = Boolean(
                    selectedTextBox &&
                      inlineEditTarget?.kind === 'textBox' &&
                      inlineEditTarget.id === selectedTextBox.id
                  );

                  const applyTextBoxUpdate = (updater: (tb: AddedTextBox) => AddedTextBox) => {
                    if (!selectedTextBox) return;
                    const fn = isLiveInlineBox ? updateStateLive : commitState;
                    fn((prev) => ({
                      ...prev,
                      addedTexts: prev.addedTexts.map((tb) =>
                        tb.id === selectedTextBox.id ? updater(tb) : tb
                      ),
                    }));
                  };

                  const applyRepUpdate = (updater: (r: TextReplacementEdit) => TextReplacementEdit) => {
                    if (!selectedRep) return;
                    commitState((prev) => ({
                      ...prev,
                      replacements: prev.replacements.map((r) =>
                        r.id === selectedRep.id ? updater(r) : r
                      ),
                    }));
                  };

                  const curFontFamily: PdfFontFamily = isEditingRunTarget
                    ? runDraft.fontFamily
                    : isRepTarget
                    ? selectedRep!.fontFamily
                    : isTextBoxTarget
                    ? selectedTextBox!.fontFamily
                    : newBoxDraft.fontFamily;
                  const curFontSize = isEditingRunTarget
                    ? runDraft.fontSize
                    : isRepTarget
                    ? selectedRep!.fontSize
                    : isTextBoxTarget
                    ? selectedTextBox!.fontSize
                    : newBoxDraft.fontSize;
                  const curBold = isEditingRunTarget
                    ? runDraft.bold
                    : isRepTarget
                    ? Boolean(selectedRep!.bold)
                    : isTextBoxTarget
                    ? selectedTextBox!.bold
                    : newBoxDraft.bold;
                  const curItalic = isEditingRunTarget
                    ? runDraft.italic
                    : isRepTarget
                    ? Boolean(selectedRep!.italic)
                    : isTextBoxTarget
                    ? selectedTextBox!.italic
                    : newBoxDraft.italic;
                  const curUnderline = isEditingRunTarget
                    ? runDraft.underline
                    : isRepTarget
                    ? Boolean(selectedRep!.underline)
                    : isTextBoxTarget
                    ? selectedTextBox!.underline
                    : newBoxDraft.underline;
                  const curColor = isEditingRunTarget
                    ? runDraft.color
                    : isRepTarget
                    ? selectedRep!.color
                    : isTextBoxTarget
                    ? selectedTextBox!.color
                    : newBoxDraft.color;
                  const curAlign = isEditingRunTarget
                    ? runDraft.align
                    : isRepTarget
                    ? selectedRep!.align
                    : isTextBoxTarget
                    ? selectedTextBox!.align
                    : newBoxDraft.align;
                  const curSpacing = isEditingRunTarget
                    ? runDraft.letterSpacing
                    : isRepTarget
                    ? selectedRep!.letterSpacing || 0
                    : isTextBoxTarget
                    ? selectedTextBox!.letterSpacing
                    : newBoxDraft.letterSpacing;

                  return (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-1 px-2 py-1 rounded bg-slate-200/70 dark:bg-[#192030] border border-slate-300/70 dark:border-[#2C3546]">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#4F46E5] dark:text-indigo-300">
                          {isEditingRunTarget
                            ? language === 'bn'
                              ? 'PDF টেক্সট এডিট'
                              : 'PDF Text Line'
                            : isRepTarget
                            ? language === 'bn'
                              ? 'পরিবর্তিত টেক্সট'
                              : 'Edited PDF Text'
                            : isTextBoxTarget
                            ? language === 'bn'
                              ? 'টেক্সট বক্স'
                              : 'Text Box'
                            : language === 'bn'
                            ? 'ডিফল্ট টেক্সট স্টাইল'
                            : 'New Text Style'}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setCopiedTextFormat({
                                fontSize: curFontSize,
                                fontFamily: curFontFamily,
                                color: curColor,
                                bold: curBold,
                                italic: curItalic,
                                underline: curUnderline,
                                align: curAlign,
                              });
                              setFormatPainterActive(true);
                              flashStatus(language === 'bn' ? 'স্টাইল কপি হয়েছে' : 'Style copied', 1600);
                            }}
                            className="px-1.5 py-0.5 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] text-[10px] font-semibold"
                            title="Copy Style"
                          >
                            {language === 'bn' ? 'কপি' : 'Copy'}
                          </button>
                          {copiedTextFormat && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingRunTarget) {
                                  setRunDraft((d) => ({ ...d, ...copiedTextFormat }));
                                } else if (isRepTarget) {
                                  applyRepUpdate((r) => ({ ...r, ...copiedTextFormat }));
                                } else if (isTextBoxTarget) {
                                  applyTextBoxUpdate((tb) => ({ ...tb, ...copiedTextFormat }));
                                } else {
                                  setNewBoxDraft((d) => ({ ...d, ...copiedTextFormat }));
                                }
                              }}
                              className="px-1.5 py-0.5 rounded bg-[#4F46E5] text-white text-[10px] font-semibold"
                            >
                              {language === 'bn' ? 'পেস্ট' : 'Paste'}
                            </button>
                          )}
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                          {language === 'bn' ? 'ফন্ট ও আকার' : 'Font & Size'}
                        </div>
                        <div className="flex items-center gap-1">
                          <select
                            value={curFontFamily}
                            onChange={(e) => {
                              const ff = e.target.value as PdfFontFamily;
                              lastBoxPrefsRef.current.fontFamily = ff;
                              if (isEditingRunTarget) setRunDraft((d) => ({ ...d, fontFamily: ff }));
                              else if (isRepTarget) applyRepUpdate((r) => ({ ...r, fontFamily: ff }));
                              else if (isTextBoxTarget) applyTextBoxUpdate((tb) => ({ ...tb, fontFamily: ff }));
                              else setNewBoxDraft((d) => ({ ...d, fontFamily: ff }));
                            }}
                            className="flex-1 min-w-0 h-7 px-1.5 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] text-[11px] text-slate-800 dark:text-slate-100"
                          >
                            {OFFICIAL_FONT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const nextFs = Math.max(6, curFontSize - 1);
                              lastBoxPrefsRef.current.fontSize = nextFs;
                              if (isEditingRunTarget) setRunDraft((d) => ({ ...d, fontSize: nextFs }));
                              else if (isRepTarget) applyRepUpdate((r) => ({ ...r, fontSize: nextFs }));
                              else if (isTextBoxTarget) applyTextBoxUpdate((tb) => ({ ...tb, fontSize: nextFs }));
                              else setNewBoxDraft((d) => ({ ...d, fontSize: nextFs }));
                            }}
                            className="w-6 h-7 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] text-[10px] font-bold"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min={6}
                            max={72}
                            value={curFontSize}
                            onChange={(e) => {
                              const fs = Math.max(6, Math.min(72, Number(e.target.value) || 12));
                              lastBoxPrefsRef.current.fontSize = fs;
                              if (isEditingRunTarget) setRunDraft((d) => ({ ...d, fontSize: fs }));
                              else if (isRepTarget) applyRepUpdate((r) => ({ ...r, fontSize: fs }));
                              else if (isTextBoxTarget) applyTextBoxUpdate((tb) => ({ ...tb, fontSize: fs }));
                              else setNewBoxDraft((d) => ({ ...d, fontSize: fs }));
                            }}
                            className="w-11 h-7 px-1 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] text-[11px] font-mono-nums text-center text-slate-800 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const nextFs = Math.min(72, curFontSize + 1);
                              lastBoxPrefsRef.current.fontSize = nextFs;
                              if (isEditingRunTarget) setRunDraft((d) => ({ ...d, fontSize: nextFs }));
                              else if (isRepTarget) applyRepUpdate((r) => ({ ...r, fontSize: nextFs }));
                              else if (isTextBoxTarget) applyTextBoxUpdate((tb) => ({ ...tb, fontSize: nextFs }));
                              else setNewBoxDraft((d) => ({ ...d, fontSize: nextFs }));
                            }}
                            className="w-6 h-7 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] text-[10px] font-bold"
                          >
                            +
                          </button>
                        </div>

                        <div className="grid grid-cols-5 gap-1 mt-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingRunTarget) setRunDraft((d) => ({ ...d, bold: !d.bold }));
                              else if (isRepTarget) applyRepUpdate((r) => ({ ...r, bold: !r.bold }));
                              else if (isTextBoxTarget) applyTextBoxUpdate((tb) => ({ ...tb, bold: !tb.bold }));
                              else setNewBoxDraft((d) => ({ ...d, bold: !d.bold }));
                            }}
                            className={`h-7 rounded border flex items-center justify-center ${
                              curBold
                                ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                            }`}
                            title="Bold"
                          >
                            <Bold className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingRunTarget) setRunDraft((d) => ({ ...d, italic: !d.italic }));
                              else if (isRepTarget) applyRepUpdate((r) => ({ ...r, italic: !r.italic }));
                              else if (isTextBoxTarget) applyTextBoxUpdate((tb) => ({ ...tb, italic: !tb.italic }));
                              else setNewBoxDraft((d) => ({ ...d, italic: !d.italic }));
                            }}
                            className={`h-7 rounded border flex items-center justify-center ${
                              curItalic
                                ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                            }`}
                            title="Italic"
                          >
                            <Italic className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingRunTarget) setRunDraft((d) => ({ ...d, underline: !d.underline }));
                              else if (isRepTarget) applyRepUpdate((r) => ({ ...r, underline: !r.underline }));
                              else if (isTextBoxTarget)
                                applyTextBoxUpdate((tb) => ({ ...tb, underline: !tb.underline }));
                              else setNewBoxDraft((d) => ({ ...d, underline: !d.underline }));
                            }}
                            className={`h-7 rounded border flex items-center justify-center ${
                              curUnderline
                                ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                            }`}
                            title="Underline"
                          >
                            <Underline className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveTool('strike')}
                            className={`h-7 rounded border flex items-center justify-center ${
                              activeTool === 'strike'
                                ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                            }`}
                            title="Strikethrough Tool"
                          >
                            <Strikethrough className="w-3.5 h-3.5" />
                          </button>
                          <label
                            title={language === 'bn' ? 'টেক্সটের রঙ' : 'Text Color'}
                            className="h-7 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] flex items-center justify-center cursor-pointer px-1"
                          >
                            <input
                              type="color"
                              value={curColor}
                              onChange={(e) => {
                                const c = e.target.value;
                                setActiveColor(c);
                                if (isEditingRunTarget) setRunDraft((d) => ({ ...d, color: c }));
                                else if (isRepTarget) applyRepUpdate((r) => ({ ...r, color: c }));
                                else if (isTextBoxTarget) applyTextBoxUpdate((tb) => ({ ...tb, color: c }));
                                else setNewBoxDraft((d) => ({ ...d, color: c }));
                              }}
                              className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
                            />
                          </label>
                        </div>

                        <div className="flex items-center gap-1.5 mt-1.5">
                          {(['#0F172A', '#142B4A', '#2563EB', '#DC2626', '#16A34A'] as const).map((tc) => (
                            <button
                              key={`prop_tclr_${tc}`}
                              type="button"
                              onClick={() => {
                                setActiveColor(tc);
                                if (isEditingRunTarget) setRunDraft((d) => ({ ...d, color: tc }));
                                else if (isRepTarget) applyRepUpdate((r) => ({ ...r, color: tc }));
                                else if (isTextBoxTarget) applyTextBoxUpdate((tb) => ({ ...tb, color: tc }));
                                else setNewBoxDraft((d) => ({ ...d, color: tc }));
                              }}
                              style={{ backgroundColor: tc }}
                              className={`w-4 h-4 rounded-full border ${
                                curColor.toUpperCase() === tc
                                  ? 'border-slate-900 dark:border-white scale-115'
                                  : 'border-transparent'
                              }`}
                              aria-label={`Text color ${tc}`}
                            />
                          ))}
                        </div>
                      </div>

                      {/* Background Fill / Mask / Border / Rotate */}
                      {isEditingRunTarget || isRepTarget ? (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {t.editor.bgColor}
                          </div>
                          <div className="flex items-center gap-1">
                            <input
                              type="color"
                              value={isEditingRunTarget ? runDraft.backgroundColor : selectedRep!.backgroundColor || '#FFFFFF'}
                              onChange={(e) => {
                                const bg = e.target.value;
                                if (isEditingRunTarget) setRunDraft((d) => ({ ...d, backgroundColor: bg }));
                                else applyRepUpdate((r) => ({ ...r, backgroundColor: bg }));
                              }}
                              className="w-7 h-7 rounded border border-slate-300 dark:border-[#2C3546] bg-transparent p-0 cursor-pointer shrink-0"
                            />
                            {isEditingRunTarget && (
                              <button
                                type="button"
                                onClick={() =>
                                  editingRun &&
                                  setRunDraft((d) => ({ ...d, backgroundColor: sampleCanvasBgHex(editingRun) }))
                                }
                                className="flex-1 h-7 px-1.5 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] text-[10px] font-semibold truncate"
                              >
                                {t.editor.autoSampleBg}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingRunTarget) setRunDraft((d) => ({ ...d, backgroundColor: '#FFFFFF' }));
                                else applyRepUpdate((r) => ({ ...r, backgroundColor: '#FFFFFF' }));
                              }}
                              className="h-7 px-2 rounded bg-white text-slate-800 border border-slate-300 text-[10px] font-semibold"
                            >
                              #FFF
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingRunTarget) setRunDraft((d) => ({ ...d, backgroundColor: '#FEF9C3' }));
                                else applyRepUpdate((r) => ({ ...r, backgroundColor: '#FEF9C3' }));
                              }}
                              className="h-7 px-2 rounded bg-[#FEF9C3] text-slate-800 border border-slate-300 text-[10px] font-semibold"
                            >
                              #FEF
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {language === 'bn' ? 'পটভূমি / বর্ডার' : 'Fill & Box'}
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <select
                              value={selectedTextBox?.backgroundColor || newBoxDraft.backgroundColor}
                              onChange={(e) => {
                                const bg = e.target.value;
                                if (selectedTextBox) applyTextBoxUpdate((tb) => ({ ...tb, backgroundColor: bg }));
                                else setNewBoxDraft((d) => ({ ...d, backgroundColor: bg }));
                              }}
                              className="h-7 px-2 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] text-[11px]"
                            >
                              {TEXTBOX_BG_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.value === 'transparent' ? 'None' : `Solid (${opt.label})`}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => {
                                if (selectedTextBox) {
                                  if (isLiveInlineBox) commitInlineEdit(true);
                                  else openEditAddedTextBox(selectedTextBox);
                                } else {
                                  setActiveTool('addText');
                                }
                              }}
                              className="h-7 px-2 rounded bg-[#4F46E5] hover:bg-[#4338CA] text-white text-[11px] font-semibold flex items-center justify-center gap-1"
                            >
                              {isLiveInlineBox ? <Check className="w-3 h-3" /> : <Pencil className="w-3 h-3" />}
                              <span>
                                {isLiveInlineBox
                                  ? language === 'bn'
                                    ? 'সম্পন্ন'
                                    : 'Done'
                                  : selectedTextBox
                                  ? language === 'bn'
                                    ? 'এডিট'
                                    : 'Edit Inline'
                                  : language === 'bn'
                                  ? 'যুক্ত'
                                  : 'Place Box'}
                              </span>
                            </button>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (selectedTextBox) {
                                  applyTextBoxUpdate((tb) => ({
                                    ...tb,
                                    borderColor: tb.borderColor ? undefined : tb.color,
                                  }));
                                } else {
                                  setNewBoxDraft((d) => ({ ...d, border: !d.border }));
                                }
                              }}
                              className={`h-7 px-2 rounded border text-[10px] font-semibold ${
                                (selectedTextBox ? Boolean(selectedTextBox.borderColor) : newBoxDraft.border)
                                  ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                  : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                              }`}
                            >
                              {language === 'bn' ? 'বর্ডার' : 'Border'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (selectedTextBox) {
                                  applyTextBoxUpdate((tb) => ({
                                    ...tb,
                                    rotation: ((tb.rotation || 0) + 90) % 360,
                                  }));
                                } else {
                                  setNewBoxDraft((d) => ({ ...d, rotation: (d.rotation + 90) % 360 }));
                                }
                              }}
                              className="h-7 px-2 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] text-[10px] font-semibold flex items-center justify-center gap-1"
                            >
                              <RotateCw className="w-3 h-3" />{' '}
                              {selectedTextBox ? selectedTextBox.rotation || 0 : newBoxDraft.rotation}°
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Alignment & Letter Spacing */}
                      <div className="space-y-2">
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {language === 'bn' ? 'অ্যালাইনমেন্ট ও ফাঁক' : 'Alignment & Spacing'}
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {(['left', 'center', 'right'] as const).map((al) => {
                            const isAl = curAlign === al;
                            const Icon = al === 'left' ? AlignLeft : al === 'center' ? AlignCenter : AlignRight;
                            return (
                              <button
                                key={al}
                                type="button"
                                onClick={() => {
                                  if (isEditingRunTarget) setRunDraft((d) => ({ ...d, align: al }));
                                  else if (isRepTarget) applyRepUpdate((r) => ({ ...r, align: al }));
                                  else if (isTextBoxTarget) applyTextBoxUpdate((tb) => ({ ...tb, align: al }));
                                  else setNewBoxDraft((d) => ({ ...d, align: al }));
                                }}
                                className={`h-7 rounded border flex items-center justify-center ${
                                  isAl
                                    ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                    : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                              </button>
                            );
                          })}
                        </div>
                        <label className="block space-y-0.5">
                          <span className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                            <span>{language === 'bn' ? 'অক্ষরের ফাঁক' : 'Letter Spacing'}</span>
                            <span className="font-mono-nums">{curSpacing}px</span>
                          </span>
                          <input
                            type="range"
                            min={-1}
                            max={6}
                            step={0.5}
                            value={curSpacing}
                            onChange={(e) => {
                              const sp = Number(e.target.value);
                              if (isEditingRunTarget) setRunDraft((d) => ({ ...d, letterSpacing: sp }));
                              else if (isRepTarget) applyRepUpdate((r) => ({ ...r, letterSpacing: sp }));
                              else if (isTextBoxTarget)
                                applyTextBoxUpdate((tb) => ({ ...tb, letterSpacing: sp }));
                              else setNewBoxDraft((d) => ({ ...d, letterSpacing: sp }));
                            }}
                            className="w-full accent-[#4F46E5]"
                          />
                        </label>
                      </div>

                      {/* Nudge & Actions for active PDF Text Run */}
                      {isEditingRunTarget && (
                        <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-[#242C3D]">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                              {t.editor.nudgePosition}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setRunDraft((d) => ({ ...d, dx: d.dx - 2 }))}
                                className="w-6 h-6 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-bold"
                              >
                                ←
                              </button>
                              <button
                                type="button"
                                onClick={() => setRunDraft((d) => ({ ...d, dy: d.dy - 2 }))}
                                className="w-6 h-6 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-bold"
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                onClick={() => setRunDraft((d) => ({ ...d, dy: d.dy + 2 }))}
                                className="w-6 h-6 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-bold"
                              >
                                ↓
                              </button>
                              <button
                                type="button"
                                onClick={() => setRunDraft((d) => ({ ...d, dx: d.dx + 2 }))}
                                className="w-6 h-6 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-bold"
                              >
                                →
                              </button>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleApplyRunReplacement(false)}
                              className="h-7 rounded bg-emerald-600 text-white text-[10px] font-semibold"
                            >
                              {t.editor.replaceText}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplyRunReplacement(true)}
                              className="h-7 rounded bg-rose-600 text-white text-[10px] font-semibold"
                            >
                              {t.editor.deleteText}
                            </button>
                          </div>
                          {editingRun && replacedRunIds.has(editingRun.id) && (
                            <button
                              type="button"
                              onClick={handleRestoreRunOriginal}
                              className="w-full h-7 rounded border border-amber-400/60 bg-amber-500/15 text-amber-300 text-[10px] font-semibold"
                            >
                              {t.editor.restoreOriginal}
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={handleScanMissingTextOcr}
                          className="flex-1 h-7 px-2 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] text-[11px] font-medium flex items-center justify-center gap-1"
                        >
                          <ScanText className="w-3.5 h-3.5 text-[#4F46E5]" />
                          <span>{language === 'bn' ? 'পৃষ্ঠা OCR' : 'OCR Page'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowFindModal(true)}
                          className="flex-1 h-7 px-2 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] text-[11px] font-medium flex items-center justify-center gap-1"
                        >
                          <Search className="w-3.5 h-3.5 text-[#4F46E5]" />
                          <span>{language === 'bn' ? 'খুঁজুন' : 'Find'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="space-y-3">
                  {/* Palette & Stroke */}
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                      {language === 'bn' ? 'রঙ ও স্ট্রোক' : 'Color & Stroke'}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {PALETTE_COLORS.map((c) => (
                        <button
                          key={`prop_c_${c}`}
                          type="button"
                          onClick={() => {
                            setActiveColor(c);
                            if (selectedElements.length > 0) batchChangeColor(c);
                          }}
                          style={{ backgroundColor: c }}
                          className={`w-5 h-5 rounded-full border-2 ${
                            (selectedAnn?.color || activeColor).toLowerCase() === c.toLowerCase()
                              ? 'border-slate-900 dark:border-white scale-110'
                              : 'border-transparent'
                          }`}
                          aria-label={`Color ${c}`}
                        />
                      ))}
                      <input
                        type="color"
                        value={selectedAnn?.color || activeColor}
                        onChange={(e) => {
                          setActiveColor(e.target.value);
                          if (selectedElements.length > 0) batchChangeColor(e.target.value);
                        }}
                        className="w-6 h-6 rounded border border-slate-300 dark:border-[#2C3546] bg-transparent p-0 cursor-pointer"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 mt-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedAnn) {
                            commitState((prev) => ({
                              ...prev,
                              annotations: prev.annotations.map((an) =>
                                an.id === selectedAnn.id
                                  ? { ...an, strokeWidth: Math.max(1, (an.strokeWidth || 2.5) - 1) }
                                  : an
                              ),
                            }));
                          } else {
                            setStrokeWidth((w) => Math.max(1, w - 1));
                          }
                        }}
                        className="h-7 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-mono-nums text-[11px]"
                      >
                        - px
                      </button>
                      <div className="h-7 rounded border border-slate-200 dark:border-[#242C3D] flex items-center justify-center font-mono-nums text-[11px]">
                        {(selectedAnn?.strokeWidth ?? strokeWidth).toFixed(0)} pt
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedAnn) {
                            commitState((prev) => ({
                              ...prev,
                              annotations: prev.annotations.map((an) =>
                                an.id === selectedAnn.id
                                  ? { ...an, strokeWidth: Math.min(18, (an.strokeWidth || 2.5) + 1) }
                                  : an
                              ),
                            }));
                          } else {
                            setStrokeWidth((w) => Math.min(18, w + 1));
                          }
                        }}
                        className="h-7 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-mono-nums text-[11px]"
                      >
                        + px
                      </button>
                    </div>
                  </div>

                  {/* Selected Picture In-Place Inspector (replaces Image Adjust & Crop Dialogs) */}
                  {selectedImg && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-[#242C3D]">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-[#4F46E5] dark:text-indigo-300">
                          {t.editor.adjustImageTitle}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (croppingImageId === selectedImg.id) {
                              setCroppingImageId(null);
                              setCropDragHandle(null);
                            } else {
                              startInPlaceImageCrop(selectedImg);
                            }
                          }}
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1 ${
                            croppingImageId === selectedImg.id
                              ? 'bg-emerald-600 text-white'
                              : 'bg-[#4F46E5] text-white'
                          }`}
                        >
                          <Crop className="w-3 h-3" />
                          <span>{croppingImageId === selectedImg.id ? 'Cropping...' : 'Crop'}</span>
                        </button>
                      </div>

                      {croppingImageId === selectedImg.id && (
                        <div className="p-2 rounded bg-slate-200/70 dark:bg-[#0D1118] border border-[#4F46E5]/50 space-y-2">
                          <div className="flex flex-wrap gap-1">
                            {[
                              { id: 'free', label: 'Free', ratio: null },
                              { id: '1:1', label: '1:1', ratio: 1 },
                              { id: '3:4', label: '3:4', ratio: 3 / 4 },
                              { id: '4:3', label: '4:3', ratio: 4 / 3 },
                              { id: '16:9', label: '16:9', ratio: 16 / 9 },
                            ].map((preset) => (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => {
                                  if (!preset.ratio) {
                                    setCropInsets({ top: 0, right: 0, bottom: 0, left: 0 });
                                    return;
                                  }
                                  const curRatio = selectedImg.width / Math.max(1, selectedImg.height);
                                  if (curRatio > preset.ratio) {
                                    const keepW = preset.ratio / curRatio;
                                    const insetPct = Math.min(40, Math.max(0, Math.round(((1 - keepW) / 2) * 100)));
                                    setCropInsets({ top: 0, bottom: 0, left: insetPct, right: insetPct });
                                  } else {
                                    const keepH = curRatio / preset.ratio;
                                    const insetPct = Math.min(40, Math.max(0, Math.round(((1 - keepH) / 2) * 100)));
                                    setCropInsets({ left: 0, right: 0, top: insetPct, bottom: insetPct });
                                  }
                                }}
                                className="px-1.5 py-0.5 rounded bg-white dark:bg-[#192030] border border-slate-300 dark:border-[#2C3546] text-[10px] font-semibold"
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                            {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
                              <label key={side} className="block capitalize">
                                <span className="flex justify-between text-slate-500">
                                  <span>{side}</span>
                                  <span className="font-mono-nums">{cropInsets[side]}%</span>
                                </span>
                                <input
                                  type="range"
                                  min={0}
                                  max={45}
                                  value={cropInsets[side]}
                                  onChange={(e) =>
                                    setCropInsets((prev) => ({ ...prev, [side]: Number(e.target.value) }))
                                  }
                                  className="w-full accent-[#4F46E5]"
                                />
                              </label>
                            ))}
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              onClick={applyInPlaceImageCrop}
                              className="h-7 rounded bg-emerald-600 text-white text-[10px] font-semibold"
                            >
                              {t.editor.applyCrop}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCroppingImageId(null);
                                setCropDragHandle(null);
                              }}
                              className="h-7 rounded border border-slate-300 dark:border-[#2C3546] text-[10px] font-semibold"
                            >
                              {t.files.cancel}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-3 gap-1 items-end text-[10px]">
                        <label className="block">
                          <span className="text-slate-500">W (pt)</span>
                          <input
                            type="number"
                            min={20}
                            max={Math.round(pageSize.width)}
                            value={Math.round(selectedImg.width)}
                            onChange={(e) => {
                              const nextW = Math.max(20, Math.min(pageSize.width, Number(e.target.value) || 20));
                              const ratio = selectedImg.width / Math.max(1, selectedImg.height);
                              const nextH =
                                selectedImg.lockAspect !== false
                                  ? Math.max(20, Math.round(nextW / ratio))
                                  : selectedImg.height;
                              commitState((prev) => ({
                                ...prev,
                                addedImages: prev.addedImages.map((im) =>
                                  im.id === selectedImg.id ? { ...im, width: nextW, height: nextH } : im
                                ),
                              }));
                            }}
                            className="w-full h-7 px-1.5 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] font-mono-nums"
                          />
                        </label>
                        <label className="block">
                          <span className="text-slate-500">H (pt)</span>
                          <input
                            type="number"
                            min={20}
                            max={Math.round(pageSize.height)}
                            value={Math.round(selectedImg.height)}
                            onChange={(e) => {
                              const nextH = Math.max(20, Math.min(pageSize.height, Number(e.target.value) || 20));
                              const ratio = selectedImg.width / Math.max(1, selectedImg.height);
                              const nextW =
                                selectedImg.lockAspect !== false
                                  ? Math.max(20, Math.round(nextH * ratio))
                                  : selectedImg.width;
                              commitState((prev) => ({
                                ...prev,
                                addedImages: prev.addedImages.map((im) =>
                                  im.id === selectedImg.id ? { ...im, width: nextW, height: nextH } : im
                                ),
                              }));
                            }}
                            className="w-full h-7 px-1.5 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] font-mono-nums"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            commitState((prev) => ({
                              ...prev,
                              addedImages: prev.addedImages.map((im) =>
                                im.id === selectedImg.id ? { ...im, lockAspect: im.lockAspect === false } : im
                              ),
                            }))
                          }
                          className={`h-7 px-1.5 rounded border flex items-center justify-center gap-0.5 font-semibold ${
                            selectedImg.lockAspect !== false
                              ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                              : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                          }`}
                          title={selectedImg.lockAspect !== false ? t.editor.lockAspect : t.editor.freeAspect}
                        >
                          {selectedImg.lockAspect !== false ? (
                            <Lock className="w-3 h-3" />
                          ) : (
                            <Unlock className="w-3 h-3" />
                          )}
                          <span>Ratio</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1 text-[10px]">
                        <button
                          type="button"
                          onClick={() =>
                            commitState((prev) => ({
                              ...prev,
                              addedImages: prev.addedImages.map((im) =>
                                im.id === selectedImg.id
                                  ? { ...im, x: Math.max(0, Math.round((pageSize.width - im.width) / 2)) }
                                  : im
                              ),
                            }))
                          }
                          className="h-7 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-medium"
                        >
                          {t.editor.centerH}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            commitState((prev) => ({
                              ...prev,
                              addedImages: prev.addedImages.map((im) =>
                                im.id === selectedImg.id
                                  ? { ...im, y: Math.max(0, Math.round((pageSize.height - im.height) / 2)) }
                                  : im
                              ),
                            }))
                          }
                          className="h-7 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-medium"
                        >
                          {t.editor.centerV}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const targetW = Math.max(80, Math.round(pageSize.width - 48));
                            const targetH = Math.max(
                              24,
                              Math.round((targetW / Math.max(1, selectedImg.width)) * selectedImg.height)
                            );
                            commitState((prev) => ({
                              ...prev,
                              addedImages: prev.addedImages.map((im) =>
                                im.id === selectedImg.id ? { ...im, x: 24, width: targetW, height: targetH } : im
                              ),
                            }));
                          }}
                          className="h-7 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-medium"
                        >
                          {t.editor.fitPageWidth}
                        </button>
                      </div>

                      <label className="block text-[10px]">
                        <span className="flex justify-between text-slate-500">
                          <span>{t.editor.fineRotate}</span>
                          <span className="font-mono-nums">{selectedImg.rotation || 0}°</span>
                        </span>
                        <input
                          type="range"
                          min={-180}
                          max={180}
                          value={selectedImg.rotation > 180 ? selectedImg.rotation - 360 : selectedImg.rotation}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            commitState((prev) => ({
                              ...prev,
                              addedImages: prev.addedImages.map((im) =>
                                im.id === selectedImg.id ? { ...im, rotation: val } : im
                              ),
                            }));
                          }}
                          className="w-full accent-[#4F46E5]"
                        />
                      </label>

                      <div className="flex gap-1 text-[10px]">
                        {[-90, 0, 90].map((deg) => (
                          <button
                            key={deg}
                            type="button"
                            onClick={() =>
                              commitState((prev) => ({
                                ...prev,
                                addedImages: prev.addedImages.map((im) =>
                                  im.id === selectedImg.id ? { ...im, rotation: deg } : im
                                ),
                              }))
                            }
                            className={`flex-1 h-7 rounded border font-mono-nums ${
                              (selectedImg.rotation || 0) === deg
                                ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                            }`}
                          >
                            {deg}°
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            commitState((prev) => ({
                              ...prev,
                              addedImages: prev.addedImages.map((im) =>
                                im.id === selectedImg.id ? { ...im, flipX: !im.flipX } : im
                              ),
                            }))
                          }
                          className={`px-2 h-7 rounded border ${
                            selectedImg.flipX
                              ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                              : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                          }`}
                          title={t.editor.flipH}
                        >
                          <FlipHorizontal2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            commitState((prev) => ({
                              ...prev,
                              addedImages: prev.addedImages.map((im) =>
                                im.id === selectedImg.id ? { ...im, flipY: !im.flipY } : im
                              ),
                            }))
                          }
                          className={`px-2 h-7 rounded border ${
                            selectedImg.flipY
                              ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                              : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                          }`}
                          title={t.editor.flipV}
                        >
                          <FlipVertical2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="space-y-1.5 text-[10px]">
                        <label className="block">
                          <span className="flex justify-between text-slate-500">
                            <span>{t.editor.opacity}</span>
                            <span className="font-mono-nums">{Math.round((selectedImg.opacity ?? 1) * 100)}%</span>
                          </span>
                          <input
                            type="range"
                            min={10}
                            max={100}
                            value={Math.round((selectedImg.opacity ?? 1) * 100)}
                            onChange={(e) => {
                              const op = Number(e.target.value) / 100;
                              commitState((prev) => ({
                                ...prev,
                                addedImages: prev.addedImages.map((im) =>
                                  im.id === selectedImg.id ? { ...im, opacity: op } : im
                                ),
                              }));
                            }}
                            className="w-full accent-[#4F46E5]"
                          />
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block">
                            <span className="flex justify-between text-slate-500">
                              <span>{t.editor.brightness}</span>
                              <span className="font-mono-nums">{selectedImg.brightness ?? 100}%</span>
                            </span>
                            <input
                              type="range"
                              min={50}
                              max={150}
                              value={selectedImg.brightness ?? 100}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                commitState((prev) => ({
                                  ...prev,
                                  addedImages: prev.addedImages.map((im) =>
                                    im.id === selectedImg.id ? { ...im, brightness: val } : im
                                  ),
                                }));
                              }}
                              className="w-full accent-[#4F46E5]"
                            />
                          </label>
                          <label className="block">
                            <span className="flex justify-between text-slate-500">
                              <span>{t.editor.contrast}</span>
                              <span className="font-mono-nums">{selectedImg.contrast ?? 100}%</span>
                            </span>
                            <input
                              type="range"
                              min={50}
                              max={150}
                              value={selectedImg.contrast ?? 100}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                commitState((prev) => ({
                                  ...prev,
                                  addedImages: prev.addedImages.map((im) =>
                                    im.id === selectedImg.id ? { ...im, contrast: val } : im
                                  ),
                                }));
                              }}
                              className="w-full accent-[#4F46E5]"
                            />
                          </label>
                        </div>
                      </div>

                      <div className="flex gap-1 text-[10px]">
                        <button
                          type="button"
                          onClick={() =>
                            commitState((prev) => ({
                              ...prev,
                              addedImages: prev.addedImages.map((im) =>
                                im.id === selectedImg.id ? { ...im, grayscale: !im.grayscale } : im
                              ),
                            }))
                          }
                          className={`flex-1 h-7 rounded border font-semibold ${
                            selectedImg.grayscale
                              ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                              : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                          }`}
                        >
                          {t.editor.grayscale}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const img = new Image();
                            img.onerror = () => flashStatus('Unable to process selected image.', 2800);
                            img.onload = () => {
                              const c = document.createElement('canvas');
                              c.width = img.naturalWidth || 200;
                              c.height = img.naturalHeight || 200;
                              let cleanUrl = '';
                              try {
                                const ctx = c.getContext('2d');
                                if (!ctx) return;
                                ctx.drawImage(img, 0, 0);
                                const imgData = ctx.getImageData(0, 0, c.width, c.height);
                                const d = imgData.data;
                                for (let i = 0; i < d.length; i += 4) {
                                  const r = d[i];
                                  const g = d[i + 1];
                                  const b = d[i + 2];
                                  if (r > 228 && g > 228 && b > 228) {
                                    d[i + 3] = 0;
                                  } else if (r > 205 && g > 205 && b > 205) {
                                    d[i + 3] = Math.round(d[i + 3] * 0.35);
                                  }
                                }
                                ctx.putImageData(imgData, 0, 0);
                                cleanUrl = c.toDataURL('image/png');
                              } finally {
                                c.width = 0;
                                c.height = 0;
                              }
                              commitState((prev) => ({
                                ...prev,
                                addedImages: prev.addedImages.map((im) =>
                                  im.id === selectedImg.id ? { ...im, dataUrl: cleanUrl } : im
                                ),
                              }));
                            };
                            img.src = selectedImg.dataUrl;
                          }}
                          className="flex-1 h-7 px-1 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-semibold truncate"
                        >
                          {t.editor.removeWhiteBg}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[10px]">
                        <label className="block">
                          <span className="flex justify-between text-slate-500">
                            <span>{t.editor.cornerRadius}</span>
                            <span className="font-mono-nums">{selectedImg.borderRadius ?? 0}%</span>
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={50}
                            value={selectedImg.borderRadius ?? 0}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              commitState((prev) => ({
                                ...prev,
                                addedImages: prev.addedImages.map((im) =>
                                  im.id === selectedImg.id ? { ...im, borderRadius: val } : im
                                ),
                              }));
                            }}
                            className="w-full accent-[#4F46E5]"
                          />
                        </label>
                        <div>
                          <span className="flex justify-between text-slate-500 mb-0.5">
                            <span>{t.editor.frameBorder}</span>
                            <span className="font-mono-nums">{selectedImg.borderWidth ?? 0}pt</span>
                          </span>
                          <div className="flex items-center gap-0.5">
                            {[0, 1.5, 3, 5].map((bw) => (
                              <button
                                key={bw}
                                type="button"
                                onClick={() =>
                                  commitState((prev) => ({
                                    ...prev,
                                    addedImages: prev.addedImages.map((im) =>
                                      im.id === selectedImg.id ? { ...im, borderWidth: bw } : im
                                    ),
                                  }))
                                }
                                className={`flex-1 h-6 rounded border font-mono-nums ${
                                  (selectedImg.borderWidth ?? 0) === bw
                                    ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                    : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                                }`}
                              >
                                {bw}
                              </button>
                            ))}
                            <input
                              type="color"
                              value={selectedImg.borderColor || '#142B4A'}
                              onChange={(e) =>
                                commitState((prev) => ({
                                  ...prev,
                                  addedImages: prev.addedImages.map((im) =>
                                    im.id === selectedImg.id ? { ...im, borderColor: e.target.value } : im
                                  ),
                                }))
                              }
                              className="w-6 h-6 rounded shrink-0"
                            />
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          commitState((prev) => ({
                            ...prev,
                            addedImages: prev.addedImages.map((im) =>
                              im.id === selectedImg.id
                                ? {
                                    ...im,
                                    rotation: 0,
                                    opacity: 1,
                                    flipX: false,
                                    flipY: false,
                                    brightness: 100,
                                    contrast: 100,
                                    grayscale: false,
                                    borderRadius: 0,
                                    borderWidth: 0,
                                    lockAspect: true,
                                  }
                                : im
                            ),
                          }))
                        }
                        className="w-full h-7 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] text-[10px] font-semibold"
                      >
                        {t.editor.resetImage}
                      </button>
                    </div>
                  )}

                  {/* Selected Sticky Note Live Inspector */}
                  {selectedAnn?.kind === 'sticky' && (() => {
                    const isLiveSticky =
                      inlineEditTarget?.kind === 'sticky' && inlineEditTarget.id === selectedAnn.id;
                    const stickyUpdater = (fn: (prev: PdfEditorState) => PdfEditorState) =>
                      isLiveSticky ? updateStateLive(fn) : commitState(fn);
                    const curGeo = computeStickyArrowGeometry(selectedAnn);
                    const curLen = Math.round(curGeo.hasArrow ? curGeo.length : 44);
                    return (
                      <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-[#242C3D]">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-amber-500">
                            {language === 'bn' ? 'স্টিকি নোট' : 'Sticky Note'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (isLiveSticky) commitInlineEdit(true);
                              else openEditStickyNote(selectedAnn);
                            }}
                            className="px-2 py-0.5 rounded bg-[#4F46E5] text-white text-[10px] font-semibold"
                          >
                            {isLiveSticky ? 'Done' : 'Edit Inline'}
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            {STICKY_THEMES.map((th) => (
                              <button
                                key={th.id}
                                type="button"
                                onClick={() =>
                                  stickyUpdater((prev) => ({
                                    ...prev,
                                    annotations: prev.annotations.map((an) =>
                                      an.id === selectedAnn.id ? { ...an, fillColor: th.bg, color: th.accent } : an
                                    ),
                                  }))
                                }
                                title={th.name}
                                style={{ backgroundColor: th.bg, borderColor: th.accent }}
                                className={`w-5 h-5 rounded-full border-2 ${
                                  selectedAnn.fillColor === th.bg ? 'scale-110 ring-1 ring-[#4F46E5]' : ''
                                }`}
                              />
                            ))}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                stickyUpdater((prev) => ({
                                  ...prev,
                                  annotations: prev.annotations.map((an) =>
                                    an.id === selectedAnn.id
                                      ? { ...an, fontSize: Math.max(7, (an.fontSize || 10) - 1) }
                                      : an
                                  ),
                                }))
                              }
                              className="w-6 h-6 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-bold"
                            >
                              -
                            </button>
                            <span className="font-mono-nums text-[10px] w-5 text-center">
                              {Math.round(selectedAnn.fontSize || 10)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                stickyUpdater((prev) => ({
                                  ...prev,
                                  annotations: prev.annotations.map((an) =>
                                    an.id === selectedAnn.id
                                      ? { ...an, fontSize: Math.min(22, (an.fontSize || 10) + 1) }
                                      : an
                                  ),
                                }))
                              }
                              className="w-6 h-6 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-bold"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="grid grid-cols-3 gap-0.5 shrink-0">
                            {([
                              { side: 'top-left', label: '↖' },
                              { side: 'top', label: '↑' },
                              { side: 'top-right', label: '↗' },
                              { side: 'left', label: '←' },
                              { side: 'none', label: '✕' },
                              { side: 'right', label: '→' },
                              { side: 'bottom-left', label: '↙' },
                              { side: 'bottom', label: '↓' },
                              { side: 'bottom-right', label: '↘' },
                            ] as const).map((item) => (
                              <button
                                key={item.side}
                                type="button"
                                onClick={() =>
                                  stickyUpdater((prev) => ({
                                    ...prev,
                                    annotations: prev.annotations.map((an) => {
                                      if (an.id !== selectedAnn.id) return an;
                                      if (item.side === 'none') {
                                        return { ...an, stickyArrow: 'none', stickyTipX: undefined, stickyTipY: undefined };
                                      }
                                      const bw = Math.max(84, an.width || 165);
                                      const bh = Math.max(44, an.height || 76);
                                      const tip = computeDefaultStickyTip(
                                        an.x,
                                        an.y,
                                        bw,
                                        bh,
                                        item.side,
                                        curLen,
                                        pageSize.width,
                                        pageSize.height
                                      );
                                      return { ...an, stickyArrow: item.side, stickyTipX: tip.tipX, stickyTipY: tip.tipY };
                                    }),
                                  }))
                                }
                                className={`w-6 h-6 rounded border text-[10px] font-bold ${
                                  (selectedAnn.stickyArrow || 'top-left') === item.side
                                    ? 'bg-amber-500 text-white border-amber-500'
                                    : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                                }`}
                              >
                                {item.label}
                              </button>
                            ))}
                          </div>
                          {selectedAnn.stickyArrow !== 'none' && (
                            <label className="flex-1 text-[10px] space-y-1">
                              <span className="flex justify-between text-slate-500">
                                <span>{t.editor.arrowLength}</span>
                                <span className="font-mono-nums">{curLen}pt</span>
                              </span>
                              <input
                                type="range"
                                min={16}
                                max={200}
                                value={curLen}
                                onChange={(e) => {
                                  const nextLen = Number(e.target.value);
                                  stickyUpdater((prev) => ({
                                    ...prev,
                                    annotations: prev.annotations.map((an) => {
                                      if (an.id !== selectedAnn.id) return an;
                                      const g = computeStickyArrowGeometry(an);
                                      if (g.hasArrow && g.length > 1) {
                                        const ux = (g.tipX - g.startX) / g.length;
                                        const uy = (g.tipY - g.startY) / g.length;
                                        return {
                                          ...an,
                                          stickyTipX: Math.round(Math.max(8, Math.min(pageSize.width - 8, g.startX + ux * nextLen))),
                                          stickyTipY: Math.round(Math.max(8, Math.min(pageSize.height - 8, g.startY + uy * nextLen))),
                                        };
                                      }
                                      return an;
                                    }),
                                  }));
                                }}
                                className="w-full accent-amber-500"
                              />
                            </label>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Selected Stamp Live Inspector */}
                  {selectedAnn?.kind === 'stamp' && (
                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#242C3D]">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-[#4F46E5] dark:text-indigo-300">
                          {t.editor.stampEditTitle}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (inlineEditTarget?.kind === 'stamp' && inlineEditTarget.id === selectedAnn.id) {
                              commitInlineEdit(false);
                            } else {
                              openEditStamp(selectedAnn);
                            }
                          }}
                          className="px-2 py-0.5 rounded bg-[#4F46E5] text-white text-[10px] font-semibold"
                        >
                          {inlineEditTarget?.id === selectedAnn.id ? 'Done' : 'Edit Inline'}
                        </button>
                      </div>
                      <input
                        type="text"
                        value={selectedAnn.comment || selectedAnn.dateStr || ''}
                        onChange={(e) => {
                          const txt = e.target.value;
                          const fs = selectedAnn.fontSize || 10;
                          const nextW = Math.max(84, (txt.trim().length || 4) * (fs * 0.72) + 24);
                          const updater = inlineEditTarget?.id === selectedAnn.id ? updateStateLive : commitState;
                          updater((prev) => ({
                            ...prev,
                            annotations: prev.annotations.map((an) =>
                              an.id === selectedAnn.id ? { ...an, comment: txt, width: Math.round(nextW) } : an
                            ),
                          }));
                        }}
                        className="w-full h-7 px-2 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] text-[11px] font-bold"
                      />
                      <div className="flex flex-wrap gap-1">
                        {(['APPROVED', 'CONFIDENTIAL', 'DRAFT', 'PAID', 'URGENT'] as const).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              const fs = selectedAnn.fontSize || 10;
                              const nextW = Math.max(84, preset.length * (fs * 0.72) + 24);
                              commitState((prev) => ({
                                ...prev,
                                annotations: prev.annotations.map((an) =>
                                  an.id === selectedAnn.id ? { ...an, comment: preset, width: Math.round(nextW) } : an
                                ),
                              }));
                            }}
                            className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] text-[9px] font-bold"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            commitState((prev) => ({
                              ...prev,
                              annotations: prev.annotations.map((an) =>
                                an.id === selectedAnn.id
                                  ? { ...an, fillColor: an.fillColor ? undefined : an.color }
                                  : an
                              ),
                            }))
                          }
                          className={`h-7 px-1 rounded border text-[10px] font-semibold ${
                            selectedAnn.fillColor
                              ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                              : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                          }`}
                        >
                          {selectedAnn.fillColor ? t.editor.stampSolid : t.editor.stampOutline}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            commitState((prev) => ({
                              ...prev,
                              annotations: prev.annotations.map((an) =>
                                an.id === selectedAnn.id
                                  ? { ...an, fontSize: Math.min(26, (an.fontSize || 10) + 2) }
                                  : an
                              ),
                            }))
                          }
                          className="h-7 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] text-[10px] font-bold"
                        >
                          A+
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            commitState((prev) => ({
                              ...prev,
                              annotations: prev.annotations.map((an) =>
                                an.id === selectedAnn.id
                                  ? { ...an, rotation: ((an.rotation || 0) + 90) % 360 }
                                  : an
                              ),
                            }))
                          }
                          className="h-7 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] text-[10px] font-semibold"
                        >
                          90°
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Selected Form Field Live Inspector */}
                  {selectedAnn?.kind === 'formField' && (
                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#242C3D]">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-[#4F46E5] dark:text-indigo-300">
                          {language === 'bn' ? 'ফর্ম ফিল্ড' : 'Form Field'}
                        </span>
                        <span className="text-[10px] font-mono-nums text-slate-400">
                          {Math.round(selectedAnn.width)}×{Math.round(selectedAnn.height)}pt
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1 text-[10px]">
                        {(['text', 'checkbox', 'dropdown'] as const).map((ft) => (
                          <button
                            key={ft}
                            type="button"
                            onClick={() => {
                              const ffUpdater = inlineEditTarget?.id === selectedAnn.id ? updateStateLive : commitState;
                              ffUpdater((prev) => ({
                                ...prev,
                                annotations: prev.annotations.map((an) =>
                                  an.id === selectedAnn.id
                                    ? {
                                        ...an,
                                        fieldType: ft,
                                        fieldDefault: ft === 'checkbox' ? 'false' : an.fieldDefault || '',
                                        fieldOptions:
                                          ft === 'dropdown' && (!an.fieldOptions || an.fieldOptions.length === 0)
                                            ? ['Option 1', 'Option 2', 'Option 3']
                                            : an.fieldOptions,
                                      }
                                    : an
                                ),
                              }));
                            }}
                            className={`h-7 rounded border font-semibold ${
                              (selectedAnn.fieldType || 'text') === ft
                                ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                            }`}
                          >
                            {ft === 'text' ? 'Text' : ft === 'checkbox' ? 'Check' : 'List'}
                          </button>
                        ))}
                      </div>
                      <label className="block text-[10px] space-y-0.5">
                        <span className="text-slate-500">Field Name</span>
                        <input
                          type="text"
                          value={selectedAnn.fieldName || ''}
                          onChange={(e) => {
                            const v = e.target.value;
                            const ffUpdater = inlineEditTarget?.id === selectedAnn.id ? updateStateLive : commitState;
                            ffUpdater((prev) => ({
                              ...prev,
                              annotations: prev.annotations.map((an) =>
                                an.id === selectedAnn.id ? { ...an, fieldName: v } : an
                              ),
                            }));
                          }}
                          className="w-full h-7 px-2 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] text-[11px]"
                        />
                      </label>
                      {(selectedAnn.fieldType || 'text') === 'checkbox' ? (
                        <label className="flex items-center gap-2 p-1.5 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] cursor-pointer text-[11px]">
                          <input
                            type="checkbox"
                            checked={selectedAnn.fieldDefault === 'true'}
                            onChange={(e) => {
                              const chk = e.target.checked ? 'true' : 'false';
                              const ffUpdater = inlineEditTarget?.id === selectedAnn.id ? updateStateLive : commitState;
                              ffUpdater((prev) => ({
                                ...prev,
                                annotations: prev.annotations.map((an) =>
                                  an.id === selectedAnn.id ? { ...an, fieldDefault: chk } : an
                                ),
                              }));
                            }}
                            className="w-3.5 h-3.5 accent-[#4F46E5]"
                          />
                          <span>{language === 'bn' ? 'ডিফল্ট টিক চিহ্ন' : 'Checked by default'}</span>
                        </label>
                      ) : (
                        <label className="block text-[10px] space-y-0.5">
                          <span className="text-slate-500">Default Value</span>
                          <input
                            type="text"
                            value={selectedAnn.fieldDefault || ''}
                            onChange={(e) => {
                              const v = e.target.value;
                              const ffUpdater = inlineEditTarget?.id === selectedAnn.id ? updateStateLive : commitState;
                              ffUpdater((prev) => ({
                                ...prev,
                                annotations: prev.annotations.map((an) =>
                                  an.id === selectedAnn.id ? { ...an, fieldDefault: v } : an
                                ),
                              }));
                            }}
                            className="w-full h-7 px-2 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] text-[11px]"
                          />
                        </label>
                      )}
                      {selectedAnn.fieldType === 'dropdown' && (
                        <label className="block text-[10px] space-y-0.5">
                          <span className="text-slate-500">Options (one per line)</span>
                          <textarea
                            rows={3}
                            value={(selectedAnn.fieldOptions || []).join('\n')}
                            onChange={(e) => {
                              const opts = e.target.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
                              const ffUpdater = inlineEditTarget?.id === selectedAnn.id ? updateStateLive : commitState;
                              ffUpdater((prev) => ({
                                ...prev,
                                annotations: prev.annotations.map((an) =>
                                  an.id === selectedAnn.id ? { ...an, fieldOptions: opts } : an
                                ),
                              }));
                            }}
                            className="w-full p-1.5 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] text-[11px]"
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {/* Selected Shape / Line / Arrow / Markup Live Inspector */}
                  {selectedAnn &&
                    selectedAnn.kind !== 'sticky' &&
                    selectedAnn.kind !== 'stamp' &&
                    selectedAnn.kind !== 'formField' &&
                    selectedAnn.kind !== 'signature' && (
                      <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#242C3D]">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold capitalize text-[#4F46E5] dark:text-indigo-300">
                            {selectedAnn.kind}
                          </span>
                          {selectedAnn.kind === 'arrow' && (
                            <span className="text-[10px] font-mono-nums text-slate-400">
                              {Math.round((Math.atan2(selectedAnn.height, selectedAnn.width) * 180) / Math.PI)}° ·{' '}
                              {Math.round(Math.hypot(selectedAnn.width, selectedAnn.height))}pt
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-4 gap-1 text-[10px]">
                          {[
                            { k: 'x', label: 'X', val: Math.round(selectedAnn.x) },
                            { k: 'y', label: 'Y', val: Math.round(selectedAnn.y) },
                            { k: 'width', label: 'W', val: Math.round(selectedAnn.width) },
                            { k: 'height', label: 'H', val: Math.round(selectedAnn.height) },
                          ].map((f) => (
                            <label key={f.k} className="block">
                              <span className="text-slate-500">{f.label}</span>
                              <input
                                type="number"
                                value={f.val}
                                onChange={(e) => {
                                  const num = Number(e.target.value) || 0;
                                  commitState((prev) => ({
                                    ...prev,
                                    annotations: prev.annotations.map((an) =>
                                      an.id === selectedAnn.id ? { ...an, [f.k]: num } : an
                                    ),
                                  }));
                                }}
                                className="w-full h-7 px-1 rounded bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2C3546] font-mono-nums text-center"
                              />
                            </label>
                          ))}
                        </div>

                        {selectedAnn.kind !== 'whiteout' && selectedAnn.kind !== 'redact' && (
                          <label className="block text-[10px]">
                            <span className="flex justify-between text-slate-500">
                              <span>{t.editor.opacity}</span>
                              <span className="font-mono-nums">
                                {Math.round((selectedAnn.opacity ?? (selectedAnn.kind === 'highlight' ? 0.36 : 1)) * 100)}%
                              </span>
                            </span>
                            <input
                              type="range"
                              min={10}
                              max={100}
                              value={Math.round((selectedAnn.opacity ?? (selectedAnn.kind === 'highlight' ? 0.36 : 1)) * 100)}
                              onChange={(e) => {
                                const op = Number(e.target.value) / 100;
                                commitState((prev) => ({
                                  ...prev,
                                  annotations: prev.annotations.map((an) =>
                                    an.id === selectedAnn.id ? { ...an, opacity: op } : an
                                  ),
                                }));
                              }}
                              className="w-full accent-[#4F46E5]"
                            />
                          </label>
                        )}

                        {(selectedAnn.kind === 'rect' || selectedAnn.kind === 'circle' || selectedAnn.kind === 'arrow') && (
                          <div className="flex flex-wrap gap-1 text-[10px]">
                            <button
                              type="button"
                              onClick={() =>
                                commitState((prev) => ({
                                  ...prev,
                                  annotations: prev.annotations.map((an) =>
                                    an.id === selectedAnn.id
                                      ? { ...an, lineStyle: an.lineStyle === 'dashed' ? 'solid' : 'dashed' }
                                      : an
                                  ),
                                }))
                              }
                              className={`flex-1 h-7 px-2 rounded border font-semibold ${
                                selectedAnn.lineStyle === 'dashed'
                                  ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                  : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                              }`}
                            >
                              {selectedAnn.lineStyle === 'dashed' ? t.editor.dashed : t.editor.solid}
                            </button>
                            {selectedAnn.kind === 'arrow' && (
                              <button
                                type="button"
                                onClick={() =>
                                  commitState((prev) => ({
                                    ...prev,
                                    annotations: prev.annotations.map((an) => {
                                      if (an.id !== selectedAnn.id) return an;
                                      const order: Array<'single' | 'double' | 'line'> = ['single', 'double', 'line'];
                                      const cur = an.arrowStyle || 'single';
                                      return { ...an, arrowStyle: order[(order.indexOf(cur) + 1) % order.length] };
                                    }),
                                  }))
                                }
                                className="flex-1 h-7 px-2 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] font-semibold"
                              >
                                {(selectedAnn.arrowStyle || 'single') === 'double'
                                  ? t.editor.arrowDouble
                                  : (selectedAnn.arrowStyle || 'single') === 'line'
                                  ? t.editor.arrowLine
                                  : t.editor.arrowSingle}
                              </button>
                            )}
                            {(selectedAnn.kind === 'rect' || selectedAnn.kind === 'circle') && (
                              <button
                                type="button"
                                onClick={() =>
                                  commitState((prev) => ({
                                    ...prev,
                                    annotations: prev.annotations.map((an) =>
                                      an.id === selectedAnn.id
                                        ? { ...an, fillColor: an.fillColor ? undefined : an.color }
                                        : an
                                    ),
                                  }))
                                }
                                className={`flex-1 h-7 px-2 rounded border font-semibold ${
                                  selectedAnn.fillColor
                                    ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                    : 'bg-white dark:bg-[#0D1118] border-slate-300 dark:border-[#2C3546]'
                                }`}
                              >
                                {t.editor.fillShape}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                  {/* Align Objects */}
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                      {language === 'bn' ? 'অবজেক্ট অ্যালাইন' : 'Align Selection'}
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {([
                        { id: 'left', label: 'Left' },
                        { id: 'center', label: 'Center' },
                        { id: 'right', label: 'Right' },
                        { id: 'top', label: 'Top' },
                        { id: 'middle', label: 'Middle' },
                        { id: 'bottom', label: 'Bottom' },
                      ] as const).map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => alignSelectedElements(a.id)}
                          className="h-7 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] hover:border-[#4F46E5] text-[10px] font-medium"
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Arrange */}
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                      {language === 'bn' ? 'সাজানো ও লেয়ার' : 'Arrange'}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyLayerAction('front')}
                        className="h-7 px-2 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] text-[10px] font-medium"
                      >
                        {language === 'bn' ? 'সামনে আনুন' : 'Bring Front'}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyLayerAction('back')}
                        className="h-7 px-2 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] text-[10px] font-medium"
                      >
                        {language === 'bn' ? 'পেছনে পাঠান' : 'Send Back'}
                      </button>
                      <button
                        type="button"
                        onClick={groupSelectedElements}
                        disabled={!selectedGroupMetrics.canGroup}
                        className="h-7 px-2 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] text-[10px] font-medium disabled:opacity-40"
                      >
                        {language === 'bn' ? 'গ্রুপ' : 'Group'}
                      </button>
                      <button
                        type="button"
                        onClick={ungroupSelectedElements}
                        disabled={!selectedGroupMetrics.anyGrouped}
                        className="h-7 px-2 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] text-[10px] font-medium disabled:opacity-40"
                      >
                        {language === 'bn' ? 'আনগ্রুপ' : 'Ungroup'}
                      </button>
                    </div>
                  </div>

                  {selectedElements.length > 0 && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={duplicateSelectedElement}
                        className="flex-1 h-7 rounded border border-slate-300 dark:border-[#2C3546] bg-white dark:bg-[#0D1118] text-[10px] font-semibold"
                      >
                        {t.editor.duplicate}
                      </button>
                      <button
                        type="button"
                        onClick={batchDeleteSelected}
                        className="flex-1 h-7 rounded bg-rose-600 text-white text-[10px] font-semibold"
                      >
                        {language === 'bn' ? 'মুছুন' : 'Delete'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Page Objects Stack (matches Screenshot 2 bottom-right Page Objects list) */}
              <div className="pt-2.5 border-t border-slate-300/80 dark:border-[#242C3D] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                    <ChevronDown className="w-3 h-3" />
                    <span>{language === 'bn' ? 'পৃষ্ঠার অবজেক্ট' : 'Page Objects'}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowLayerPanel(true)}
                    className="text-[10px] font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline"
                  >
                    {language === 'bn' ? 'সব লেয়ার' : 'Layers'} ({unifiedPageItems.length})
                  </button>
                </div>

                {unifiedPageItems.length === 0 ? (
                  <p className="text-[10px] text-slate-400 py-2">
                    {language === 'bn'
                      ? 'এই পৃষ্ঠায় এখনও কোনো যুক্ত করা অবজেক্ট নেই'
                      : 'No added objects on this page yet.'}
                  </p>
                ) : (
                  <div className="space-y-1 max-h-[190px] overflow-y-auto pr-0.5">
                    {[...unifiedPageItems].reverse().map((u) => {
                      const sel = isElementSelected(u.kind, u.id);
                      const label =
                        u.kind === 'textBox'
                          ? (u.item as AddedTextBox).text.slice(0, 18) || 'Text'
                          : u.kind === 'image'
                          ? 'Image'
                          : (u.item as AnnotationOverlay).kind === 'rect'
                          ? 'Rectangle'
                          : (u.item as AnnotationOverlay).kind === 'circle'
                          ? 'Circle'
                          : (u.item as AnnotationOverlay).kind === 'formField'
                          ? 'Form Field'
                          : (u.item as AnnotationOverlay).kind === 'sticky'
                          ? 'Sticky Note'
                          : (u.item as AnnotationOverlay).kind === 'signature'
                          ? 'Signature'
                          : (u.item as AnnotationOverlay).kind;
                      const isHidden = u.item.visible === false;
                      return (
                        <div
                          key={`${u.kind}:${u.id}`}
                          className={`flex items-center gap-1.5 px-2 py-1 rounded text-[11px] cursor-pointer transition-colors ${
                            sel
                              ? 'bg-[#4F46E5]/20 text-indigo-900 dark:text-indigo-200 font-semibold'
                              : 'hover:bg-slate-200/70 dark:hover:bg-white/5 text-slate-700 dark:text-slate-300'
                          }`}
                          onClick={(e) => handleSelectLayerFromPanel({ kind: u.kind, id: u.id }, e.shiftKey)}
                        >
                          {u.kind === 'textBox' ? (
                            <TypeIcon className="w-3.5 h-3.5 shrink-0 opacity-75" />
                          ) : u.kind === 'image' ? (
                            <ImagePlus className="w-3.5 h-3.5 shrink-0 opacity-75" />
                          ) : (
                            <Square className="w-3.5 h-3.5 shrink-0 opacity-75" />
                          )}
                          <span className="truncate flex-1 capitalize">{label}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleLayerVisibility({ kind: u.kind, id: u.id });
                            }}
                            aria-label="Toggle visibility"
                            className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                          >
                            {isHidden ? <EyeOff className="w-3 h-3 opacity-50" /> : <Eye className="w-3 h-3 opacity-80" />}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Editing Toolbar: Compact Contextual Bar + Touch Tool Dock (hidden duplicate tools in Windows Desktop Mode) */}
      {(showContextualSubBar || !isDesktopMode) && (
      <div className="relative bg-white dark:bg-[#141A24] border-t border-slate-200 dark:border-[#242C3D] pb-safe shrink-0">
        {showToolGrid && (
          <div className="absolute bottom-full left-2 right-2 sm:left-4 sm:right-auto sm:w-[440px] mb-2 z-40 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-3 space-y-3 max-h-[62vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#142B4A] dark:text-white flex items-center gap-1.5">
                <LayoutGrid className="w-3.5 h-3.5 text-[#2563EB]" />
                {t.editor.allTools}
              </span>
              <button
                type="button"
                onClick={() => setShowToolGrid(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close all tools"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {[
              { key: 'core', title: t.editor.catCore, cats: ['core'] },
              { key: 'insert', title: t.editor.catInsert, cats: ['insert'] },
              { key: 'markup', title: t.editor.catMarkup, cats: ['draw', 'markup'] },
              { key: 'shapes', title: t.editor.catShapes, cats: ['shapes'] },
            ].map((group) => {
              const items = toolsList.filter((tl) => group.cats.includes(tl.category));
              return (
                <div key={group.key} className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 px-0.5">
                    {group.title}
                  </p>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                    {items.map((tool) => {
                      const active = activeTool === tool.id;
                      return (
                        <button
                          key={`grid_${tool.id}`}
                          type="button"
                          onClick={() => {
                            setShowToolGrid(false);
                            setEyedropperActive(false);
                            if (tool.id === 'addImage') {
                              openImagePicker();
                              return;
                            }
                            setSelectedElement(null);
                            if (tool.id === 'signature') {
                              setActiveTool('signature');
                              if (!pendingSig) setShowSigModal(true);
                              else flashStatus(t.editor.tapToPlaceSig, 2200);
                              return;
                            }
                            if (tool.id === 'highlight' && activeColor === '#2563EB') {
                              setActiveColor('#FACC15');
                            }
                            if (tool.id === 'stamp') {
                              flashStatus(t.editor.tapToPlaceStamp, 2000);
                            } else if (tool.id === 'addText') {
                              flashStatus(t.editor.tapToPlaceText, 2000);
                            } else if (tool.id === 'sticky') {
                              flashStatus(t.editor.tapToPlaceSticky, 2000);
                            }
                            setActiveTool(tool.id);
                          }}
                          className={`p-2 rounded-xl flex flex-col items-center justify-center gap-1 text-[11px] font-semibold border transition-colors ${
                            active
                              ? 'bg-[#2563EB] text-white border-[#2563EB] shadow-sm'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {tool.icon}
                          <span className="truncate max-w-full">{tool.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {showContextualSubBar && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar text-xs">
            {hasMultiSelection ? (
              <div className="flex items-center gap-1.5 w-full">
                <span className="px-2 py-1 rounded-lg bg-[#2563EB] text-white font-bold whitespace-nowrap shrink-0 flex items-center gap-1">
                  <CheckSquare className="w-3.5 h-3.5" />
                  {selectedElements.length} {t.editor.selectedCount}
                </span>
                {(multiSelectedTextCount > 0 || multiSelectedAnnCount > 0) && (
                  <>
                    <button
                      type="button"
                      onClick={() => batchChangeColor(activeColor)}
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: activeColor }} />
                      {language === 'bn' ? 'রঙ' : 'Color'}
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {(['#0F172A', '#2563EB', '#DC2626', '#16A34A'] as const).map((qc) => (
                        <button
                          key={`batch_clr_${qc}`}
                          type="button"
                          onClick={() => batchChangeColor(qc)}
                          style={{ backgroundColor: qc }}
                          aria-label={`Batch color ${qc}`}
                          className="w-5 h-5 rounded-full border border-white dark:border-slate-700 shadow-sm shrink-0"
                        />
                      ))}
                    </div>
                  </>
                )}
                {(multiSelectedTextCount > 0 ||
                  pageAnnotations.some(
                    (an) =>
                      (an.kind === 'sticky' || an.kind === 'stamp') &&
                      isElementSelected('annotation', an.id)
                  )) && (
                  <>
                    <button
                      type="button"
                      onClick={() => batchAdjustFontSize(2)}
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold shrink-0"
                    >
                      A+
                    </button>
                    <button
                      type="button"
                      onClick={() => batchAdjustFontSize(-2)}
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold shrink-0"
                    >
                      A-
                    </button>
                  </>
                )}
                {multiSelectedTextCount > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => batchToggleTextStyle('bold')}
                      aria-label="Batch toggle bold"
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shrink-0"
                    >
                      <Bold className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => batchToggleTextStyle('italic')}
                      aria-label="Batch toggle italic"
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shrink-0"
                    >
                      <Italic className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
                {(multiSelectedImgCount > 0 || multiSelectedAnnCount > 0) && (
                  <button
                    type="button"
                    onClick={batchCycleOpacity}
                    title={t.editor.opacity}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold whitespace-nowrap shrink-0"
                  >
                    {t.editor.opacity}
                  </button>
                )}
                {renderLayerControls(allSelectedBehind)}
                {selectedGroupMetrics.canGroup && (
                  <button
                    type="button"
                    onClick={groupSelectedElements}
                    className="px-2 py-1 rounded-lg bg-[#2563EB] text-white font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <FolderKanban className="w-3.5 h-3.5" />
                    {t.editor.groupElements}
                  </button>
                )}
                {selectedGroupMetrics.anyGrouped && (
                  <button
                    type="button"
                    onClick={ungroupSelectedElements}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <Ungroup className="w-3.5 h-3.5" />
                    {t.editor.ungroupElements}
                  </button>
                )}
                <button
                  type="button"
                  onClick={selectAllOnCurrentPage}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  {t.editor.selectAllOnPage}
                </button>
                <button
                  type="button"
                  onClick={handleCopySelected}
                  title={language === 'bn' ? 'কপি (যেকোনো পাতায় Paste করুন)' : 'Copy to clipboard (Ctrl+C)'}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'কপি' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={duplicateSelectedElement}
                  title={t.editor.duplicate}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shrink-0"
                >
                  +1
                </button>
                <button
                  type="button"
                  onClick={batchDeleteSelected}
                  title={t.editor.batchDelete}
                  className="px-2.5 py-1 rounded-lg bg-rose-500 text-white font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t.editor.batchDelete}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedElements([]);
                    setMultiSelectMode(false);
                  }}
                  className="ml-auto px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap shrink-0"
                >
                  {t.editor.doneSelect}
                </button>
              </div>
            ) : selectedImg ? (
              <div className="flex items-center gap-1.5 w-full">
                <button
                  type="button"
                  onClick={() => {
                    setPropertiesTab('objects');
                    setShowPropertiesPanel(true);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" /> {t.editor.adjustImage}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (croppingImageId === selectedImg.id) applyInPlaceImageCrop();
                    else startInPlaceImageCrop(selectedImg);
                  }}
                  className={`px-2 py-1 rounded-lg border font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    croppingImageId === selectedImg.id
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" />{' '}
                  {croppingImageId === selectedImg.id ? t.editor.applyCrop : language === 'bn' ? 'ক্রপ' : 'Crop'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      addedImages: prev.addedImages.map((im) =>
                        im.id === selectedImg.id ? { ...im, rotation: (im.rotation + 90) % 360 } : im
                      ),
                    }))
                  }
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <RotateCw className="w-3.5 h-3.5" /> 90°
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      addedImages: prev.addedImages.map((im) =>
                        im.id === selectedImg.id ? { ...im, flipX: !im.flipX } : im
                      ),
                    }))
                  }
                  title={t.editor.flipH}
                  className={`px-2 py-1 rounded-lg border flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    selectedImg.flipX
                      ? 'bg-cyan-600 text-white border-cyan-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      addedImages: prev.addedImages.map((im) =>
                        im.id === selectedImg.id ? { ...im, flipY: !im.flipY } : im
                      ),
                    }))
                  }
                  title={t.editor.flipV}
                  className={`px-2 py-1 rounded-lg border flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    selectedImg.flipY
                      ? 'bg-cyan-600 text-white border-cyan-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <FlipVertical2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      addedImages: prev.addedImages.map((im) =>
                        im.id === selectedImg.id ? { ...im, lockAspect: im.lockAspect === false } : im
                      ),
                    }))
                  }
                  title={selectedImg.lockAspect !== false ? t.editor.lockAspect : t.editor.freeAspect}
                  className={`px-2 py-1 rounded-lg border flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    selectedImg.lockAspect === false
                      ? 'bg-amber-500 text-white border-amber-500 font-semibold'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {selectedImg.lockAspect === false ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      addedImages: prev.addedImages.map((im) =>
                        im.id === selectedImg.id
                          ? { ...im, x: Math.max(0, Math.round((pageSize.width - im.width) / 2)) }
                          : im
                      ),
                    }))
                  }
                  title={t.editor.centerH}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold whitespace-nowrap shrink-0"
                >
                  ↔
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetW = Math.max(80, Math.round(pageSize.width - 48));
                    const targetH = Math.max(24, Math.round((targetW / Math.max(1, selectedImg.width)) * selectedImg.height));
                    commitState((prev) => ({
                      ...prev,
                      addedImages: prev.addedImages.map((im) =>
                        im.id === selectedImg.id ? { ...im, x: 24, width: targetW, height: targetH } : im
                      ),
                    }));
                  }}
                  title={t.editor.fitPageWidth}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const steps = [1, 0.75, 0.5, 0.25];
                    const cur = selectedImg.opacity ?? 1;
                    const idx = steps.findIndex((s) => Math.abs(s - cur) < 0.08);
                    const nextOp = steps[(idx + 1) % steps.length];
                    commitState((prev) => ({
                      ...prev,
                      addedImages: prev.addedImages.map((im) =>
                        im.id === selectedImg.id ? { ...im, opacity: nextOp } : im
                      ),
                    }));
                  }}
                  title={t.editor.opacity}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono-nums text-[11px] font-semibold whitespace-nowrap shrink-0"
                >
                  {Math.round((selectedImg.opacity ?? 1) * 100)}%
                </button>
                <button
                  type="button"
                  onClick={openImagePicker}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <ImagePlus className="w-3.5 h-3.5" /> +
                </button>
                <button
                  type="button"
                  onClick={duplicateSelectedElement}
                  title={t.editor.duplicate}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                {renderLayerControls(selectedImg.layerPlacement === 'behind')}
                <button
                  type="button"
                  onClick={() => {
                    commitState((prev) => ({
                      ...prev,
                      addedImages: prev.addedImages.filter((im) => im.id !== selectedImg.id),
                    }));
                    setSelectedElement(null);
                  }}
                  aria-label="Delete selected image"
                  className="px-2 py-1 rounded-lg bg-rose-500 text-white shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedElement(null)}
                  className="ml-auto px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap shrink-0"
                >
                  {t.editor.doneSelect}
                </button>
              </div>
            ) : selectedTextBox ? (
              <div className="flex items-center gap-1.5 w-full">
                <button
                  type="button"
                  onClick={() => openEditAddedTextBox(selectedTextBox)}
                  className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Pencil className="w-3 h-3" /> {language === 'bn' ? 'এডিট' : 'Edit'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      addedTexts: prev.addedTexts.map((tb) =>
                        tb.id === selectedTextBox.id ? { ...tb, fontSize: Math.min(64, tb.fontSize + 2) } : tb
                      ),
                    }))
                  }
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold shrink-0"
                >
                  A+
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      addedTexts: prev.addedTexts.map((tb) =>
                        tb.id === selectedTextBox.id ? { ...tb, fontSize: Math.max(8, tb.fontSize - 2) } : tb
                      ),
                    }))
                  }
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold shrink-0"
                >
                  A-
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      addedTexts: prev.addedTexts.map((tb) =>
                        tb.id === selectedTextBox.id ? { ...tb, bold: !tb.bold } : tb
                      ),
                    }))
                  }
                  className={`px-2 py-1 rounded-lg border shrink-0 ${
                    selectedTextBox.bold
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      addedTexts: prev.addedTexts.map((tb) =>
                        tb.id === selectedTextBox.id ? { ...tb, italic: !tb.italic } : tb
                      ),
                    }))
                  }
                  className={`px-2 py-1 rounded-lg border shrink-0 ${
                    selectedTextBox.italic
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      addedTexts: prev.addedTexts.map((tb) =>
                        tb.id === selectedTextBox.id ? { ...tb, rotation: ((tb.rotation || 0) + 90) % 360 } : tb
                      ),
                    }))
                  }
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <RotateCw className="w-3 h-3" /> 90°
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      addedTexts: prev.addedTexts.map((tb) =>
                        tb.id === selectedTextBox.id ? { ...tb, color: activeColor } : tb
                      ),
                    }))
                  }
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: activeColor }} />
                  {language === 'bn' ? 'রঙ' : 'Color'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCopiedTextFormat({
                      fontSize: selectedTextBox.fontSize,
                      fontFamily: selectedTextBox.fontFamily,
                      color: selectedTextBox.color,
                      bold: selectedTextBox.bold,
                      italic: selectedTextBox.italic,
                      underline: selectedTextBox.underline,
                      align: selectedTextBox.align,
                    });
                    setFormatPainterActive(true);
                    flashStatus(
                      language === 'bn'
                        ? 'স্টাইল কপি হয়েছে — অন্য টেক্সটে ট্যাপ করুন'
                        : 'Style copied — tap any text box or PDF text line to apply',
                      2200
                    );
                  }}
                  title={language === 'bn' ? 'ফরম্যাট পেইন্টার' : 'Copy Format Style'}
                  className={`px-2 py-1 rounded-lg border flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    formatPainterActive
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Paintbrush className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{language === 'bn' ? 'স্টাইল' : 'Painter'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopySelected}
                  title={language === 'bn' ? 'কপি (Ctrl+C)' : 'Copy (Ctrl+C)'}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                {renderLayerControls(selectedTextBox.layerPlacement === 'behind')}
                <button
                  type="button"
                  onClick={() => {
                    commitState((prev) => ({
                      ...prev,
                      addedTexts: prev.addedTexts.filter((tb) => tb.id !== selectedTextBox.id),
                    }));
                    setSelectedElement(null);
                  }}
                  aria-label="Delete text box"
                  className="px-2 py-1 rounded-lg bg-rose-500 text-white shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedElement(null)}
                  className="ml-auto px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap shrink-0"
                >
                  {t.editor.doneSelect}
                </button>
              </div>
            ) : selectedAnn ? (
              <div className="flex items-center gap-1.5 w-full">
                <span className="font-bold text-[#142B4A] dark:text-cyan-300 capitalize whitespace-nowrap shrink-0 px-1">
                  {selectedAnn.kind}
                </span>
                {selectedAnn.kind === 'sticky' && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditStickyNote(selectedAnn)}
                      className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Pencil className="w-3 h-3" /> {language === 'bn' ? 'এডিট' : 'Edit'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitState((prev) => ({
                          ...prev,
                          annotations: prev.annotations.map((an) =>
                            an.id === selectedAnn.id ? { ...an, fontSize: Math.min(22, (an.fontSize || 10) + 1.5) } : an
                          ),
                        }))
                      }
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold shrink-0"
                    >
                      A+
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitState((prev) => ({
                          ...prev,
                          annotations: prev.annotations.map((an) =>
                            an.id === selectedAnn.id ? { ...an, fontSize: Math.max(7, (an.fontSize || 10) - 1.5) } : an
                          ),
                        }))
                      }
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold shrink-0"
                    >
                      A-
                    </button>
                    {STICKY_THEMES.slice(0, 4).map((th) => (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() =>
                          commitState((prev) => ({
                            ...prev,
                            annotations: prev.annotations.map((an) =>
                              an.id === selectedAnn.id ? { ...an, fillColor: th.bg, color: th.accent } : an
                            ),
                          }))
                        }
                        title={th.name}
                        style={{ backgroundColor: th.bg, borderColor: th.accent }}
                        className="w-5 h-5 rounded-full border shrink-0"
                      />
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        commitState((prev) => ({
                          ...prev,
                          annotations: prev.annotations.map((an) => {
                            if (an.id !== selectedAnn.id) return an;
                            if (an.stickyArrow && an.stickyArrow !== 'none') {
                              return { ...an, stickyArrow: 'none', stickyTipX: undefined, stickyTipY: undefined };
                            }
                            const boxW = Math.max(84, an.width || 165);
                            const boxH = Math.max(44, an.height || 76);
                            const tip = computeDefaultStickyTip(an.x, an.y, boxW, boxH, 'top-left', 44, pageSize.width, pageSize.height);
                            return { ...an, stickyArrow: 'top-left', stickyTipX: tip.tipX, stickyTipY: tip.tipY };
                          }),
                        }))
                      }
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0"
                    >
                      {selectedAnn.stickyArrow === 'none'
                        ? (language === 'bn' ? 'তীর যুক্ত' : '+ Arrow')
                        : (language === 'bn' ? 'তীর বাদ' : 'No Arrow')}
                    </button>
                  </>
                )}
                {selectedAnn.kind === 'stamp' && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditStamp(selectedAnn)}
                      className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Pencil className="w-3 h-3" /> {language === 'bn' ? 'এডিট' : 'Edit'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitState((prev) => ({
                          ...prev,
                          annotations: prev.annotations.map((an) => {
                            if (an.id !== selectedAnn.id) return an;
                            const nextFs = Math.min(24, (an.fontSize || 10) + 2);
                            const scaleF = nextFs / (an.fontSize || 10);
                            return {
                              ...an,
                              fontSize: nextFs,
                              width: Math.round((an.width || 96) * scaleF),
                              height: Math.round((an.height || 28) * scaleF),
                            };
                          }),
                        }))
                      }
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold shrink-0"
                    >
                      A+
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitState((prev) => ({
                          ...prev,
                          annotations: prev.annotations.map((an) => {
                            if (an.id !== selectedAnn.id) return an;
                            const nextFs = Math.max(8, (an.fontSize || 10) - 2);
                            const scaleF = nextFs / (an.fontSize || 10);
                            return {
                              ...an,
                              fontSize: nextFs,
                              width: Math.max(72, Math.round((an.width || 96) * scaleF)),
                              height: Math.max(22, Math.round((an.height || 28) * scaleF)),
                            };
                          }),
                        }))
                      }
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold shrink-0"
                    >
                      A-
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitState((prev) => ({
                          ...prev,
                          annotations: prev.annotations.map((an) =>
                            an.id === selectedAnn.id ? { ...an, rotation: ((an.rotation || 0) + 90) % 360 } : an
                          ),
                        }))
                      }
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center gap-1 shrink-0"
                    >
                      <RotateCw className="w-3 h-3" /> 90°
                    </button>
                  </>
                )}
                {selectedAnn.kind === 'signature' && (
                  <button
                    type="button"
                    onClick={() =>
                      commitState((prev) => ({
                        ...prev,
                        annotations: prev.annotations.map((an) =>
                          an.id === selectedAnn.id ? { ...an, rotation: ((an.rotation || 0) + 90) % 360 } : an
                        ),
                      }))
                    }
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center gap-1 shrink-0"
                  >
                    <RotateCw className="w-3 h-3" /> 90°
                  </button>
                )}
                {selectedAnn.kind === 'formField' && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditFormField(selectedAnn)}
                      className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Pencil className="w-3 h-3" /> {language === 'bn' ? 'ফিল্ড এডিট' : 'Edit Field'}
                    </button>
                    {(['text', 'checkbox', 'dropdown'] as const).map((ft) => (
                      <button
                        key={ft}
                        type="button"
                        onClick={() =>
                          commitState((prev) => ({
                            ...prev,
                            annotations: prev.annotations.map((an) =>
                              an.id === selectedAnn.id
                                ? {
                                    ...an,
                                    fieldType: ft,
                                    fieldDefault: ft === 'checkbox' ? 'false' : an.fieldDefault || '',
                                    fieldOptions:
                                      ft === 'dropdown' && (!an.fieldOptions || an.fieldOptions.length === 0)
                                        ? ['Option 1', 'Option 2']
                                        : an.fieldOptions,
                                  }
                                : an
                            ),
                          }))
                        }
                        className={`px-2 py-1 rounded-lg border capitalize text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                          (selectedAnn.fieldType || 'text') === ft
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {ft === 'checkbox' ? 'Check' : ft === 'dropdown' ? 'List' : 'Text'}
                      </button>
                    ))}
                  </>
                )}
                {selectedAnn.kind === 'whiteout' && (
                  <>
                    {(['#FFFFFF', '#F8FAFC', '#FEFCE8'] as const).map((wc) => (
                      <button
                        key={wc}
                        type="button"
                        onClick={() =>
                          commitState((prev) => ({
                            ...prev,
                            annotations: prev.annotations.map((an) =>
                              an.id === selectedAnn.id ? { ...an, color: wc, fillColor: wc } : an
                            ),
                          }))
                        }
                        style={{ backgroundColor: wc }}
                        className="w-5 h-5 rounded-full border border-slate-400 shrink-0"
                        aria-label={`Whiteout color ${wc}`}
                      />
                    ))}
                  </>
                )}
                {selectedAnn.kind === 'arrow' && (
                  <button
                    type="button"
                    onClick={() =>
                      commitState((prev) => ({
                        ...prev,
                        annotations: prev.annotations.map((an) => {
                          if (an.id !== selectedAnn.id) return an;
                          const order: Array<'single' | 'double' | 'line'> = ['single', 'double', 'line'];
                          const cur = an.arrowStyle || 'single';
                          return { ...an, arrowStyle: order[(order.indexOf(cur) + 1) % order.length] };
                        }),
                      }))
                    }
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0"
                  >
                    {(selectedAnn.arrowStyle || 'single') === 'double'
                      ? t.editor.arrowDouble
                      : (selectedAnn.arrowStyle || 'single') === 'line'
                      ? t.editor.arrowLine
                      : t.editor.arrowSingle}
                  </button>
                )}
                {(selectedAnn.kind === 'rect' || selectedAnn.kind === 'circle' || selectedAnn.kind === 'arrow') && (
                  <button
                    type="button"
                    onClick={() =>
                      commitState((prev) => ({
                        ...prev,
                        annotations: prev.annotations.map((an) =>
                          an.id === selectedAnn.id
                            ? { ...an, lineStyle: an.lineStyle === 'dashed' ? 'solid' : 'dashed' }
                            : an
                        ),
                      }))
                    }
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0"
                  >
                    {selectedAnn.lineStyle === 'dashed' ? t.editor.dashed : t.editor.solid}
                  </button>
                )}
                {(selectedAnn.kind === 'rect' || selectedAnn.kind === 'circle') && (
                  <button
                    type="button"
                    onClick={() =>
                      commitState((prev) => ({
                        ...prev,
                        annotations: prev.annotations.map((an) =>
                          an.id === selectedAnn.id ? { ...an, fillColor: an.fillColor ? undefined : an.color } : an
                        ),
                      }))
                    }
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <PaintBucket className="w-3 h-3" /> {t.editor.fillShape}
                  </button>
                )}
                {(selectedAnn.kind === 'freehand' ||
                  selectedAnn.kind === 'rect' ||
                  selectedAnn.kind === 'circle' ||
                  selectedAnn.kind === 'arrow' ||
                  selectedAnn.kind === 'underline' ||
                  selectedAnn.kind === 'strikethrough') && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        commitState((prev) => ({
                          ...prev,
                          annotations: prev.annotations.map((an) =>
                            an.id === selectedAnn.id
                              ? { ...an, strokeWidth: Math.min(18, (an.strokeWidth || 2.5) + 1.5) }
                              : an
                          ),
                        }))
                      }
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0"
                    >
                      + px
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitState((prev) => ({
                          ...prev,
                          annotations: prev.annotations.map((an) =>
                            an.id === selectedAnn.id
                              ? { ...an, strokeWidth: Math.max(1, (an.strokeWidth || 2.5) - 1.5) }
                              : an
                          ),
                        }))
                      }
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0"
                    >
                      - px
                    </button>
                  </>
                )}
                {selectedAnn.kind !== 'whiteout' &&
                  selectedAnn.kind !== 'redact' &&
                  selectedAnn.kind !== 'signature' && (
                  <button
                    type="button"
                    onClick={() =>
                      commitState((prev) => ({
                        ...prev,
                        annotations: prev.annotations.map((an) =>
                          an.id === selectedAnn.id
                            ? {
                                ...an,
                                color: activeColor,
                                fillColor:
                                  an.kind === 'sticky' ? an.fillColor : an.fillColor ? activeColor : undefined,
                              }
                            : an
                        ),
                      }))
                    }
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: activeColor }} />
                    {language === 'bn' ? 'রঙ' : 'Color'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopySelected}
                  title={language === 'bn' ? 'কপি (Ctrl+C)' : 'Copy (Ctrl+C)'}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={duplicateSelectedElement}
                  title={t.editor.duplicate}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shrink-0"
                >
                  +1
                </button>
                {renderLayerControls(selectedAnn.layerPlacement === 'behind')}
                <button
                  type="button"
                  onClick={() => {
                    commitState((prev) => ({
                      ...prev,
                      annotations: prev.annotations.filter((an) => an.id !== selectedAnn.id),
                    }));
                    setSelectedElement(null);
                  }}
                  aria-label="Delete annotation"
                  className="px-2 py-1 rounded-lg bg-rose-500 text-white shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedElement(null)}
                  className="ml-auto px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap shrink-0"
                >
                  {t.editor.doneSelect}
                </button>
              </div>
            ) : (activeTool === 'select' || activeTool === 'addImage') ? (
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate">
                  {activeTool === 'select' ? t.editor.lassoHint : t.editor.tapSelectedHint}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMultiSelectMode((v) => !v)}
                    className={`px-2 py-1 rounded-lg font-semibold flex items-center gap-1 whitespace-nowrap border ${
                      multiSelectMode
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <CheckSquare className="w-3.5 h-3.5" /> {t.editor.multiSelect}
                  </button>
                  <button
                    type="button"
                    onClick={selectAllOnCurrentPage}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold flex items-center gap-1 whitespace-nowrap"
                  >
                    <CheckCheck className="w-3.5 h-3.5" /> {t.editor.selectAllOnPage}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLayerPanel(true)}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Layers className="w-3.5 h-3.5 text-[#2563EB]" /> {t.editor.layersBtn} ({unifiedPageItems.length})
                  </button>
                  <button
                    type="button"
                    onClick={openImagePicker}
                    className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white font-semibold flex items-center gap-1 whitespace-nowrap"
                  >
                    <ImagePlus className="w-3.5 h-3.5" /> {t.editor.tapChooseImage}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedElement(null);
                      setActiveTool('addText');
                      flashStatus(t.editor.tapToPlaceText, 2000);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold flex items-center gap-1 whitespace-nowrap"
                  >
                    <TypeIcon className="w-3.5 h-3.5" /> + {t.editor.tools.addText}
                  </button>
                  {copiedElements.length > 0 && (
                    <button
                      type="button"
                      onClick={handlePasteCopied}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold flex items-center gap-1 whitespace-nowrap"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      {language === 'bn' ? `পেস্ট (${copiedElements.length})` : `Paste (${copiedElements.length})`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedElement(null);
                      setActiveTool('sticky');
                      flashStatus(t.editor.tapToPlaceSticky, 2000);
                    }}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold whitespace-nowrap"
                  >
                    + {t.editor.tools.sticky}
                  </button>
                </div>
              </div>
            ) : activeTool === 'addText' || activeTool === 'sticky' ? (
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-[11px] font-semibold text-[#2563EB] dark:text-cyan-300 truncate">
                  {activeTool === 'addText' ? t.editor.tapToPlaceText : t.editor.tapToPlaceSticky}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setKeepToolActive((v) => !v)}
                    className={`px-2 py-1 rounded-lg font-semibold text-[11px] border whitespace-nowrap ${
                      keepToolActive
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t.editor.keepToolActive}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTool('select')}
                    className="px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap"
                  >
                    {t.editor.doneSelect}
                  </button>
                </div>
              </div>
            ) : activeTool === 'editText' ? (
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-[11px] font-mono-nums font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap flex items-center gap-1">
                  {ocrScanning && <Loader2 className="w-3 h-3 animate-spin text-cyan-600" />}
                  {displayedTextRuns.length} {language === 'bn' ? 'লাইন' : 'lines'}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setMoveTextMode((v) => {
                        const next = !v;
                        if (next) setEditBoxDrawMode(false);
                        return next;
                      });
                    }}
                    className={`px-2.5 py-1 rounded-lg font-semibold whitespace-nowrap border flex items-center gap-1 ${
                      moveTextMode
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Move className="w-3 h-3" />
                    {t.editor.moveTextMode}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditBoxDrawMode((v) => {
                        const next = !v;
                        if (next) setMoveTextMode(false);
                        return next;
                      });
                    }}
                    className={`px-2.5 py-1 rounded-lg font-semibold whitespace-nowrap border flex items-center gap-1 ${
                      editBoxDrawMode
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Square className="w-3 h-3" />
                    {language === 'bn' ? 'বক্স এঁকে এডিট' : 'Box Select'}
                  </button>
                  <button
                    type="button"
                    disabled={ocrScanning}
                    onClick={handleScanMissingTextOcr}
                    className="px-2.5 py-1 rounded-lg font-semibold whitespace-nowrap bg-cyan-600 text-white disabled:opacity-60 flex items-center gap-1"
                  >
                    {ocrScanning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ScanText className="w-3.5 h-3.5" />
                    )}
                    {language === 'bn' ? 'সব টেক্সট ধরুন (OCR)' : 'Scan Missing Text'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoveTextMode(false);
                      setEditBoxDrawMode(false);
                      setActiveTool('select');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap"
                  >
                    {t.editor.doneSelect}
                  </button>
                </div>
              </div>
            ) : activeTool === 'draw' ? (
              <div className="flex items-center gap-2 w-full justify-between">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setDrawMode('pen');
                      setPenOpacity(1);
                    }}
                    className={`px-2 py-1 rounded-lg font-semibold whitespace-nowrap ${
                      drawMode === 'pen'
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t.editor.penSolid}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawMode('marker');
                      setPenOpacity(0.42);
                    }}
                    className={`px-2 py-1 rounded-lg font-semibold whitespace-nowrap ${
                      drawMode === 'marker'
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t.editor.penMarker}
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  {[1.5, 3, 6, 10, 16].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setStrokeWidth(sz)}
                      title={`${sz}px`}
                      className={`h-7 min-w-[26px] px-1 rounded-lg flex items-center justify-center border ${
                        strokeWidth === sz
                          ? 'bg-[#2563EB]/15 border-[#2563EB] text-[#2563EB]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <span
                        className="rounded-full inline-block"
                        style={{
                          width: Math.min(14, Math.max(3, sz)),
                          height: Math.min(14, Math.max(3, sz)),
                          backgroundColor: activeColor,
                          opacity: penOpacity,
                        }}
                      />
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {[1, 0.7, 0.42].map((op) => (
                    <button
                      key={op}
                      type="button"
                      onClick={() => setPenOpacity(op)}
                      className={`px-1.5 py-1 rounded-lg font-mono-nums text-[10px] border ${
                        Math.abs(penOpacity - op) < 0.05
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {Math.round(op * 100)}%
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10.5px] font-semibold cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={stylusPalmRejection}
                    onChange={(e) => setStylusPalmRejection(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#2563EB]"
                  />
                  <span>{language === 'bn' ? 'পাম রিজেক্ট' : 'Stylus Only'}</span>
                </label>
                {pageErasableCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      commitState((prev) => ({
                        ...prev,
                        annotations: prev.annotations.filter(
                          (a) => a.pageNumber !== pageNumber || a.kind !== 'freehand'
                        ),
                      }))
                    }
                    className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 font-semibold whitespace-nowrap shrink-0"
                  >
                    {t.editor.clearPageAnnots}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTool('select')}
                  className="px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap shrink-0"
                >
                  {t.editor.doneSelect}
                </button>
              </div>
            ) : activeTool === 'eraser' ? (
              <div className="flex items-center justify-between gap-2 w-full">
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEraserIncludeAll(false)}
                    className={`px-2 py-1 rounded-lg font-semibold text-[11px] whitespace-nowrap border ${
                      !eraserIncludeAll
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t.editor.eraserInkOnly}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEraserIncludeAll(true)}
                    className={`px-2 py-1 rounded-lg font-semibold text-[11px] whitespace-nowrap border ${
                      eraserIncludeAll
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t.editor.eraserAllOverlays}
                  </button>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {[10, 18, 28].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setEraserRadius(r)}
                      className={`px-2 py-1 rounded-lg font-mono-nums text-[11px] border ${
                        eraserRadius === r
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {r}px
                    </button>
                  ))}
                  {(pageErasableCount > 0 || (eraserIncludeAll && (pageAddedTexts.length > 0 || pageAddedImages.length > 0))) && (
                    <button
                      type="button"
                      onClick={() =>
                        commitState((prev) => ({
                          ...prev,
                          annotations: prev.annotations.filter(
                            (a) => a.pageNumber !== pageNumber || !isErasableAnnotation(a, eraserIncludeAll)
                          ),
                          addedTexts: eraserIncludeAll
                            ? prev.addedTexts.filter((tb) => tb.pageNumber !== pageNumber)
                            : prev.addedTexts,
                          addedImages: eraserIncludeAll
                            ? prev.addedImages.filter((im) => im.pageNumber !== pageNumber)
                            : prev.addedImages,
                        }))
                      }
                      className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 font-semibold whitespace-nowrap"
                    >
                      {t.editor.clearPageAnnots}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTool('select')}
                    className="px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap"
                  >
                    {t.editor.doneSelect}
                  </button>
                </div>
              </div>
            ) : activeTool === 'redact' ? (
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <EyeOff className="w-3.5 h-3.5 shrink-0" />
                  {language === 'bn'
                    ? 'স্থায়ী গোপন (Redact): সেভ করলে নিচের লেখা চিরতরে মুছে যাবে'
                    : 'Permanent Redact: drags black box & erases underlying text on Save'}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTool('select')}
                  className="px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap shrink-0"
                >
                  {t.editor.doneSelect}
                </button>
              </div>
            ) : activeTool === 'whiteout' ? (
              <div className="flex items-center justify-between gap-2 w-full">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 font-semibold whitespace-nowrap">
                    {t.editor.whiteoutBg}
                  </span>
                  {(['#FFFFFF', '#F8FAFC', '#FEFCE8'] as const).map((wc) => (
                    <button
                      key={wc}
                      type="button"
                      onClick={() => {
                        setWhiteoutColor(wc);
                        setEyedropperActive(false);
                      }}
                      style={{ backgroundColor: wc }}
                      className={`w-6 h-6 rounded-full border-2 shrink-0 ${
                        whiteoutColor.toUpperCase() === wc
                          ? 'border-[#2563EB] scale-110'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                      aria-label={`Whiteout ${wc}`}
                    />
                  ))}
                  <input
                    type="color"
                    value={whiteoutColor}
                    onChange={(e) => {
                      setWhiteoutColor(e.target.value.toUpperCase());
                      setEyedropperActive(false);
                    }}
                    className="w-6 h-6 rounded-full border border-slate-300 dark:border-slate-600 cursor-pointer p-0 bg-transparent shrink-0"
                  />
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEyedropperActive((v) => !v)}
                    className={`px-2 py-1 rounded-lg font-semibold text-[11px] whitespace-nowrap flex items-center gap-1 border ${
                      eyedropperActive
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Droplet className="w-3.5 h-3.5" />
                    {t.editor.pickFromPage}
                  </button>
                  <button
                    type="button"
                    onClick={() => setKeepToolActive((v) => !v)}
                    className={`px-2 py-1 rounded-lg font-semibold text-[11px] border whitespace-nowrap ${
                      keepToolActive
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t.editor.keepToolActive}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTool('select')}
                    className="px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap"
                  >
                    {t.editor.doneSelect}
                  </button>
                </div>
              </div>
            ) : (activeTool === 'rect' || activeTool === 'circle' || activeTool === 'arrow' || activeTool === 'underline' || activeTool === 'strike') ? (
              <div className="flex items-center justify-between gap-2 w-full">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 font-semibold">{t.editor.thickness}:</span>
                  {[1.5, 2.5, 4, 7].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setStrokeWidth(sz)}
                      className={`px-2 py-1 rounded-lg font-mono-nums text-[11px] border ${
                        strokeWidth === sz
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
                {activeTool === 'arrow' && (
                  <div className="flex items-center gap-1">
                    {([
                      { id: 'single', label: t.editor.arrowSingle },
                      { id: 'double', label: t.editor.arrowDouble },
                      { id: 'line', label: t.editor.arrowLine },
                    ] as const).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setArrowStyle(st.id)}
                        className={`px-2 py-1 rounded-lg font-semibold text-[11px] whitespace-nowrap border ${
                          arrowStyle === st.id
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                )}
                {(activeTool === 'rect' || activeTool === 'circle' || activeTool === 'arrow') && (
                  <button
                    type="button"
                    onClick={() => setLineStyle((s) => (s === 'solid' ? 'dashed' : 'solid'))}
                    className={`px-2 py-1 rounded-lg font-semibold text-[11px] whitespace-nowrap border ${
                      lineStyle === 'dashed'
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {lineStyle === 'dashed' ? t.editor.dashed : t.editor.solid}
                  </button>
                )}
                {(activeTool === 'rect' || activeTool === 'circle') && (
                  <button
                    type="button"
                    onClick={() => setShapeFilled((f) => !f)}
                    className={`px-2 py-1 rounded-lg font-semibold flex items-center gap-1 whitespace-nowrap border ${
                      shapeFilled
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <PaintBucket className="w-3.5 h-3.5" /> {t.editor.fillShape}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setKeepToolActive((v) => !v)}
                  className={`px-2 py-1 rounded-lg font-semibold text-[11px] border whitespace-nowrap shrink-0 ${
                    keepToolActive
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {t.editor.keepToolActive}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTool('select')}
                  className="px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap shrink-0"
                >
                  {t.editor.doneSelect}
                </button>
              </div>
            ) : activeTool === 'highlight' ? (
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                  {t.editor.tools.highlight} · {t.editor.opacity}:
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {[0.25, 0.36, 0.55].map((op) => (
                    <button
                      key={op}
                      type="button"
                      onClick={() => setHighlightOpacity(op)}
                      className={`px-2 py-1 rounded-lg font-mono-nums text-[11px] border ${
                        highlightOpacity === op
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {Math.round(op * 100)}%
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setKeepToolActive((v) => !v)}
                    className={`px-2 py-1 rounded-lg font-semibold text-[11px] border whitespace-nowrap ${
                      keepToolActive
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t.editor.keepToolActive}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTool('select')}
                    className="px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap"
                  >
                    {t.editor.doneSelect}
                  </button>
                </div>
              </div>
            ) : activeTool === 'stamp' ? (
              <div className="flex items-center gap-1.5 w-full">
                {STAMP_PRESETS.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => {
                      setStampPreset(sp.id);
                      setActiveColor(sp.color);
                    }}
                    className={`px-2 py-1 rounded-lg font-bold text-[10px] border whitespace-nowrap ${
                      stampPreset === sp.id
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setStampSolidFill((v) => !v)}
                  className={`px-2 py-1 rounded-lg font-semibold text-[10px] border whitespace-nowrap ${
                    stampSolidFill
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {stampSolidFill ? t.editor.stampSolid : t.editor.stampOutline}
                </button>
                <input
                  type="text"
                  value={customStampText}
                  onFocus={() => setStampPreset('CUSTOM')}
                  onChange={(e) => {
                    setStampPreset('CUSTOM');
                    setCustomStampText(e.target.value);
                  }}
                  placeholder={language === 'bn' ? 'কাস্টম...' : 'Custom...'}
                  className="h-7 w-20 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => setKeepToolActive((v) => !v)}
                  className={`px-2 py-1 rounded-lg font-semibold text-[11px] border whitespace-nowrap shrink-0 ${
                    keepToolActive
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {t.editor.keepToolActive}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTool('select')}
                  className="px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap shrink-0"
                >
                  {t.editor.doneSelect}
                </button>
              </div>
            ) : activeTool === 'signature' ? (
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  {pendingSig ? t.editor.tapToPlaceSig : ''}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowSigModal(true)}
                    className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white font-semibold whitespace-nowrap"
                  >
                    {t.editor.changeSig}
                  </button>
                  <button
                    type="button"
                    onClick={() => setKeepToolActive((v) => !v)}
                    className={`px-2 py-1 rounded-lg font-semibold text-[11px] border whitespace-nowrap ${
                      keepToolActive
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t.editor.keepToolActive}
                  </button>
              <button
                type="button"
                onClick={() => setActiveTool('select')}
                className="px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap"
              >
                {t.editor.doneSelect}
              </button>
            </div>
          </div>
        ) : activeTool === 'formField' ? (
          <div className="flex items-center justify-between gap-2 w-full">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 whitespace-nowrap flex items-center gap-1">
                <FormInput className="w-3.5 h-3.5" />
                {language === 'bn' ? 'ফর্ম ফিল্ড:' : 'AcroForm:'}
              </span>
              {([
                { id: 'text', label: language === 'bn' ? 'টেক্সট ইনপুট' : 'Text Box' },
                { id: 'checkbox', label: language === 'bn' ? 'চেকবক্স' : 'Checkbox' },
                { id: 'dropdown', label: language === 'bn' ? 'ড্রপডাউন' : 'Dropdown' },
              ] as const).map((ft) => (
                <button
                  key={ft.id}
                  type="button"
                  onClick={() => setFormFieldType(ft.id)}
                  className={`px-2 py-1 rounded-lg font-semibold text-[11px] border whitespace-nowrap ${
                    formFieldType === ft.id
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {ft.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setKeepToolActive((v) => !v)}
                className={`px-2 py-1 rounded-lg font-semibold text-[11px] border whitespace-nowrap ${
                  keepToolActive
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                }`}
              >
                {t.editor.keepToolActive}
              </button>
              <button
                type="button"
                onClick={() => setActiveTool('select')}
                className="px-2.5 py-1 rounded-lg bg-[#142B4A] text-white font-semibold whitespace-nowrap"
              >
                {t.editor.doneSelect}
              </button>
            </div>
          </div>
        ) : null}
          </div>
        )}

        {/* Mobile/Tablet Quick Page + Palette + Tool Row (Windows uses Top Ribbon + Status Bar) */}
        {!isDesktopMode && (
          <>
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                  disabled={pageNumber <= 1}
                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPageJumpInput(String(pageNumber));
                    setShowPageJump((v) => !v);
                  }}
                  className="text-xs font-mono-nums px-1.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {pageNumber}/{doc.pageCount}
                </button>
                <button
                  onClick={() => setPageNumber((p) => Math.min(doc.pageCount, p + 1))}
                  disabled={pageNumber >= doc.pageCount}
                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 px-1">
                {PALETTE_COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setActiveColor(c)}
                    className={`w-5 h-5 rounded-full border-2 shrink-0 ${
                      activeColor.toLowerCase() === c.toLowerCase()
                        ? 'border-slate-900 dark:border-white scale-115'
                        : 'border-slate-300/60 dark:border-slate-700'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Color ${c}`}
                  />
                ))}
                <input
                  type="color"
                  value={activeColor}
                  onChange={(e) => setActiveColor(e.target.value)}
                  aria-label="Custom color"
                  className="w-6 h-6 rounded-full border border-slate-300 dark:border-slate-600 cursor-pointer shrink-0 p-0 bg-transparent"
                />
              </div>

              <button
                onClick={() => handleSave('copy')}
                disabled={saving}
                className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
              >
                {t.editor.saveCopy}
              </button>
            </div>

            <div className="flex items-center gap-1.5 px-2.5 py-2">
              <button
                type="button"
                onClick={() => setShowToolGrid((v) => !v)}
                title={t.editor.allTools}
                aria-label={t.editor.allTools}
                className={`min-h-[42px] min-w-[42px] px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-semibold shrink-0 border transition-colors ${
                  showToolGrid
                    ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1 shrink-0 border-r border-slate-200 dark:border-slate-700 pr-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowToolGrid(false);
                    setShowLayerPanel((v) => !v);
                  }}
                  title={t.editor.layersPanel}
                  aria-label={t.editor.layersPanel}
                  className={`min-h-[42px] px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-semibold border transition-colors ${
                    showLayerPanel
                      ? 'bg-[#4F46E5] text-white border-[#4F46E5] shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Layers className="w-4 h-4" />
                  {unifiedPageItems.length > 0 && (
                    <span
                      className={`text-[10px] font-mono-nums font-bold px-1 rounded ${
                        showLayerPanel ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {unifiedPageItems.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setRadialMenu({
                      open: true,
                      x: typeof window !== 'undefined' ? window.innerWidth / 2 : 300,
                      y: typeof window !== 'undefined' ? window.innerHeight - 170 : 400,
                    })
                  }
                  title={language === 'bn' ? 'র‍্যাডিয়াল কুইক টুলস' : 'Radial Quick Tools'}
                  aria-label={language === 'bn' ? 'র‍্যাডিয়াল কুইক টুলস' : 'Radial Quick Tools'}
                  className="min-h-[42px] min-w-[38px] px-2 rounded-xl flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                >
                  <Sparkles className="w-4 h-4 text-[#4F46E5]" />
                </button>
              </div>

              <div
                role="toolbar"
                aria-label="PDF editor tools"
                onKeyDown={handleToolbarArrowKeyDown}
                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-1"
              >
                {toolsList.map((tool) => {
                  const active = activeTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      onClick={() => {
                        setShowToolGrid(false);
                        setEyedropperActive(false);
                        if (tool.id === 'addImage') {
                          openImagePicker();
                          return;
                        }
                        setSelectedElement(null);
                        if (tool.id === 'signature') {
                          setActiveTool('signature');
                          if (!pendingSig) setShowSigModal(true);
                          else flashStatus(t.editor.tapToPlaceSig, 2200);
                          return;
                        }
                        if (tool.id === 'highlight' && activeColor === '#2563EB') {
                          setActiveColor('#FACC15');
                        }
                        if (tool.id === 'stamp') {
                          flashStatus(t.editor.tapToPlaceStamp, 2000);
                        } else if (tool.id === 'addText') {
                          flashStatus(t.editor.tapToPlaceText, 2000);
                        } else if (tool.id === 'sticky') {
                          flashStatus(t.editor.tapToPlaceSticky, 2000);
                        }
                        setActiveTool(tool.id);
                      }}
                      className={`min-h-[42px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-[#4F46E5] text-white shadow-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {tool.icon}
                      <span>{tool.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
      )}

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        onChange={handleImageFileSelect}
        className="hidden"
      />

      {/* Inline text runs, text boxes, sticky notes, and stamps now edit directly on-canvas */}

      <SignatureModal
        open={showSigModal}
        language={language}
        onClose={() => setShowSigModal(false)}
        onSelectSignature={(sig) => {
          setPendingSig(sig);
          setShowSigModal(false);
          flashStatus(t.editor.tapToPlaceSig, 3000);
        }}
      />

      {/* In-place image crop & adjustments happen directly on canvas and in the Objects properties panel */}

      {/* Interactive Layer & Z-Order Panel */}
      <EditorLayerPanel
        open={showLayerPanel}
        language={language}
        dockSide={panelDockSide}
        pageNumber={pageNumber}
        frontItems={frontPageItems}
        behindItems={behindPageItems}
        selectedElements={selectedElements}
        onClose={() => setShowLayerPanel(false)}
        onSelectLayer={handleSelectLayerFromPanel}
        onToggleVisibility={handleToggleLayerVisibility}
        onToggleLock={handleToggleLayerLock}
        onDeleteLayer={handleDeleteSingleLayer}
        onReorderLayers={handleReorderLayers}
        onGroupSelected={groupSelectedElements}
        onUngroupSelected={ungroupSelectedElements}
        onDuplicateSelected={duplicateSelectedElement}
        onDeleteSelected={batchDeleteSelected}
      />

      {/* Interactive form fields edit directly on-canvas and in the Objects properties panel */}

      {/* Document-Wide Find, Replace & Pattern Redact Modal (Ctrl+H) */}
      {showFindModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-2 sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-2xl space-y-3 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm sm:text-base font-bold text-[#142B4A] dark:text-white flex items-center gap-2">
                <Search className="w-4 h-4 text-[#2563EB]" />
                {language === 'bn' ? 'খুঁজুন, বদলান ও প্যাটার্ন গোপন করুন' : 'Find, Replace & Pattern Redact'}
              </h3>
              <button
                type="button"
                onClick={() => setShowFindModal(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={findQuery}
                  onChange={(e) => setFindQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleRunDocumentSearch();
                  }}
                  placeholder={language === 'bn' ? 'সব পাতায় খুঁজুন...' : 'Find across all pages...'}
                  autoFocus
                  className="flex-1 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
                <button
                  type="button"
                  disabled={findScanning}
                  onClick={() => void handleRunDocumentSearch()}
                  className="h-10 px-3.5 rounded-xl bg-[#2563EB] text-white font-semibold flex items-center gap-1 disabled:opacity-60"
                >
                  {findScanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                  {language === 'bn' ? 'খুঁজুন' : 'Search'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFindCaseSensitive((v) => !v)}
                    className={`px-2 py-1 rounded-lg border font-mono-nums text-[11px] font-bold ${
                      findCaseSensitive
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    Aa
                  </button>
                  <button
                    type="button"
                    onClick={() => setFindRegexMode((v) => !v)}
                    className={`px-2 py-1 rounded-lg border font-mono-nums text-[11px] font-bold ${
                      findRegexMode
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    .*
                  </button>
                </div>
                {findMatches.length > 0 && (
                  <div className="flex items-center gap-1">
                    <span className="font-mono-nums text-[11px] text-slate-600 dark:text-slate-300">
                      {activeMatchIdx + 1}/{findMatches.length} (p.{findMatches[activeMatchIdx]?.pageNumber})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = (activeMatchIdx - 1 + findMatches.length) % findMatches.length;
                        setActiveMatchIdx(next);
                        setPageNumber(findMatches[next].pageNumber);
                      }}
                      className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = (activeMatchIdx + 1) % findMatches.length;
                        setActiveMatchIdx(next);
                        setPageNumber(findMatches[next].pageNumber);
                      }}
                      className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <input
                type="text"
                value={replaceQuery}
                onChange={(e) => setReplaceQuery(e.target.value)}
                placeholder={language === 'bn' ? 'নতুন টেক্সট দিয়ে বদলান...' : 'Replace with...'}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={findMatches.length === 0}
                  onClick={() => handleReplaceMatches(false)}
                  className="h-9 rounded-xl bg-slate-100 dark:bg-slate-800 font-semibold disabled:opacity-40"
                >
                  {language === 'bn' ? 'এটি বদলান' : 'Replace One'}
                </button>
                <button
                  type="button"
                  disabled={findMatches.length === 0}
                  onClick={() => handleReplaceMatches(true)}
                  className="h-9 rounded-xl bg-[#2563EB] text-white font-semibold disabled:opacity-40"
                >
                  {language === 'bn'
                    ? `সব বদলান (${findMatches.length})`
                    : `Replace All (${findMatches.length})`}
                </button>
              </div>

              {/* Search & Redact Sensitive Patterns */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    {language === 'bn' ? 'সংবেদনশীল তথ্য স্থায়ী গোপন (Redact)' : 'Pattern Search & Redact'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    {
                      label: 'Email',
                      rx: '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}',
                    },
                    {
                      label: 'Phone',
                      rx: '(?:\\+?\\d[\\d\\s().-]{6,}\\d)',
                    },
                    {
                      label: 'Card / ID',
                      rx: '\\b(?:\\d[ -]*?){12,19}\\b',
                    },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setFindRegexMode(true);
                        setFindQuery(preset.rx);
                        void handleRunDocumentSearch(preset.rx, true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900 font-semibold text-[11px]"
                    >
                      Scan {preset.label}
                    </button>
                  ))}
                </div>
                {findMatches.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRedactAllMatches}
                    className="w-full h-10 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold flex items-center justify-center gap-1.5"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    {language === 'bn'
                      ? `সব ম্যাচ স্থায়ী গোপন করুন (${findMatches.length})`
                      : `Permanently Redact All Matches (${findMatches.length})`}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Changes Exit Guard Modal */}
      {showExitConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white">
              {t.editor.unsavedTitle}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {t.editor.unsavedMessage}
            </p>
            <div className="space-y-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setShowExitConfirm(false);
                  void handleSave('version', true);
                }}
                className="w-full min-h-[44px] rounded-xl bg-[#2563EB] text-white text-xs font-semibold"
              >
                {saving ? t.editor.saving : t.editor.saveAndExit}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowExitConfirm(false);
                    onClose();
                  }}
                  className="min-h-[44px] rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 text-xs font-semibold"
                >
                  {t.editor.discardExit}
                </button>
                <button
                  type="button"
                  onClick={() => setShowExitConfirm(false)}
                  className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
                >
                  {t.editor.keepEditing}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Interactive Zoom Viewport Mini-Map */}
      <ZoomMiniMap
        scrollContainerRef={canvasScrollRef}
        scale={scale}
        pageWidthPt={pageSize.width}
        pageHeightPt={pageSize.height}
        dockSide={panelDockSide}
        currentPage={pageNumber}
        totalPages={doc.pageCount}
        bottomOffsetClass="bottom-24"
      />

      {/* Stylus & Touch Radial Quick-Tool Palette */}
      <StylusRadialPalette
        open={Boolean(radialMenu?.open)}
        x={radialMenu?.x || 0}
        y={radialMenu?.y || 0}
        actions={
          [
            {
              id: 'select',
              label: t.editor.tools.select,
              icon: <MousePointer2 className="w-4 h-4" />,
              active: activeTool === 'select',
              onSelect: () => setActiveTool('select'),
            },
            {
              id: 'editText',
              label: t.editor.tools.selectText,
              icon: <ScanText className="w-4 h-4" />,
              active: activeTool === 'editText',
              onSelect: () => setActiveTool('editText'),
            },
            {
              id: 'draw',
              label: t.editor.tools.draw,
              icon: <Pen className="w-4 h-4" />,
              active: activeTool === 'draw',
              onSelect: () => setActiveTool('draw'),
            },
            {
              id: 'highlight',
              label: t.editor.tools.highlight,
              icon: <Highlighter className="w-4 h-4" />,
              active: activeTool === 'highlight',
              onSelect: () => setActiveTool('highlight'),
            },
            {
              id: 'sticky',
              label: t.editor.tools.sticky,
              icon: <MessageSquare className="w-4 h-4" />,
              active: activeTool === 'sticky',
              onSelect: () => setActiveTool('sticky'),
            },
            {
              id: 'eraser',
              label: t.editor.tools.eraser,
              icon: <Eraser className="w-4 h-4" />,
              active: activeTool === 'eraser',
              onSelect: () => setActiveTool('eraser'),
            },
          ] as RadialToolAction[]
        }
        onClose={() => setRadialMenu(null)}
      />
    </div>
  );
};
