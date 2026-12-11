import JSZip from 'jszip';
import type {
  ActiveWorkspace,
  AppSettings,
  DocumentRecord,
  FolderRecord,
  NavTab,
  SavedSignature,
} from '../types';
import type { DesktopTabItem } from './desktopBridge';
import { decryptVaultBytes, encryptVaultBytes } from './pdfEngine';
import type { ParsedVaultBackup } from './storageService';
import { saveBufferToDeviceStorage } from './deviceFileActions';

const SESSION_SNAPSHOT_KEY = 'pm_universal_session_v1';
const BROADCAST_CHANNEL_NAME = 'pm_vault_continuity_v1';

export interface SessionSnapshot {
  activeTab: NavTab;
  workspace: ActiveWorkspace;
  openTabs: Array<Pick<DesktopTabItem, 'id' | 'title' | 'docId' | 'workspaceType' | 'toolId'>>;
  activeTabId: string | null;
  savedAt: number;
}

export function saveSessionSnapshot(snapshot: SessionSnapshot): void {
  try {
    // Only persist Vault-backed tabs (skip transient ext_* memory buffers and toolRunners with stale state)
    const cleanTabs = snapshot.openTabs.filter(
      (t) => !t.docId || !t.docId.startsWith('ext_')
    );
    const activeDocId =
      'docId' in snapshot.workspace ? snapshot.workspace.docId : undefined;
    const safeWorkspace: ActiveWorkspace =
      activeDocId && activeDocId.startsWith('ext_')
        ? { type: 'none' }
        : snapshot.workspace;
    const safeActiveTabId =
      snapshot.activeTabId && cleanTabs.some((t) => t.id === snapshot.activeTabId)
        ? snapshot.activeTabId
        : null;

    localStorage.setItem(
      SESSION_SNAPSHOT_KEY,
      JSON.stringify({
        activeTab: snapshot.activeTab,
        workspace: safeWorkspace,
        openTabs: cleanTabs,
        activeTabId: safeActiveTabId,
        savedAt: Date.now(),
      })
    );
  } catch {
    // Ignore storage quota or private-browsing write restriction
  }
}

export function loadSessionSnapshot(): SessionSnapshot | null {
  try {
    const raw = localStorage.getItem(SESSION_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionSnapshot;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearSessionSnapshot(): void {
  try {
    localStorage.removeItem(SESSION_SNAPSHOT_KEY);
  } catch {
    // Ignore
  }
}

export type ContinuityBroadcastEvent =
  | { type: 'vault-updated'; docId?: string; senderId: string; timestamp: number }
  | { type: 'settings-updated'; settings: Partial<AppSettings>; senderId: string; timestamp: number }
  | { type: 'folders-updated'; senderId: string; timestamp: number };

const TAB_SENDER_ID = `tab_${Math.random().toString(36).slice(2, 10)}_${Date.now()}`;

let sharedChannel: BroadcastChannel | null = null;

function getContinuityChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

export function publishContinuityEvent(
  event:
    | { type: 'vault-updated'; docId?: string }
    | { type: 'settings-updated'; settings: Partial<AppSettings> }
    | { type: 'folders-updated' }
): void {
  const ch = getContinuityChannel();
  if (!ch) return;
  try {
    ch.postMessage({
      ...event,
      senderId: TAB_SENDER_ID,
      timestamp: Date.now(),
    } satisfies ContinuityBroadcastEvent);
  } catch {
    // Ignore detached channel errors
  }
}

export function subscribeContinuityEvents(
  handler: (event: ContinuityBroadcastEvent) => void
): () => void {
  const ch = getContinuityChannel();
  if (!ch) return () => {};
  const listener = (msg: MessageEvent<ContinuityBroadcastEvent>) => {
    const payload = msg.data;
    if (!payload || payload.senderId === TAB_SENDER_ID) return;
    handler(payload);
  };
  ch.addEventListener('message', listener);
  return () => {
    ch.removeEventListener('message', listener);
  };
}

/**
 * Exports a portable cross-device sync bundle (.pmbundle or encrypted .pmbundle)
 * containing Vault documents, reading progress, bookmarks, measurements, folders,
 * and saved signatures — usable 100% offline or across AirDrop/Drive/USB/LAN.
 */
export async function exportPortableSyncBundle(
  docs: DocumentRecord[],
  folders: FolderRecord[],
  signatures: SavedSignature[],
  settings: AppSettings,
  passphrase?: string,
  options?: { skipDeviceSave?: boolean }
): Promise<{
  filename: string;
  encrypted: boolean;
  docCount: number;
  sizeBytes: number;
  bundleBuffer: ArrayBuffer;
}> {
  const zip = new JSZip();
  const manifestDocs = docs.map((d) => {
    const mainPath = `pdfs/${d.id}.pdf`;
    zip.file(mainPath, d.pdfBytes.slice(0));
    let basePdfPath: string | undefined;
    if (d.basePdfBytes) {
      basePdfPath = `pdfs/${d.id}_base.pdf`;
      zip.file(basePdfPath, d.basePdfBytes.slice(0));
    }
    return {
      ...d,
      pdfBytes: undefined,
      basePdfBytes: undefined,
      versions: [],
      pdfPath: mainPath,
      basePdfPath,
    };
  });

  zip.file(
    'sync-manifest.json',
    JSON.stringify({
      app: 'PDF MASTER',
      format: 'pm-sync-bundle-v1',
      exportedAt: Date.now(),
      settings,
      folders,
      signatures,
      documents: manifestDocs,
    })
  );

  const rawZip = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
  const trimmedPass = passphrase?.trim();
  const dateTag = new Date().toISOString().slice(0, 10);

  if (trimmedPass) {
    const { encrypted, saltB64, ivB64 } = await encryptVaultBytes(rawZip, trimmedPass);
    const envelope = new Uint8Array(encrypted.byteLength);
    envelope.set(new Uint8Array(encrypted));
    const outerZip = new JSZip();
    outerZip.file(
      'envelope.json',
      JSON.stringify({
        format: 'pm-encrypted-sync-v1',
        alg: 'AES-GCM-256-PBKDF2',
        saltB64,
        ivB64,
      })
    );
    outerZip.file('payload.enc', envelope.buffer);
    const encBuf = await outerZip.generateAsync({ type: 'arraybuffer' });
    const filename = `PDF-Master-Sync-${dateTag}.pmbundle`;
    if (!options?.skipDeviceSave) {
      await saveBufferToDeviceStorage(encBuf, filename, 'application/octet-stream');
    }
    return {
      filename,
      encrypted: true,
      docCount: docs.length,
      sizeBytes: encBuf.byteLength,
      bundleBuffer: encBuf,
    };
  }

  const filename = `PDF-Master-Sync-${dateTag}.pmbundle`;
  if (!options?.skipDeviceSave) {
    await saveBufferToDeviceStorage(rawZip, filename, 'application/zip');
  }
  return {
    filename,
    encrypted: false,
    docCount: docs.length,
    sizeBytes: rawZip.byteLength,
    bundleBuffer: rawZip,
  };
}

export async function isEncryptedSyncBundle(buf: ArrayBuffer): Promise<boolean> {
  try {
    const zip = await JSZip.loadAsync(buf);
    return Boolean(zip.file('envelope.json') && zip.file('payload.enc'));
  } catch {
    return false;
  }
}

export async function importPortableSyncBundle(
  buf: ArrayBuffer,
  passphrase?: string
): Promise<ParsedVaultBackup & { settings?: Partial<AppSettings> }> {
  let innerZipBuf = buf;
  const outer = await JSZip.loadAsync(buf);
  const envFile = outer.file('envelope.json');
  const encPayload = outer.file('payload.enc');

  if (envFile && encPayload) {
    const trimmedPass = passphrase?.trim();
    if (!trimmedPass) {
      throw new Error('This sync bundle is encrypted. Enter the bundle passphrase to unlock.');
    }
    const env = JSON.parse(await envFile.async('string')) as {
      saltB64: string;
      ivB64: string;
    };
    const encBuf = await encPayload.async('arraybuffer');
    try {
      innerZipBuf = await decryptVaultBytes(encBuf, trimmedPass, env.saltB64, env.ivB64);
    } catch {
      throw new Error('Incorrect passphrase for encrypted sync bundle.');
    }
  }

  const zip = await JSZip.loadAsync(innerZipBuf);
  const manifestFile = zip.file('sync-manifest.json') || zip.file('manifest.json');
  if (!manifestFile) {
    throw new Error('Invalid sync bundle: missing manifest.');
  }

  const parsed = JSON.parse(await manifestFile.async('string')) as {
    documents?: Array<Record<string, unknown>>;
    folders?: FolderRecord[];
    signatures?: SavedSignature[];
    settings?: Partial<AppSettings>;
  };

  const restoredDocs: DocumentRecord[] = [];
  for (const raw of parsed.documents || []) {
    const pdfPath = typeof raw.pdfPath === 'string' ? raw.pdfPath : '';
    const entry = pdfPath ? zip.file(pdfPath) : null;
    if (!entry) continue;
    const mainBuf = await entry.async('arraybuffer');
    const basePdfPath = typeof raw.basePdfPath === 'string' ? raw.basePdfPath : '';
    const baseEntry = basePdfPath ? zip.file(basePdfPath) : null;
    const baseBuf = baseEntry ? await baseEntry.async('arraybuffer') : undefined;
    const { pdfPath: _o1, basePdfPath: _o2, ...meta } = raw;
    const docRecord = meta as unknown as DocumentRecord;
    restoredDocs.push({
      ...docRecord,
      pdfBytes: mainBuf,
      basePdfBytes: baseBuf,
      versions: [
        {
          id: `ver_sync_${Date.now()}`,
          timestamp: Date.now(),
          note: 'Synced via Portable Bundle',
          sizeBytes: mainBuf.byteLength,
          pdfBytes: mainBuf.slice(0),
          editorState: docRecord.editorState,
        },
      ],
    });
  }

  return {
    documents: restoredDocs,
    folders: Array.isArray(parsed.folders) ? parsed.folders : [],
    signatures: Array.isArray(parsed.signatures) ? parsed.signatures : [],
    settings: parsed.settings,
  };
}
