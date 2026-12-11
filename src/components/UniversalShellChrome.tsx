import React, { useState } from 'react';
import {
  Archive,
  Camera,
  ChevronDown,
  ChevronUp,
  FileDown,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  Home,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  Moon,
  PlusCircle,
  Printer,
  Save,
  Search,
  Settings as SettingsIcon,
  Share2,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import type {
  ActiveWorkspace,
  AppLanguage,
  AppSettings,
  DocumentRecord,
  NavTab,
  RibbonTabId,
  ThemeMode,
} from '../types';
import { getT } from '../i18n/translations';
import { useUiMode } from '../hooks/useUiMode';
import {
  dispatchWorkspaceCommand,
  type ActiveWorkspaceTelemetry,
  type DesktopTabItem,
} from '../services/desktopBridge';
import {
  getRibbonTabLabel,
  RIBBON_TAB_GROUPS,
  RIBBON_TABS,
} from './RibbonConfig';
import { RibbonIcon } from './RibbonIcon';

interface AndroidRibbonChromeProps {
  language: AppLanguage;
  theme: ThemeMode;
  isDarkResolved: boolean;
  activeTab: NavTab;
  activeRibbonTab: RibbonTabId;
  ribbonCollapsed: boolean;
  workspace: ActiveWorkspace;
  openTabs: DesktopTabItem[];
  activeTabId: string | null;
  recentVaultDocs: DocumentRecord[];
  telemetry: ActiveWorkspaceTelemetry | null;
  settings: AppSettings;
  onSelectTab: (tab: NavTab) => void;
  onSelectRibbonTab: (tab: RibbonTabId) => void;
  onToggleRibbonCollapsed: () => void;
  onSelectDocumentTab: (tabId: string) => void;
  onCloseAllTabsToHome: () => void;
  onOpenPdfFile: () => void;
  onCreateBlankPdf: () => void;
  onOpenWorkspace: (ws: ActiveWorkspace) => void;
  onExportBackupZip: () => void;
  onToggleLanguage: () => void;
  onSetTheme: (theme: ThemeMode) => void;
  onExecuteAction: (actionId: string) => void;
  onOpenProperties: () => void;
  onOpenCommandPalette: () => void;
}

export const AndroidRibbonChrome: React.FC<AndroidRibbonChromeProps> = ({
  language,
  theme,
  isDarkResolved,
  activeTab,
  activeRibbonTab,
  ribbonCollapsed,
  workspace,
  openTabs,
  activeTabId,
  recentVaultDocs,
  telemetry,
  settings,
  onSelectRibbonTab,
  onToggleRibbonCollapsed,
  onSelectDocumentTab,
  onCloseAllTabsToHome,
  onOpenPdfFile,
  onCreateBlankPdf,
  onOpenWorkspace,
  onExportBackupZip,
  onToggleLanguage,
  onSetTheme,
  onExecuteAction,
  onOpenProperties,
  onOpenCommandPalette,
}) => {
  const { isMobileMode, isTabletMode, selectedUiMode } = useUiMode();
  const [fileSheetOpen, setFileSheetOpen] = useState(false);

  if (!isMobileMode && !isTabletMode) return null;

  const isBn = language === 'bn';
  const isViewer = workspace.type === 'viewer';
  const isEditor = workspace.type === 'editor';
  const isPdfActive = isViewer || isEditor;
  const activeDocTab = openTabs.find((t) => t.id === activeTabId) || null;
  const activeGroups =
    activeRibbonTab === 'file' ? RIBBON_TAB_GROUPS.home : RIBBON_TAB_GROUPS[activeRibbonTab];

  const isItemActive = (id: string): boolean => {
    if (id === 'nav_home') return workspace.type === 'none' && activeTab === 'home';
    if (id === 'nav_files') return workspace.type === 'none' && activeTab === 'files';
    if (id === 'nav_tools') return workspace.type === 'none' && activeTab === 'tools';
    if (id === 'nav_settings') return workspace.type === 'none' && activeTab === 'settings';
    if (id === 'open_word_creator') return workspace.type === 'wordCreator';
    if (id === 'open_scanner') return workspace.type === 'scanner';
    if (id === 'open_ocr') return workspace.type === 'ocr';
    if (id === 'open_compare') return workspace.type === 'compare';
    if (id === 'open_organizer') return workspace.type === 'organizer';
    if (id === 'open_batch') {
      return workspace.type === 'toolRunner' && workspace.toolId === 'batchPipeline';
    }
    if (id === 'theme_dark') return theme === 'dark';
    if (id === 'theme_light') return theme === 'light';
    if (id === 'theme_auto') return theme === 'auto';
    if (id === 'ui_auto') return selectedUiMode === 'auto';
    if (id === 'ui_desktop') return selectedUiMode === 'desktop';
    if (id === 'ui_tablet') return selectedUiMode === 'tablet';
    if (id === 'ui_mobile') return selectedUiMode === 'mobile';
    if (id === 'dock_left') return settings.panelDockSide === 'left';
    if (id === 'dock_right') return settings.panelDockSide === 'right';
    if (id === 'toggle_palm') return Boolean(settings.stylusPalmRejection);
    if (id === 'toggle_density') return settings.toolbarDensity === 'compact';

    if (telemetry) {
      if (id === 'toggle_rulers') return Boolean(telemetry.showRulers);
      if (id === 'toggle_grid') return Boolean(telemetry.showGrid);
      if (id === 'toggle_ortho') return Boolean(telemetry.orthoSnap);
      if (id === 'toggle_pages_panel') return Boolean(telemetry.leftRailOpen);
      if (id === 'open_info_panel') return Boolean(telemetry.rightPaneOpen);
      if (id === 'toggle_split_view') return Boolean(telemetry.splitViewEnabled);
      if (id === 'view_continuous') return telemetry.viewMode === 'continuous';
      if (id === 'view_single') return telemetry.viewMode === 'single';
      if (id === 'view_double') return telemetry.viewMode === 'double';
      if (id === 'form_toggle_fill') return Boolean(telemetry.formFillMode);
      const tTool = telemetry.activeTool;
      if (id === `comment_${tTool}` || id === `viewer_${tTool}` || id === `edit_${tTool}`) {
        return true;
      }
      if (isViewer && id === 'viewer_select_text' && Boolean(telemetry.textSelectEnabled)) {
        return true;
      }
      if (isEditor && id === 'edit_text_mode' && tTool === 'selectText') return true;
      if (isEditor && id === 'edit_objects_mode' && tTool === 'select') return true;
    }
    return false;
  };

  const runTool = (toolId: string) => {
    setFileSheetOpen(false);
    onOpenWorkspace({
      type: 'toolRunner',
      toolId,
      preselectedDocId: 'docId' in workspace ? workspace.docId : undefined,
    });
  };

  return (
    <>
      <div className="fixed top-0 left-0 right-0 z-[65] flex flex-col select-none bg-[#F1F4F9] dark:bg-[#0D1118] pt-safe">
        {/* ROW 1: Compact Android Top Studio Header (44px) */}
        <div className="h-[44px] px-2.5 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-[#1E2534] bg-[#E8ECF4] dark:bg-[#0D1118]">
          <button
            type="button"
            onClick={() => {
              if (workspace.type !== 'none') {
                onCloseAllTabsToHome();
              }
            }}
            className="flex items-center gap-2 min-w-0 min-h-[40px]"
          >
            <span className="w-7 h-7 rounded-[7px] bg-gradient-to-br from-[#6366F1] to-[#4338CA] text-white flex items-center justify-center shrink-0 shadow-xs">
              <FileText className="w-4 h-4 stroke-[2.2]" />
            </span>
            <div className="min-w-0 text-left">
              <p className="font-display text-[13px] font-bold leading-tight text-slate-900 dark:text-white truncate">
                {activeDocTab ? activeDocTab.title : 'PDF Master'}
              </p>
              {isPdfActive && telemetry && (
                <p className="text-[10px] font-mono-nums text-slate-500 dark:text-slate-400 leading-none mt-0.5">
                  {isBn
                    ? `পৃষ্ঠা ${telemetry.currentPage}/${telemetry.pageCount}`
                    : `Page ${telemetry.currentPage} of ${telemetry.pageCount}`}{' '}
                  · {Math.round(telemetry.scale * 100)}%
                </p>
              )}
            </div>
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            {isEditor && (
              <button
                type="button"
                onClick={() => dispatchWorkspaceCommand('undo')}
                aria-label="Undo"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 active:bg-black/10 dark:active:bg-white/10"
              >
                <Undo2 className="w-4 h-4" />
              </button>
            )}
            {isPdfActive && (
              <button
                type="button"
                onClick={() => dispatchWorkspaceCommand(isEditor ? 'saveVersion' : 'saveCopy')}
                aria-label="Save"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#4F46E5] dark:text-[#A5B4FC] active:bg-[#4F46E5]/15"
              >
                <Save className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="Quick Search"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 active:bg-black/10 dark:active:bg-white/10"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleLanguage}
              aria-label="Toggle Language"
              className="h-9 px-2 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 active:bg-black/10 dark:active:bg-white/10"
            >
              {isBn ? 'EN' : 'বাং'}
            </button>
            <button
              type="button"
              onClick={() => onSetTheme(isDarkResolved ? 'light' : 'dark')}
              aria-label="Toggle theme"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 active:bg-black/10 dark:active:bg-white/10"
            >
              {isDarkResolved ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onToggleRibbonCollapsed}
              aria-label={ribbonCollapsed ? 'Expand Ribbon' : 'Collapse Ribbon'}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 active:bg-black/10 dark:active:bg-white/10"
            >
              {ribbonCollapsed ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronUp className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* ROW 2: Horizontally Scrollable 10-Tab Strip (38px) */}
        <div className="h-[38px] px-2 bg-[#F1F4F9] dark:bg-[#121722] border-b border-slate-200 dark:border-[#202838] flex items-center gap-1 overflow-x-auto no-scrollbar">
          {/* Primary File Tab */}
          <button
            type="button"
            onClick={() => setFileSheetOpen(true)}
            className="h-[28px] px-3 rounded-[6px] bg-[#4F46E5] active:bg-[#3730A3] text-white text-[12px] font-semibold whitespace-nowrap shrink-0 flex items-center"
          >
            {getRibbonTabLabel('file', language)}
          </button>

          {RIBBON_TABS.filter((t) => t.id !== 'file').map((tab) => {
            const active = activeRibbonTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (active && ribbonCollapsed) {
                    onToggleRibbonCollapsed();
                  } else {
                    onSelectRibbonTab(tab.id);
                    if (ribbonCollapsed) onToggleRibbonCollapsed();
                  }
                }}
                className={`relative h-[38px] px-3 text-[12.5px] font-medium whitespace-nowrap shrink-0 flex items-center transition-colors ${
                  active
                    ? 'text-[#4F46E5] dark:text-[#A5B4FC] font-semibold'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <span>{isBn ? tab.labelBn : tab.labelEn}</span>
                {active && (
                  <span className="absolute bottom-0 left-2 right-2 h-[2.5px] rounded-t-full bg-[#4F46E5] dark:bg-[#818CF8]" />
                )}
              </button>
            );
          })}
        </div>

        {/* ROW 3: Touch-Sized Scrollable Single-Row Ribbon Tools (56px, collapsible) */}
        {!ribbonCollapsed && (
          <div className="h-[56px] px-2 bg-[#F8FAFC] dark:bg-[#161C28] border-b border-slate-200 dark:border-[#242C3D] flex items-center gap-1 overflow-x-auto no-scrollbar">
            {activeGroups.map((group, gIdx) => (
              <React.Fragment key={group.id}>
                {gIdx > 0 && (
                  <div className="w-px h-7 mx-1 bg-slate-200 dark:bg-[#263044] shrink-0" />
                )}
                {group.items.map((item) => {
                  const active = isItemActive(item.id);
                  const singleLabel = (isBn ? item.labelBn : item.labelEn).replace(/\n/g, ' ');
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onExecuteAction(item.id)}
                      className={`min-h-[42px] px-2.5 rounded-[8px] flex flex-col items-center justify-center gap-0.5 shrink-0 transition-colors ${
                        active
                          ? 'bg-[#4F46E5]/18 dark:bg-[#4F46E5]/30 text-[#4338CA] dark:text-[#C7D2FE] ring-1 ring-[#6366F1]/50'
                          : item.tone === 'danger'
                          ? 'text-rose-600 dark:text-rose-400 active:bg-rose-500/15'
                          : item.tone === 'success'
                          ? 'text-emerald-600 dark:text-emerald-400 active:bg-emerald-500/15'
                          : 'text-slate-700 dark:text-slate-200 active:bg-black/8 dark:active:bg-white/10'
                      }`}
                    >
                      <RibbonIcon name={item.icon} className="w-[17px] h-[17px] shrink-0" />
                      <span className="text-[10px] font-medium whitespace-nowrap leading-none">
                        {singleLabel}
                      </span>
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        )}
      </div>

      {/* ANDROID FILE BACKSTAGE SHEET */}
      {fileSheetOpen && (
        <div
          className="fixed inset-0 z-[95] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center"
          onClick={() => setFileSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#131924] border-t sm:border border-slate-200 dark:border-[#242D3F] p-4 pb-safe space-y-3 shadow-2xl"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {isBn ? 'ফাইল মেনু' : 'File & Document Actions'}
              </h3>
              <button
                type="button"
                onClick={() => setFileSheetOpen(false)}
                className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setFileSheetOpen(false);
                  onOpenPdfFile();
                }}
                className="min-h-[48px] px-3 rounded-xl bg-[#4F46E5] text-white text-xs font-semibold flex items-center gap-2.5"
              >
                <FolderOpen className="w-4 h-4 shrink-0" />
                <span>{isBn ? 'পিডিএফ খুলুন' : 'Open PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFileSheetOpen(false);
                  onCreateBlankPdf();
                }}
                className="min-h-[48px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B2333] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-2.5"
              >
                <FilePlus2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>{isBn ? 'নতুন পিডিএফ' : 'New Blank PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFileSheetOpen(false);
                  onOpenWorkspace({ type: 'wordCreator' });
                }}
                className="min-h-[48px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B2333] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-2.5"
              >
                <FileText className="w-4 h-4 text-blue-500 shrink-0" />
                <span>{isBn ? 'ওয়ার্ড স্টুডিও' : 'Word Studio'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFileSheetOpen(false);
                  onOpenWorkspace({ type: 'scanner' });
                }}
                className="min-h-[48px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B2333] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-2.5"
              >
                <Camera className="w-4 h-4 text-cyan-500 shrink-0" />
                <span>{isBn ? 'ক্যামেরা স্ক্যান' : 'Scan Document'}</span>
              </button>
              <button
                type="button"
                onClick={() => runTool('imagesToPdf')}
                className="min-h-[48px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B2333] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-2.5"
              >
                <ImageIcon className="w-4 h-4 text-amber-500 shrink-0" />
                <span>{isBn ? 'ছবি থেকে PDF' : 'Images to PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFileSheetOpen(false);
                  onExportBackupZip();
                }}
                className="min-h-[48px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B2333] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-2.5"
              >
                <Archive className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>{isBn ? 'ব্যাকআপ (.zip)' : 'Vault Backup ZIP'}</span>
              </button>
            </div>

            {isPdfActive && (
              <div className="pt-2 border-t border-slate-200 dark:border-[#242D3F] grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFileSheetOpen(false);
                    dispatchWorkspaceCommand(isEditor ? 'saveVersion' : 'saveCopy');
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B2333] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-2"
                >
                  <Save className="w-4 h-4 text-indigo-400" />
                  <span>{isBn ? 'সেভ করুন' : 'Save Changes'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileSheetOpen(false);
                    dispatchWorkspaceCommand('saveCopy');
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B2333] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-2"
                >
                  <FileDown className="w-4 h-4 text-slate-400" />
                  <span>{isBn ? 'কপি সংরক্ষণ' : 'Save As Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileSheetOpen(false);
                    dispatchWorkspaceCommand('print');
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B2333] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-2"
                >
                  <Printer className="w-4 h-4 text-slate-400" />
                  <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileSheetOpen(false);
                    dispatchWorkspaceCommand('share');
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B2333] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-2"
                >
                  <Share2 className="w-4 h-4 text-slate-400" />
                  <span>{isBn ? 'শেয়ার' : 'Share File'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileSheetOpen(false);
                    onOpenProperties();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B2333] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-2 col-span-2"
                >
                  <Info className="w-4 h-4 text-slate-400" />
                  <span>{isBn ? 'ডকুমেন্ট প্রোপার্টিজ' : 'Document Properties'}</span>
                </button>
              </div>
            )}

            {/* Export Options */}
            <div className="pt-2 border-t border-slate-200 dark:border-[#242D3F] space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {isBn ? 'রূপান্তর ও এক্সপোর্ট' : 'Export To'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'pdfToDocx', label: 'Word (.docx)' },
                  { id: 'pdfToXlsx', label: 'Excel (.xlsx)' },
                  { id: 'pdfToPptx', label: 'PowerPoint' },
                  { id: 'extractImages', label: 'Images' },
                  { id: 'extractText', label: 'Text' },
                  { id: 'pdfAExport', label: 'PDF/A' },
                ].map((exp) => (
                  <button
                    key={exp.id}
                    type="button"
                    onClick={() => runTool(exp.id)}
                    className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-[#1B2333] text-slate-700 dark:text-slate-200 text-xs font-medium"
                  >
                    {exp.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Open / Recent Files */}
            {(openTabs.length > 0 || recentVaultDocs.length > 0) && (
              <div className="pt-2 border-t border-slate-200 dark:border-[#242D3F] space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {isBn ? 'সাম্প্রতিক ও খোলা ফাইল' : 'Open & Recent Documents'}
                </p>
                <div className="space-y-1">
                  {openTabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setFileSheetOpen(false);
                        onSelectDocumentTab(tab.id);
                      }}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-[#4F46E5]/10 dark:bg-[#4F46E5]/20 text-left flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-white"
                    >
                      <span className="truncate">{tab.title}</span>
                      <span className="text-[10px] text-[#4F46E5] dark:text-[#A5B4FC] shrink-0">
                        {isBn ? 'খোলা' : 'Open'}
                      </span>
                    </button>
                  ))}
                  {recentVaultDocs
                    .filter((d) => !d.isTrashed && !d.isVaultLocked)
                    .slice(0, 5)
                    .map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          setFileSheetOpen(false);
                          onOpenWorkspace({ type: 'viewer', docId: d.id });
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-[#1B2333] text-left flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-200"
                      >
                        <span className="truncate">{d.name}</span>
                        <span className="text-[10px] font-mono-nums text-slate-400 shrink-0">
                          {d.pageCount}p
                        </span>
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

// Keep backwards-compatible exports for TabletSideRail & UniversalBottomNavBar (used when Dashboard is active)
interface UniversalShellHeaderProps {
  language: AppLanguage;
  isDarkResolved: boolean;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onImportPdf: () => void;
  onOpenWorkspace: (ws: ActiveWorkspace) => void;
  onToggleLanguage: () => void;
  onSetTheme: (theme: ThemeMode) => void;
}

export const TabletTopHeader: React.FC<UniversalShellHeaderProps> = () => null;
export const MobileTopHeader: React.FC<
  Pick<
    UniversalShellHeaderProps,
    'language' | 'isDarkResolved' | 'onSelectTab' | 'onImportPdf' | 'onToggleLanguage' | 'onSetTheme'
  >
> = () => null;

interface TabletSideRailProps {
  language: AppLanguage;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

export const TabletSideRail: React.FC<TabletSideRailProps> = ({
  language,
  activeTab,
  onSelectTab,
}) => {
  const { isTabletMode } = useUiMode();
  if (!isTabletMode) return null;
  const t = getT(language);

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: t.nav.home, icon: <Home className="w-5 h-5" /> },
    { id: 'files', label: t.nav.files, icon: <Folder className="w-5 h-5" /> },
    { id: 'tools', label: t.nav.tools, icon: <LayoutGrid className="w-5 h-5" /> },
    { id: 'create', label: t.nav.create, icon: <PlusCircle className="w-5 h-5" /> },
    { id: 'settings', label: t.nav.settings, icon: <SettingsIcon className="w-5 h-5" /> },
  ];

  return (
    <aside
      aria-label="Tablet navigation"
      className="hidden min-[560px]:flex flex-col w-[74px] shrink-0 bg-white dark:bg-[#111622] border-r border-slate-200 dark:border-[#1E2534] py-3 px-1.5 gap-1.5 sticky top-[var(--pm-desktop-top,0px)] h-[calc(100vh-var(--pm-desktop-top,0px))]"
    >
      {navItems.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            className={`min-h-[54px] w-full rounded-xl flex flex-col items-center justify-center gap-1 transition-colors px-1 ${
              active
                ? 'bg-[#4F46E5]/15 text-[#4F46E5] dark:text-[#A5B4FC] font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/6 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {item.icon}
            <span className="text-[11px] leading-none truncate max-w-full">{item.label}</span>
          </button>
        );
      })}
    </aside>
  );
};

interface BottomNavBarProps {
  language: AppLanguage;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

export const UniversalBottomNavBar: React.FC<BottomNavBarProps> = ({
  language,
  activeTab,
  onSelectTab,
}) => {
  const { isMobileMode, isTabletMode } = useUiMode();
  if (!isMobileMode && !isTabletMode) return null;

  const t = getT(language);
  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: t.nav.home, icon: <Home className="w-5 h-5" /> },
    { id: 'files', label: t.nav.files, icon: <Folder className="w-5 h-5" /> },
    { id: 'tools', label: t.nav.tools, icon: <LayoutGrid className="w-5 h-5" /> },
    { id: 'create', label: t.nav.create, icon: <PlusCircle className="w-5 h-5" /> },
    { id: 'settings', label: t.nav.settings, icon: <SettingsIcon className="w-5 h-5" /> },
  ];

  return (
    <nav
      aria-label="Bottom navigation"
      className={`${
        isTabletMode ? 'min-[560px]:hidden' : ''
      } fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-[#0D1118]/95 backdrop-blur-md border-t border-slate-200 dark:border-[#1E2534] pb-safe`}
    >
      <div className="grid grid-cols-5 items-center h-[58px] max-w-xl mx-auto">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`min-h-[44px] h-full flex flex-col items-center justify-center gap-1 relative transition-colors ${
                active
                  ? 'text-[#4F46E5] dark:text-[#A5B4FC] font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {active && (
                <span className="absolute top-0 inset-x-4 h-[2px] bg-[#4F46E5] dark:bg-[#818CF8] rounded-b-full" />
              )}
              {item.icon}
              <span className="text-[10.5px] leading-none tracking-tight whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
