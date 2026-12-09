import React from 'react';
import {
  BookOpen,
  Columns2,
  FileText,
  Info,
  Moon,
  Search,
  ShieldCheck,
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

  const pageWidthMm = telemetry?.pageWidthPt
    ? Math.round((telemetry.pageWidthPt * 25.4) / 72)
    : 210;
  const pageHeightMm = telemetry?.pageHeightPt
    ? Math.round((telemetry.pageHeightPt * 25.4) / 72)
    : 297;
  const scalePct = Math.round((telemetry?.scale ?? 1) * 100);

  return (
    <footer
      className="flex fixed bottom-0 left-0 right-0 z-[65] h-[24px] px-3 bg-[#ECEFF4] dark:bg-[#131720] border-t border-slate-300/80 dark:border-[#242A36] items-center justify-between gap-3 overflow-x-auto no-scrollbar text-[11px] text-slate-600 dark:text-slate-300 select-none"
    >
      {/* Left: Page Size, Save State, or Vault Summary */}
      <div className="flex items-center gap-2.5 shrink-0">
        {isPdfActive && telemetry ? (
          <>
            <span className="font-mono-nums font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
              {isBn ? 'পৃষ্ঠা' : 'Page'} {telemetry.currentPage} / {telemetry.pageCount}
            </span>
            <span className="h-3 w-px bg-slate-300 dark:bg-[#2C3444]" />
            <button
              type="button"
              onClick={onOpenProperties}
              title={isBn ? 'ডকুমেন্ট প্রোপার্টিজ (Ctrl+D)' : 'Document Properties (Ctrl+D)'}
              className="font-mono-nums hover:text-[#2563EB] dark:hover:text-cyan-400 transition-colors flex items-center gap-1 whitespace-nowrap"
            >
              <Info className="w-3 h-3" />
              <span>
                {pageWidthMm} × {pageHeightMm} mm
              </span>
            </button>
            {telemetry.hasUnsavedChanges && (
              <>
                <span className="h-3 w-px bg-slate-300 dark:bg-[#2C3444]" />
                <span className="text-amber-600 dark:text-amber-400 font-semibold whitespace-nowrap">
                  {isBn ? 'অসংরক্ষিত পরিবর্তন' : 'Unsaved edits'}
                </span>
              </>
            )}
          </>
        ) : (
          <>
            <span className="flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
              <ShieldCheck className="w-3 h-3" />
              <span>{isBn ? 'অফলাইন ভল্ট সুরক্ষিত' : 'Offline Vault Ready'}</span>
            </span>
            <span className="h-3 w-px bg-slate-300 dark:bg-[#2C3444]" />
            <span className="font-mono-nums whitespace-nowrap">
              {docCount} {isBn ? 'টি ডকুমেন্ট' : docCount === 1 ? 'document' : 'documents'}
            </span>
          </>
        )}
      </div>

      {/* Right: Layout Mode, Reading Mode, Interactive Zoom Slider */}
      <div className="flex items-center gap-2 shrink-0">
        {isPdfActive && telemetry ? (
          <>
            {isViewer && (
              <div className="flex items-center gap-0.5 pr-1.5 border-r border-slate-300 dark:border-[#2C3444]">
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('viewContinuous')}
                  title={isBn ? 'একটানা স্ক্রল' : 'Continuous Scroll'}
                  className={`h-[18px] px-1.5 rounded-[3px] flex items-center justify-center transition-colors ${
                    telemetry.viewMode === 'continuous'
                      ? 'bg-[#2563EB] text-white'
                      : 'hover:bg-black/8 dark:hover:bg-white/10'
                  }`}
                >
                  <FileText className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('viewSingle')}
                  title={isBn ? 'একক পৃষ্ঠা' : 'Single Page'}
                  className={`h-[18px] px-1.5 rounded-[3px] text-[10px] font-bold flex items-center justify-center transition-colors ${
                    telemetry.viewMode === 'single'
                      ? 'bg-[#2563EB] text-white'
                      : 'hover:bg-black/8 dark:hover:bg-white/10'
                  }`}
                >
                  1P
                </button>
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('viewDouble')}
                  title={isBn ? '২-পৃষ্ঠা স্প্রেড' : 'Two-Page Spread'}
                  className={`h-[18px] px-1.5 rounded-[3px] flex items-center justify-center transition-colors ${
                    telemetry.viewMode === 'double'
                      ? 'bg-[#2563EB] text-white'
                      : 'hover:bg-black/8 dark:hover:bg-white/10'
                  }`}
                >
                  <Columns2 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('cycleReadingMode')}
                  title={isBn ? 'রিডিং মোড বদলান' : 'Cycle Reading Mode'}
                  className="h-[18px] px-1.5 rounded-[3px] hover:bg-black/8 dark:hover:bg-white/10 flex items-center justify-center ml-0.5"
                >
                  {telemetry.readingMode === 'night' ? (
                    <Moon className="w-3 h-3 text-cyan-400" />
                  ) : telemetry.readingMode === 'sepia' ? (
                    <BookOpen className="w-3 h-3 text-amber-600" />
                  ) : (
                    <Sun className="w-3 h-3" />
                  )}
                </button>
              </div>
            )}

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => dispatchWorkspaceCommand('zoomOut')}
                aria-label="Zoom out"
                className="w-[18px] h-[18px] rounded-[3px] flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10"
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
                aria-label="Zoom percentage slider"
                className="w-20 h-1 accent-[#DC2626] cursor-pointer"
              />
              <button
                type="button"
                onClick={() => dispatchWorkspaceCommand('zoomIn')}
                aria-label="Zoom in"
                className="w-[18px] h-[18px] rounded-[3px] flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10"
              >
                <ZoomIn className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => dispatchWorkspaceCommand('fitWidth')}
                title={isBn ? 'প্রস্থ ফিট করুন (Ctrl+1)' : 'Fit Width (Ctrl+1)'}
                className="min-w-[40px] text-right font-mono-nums font-semibold hover:text-[#2563EB] dark:hover:text-cyan-400"
              >
                {scalePct}%
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="h-[18px] px-1.5 rounded-[3px] hover:bg-black/8 dark:hover:bg-white/10 flex items-center gap-1 text-[10.5px]"
            >
              <Search className="w-3 h-3" />
              <span>{isBn ? 'দ্রুত কমান্ড (Ctrl+K)' : 'Quick Command (Ctrl+K)'}</span>
            </button>
            <span className="h-3 w-px bg-slate-300 dark:bg-[#2C3444]" />
            <span className="font-mono-nums text-slate-500 dark:text-slate-400">
              v{appVersion}
            </span>
          </>
        )}
      </div>
    </footer>
  );
};
