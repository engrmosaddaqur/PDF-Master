import React from 'react';
import {
  AlertTriangle,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Columns2,
  FileText,
  Grid3x3,
  Layers,
  Moon,
  Ruler,
  Scale,
  Search,
  ShieldCheck,
  Square,
  Sun,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ActiveWorkspace, AppLanguage } from '../types';
import { useUiMode } from '../hooks/useUiMode';
import {
  dispatchWorkspaceCommand,
  type ActiveWorkspaceTelemetry,
} from '../services/desktopBridge';
import { formatBytes } from '../services/storageService';
import { handleToolbarArrowKeyDown } from './UniversalControlWidgets';

interface DesktopAcrobatStatusBarProps {
  language: AppLanguage;
  isDesktopApp: boolean;
  appVersion: string;
  workspace: ActiveWorkspace;
  telemetry: ActiveWorkspaceTelemetry | null;
  docCount: number;
  onOpenProperties: () => void;
  onOpenCommandPalette: () => void;
}

function getPaperLabelInches(wPt: number, hPt: number): string {
  const wIn = (wPt / 72).toFixed(2);
  const hIn = (hPt / 72).toFixed(2);
  const minPt = Math.min(wPt, hPt);
  const maxPt = Math.max(wPt, hPt);
  let paperName = '';
  if (Math.abs(minPt - 595) <= 6 && Math.abs(maxPt - 842) <= 6) paperName = ' (A4)';
  else if (Math.abs(minPt - 612) <= 6 && Math.abs(maxPt - 792) <= 6) paperName = ' (Letter)';
  else if (Math.abs(minPt - 842) <= 6 && Math.abs(maxPt - 1191) <= 6) paperName = ' (A3)';
  return `${wIn} × ${hIn} in${paperName}`;
}

export const DesktopAcrobatStatusBar: React.FC<DesktopAcrobatStatusBarProps> = ({
  language,
  isDesktopApp: _isDesktopApp,
  appVersion,
  workspace,
  telemetry,
  docCount,
  onOpenProperties,
  onOpenCommandPalette,
}) => {
  const { isDesktopMode } = useUiMode();
  if (!isDesktopMode) return null;

  const isBn = language === 'bn';
  const isViewer = workspace.type === 'viewer';
  const isEditor = workspace.type === 'editor';
  const isPdfActive = isViewer || isEditor;

  const wPt = telemetry?.pageWidthPt || 595;
  const hPt = telemetry?.pageHeightPt || 842;
  const scalePct = Math.round((telemetry?.scale ?? 1) * 100);
  const currentPage = telemetry?.currentPage || 1;
  const pageCount = telemetry?.pageCount || 1;

  return (
    <footer className="flex fixed bottom-0 left-0 right-0 z-[65] h-[28px] px-3 bg-[#ECEFF5] dark:bg-[#121722] border-t border-slate-300/80 dark:border-[#222A3A] items-center justify-between gap-3 overflow-x-auto no-scrollbar text-[11px] text-slate-600 dark:text-slate-300 select-none">
      {/* Left: Page summary, Dimensions (in), File Size, Optional Telemetry */}
      <div className="flex items-center gap-2.5 shrink-0">
        {isPdfActive && telemetry ? (
          <>
            <span className="font-mono-nums font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
              {isBn
                ? `পৃষ্ঠা ${currentPage} / ${pageCount}`
                : `Page ${currentPage} of ${pageCount}`}
            </span>
            <span className="h-3.5 w-px bg-slate-300 dark:bg-[#2A3346]" />
            <button
              type="button"
              onClick={onOpenProperties}
              title={isBn ? 'ডকুমেন্ট প্রোপার্টিজ (Ctrl+D)' : 'Document Properties (Ctrl+D)'}
              className="font-mono-nums hover:text-[#4F46E5] dark:hover:text-[#A5B4FC] transition-colors whitespace-nowrap"
            >
              {getPaperLabelInches(wPt, hPt)}
            </button>
            {typeof telemetry.fileSizeBytes === 'number' && telemetry.fileSizeBytes > 0 && (
              <>
                <span className="h-3.5 w-px bg-slate-300 dark:bg-[#2A3346]" />
                <span className="font-mono-nums whitespace-nowrap">
                  {formatBytes(telemetry.fileSizeBytes)}
                </span>
              </>
            )}
            {telemetry.cadScaleLabel && (
              <>
                <span className="h-3.5 w-px bg-slate-300 dark:bg-[#2A3346]" />
                <button
                  type="button"
                  onClick={() => isViewer && dispatchWorkspaceCommand('openMeasureCalibrate')}
                  className="font-mono-nums flex items-center gap-1 hover:text-[#4F46E5] dark:hover:text-[#A5B4FC] whitespace-nowrap"
                >
                  <Scale className="w-3 h-3" />
                  <span>{telemetry.cadScaleLabel}</span>
                </button>
              </>
            )}
            {telemetry.cursorUnitPos && (
              <>
                <span className="h-3.5 w-px bg-slate-300 dark:bg-[#2A3346]" />
                <span className="font-mono-nums whitespace-nowrap text-slate-500 dark:text-slate-400">
                  X:{telemetry.cursorUnitPos.x.toFixed(1)} Y:{telemetry.cursorUnitPos.y.toFixed(1)}{' '}
                  {telemetry.cursorUnitPos.unit}
                </span>
              </>
            )}
            {typeof telemetry.ocgTotalCount === 'number' && telemetry.ocgTotalCount > 0 && (
              <>
                <span className="h-3.5 w-px bg-slate-300 dark:bg-[#2A3346]" />
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('openLayersTab')}
                  className="font-mono-nums flex items-center gap-1 hover:text-[#4F46E5] dark:hover:text-[#A5B4FC] whitespace-nowrap"
                >
                  <Layers className="w-3 h-3" />
                  <span>
                    {telemetry.ocgTotalCount - (telemetry.ocgHiddenCount || 0)}/
                    {telemetry.ocgTotalCount}
                  </span>
                </button>
              </>
            )}
            {telemetry.signatureStatus && telemetry.signatureStatus !== 'unsigned' && (
              <>
                <span className="h-3.5 w-px bg-slate-300 dark:bg-[#2A3346]" />
                <button
                  type="button"
                  onClick={onOpenProperties}
                  className={`flex items-center gap-1 font-semibold whitespace-nowrap ${
                    telemetry.signatureStatus === 'valid'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {telemetry.signatureStatus === 'valid' ? (
                    <ShieldCheck className="w-3 h-3" />
                  ) : (
                    <AlertTriangle className="w-3 h-3" />
                  )}
                  <span>
                    {telemetry.signatureStatus === 'valid'
                      ? isBn
                        ? 'স্বাক্ষরিত'
                        : 'Signed'
                      : isBn
                      ? 'পরিবর্তিত'
                      : 'Tampered'}
                  </span>
                </button>
              </>
            )}
            {telemetry.hasUnsavedChanges && (
              <>
                <span className="h-3.5 w-px bg-slate-300 dark:bg-[#2A3346]" />
                <span className="text-amber-600 dark:text-amber-400 font-semibold whitespace-nowrap">
                  {isBn ? 'অসংরক্ষিত' : 'Unsaved'}
                </span>
              </>
            )}
          </>
        ) : (
          <>
            <span className="flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isBn ? 'অফলাইন ভল্ট প্রস্তুত' : 'Offline Vault Ready'}</span>
            </span>
            <span className="h-3.5 w-px bg-slate-300 dark:bg-[#2A3346]" />
            <span className="font-mono-nums whitespace-nowrap">
              {docCount} {isBn ? 'টি ডকুমেন্ট' : docCount === 1 ? 'document' : 'documents'}
            </span>
          </>
        )}
      </div>

      {/* Center: Page Jump Navigator (|< < [Page Select] of N > >|) */}
      {isPdfActive && telemetry && (
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => dispatchWorkspaceCommand('jumpPage', { page: 1 })}
            title={isBn ? 'প্রথম পৃষ্ঠা' : 'First Page'}
            aria-label="First page"
            className="w-5 h-5 rounded-[4px] flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 disabled:opacity-30"
          >
            <ChevronFirst className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => dispatchWorkspaceCommand('prevPage')}
            title={isBn ? 'পূর্ববর্তী পৃষ্ঠা' : 'Previous Page'}
            aria-label="Previous page"
            className="w-5 h-5 rounded-[4px] flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 disabled:opacity-30"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <select
            value={currentPage}
            onChange={(e) =>
              dispatchWorkspaceCommand('jumpPage', { page: Number(e.target.value) })
            }
            aria-label="Jump to page"
            className="h-[20px] px-1.5 rounded-[4px] bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2A3346] text-[11px] font-mono-nums font-semibold text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
          >
            {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <span className="font-mono-nums text-slate-500 dark:text-slate-400 px-0.5">
            {isBn ? `/ ${pageCount}` : `of ${pageCount}`}
          </span>

          <button
            type="button"
            disabled={currentPage >= pageCount}
            onClick={() => dispatchWorkspaceCommand('nextPage')}
            title={isBn ? 'পরবর্তী পৃষ্ঠা' : 'Next Page'}
            aria-label="Next page"
            className="w-5 h-5 rounded-[4px] flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 disabled:opacity-30"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={currentPage >= pageCount}
            onClick={() => dispatchWorkspaceCommand('jumpPage', { page: pageCount })}
            title={isBn ? 'শেষ পৃষ্ঠা' : 'Last Page'}
            aria-label="Last page"
            className="w-5 h-5 rounded-[4px] flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 disabled:opacity-30"
          >
            <ChevronLast className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Right: Layout Mode, Fit Page, Fit Width, Zoom Slider & Percentage */}
      <div className="flex items-center gap-1.5 shrink-0">
        {isPdfActive && telemetry ? (
          <>
            {/* Mini precision toggles */}
            <div
              role="toolbar"
              aria-label="Precision toggles"
              onKeyDown={handleToolbarArrowKeyDown}
              className="hidden xl:flex items-center gap-0.5 pr-1.5 border-r border-slate-300 dark:border-[#2A3346]"
            >
              <button
                type="button"
                onClick={() => dispatchWorkspaceCommand('toggleRulers')}
                title={isBn ? 'রুলার' : 'Rulers'}
                className={`h-[20px] px-1.5 rounded-[4px] flex items-center justify-center transition-colors ${
                  telemetry.showRulers
                    ? 'bg-[#4F46E5] text-white'
                    : 'hover:bg-black/8 dark:hover:bg-white/10'
                }`}
              >
                <Ruler className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => dispatchWorkspaceCommand('toggleGrid')}
                title={isBn ? 'গ্রিড' : 'Grid'}
                className={`h-[20px] px-1.5 rounded-[4px] flex items-center justify-center transition-colors ${
                  telemetry.showGrid
                    ? 'bg-[#4F46E5] text-white'
                    : 'hover:bg-black/8 dark:hover:bg-white/10'
                }`}
              >
                <Grid3x3 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => dispatchWorkspaceCommand('toggleOrthoSnap')}
                title={isBn ? '৪৫° স্ন্যাপ' : '45° Ortho Snap'}
                className={`h-[20px] px-1.5 rounded-[4px] text-[10px] font-mono-nums font-bold flex items-center justify-center transition-colors ${
                  telemetry.orthoSnap
                    ? 'bg-emerald-600 text-white'
                    : 'hover:bg-black/8 dark:hover:bg-white/10'
                }`}
              >
                45°
              </button>
            </div>

            {isViewer && (
              <div
                role="toolbar"
                aria-label="Page display"
                onKeyDown={handleToolbarArrowKeyDown}
                className="flex items-center gap-0.5 pr-1.5 border-r border-slate-300 dark:border-[#2A3346]"
              >
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('viewSingle')}
                  title={isBn ? 'একক পৃষ্ঠা' : 'Single Page'}
                  className={`h-[20px] px-1.5 rounded-[4px] flex items-center justify-center transition-colors ${
                    telemetry.viewMode === 'single'
                      ? 'bg-[#4F46E5] text-white'
                      : 'hover:bg-black/8 dark:hover:bg-white/10'
                  }`}
                >
                  <Square className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('viewContinuous')}
                  title={isBn ? 'স্ক্রল ভিউ' : 'Continuous Scroll'}
                  className={`h-[20px] px-1.5 rounded-[4px] flex items-center justify-center transition-colors ${
                    telemetry.viewMode === 'continuous'
                      ? 'bg-[#4F46E5] text-white'
                      : 'hover:bg-black/8 dark:hover:bg-white/10'
                  }`}
                >
                  <FileText className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('viewDouble')}
                  title={isBn ? '২-পৃষ্ঠা স্প্রেড' : 'Two-Page Spread'}
                  className={`h-[20px] px-1.5 rounded-[4px] flex items-center justify-center transition-colors ${
                    telemetry.viewMode === 'double'
                      ? 'bg-[#4F46E5] text-white'
                      : 'hover:bg-black/8 dark:hover:bg-white/10'
                  }`}
                >
                  <Columns2 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('cycleReadingMode')}
                  title={isBn ? 'পেপার থিম' : 'Paper Theme'}
                  className="h-[20px] px-1.5 rounded-[4px] hover:bg-black/8 dark:hover:bg-white/10 flex items-center justify-center"
                >
                  {telemetry.readingMode === 'night' ? (
                    <Moon className="w-3 h-3 text-indigo-400" />
                  ) : (
                    <Sun className="w-3 h-3" />
                  )}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => dispatchWorkspaceCommand('fitPage')}
              className="h-[20px] px-2 rounded-[4px] bg-white/80 dark:bg-[#1B2230] border border-slate-300/80 dark:border-[#2A3346] hover:border-[#6366F1] text-[10.5px] font-medium whitespace-nowrap transition-colors"
            >
              {isBn ? 'পৃষ্ঠা ফিট' : 'Fit Page'}
            </button>
            <button
              type="button"
              onClick={() => dispatchWorkspaceCommand('fitWidth')}
              className="h-[20px] px-2 rounded-[4px] bg-white/80 dark:bg-[#1B2230] border border-slate-300/80 dark:border-[#2A3346] hover:border-[#6366F1] text-[10.5px] font-medium whitespace-nowrap transition-colors"
            >
              {isBn ? 'প্রস্থ ফিট' : 'Fit Width'}
            </button>

            <div className="flex items-center gap-1 pl-1">
              <button
                type="button"
                onClick={() => dispatchWorkspaceCommand('zoomOut')}
                aria-label="Zoom out"
                className="w-5 h-5 rounded-[4px] flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10"
              >
                <ZoomOut className="w-3 h-3" />
              </button>
              <input
                type="range"
                min={35}
                max={300}
                step={5}
                value={Math.max(35, Math.min(300, scalePct))}
                onChange={(e) =>
                  dispatchWorkspaceCommand('setScale', {
                    scale: Number(e.target.value) / 100,
                  })
                }
                aria-label="Zoom slider"
                className="w-20 h-1 accent-[#4F46E5] cursor-pointer"
              />
              <button
                type="button"
                onClick={() => dispatchWorkspaceCommand('zoomIn')}
                aria-label="Zoom in"
                className="w-5 h-5 rounded-[4px] flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10"
              >
                <ZoomIn className="w-3 h-3" />
              </button>
              <select
                value={[50, 75, 100, 110, 125, 150, 200, 250].includes(scalePct) ? scalePct : -1}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (val > 0) {
                    dispatchWorkspaceCommand('setScale', { scale: val / 100 });
                  }
                }}
                aria-label="Zoom preset"
                className="h-[20px] px-1 rounded-[4px] bg-white dark:bg-[#0D1118] border border-slate-300 dark:border-[#2A3346] text-[10.5px] font-mono-nums font-semibold outline-none cursor-pointer"
              >
                <option value={-1} hidden>
                  {scalePct}%
                </option>
                {[50, 75, 100, 110, 125, 150, 200, 250].map((pct) => (
                  <option key={pct} value={pct}>
                    {pct}%
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="h-[20px] px-2 rounded-[4px] hover:bg-black/8 dark:hover:bg-white/10 flex items-center gap-1.5 text-[10.5px]"
            >
              <Search className="w-3 h-3" />
              <span>{isBn ? 'দ্রুত কমান্ড (Ctrl+K)' : 'Quick Command (Ctrl+K)'}</span>
            </button>
            <span className="h-3.5 w-px bg-slate-300 dark:bg-[#2A3346]" />
            <span className="font-mono-nums text-slate-500 dark:text-slate-400">
              v{appVersion}
            </span>
          </>
        )}
      </div>
    </footer>
  );
};
