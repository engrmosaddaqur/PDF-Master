import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Edit3,
  FilePlus2,
  FileText,
  FileUp,
  FolderOpen,
  Image as ImageIcon,
  Info,
  Loader2,
  Plus,
  Search,
  Share2,
  X,
} from 'lucide-react';
import type {
  ActiveWorkspace,
  AppSettings,
  DocumentCategory,
  DocumentRecord,
  FolderRecord,
  NavTab,
  PaperSizeKey,
  RibbonTabId,
} from './types';
import {
  cloneBuffer,
  createBlankPdf,
  getPdfDocumentInfo,
  renderPageThumbnail,
} from './services/pdfEngine';
import {
  deleteAllDocuments,
  deleteDocumentForever,
  deleteFolder,
  exportVaultZipBackup,
  formatBytes,
  formatRelativeTime,
  getAllDocuments,
  getAllFolders,
  getAllSignatures,
  isBackupDue,
  loadSettings,
  type ParsedVaultBackup,
  pruneDocumentVersions,
  saveDocument,
  saveFolder,
  saveSettings,
  saveSignature,
  seedInitialDocumentsIfNeeded,
} from './services/storageService';
import { Directory, Filesystem } from '@capacitor/filesystem';
import {
  type AppToastDetail,
  base64ToArrayBuffer,
  emitAppToast,
  shareBufferNativeOrWeb,
} from './services/deviceFileActions';
import {
  loadSessionSnapshot,
  publishContinuityEvent,
  saveSessionSnapshot,
  subscribeContinuityEvents,
} from './services/continuityService';
import { OfflineIndicator } from './components/PWAComponents';
import { DesktopAcrobatChrome } from './components/DesktopAcrobatChrome';
import { DesktopAcrobatStatusBar } from './components/DesktopAcrobatStatusBar';
import {
  DesktopAboutModal,
  DesktopCommandPaletteModal,
  DesktopDocumentPropertiesModal,
  DesktopShortcutsModal,
} from './components/DesktopAcrobatDialogs';
import {
  type ActiveWorkspaceTelemetry,
  type DesktopTabItem,
  type WorkspaceCommandPayload,
  type WorkspaceCommandType,
  dispatchWorkspaceCommand,
  getDesktopBridge,
  isElectronDesktop,
  toArrayBufferFromDesktopBytes,
} from './services/desktopBridge';
import { HomeTab } from './components/HomeTab';
import { FilesTab } from './components/FilesTab';
import { ToolsTab } from './components/ToolsTab';
import { CreateTab } from './components/CreateTab';
import { SettingsTab } from './components/SettingsTab';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import {
  AndroidRibbonChrome,
  TabletSideRail,
  UniversalBottomNavBar,
} from './components/UniversalShellChrome';
import {
  resolveUiMode,
  UiModeProvider,
  useViewportWidth,
} from './hooks/useUiMode';

function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await loader();
    } catch (firstErr) {
      await new Promise((r) => setTimeout(r, 250));
      try {
        return await loader();
      } catch (secondErr) {
        const msg = secondErr instanceof Error ? secondErr.message : String(secondErr || '');
        if (
          /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
            msg
          ) &&
          typeof window !== 'undefined'
        ) {
          try {
            const lastReload = Number(window.sessionStorage.getItem('pm_chunk_reload_ts') || '0');
            if (Date.now() - lastReload > 10_000) {
              window.sessionStorage.setItem('pm_chunk_reload_ts', String(Date.now()));
              window.location.reload();
            }
          } catch {
            // Ignore sessionStorage errors
          }
        }
        throw firstErr;
      }
    }
  });
}

const PdfViewerView = lazyWithRetry(() =>
  import('./components/PdfViewerView').then((m) => ({ default: m.PdfViewerView }))
);
const PdfEditorView = lazyWithRetry(() =>
  import('./components/PdfEditorView').then((m) => ({ default: m.PdfEditorView }))
);
const PageOrganizerView = lazyWithRetry(() =>
  import('./components/PageOrganizerView').then((m) => ({ default: m.PageOrganizerView }))
);
const ScannerView = lazyWithRetry(() =>
  import('./components/ScannerView').then((m) => ({ default: m.ScannerView }))
);
const OcrView = lazyWithRetry(() =>
  import('./components/OcrView').then((m) => ({ default: m.OcrView }))
);
const WordCreatorView = lazyWithRetry(() =>
  import('./components/WordCreatorView').then((m) => ({ default: m.WordCreatorView }))
);
const CompareView = lazyWithRetry(() =>
  import('./components/CompareView').then((m) => ({ default: m.CompareView }))
);
const ToolRunnerModal = lazyWithRetry(() =>
  import('./components/ToolRunnerModal').then((m) => ({ default: m.ToolRunnerModal }))
);
const BatchPipelineModal = lazyWithRetry(() =>
  import('./components/BatchPipelineModal').then((m) => ({ default: m.BatchPipelineModal }))
);

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [filesInitialCat, setFilesInitialCat] = useState<DocumentCategory>('my');
  const [docs, setDocs] = useState<DocumentRecord[]>([]);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [workspace, setWorkspace] = useState<ActiveWorkspace>({ type: 'none' });
  const [creatorTemplateHtml, setCreatorTemplateHtml] = useState<string | undefined>(undefined);
  const [showFabSheet, setShowFabSheet] = useState(false);
  const [pendingPickMode, setPendingPickMode] = useState<'editor' | 'organizer' | null>(null);
  const [pickSearch, setPickSearch] = useState('');
  const [appToast, setAppToast] = useState<AppToastDetail | null>(null);
  const [loadingVault, setLoadingVault] = useState(true);
  const [externalDocsById, setExternalDocsById] = useState<Record<string, DocumentRecord>>({});
  const [diskPathsByDocId, setDiskPathsByDocId] = useState<Record<string, string>>({});
  const [openTabs, setOpenTabs] = useState<DesktopTabItem[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [workspaceTelemetry, setWorkspaceTelemetry] = useState<ActiveWorkspaceTelemetry | null>(
    null
  );
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [showPropertiesModal, setShowPropertiesModal] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [isDragOverDropzone, setIsDragOverDropzone] = useState(false);
  const [isDarkResolved, setIsDarkResolved] = useState(true);
  const [pendingCloseTabId, setPendingCloseTabId] = useState<string | null>(null);
  const [activeRibbonTab, setActiveRibbonTab] = useState<RibbonTabId>('home');
  const [ribbonCollapsed, setRibbonCollapsed] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const pendingImportTargetRef = useRef<'viewer' | 'editor' | 'organizer'>('viewer');
  const dragCounterRef = useRef(0);
  const keydownHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const sessionRestoredRef = useRef(false);
  const pendingWorkspaceCmdRef = useRef<{
    target: 'viewer' | 'editor';
    command: WorkspaceCommandType;
    payload?: WorkspaceCommandPayload;
  } | null>(null);

  const isDesktopApp = isElectronDesktop();
  const desktopBridge = getDesktopBridge();
  const viewportWidth = useViewportWidth();
  const selectedUiMode = settings.uiMode || 'auto';
  const resolvedUiMode = resolveUiMode(selectedUiMode, viewportWidth, isDesktopApp);

  // Sync light/dark/auto class + resolved layout mode class on <html>
  useEffect(() => {
    const applyTheme = () => {
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-color-scheme: dark)').matches;
      const isDark =
        settings.theme === 'dark' || (settings.theme === 'auto' && prefersDark);
      setIsDarkResolved(isDark);
      const root = document.documentElement;
      root.classList.toggle('dark', isDark);
      root.classList.toggle('pm-electron-shell', isDesktopApp);
      root.classList.toggle('pm-mode-desktop', resolvedUiMode === 'desktop');
      root.classList.toggle('pm-mode-tablet', resolvedUiMode === 'tablet');
      root.classList.toggle('pm-mode-mobile', resolvedUiMode === 'mobile');
      root.classList.toggle('pm-ribbon-collapsed', ribbonCollapsed);
      root.dataset.uiMode = resolvedUiMode;
      root.lang = settings.language;
      void desktopBridge?.setThemeBackground?.(isDark);
    };

    applyTheme();
    void desktopBridge?.setLanguage?.(settings.language);

    if (settings.theme === 'auto' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', applyTheme);
      return () => mq.removeEventListener('change', applyTheme);
    }
  }, [
    settings.theme,
    settings.language,
    resolvedUiMode,
    ribbonCollapsed,
    isDesktopApp,
    desktopBridge,
  ]);

  // Load Vault documents & folders (+ optional session continuity restore)
  useEffect(() => {
    const init = async () => {
      await seedInitialDocumentsIfNeeded();
      const [loadedDocs, loadedFolders] = await Promise.all([
        getAllDocuments(),
        getAllFolders(),
      ]);
      setDocs(loadedDocs);
      setFolders(loadedFolders);

      if (!sessionRestoredRef.current) {
        sessionRestoredRef.current = true;
        if (settings.restoreLastSession !== false) {
          const snap = loadSessionSnapshot();
          if (snap) {
            const validDocIds = new Set(
              loadedDocs.filter((d) => !d.isTrashed).map((d) => d.id)
            );
            const restoredTabs: DesktopTabItem[] = (snap.openTabs || [])
              .filter((t) => !t.docId || validDocIds.has(t.docId))
              .map((t) => ({
                id: t.id,
                title: t.title,
                docId: t.docId,
                workspaceType: t.workspaceType,
                toolId: t.toolId,
                dirty: false,
              }));
            if (restoredTabs.length > 0) {
              setOpenTabs(restoredTabs);
            }
            if (snap.activeTab) {
              setActiveTab(snap.activeTab);
            }
            const wsDocId = 'docId' in snap.workspace ? snap.workspace.docId : undefined;
            const canRestoreWs =
              snap.workspace.type !== 'none' &&
              (!wsDocId || validDocIds.has(wsDocId));
            if (canRestoreWs) {
              setWorkspace(snap.workspace);
              if (
                snap.activeTabId &&
                restoredTabs.some((t) => t.id === snap.activeTabId)
              ) {
                setActiveTabId(snap.activeTabId);
              }
            }
          }
        }
      }

      setLoadingVault(false);
    };
    init().catch((err) => {
      setLoadingVault(false);
      emitAppToast({
        message:
          err instanceof Error && err.message
            ? err.message
            : 'Unable to open local Document Vault storage.',
        variant: 'error',
      });
    });

    // Cross-tab BroadcastChannel sync for local multi-window/tab consistency
    const unsubscribe = subscribeContinuityEvents((ev) => {
      if (ev.type === 'vault-updated') {
        void getAllDocuments().then(setDocs).catch(() => {});
      } else if (ev.type === 'folders-updated') {
        void getAllFolders().then(setFolders).catch(() => {});
      } else if (ev.type === 'settings-updated') {
        setSettings((prev) => ({ ...prev, ...ev.settings }));
      }
    });
    return () => {
      unsubscribe();
    };
  }, []);

  // Persist local session snapshot whenever tabs or workspace change
  useEffect(() => {
    if (loadingVault || !sessionRestoredRef.current) return;
    if (settings.restoreLastSession === false) return;
    const timer = setTimeout(() => {
      saveSessionSnapshot({
        activeTab,
        workspace,
        openTabs: openTabs.map((t) => ({
          id: t.id,
          title: t.title,
          docId: t.docId,
          workspaceType: t.workspaceType,
          toolId: t.toolId,
        })),
        activeTabId,
        savedAt: Date.now(),
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [loadingVault, activeTab, workspace, openTabs, activeTabId, settings.restoreLastSession]);

  // Global toast notifications for Download, Save, Share, Print feedback
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onToast = (e: Event) => {
      const custom = e as CustomEvent<AppToastDetail>;
      setAppToast(custom.detail);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setAppToast(null), 4500);
    };
    window.addEventListener('pm-app-toast', onToast);
    return () => {
      window.removeEventListener('pm-app-toast', onToast);
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Global guard against accidental browser/whole-screen pinch-zoom across every view & tool
  useEffect(() => {
    const preventGesture = (e: Event) => {
      if (e.cancelable) e.preventDefault();
    };
    const preventBrowserCtrlWheel = (e: WheelEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.cancelable) {
        e.preventDefault();
      }
    };
    const preventBrowserMultiTouch = (e: TouchEvent) => {
      if (e.touches.length >= 2 && e.cancelable) {
        e.preventDefault();
      }
    };

    document.addEventListener('gesturestart', preventGesture, { passive: false });
    document.addEventListener('gesturechange', preventGesture, { passive: false });
    document.addEventListener('gestureend', preventGesture, { passive: false });
    document.addEventListener('wheel', preventBrowserCtrlWheel, { passive: false });
    document.addEventListener('touchmove', preventBrowserMultiTouch, { passive: false });

    return () => {
      document.removeEventListener('gesturestart', preventGesture);
      document.removeEventListener('gesturechange', preventGesture);
      document.removeEventListener('gestureend', preventGesture);
      document.removeEventListener('wheel', preventBrowserCtrlWheel);
      document.removeEventListener('touchmove', preventBrowserMultiTouch);
    };
  }, []);

  const updateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
    publishContinuityEvent({ type: 'settings-updated', settings: patch });
  };

  const getTabIdForWorkspace = (ws: ActiveWorkspace): string => {
    if (ws.type === 'viewer' || ws.type === 'editor' || ws.type === 'organizer') {
      return `doc_${ws.docId}`;
    }
    if (ws.type === 'toolRunner') return `tool_${ws.toolId}`;
    return `ws_${ws.type}`;
  };

  const resolveTabTitle = (ws: ActiveWorkspace, explicitTitle?: string): string => {
    if (explicitTitle) return explicitTitle;
    if ('docId' in ws && ws.docId) {
      const found = externalDocsById[ws.docId] || docs.find((d) => d.id === ws.docId);
      if (found) return found.name;
    }
    const isBn = settings.language === 'bn';
    switch (ws.type) {
      case 'scanner':
        return isBn ? 'ডকুমেন্ট স্ক্যানার' : 'Scanner';
      case 'ocr':
        return isBn ? 'OCR টেক্সট' : 'OCR Text';
      case 'wordCreator':
        return isBn ? 'নতুন ডকুমেন্ট' : 'Word Studio';
      case 'compare':
        return isBn ? 'ফাইল তুলনা' : 'Compare Files';
      case 'toolRunner':
        return `PDF Tool (${ws.toolId})`;
      default:
        return 'PDF Master';
    }
  };

  const tabToWorkspace = (tab: DesktopTabItem): ActiveWorkspace => {
    switch (tab.workspaceType) {
      case 'viewer':
        return { type: 'viewer', docId: tab.docId || '' };
      case 'editor':
        return { type: 'editor', docId: tab.docId || '' };
      case 'organizer':
        return { type: 'organizer', docId: tab.docId || '' };
      case 'toolRunner':
        return { type: 'toolRunner', toolId: tab.toolId || 'merge' };
      case 'scanner':
        return { type: 'scanner' };
      case 'ocr':
        return { type: 'ocr', docId: tab.docId };
      case 'wordCreator':
        return { type: 'wordCreator' };
      case 'compare':
        return { type: 'compare' };
    }
  };

  const openWorkspaceInTab = (
    ws: ActiveWorkspace,
    explicitTitle?: string,
    diskPath?: string
  ) => {
    if (ws.type === 'none') {
      setWorkspace({ type: 'none' });
      setActiveTabId(null);
      setWorkspaceTelemetry(null);
      return;
    }
    const tabId = getTabIdForWorkspace(ws);
    const title = resolveTabTitle(ws, explicitTitle);
    const wsDocId = 'docId' in ws ? ws.docId : undefined;
    const wsToolId = ws.type === 'toolRunner' ? ws.toolId : undefined;
    const wsType = ws.type;

    setOpenTabs((prev) => {
      const exists = prev.some((tab) => tab.id === tabId);
      if (exists) {
        return prev.map((tab) =>
          tab.id === tabId
            ? {
                ...tab,
                title,
                docId: wsDocId,
                workspaceType: wsType,
                toolId: wsToolId,
                filePath: diskPath || tab.filePath,
                dirty: wsType === 'editor' ? tab.dirty : false,
              }
            : tab
        );
      }
      const nextTab: DesktopTabItem = {
        id: tabId,
        title,
        docId: wsDocId,
        workspaceType: wsType,
        toolId: wsToolId,
        filePath: diskPath,
        dirty: false,
      };
      return [...prev, nextTab].slice(-12);
    });
    setActiveTabId(tabId);
    setWorkspace(ws);
    if (ws.type !== 'viewer' && ws.type !== 'editor') {
      setWorkspaceTelemetry(null);
    }
  };

  const handleSelectDocumentTab = (tabId: string) => {
    const found = openTabs.find((tab) => tab.id === tabId);
    if (!found) return;
    setActiveTabId(tabId);
    setWorkspace(tabToWorkspace(found));
    if (found.workspaceType !== 'viewer' && found.workspaceType !== 'editor') {
      setWorkspaceTelemetry(null);
    }
  };

  const handleCloseDocumentTab = (tabId: string, force = false) => {
    const idx = openTabs.findIndex((tab) => tab.id === tabId);
    const closingTab = idx >= 0 ? openTabs[idx] : undefined;
    if (!force && closingTab?.dirty) {
      setPendingCloseTabId(tabId);
      return;
    }
    const remaining = openTabs.filter((tab) => tab.id !== tabId);
    setOpenTabs(remaining);

    if (closingTab?.docId && closingTab.docId.startsWith('ext_')) {
      const extId = closingTab.docId;
      setExternalDocsById((prev) => {
        const copy = { ...prev };
        delete copy[extId];
        return copy;
      });
      setDiskPathsByDocId((prev) => {
        const copy = { ...prev };
        delete copy[extId];
        return copy;
      });
    }

    if (activeTabId === tabId) {
      if (remaining.length > 0) {
        const fallback = remaining[Math.max(0, idx - 1)] || remaining[0];
        setActiveTabId(fallback.id);
        setWorkspace(tabToWorkspace(fallback));
      } else {
        setActiveTabId(null);
        setWorkspace({ type: 'none' });
        setWorkspaceTelemetry(null);
      }
    }
  };

  const handleCloseAllTabsToHome = () => {
    setActiveTabId(null);
    setWorkspace({ type: 'none' });
    setWorkspaceTelemetry(null);
  };

  const upsertDoc = async (doc: DocumentRecord) => {
    try {
      await saveDocument(doc);
    } catch (err) {
      emitAppToast({
        message:
          err instanceof Error
            ? err.message
            : settings.language === 'bn'
            ? 'ডকুমেন্ট সেভ করা যায়নি।'
            : 'Failed to save document to local Vault.',
        variant: 'error',
      });
      throw err;
    }
    setDocs((prev) => {
      const exists = prev.some((d) => d.id === doc.id);
      const next = exists ? prev.map((d) => (d.id === doc.id ? doc : d)) : [doc, ...prev];
      return next.sort((a, b) => b.updatedAt - a.updatedAt);
    });
    setOpenTabs((prev) =>
      prev.map((tab) =>
        tab.docId === doc.id ? { ...tab, title: doc.name, dirty: false } : tab
      )
    );
    publishContinuityEvent({ type: 'vault-updated', docId: doc.id });
  };

  const openExternalPdfBuffer = async (name: string, buf: ArrayBuffer, diskPath?: string) => {
    try {
      const info = await getPdfDocumentInfo(buf).catch(() => ({ pageCount: 1 }));
      const safePageCount = Math.max(1, info.pageCount || 1);
      const now = Date.now();
      const normalizedName = name.trim() || 'document.pdf';
      const record: DocumentRecord = {
        id: `ext_${now}_${Math.random().toString(36).slice(2, 6)}`,
        name: normalizedName,
        origin: 'imported',
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now,
        sizeBytes: buf.byteLength,
        pageCount: safePageCount,
        isStarred: false,
        isShared: false,
        isTrashed: false,
        folderId: null,
        pdfBytes: cloneBuffer(buf),
        versions: [
          {
            id: `ver_${now}`,
            timestamp: now,
            note: 'Opened from device storage',
            sizeBytes: buf.byteLength,
            pdfBytes: cloneBuffer(buf),
          },
        ],
      };
      setExternalDocsById((prev) => ({ ...prev, [record.id]: record }));
      if (diskPath) {
        setDiskPathsByDocId((prev) => ({ ...prev, [record.id]: diskPath }));
      }
      openWorkspaceInTab({ type: 'viewer', docId: record.id }, record.name, diskPath);
    } catch (err) {
      console.error('Failed to open external PDF:', err);
      emitAppToast({
        message:
          settings.language === 'bn'
            ? 'ফাইলটি পিডিএফ হিসেবে খোলা যায়নি।'
            : 'Unable to open selected PDF file.',
        variant: 'error',
      });
    }
  };

  const promoteExternalDocToVault = async (doc: DocumentRecord): Promise<DocumentRecord> => {
    const thumb =
      doc.thumbnailDataUrl ||
      (await renderPageThumbnail(doc.pdfBytes, 1, 200).catch(() => undefined));
    const persisted: DocumentRecord = {
      ...doc,
      thumbnailDataUrl: thumb,
      updatedAt: Date.now(),
    };
    await upsertDoc(persisted);
    setExternalDocsById((prev) => {
      const copy = { ...prev };
      delete copy[doc.id];
      return copy;
    });
    return persisted;
  };

  // Listen for external PDF launches (Android Intent, Windows .exe CLI/IPC, PWA launchQueue)
  useEffect(() => {
    const checkAndroidIntent = async () => {
      const bridge = (
        window as unknown as {
          AndroidPdfBridge?: { consumePendingPdf?: () => string | null };
        }
      ).AndroidPdfBridge;
      if (!bridge?.consumePendingPdf) return;
      const raw = bridge.consumePendingPdf();
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw) as { name?: string; cacheFile?: string };
        if (parsed.cacheFile) {
          const readRes = await Filesystem.readFile({
            path: parsed.cacheFile,
            directory: Directory.Cache,
          });
          const buf =
            typeof readRes.data === 'string'
              ? base64ToArrayBuffer(readRes.data)
              : await readRes.data.arrayBuffer();
          await openExternalPdfBuffer(parsed.name || 'document.pdf', buf);
        }
      } catch (err) {
        console.error('Android external PDF open error:', err);
      }
    };

    void checkAndroidIntent();
    const onNativePdfEvent = () => {
      void checkAndroidIntent();
    };
    window.addEventListener('pm-open-external-pdf', onNativePdfEvent);

    const toArrayBufferSafe = (raw: unknown): ArrayBuffer | null => {
      if (!raw) return null;
      if (raw instanceof ArrayBuffer) return cloneBuffer(raw);
      if (ArrayBuffer.isView(raw)) {
        const copy = new Uint8Array(raw.byteLength);
        copy.set(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
        return copy.buffer;
      }
      if (Array.isArray(raw)) {
        return new Uint8Array(raw).buffer;
      }
      if (typeof raw === 'object' && 'data' in raw && Array.isArray((raw as { data?: unknown }).data)) {
        return new Uint8Array((raw as { data: number[] }).data).buffer;
      }
      return null;
    };

    const bridge = desktopBridge;

    if (bridge?.consumePendingPdf) {
      void bridge
        .consumePendingPdf()
        .then((payload) => {
          const buf = toArrayBufferSafe(payload?.bytes);
          if (buf && buf.byteLength > 0) {
            void openExternalPdfBuffer(payload?.name || 'document.pdf', buf, payload?.filePath);
          }
        })
        .catch(() => {});
    }
    const unsubDesktop = bridge?.onOpenExternalPdf?.((payload) => {
      const buf = toArrayBufferSafe(payload?.bytes);
      if (buf && buf.byteLength > 0) {
        void openExternalPdfBuffer(payload?.name || 'document.pdf', buf, payload?.filePath);
      }
    });
    const unsubDesktopAction = bridge?.onDesktopAction?.((action) => {
      if (action === 'wordCreator') {
        setCreatorTemplateHtml(undefined);
        openWorkspaceInTab({ type: 'wordCreator' });
      } else if (action === 'scanner') {
        openWorkspaceInTab({ type: 'scanner' });
      } else if (action === 'ocr') {
        openWorkspaceInTab({ type: 'ocr' });
      } else if (action === 'settings') {
        handleCloseAllTabsToHome();
        setActiveTab('settings');
      }
    });

    const winAny = window as unknown as {
      launchQueue?: {
        setConsumer: (
          cb: (params: { files?: Array<{ getFile: () => Promise<File> }> }) => void
        ) => void;
      };
    };
    winAny.launchQueue?.setConsumer(async (launchParams) => {
      const handles = launchParams.files || [];
      if (handles.length === 0) return;
      for (const handle of handles) {
        try {
          const file = await handle.getFile();
          const buf = await file.arrayBuffer();
          await openExternalPdfBuffer(file.name || 'document.pdf', buf);
        } catch (err) {
          console.error('PWA launchQueue PDF open error:', err);
        }
      }
    });

    return () => {
      window.removeEventListener('pm-open-external-pdf', onNativePdfEvent);
      unsubDesktop?.();
      unsubDesktopAction?.();
    };
  }, []);

  const importFileList = async (
    files: File[],
    targetWorkspace: 'viewer' | 'editor' | 'organizer' = 'viewer'
  ) => {
    for (const file of files) {
      try {
        const isPdf =
          file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        if (!isPdf) {
          if (file.type.startsWith('image/')) {
            openWorkspaceInTab({ type: 'toolRunner', toolId: 'imagesToPdf' });
            emitAppToast({
              message:
                settings.language === 'bn'
                  ? 'ছবি থেকে পিডিএফ টুল খোলা হয়েছে — আপনার ছবি নির্বাচন করুন।'
                  : 'Opened Images to PDF converter — select your image(s).',
              variant: 'info',
            });
          }
          continue;
        }
        const buf = await file.arrayBuffer();
        const info = await getPdfDocumentInfo(buf).catch(() => ({ pageCount: 1 }));
        const thumb = await renderPageThumbnail(buf, 1, 200).catch(() => undefined);
        const now = Date.now();
        const record: DocumentRecord = {
          id: `doc_imp_${now}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          origin: 'imported',
          createdAt: now,
          updatedAt: now,
          lastOpenedAt: now,
          sizeBytes: buf.byteLength,
          pageCount: info.pageCount,
          isStarred: false,
          isShared: false,
          isTrashed: false,
          folderId: null,
          thumbnailDataUrl: thumb,
          pdfBytes: cloneBuffer(buf),
          versions: [
            {
              id: `ver_${now}`,
              timestamp: now,
              note: 'Imported from device',
              sizeBytes: buf.byteLength,
              pdfBytes: cloneBuffer(buf),
            },
          ],
        };
        await upsertDoc(record);
        if (files.length === 1 || file === files[files.length - 1]) {
          openWorkspaceInTab({ type: targetWorkspace, docId: record.id }, record.name);
        }
        emitAppToast({
          message:
            settings.language === 'bn'
              ? `ইমপোর্ট হয়েছে: ${record.name}`
              : `Imported ${record.name}`,
          variant: 'success',
        });
      } catch (err) {
        console.error('Failed to import PDF:', err);
        emitAppToast({
          message:
            settings.language === 'bn'
              ? 'পিডিএফ ইমপোর্ট করা যায়নি।'
              : 'Failed to open selected PDF.',
          variant: 'error',
        });
      }
    }
  };

  const handleImportPdfs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    const targetWorkspace = pendingImportTargetRef.current;
    pendingImportTargetRef.current = 'viewer';
    if (!files.length) return;
    setShowFabSheet(false);
    await importFileList(files, targetWorkspace);
    e.target.value = '';
  };

  const handleCreateBlankPdf = async (options: {
    paperSize: PaperSizeKey;
    orientation: 'portrait' | 'landscape';
    pageCount: number;
    fileName: string;
    customWidthMm?: number;
    customHeightMm?: number;
  }) => {
    try {
      const pdfBytes = await createBlankPdf(options);
      const thumb = await renderPageThumbnail(pdfBytes, 1, 200).catch(() => undefined);
      const now = Date.now();
      const baseName = options.fileName.trim() || `Untitled ${options.paperSize}`;
      const normalizedName = baseName.toLowerCase().endsWith('.pdf')
        ? baseName
        : `${baseName}.pdf`;
      const record: DocumentRecord = {
        id: `doc_blank_${now}_${Math.random().toString(36).slice(2, 6)}`,
        name: normalizedName,
        origin: 'created',
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now,
        sizeBytes: pdfBytes.byteLength,
        pageCount: Math.max(1, Math.min(200, options.pageCount)),
        isStarred: false,
        isShared: false,
        isTrashed: false,
        folderId: null,
        thumbnailDataUrl: thumb,
        pdfBytes: cloneBuffer(pdfBytes),
        versions: [
          {
            id: `ver_${now}`,
            timestamp: now,
            note: `Blank ${options.paperSize} (${options.orientation})`,
            sizeBytes: pdfBytes.byteLength,
            pdfBytes: cloneBuffer(pdfBytes),
          },
        ],
      };
      await upsertDoc(record);
      emitAppToast({
        message:
          settings.language === 'bn'
            ? `তৈরি ও সেভ হয়েছে: ${record.name}`
            : `Saved ${record.name}`,
        variant: 'success',
        shareFile: {
          buf: record.pdfBytes,
          filename: record.name,
          mime: 'application/pdf',
        },
      });
      openWorkspaceInTab({ type: 'viewer', docId: record.id }, record.name);
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to create blank PDF.',
        variant: 'error',
      });
    }
  };

  const handleDuplicateDoc = async (doc: DocumentRecord) => {
    try {
      const now = Date.now();
      const copy: DocumentRecord = {
        ...doc,
        id: `doc_dup_${now}`,
        name: doc.name.replace(/\.pdf$/i, '') + ' (Copy).pdf',
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now,
        isShared: false,
        sha256Seal: undefined,
        pdfBytes: cloneBuffer(doc.pdfBytes),
        basePdfBytes: doc.basePdfBytes ? cloneBuffer(doc.basePdfBytes) : undefined,
        editorState: doc.editorState ? structuredClone(doc.editorState) : undefined,
        versions: [
          {
            id: `ver_${now}`,
            timestamp: now,
            note: 'Duplicated document',
            sizeBytes: doc.sizeBytes,
            pdfBytes: cloneBuffer(doc.pdfBytes),
            editorState: doc.editorState ? structuredClone(doc.editorState) : undefined,
          },
        ],
      };
      await upsertDoc(copy);
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to duplicate document.',
        variant: 'error',
      });
    }
  };

  const handleDeleteForever = async (id: string) => {
    try {
      await deleteDocumentForever(id);
      setDocs((prev) => prev.filter((d) => d.id !== id));
      publishContinuityEvent({ type: 'vault-updated', docId: id });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to delete document.',
        variant: 'error',
      });
    }
  };

  const handleEmptyTrash = async () => {
    try {
      const trashed = docs.filter((d) => d.isTrashed);
      for (const d of trashed) {
        await deleteDocumentForever(d.id);
      }
      setDocs((prev) => prev.filter((d) => !d.isTrashed));
      publishContinuityEvent({ type: 'vault-updated' });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to empty Trash.',
        variant: 'error',
      });
    }
  };

  const handleDeleteAllFiles = async () => {
    try {
      await deleteAllDocuments();
      setDocs([]);
      publishContinuityEvent({ type: 'vault-updated' });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to clear Vault files.',
        variant: 'error',
      });
    }
  };

  const handleCreateFolder = async (name: string, color = '#2563EB') => {
    try {
      const folder: FolderRecord = {
        id: `fld_${Date.now()}`,
        name,
        createdAt: Date.now(),
        color,
      };
      await saveFolder(folder);
      setFolders((prev) => [...prev, folder]);
      publishContinuityEvent({ type: 'folders-updated' });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to create folder.',
        variant: 'error',
      });
    }
  };

  const handleUpdateFolder = async (folder: FolderRecord) => {
    try {
      await saveFolder(folder);
      setFolders((prev) => prev.map((f) => (f.id === folder.id ? folder : f)));
      publishContinuityEvent({ type: 'folders-updated' });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to update folder.',
        variant: 'error',
      });
    }
  };

  const handleDeleteFolder = async (folderId: string) => {
    try {
      await deleteFolder(folderId);
      setFolders((prev) => prev.filter((f) => f.id !== folderId));
      const affected = docs.filter((d) => d.folderId === folderId);
      for (const d of affected) {
        await upsertDoc({ ...d, folderId: null, updatedAt: Date.now() });
      }
      publishContinuityEvent({ type: 'folders-updated' });
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to delete folder.',
        variant: 'error',
      });
    }
  };

  const handlePruneOldVersions = async () => {
    const res = await pruneDocumentVersions(docs, 1);
    setDocs(res.updatedDocs);
    publishContinuityEvent({ type: 'vault-updated' });
    return { prunedCount: res.prunedCount, freedBytes: res.freedBytes };
  };

  const handleRestoreBackupDocs = async (payload: ParsedVaultBackup) => {
    for (const f of payload.folders) {
      await saveFolder(f);
    }
    for (const sig of payload.signatures) {
      await saveSignature(sig);
    }
    for (const d of payload.documents) {
      await saveDocument(d);
    }
    const [allDocs, allFolders] = await Promise.all([getAllDocuments(), getAllFolders()]);
    setDocs(allDocs);
    setFolders(allFolders);
    publishContinuityEvent({ type: 'vault-updated' });
    publishContinuityEvent({ type: 'folders-updated' });
  };

  const openDocumentInViewer = async (doc: DocumentRecord) => {
    openWorkspaceInTab({ type: 'viewer', docId: doc.id }, doc.name);
    const touched = { ...doc, lastOpenedAt: Date.now() };
    void upsertDoc(touched).catch(() => {});
  };

  const handleOpenRecentDiskFile = async (filePath: string) => {
    if (!desktopBridge?.openRecentFile) return;
    try {
      const res = await desktopBridge.openRecentFile(filePath);
      if (!res.ok || !res.bytes) {
        emitAppToast({
          message:
            settings.language === 'bn'
              ? 'ফাইলটি আর ডিস্কে পাওয়া যাচ্ছে না।'
              : 'Recent file is no longer available on disk.',
          variant: 'error',
        });
        return;
      }
      const buf = toArrayBufferFromDesktopBytes(res.bytes);
      if (buf && buf.byteLength > 0) {
        await openExternalPdfBuffer(res.name || 'document.pdf', buf, res.filePath || filePath);
      }
    } catch {
      emitAppToast({
        message:
          settings.language === 'bn'
            ? 'রিসেন্ট ফাইলটি খোলা যায়নি।'
            : 'Unable to open recent file.',
        variant: 'error',
      });
    }
  };

  const handleOpenPdfFromDesktopOrPicker = async (
    target: 'viewer' | 'editor' | 'organizer' = 'viewer'
  ) => {
    if (isDesktopApp && desktopBridge?.openPdfDialog && target === 'viewer') {
      try {
        const res = await desktopBridge.openPdfDialog();
        if (!res.canceled && res.bytes) {
          const buf = toArrayBufferFromDesktopBytes(res.bytes);
          if (buf && buf.byteLength > 0) {
            await openExternalPdfBuffer(res.name || 'document.pdf', buf, res.filePath);
            return;
          }
        }
        return;
      } catch {
        // Fallback to input picker
      }
    }
    pendingImportTargetRef.current = target;
    importInputRef.current?.click();
  };

  const handleExportVaultBackup = async () => {
    try {
      const signatures = await getAllSignatures().catch(() => []);
      const res = await exportVaultZipBackup(docs, folders, signatures);
      updateSettings({ lastBackupAt: Date.now() });
      emitAppToast({
        message:
          settings.language === 'bn'
            ? `ZIP ব্যাকআপ সম্পন্ন (${res.docCount}টি ফাইল, ${res.folderCount}টি ফোল্ডার)`
            : `Exported Vault ZIP backup (${res.docCount} files, ${res.folderCount} folders)`,
        variant: 'success',
      });
    } catch {
      emitAppToast({
        message:
          settings.language === 'bn'
            ? 'ব্যাকআপ এক্সপোর্ট ব্যর্থ হয়েছে।'
            : 'Failed to export backup.',
        variant: 'error',
      });
    }
  };

  // Listen for live PDF Viewer / Editor telemetry & open-properties event
  useEffect(() => {
    const onTelemetry = (e: Event) => {
      const detail = (e as CustomEvent<ActiveWorkspaceTelemetry>).detail;
      if (detail) {
        setWorkspaceTelemetry(detail);
        setOpenTabs((prev) =>
          prev.map((tab) =>
            tab.id === activeTabId
              ? { ...tab, dirty: Boolean(detail.hasUnsavedChanges) }
              : tab
          )
        );
      }
    };
    const onOpenProps = () => setShowPropertiesModal(true);
    window.addEventListener('pm-workspace-telemetry', onTelemetry);
    window.addEventListener('pm-open-properties', onOpenProps);
    return () => {
      window.removeEventListener('pm-workspace-telemetry', onTelemetry);
      window.removeEventListener('pm-open-properties', onOpenProps);
    };
  }, [activeTabId]);

  // Global desktop keyboard accelerators (Ctrl+O, Ctrl+N, Ctrl+K, Ctrl+D, Ctrl+W, Ctrl+Tab, Ctrl+,, Ctrl+1)
  keydownHandlerRef.current = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    if (key === 'o') {
      e.preventDefault();
      void handleOpenPdfFromDesktopOrPicker('viewer');
    } else if (key === 'n' && !e.shiftKey) {
      e.preventDefault();
      setCreatorTemplateHtml(undefined);
      openWorkspaceInTab({ type: 'wordCreator' });
    } else if (key === 'k') {
      e.preventDefault();
      setShowCommandPalette((v) => !v);
    } else if (key === 'd' && workspace.type !== 'none') {
      e.preventDefault();
      setShowPropertiesModal(true);
    } else if (key === 'w' && activeTabId) {
      e.preventDefault();
      handleCloseDocumentTab(activeTabId);
    } else if (e.key === 'Tab' && openTabs.length > 1) {
      e.preventDefault();
      const curIdx = openTabs.findIndex((tab) => tab.id === activeTabId);
      const dir = e.shiftKey ? -1 : 1;
      const nextIdx =
        curIdx === -1
          ? 0
          : (curIdx + dir + openTabs.length) % openTabs.length;
      handleSelectDocumentTab(openTabs[nextIdx].id);
    } else if (e.key === ',') {
      e.preventDefault();
      handleCloseAllTabsToHome();
      setActiveTab('settings');
    } else if (key === '1' && workspace.type !== 'none') {
      e.preventDefault();
      dispatchWorkspaceCommand('fitWidth');
    }
  };

  useEffect(() => {
    const listener = (e: KeyboardEvent) => keydownHandlerRef.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const activeDocForWorkspace =
    'docId' in workspace && workspace.docId
      ? externalDocsById[workspace.docId] || docs.find((d) => d.id === workspace.docId)
      : undefined;

  const isExternalViewerActive = Boolean(
    workspace.type === 'viewer' &&
      activeDocForWorkspace &&
      externalDocsById[activeDocForWorkspace.id]
  );

  // Auto-sync active ribbon tab on workspace transitions & flush queued cross-workspace tool command
  useEffect(() => {
    if (workspace.type === 'editor') {
      setActiveRibbonTab((prev) => (prev === 'home' ? 'edit' : prev));
    } else if (workspace.type === 'organizer') {
      setActiveRibbonTab((prev) => (prev === 'home' || prev === 'edit' ? 'page' : prev));
    } else if (workspace.type === 'viewer') {
      setActiveRibbonTab((prev) => (prev === 'edit' ? 'home' : prev));
    }

    const queued = pendingWorkspaceCmdRef.current;
    if (queued && workspace.type === queued.target) {
      const timer = setTimeout(() => {
        dispatchWorkspaceCommand(queued.command, queued.payload);
        pendingWorkspaceCmdRef.current = null;
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [workspace.type, activeDocForWorkspace?.id]);

  const ensureViewerAndDispatch = (
    command: WorkspaceCommandType,
    payload?: WorkspaceCommandPayload
  ) => {
    if (workspace.type === 'viewer') {
      dispatchWorkspaceCommand(command, payload);
      return;
    }
    if (activeDocForWorkspace) {
      pendingWorkspaceCmdRef.current = { target: 'viewer', command, payload };
      openWorkspaceInTab({ type: 'viewer', docId: activeDocForWorkspace.id }, activeDocForWorkspace.name);
      return;
    }
    emitAppToast({
      message:
        settings.language === 'bn'
          ? 'এই টুল ব্যবহার করতে প্রথমে একটি PDF খুলুন'
          : 'Open a PDF document first to use this tool.',
      variant: 'info',
    });
    void handleOpenPdfFromDesktopOrPicker('viewer');
  };

  const ensureEditorAndDispatch = async (
    command: WorkspaceCommandType,
    payload?: WorkspaceCommandPayload
  ) => {
    if (workspace.type === 'editor') {
      dispatchWorkspaceCommand(command, payload);
      return;
    }
    if (activeDocForWorkspace) {
      const target = isExternalViewerActive
        ? await promoteExternalDocToVault(activeDocForWorkspace)
        : activeDocForWorkspace;
      pendingWorkspaceCmdRef.current = { target: 'editor', command, payload };
      openWorkspaceInTab({ type: 'editor', docId: target.id }, target.name);
      return;
    }
    setPickSearch('');
    setPendingPickMode('editor');
  };

  const handleExecuteRibbonAction = async (actionId: string) => {
    const isBn = settings.language === 'bn';
    const warnNoPdf = () => {
      emitAppToast({
        message: isBn ? 'প্রথমে একটি PDF খুলুন।' : 'Open a PDF document first.',
        variant: 'info',
      });
    };

    switch (actionId) {
      // Navigation & Files
      case 'nav_home':
        handleCloseAllTabsToHome();
        setActiveTab('home');
        return;
      case 'nav_files':
        handleCloseAllTabsToHome();
        setActiveTab('files');
        return;
      case 'nav_tools':
        handleCloseAllTabsToHome();
        setActiveTab('tools');
        return;
      case 'nav_settings':
        handleCloseAllTabsToHome();
        setActiveTab('settings');
        return;
      case 'open_pdf':
        void handleOpenPdfFromDesktopOrPicker('viewer');
        return;
      case 'open_word_creator':
        setCreatorTemplateHtml(undefined);
        openWorkspaceInTab({ type: 'wordCreator' });
        return;
      case 'create_blank_pdf':
        void handleCreateBlankPdf({
          paperSize: settings.defaultPageSize,
          orientation: 'portrait',
          pageCount: 1,
          fileName: isBn ? 'নতুন_ডকুমেন্ট.pdf' : 'Untitled.pdf',
        });
        return;
      case 'save_active':
        if (workspace.type === 'editor') dispatchWorkspaceCommand('saveVersion');
        else if (workspace.type === 'viewer') dispatchWorkspaceCommand('saveCopy');
        else void handleExportVaultBackup();
        return;
      case 'print_active':
        if (workspace.type === 'viewer') dispatchWorkspaceCommand('print');
        else if (workspace.type === 'editor') dispatchWorkspaceCommand('saveCopy');
        else window.print();
        return;
      case 'export_backup_zip':
        void handleExportVaultBackup();
        return;

      // Viewer / Navigation / Zoom / Panels
      case 'viewer_hand':
        if (workspace.type === 'editor') dispatchWorkspaceCommand('setEditorTool', { tool: 'pan' });
        else ensureViewerAndDispatch('setViewerTool', { tool: 'hand' });
        return;
      case 'viewer_select_text':
        if (workspace.type === 'editor') {
          dispatchWorkspaceCommand('setEditorTool', { tool: 'editText' });
        } else {
          ensureViewerAndDispatch('setViewerTool', { tool: 'selectText' });
        }
        return;
      case 'copy_page_text':
        ensureViewerAndDispatch('copyPageText');
        return;
      case 'viewer_loupe':
        ensureViewerAndDispatch('setViewerTool', { tool: 'loupe' });
        return;
      case 'find_text':
        if (workspace.type === 'editor' || workspace.type === 'viewer') {
          dispatchWorkspaceCommand('search');
        } else {
          setShowCommandPalette(true);
        }
        return;
      case 'command_palette':
        setShowCommandPalette(true);
        return;
      case 'toggle_pages_panel':
        if (workspace.type === 'editor' || workspace.type === 'viewer') {
          dispatchWorkspaceCommand('toggleLeftRail');
        } else {
          warnNoPdf();
        }
        return;
      case 'open_info_panel':
        if (workspace.type === 'editor' || workspace.type === 'viewer') {
          dispatchWorkspaceCommand('openInfoTab');
        } else {
          warnNoPdf();
        }
        return;
      case 'open_outline_panel':
        ensureViewerAndDispatch('openOutlineTab');
        return;
      case 'open_layers_panel':
        if (workspace.type === 'editor' || workspace.type === 'viewer') {
          dispatchWorkspaceCommand('openLayersTab');
        } else {
          warnNoPdf();
        }
        return;
      case 'open_marks_panel':
        ensureViewerAndDispatch('openMarksTab');
        return;
      case 'open_review_panel':
        ensureViewerAndDispatch('openReviewTab');
        return;
      case 'view_continuous':
        ensureViewerAndDispatch('viewContinuous');
        return;
      case 'view_single':
        ensureViewerAndDispatch('viewSingle');
        return;
      case 'view_double':
        ensureViewerAndDispatch('viewDouble');
        return;
      case 'toggle_split_view':
        ensureViewerAndDispatch('toggleSplitView');
        return;
      case 'cycle_reading_mode':
        ensureViewerAndDispatch('cycleReadingMode');
        return;
      case 'open_reflow':
        ensureViewerAndDispatch('openReflow');
        return;
      case 'zoom_out':
        if (workspace.type === 'editor' || workspace.type === 'viewer') {
          dispatchWorkspaceCommand('zoomOut');
        }
        return;
      case 'zoom_in':
        if (workspace.type === 'editor' || workspace.type === 'viewer') {
          dispatchWorkspaceCommand('zoomIn');
        }
        return;
      case 'fit_page':
        if (workspace.type === 'editor' || workspace.type === 'viewer') {
          dispatchWorkspaceCommand('fitPage');
        }
        return;
      case 'fit_width':
        if (workspace.type === 'editor' || workspace.type === 'viewer') {
          dispatchWorkspaceCommand('fitWidth');
        }
        return;
      case 'toggle_fullscreen':
        if (workspace.type === 'viewer') dispatchWorkspaceCommand('toggleFullscreen');
        else if (document.fullscreenElement) void document.exitFullscreen?.();
        else void document.documentElement.requestFullscreen?.().catch(() => {});
        return;
      case 'toggle_rulers':
        if (workspace.type === 'editor' || workspace.type === 'viewer') {
          dispatchWorkspaceCommand('toggleRulers');
        } else {
          updateSettings({ showRulers: !settings.showRulers });
        }
        return;
      case 'toggle_grid':
        if (workspace.type === 'editor' || workspace.type === 'viewer') {
          dispatchWorkspaceCommand('toggleGrid');
        } else {
          updateSettings({ showGrid: !settings.showGrid });
        }
        return;
      case 'toggle_ortho':
        if (workspace.type === 'editor' || workspace.type === 'viewer') {
          dispatchWorkspaceCommand('toggleOrthoSnap');
        } else {
          updateSettings({ orthoSnap: !settings.orthoSnap });
        }
        return;
      case 'customize_ribbon':
        ensureViewerAndDispatch('openCustomizeRibbon');
        return;

      // Comment Tab Actions (Viewer markup or Editor annotation overlays)
      case 'comment_highlight':
        if (workspace.type === 'viewer') {
          dispatchWorkspaceCommand('setViewerTool', { tool: 'highlight' });
        } else {
          await ensureEditorAndDispatch('setEditorTool', { tool: 'highlight' });
        }
        return;
      case 'comment_underline':
        if (workspace.type === 'viewer') {
          dispatchWorkspaceCommand('setViewerTool', { tool: 'underline' });
        } else {
          await ensureEditorAndDispatch('setEditorTool', { tool: 'underline' });
        }
        return;
      case 'comment_strikeout':
        await ensureEditorAndDispatch('setEditorTool', { tool: 'strike' });
        return;
      case 'comment_note':
        if (workspace.type === 'viewer') {
          dispatchWorkspaceCommand('setViewerTool', { tool: 'note' });
        } else {
          await ensureEditorAndDispatch('setEditorTool', { tool: 'sticky' });
        }
        return;
      case 'comment_pen':
        if (workspace.type === 'viewer') {
          dispatchWorkspaceCommand('setViewerTool', { tool: 'ink' });
        } else {
          await ensureEditorAndDispatch('setEditorTool', { tool: 'draw' });
        }
        return;
      case 'comment_eraser':
        await ensureEditorAndDispatch('setEditorTool', { tool: 'eraser' });
        return;
      case 'comment_whiteout':
        await ensureEditorAndDispatch('setEditorTool', { tool: 'whiteout' });
        return;
      case 'comment_text':
        await ensureEditorAndDispatch('setEditorTool', { tool: 'addText' });
        return;
      case 'comment_rect':
      case 'edit_shape_rect':
        await ensureEditorAndDispatch('setEditorTool', { tool: 'rect' });
        return;
      case 'comment_circle':
      case 'edit_shape_circle':
        await ensureEditorAndDispatch('setEditorTool', { tool: 'circle' });
        return;
      case 'edit_shape_line':
        await ensureEditorAndDispatch('setEditorTool', { tool: 'line' });
        return;
      case 'comment_arrow':
      case 'edit_shape_arrow':
        await ensureEditorAndDispatch('setEditorTool', { tool: 'arrow' });
        return;
      case 'comment_stamp':
        await ensureEditorAndDispatch('setEditorTool', { tool: 'stamp' });
        return;

      // Edit Tab Actions
      case 'edit_select':
      case 'enter_edit_objects':
      case 'edit_objects_mode':
        await ensureEditorAndDispatch('setEditorTool', { tool: 'select' });
        return;
      case 'edit_multi_select':
        await ensureEditorAndDispatch('toggleMultiSelect');
        return;
      case 'enter_edit_text':
      case 'edit_text_mode':
        await ensureEditorAndDispatch('setEditorTool', { tool: 'editText' });
        return;
      case 'edit_add_text':
        await ensureEditorAndDispatch('setEditorTool', { tool: 'addText' });
        return;
      case 'enter_insert_image':
      case 'edit_insert_image':
        await ensureEditorAndDispatch('openImagePicker');
        return;
      case 'align_left':
        await ensureEditorAndDispatch('alignSelected', { align: 'left' });
        return;
      case 'align_center':
        await ensureEditorAndDispatch('alignSelected', { align: 'center' });
        return;
      case 'align_right':
        await ensureEditorAndDispatch('alignSelected', { align: 'right' });
        return;
      case 'align_top':
        await ensureEditorAndDispatch('alignSelected', { align: 'top' });
        return;
      case 'align_middle':
        await ensureEditorAndDispatch('alignSelected', { align: 'middle' });
        return;
      case 'align_bottom':
        await ensureEditorAndDispatch('alignSelected', { align: 'bottom' });
        return;
      case 'arrange_front':
        await ensureEditorAndDispatch('arrangeSelected', { arrange: 'front' });
        return;
      case 'arrange_back':
        await ensureEditorAndDispatch('arrangeSelected', { arrange: 'back' });
        return;
      case 'arrange_group':
        await ensureEditorAndDispatch('groupSelected');
        return;
      case 'arrange_ungroup':
        await ensureEditorAndDispatch('ungroupSelected');
        return;
      case 'edit_find_replace':
        await ensureEditorAndDispatch('findReplace');
        return;
      case 'edit_ocr_page':
        await ensureEditorAndDispatch('ocrCurrentPage');
        return;

      // Page Tab Actions
      case 'open_organizer': {
        if (activeDocForWorkspace) {
          const target = isExternalViewerActive
            ? await promoteExternalDocToVault(activeDocForWorkspace)
            : activeDocForWorkspace;
          openWorkspaceInTab({ type: 'organizer', docId: target.id }, target.name);
        } else {
          setPickSearch('');
          setPendingPickMode('organizer');
        }
        return;
      }
      case 'page_insert_blank':
        ensureViewerAndDispatch('insertBlankPage');
        return;
      case 'page_insert_pdf':
        ensureViewerAndDispatch('insertPdfPage');
        return;
      case 'page_insert_image':
        ensureViewerAndDispatch('insertImagePage');
        return;
      case 'page_delete':
        ensureViewerAndDispatch('deleteCurrentPage');
        return;
      case 'page_rotate_left':
        ensureViewerAndDispatch('rotateLeft');
        return;
      case 'page_rotate_right':
        ensureViewerAndDispatch('rotateRight');
        return;

      // Form Tab Actions
      case 'form_toggle_fill':
        ensureViewerAndDispatch('toggleFormFill');
        return;
      case 'form_open_list':
        ensureViewerAndDispatch('openFormList');
        return;
      case 'form_save_filled':
        ensureViewerAndDispatch('saveFilledForm');
        return;
      case 'form_add_text':
        await ensureEditorAndDispatch('setEditorTool', {
          tool: 'formField',
          formFieldType: 'text',
        });
        return;
      case 'form_add_check':
        await ensureEditorAndDispatch('setEditorTool', {
          tool: 'formField',
          formFieldType: 'checkbox',
        });
        return;
      case 'form_add_dropdown':
        await ensureEditorAndDispatch('setEditorTool', {
          tool: 'formField',
          formFieldType: 'dropdown',
        });
        return;
      case 'add_signature':
        await ensureEditorAndDispatch('openSignatureModal');
        return;

      // Project & Standalone Studios
      case 'open_ocr':
        openWorkspaceInTab({ type: 'ocr', docId: activeDocForWorkspace?.id });
        return;
      case 'open_compare':
        openWorkspaceInTab({ type: 'compare', docIdA: activeDocForWorkspace?.id });
        return;
      case 'open_scanner':
        openWorkspaceInTab({ type: 'scanner' });
        return;
      case 'open_batch':
        openWorkspaceInTab({
          type: 'toolRunner',
          toolId: 'batchPipeline',
          preselectedDocId: activeDocForWorkspace?.id,
        });
        return;
      case 'viewer_redact_area':
        ensureViewerAndDispatch('setViewerTool', { tool: 'redact' });
        return;

      // Settings Tab Actions
      case 'theme_dark':
        updateSettings({ theme: 'dark' });
        return;
      case 'theme_light':
        updateSettings({ theme: 'light' });
        return;
      case 'theme_auto':
        updateSettings({ theme: 'auto' });
        return;
      case 'toggle_language':
        updateSettings({ language: settings.language === 'bn' ? 'en' : 'bn' });
        return;
      case 'ui_auto':
        updateSettings({ uiMode: 'auto' });
        return;
      case 'ui_desktop':
        updateSettings({ uiMode: 'desktop' });
        return;
      case 'ui_tablet':
        updateSettings({ uiMode: 'tablet' });
        return;
      case 'ui_mobile':
        updateSettings({ uiMode: 'mobile' });
        return;
      case 'dock_left':
        updateSettings({ panelDockSide: 'left' });
        return;
      case 'dock_right':
        updateSettings({ panelDockSide: 'right' });
        return;
      case 'toggle_density':
        updateSettings({
          toolbarDensity: settings.toolbarDensity === 'compact' ? 'touch' : 'compact',
        });
        return;
      case 'toggle_palm':
        updateSettings({ stylusPalmRejection: !settings.stylusPalmRejection });
        return;

      // Help / Presets / CAD Measure
      case 'preset_reader':
        updateSettings({ viewerPreset: 'reader' });
        if (workspace.type === 'viewer') dispatchWorkspaceCommand('applyPreset', { preset: 'reader' });
        return;
      case 'preset_reviewer':
        updateSettings({ viewerPreset: 'reviewer' });
        if (workspace.type === 'viewer') dispatchWorkspaceCommand('applyPreset', { preset: 'reviewer' });
        return;
      case 'preset_engineer':
        updateSettings({ viewerPreset: 'cad' });
        if (workspace.type === 'viewer') dispatchWorkspaceCommand('applyPreset', { preset: 'cad' });
        return;
      case 'preset_forms':
        updateSettings({ viewerPreset: 'forms' });
        if (workspace.type === 'viewer') dispatchWorkspaceCommand('applyPreset', { preset: 'forms' });
        return;
      case 'measure_distance':
        ensureViewerAndDispatch('setViewerTool', { tool: 'measure_distance' });
        return;
      case 'measure_area':
        ensureViewerAndDispatch('setViewerTool', { tool: 'measure_area' });
        return;
      case 'measure_calibrate':
        ensureViewerAndDispatch('openMeasureCalibrate');
        return;
      case 'open_shortcuts':
        setShowShortcutsModal(true);
        return;
      case 'open_properties':
        setShowPropertiesModal(true);
        return;
      case 'open_about':
        setShowAboutModal(true);
        return;

      default:
        if (actionId.startsWith('tool_')) {
          const toolId = actionId.slice(5);
          openWorkspaceInTab({
            type: 'toolRunner',
            toolId,
            preselectedDocId: activeDocForWorkspace?.id,
          });
        }
        return;
    }
  };

  const recentEditableDocs = docs
    .filter((d) => !d.isTrashed && !d.isVaultLocked)
    .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
    .filter((d) =>
      pickSearch.trim() ? d.name.toLowerCase().includes(pickSearch.toLowerCase()) : true
    );

  const recentVaultDocs = docs
    .filter((d) => !d.isTrashed)
    .sort((a, b) => (b.lastOpenedAt || b.updatedAt) - (a.lastOpenedAt || a.updatedAt))
    .slice(0, 8);

  return (
    <UiModeProvider
      selectedUiMode={selectedUiMode}
      isDesktopApp={isDesktopApp}
      onChangeUiMode={(nextMode) => updateSettings({ uiMode: nextMode })}
    >
      <div
        onDragEnter={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          dragCounterRef.current += 1;
          setIsDragOverDropzone(true);
        }
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDragLeave={() => {
        dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
        if (dragCounterRef.current === 0) setIsDragOverDropzone(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragCounterRef.current = 0;
        setIsDragOverDropzone(false);
        const dropped = Array.from(e.dataTransfer?.files || []);
        if (dropped.length > 0) {
          void importFileList(dropped, 'viewer');
        }
      }}
      className="min-h-screen flex flex-col bg-[#F1F4F9] dark:bg-[#0D1118] text-slate-900 dark:text-slate-100 relative"
    >
      <OfflineIndicator />

      {/* Global Drag-and-Drop Overlay */}
      {isDragOverDropzone && (
        <div className="fixed inset-0 z-[95] bg-[#4F46E5]/20 backdrop-blur-xs border-4 border-dashed border-[#4F46E5] flex items-center justify-center pointer-events-none">
          <div className="px-6 py-4 rounded-2xl bg-white dark:bg-[#141A24] border border-slate-200 dark:border-[#242C3D] shadow-2xl text-center space-y-1.5">
            <FileUp className="w-8 h-8 text-[#4F46E5] mx-auto" />
            <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {settings.language === 'bn'
                ? 'পিডিএফ খুলতে এখানে ছেড়ে দিন'
                : 'Drop PDF File(s) Anywhere to Open'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {settings.language === 'bn'
                ? 'সরাসরি আপনার অফলাইন ভল্টে যুক্ত ও ওপেন হবে'
                : 'Imports cleanly into your offline Document Vault'}
            </p>
          </div>
        </div>
      )}

      {/* Windows Desktop 10-Tab Ribbon Shell (File, Home, View, Comment, Edit, Page, Form, Project, Setting, Help) */}
      <DesktopAcrobatChrome
        language={settings.language}
        theme={settings.theme}
        isDarkResolved={isDarkResolved}
        activeTab={activeTab}
        activeRibbonTab={activeRibbonTab}
        ribbonCollapsed={ribbonCollapsed}
        workspace={workspace}
        openTabs={openTabs}
        activeTabId={activeTabId}
        recentVaultDocs={recentVaultDocs}
        telemetry={workspaceTelemetry}
        settings={settings}
        isDesktopApp={isDesktopApp}
        onSelectTab={(tab) => setActiveTab(tab)}
        onSelectRibbonTab={setActiveRibbonTab}
        onToggleRibbonCollapsed={() => setRibbonCollapsed((v) => !v)}
        onSelectDocumentTab={handleSelectDocumentTab}
        onCloseDocumentTab={handleCloseDocumentTab}
        onCloseAllTabsToHome={handleCloseAllTabsToHome}
        onOpenPdfFile={() => void handleOpenPdfFromDesktopOrPicker('viewer')}
        onOpenRecentDiskFile={(fp) => void handleOpenRecentDiskFile(fp)}
        onCreateBlankPdf={() =>
          void handleCreateBlankPdf({
            paperSize: settings.defaultPageSize,
            orientation: 'portrait',
            pageCount: 1,
            fileName: settings.language === 'bn' ? 'নতুন_ডকুমেন্ট.pdf' : 'Untitled.pdf',
          })
        }
        onOpenWorkspace={(ws) => {
          setCreatorTemplateHtml(undefined);
          openWorkspaceInTab(ws);
        }}
        onPickDocForWorkspace={(mode) => {
          setPickSearch('');
          setPendingPickMode(mode);
        }}
        onExportBackupZip={() => void handleExportVaultBackup()}
        onToggleLanguage={() =>
          updateSettings({ language: settings.language === 'bn' ? 'en' : 'bn' })
        }
        onSetTheme={(nextTheme) => updateSettings({ theme: nextTheme })}
        onUpdateSettings={updateSettings}
        onExecuteAction={(actionId) => void handleExecuteRibbonAction(actionId)}
        onOpenShortcuts={() => setShowShortcutsModal(true)}
        onOpenAbout={() => setShowAboutModal(true)}
        onOpenProperties={() => setShowPropertiesModal(true)}
        onOpenCommandPalette={() => setShowCommandPalette(true)}
      />

      {/* Android & Tablet Touch 10-Tab Ribbon Chrome */}
      <AndroidRibbonChrome
        language={settings.language}
        theme={settings.theme}
        isDarkResolved={isDarkResolved}
        activeTab={activeTab}
        activeRibbonTab={activeRibbonTab}
        ribbonCollapsed={ribbonCollapsed}
        workspace={workspace}
        openTabs={openTabs}
        activeTabId={activeTabId}
        recentVaultDocs={recentVaultDocs}
        telemetry={workspaceTelemetry}
        settings={settings}
        onSelectTab={(tab) => setActiveTab(tab)}
        onSelectRibbonTab={setActiveRibbonTab}
        onToggleRibbonCollapsed={() => setRibbonCollapsed((v) => !v)}
        onSelectDocumentTab={handleSelectDocumentTab}
        onCloseAllTabsToHome={handleCloseAllTabsToHome}
        onOpenPdfFile={() => void handleOpenPdfFromDesktopOrPicker('viewer')}
        onCreateBlankPdf={() =>
          void handleCreateBlankPdf({
            paperSize: settings.defaultPageSize,
            orientation: 'portrait',
            pageCount: 1,
            fileName: settings.language === 'bn' ? 'নতুন_ডকুমেন্ট.pdf' : 'Untitled.pdf',
          })
        }
        onOpenWorkspace={(ws) => {
          setCreatorTemplateHtml(undefined);
          openWorkspaceInTab(ws);
        }}
        onExportBackupZip={() => void handleExportVaultBackup()}
        onToggleLanguage={() =>
          updateSettings({ language: settings.language === 'bn' ? 'en' : 'bn' })
        }
        onSetTheme={(nextTheme) => updateSettings({ theme: nextTheme })}
        onExecuteAction={(actionId) => void handleExecuteRibbonAction(actionId)}
        onOpenProperties={() => setShowPropertiesModal(true)}
        onOpenCommandPalette={() => setShowCommandPalette(true)}
      />

      {/* Dynamic Top Spacer matching active Windows / Android Ribbon height */}
      <div className="h-[var(--pm-desktop-top,0px)] shrink-0" />

      {/* Adaptive Shell Container (Left Touch Rail in Tablet Mode + Main Scrollable Viewport) */}
      <div className="flex-1 flex min-w-0">
        <TabletSideRail
          language={settings.language}
          activeTab={activeTab}
          onSelectTab={(tab) => setActiveTab(tab)}
        />

        <main
          className={`flex-1 min-w-0 w-full mx-auto ${
            resolvedUiMode === 'desktop'
              ? 'max-w-[1360px] px-6 pt-5 pb-12'
              : resolvedUiMode === 'tablet'
              ? 'max-w-5xl px-5 pt-5 pb-20 min-[560px]:pb-10'
              : 'max-w-xl px-4 pt-4 pb-24'
          }`}
        >
        {loadingVault ? (
          <div className="py-24 text-center text-sm text-slate-500 dark:text-slate-400">
            Loading Document Vault...
          </div>
        ) : (
          <>
            {activeTab === 'home' && (
              <HomeTab
                language={settings.language}
                docs={docs}
                backupDue={isBackupDue(settings, docs.length)}
                onBackupNow={() => handleExportVaultBackup()}
                onSnoozeBackup={() => updateSettings({ lastBackupAt: Date.now() })}
                onImportPdf={() => {
                  pendingImportTargetRef.current = 'viewer';
                  importInputRef.current?.click();
                }}
                onOpenWorkspace={(ws) => {
                  setCreatorTemplateHtml(undefined);
                  openWorkspaceInTab(ws);
                }}
                onPickDocForWorkspace={(mode) => {
                  setPickSearch('');
                  setPendingPickMode(mode);
                }}
                onNavigateFiles={(cat) => {
                  setFilesInitialCat(cat);
                  setActiveTab('files');
                }}
                onNavigateTools={() => setActiveTab('tools')}
              />
            )}

            {activeTab === 'files' && (
              <FilesTab
                language={settings.language}
                docs={docs}
                folders={folders}
                initialCategory={filesInitialCat}
                onImportPdf={() => {
                  pendingImportTargetRef.current = 'viewer';
                  importInputRef.current?.click();
                }}
                onOpenDoc={openDocumentInViewer}
                onEditDoc={(doc) => openWorkspaceInTab({ type: 'editor', docId: doc.id }, doc.name)}
                onUpdateDoc={upsertDoc}
                onSaveNewDoc={upsertDoc}
                onDuplicateDoc={handleDuplicateDoc}
                onDeleteForever={handleDeleteForever}
                onEmptyTrash={handleEmptyTrash}
                onCreateFolder={handleCreateFolder}
                onUpdateFolder={handleUpdateFolder}
                onDeleteFolder={handleDeleteFolder}
              />
            )}

            {activeTab === 'tools' && (
              <ToolsTab
                language={settings.language}
                docs={docs}
                onOpenWorkspace={(ws) => openWorkspaceInTab(ws)}
                onPickDocForWorkspace={(mode) => {
                  setPickSearch('');
                  setPendingPickMode(mode);
                }}
              />
            )}

            {activeTab === 'create' && (
              <CreateTab
                language={settings.language}
                docs={docs}
                defaultPageSize={settings.defaultPageSize}
                onCreateBlankPdf={handleCreateBlankPdf}
                onOpenWorkspace={(ws) => {
                  setCreatorTemplateHtml(undefined);
                  openWorkspaceInTab(ws);
                }}
                onStartFromTemplate={(html) => {
                  setCreatorTemplateHtml(html);
                  openWorkspaceInTab({ type: 'wordCreator' });
                }}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsTab
                settings={settings}
                docs={docs}
                folders={folders}
                onUpdateSettings={updateSettings}
                onEmptyTrash={handleEmptyTrash}
                onDeleteAllFiles={handleDeleteAllFiles}
                onPruneOldVersions={handlePruneOldVersions}
                onRestoreBackupDocs={handleRestoreBackupDocs}
              />
            )}
          </>
        )}
      </main>
      </div>

      {/* Quick Create / Import Floating Action Button (Mobile & Tablet thumb zone) */}
      {workspace.type === 'none' &&
        resolvedUiMode !== 'desktop' &&
        (activeTab === 'home' || activeTab === 'files' || activeTab === 'tools') && (
          <button
            type="button"
            onClick={() => setShowFabSheet(true)}
            aria-label="Quick create or import"
            className={`fixed right-4 z-30 w-13 h-13 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-lg shadow-blue-600/25 flex items-center justify-center active:scale-95 transition-transform ${
              resolvedUiMode === 'mobile' ? 'bottom-20' : 'bottom-20 min-[560px]:bottom-6'
            }`}
          >
            <Plus className="w-6 h-6 stroke-[2.2]" />
          </button>
        )}

      {/* Adaptive Bottom Tab Bar (Mobile Mode & narrow Tablet screens) */}
      <UniversalBottomNavBar
        language={settings.language}
        activeTab={activeTab}
        onSelectTab={(tab) => setActiveTab(tab)}
      />

      {/* Hidden File Picker for PDF Import */}
      <input
        ref={importInputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        onChange={handleImportPdfs}
        className="hidden"
      />

      {/* FAB Quick Action Bottom Sheet */}
      {showFabSheet && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setShowFabSheet(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#121929] border-t sm:border border-slate-200 dark:border-[#1E293B] p-5 shadow-2xl space-y-2"
          >
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-1 sm:hidden" />
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {settings.language === 'bn' ? 'দ্রুত শুরু করুন' : 'Quick Create or Import'}
              </h3>
              <button
                onClick={() => setShowFabSheet(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-slate-500 dark:text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <button
              onClick={() => {
                pendingImportTargetRef.current = 'viewer';
                importInputRef.current?.click();
              }}
              className="w-full min-h-[52px] px-4 rounded-2xl bg-slate-100 dark:bg-[#1A243B] flex items-center gap-3 text-sm font-semibold text-slate-900 dark:text-white"
            >
              <FileUp className="w-5 h-5 text-[#3B82F6]" />
              <span>{settings.language === 'bn' ? 'ডিভাইস থেকে পিডিএফ আনুন' : 'Import PDF from Device'}</span>
            </button>
            <button
              onClick={() => {
                setShowFabSheet(false);
                openWorkspaceInTab({ type: 'scanner' });
              }}
              className="w-full min-h-[52px] px-4 rounded-2xl bg-slate-100 dark:bg-[#1A243B] flex items-center gap-3 text-sm font-semibold text-slate-900 dark:text-white"
            >
              <Camera className="w-5 h-5 text-[#06B6D4]" />
              <span>{settings.language === 'bn' ? 'ক্যামেরা দিয়ে স্ক্যান করুন' : 'Scan Document with Camera'}</span>
            </button>
            <button
              onClick={() => {
                setShowFabSheet(false);
                setCreatorTemplateHtml(undefined);
                openWorkspaceInTab({ type: 'wordCreator' });
              }}
              className="w-full min-h-[52px] px-4 rounded-2xl bg-slate-100 dark:bg-[#1A243B] flex items-center gap-3 text-sm font-semibold text-slate-900 dark:text-white"
            >
              <FilePlus2 className="w-5 h-5 text-emerald-500" />
              <span>{settings.language === 'bn' ? 'নতুন ওয়ার্ড ডকুমেন্ট তৈরি' : 'Create Word-Style Document'}</span>
            </button>
            <button
              onClick={() => {
                setShowFabSheet(false);
                openWorkspaceInTab({ type: 'toolRunner', toolId: 'imagesToPdf' });
              }}
              className="w-full min-h-[52px] px-4 rounded-2xl bg-slate-100 dark:bg-[#1A243B] flex items-center gap-3 text-sm font-semibold text-slate-900 dark:text-white"
            >
              <ImageIcon className="w-5 h-5 text-indigo-400" />
              <span>{settings.language === 'bn' ? 'ছবি থেকে পিডিএফ তৈরি' : 'Convert Images to PDF'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Active Full-Screen Workspaces (Lazy-Loaded + Error Boundary Protected) */}
      {workspace.type !== 'none' && (
        <AppErrorBoundary
          language={settings.language}
          onResetWorkspace={() => {
            if (activeTabId) {
              handleCloseDocumentTab(activeTabId, true);
            } else {
              handleCloseAllTabsToHome();
            }
          }}
        >
          <Suspense
            fallback={
              <div className="fixed inset-x-0 bottom-[var(--pm-desktop-bottom,0px)] top-[var(--pm-desktop-top,0px)] z-50 flex flex-col items-center justify-center gap-3 bg-[#0A0F1A]/90 backdrop-blur-sm text-white">
                <Loader2 className="w-8 h-8 animate-spin text-[#3B82F6]" />
                <span className="text-xs font-semibold tracking-wide">
                  {settings.language === 'bn' ? 'ওয়ার্কস্পেস লোড হচ্ছে...' : 'Loading workspace...'}
                </span>
              </div>
            }
          >
          {workspace.type === 'viewer' && activeDocForWorkspace && (
            <PdfViewerView
              key={activeDocForWorkspace.id}
              doc={activeDocForWorkspace}
              allDocs={docs}
              language={settings.language}
              defaultViewMode={settings.defaultViewMode}
              panelDockSide={settings.panelDockSide}
              stylusPalmRejection={settings.stylusPalmRejection}
              toolbarDensity={settings.toolbarDensity}
              viewerPreset={settings.viewerPreset}
              pinnedViewerTools={settings.pinnedViewerTools}
              showRulersDefault={settings.showRulers}
              showGridDefault={settings.showGrid}
              orthoSnapDefault={settings.orthoSnap}
              onUpdateSettings={updateSettings}
              isExternalSession={isExternalViewerActive}
              onClose={() => {
                if (activeTabId) {
                  handleCloseDocumentTab(activeTabId);
                } else {
                  handleCloseAllTabsToHome();
                }
              }}
              onUpdateDoc={async (updated) => {
                if (isExternalViewerActive) {
                  setExternalDocsById((prev) => ({ ...prev, [updated.id]: updated }));
                } else {
                  await upsertDoc(updated);
                }
              }}
              onCreateExtractedDoc={async (newDoc) => {
                await upsertDoc(newDoc);
              }}
              onSaveExternalToVault={async (doc) => {
                const persisted = await promoteExternalDocToVault(doc);
                emitAppToast({
                  message:
                    settings.language === 'bn'
                      ? `অ্যাপ ভল্টে সেভ হয়েছে: ${persisted.name}`
                      : `Saved to App Vault: ${persisted.name}`,
                  variant: 'success',
                });
              }}
              onOpenFullApp={handleCloseAllTabsToHome}
              onOpenEditor={async () => {
                const target = isExternalViewerActive
                  ? await promoteExternalDocToVault(activeDocForWorkspace)
                  : activeDocForWorkspace;
                openWorkspaceInTab({ type: 'editor', docId: target.id }, target.name);
              }}
              onOpenOrganizer={async () => {
                const target = isExternalViewerActive
                  ? await promoteExternalDocToVault(activeDocForWorkspace)
                  : activeDocForWorkspace;
                openWorkspaceInTab({ type: 'organizer', docId: target.id }, target.name);
              }}
              onOpenUniversalWorkspace={async (targetWs) => {
                const target = isExternalViewerActive
                  ? await promoteExternalDocToVault(activeDocForWorkspace)
                  : activeDocForWorkspace;
                if (targetWs.type === 'toolRunner') {
                  openWorkspaceInTab({
                    type: 'toolRunner',
                    toolId: targetWs.toolId,
                    preselectedDocId: target.id,
                  });
                } else if (targetWs.type === 'ocr') {
                  openWorkspaceInTab({ type: 'ocr', docId: target.id });
                } else if (targetWs.type === 'compare') {
                  openWorkspaceInTab({ type: 'compare', docIdA: target.id });
                } else {
                  openWorkspaceInTab(targetWs);
                }
              }}
              onOpenAllTools={() => setShowCommandPalette(true)}
            />
          )}

          {workspace.type === 'editor' && activeDocForWorkspace && (
            <PdfEditorView
              key={activeDocForWorkspace.id}
              doc={activeDocForWorkspace}
              language={settings.language}
              stylusPalmRejectionDefault={settings.stylusPalmRejection}
              panelDockSide={settings.panelDockSide}
              showRulersDefault={settings.showRulers}
              showGridDefault={settings.showGrid}
              orthoSnapDefault={settings.orthoSnap}
              onUpdateSettings={updateSettings}
              onClose={() => {
                if (activeTabId) {
                  handleCloseDocumentTab(activeTabId);
                } else {
                  handleCloseAllTabsToHome();
                }
              }}
              onSaveNewVersion={upsertDoc}
              onSaveAsCopy={upsertDoc}
            />
          )}

          {workspace.type === 'organizer' && activeDocForWorkspace && (
            <PageOrganizerView
              key={activeDocForWorkspace.id}
              doc={activeDocForWorkspace}
              allDocs={docs}
              language={settings.language}
              onClose={() => {
                if (activeTabId) {
                  handleCloseDocumentTab(activeTabId);
                } else {
                  handleCloseAllTabsToHome();
                }
              }}
              onSaveDocument={upsertDoc}
              onCreateExtractedDoc={upsertDoc}
              onImportDoc={upsertDoc}
            />
          )}

          {workspace.type === 'scanner' && (
            <ScannerView
              language={settings.language}
              autoCropDefault={settings.scannerAutoCrop}
              defaultFilter={settings.scannerDefaultFilter}
              onClose={() => {
                if (activeTabId) {
                  handleCloseDocumentTab(activeTabId);
                } else {
                  handleCloseAllTabsToHome();
                }
              }}
              onSaveScannedPdf={async (newDoc, nextAction) => {
                await upsertDoc(newDoc);
                if (nextAction === true || nextAction === 'ocr') {
                  openWorkspaceInTab({ type: 'ocr', docId: newDoc.id });
                } else if (nextAction === 'editor') {
                  openWorkspaceInTab({ type: 'editor', docId: newDoc.id }, newDoc.name);
                } else {
                  openWorkspaceInTab({ type: 'viewer', docId: newDoc.id }, newDoc.name);
                }
              }}
              onOpenInWordCreator={(html) => {
                setCreatorTemplateHtml(html);
                openWorkspaceInTab({ type: 'wordCreator' });
              }}
            />
          )}

          {workspace.type === 'ocr' && (
            <OcrView
              language={settings.language}
              docs={docs}
              initialDocId={workspace.docId}
              onImportDoc={upsertDoc}
              onClose={() => {
                if (activeTabId) {
                  handleCloseDocumentTab(activeTabId);
                } else {
                  handleCloseAllTabsToHome();
                }
              }}
              onSaveSearchablePdf={upsertDoc}
              onOpenInWordCreator={(html) => {
                setCreatorTemplateHtml(html);
                openWorkspaceInTab({ type: 'wordCreator' });
              }}
            />
          )}

          {workspace.type === 'wordCreator' && (
            <WordCreatorView
              key={
                activeDocForWorkspace?.id ||
                (creatorTemplateHtml ? `tpl_${creatorTemplateHtml.length}` : 'new')
              }
              language={settings.language}
              defaultPageSize={settings.defaultPageSize}
              existingDoc={activeDocForWorkspace}
              initialHtml={creatorTemplateHtml}
              onClose={() => {
                if (activeTabId) {
                  handleCloseDocumentTab(activeTabId);
                } else {
                  handleCloseAllTabsToHome();
                }
              }}
              onSaveDocument={upsertDoc}
            />
          )}

          {workspace.type === 'compare' && (
            <CompareView
              language={settings.language}
              docs={docs}
              initialDocA={workspace.docIdA}
              initialDocB={workspace.docIdB}
              onImportDoc={upsertDoc}
              onClose={() => {
                if (activeTabId) {
                  handleCloseDocumentTab(activeTabId);
                } else {
                  handleCloseAllTabsToHome();
                }
              }}
            />
          )}

          {workspace.type === 'toolRunner' && workspace.toolId === 'batchPipeline' && (
            <BatchPipelineModal
              key={`batch_${workspace.preselectedDocId || ''}`}
              language={settings.language}
              docs={docs}
              preselectedDocId={workspace.preselectedDocId}
              onClose={() => {
                if (activeTabId) {
                  handleCloseDocumentTab(activeTabId, true);
                } else {
                  handleCloseAllTabsToHome();
                }
              }}
              onSaveResultDoc={upsertDoc}
            />
          )}

          {workspace.type === 'toolRunner' && workspace.toolId !== 'batchPipeline' && (
            <ToolRunnerModal
              key={`${workspace.toolId}_${workspace.preselectedDocId || ''}`}
              toolId={workspace.toolId}
              language={settings.language}
              docs={docs}
              preselectedDocId={workspace.preselectedDocId}
              onClose={() => {
                if (activeTabId) {
                  handleCloseDocumentTab(activeTabId, true);
                } else {
                  handleCloseAllTabsToHome();
                }
              }}
              onSaveResultDoc={upsertDoc}
              onUpdateExistingDoc={upsertDoc}
              onOpenResultDoc={(doc, target) =>
                openWorkspaceInTab({ type: target, docId: doc.id }, doc.name)
              }
            />
          )}
        </Suspense>
        </AppErrorBoundary>
      )}

      {/* Document Picker Modal for Edit PDF / Sign / Organize Pages */}
      {pendingPickMode && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm"
          onClick={() => setPendingPickMode(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[86vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#121929] border-t sm:border border-slate-200 dark:border-[#1E293B] shadow-2xl overflow-hidden"
          >
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3 sm:hidden" />

            <div className="px-5 pt-4 pb-3 border-b border-slate-200 dark:border-[#1E293B] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#2563EB]/15 text-[#3B82F6] flex items-center justify-center shrink-0">
                  <Edit3 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white truncate">
                    {pendingPickMode === 'editor'
                      ? settings.language === 'bn'
                        ? 'এডিট করার জন্য ফাইল বাছুন'
                        : 'Choose PDF to Edit'
                      : settings.language === 'bn'
                      ? 'পৃষ্ঠা সাজাতে ফাইল বাছুন'
                      : 'Choose PDF to Organize'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {settings.language === 'bn'
                      ? 'লোকাল স্টোরেজ বা রিসেন্ট ডকুমেন্ট থেকে বেছে নিন'
                      : 'Pick from device local storage or recent documents'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setPendingPickMode(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1A243B]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto flex-1">
              {/* Primary Device Local Storage Picker */}
              <button
                onClick={() => {
                  pendingImportTargetRef.current = pendingPickMode;
                  setPendingPickMode(null);
                  importInputRef.current?.click();
                }}
                className="w-full min-h-[52px] px-4 rounded-2xl bg-gradient-to-r from-[#3B82F6] to-[#06B6D4] text-white font-semibold text-sm flex items-center justify-center gap-2.5 shadow-lg shadow-blue-500/25 active:scale-[0.99] transition-transform"
              >
                <FolderOpen className="w-5 h-5 shrink-0" />
                <span>
                  {settings.language === 'bn'
                    ? 'ডিভাইস স্টোরেজ থেকে পিডিএফ ওপেন করুন'
                    : 'Open PDF from Device Storage'}
                </span>
              </button>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  value={pickSearch}
                  onChange={(e) => setPickSearch(e.target.value)}
                  placeholder={
                    settings.language === 'bn'
                      ? 'রিসেন্ট ডকুমেন্ট খুঁজুন...'
                      : 'Search recent documents...'
                  }
                  className="w-full min-h-[42px] pl-10 pr-9 rounded-xl bg-slate-100 dark:bg-[#0D1322] border border-slate-200 dark:border-[#1E293B] text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#3B82F6]"
                />
                {pickSearch && (
                  <button
                    type="button"
                    onClick={() => setPickSearch('')}
                    aria-label={settings.language === 'bn' ? 'সার্চ মুছুন' : 'Clear search'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {settings.language === 'bn' ? 'সাম্প্রতিক ডকুমেন্ট' : 'Recent Documents'}
                </span>
                <span className="text-[11px] font-semibold text-slate-400">
                  {recentEditableDocs.length}
                </span>
              </div>

              {recentEditableDocs.length === 0 ? (
                <div className="py-8 text-center rounded-2xl border border-dashed border-slate-200 dark:border-[#1E293B] space-y-2">
                  <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {settings.language === 'bn'
                      ? 'কোনো রিসেন্ট পিডিএফ পাওয়া যায়নি'
                      : 'No matching recent PDFs found'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {recentEditableDocs.map((d) => (
                    <button
                      key={d.id}
                      onClick={() => {
                        const mode = pendingPickMode;
                        setPendingPickMode(null);
                        openWorkspaceInTab({ type: mode, docId: d.id }, d.name);
                      }}
                      className="w-full p-2.5 rounded-2xl bg-slate-50 dark:bg-[#161F33] hover:bg-slate-100 dark:hover:bg-[#1B263F] border border-slate-200 dark:border-[#1E293B] flex items-center gap-3 text-left transition-colors active:scale-[0.99]"
                    >
                      <div className="w-11 h-14 rounded-xl bg-white dark:bg-[#0D1322] border border-slate-200 dark:border-[#1E293B] overflow-hidden shrink-0 flex items-center justify-center">
                        {d.thumbnailDataUrl ? (
                          <img
                            src={d.thumbnailDataUrl}
                            alt={d.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <FileText className="w-5 h-5 text-[#3B82F6]" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {d.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {d.pageCount}p · {formatBytes(d.sizeBytes)} ·{' '}
                          {formatRelativeTime(d.lastOpenedAt, settings.language)}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Feedback Toast */}
      {appToast && (
        <div className="fixed bottom-24 sm:bottom-9 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-2rem)] max-w-md px-4 py-3 rounded-2xl bg-[#121929]/95 text-white border border-white/15 shadow-2xl backdrop-blur-md flex items-center gap-3">
          {appToast.variant === 'error' ? (
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
          ) : appToast.variant === 'info' ? (
            <Info className="w-5 h-5 text-cyan-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          )}
          <span className="text-xs font-semibold flex-1 leading-snug break-words">
            {appToast.message}
          </span>
          {appToast.shareFile && (
            <button
              onClick={() => {
                const sf = appToast.shareFile!;
                void shareBufferNativeOrWeb(sf.buf, sf.filename, sf.mime);
              }}
              className="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold flex items-center gap-1 shrink-0"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{settings.language === 'bn' ? 'শেয়ার' : 'Share'}</span>
            </button>
          )}
          <button
            onClick={() => setAppToast(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded-lg hover:bg-white/10 text-slate-300 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Adobe Acrobat 24px Bottom Desktop Status Bar */}
      <DesktopAcrobatStatusBar
        language={settings.language}
        isDesktopApp={isDesktopApp}
        appVersion={desktopBridge?.appVersion || '1.0.0'}
        workspace={workspace}
        telemetry={workspaceTelemetry}
        docCount={docs.filter((d) => !d.isTrashed).length}
        onOpenProperties={() => setShowPropertiesModal(true)}
        onOpenCommandPalette={() => setShowCommandPalette(true)}
      />

      {/* Desktop Shortcuts, About, Document Properties & Command Palette Modals */}
      <DesktopShortcutsModal
        open={showShortcutsModal}
        language={settings.language}
        isDesktop={isDesktopApp}
        onClose={() => setShowShortcutsModal(false)}
      />
      <DesktopAboutModal
        open={showAboutModal}
        language={settings.language}
        appVersion={desktopBridge?.appVersion || '1.0.0'}
        onClose={() => setShowAboutModal(false)}
      />
      <DesktopDocumentPropertiesModal
        open={showPropertiesModal}
        language={settings.language}
        doc={activeDocForWorkspace}
        diskPath={activeDocForWorkspace ? diskPathsByDocId[activeDocForWorkspace.id] : undefined}
        pageWidthPt={workspaceTelemetry?.pageWidthPt}
        pageHeightPt={workspaceTelemetry?.pageHeightPt}
        onClose={() => setShowPropertiesModal(false)}
      />
      <DesktopCommandPaletteModal
        open={showCommandPalette}
        language={settings.language}
        docs={docs}
        onClose={() => setShowCommandPalette(false)}
        onOpenWorkspace={(ws) => openWorkspaceInTab(ws)}
        onOpenPdfFile={() => void handleOpenPdfFromDesktopOrPicker('viewer')}
        onPickDocForWorkspace={(mode) => {
          setPickSearch('');
          setPendingPickMode(mode);
        }}
      />
      {/* Unsaved Tab Close Confirmation Dialog */}
      {pendingCloseTabId && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setPendingCloseTabId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-5 shadow-2xl space-y-4"
          >
            <div className="space-y-1.5">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {settings.language === 'bn' ? 'অসংরক্ষিত পরিবর্তন রয়েছে' : 'Unsaved Changes'}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {settings.language === 'bn'
                  ? 'এই ট্যাবে অসংরক্ষিত পরিবর্তন রয়েছে। সেভ না করেই ট্যাবটি বন্ধ করতে চান?'
                  : 'This document tab has unsaved changes. Close it without saving?'}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingCloseTabId(null)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                {settings.language === 'bn' ? 'ফিরে যান' : 'Keep Editing'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const idToClose = pendingCloseTabId;
                  setPendingCloseTabId(null);
                  if (idToClose) handleCloseDocumentTab(idToClose, true);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
              >
                {settings.language === 'bn' ? 'পরিবর্তন বাদ দিয়ে বন্ধ করুন' : 'Discard & Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </UiModeProvider>
  );
}
