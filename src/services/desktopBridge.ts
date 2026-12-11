import type { MeasurementUnit } from '../types';

export interface DesktopWindowState {
  isMaximized: boolean;
  isFullscreen: boolean;
}

export interface DesktopRecentFile {
  path: string;
  name: string;
  openedAt: number;
}

export interface DesktopTabItem {
  id: string;
  title: string;
  docId?: string;
  workspaceType:
    | 'viewer'
    | 'editor'
    | 'organizer'
    | 'scanner'
    | 'ocr'
    | 'wordCreator'
    | 'compare'
    | 'toolRunner';
  toolId?: string;
  dirty?: boolean;
  filePath?: string;
}

export interface ActiveWorkspaceTelemetry {
  currentPage: number;
  pageCount: number;
  scale: number;
  viewMode: 'continuous' | 'single' | 'double';
  readingMode: 'normal' | 'sepia' | 'night';
  pageWidthPt?: number;
  pageHeightPt?: number;
  fileSizeBytes?: number;
  hasUnsavedChanges?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  activeTool?: string;
  selectionCount?: number;
  leftRailOpen?: boolean;
  rightPaneOpen?: boolean;
  splitViewEnabled?: boolean;
  formFillMode?: boolean;
  formFieldCount?: number;
  textSelectEnabled?: boolean;
  showRulers?: boolean;
  showGrid?: boolean;
  orthoSnap?: boolean;
  cadScaleLabel?: string;
  ocgTotalCount?: number;
  ocgHiddenCount?: number;
  signatureStatus?: 'valid' | 'tampered' | 'unsigned';
  cursorUnitPos?: { x: number; y: number; unit: MeasurementUnit } | null;
  activePreset?: 'reader' | 'reviewer' | 'cad' | 'forms';
}

export type DesktopShellAction =
  | 'reload'
  | 'forceReload'
  | 'toggleFullscreen'
  | 'toggleDevTools'
  | 'quit';

export interface DesktopHtmlToPdfOptions {
  pageSize?: 'A4' | 'Letter';
  landscape?: boolean;
  marginInches?: number;
  preferCSSPageSize?: boolean;
}

export interface DesktopPdfBridge {
  isDesktop?: boolean;
  platform?: string;
  appVersion?: string;
  consumePendingPdf?: () => Promise<{ name: string; filePath?: string; bytes: unknown } | null>;
  saveFile?: (
    name: string,
    data: Uint8Array
  ) => Promise<{ saved?: boolean; canceled?: boolean; filePath?: string; error?: string }>;
  printHtmlToPdf?: (
    html: string,
    options?: DesktopHtmlToPdfOptions
  ) => Promise<{ ok: boolean; bytes?: unknown; error?: string }>;
  setLanguage?: (lang: 'en' | 'bn') => Promise<{ ok: boolean }>;
  setThemeBackground?: (isDark: boolean) => Promise<{ ok: boolean }>;
  windowMinimize?: () => Promise<{ ok: boolean }>;
  windowToggleMaximize?: () => Promise<{ isMaximized: boolean }>;
  windowClose?: () => Promise<{ ok: boolean }>;
  getWindowState?: () => Promise<DesktopWindowState>;
  openPdfDialog?: () => Promise<{
    canceled: boolean;
    name?: string;
    filePath?: string;
    bytes?: unknown;
  }>;
  getRecentFiles?: () => Promise<DesktopRecentFile[]>;
  openRecentFile?: (
    filePath: string
  ) => Promise<{ ok: boolean; name?: string; filePath?: string; bytes?: unknown }>;
  clearRecentFiles?: () => Promise<{ ok: boolean }>;
  invokeShellAction?: (action: DesktopShellAction) => Promise<{ ok: boolean }>;
  onWindowStateChange?: (cb: (state: DesktopWindowState) => void) => () => void;
  onOpenExternalPdf?: (
    cb: (payload: { name: string; filePath?: string; bytes: unknown }) => void
  ) => () => void;
  onDesktopAction?: (cb: (action: string) => void) => () => void;
}

export type WorkspaceCommandType =
  | 'zoomIn'
  | 'zoomOut'
  | 'fitWidth'
  | 'fitPage'
  | 'setScale'
  | 'jumpPage'
  | 'print'
  | 'search'
  | 'findReplace'
  | 'rotate'
  | 'rotateLeft'
  | 'rotateRight'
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
  | 'toggleSplitView'
  | 'copyPageText'
  | 'openReflow'
  | 'toggleBookmark'
  | 'toggleLeftRail'
  | 'toggleRightRail'
  | 'openInfoTab'
  | 'openOutlineTab'
  | 'openMarksTab'
  | 'openProperties'
  | 'toggleFullscreen'
  | 'toggleRulers'
  | 'toggleGrid'
  | 'toggleOrthoSnap'
  | 'openMeasureCalibrate'
  | 'openLayersTab'
  | 'openReviewTab'
  | 'openCustomizeRibbon'
  | 'setViewerTool'
  | 'setEditorTool'
  | 'toggleMultiSelect'
  | 'selectAllOnPage'
  | 'alignSelected'
  | 'arrangeSelected'
  | 'groupSelected'
  | 'ungroupSelected'
  | 'insertBlankPage'
  | 'insertPdfPage'
  | 'insertImagePage'
  | 'deleteCurrentPage'
  | 'extractCurrentPage'
  | 'toggleFormFill'
  | 'openFormList'
  | 'saveFilledForm'
  | 'flattenForm'
  | 'openWatermark'
  | 'openHeaderFooter'
  | 'openBates'
  | 'openPageSetup'
  | 'openSignatureModal'
  | 'openImagePicker'
  | 'ocrCurrentPage'
  | 'applyPreset'
  | 'prevPage'
  | 'nextPage';

export interface WorkspaceCommandPayload {
  scale?: number;
  page?: number;
  pageNumber?: number;
  tool?: string;
  align?: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
  arrange?: 'front' | 'back' | 'forward' | 'backward';
  preset?: 'reader' | 'reviewer' | 'cad' | 'forms';
  formFieldType?: 'text' | 'checkbox' | 'dropdown';
}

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

export function dispatchWorkspaceCommand(
  command: WorkspaceCommandType,
  payload?: WorkspaceCommandPayload
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('pm-workspace-command', { detail: { command, payload } })
  );
}

export function emitWorkspaceTelemetry(telemetry: ActiveWorkspaceTelemetry): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('pm-workspace-telemetry', { detail: telemetry }));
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

export async function renderHtmlToVectorPdf(
  html: string,
  options?: DesktopHtmlToPdfOptions
): Promise<ArrayBuffer | null> {
  const bridge = getDesktopBridge();
  if (!bridge?.printHtmlToPdf) return null;
  try {
    const res = await bridge.printHtmlToPdf(html, options);
    if (!res?.ok || !res.bytes) return null;
    return toArrayBufferFromDesktopBytes(res.bytes);
  } catch {
    return null;
  }
}
