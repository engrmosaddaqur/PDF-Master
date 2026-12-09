import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  Camera,
  Check,
  ChevronRight,
  Clock,
  Columns2,
  Crop,
  Edit3,
  Eraser,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Gauge,
  GitCompare,
  Globe,
  Hash,
  HelpCircle,
  Home,
  Image as ImageIcon,
  Info,
  Keyboard,
  Layers,
  LayoutGrid,
  Lock,
  Maximize2,
  Monitor,
  MonitorSmartphone,
  Moon,
  PanelLeft,
  PanelRight,
  Plus,
  PlusCircle,
  Presentation,
  Printer,
  Redo2,
  RefreshCw,
  RotateCw,
  Save,
  ScanText,
  Scissors,
  Search,
  Settings as SettingsIcon,
  Share2,
  Smartphone,
  Stamp,
  Sun,
  Tablet,
  Terminal,
  Trash2,
  Unlock,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ActiveWorkspace,
  AppLanguage,
  DocumentRecord,
  NavTab,
  ThemeMode,
} from '../types';
import { useUiMode } from '../hooks/useUiMode';
import {
  dispatchWorkspaceCommand,
  getDesktopBridge,
  type DesktopRecentFile,
  type DesktopTabItem,
  type DesktopWindowState,
} from '../services/desktopBridge';

interface DesktopAcrobatChromeProps {
  language: AppLanguage;
  theme: ThemeMode;
  isDarkResolved: boolean;
  activeTab: NavTab;
  workspace: ActiveWorkspace;
  openTabs: DesktopTabItem[];
  activeTabId: string | null;
  recentVaultDocs: DocumentRecord[];
  isDesktopApp: boolean;
  onSelectTab: (tab: NavTab) => void;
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
  onOpenShortcuts: () => void;
  onOpenAbout: () => void;
  onOpenProperties: () => void;
  onOpenCommandPalette: () => void;
}

type MenuKey = 'file' | 'edit' | 'view' | 'tools' | 'window' | 'help';

interface MenuItemDef {
  id: string;
  label?: string;
  shortcut?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  checked?: boolean;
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
  workspace,
  openTabs,
  activeTabId,
  recentVaultDocs,
  isDesktopApp,
  onSelectTab,
  onSelectDocumentTab,
  onCloseDocumentTab,
  onCloseAllTabsToHome,
  onOpenPdfFile,
  onOpenRecentDiskFile,
  onCreateBlankPdf,
  onOpenWorkspace,
  onPickDocForWorkspace,
  onExportBackupZip,
  onToggleLanguage,
  onSetTheme,
  onOpenShortcuts,
  onOpenAbout,
  onOpenProperties,
  onOpenCommandPalette,
}) => {
  const isBn = language === 'bn';
  const bridge = getDesktopBridge();
  const { selectedUiMode, isDesktopMode, setUiMode } = useUiMode();
  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null);
  const [openSubmenuId, setOpenSubmenuId] = useState<string | null>(null);
  const [focusedItemIdx, setFocusedItemIdx] = useState<number>(-1);
  const [recentDiskFiles, setRecentDiskFiles] = useState<DesktopRecentFile[]>([]);
  const [windowState, setWindowState] = useState<DesktopWindowState>({
    isMaximized: false,
    isFullscreen: false,
  });
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const menuKeys: MenuKey[] = ['file', 'edit', 'view', 'tools', 'window', 'help'];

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

  // Refresh recent files whenever File menu opens
  useEffect(() => {
    if (openMenu === 'file' && isDesktopApp && bridge?.getRecentFiles) {
      void bridge
        .getRecentFiles()
        .then((list) => {
          if (Array.isArray(list)) setRecentDiskFiles(list);
        })
        .catch(() => {});
    }
    setOpenSubmenuId(null);
    setFocusedItemIdx(-1);
  }, [openMenu, isDesktopApp, bridge]);

  // Alt+Letter mnemonics (Alt+F, Alt+E, Alt+V, Alt+T, Alt+W, Alt+H)
  useEffect(() => {
    const onAltMenuKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const k = e.key.toLowerCase();
      const map: Record<string, MenuKey> = {
        f: 'file',
        e: 'edit',
        v: 'view',
        t: 'tools',
        w: 'window',
        h: 'help',
      };
      if (map[k]) {
        e.preventDefault();
        setOpenMenu((prev) => (prev === map[k] ? null : map[k]));
      }
    };
    window.addEventListener('keydown', onAltMenuKey);
    return () => window.removeEventListener('keydown', onAltMenuKey);
  }, []);

  const isViewer = workspace.type === 'viewer';
  const isEditor = workspace.type === 'editor';
  const isPdfActive = isViewer || isEditor;

  const runTool = (toolId: string) => {
    setOpenMenu(null);
    onOpenWorkspace({
      type: 'toolRunner',
      toolId,
      preselectedDocId: 'docId' in workspace ? workspace.docId : undefined,
    });
  };

  const recentEntries: NonNullable<MenuItemDef['submenuItems']> = [
    ...recentDiskFiles.map((rf) => ({
      id: `disk_${rf.path}`,
      label: rf.name,
      subtitle: rf.path,
      onClick: () => onOpenRecentDiskFile(rf.path),
    })),
    ...recentVaultDocs
      .filter((d) => !d.isTrashed && !d.isVaultLocked)
      .slice(0, 6)
      .map((d) => ({
        id: `vault_${d.id}`,
        label: d.name,
        subtitle: `${d.pageCount}p`,
        onClick: () => onOpenWorkspace({ type: 'viewer', docId: d.id }),
      })),
  ];

  const menus: Record<MenuKey, { label: string; mnemonic: string; items: MenuItemDef[] }> = {
    file: {
      label: isBn ? 'ফাইল' : 'File',
      mnemonic: 'f',
      items: [
        {
          id: 'open',
          label: isBn ? 'পিডিএফ খুলুন...' : 'Open PDF...',
          shortcut: 'Ctrl+O',
          icon: <FolderOpen className="w-3.5 h-3.5 text-[#DC2626]" />,
          onClick: onOpenPdfFile,
        },
        {
          id: 'recent-files',
          label: isBn ? 'সাম্প্রতিক ফাইল' : 'Open Recent File',
          icon: <Clock className="w-3.5 h-3.5 text-slate-500" />,
          disabled: recentEntries.length === 0,
          submenuItems: recentEntries,
        },
        {
          id: 'new-blank',
          label: isBn ? 'নতুন খালি পিডিএফ' : 'New Blank PDF',
          icon: <FileText className="w-3.5 h-3.5 text-[#2563EB]" />,
          onClick: onCreateBlankPdf,
        },
        {
          id: 'new-word',
          label: isBn ? 'নতুন ওয়ার্ড ডকুমেন্ট' : 'New Word Document',
          shortcut: 'Ctrl+N',
          icon: <FilePlus2 className="w-3.5 h-3.5 text-emerald-500" />,
          onClick: () => onOpenWorkspace({ type: 'wordCreator' }),
        },
        {
          id: 'scan',
          label: isBn ? 'ডকুমেন্ট স্ক্যান করুন' : 'Create PDF from Scanner',
          icon: <Camera className="w-3.5 h-3.5 text-cyan-500" />,
          onClick: () => onOpenWorkspace({ type: 'scanner' }),
        },
        { id: 'div-f1', divider: true },
        {
          id: 'save',
          label: isEditor
            ? isBn
              ? 'ভল্টে সেভ করুন'
              : 'Save Changes to Vault'
            : isBn
            ? 'ডকুমেন্ট সেভ করুন'
            : 'Save Document',
          shortcut: 'Ctrl+S',
          icon: <Save className="w-3.5 h-3.5" />,
          disabled: !isEditor,
          onClick: () => dispatchWorkspaceCommand('saveVersion'),
        },
        {
          id: 'save-as',
          label: isBn ? 'পিডিএফ হিসেবে সংরক্ষণ...' : 'Save As PDF Copy...',
          icon: <FileCheck2 className="w-3.5 h-3.5" />,
          disabled: !isPdfActive,
          onClick: () => dispatchWorkspaceCommand('saveCopy'),
        },
        {
          id: 'share',
          label: isBn ? 'ফাইল শেয়ার' : 'Share File',
          icon: <Share2 className="w-3.5 h-3.5" />,
          disabled: !isViewer,
          onClick: () => dispatchWorkspaceCommand('share'),
        },
        {
          id: 'print',
          label: isBn ? 'প্রিন্ট পিডিএফ...' : 'Print...',
          shortcut: 'Ctrl+P',
          icon: <Printer className="w-3.5 h-3.5" />,
          disabled: !isViewer,
          onClick: () => dispatchWorkspaceCommand('print'),
        },
        {
          id: 'properties',
          label: isBn ? 'ডকুমেন্ট প্রোপার্টিজ...' : 'Properties...',
          shortcut: 'Ctrl+D',
          icon: <Info className="w-3.5 h-3.5" />,
          disabled: !('docId' in workspace && workspace.docId),
          onClick: onOpenProperties,
        },
        { id: 'div-f2', divider: true },
        {
          id: 'backup',
          label: isBn ? 'ভল্ট ব্যাকআপ এক্সপোর্ট (.zip)' : 'Export Vault Backup (.zip)',
          icon: <Archive className="w-3.5 h-3.5" />,
          onClick: onExportBackupZip,
        },
        ...(activeTabId
          ? [
              {
                id: 'close-tab',
                label: isBn ? 'বর্তমান ট্যাব বন্ধ করুন' : 'Close Active Tab',
                shortcut: 'Ctrl+W',
                icon: <X className="w-3.5 h-3.5" />,
                onClick: () => onCloseDocumentTab(activeTabId),
              },
            ]
          : []),
        ...(isDesktopApp
          ? [
              { id: 'div-f3', divider: true },
              {
                id: 'exit',
                label: isBn ? 'বন্ধ করুন' : 'Exit',
                shortcut: 'Alt+F4',
                danger: true,
                icon: <X className="w-3.5 h-3.5" />,
                onClick: () => void bridge?.windowClose?.(),
              },
            ]
          : []),
      ],
    },
    edit: {
      label: isBn ? 'এডিট' : 'Edit',
      mnemonic: 'e',
      items: [
        {
          id: 'undo',
          label: isBn ? 'আনডু' : 'Undo',
          shortcut: 'Ctrl+Z',
          icon: <Undo2 className="w-3.5 h-3.5" />,
          disabled: !isEditor,
          onClick: () => dispatchWorkspaceCommand('undo'),
        },
        {
          id: 'redo',
          label: isBn ? 'রিডু' : 'Redo',
          shortcut: 'Ctrl+Y',
          icon: <Redo2 className="w-3.5 h-3.5" />,
          disabled: !isEditor,
          onClick: () => dispatchWorkspaceCommand('redo'),
        },
        { id: 'div-e1', divider: true },
        {
          id: 'edit-pdf',
          label: isBn ? 'পিডিএফ টেক্সট ও অবজেক্ট এডিট' : 'Edit PDF Text & Objects',
          icon: <Edit3 className="w-3.5 h-3.5 text-[#2563EB]" />,
          onClick: () => {
            if ('docId' in workspace && workspace.docId) {
              onOpenWorkspace({ type: 'editor', docId: workspace.docId });
            } else {
              onPickDocForWorkspace('editor');
            }
          },
        },
        {
          id: 'organize',
          label: isBn ? 'পৃষ্ঠা সাজান ও পরিচালনা' : 'Organize Pages',
          icon: <Layers className="w-3.5 h-3.5 text-indigo-500" />,
          onClick: () => {
            if ('docId' in workspace && workspace.docId) {
              onOpenWorkspace({ type: 'organizer', docId: workspace.docId });
            } else {
              onPickDocForWorkspace('organizer');
            }
          },
        },
        {
          id: 'crop',
          label: isBn ? 'পৃষ্ঠা ক্রপ করুন' : 'Crop Pages',
          icon: <Crop className="w-3.5 h-3.5 text-cyan-500" />,
          onClick: () => {
            if (isViewer) {
              dispatchWorkspaceCommand('crop');
            } else {
              runTool('cropPdf');
            }
          },
        },
        {
          id: 'rotate',
          label: isBn ? 'পৃষ্ঠা ৯০° ঘোরান' : 'Rotate Pages 90°',
          icon: <RotateCw className="w-3.5 h-3.5" />,
          onClick: () => {
            if (isViewer) {
              dispatchWorkspaceCommand('rotate');
            } else {
              runTool('rotate');
            }
          },
        },
        { id: 'div-e2', divider: true },
        {
          id: 'find',
          label: isBn ? 'পিডিএফ-এ খুঁজুন...' : 'Find in PDF...',
          shortcut: 'Ctrl+F',
          icon: <Search className="w-3.5 h-3.5" />,
          disabled: !isViewer,
          onClick: () => dispatchWorkspaceCommand('search'),
        },
        {
          id: 'prefs',
          label: isBn ? 'প্রেফারেন্স / সেটিংস...' : 'Preferences...',
          shortcut: 'Ctrl+,',
          icon: <SettingsIcon className="w-3.5 h-3.5" />,
          onClick: () => {
            onCloseAllTabsToHome();
            onSelectTab('settings');
          },
        },
      ],
    },
    view: {
      label: isBn ? 'ভিউ' : 'View',
      mnemonic: 'v',
      items: [
        {
          id: 'zoom-in',
          label: isBn ? 'জুম ইন' : 'Zoom In',
          shortcut: 'Ctrl+=',
          icon: <ZoomIn className="w-3.5 h-3.5" />,
          disabled: !isPdfActive,
          onClick: () => dispatchWorkspaceCommand('zoomIn'),
        },
        {
          id: 'zoom-out',
          label: isBn ? 'জুম আউট' : 'Zoom Out',
          shortcut: 'Ctrl+-',
          icon: <ZoomOut className="w-3.5 h-3.5" />,
          disabled: !isPdfActive,
          onClick: () => dispatchWorkspaceCommand('zoomOut'),
        },
        {
          id: 'fit-width',
          label: isBn ? 'প্রস্থ অনুযায়ী ফিট' : 'Fit Width',
          shortcut: 'Ctrl+1',
          disabled: !isPdfActive,
          onClick: () => dispatchWorkspaceCommand('fitWidth'),
        },
        {
          id: 'fit-page',
          label: isBn ? 'সম্পূর্ণ পৃষ্ঠা ফিট' : 'Fit Page',
          shortcut: 'Ctrl+0',
          disabled: !isViewer,
          onClick: () => dispatchWorkspaceCommand('fitPage'),
        },
        { id: 'div-v1', divider: true },
        {
          id: 'left-rail',
          label: isBn ? 'বাম নেভিগেশন প্যানেল টগল' : 'Toggle Left Navigation Rail',
          icon: <PanelLeft className="w-3.5 h-3.5" />,
          disabled: !isViewer,
          onClick: () => dispatchWorkspaceCommand('toggleLeftRail'),
        },
        {
          id: 'right-rail',
          label: isBn ? 'ডান টুলস প্যানেল টগল' : 'Toggle Right Tools Pane',
          icon: <PanelRight className="w-3.5 h-3.5" />,
          disabled: !isViewer,
          onClick: () => dispatchWorkspaceCommand('toggleRightRail'),
        },
        {
          id: 'continuous',
          label: isBn ? 'একটানা স্ক্রল' : 'Continuous Scrolling',
          icon: <FileText className="w-3.5 h-3.5" />,
          disabled: !isViewer,
          onClick: () => dispatchWorkspaceCommand('viewContinuous'),
        },
        {
          id: 'single',
          label: isBn ? 'একক পৃষ্ঠা ভিউ' : 'Single Page View',
          disabled: !isViewer,
          onClick: () => dispatchWorkspaceCommand('viewSingle'),
        },
        {
          id: 'double',
          label: isBn ? '২-পৃষ্ঠা বইয়ের মতো ভিউ' : 'Two-Page Spread View',
          icon: <Columns2 className="w-3.5 h-3.5" />,
          disabled: !isViewer,
          onClick: () => dispatchWorkspaceCommand('viewDouble'),
        },
        {
          id: 'reading-mode',
          label: isBn ? 'রিডিং মোড বদলান (দিন / সেপিয়া / রাত)' : 'Cycle Reading Mode (Day / Sepia / Night)',
          icon: <BookOpen className="w-3.5 h-3.5" />,
          disabled: !isViewer,
          onClick: () => dispatchWorkspaceCommand('cycleReadingMode'),
        },
        { id: 'div-v2', divider: true },
        {
          id: 'theme-light',
          label: isBn ? 'থিম: হালকা (Light)' : 'Theme: Light',
          icon: <Sun className="w-3.5 h-3.5" />,
          checked: theme === 'light',
          onClick: () => onSetTheme('light'),
        },
        {
          id: 'theme-dark',
          label: isBn ? 'থিম: গাঢ় (Dark)' : 'Theme: Dark Slate',
          icon: <Moon className="w-3.5 h-3.5" />,
          checked: theme === 'dark',
          onClick: () => onSetTheme('dark'),
        },
        {
          id: 'theme-auto',
          label: isBn ? 'থিম: সিস্টেম অটো' : 'Theme: System Auto',
          checked: theme === 'auto',
          onClick: () => onSetTheme('auto'),
        },
        { id: 'div-v2b', divider: true },
        {
          id: 'ui-auto',
          label: isBn ? 'লেআউট: অটো (রেসপনসিভ)' : 'Layout: Auto (Responsive)',
          icon: <MonitorSmartphone className="w-3.5 h-3.5" />,
          checked: selectedUiMode === 'auto',
          onClick: () => setUiMode('auto'),
        },
        {
          id: 'ui-desktop',
          label: isBn ? 'লেআউট: ডেস্কটপ মোড' : 'Layout: Desktop Mode',
          icon: <Monitor className="w-3.5 h-3.5" />,
          checked: selectedUiMode === 'desktop',
          onClick: () => setUiMode('desktop'),
        },
        {
          id: 'ui-tablet',
          label: isBn ? 'লেআউট: ট্যাবলেট মোড' : 'Layout: Tablet Mode',
          icon: <Tablet className="w-3.5 h-3.5" />,
          checked: selectedUiMode === 'tablet',
          onClick: () => setUiMode('tablet'),
        },
        {
          id: 'ui-mobile',
          label: isBn ? 'লেআউট: মোবাইল মোড' : 'Layout: Mobile Mode',
          icon: <Smartphone className="w-3.5 h-3.5" />,
          checked: selectedUiMode === 'mobile',
          onClick: () => setUiMode('mobile'),
        },
        { id: 'div-v3', divider: true },
        {
          id: 'fullscreen',
          label: isBn ? 'পূর্ণ স্ক্রিন' : 'Full Screen Mode',
          shortcut: 'F11',
          icon: <Maximize2 className="w-3.5 h-3.5" />,
          onClick: () => {
            if (isDesktopApp) {
              void bridge?.invokeShellAction?.('toggleFullscreen');
            } else if (document.fullscreenElement) {
              void document.exitFullscreen?.().catch(() => {});
            } else {
              void document.documentElement.requestFullscreen?.().catch(() => {});
            }
          },
        },
        ...(isDesktopApp
          ? [
              {
                id: 'reload',
                label: isBn ? 'অ্যাপ রিলোড' : 'Reload Window',
                shortcut: 'Ctrl+Shift+R',
                icon: <RefreshCw className="w-3.5 h-3.5" />,
                onClick: () => void bridge?.invokeShellAction?.('reload'),
              },
              {
                id: 'devtools',
                label: isBn ? 'ডেভেলপার টুলস' : 'Developer Tools',
                shortcut: 'F12',
                icon: <Terminal className="w-3.5 h-3.5" />,
                onClick: () => void bridge?.invokeShellAction?.('toggleDevTools'),
              },
            ]
          : []),
      ],
    },
    tools: {
      label: isBn ? 'টুলস' : 'Tools',
      mnemonic: 't',
      items: [
        {
          id: 'cmd-palette',
          label: isBn ? 'সকল টুল ও কমান্ড খুঁজুন...' : 'Find Tool or Command...',
          shortcut: 'Ctrl+K',
          icon: <Search className="w-3.5 h-3.5 text-[#DC2626]" />,
          onClick: onOpenCommandPalette,
        },
        { id: 'div-t0', divider: true },
        {
          id: 'merge',
          label: isBn ? 'পিডিএফ একত্রিত (Merge)' : 'Combine / Merge PDF',
          icon: <Layers className="w-3.5 h-3.5 text-[#2563EB]" />,
          onClick: () => runTool('merge'),
        },
        {
          id: 'split',
          label: isBn ? 'পিডিএফ বিভক্ত (Split)' : 'Split PDF',
          icon: <Scissors className="w-3.5 h-3.5 text-orange-500" />,
          onClick: () => runTool('split'),
        },
        {
          id: 'split-by-size',
          label: isBn ? 'ফাইল সাইজ অনুযায়ী ভাগ' : 'Split by File Size',
          icon: <Scissors className="w-3.5 h-3.5 text-amber-500" />,
          onClick: () => runTool('splitBySize'),
        },
        {
          id: 'compress',
          label: isBn ? 'পিডিএফ সংকুচিত (Compress)' : 'Compress PDF',
          icon: <Gauge className="w-3.5 h-3.5 text-emerald-500" />,
          onClick: () => runTool('compress'),
        },
        {
          id: 'crop-tool',
          label: isBn ? 'পৃষ্ঠা ক্রপ ও মার্জিন' : 'Crop Pages',
          icon: <Crop className="w-3.5 h-3.5 text-cyan-500" />,
          onClick: () => runTool('cropPdf'),
        },
        {
          id: 'nup-print',
          label: isBn ? 'N-Up ও বুকলেট ইমপোজিশন' : 'N-Up & Booklet Imposition',
          icon: <BookOpen className="w-3.5 h-3.5 text-blue-500" />,
          onClick: () => runTool('nUpPrint'),
        },
        { id: 'div-t1', divider: true },
        {
          id: 'img-to-pdf',
          label: isBn ? 'ছবি থেকে পিডিএফ' : 'Images to PDF',
          icon: <ImageIcon className="w-3.5 h-3.5 text-indigo-500" />,
          onClick: () => runTool('imagesToPdf'),
        },
        {
          id: 'pdf-to-img',
          label: isBn ? 'পিডিএফ থেকে ছবি' : 'Export PDF as Images',
          icon: <ImageIcon className="w-3.5 h-3.5 text-purple-500" />,
          onClick: () => runTool('extractImages'),
        },
        {
          id: 'pdf-to-word',
          label: isBn ? 'পিডিএফ থেকে ওয়ার্ড (.docx)' : 'Export PDF to Word (.docx)',
          icon: <FileText className="w-3.5 h-3.5 text-blue-600" />,
          onClick: () => runTool('pdfToDocx'),
        },
        {
          id: 'pdf-to-excel',
          label: isBn ? 'পিডিএফ থেকে এক্সেল (.xlsx)' : 'Export PDF to Excel (.xlsx)',
          icon: <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />,
          onClick: () => runTool('pdfToXlsx'),
        },
        {
          id: 'pdf-to-pptx',
          label: isBn ? 'পিডিএফ থেকে পাওয়ারপয়েন্ট (.pptx)' : 'Export PDF to PowerPoint (.pptx)',
          icon: <Presentation className="w-3.5 h-3.5 text-orange-500" />,
          onClick: () => runTool('pdfToPptx'),
        },
        { id: 'div-t2', divider: true },
        {
          id: 'ocr',
          label: isBn ? 'OCR টেক্সট রিকগনিশন' : 'Scan & OCR Text',
          icon: <ScanText className="w-3.5 h-3.5 text-amber-500" />,
          onClick: () => onOpenWorkspace({ type: 'ocr' }),
        },
        {
          id: 'compare',
          label: isBn ? 'দুটি পিডিএফ তুলনা' : 'Compare Files',
          icon: <GitCompare className="w-3.5 h-3.5 text-cyan-600" />,
          onClick: () => onOpenWorkspace({ type: 'compare' }),
        },
        {
          id: 'bates',
          label: isBn ? 'বেটস নাম্বারিং (আইনি)' : 'Bates Numbering (Legal)',
          icon: <Hash className="w-3.5 h-3.5 text-violet-500" />,
          onClick: () => runTool('batesNumbering'),
        },
        {
          id: 'watermark',
          label: isBn ? 'ওয়াটারমার্ক যোগ' : 'Add Watermark',
          icon: <Stamp className="w-3.5 h-3.5 text-rose-500" />,
          onClick: () => runTool('watermark'),
        },
        {
          id: 'flatten-pdf',
          label: isBn ? 'ফ্ল্যাটেন পিডিএফ (ফর্ম ও মন্তব্য)' : 'Flatten Forms & Annotations',
          icon: <Layers className="w-3.5 h-3.5 text-amber-600" />,
          onClick: () => runTool('flattenPdf'),
        },
        {
          id: 'sanitize-pdf',
          label: isBn ? 'ডকুমেন্ট স্যানিটাইজ ও তথ্য মুছুন' : 'Sanitize & Strip Metadata',
          icon: <Eraser className="w-3.5 h-3.5 text-rose-500" />,
          onClick: () => runTool('sanitizePdf'),
        },
        {
          id: 'protect',
          label: isBn ? 'পাসওয়ার্ড সুরক্ষা' : 'Protect with Password',
          icon: <Lock className="w-3.5 h-3.5 text-slate-500" />,
          onClick: () => runTool('protectVault'),
        },
        {
          id: 'unlock',
          label: isBn ? 'পাসওয়ার্ড আনলক' : 'Unlock PDF',
          icon: <Unlock className="w-3.5 h-3.5 text-slate-500" />,
          onClick: () => runTool('unlockPdf'),
        },
      ],
    },
    window: {
      label: isBn ? 'উইন্ডো' : 'Window',
      mnemonic: 'w',
      items: [
        {
          id: 'tab-home',
          label: isBn ? 'হোম ওয়ার্কস্পেস' : 'Home Workspace',
          icon: <Home className="w-3.5 h-3.5" />,
          checked: workspace.type === 'none' && activeTab === 'home',
          onClick: () => {
            onCloseAllTabsToHome();
            onSelectTab('home');
          },
        },
        {
          id: 'tab-files',
          label: isBn ? 'ডকুমেন্ট ভল্ট (ফাইল)' : 'Document Vault (Files)',
          icon: <Folder className="w-3.5 h-3.5" />,
          checked: workspace.type === 'none' && activeTab === 'files',
          onClick: () => {
            onCloseAllTabsToHome();
            onSelectTab('files');
          },
        },
        {
          id: 'tab-tools',
          label: isBn ? 'সকল পিডিএফ টুলস' : 'All Tools Center',
          icon: <LayoutGrid className="w-3.5 h-3.5" />,
          checked: workspace.type === 'none' && activeTab === 'tools',
          onClick: () => {
            onCloseAllTabsToHome();
            onSelectTab('tools');
          },
        },
        {
          id: 'tab-create',
          label: isBn ? 'ডকুমেন্ট তৈরি স্টুডিও' : 'Create Studio',
          icon: <PlusCircle className="w-3.5 h-3.5" />,
          checked: workspace.type === 'none' && activeTab === 'create',
          onClick: () => {
            onCloseAllTabsToHome();
            onSelectTab('create');
          },
        },
        ...(openTabs.length > 0
          ? [
              { id: 'div-w1', divider: true },
              ...openTabs.map((tab) => ({
                id: `switch_${tab.id}`,
                label: tab.title,
                checked: tab.id === activeTabId,
                onClick: () => onSelectDocumentTab(tab.id),
              })),
            ]
          : []),
        ...(isDesktopApp
          ? [
              { id: 'div-w2', divider: true },
              {
                id: 'win-min',
                label: isBn ? 'মিনিমাইজ' : 'Minimize',
                onClick: () => void bridge?.windowMinimize?.(),
              },
              {
                id: 'win-max',
                label: windowState.isMaximized
                  ? isBn
                    ? 'রিস্টোর ডাউন'
                    : 'Restore Window'
                  : isBn
                  ? 'ম্যাক্সিমাইজ'
                  : 'Maximize Window',
                onClick: () => void bridge?.windowToggleMaximize?.(),
              },
            ]
          : []),
      ],
    },
    help: {
      label: isBn ? 'সহায়তা' : 'Help',
      mnemonic: 'h',
      items: [
        {
          id: 'shortcuts',
          label: isBn ? 'কীবোর্ড শর্টকাট' : 'Keyboard Shortcuts',
          icon: <Keyboard className="w-3.5 h-3.5 text-[#2563EB]" />,
          onClick: onOpenShortcuts,
        },
        {
          id: 'lang-switch',
          label: isBn ? 'ভাষা: English-এ পরিবর্তন করুন' : 'Switch Language to বাংলা',
          icon: <Globe className="w-3.5 h-3.5 text-emerald-500" />,
          onClick: onToggleLanguage,
        },
        { id: 'div-h1', divider: true },
        {
          id: 'about',
          label: isBn ? 'PDF MASTER সম্পর্কে' : 'About PDF MASTER',
          icon: <HelpCircle className="w-3.5 h-3.5 text-[#DC2626]" />,
          onClick: onOpenAbout,
        },
      ],
    },
  };

  // Close open menu & handle keyboard arrows inside open menu
  useEffect(() => {
    if (!openMenu) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const currentItems = menus[openMenu].items
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => !item.divider && !item.disabled);
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenMenu(null);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const curIdx = menuKeys.indexOf(openMenu);
        setOpenMenu(menuKeys[(curIdx + 1) % menuKeys.length]);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const curIdx = menuKeys.indexOf(openMenu);
        setOpenMenu(menuKeys[(curIdx - 1 + menuKeys.length) % menuKeys.length]);
      } else if (e.key === 'ArrowDown' && currentItems.length > 0) {
        e.preventDefault();
        const pos = currentItems.findIndex((x) => x.idx === focusedItemIdx);
        const next = currentItems[(pos + 1) % currentItems.length];
        setFocusedItemIdx(next.idx);
      } else if (e.key === 'ArrowUp' && currentItems.length > 0) {
        e.preventDefault();
        const pos = currentItems.findIndex((x) => x.idx === focusedItemIdx);
        const prev =
          currentItems[(pos - 1 + currentItems.length) % currentItems.length];
        setFocusedItemIdx(prev.idx);
      } else if (e.key === 'Enter' && focusedItemIdx >= 0) {
        const chosen = menus[openMenu].items[focusedItemIdx];
        if (chosen && !chosen.divider && !chosen.disabled && chosen.onClick) {
          e.preventDefault();
          setOpenMenu(null);
          chosen.onClick();
        }
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu, focusedItemIdx]);

  const getTabModeTag = (tab: DesktopTabItem): string | null => {
    if (tab.workspaceType === 'viewer') return isBn ? 'রিডার' : 'Reader';
    if (tab.workspaceType === 'editor') return isBn ? 'এডিট' : 'Edit';
    if (tab.workspaceType === 'organizer') return isBn ? 'পেজ' : 'Pages';
    return null;
  };

  if (!isDesktopMode) return null;

  return (
    <div
      ref={menuContainerRef}
      className="flex fixed top-0 left-0 right-0 z-[70] flex-col select-none shadow-xs"
    >
      {/* 1. Custom Adobe Acrobat-Style Window Title & Multi-Document Tab Bar (36px) */}
      <div className="pm-drag-region h-[36px] flex items-center justify-between gap-2 overflow-hidden bg-[#E5E9F0] dark:bg-[#141820] border-b border-slate-300/80 dark:border-[#242A36] pl-2.5 pr-0">
        {/* Left: Acrobat Brand Mark + Quick Access Toolbar */}
        <div className="pm-no-drag flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              onCloseAllTabsToHome();
              onSelectTab('home');
            }}
            title="PDF MASTER Home"
            className="flex items-center gap-1.5 pr-1.5 py-0.5 rounded-[4px] hover:bg-black/5 dark:hover:bg-white/8 transition-colors"
          >
            <span className="w-5 h-5 rounded-[4px] bg-[#DC2626] text-white flex items-center justify-center shadow-xs shrink-0">
              <FileText className="w-3.5 h-3.5 stroke-[2.2]" />
            </span>
            <span className="font-display text-[11.5px] font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              PDF MASTER
            </span>
          </button>

          <span className="h-4 w-px bg-slate-300 dark:bg-[#2C3444]" />

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onOpenPdfFile}
              title={isBn ? 'পিডিএফ খুলুন (Ctrl+O)' : 'Open PDF (Ctrl+O)'}
              aria-label="Open PDF"
              className="w-7 h-7 rounded-[4px] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>

            {isEditor ? (
              <>
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('saveVersion')}
                  title={isBn ? 'সেভ করুন (Ctrl+S)' : 'Save (Ctrl+S)'}
                  aria-label="Save Document"
                  className="w-7 h-7 rounded-[4px] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('undo')}
                  title={isBn ? 'আনডু (Ctrl+Z)' : 'Undo (Ctrl+Z)'}
                  aria-label="Undo"
                  className="w-7 h-7 rounded-[4px] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('redo')}
                  title={isBn ? 'রিডু (Ctrl+Y)' : 'Redo (Ctrl+Y)'}
                  aria-label="Redo"
                  className="w-7 h-7 rounded-[4px] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </>
            ) : isViewer ? (
              <>
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('saveCopy')}
                  title={isBn ? 'সেভ অ্যাজ...' : 'Save As...'}
                  aria-label="Save As PDF"
                  className="w-7 h-7 rounded-[4px] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => dispatchWorkspaceCommand('print')}
                  title={isBn ? 'প্রিন্ট (Ctrl+P)' : 'Print (Ctrl+P)'}
                  aria-label="Print PDF"
                  className="w-7 h-7 rounded-[4px] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onExportBackupZip}
                title={isBn ? 'ভল্ট ব্যাকআপ এক্সপোর্ট' : 'Backup Vault (.zip)'}
                aria-label="Backup Vault"
                className="w-7 h-7 rounded-[4px] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
              >
                <Archive className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Center: Multi-Document Tab Strip */}
        <div className="flex items-end h-full gap-1 pl-3 pr-2 min-w-0 flex-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => {
              onCloseAllTabsToHome();
              onSelectTab('home');
            }}
            className={`pm-no-drag h-[29px] px-3 rounded-t-[6px] flex items-center gap-1.5 text-[11.5px] font-semibold whitespace-nowrap shrink-0 transition-colors border-t border-x ${
              workspace.type === 'none'
                ? 'bg-[#F5F6F8] dark:bg-[#1E232D] text-slate-900 dark:text-white border-slate-300 dark:border-[#2E3544] translate-y-[1px]'
                : 'bg-slate-200/60 dark:bg-[#1A1F29] text-slate-600 dark:text-slate-400 border-transparent hover:bg-slate-200 dark:hover:bg-[#222834]'
            }`}
          >
            <Home className="w-3.5 h-3.5 text-[#DC2626]" />
            <span>{isBn ? 'হোম' : 'Home'}</span>
          </button>

          {openTabs.map((tab) => {
            const isTabActive = workspace.type !== 'none' && activeTabId === tab.id;
            const modeTag = getTabModeTag(tab);
            return (
              <div
                key={tab.id}
                onMouseDown={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    onCloseDocumentTab(tab.id);
                  }
                }}
                className={`pm-no-drag h-[29px] pl-2.5 pr-1.5 rounded-t-[6px] flex items-center gap-1.5 text-[11.5px] font-semibold max-w-[220px] shrink-0 transition-colors border-t border-x cursor-pointer ${
                  isTabActive
                    ? 'bg-[#F5F6F8] dark:bg-[#1E232D] text-slate-900 dark:text-white border-slate-300 dark:border-[#2E3544] translate-y-[1px]'
                    : 'bg-slate-200/60 dark:bg-[#1A1F29] text-slate-600 dark:text-slate-400 border-transparent hover:bg-slate-200 dark:hover:bg-[#222834]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectDocumentTab(tab.id)}
                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                >
                  <span className="w-3.5 h-3.5 rounded-[2px] bg-[#DC2626]/15 text-[#DC2626] flex items-center justify-center shrink-0">
                    <FileText className="w-2.5 h-2.5" />
                  </span>
                  <span className="truncate">{tab.title}</span>
                  {tab.dirty && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                  )}
                  {modeTag && (
                    <span className="text-[9.5px] font-mono-nums uppercase px-1 py-px rounded bg-slate-200/80 dark:bg-[#2A3140] text-slate-600 dark:text-slate-300 shrink-0">
                      {modeTag}
                    </span>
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
                  className="w-4 h-4 rounded-[3px] flex items-center justify-center text-slate-400 hover:text-slate-900 hover:bg-slate-300/60 dark:hover:text-white dark:hover:bg-slate-700 shrink-0"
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
            className="pm-no-drag w-6 h-6 mb-[3px] rounded-[4px] flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-black/8 dark:text-slate-400 dark:hover:text-white dark:hover:bg-white/10 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right: Quick Controls + Native Windows Caption Buttons */}
        <div className="pm-no-drag flex items-center h-full shrink-0 bg-[#E5E9F0] dark:bg-[#141820] pl-1">
          <div className="flex items-center gap-0.5 pr-1.5">
            <button
              type="button"
              onClick={onToggleLanguage}
              title={isBn ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
              className="h-6 px-1.5 rounded-[4px] text-[10.5px] font-bold text-slate-600 dark:text-slate-300 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
            >
              {isBn ? 'EN' : 'বাংলা'}
            </button>
            <button
              type="button"
              onClick={() => onSetTheme(isDarkResolved ? 'light' : 'dark')}
              title={isDarkResolved ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
              aria-label="Toggle Light/Dark theme"
              className="w-7 h-6 rounded-[4px] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
            >
              {isDarkResolved ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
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
            <div className="flex items-stretch h-full border-l border-slate-300/70 dark:border-[#242A36]">
              <button
                type="button"
                onClick={() => void bridge?.windowMinimize?.()}
                title={isBn ? 'মিনিমাইজ' : 'Minimize'}
                aria-label="Minimize window"
                className="w-[44px] h-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <rect x="1" y="5" width="8" height="1" fill="currentColor" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => void bridge?.windowToggleMaximize?.()}
                title={
                  windowState.isMaximized
                    ? isBn
                      ? 'রিস্টোর'
                      : 'Restore Down'
                    : isBn
                    ? 'ম্যাক্সিমাইজ'
                    : 'Maximize'
                }
                aria-label={windowState.isMaximized ? 'Restore window' : 'Maximize window'}
                className="w-[44px] h-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors"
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
                title={isBn ? 'বন্ধ করুন' : 'Close'}
                aria-label="Close window"
                className="w-[46px] h-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-[#C42B1C] hover:text-white transition-colors"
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

      {/* 2. Classic Adobe Acrobat Menu Bar Strip (28px) */}
      <div className="h-[28px] px-2 bg-[#F5F6F8] dark:bg-[#1E232D] border-b border-slate-200 dark:border-[#2B3240] flex items-center justify-between gap-2">
        <div className="flex items-center gap-0.5 relative">
          {menuKeys.map((key) => {
            const def = menus[key];
            const isActive = openMenu === key;
            return (
              <div key={key} className="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu(isActive ? null : key)}
                  onMouseEnter={() => {
                    if (openMenu && openMenu !== key) setOpenMenu(key);
                  }}
                  aria-expanded={isActive}
                  className={`h-[22px] px-1.5 sm:px-2.5 rounded-[4px] text-[12px] font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#2563EB]/12 text-[#1D4ED8] dark:bg-[#3B82F6]/20 dark:text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-black/6 dark:hover:bg-white/8'
                  }`}
                >
                  {def.label}
                </button>

                {isActive && (
                  <div className="absolute left-0 top-full mt-0.5 z-[80] min-w-[260px] py-1 rounded-[6px] bg-white dark:bg-[#1A1F29] border border-slate-200 dark:border-[#2E3646] shadow-xl">
                    {def.items.map((item, idx) => {
                      if (item.divider) {
                        return (
                          <div
                            key={item.id}
                            className="my-1 border-t border-slate-100 dark:border-[#282F3D]"
                          />
                        );
                      }
                      const hasSubmenu = Boolean(item.submenuItems && item.submenuItems.length > 0);
                      const isSubOpen = hasSubmenu && openSubmenuId === item.id;
                      const isKeyFocused = focusedItemIdx === idx;
                      return (
                        <div
                          key={item.id}
                          className="relative"
                          onMouseEnter={() => {
                            setFocusedItemIdx(idx);
                            setOpenSubmenuId(hasSubmenu ? item.id : null);
                          }}
                        >
                          <button
                            type="button"
                            disabled={item.disabled}
                            onClick={() => {
                              if (item.disabled) return;
                              if (hasSubmenu) {
                                setOpenSubmenuId(isSubOpen ? null : item.id);
                                return;
                              }
                              setOpenMenu(null);
                              item.onClick?.();
                            }}
                            className={`w-full px-3 py-1.5 text-left text-[12px] flex items-center justify-between gap-4 transition-colors ${
                              item.disabled
                                ? 'opacity-40 cursor-not-allowed text-slate-400'
                                : item.danger
                                ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                                : isKeyFocused
                                ? 'bg-[#2563EB]/12 dark:bg-[#3B82F6]/20 text-slate-950 dark:text-white'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-[#2563EB]/10 dark:hover:bg-[#3B82F6]/15 hover:text-slate-950 dark:hover:text-white'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="w-4 h-4 flex items-center justify-center shrink-0 text-slate-500 dark:text-slate-400">
                                {item.checked ? (
                                  <Check className="w-3.5 h-3.5 text-[#2563EB]" />
                                ) : (
                                  item.icon || null
                                )}
                              </span>
                              <span className="truncate font-medium">{item.label}</span>
                            </span>
                            {hasSubmenu ? (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : item.shortcut ? (
                              <span className="text-[10.5px] font-mono-nums text-slate-400 dark:text-slate-500 shrink-0">
                                {item.shortcut}
                              </span>
                            ) : null}
                          </button>

                          {isSubOpen && item.submenuItems && (
                            <div className="absolute left-full top-0 ml-0.5 z-[85] min-w-[260px] max-w-[340px] py-1 rounded-[6px] bg-white dark:bg-[#1A1F29] border border-slate-200 dark:border-[#2E3646] shadow-xl">
                              {item.submenuItems.map((sub) => (
                                <button
                                  key={sub.id}
                                  type="button"
                                  onClick={() => {
                                    setOpenMenu(null);
                                    sub.onClick();
                                  }}
                                  className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB]/10 dark:hover:bg-[#3B82F6]/15 flex flex-col"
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
                              {isDesktopApp && recentDiskFiles.length > 0 && (
                                <>
                                  <div className="my-1 border-t border-slate-100 dark:border-[#282F3D]" />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenu(null);
                                      void bridge?.clearRecentFiles?.().then(() => {
                                        setRecentDiskFiles([]);
                                      });
                                    }}
                                    className="w-full px-3 py-1.5 text-left text-[11px] font-medium text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1.5"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>
                                      {isBn ? 'সাম্প্রতিক তালিকা মুছুন' : 'Clear Recent Files'}
                                    </span>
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
            );
          })}
        </div>

        {/* Right: Quick Find Tool Search Trigger + Contextual Switch */}
        <div className="flex items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="h-[21px] px-2 rounded-[4px] bg-white/80 dark:bg-[#131720] border border-slate-200/90 dark:border-[#2D3546] hover:border-[#2563EB]/50 text-slate-500 dark:text-slate-300 flex items-center gap-2 transition-colors"
          >
            <Search className="w-3 h-3 text-slate-400" />
            <span className="hidden sm:inline">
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
              className="h-[21px] px-2.5 rounded-[4px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold flex items-center gap-1 transition-colors"
            >
              <Edit3 className="w-3 h-3" />
              <span>{isBn ? 'এডিট মোড' : 'Edit PDF'}</span>
            </button>
          )}
          {isEditor && (
            <button
              type="button"
              onClick={() => dispatchWorkspaceCommand('saveVersion')}
              className="h-[21px] px-2.5 rounded-[4px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold flex items-center gap-1 transition-colors"
            >
              <Save className="w-3 h-3" />
              <span>{isBn ? 'ভল্টে সেভ' : 'Save Changes'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
