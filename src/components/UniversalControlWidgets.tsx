import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crosshair,
  Eraser,
  Hand,
  Highlighter,
  MessageSquare,
  PenTool,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { AppLanguage, MeasurementUnit } from '../types';

// ---------- Universal Precision & CAD Math Helpers ----------

export function unitMultiplierFromPdfPoints(unit: MeasurementUnit): number {
  switch (unit) {
    case 'in':
      return 1 / 72;
    case 'ft':
      return 1 / (72 * 12);
    case 'mm':
      return 25.4 / 72;
    case 'cm':
      return 2.54 / 72;
    case 'm':
      return 0.0254 / 72;
  }
}

export function pdfPointsToUnit(
  pt: number,
  unit: MeasurementUnit,
  unitsPerPdfPoint?: number
): number {
  if (unitsPerPdfPoint && unitsPerPdfPoint > 0) {
    return pt * unitsPerPdfPoint;
  }
  return pt * unitMultiplierFromPdfPoints(unit);
}

export function unitToPdfPoints(
  value: number,
  unit: MeasurementUnit,
  unitsPerPdfPoint?: number
): number {
  if (unitsPerPdfPoint && unitsPerPdfPoint > 0) {
    return value / unitsPerPdfPoint;
  }
  const mult = unitMultiplierFromPdfPoints(unit);
  return mult > 0 ? value / mult : value;
}

/**
 * Snaps a target coordinate to the nearest 45-degree increment (0°, 45°, 90°, 135°, ...)
 * relative to `origin` in isotropic space.
 */
export function snapPointToOrtho(
  origin: { x: number; y: number },
  target: { x: number; y: number }
): { x: number; y: number } {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return target;
  const angle = Math.atan2(dy, dx);
  const step = Math.PI / 4; // 45 deg
  const snappedAngle = Math.round(angle / step) * step;
  return {
    x: origin.x + Math.cos(snappedAngle) * dist,
    y: origin.y + Math.sin(snappedAngle) * dist,
  };
}

/**
 * Snaps normalized [0..1] percentage coordinate relative to origin using page dimensions
 * so 45°/90° locking stays true to physical aspect ratio on non-square PDFs.
 */
export function snapNormalizedToOrtho(
  origin: { xPct: number; yPct: number },
  target: { xPct: number; yPct: number },
  pageWidthPt: number,
  pageHeightPt: number
): { xPct: number; yPct: number } {
  const w = Math.max(1, pageWidthPt);
  const h = Math.max(1, pageHeightPt);
  const snapped = snapPointToOrtho(
    { x: origin.xPct * w, y: origin.yPct * h },
    { x: target.xPct * w, y: target.yPct * h }
  );
  return {
    xPct: Math.max(0, Math.min(1, snapped.x / w)),
    yPct: Math.max(0, Math.min(1, snapped.y / h)),
  };
}

export function snapPointToGrid(
  pt: { x: number; y: number },
  gridSpacingPt: number
): { x: number; y: number } {
  const step = Math.max(2, gridSpacingPt);
  return {
    x: Math.round(pt.x / step) * step,
    y: Math.round(pt.y / step) * step,
  };
}

export function chooseRulerTickStepUnits(
  totalUnits: number,
  pixelSpan: number
): { major: number; minor: number } {
  if (totalUnits <= 0 || pixelSpan <= 0) return { major: 10, minor: 5 };
  const targetTicks = Math.max(3, Math.floor(pixelSpan / 62));
  const rawStep = totalUnits / targetTicks;
  const exp = Math.floor(Math.log10(rawStep));
  const pow = Math.pow(10, exp);
  const frac = rawStep / pow;
  let niceFrac = 1;
  if (frac > 5) niceFrac = 10;
  else if (frac > 2) niceFrac = 5;
  else if (frac > 1) niceFrac = 2;
  const major = Math.max(0.01, niceFrac * pow);
  return { major, minor: major / 2 };
}

/**
 * Keyboard arrow roving-focus helper for WAI-ARIA role="toolbar" strips.
 */
export function handleToolbarArrowKeyDown(e: React.KeyboardEvent<HTMLElement>): void {
  if (
    e.key !== 'ArrowRight' &&
    e.key !== 'ArrowLeft' &&
    e.key !== 'Home' &&
    e.key !== 'End'
  ) {
    return;
  }
  const activeEl = document.activeElement as HTMLElement | null;
  if (!activeEl) return;
  const tag = activeEl.tagName;
  // Do not hijack left/right arrows while editing inside numeric/text inputs
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  const buttons = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>(
      'button:not([disabled]), select:not([disabled]), [tabindex="0"]'
    )
  ).filter((el) => el.offsetParent !== null);
  if (buttons.length === 0) return;

  const idx = buttons.indexOf(activeEl);
  if (idx === -1) return;

  e.preventDefault();
  let nextIdx = idx;
  if (e.key === 'ArrowRight') nextIdx = (idx + 1) % buttons.length;
  else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + buttons.length) % buttons.length;
  else if (e.key === 'Home') nextIdx = 0;
  else if (e.key === 'End') nextIdx = buttons.length - 1;
  buttons[nextIdx]?.focus();
}

// ---------- Page Rulers & Grid Overlay ----------

interface PageRulersAndGridOverlayProps {
  pageWidthPt: number;
  pageHeightPt: number;
  scale: number;
  unit: MeasurementUnit;
  unitsPerPdfPoint?: number;
  showRulers: boolean;
  showGrid: boolean;
}

export const PageRulersAndGridOverlay: React.FC<PageRulersAndGridOverlayProps> = ({
  pageWidthPt,
  pageHeightPt,
  scale,
  unit,
  unitsPerPdfPoint,
  showRulers,
  showGrid,
}) => {
  if (!showRulers && !showGrid) return null;

  const pxW = Math.max(80, pageWidthPt * scale);
  const pxH = Math.max(80, pageHeightPt * scale);
  const totalUnitsX = pdfPointsToUnit(pageWidthPt, unit, unitsPerPdfPoint);
  const totalUnitsY = pdfPointsToUnit(pageHeightPt, unit, unitsPerPdfPoint);
  const { major: majorX } = chooseRulerTickStepUnits(totalUnitsX, pxW);
  const { major: majorY } = chooseRulerTickStepUnits(totalUnitsY, pxH);

  const majorPxX = Math.max(12, unitToPdfPoints(majorX, unit, unitsPerPdfPoint) * scale);
  const majorPxY = Math.max(12, unitToPdfPoints(majorY, unit, unitsPerPdfPoint) * scale);

  const xTicks: Array<{ posPx: number; label: string }> = [];
  if (showRulers) {
    for (let u = 0; u <= totalUnitsX + majorX * 0.05; u += majorX) {
      const posPx = unitToPdfPoints(u, unit, unitsPerPdfPoint) * scale;
      if (posPx > pxW + 1) break;
      const label = Number.isInteger(u) ? String(u) : u.toFixed(1);
      xTicks.push({ posPx, label });
    }
  }

  const yTicks: Array<{ posPx: number; label: string }> = [];
  if (showRulers) {
    for (let u = 0; u <= totalUnitsY + majorY * 0.05; u += majorY) {
      const posPx = unitToPdfPoints(u, unit, unitsPerPdfPoint) * scale;
      if (posPx > pxH + 1) break;
      const label = Number.isInteger(u) ? String(u) : u.toFixed(1);
      yTicks.push({ posPx, label });
    }
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden select-none">
      {/* Crisp Page Grid */}
      {showGrid && (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: `linear-gradient(to right, rgba(37, 99, 235, 0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(37, 99, 235, 0.14) 1px, transparent 1px)`,
            backgroundSize: `${majorPxX}px ${majorPxY}px`,
          }}
        />
      )}

      {/* Top & Left Calibrated Rulers */}
      {showRulers && (
        <>
          <div className="absolute top-0 left-0 w-[20px] h-[18px] bg-[#F1F5F9]/95 dark:bg-[#161B26]/95 border-r border-b border-slate-300/90 dark:border-slate-700 z-20 flex items-center justify-center text-[8px] font-mono-nums font-bold text-[#2563EB] dark:text-cyan-400">
            {unit}
          </div>

          <div className="absolute top-0 left-[20px] right-0 h-[18px] bg-[#F8FAFC]/92 dark:bg-[#131720]/92 border-b border-slate-300/90 dark:border-slate-700 overflow-hidden">
            {xTicks.map((t, idx) => (
              <div
                key={`rx_${idx}`}
                style={{ left: Math.max(0, t.posPx - 20) }}
                className="absolute top-0 bottom-0 border-l border-slate-400/80 dark:border-slate-500/80"
              >
                <span className="pl-0.5 text-[8.5px] leading-[11px] font-mono-nums text-slate-600 dark:text-slate-300">
                  {t.label}
                </span>
              </div>
            ))}
          </div>

          <div className="absolute top-[18px] left-0 bottom-0 w-[20px] bg-[#F8FAFC]/92 dark:bg-[#131720]/92 border-r border-slate-300/90 dark:border-slate-700 overflow-hidden">
            {yTicks.map((t, idx) => (
              <div
                key={`ry_${idx}`}
                style={{ top: Math.max(0, t.posPx - 18) }}
                className="absolute left-0 right-0 border-t border-slate-400/80 dark:border-slate-500/80"
              >
                <span className="block pt-0.5 text-center text-[8px] leading-none font-mono-nums text-slate-600 dark:text-slate-300">
                  {t.label}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

// ---------- Floating Zoom Viewport Mini-Map ----------

interface ZoomMiniMapProps {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  scale: number;
  pageWidthPt: number;
  pageHeightPt: number;
  dockSide: 'left' | 'right';
  currentPage?: number;
  totalPages?: number;
  bottomOffsetClass?: string;
}

export const ZoomMiniMap: React.FC<ZoomMiniMapProps> = ({
  scrollContainerRef,
  scale,
  pageWidthPt,
  pageHeightPt,
  dockSide,
  currentPage,
  totalPages,
  bottomOffsetClass = 'bottom-9',
}) => {
  const [box, setBox] = useState({ leftPct: 0, topPct: 0, wPct: 100, hPct: 100, visible: false });
  const mapRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || scale < 1.45) {
      setBox((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const update = () => {
      const sw = Math.max(1, el.scrollWidth);
      const sh = Math.max(1, el.scrollHeight);
      const cw = Math.max(1, el.clientWidth);
      const ch = Math.max(1, el.clientHeight);
      const overflow = sw > cw + 24 || sh > ch + 24;
      setBox({
        leftPct: Math.max(0, Math.min(100, (el.scrollLeft / sw) * 100)),
        topPct: Math.max(0, Math.min(100, (el.scrollTop / sh) * 100)),
        wPct: Math.max(10, Math.min(100, (cw / sw) * 100)),
        hPct: Math.max(10, Math.min(100, (ch / sh) * 100)),
        visible: overflow,
      });
    };

    update();
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [scrollContainerRef, scale, pageWidthPt, pageHeightPt]);

  if (!box.visible) return null;

  const panToClientPoint = (clientX: number, clientY: number) => {
    const el = scrollContainerRef.current;
    const map = mapRef.current;
    if (!el || !map) return;
    const rect = map.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const ry = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    el.scrollTo({
      left: rx * el.scrollWidth - el.clientWidth / 2,
      top: ry * el.scrollHeight - el.clientHeight / 2,
      behavior: 'auto',
    });
  };

  const aspect = Math.max(0.55, Math.min(1.6, pageWidthPt / Math.max(1, pageHeightPt)));
  const mapW = Math.round(74 * Math.min(1.25, aspect));
  const mapH = Math.round(mapW / aspect);

  return (
    <div
      className={`fixed z-35 ${bottomOffsetClass} ${
        dockSide === 'right' ? 'left-3' : 'right-3'
      } rounded-lg bg-white/92 dark:bg-[#131720]/92 backdrop-blur-md border border-slate-300 dark:border-slate-700 shadow-lg p-1.5 select-none`}
    >
      <div className="flex items-center justify-between gap-2 pb-1 text-[9.5px] font-mono-nums font-bold text-slate-600 dark:text-slate-300">
        <span>{Math.round(scale * 100)}%</span>
        {currentPage && totalPages && (
          <span>
            {currentPage}/{totalPages}
          </span>
        )}
      </div>
      <div
        ref={mapRef}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          panToClientPoint(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) panToClientPoint(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        style={{ width: mapW, height: mapH }}
        className="relative bg-slate-100 dark:bg-slate-800/80 border border-slate-300/80 dark:border-slate-600 rounded cursor-crosshair overflow-hidden touch-none"
      >
        <div
          style={{
            left: `${box.leftPct}%`,
            top: `${box.topPct}%`,
            width: `${box.wPct}%`,
            height: `${box.hPct}%`,
          }}
          className="absolute bg-[#2563EB]/25 border border-[#2563EB] rounded-[2px]"
        />
      </div>
    </div>
  );
};

// ---------- Stylus / Touch Radial Quick-Tool Palette ----------

export interface RadialToolAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  onSelect: () => void;
}

interface StylusRadialPaletteProps {
  open: boolean;
  x: number;
  y: number;
  actions: RadialToolAction[];
  onClose: () => void;
}

export const StylusRadialPalette: React.FC<StylusRadialPaletteProps> = ({
  open,
  x,
  y,
  actions,
  onClose,
}) => {
  if (!open || actions.length === 0) return null;

  const radius = 66;
  const cx = Math.max(94, Math.min((typeof window !== 'undefined' ? window.innerWidth : 800) - 94, x));
  const cy = Math.max(94, Math.min((typeof window !== 'undefined' ? window.innerHeight : 600) - 94, y));

  return (
    <div
      className="fixed inset-0 z-[80]"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        style={{ left: cx, top: cy }}
        onClick={(e) => e.stopPropagation()}
        className="fixed -translate-x-1/2 -translate-y-1/2 w-[184px] h-[184px] rounded-full bg-slate-900/10 dark:bg-white/5 backdrop-blur-[2px] border border-slate-300/60 dark:border-slate-700/60 flex items-center justify-center shadow-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close radial palette"
          className="w-10 h-10 rounded-full bg-white dark:bg-[#161B26] border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 shadow flex items-center justify-center hover:bg-slate-100"
        >
          <X className="w-4 h-4" />
        </button>

        {actions.slice(0, 6).map((act, idx, arr) => {
          const angle = (-Math.PI / 2) + (idx * 2 * Math.PI) / arr.length;
          const bx = Math.cos(angle) * radius;
          const by = Math.sin(angle) * radius;
          return (
            <button
              key={act.id}
              type="button"
              title={act.label}
              aria-label={act.label}
              onClick={() => {
                act.onSelect();
                onClose();
              }}
              style={{
                transform: `translate(${bx}px, ${by}px)`,
              }}
              className={`absolute w-11 h-11 rounded-full flex items-center justify-center shadow-lg border transition-transform active:scale-95 ${
                act.active
                  ? 'bg-[#2563EB] text-white border-[#2563EB]'
                  : 'bg-white dark:bg-[#1E2430] text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-[#2563EB]'
              }`}
            >
              {act.icon}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const DEFAULT_STYLUS_RADIAL_SLOTS = [
  { id: 'pan', icon: <Hand className="w-4 h-4" /> },
  { id: 'highlight', icon: <Highlighter className="w-4 h-4" /> },
  { id: 'ink', icon: <PenTool className="w-4 h-4" /> },
  { id: 'note', icon: <MessageSquare className="w-4 h-4" /> },
  { id: 'eraser', icon: <Eraser className="w-4 h-4" /> },
  { id: 'loupe', icon: <Crosshair className="w-4 h-4" /> },
] as const;

// ---------- Customize Quick-Access Ribbon Modal ----------

export interface RibbonToolPinOption {
  id: string;
  label: string;
  labelBn: string;
}

export const VIEWER_RIBBON_PIN_OPTIONS: RibbonToolPinOption[] = [
  { id: 'markup', label: 'Quick Markup & Redact', labelBn: 'মার্কআপ ও রিড্যাক্ট' },
  { id: 'measure', label: 'CAD Measure & Scale', labelBn: 'CAD মাপ ও স্কেল' },
  { id: 'loupe', label: '2.5x Loupe Magnifier', labelBn: '২.৫x লুপ ম্যাগনিফায়ার' },
  { id: 'rulers', label: 'Page Rulers & Grid', labelBn: 'রুলার ও গ্রিড' },
  { id: 'rotate', label: 'Rotate Left / Right', labelBn: 'পৃষ্ঠা ঘোরানো' },
  { id: 'crop', label: 'Crop Page', labelBn: 'পৃষ্ঠা ক্রপ' },
  { id: 'split', label: 'Dual-Pane Split View', labelBn: 'ডুয়াল স্প্লিট ভিউ' },
  { id: 'reflow', label: 'Reflow & Read Aloud', labelBn: 'রিফ্লো ও অডিও পাঠ' },
  { id: 'bookmark', label: 'Bookmark Page', labelBn: 'বুকমার্ক' },
  { id: 'copyText', label: 'Copy Page Text', labelBn: 'টেক্সট কপি' },
  { id: 'print', label: 'Print & N-Up Plot', labelBn: 'প্রিন্ট ও প্লট' },
  { id: 'share', label: 'Share PDF', labelBn: 'শেয়ার' },
  { id: 'edit', label: 'Open PDF Editor', labelBn: 'পিডিএফ এডিটর' },
  { id: 'organize', label: 'Organize Pages', labelBn: 'পৃষ্ঠা সাজানো' },
];

export const DEFAULT_PINNED_VIEWER_TOOLS = [
  'markup',
  'measure',
  'loupe',
  'split',
  'reflow',
  'print',
  'edit',
];

interface CustomizeRibbonModalProps {
  open: boolean;
  language: AppLanguage;
  pinnedTools: string[];
  density: 'compact' | 'touch';
  onSave: (nextPinned: string[], nextDensity: 'compact' | 'touch') => void;
  onClose: () => void;
}

export const CustomizeRibbonModal: React.FC<CustomizeRibbonModalProps> = ({
  open,
  language,
  pinnedTools,
  density,
  onSave,
  onClose,
}) => {
  const isBn = language === 'bn';
  const [draftPins, setDraftPins] = useState<string[]>(pinnedTools);
  const [draftDensity, setDraftDensity] = useState<'compact' | 'touch'>(density);

  useEffect(() => {
    if (open) {
      setDraftPins(pinnedTools.length > 0 ? pinnedTools : DEFAULT_PINNED_VIEWER_TOOLS);
      setDraftDensity(density);
    }
  }, [open, pinnedTools, density]);

  const selectedSet = useMemo(() => new Set(draftPins), [draftPins]);

  if (!open) return null;

  const togglePin = (id: string) => {
    setDraftPins((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[86vh]"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#2563EB]" />
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {isBn ? 'রিবন কন্ট্রোল কাস্টমাইজ করুন' : 'Customize Quick-Access Ribbon'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          <div className="space-y-1.5">
            <p className="font-semibold text-slate-700 dark:text-slate-200">
              {isBn ? 'আইকন ও বাটন ডেনসিটি' : 'Control Button Density'}
            </p>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800">
              {(
                [
                  { id: 'compact', label: isBn ? 'কম্প্যাক্ট (ডেস্কটপ)' : 'Compact Icons' },
                  { id: 'touch', label: isBn ? 'টাচ কমফোর্টেবল' : 'Touch Comfortable' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDraftDensity(opt.id)}
                  className={`min-h-[34px] rounded-md font-semibold transition-colors ${
                    draftDensity === opt.id
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                {isBn
                  ? 'প্রধান রিবনে পিন করা টুলস (বাকিগুলো ⋯ মেনুতে থাকবে)'
                  : 'Pinned Ribbon Tools (Others appear in ⋯ More)'}
              </p>
              <button
                type="button"
                onClick={() => setDraftPins(DEFAULT_PINNED_VIEWER_TOOLS)}
                className="text-[11px] font-semibold text-[#2563EB] hover:underline flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{isBn ? 'রিসেট' : 'Reset'}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {VIEWER_RIBBON_PIN_OPTIONS.map((opt) => {
                const active = selectedSet.has(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => togglePin(opt.id)}
                    className={`min-h-[36px] px-2.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                      active
                        ? 'border-[#2563EB] bg-[#2563EB]/10 text-slate-900 dark:text-white font-semibold'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <span className="truncate">{isBn ? opt.labelBn : opt.label}</span>
                    {active && <Check className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-3.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(draftPins, draftDensity);
              onClose();
            }}
            className="min-h-[36px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold"
          >
            {isBn ? 'প্রয়োগ করুন' : 'Apply'}
          </button>
        </div>
      </div>
    </div>
  );
};
