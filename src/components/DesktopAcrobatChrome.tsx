import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Edit3,
  FileDown,
  FilePlus2,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  Maximize2,
  Moon,
  Plus,
  Printer,
  Redo2,
  Save,
  Search,
  Share2,
  Sun,
  Trash2,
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
import { useUiMode } from '../hooks/useUiMode';
import {
  dispatchWorkspaceCommand,
  getDesktopBridge,
  type ActiveWorkspaceTelemetry,
  type DesktopRecentFile,
  type DesktopTabItem,
  type DesktopWindowState,
} from '../services/desktopBridge';
import {
  getRibbonTabLabel,
  RIBBON_TAB_GROUPS,
  RIBBON_TABS,
  type RibbonItemDef,
} from './RibbonConfig';
import { RibbonIcon } from './RibbonIcon';

interface DesktopAcrobatChromeProps {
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
  isDesktopApp: boolean;
  onSelectTab: (tab: NavTab) => void;
  onSelectRibbonTab: (tab: RibbonTabId) => void;
  onToggleRibbonCollapsed: () => void;
  onSelectDocumentTab: (tabId: string) => void;
  onCloseDocumentTab: (tabId: string) => void;
  onCloseAllTabsToHome: () => void;
  onOpenPdfFile: () => void;
  onOpenRecentDiskFile: (filePath: string) => void;
  onCreateBlankPdf: () => void;
  onOpenWorkspace: (ws: ActiveWorkspace) => void;
  onPickDocForWorkspace: (mode: 'editor' | 'organizer') => void;
  onExportBackupZip: () => void;
  onToggleLanguage: () => void;
  onSetTheme: (theme: ThemeMode) => void;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onExecuteAction: (actionId: string) => void;
  onOpenShortcuts: () => void;
  onOpenAbout: () => void;
  onOpenProperties: () => void;
  onOpenCommandPalette: () => void;
}

interface FileMenuEntry {
  id: string;
  label?: string;
  shortcut?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  divider?: boolean;
  danger?: boolean;
  submenuItems?: Array<{
    id: string;
    label: string;
    subtitle?: string;
    onClick: () => void;
  }>;
  onClick?: () => void;
}

export const DesktopAcrobatChrome: React.FC<DesktopAcrobatChromeProps> = ({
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
  isDesktopApp,
  onSelectTab,
  onSelectRibbonTab,
  onToggleRibbonCollapsed,
  onSelectDocumentTab,
  onCloseDocumentTab,
  onCloseAllTabsToHome,
  onOpenPdfFile,
  onOpenRecentDiskFile,
  onCreateBlankPdf,
  onOpenWorkspace,
  onExportBackupZip,
  onToggleLanguage,
  onSetTheme,
  onExecuteAction,
  onOpenProperties,
  onOpenCommandPalette,
}) => {
  const isBn = language === 'bn';
  const bridge = getDesktopBridge();
  const { isDesktopMode, selectedUiMode } = useUiMode();
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [openSubmenuId, setOpenSubmenuId] = useState<string | null>(null);
  const [recentDiskFiles, setRecentDiskFiles] = useState<DesktopRecentFile[]>([]);
  const [windowState, setWindowState] = useState<DesktopWindowState>({
    isMaximized: false,
    isFullscreen: false,
  });
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Sync Electron window state & load recent disk files
  useEffect(() => {
    if (!isDesktopApp || !bridge) return;
    void bridge
      .getWindowState?.()
      .then((state) => {
        if (state) setWindowState(state);
      })
      .catch(() => {});
    void bridge
      .getRecentFiles?.()
      .then((list) => {
        if (Array.isArray(list)) setRecentDiskFiles(list);
      })
      .catch(() => {});
    const unsub = bridge.onWindowStateChange?.((state) => {
      setWindowState(state);
    });
    return () => {
      unsub?.();
    };
  }, [isDesktopApp, bridge, workspace.type, openTabs.length]);

  useEffect(() => {
    if (fileMenuOpen && isDesktopApp && bridge?.getRecentFiles) {
      void bridge
        .getRecentFiles()
        .then((list) => {
          if (Array.isArray(list)) setRecentDiskFiles(list);
        })
        .catch(() => {});
    }
    if (!fileMenuOpen) setOpenSubmenuId(null);
  }, [fileMenuOpen, isDesktopApp, bridge]);

  // Close File menu on outside click or Escape
  useEffect(() => {
    if (!fileMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFileMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [fileMenuOpen]);

  if (!isDesktopMode) return null;

  const isViewer = workspace.type === 'viewer';
  const isEditor = workspace.type === 'editor';
  const isPdfActive = isViewer || isEditor;
  const activeDocTab = openTabs.find((t) => t.id === activeTabId) || null;

  const runTool = (toolId: string) => {
    setFileMenuOpen(false);
    onOpenWorkspace({
      type: 'toolRunner',
      toolId,
      preselectedDocId: 'docId' in workspace ? workspace.docId : undefined,
    });
  };

  const recentEntries: NonNullable<FileMenuEntry['submenuItems']> = [
    ...recentDiskFiles.map((rf) => ({
      id: `disk_${rf.path}`,
      label: rf.name,
      subtitle: rf.path,
      onClick: () => onOpenRecentDiskFile(rf.path),
    })),
    ...recentVaultDocs
      .filter((d) => !d.isTrashed && !d.isVaultLocked)
      .slice(0, 8)
      .map((d) => ({
        id: `vault_${d.id}`,
        label: d.name,
        subtitle: `${d.pageCount} ${isBn ? 'পৃষ্ঠা' : 'pages'}`,
        onClick: () => onOpenWorkspace({ type: 'viewer', docId: d.id }),
      })),
  ];

  const fileMenuItems: FileMenuEntry[] = [
    {
      id: 'open-pdf',
      label: isBn ? 'পিডিএফ খুলুন...' : 'Open PDF...',
      shortcut: 'Ctrl+O',
      icon: <FolderOpen className="w-4 h-4 text-indigo-400" />,
      onClick: onOpenPdfFile,
    },
    {
      id: 'recent-files',
      label: isBn ? 'সাম্প্রতিক ফাইল' : 'Recent Files',
      icon: <Clock className="w-4 h-4 text-slate-400" />,
      disabled: recentEntries.length === 0,
      submenuItems: recentEntries,
    },
    { id: 'div-f1', divider: true },
    {
      id: 'new-blank',
      label: isBn ? 'নতুন ফাঁকা পিডিএফ' : 'New Blank PDF',
      shortcut: 'Ctrl+N',
      icon: <FilePlus2 className="w-4 h-4 text-emerald-400" />,
      onClick: onCreateBlankPdf,
    },
    {
      id: 'new-word',
      label: isBn ? 'নতুন ওয়ার্ড ডকুমেন্ট' : 'Create Word Document',
      icon: <FileText className="w-4 h-4 text-blue-400" />,
      onClick: () => onOpenWorkspace({ type: 'wordCreator' }),
    },
    {
      id: 'scan-cam',
      label: isBn ? 'ডকুমেন্ট স্ক্যান (ক্যামেরা)' : 'Scan Document (Camera)',
      icon: <Camera className="w-4 h-4 text-cyan-400" />,
      onClick: () => onOpenWorkspace({ type: 'scanner' }),
    },
    {
      id: 'img-to-pdf',
      label: isBn ? 'ছবি থেকে পিডিএফ' : 'Images to PDF',
      icon: <ImageIcon className="w-4 h-4 text-amber-400" />,
      onClick: () => runTool('imagesToPdf'),
    },
    { id: 'div-f2', divider: true },
    {
      id: 'save-doc',
      label: isEditor
        ? isBn
          ? 'ভল্টে সেভ করুন'
          : 'Save Changes to Vault'
        : isBn
        ? 'নতুন কপি সেভ করুন'
        : 'Save',
      shortcut: 'Ctrl+S',
      icon: <Save className="w-4 h-4 text-indigo-400" />,
      disabled: !isPdfActive,
      onClick: () => dispatchWorkspaceCommand(isEditor ? 'saveVersion' : 'saveCopy'),
    },
    {
      id: 'save-as',
      label: isBn ? 'পিডিএফ হিসেবে সংরক্ষণ...' : 'Save As PDF Copy...',
      icon: <FileDown className="w-4 h-4 text-slate-400" />,
      disabled: !isPdfActive,
      onClick: () => dispatchWorkspaceCommand('saveCopy'),
    },
    {
      id: 'export-sub',
      label: isBn ? 'এক্সপোর্ট করুন' : 'Export To',
      icon: <Copy className="w-4 h-4 text-slate-400" />,
      submenuItems: [
        {
          id: 'exp-word',
          label: isBn ? 'মাইক্রোসফট ওয়ার্ড (.docx)' : 'Microsoft Word (.docx)',
          onClick: () => runTool('pdfToDocx'),
        },
        {
          id: 'exp-excel',
          label: isBn ? 'মাইক্রোসফট এক্সেল (.xlsx)' : 'Microsoft Excel (.xlsx)',
          onClick: () => runTool('pdfToXlsx'),
        },
        {
          id: 'exp-ppt',
          label: isBn ? 'পাওয়ারপয়েন্ট (.pptx)' : 'PowerPoint (.pptx)',
          onClick: () => runTool('pdfToPptx'),
        },
        {
          id: 'exp-img',
          label: isBn ? 'ছবি সমূহ (PNG/JPG)' : 'Extract All Images',
          onClick: () => runTool('extractImages'),
        },
        {
          id: 'exp-txt',
          label: isBn ? 'টেক্সট (.txt)' : 'Extract Text',
          onClick: () => runTool('extractText'),
        },
        {
          id: 'exp-pdfa',
          label: isBn ? 'PDF/A আর্কাইভ' : 'PDF/A Archive Preflight',
          onClick: () => runTool('pdfAExport'),
        },
      ],
    },
    { id: 'div-f3', divider: true },
    {
      id: 'print-doc',
      label: isBn ? 'প্রিন্ট...' : 'Print...',
      shortcut: 'Ctrl+P',
      icon: <Printer className="w-4 h-4 text-slate-400" />,
      disabled: !isPdfActive,
      onClick: () => dispatchWorkspaceCommand('print'),
    },
    {
      id: 'nup-print',
      label: isBn ? 'এন-আপ / বুকলেট প্রিন্ট' : 'N-Up / Booklet Layout',
      icon: <LayoutGrid className="w-4 h-4 text-slate-400" />,
      onClick: () => runTool('nUpPrint'),
    },
    {
      id: 'share-doc',
      label: isBn ? 'শেয়ার / পাঠান...' : 'Share / Send File...',
      icon: <Share2 className="w-4 h-4 text-slate-400" />,
      disabled: !isPdfActive,
      onClick: () => dispatchWorkspaceCommand('share'),
    },
    {
      id: 'doc-props',
      label: isBn ? 'ডকুমেন্ট প্রোপার্টিজ...' : 'Document Properties...',
      shortcut: 'Ctrl+D',
      icon: <Info className="w-4 h-4 text-slate-400" />,
      onClick: onOpenProperties,
    },
    {
      id: 'backup-vault',
      label: isBn ? 'ভল্ট ব্যাকআপ এক্সপোর্ট (.zip)' : 'Export Vault Backup (.zip)',
      icon: <Archive className="w-4 h-4 text-emerald-400" />,
      onClick: onExportBackupZip,
    },
    { id: 'div-f4', divider: true },
    {
      id: 'close-tab',
      label: isBn ? 'বর্তমান ট্যাব বন্ধ করুন' : 'Close Active Tab',
      shortcut: 'Ctrl+W',
      icon: <X className="w-4 h-4 text-slate-400" />,
      disabled: !activeTabId,
      onClick: () => {
        if (activeTabId) onCloseDocumentTab(activeTabId);
      },
    },
    ...(isDesktopApp
      ? [
          {
            id: 'exit-app',
            label: isBn ? 'অ্যাপ থেকে বের হন' : 'Exit PDF Master',
            shortcut: 'Alt+F4',
            danger: true,
            onClick: () => void bridge?.windowClose?.(),
          },
        ]
      : []),
  ];

  // Determine active highlight state for ribbon items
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
      if (isViewer) {
        if (id === 'viewer_hand') return tTool === 'hand';
        if (id === 'viewer_select_text') return Boolean(telemetry.textSelectEnabled) || tTool === 'selectText';
        if (id === 'viewer_loupe') return tTool === 'loupe';
        if (id === 'comment_highlight') return tTool === 'highlight';
        if (id === 'comment_underline') return tTool === 'underline';
        if (id === 'comment_strikeout') return tTool === 'strikeout';
        if (id === 'comment_note') return tTool === 'note';
        if (id === 'comment_pen') return tTool === 'pen';
        if (id === 'comment_eraser') return tTool === 'eraser';
        if (id === 'comment_whiteout') return tTool === 'whiteout';
        if (id === 'comment_text') return tTool === 'text';
        if (id === 'comment_rect') return tTool === 'rect';
        if (id === 'comment_circle') return tTool === 'circle';
        if (id === 'comment_arrow') return tTool === 'arrow';
        if (id === 'comment_stamp') return tTool === 'stamp';
        if (id === 'viewer_redact_area') return tTool === 'redact';
        if (id === 'measure_distance') return tTool === 'measure_distance';
        if (id === 'measure_area') return tTool === 'measure_area';
      }
      if (isEditor) {
        if (id === 'edit_select') return tTool === 'select';
        if (id === 'edit_text_mode' || id === 'enter_edit_text') return tTool === 'selectText';
        if (id === 'edit_add_text') return tTool === 'text';
        if (id === 'edit_objects_mode' || id === 'enter_edit_objects') return tTool === 'select';
        if (id === 'edit_shape_rect') return tTool === 'rect';
        if (id === 'edit_shape_circle') return tTool === 'circle';
        if (id === 'edit_shape_line') return tTool === 'line';
        if (id === 'edit_shape_arrow') return tTool === 'arrow';
        if (id === 'form_add_text') return tTool === 'formText';
        if (id === 'form_add_check') return tTool === 'formCheck';
        if (id === 'form_add_dropdown') return tTool === 'formDropdown';
      }
    }
    return false;
  };

  const activeGroups =
    activeRibbonTab === 'file' ? RIBBON_TAB_GROUPS.home : RIBBON_TAB_GROUPS[activeRibbonTab];

  const docTitleText = activeDocTab
    ? `${activeDocTab.title} - PDF Master`
    : 'PDF Master';

  const renderRibbonButton = (item: RibbonItemDef, compact = false) => {
    const active = isItemActive(item.id);
    const label = isBn ? item.labelBn : item.labelEn;
    const singleLineTitle = label.replace(/\n/g, ' ');

    if (compact) {
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => onExecuteAction(item.id)}
          title={singleLineTitle}
          className={`h-[24px] px-1.5 rounded-[5px] flex items-center justify-center gap-1 text-[10.5px] font-medium transition-colors whitespace-nowrap ${
            active
              ? 'bg-[#4F46E5]/18 dark:bg-[#4F46E5]/30 text-[#4338CA] dark:text-[#C7D2FE] ring-1 ring-[#6366F1]/50'
              : item.tone === 'danger'
              ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/12'
              : 'text-slate-700 dark:text-slate-200 hover:bg-black/6 dark:hover:bg-white/8'
          }`}
        >
          <RibbonIcon name={item.icon} className="w-[14px] h-[14px] shrink-0" />
        </button>
      );
    }

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onExecuteAction(item.id)}
        title={singleLineTitle}
        className={`h-[52px] min-w-[46px] max-w-[66px] px-1.5 rounded-[6px] flex flex-col items-center justify-center gap-1 transition-all shrink-0 ${
          active
            ? 'bg-[#4F46E5]/15 dark:bg-[#4F46E5]/28 text-[#4338CA] dark:text-[#C7D2FE] ring-1 ring-[#6366F1]/55 shadow-2xs'
            : item.tone === 'danger'
            ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
            : item.tone === 'success'
            ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10'
            : 'text-slate-700 dark:text-slate-200 hover:bg-black/6 dark:hover:bg-white/8 hover:text-slate-950 dark:hover:text-white'
        }`}
      >
        <RibbonIcon name={item.icon} className="w-[17px] h-[17px] shrink-0 stroke-[1.75]" />
        <span className="text-[10px] leading-[1.1] font-medium text-center whitespace-pre-line line-clamp-2">
          {label}
        </span>
      </button>
    );
  };

  return (
    <div
      ref={containerRef}
      className="flex fixed top-0 left-0 right-0 z-[70] flex-col select-none bg-[#F3F5F9] dark:bg-[#0D1118]"
    >
      {/* ROW 1: Windows Title Bar & Quick Access Toolbar (36px) */}
      <div className="pm-drag-region h-[36px] px-2.5 pr-0 bg-[#E6EAF2] dark:bg-[#0D1118] border-b border-slate-300/80 dark:border-[#1E2534] flex items-center justify-between gap-3">
        {/* Left: Indigo PDF Master Brand + Quick Access Icons */}
        <div className="pm-no-drag flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              onCloseAllTabsToHome();
              onSelectTab('home');
              onSelectRibbonTab('home');
            }}
            className="flex items-center gap-2 pr-1.5 py-0.5 rounded-[5px] hover:bg-black/5 dark:hover:bg-white/8 transition-colors"
          >
            <span className="w-[22px] h-[22px] rounded-[6px] bg-gradient-to-br from-[#6366F1] to-[#4338CA] text-white flex items-center justify-center shadow-xs shrink-0">
              <FileText className="w-3.5 h-3.5 stroke-[2.2]" />
            </span>
            <span className="font-display text-[12.5px] font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              PDF Master
            </span>
          </button>

          <span className="h-4 w-px bg-slate-300 dark:bg-[#242C3D]" />

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onOpenPdfFile}
              title={isBn ? 'খুলুন (Ctrl+O)' : 'Open PDF (Ctrl+O)'}
              aria-label="Open PDF"
              className="w-7 h-7 rounded-[5px] flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!isPdfActive}
              onClick={() => dispatchWorkspaceCommand(isEditor ? 'saveVersion' : 'saveCopy')}
              title={isBn ? 'সেভ (Ctrl+S)' : 'Save (Ctrl+S)'}
              aria-label="Save"
              className="w-7 h-7 rounded-[5px] flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-black/8 dark:hover:bg-white/10 disabled:opacity-35 transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!isEditor}
              onClick={() => dispatchWorkspaceCommand('undo')}
              title={isBn ? 'আনডু (Ctrl+Z)' : 'Undo (Ctrl+Z)'}
              aria-label="Undo"
              className="w-7 h-7 rounded-[5px] flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-black/8 dark:hover:bg-white/10 disabled:opacity-35 transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!isEditor}
              onClick={() => dispatchWorkspaceCommand('redo')}
              title={isBn ? 'রিডু (Ctrl+Y)' : 'Redo (Ctrl+Y)'}
              aria-label="Redo"
              className="w-7 h-7 rounded-[5px] flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-black/8 dark:hover:bg-white/10 disabled:opacity-35 transition-colors"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!isPdfActive}
              onClick={() => dispatchWorkspaceCommand('print')}
              title={isBn ? 'প্রিন্ট (Ctrl+P)' : 'Print (Ctrl+P)'}
              aria-label="Print"
              className="w-7 h-7 rounded-[5px] flex items-center justify-center text-slate-700 dark:text-slate-300 hover:bg-black/8 dark:hover:bg-white/10 disabled:opacity-35 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Center: Document Title Readout */}
        <div className="min-w-0 flex-1 flex items-center justify-center px-2">
          <span className="text-[11.5px] font-medium text-slate-600 dark:text-slate-300 truncate">
            {docTitleText}
          </span>
        </div>

        {/* Right: Quick Controls + Native Caption Buttons */}
        <div className="pm-no-drag flex items-center h-full shrink-0">
          <div className="flex items-center gap-0.5 pr-1.5">
            <button
              type="button"
              onClick={onToggleLanguage}
              title={isBn ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
              className="h-6 px-1.5 rounded-[4px] text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
            >
              {isBn ? 'EN' : 'বাংলা'}
            </button>
            <button
              type="button"
              onClick={() => onSetTheme(isDarkResolved ? 'light' : 'dark')}
              title={isDarkResolved ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle Light/Dark theme"
              className="w-7 h-6 rounded-[4px] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
            >
              {isDarkResolved ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={onToggleRibbonCollapsed}
              title={
                ribbonCollapsed
                  ? isBn
                    ? 'রিবন খুলুন'
                    : 'Expand Ribbon'
                  : isBn
                  ? 'রিবন ভাঁজ করুন'
                  : 'Collapse Ribbon'
              }
              aria-label="Toggle Ribbon Collapse"
              className="w-7 h-6 rounded-[4px] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
            >
              {ribbonCollapsed ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5" />
              )}
            </button>
            {!isDesktopApp && (
              <button
                type="button"
                onClick={() => {
                  if (document.fullscreenElement) {
                    void document.exitFullscreen?.().catch(() => {});
                  } else {
                    void document.documentElement.requestFullscreen?.().catch(() => {});
                  }
                }}
                title={isBn ? 'পূর্ণ স্ক্রিন' : 'Toggle Full Screen'}
                aria-label="Toggle full screen"
                className="w-7 h-6 rounded-[4px] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {isDesktopApp && (
            <div className="flex items-stretch h-full border-l border-slate-300/70 dark:border-[#1E2534]">
              <button
                type="button"
                onClick={() => void bridge?.windowMinimize?.()}
                aria-label="Minimize window"
                className="w-[42px] h-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <rect x="1" y="5" width="8" height="1" fill="currentColor" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => void bridge?.windowToggleMaximize?.()}
                aria-label={windowState.isMaximized ? 'Restore window' : 'Maximize window'}
                className="w-[42px] h-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
              >
                {windowState.isMaximized ? (
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                    <path
                      d="M3 1.5H8.5V7H7M1.5 3H7V8.5H1.5V3Z"
                      stroke="currentColor"
                      strokeWidth="1"
                    />
                  </svg>
                ) : (
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                    <rect x="1.5" y="1.5" width="7" height="7" stroke="currentColor" strokeWidth="1" />
                  </svg>
                )}
              </button>
              <button
                type="button"
                onClick={() => void bridge?.windowClose?.()}
                aria-label="Close window"
                className="w-[44px] h-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-[#C42B1C] hover:text-white transition-colors"
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <path
                    d="M1.5 1.5L8.5 8.5M8.5 1.5L1.5 8.5"
                    stroke="currentColor"
                    strokeWidth="1.2"
                  />
                </svg>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ROW 2: 10-Tab Ribbon Strip (34px): File, Home, View, Comment, Edit, Page, Form, Project, Setting, Help */}
      <div className="h-[34px] px-2.5 bg-[#F1F4F9] dark:bg-[#121722] border-b border-slate-200 dark:border-[#1F2737] flex items-center justify-between gap-2 relative">
        <div className="flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar">
          {/* Primary Filled File Button */}
          <div className="relative shrink-0 mr-1">
            <button
              type="button"
              onClick={() => setFileMenuOpen((v) => !v)}
              aria-expanded={fileMenuOpen}
              className={`h-[24px] px-3.5 rounded-[5px] text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                fileMenuOpen
                  ? 'bg-[#3730A3] text-white'
                  : 'bg-[#4F46E5] hover:bg-[#4338CA] text-white shadow-2xs'
              }`}
            >
              <span>{getRibbonTabLabel('file', language)}</span>
            </button>

            {fileMenuOpen && (
              <div className="fixed left-2.5 top-[70px] z-[90] w-[272px] py-1.5 rounded-[8px] bg-white dark:bg-[#161C28] border border-slate-200 dark:border-[#2A3346] shadow-2xl">
                {fileMenuItems.map((item) => {
                  if (item.divider) {
                    return (
                      <div
                        key={item.id}
                        className="my-1 border-t border-slate-100 dark:border-[#242C3D]"
                      />
                    );
                  }
                  const hasSub = Boolean(item.submenuItems && item.submenuItems.length > 0);
                  const isSubOpen = hasSub && openSubmenuId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="relative"
                      onMouseEnter={() => setOpenSubmenuId(hasSub ? item.id : null)}
                    >
                      <button
                        type="button"
                        disabled={item.disabled}
                        onClick={() => {
                          if (item.disabled) return;
                          if (hasSub) {
                            setOpenSubmenuId(isSubOpen ? null : item.id);
                            return;
                          }
                          setFileMenuOpen(false);
                          item.onClick?.();
                        }}
                        className={`w-full px-3 py-1.5 text-left text-[12px] flex items-center justify-between gap-3 transition-colors ${
                          item.disabled
                            ? 'opacity-40 cursor-not-allowed text-slate-400'
                            : item.danger
                            ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-[#4F46E5]/10 dark:hover:bg-[#4F46E5]/20 hover:text-slate-950 dark:hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="w-4 h-4 flex items-center justify-center shrink-0">
                            {item.icon}
                          </span>
                          <span className="truncate font-medium">{item.label}</span>
                        </span>
                        {hasSub ? (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        ) : item.shortcut ? (
                          <span className="text-[10.5px] font-mono-nums text-slate-400 dark:text-slate-500 shrink-0">
                            {item.shortcut}
                          </span>
                        ) : null}
                      </button>

                      {isSubOpen && item.submenuItems && (
                        <div className="absolute left-full top-0 ml-1 z-[95] min-w-[260px] max-w-[330px] py-1.5 rounded-[8px] bg-white dark:bg-[#161C28] border border-slate-200 dark:border-[#2A3346] shadow-2xl">
                          {item.submenuItems.map((sub) => (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() => {
                                setFileMenuOpen(false);
                                sub.onClick();
                              }}
                              className="w-full px-3 py-1.5 text-left hover:bg-[#4F46E5]/10 dark:hover:bg-[#4F46E5]/20 flex flex-col"
                            >
                              <span className="text-[12px] font-medium text-slate-800 dark:text-slate-100 truncate">
                                {sub.label}
                              </span>
                              {sub.subtitle && (
                                <span className="text-[10px] font-mono-nums text-slate-400 truncate">
                                  {sub.subtitle}
                                </span>
                              )}
                            </button>
                          ))}
                          {item.id === 'recent-files' && isDesktopApp && recentDiskFiles.length > 0 && (
                            <>
                              <div className="my-1 border-t border-slate-100 dark:border-[#242C3D]" />
                              <button
                                type="button"
                                onClick={() => {
                                  setFileMenuOpen(false);
                                  void bridge?.clearRecentFiles?.().then(() => {
                                    setRecentDiskFiles([]);
                                  });
                                }}
                                className="w-full px-3 py-1.5 text-left text-[11px] font-medium text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1.5"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>{isBn ? 'সাম্প্রতিক তালিকা মুছুন' : 'Clear Recent Files'}</span>
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tabs: Home, View, Comment, Edit, Page, Form, Project, Setting, Help */}
          {RIBBON_TABS.filter((t) => t.id !== 'file').map((tab) => {
            const active = activeRibbonTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFileMenuOpen(false);
                  if (active && ribbonCollapsed) {
                    onToggleRibbonCollapsed();
                  } else {
                    onSelectRibbonTab(tab.id);
                    if (ribbonCollapsed) onToggleRibbonCollapsed();
                  }
                }}
                onDoubleClick={onToggleRibbonCollapsed}
                className={`relative h-[34px] px-2.5 text-[12px] font-medium whitespace-nowrap shrink-0 flex items-center transition-colors ${
                  active
                    ? 'text-[#4F46E5] dark:text-[#A5B4FC] font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-black/4 dark:hover:bg-white/5'
                }`}
              >
                <span>{isBn ? tab.labelBn : tab.labelEn}</span>
                {active && (
                  <span className="absolute bottom-0 left-1.5 right-1.5 h-[2px] rounded-t-full bg-[#4F46E5] dark:bg-[#818CF8]" />
                )}
              </button>
            );
          })}
        </div>

        {/* Right: Quick Search & Mode Action */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="h-[24px] px-2.5 rounded-[5px] bg-white dark:bg-[#0D1118] border border-slate-200 dark:border-[#262F42] hover:border-[#6366F1]/60 text-slate-500 dark:text-slate-300 flex items-center gap-2 text-[11px] transition-colors whitespace-nowrap"
          >
            <Search className="w-3 h-3 text-slate-400" />
            <span className="hidden lg:inline">
              {isBn ? 'টুল বা ফাইল খুঁজুন...' : 'Find tool or document...'}
            </span>
            <kbd className="text-[9.5px] font-mono-nums text-slate-400">Ctrl+K</kbd>
          </button>

          {isViewer && (
            <button
              type="button"
              onClick={() => {
                if ('docId' in workspace && workspace.docId) {
                  onOpenWorkspace({ type: 'editor', docId: workspace.docId });
                }
              }}
              className="h-[24px] px-2.5 rounded-[5px] bg-[#4F46E5] hover:bg-[#4338CA] text-white text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <Edit3 className="w-3 h-3" />
              <span>{isBn ? 'এডিট মোড' : 'Edit PDF'}</span>
            </button>
          )}
          {isEditor && (
            <button
              type="button"
              onClick={() => dispatchWorkspaceCommand('saveVersion')}
              className="h-[24px] px-2.5 rounded-[5px] bg-[#4F46E5] hover:bg-[#4338CA] text-white text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <Save className="w-3 h-3" />
              <span>{isBn ? 'সেভ' : 'Save Changes'}</span>
            </button>
          )}
        </div>
      </div>

      {/* ROW 3: Contextual Ribbon Toolbar (72px, Collapsible) */}
      {!ribbonCollapsed && (
        <div className="h-[72px] px-3 bg-[#F8FAFC] dark:bg-[#161C28] border-b border-slate-200 dark:border-[#242C3D] flex items-stretch overflow-x-auto no-scrollbar">
          {activeGroups.map((group, idx) => (
            <React.Fragment key={group.id}>
              {idx > 0 && (
                <div className="w-px my-2 mx-2 bg-slate-200 dark:bg-[#252E40] shrink-0" />
              )}
              <div className="flex flex-col justify-between py-1 shrink-0">
                {group.layout === 'compact2x2' ? (
                  <div className="grid grid-cols-2 gap-0.5 my-auto">
                    {group.items.map((item) => renderRibbonButton(item, true))}
                  </div>
                ) : group.layout === 'compact3x2' ? (
                  <div className="grid grid-cols-3 gap-0.5 my-auto">
                    {group.items.map((item) => renderRibbonButton(item, true))}
                  </div>
                ) : (
                  <div className="flex items-center gap-0.5">
                    {group.items.map((item) => renderRibbonButton(item, false))}
                  </div>
                )}
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 text-center leading-none truncate px-1">
                  {isBn ? group.labelBn : group.labelEn}
                </span>
              </div>
            </React.Fragment>
          ))}
        </div>
      )}

      {/* ROW 4: Open Document Tab Strip (30px) */}
      <div className="h-[30px] px-2.5 bg-[#ECEFF6] dark:bg-[#0F141E] border-b border-slate-200 dark:border-[#222A3A] flex items-end gap-1 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => {
            onCloseAllTabsToHome();
            onSelectTab('home');
          }}
          className={`h-[26px] px-3 rounded-t-[6px] flex items-center gap-1.5 text-[11.5px] font-semibold whitespace-nowrap shrink-0 border-t border-x transition-colors ${
            workspace.type === 'none'
              ? 'bg-white dark:bg-[#1B2230] text-slate-900 dark:text-white border-slate-200 dark:border-[#2B354A] translate-y-[1px]'
              : 'bg-transparent text-slate-500 dark:text-slate-400 border-transparent hover:bg-black/5 dark:hover:bg-white/6 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <RibbonIcon name="home" className="w-3.5 h-3.5 text-[#6366F1]" />
          <span>{isBn ? 'হোম' : 'Home'}</span>
        </button>

        {openTabs.map((tab) => {
          const isTabActive = workspace.type !== 'none' && activeTabId === tab.id;
          return (
            <div
              key={tab.id}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onCloseDocumentTab(tab.id);
                }
              }}
              className={`h-[26px] pl-2.5 pr-1.5 rounded-t-[6px] flex items-center gap-1.5 text-[11.5px] font-medium max-w-[230px] shrink-0 border-t border-x cursor-pointer transition-colors ${
                isTabActive
                  ? 'bg-white dark:bg-[#1B2230] text-slate-900 dark:text-white border-slate-200 dark:border-[#2B354A] translate-y-[1px] font-semibold'
                  : 'bg-slate-200/50 dark:bg-[#151B27] text-slate-600 dark:text-slate-400 border-transparent hover:bg-slate-200 dark:hover:bg-[#1A2130]'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectDocumentTab(tab.id)}
                className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
              >
                <span className="w-3.5 h-3.5 rounded-[3px] bg-[#4F46E5]/18 text-[#6366F1] dark:text-[#818CF8] flex items-center justify-center shrink-0">
                  <FileText className="w-2.5 h-2.5" />
                </span>
                <span className="truncate">{tab.title}</span>
                {tab.dirty && (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseDocumentTab(tab.id);
                }}
                title={isBn ? 'ট্যাব বন্ধ করুন (Ctrl+W)' : 'Close Tab (Ctrl+W)'}
                aria-label={`Close ${tab.title}`}
                className="w-4 h-4 rounded-[4px] flex items-center justify-center text-slate-400 hover:text-slate-900 hover:bg-slate-300/60 dark:hover:text-white dark:hover:bg-slate-700 shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          onClick={onOpenPdfFile}
          title={isBn ? 'নতুন ট্যাবে পিডিএফ খুলুন (Ctrl+O)' : 'Open PDF in New Tab (Ctrl+O)'}
          aria-label="Open PDF in new tab"
          className="w-6 h-6 mb-[2px] rounded-[5px] flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-black/8 dark:text-slate-400 dark:hover:text-white dark:hover:bg-white/10 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
