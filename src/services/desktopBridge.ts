export interface DesktopWindowState {
  isMaximized: boolean;
  isFullscreen: boolean;
}

export type DesktopShellAction =
  | 'reload'
  | 'forceReload'
  | 'toggleFullscreen'
  | 'toggleDevTools'
  | 'quit';

export interface DesktopPdfBridge {
  isDesktop?: boolean;
  platform?: string;
  appVersion?: string;
  consumePendingPdf?: () => Promise<{ name: string; bytes: unknown } | null>;
  saveFile?: (
    name: string,
    data: Uint8Array
  ) => Promise<{ saved?: boolean; canceled?: boolean; filePath?: string }>;
  setLanguage?: (lang: 'en' | 'bn') => Promise<{ ok: boolean }>;
  setThemeBackground?: (isDark: boolean) => Promise<{ ok: boolean }>;
  windowMinimize?: () => Promise<{ ok: boolean }>;
  windowToggleMaximize?: () => Promise<{ isMaximized: boolean }>;
  windowClose?: () => Promise<{ ok: boolean }>;
  getWindowState?: () => Promise<DesktopWindowState>;
  openPdfDialog?: () => Promise<{ canceled: boolean; name?: string; bytes?: unknown }>;
  invokeShellAction?: (action: DesktopShellAction) => Promise<{ ok: boolean }>;
  onWindowStateChange?: (cb: (state: DesktopWindowState) => void) => () => void;
  onOpenExternalPdf?: (
    cb: (payload: { name: string; bytes: unknown }) => void
  ) => () => void;
  onDesktopAction?: (cb: (action: string) => void) => () => void;
}

export type WorkspaceCommandType =
  | 'zoomIn'
  | 'zoomOut'
  | 'fitWidth'
  | 'fitPage'
  | 'print'
  | 'search'
  | 'rotate'
  | 'crop'
  | 'share'
  | 'saveCopy'
  | 'saveVersion'
  | 'undo'
  | 'redo'
  | 'viewContinuous'
  | 'viewSingle'
  | 'viewDouble'
  | 'cycleReadingMode'
  | 'toggleBookmarks'
  | 'toggleFullscreen';

export function getDesktopBridge(): DesktopPdfBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { desktopPdfBridge?: DesktopPdfBridge }).desktopPdfBridge;
}

export function isElectronDesktop(): boolean {
  const bridge = getDesktopBridge();
  return Boolean(
    bridge?.isDesktop ||
      bridge?.windowClose ||
      (typeof navigator !== 'undefined' && /Electron\//i.test(navigator.userAgent))
  );
}

export function dispatchWorkspaceCommand(command: WorkspaceCommandType): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('pm-workspace-command', { detail: { command } }));
}

export function toArrayBufferFromDesktopBytes(raw: unknown): ArrayBuffer | null {
  if (!raw) return null;
  if (raw instanceof ArrayBuffer) {
    const copy = new Uint8Array(raw.byteLength);
    copy.set(new Uint8Array(raw));
    return copy.buffer;
  }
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
}
