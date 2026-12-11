import JSZip from 'jszip';
import type {
  AppSettings,
  DocumentRecord,
  FolderRecord,
  PdfEditorState,
  SavedSignature,
} from '../types';
import {
  cloneBuffer,
  createStarterSamplePdfs,
  renderPageThumbnail,
} from './pdfEngine';
import {
  saveBufferToDeviceStorage,
  syncFileToNativeDocuments,
} from './deviceFileActions';

const DB_NAME = 'pdf_master_vault_db';
const DB_VERSION = 1;
const STORE_DOCS = 'documents';
const STORE_FOLDERS = 'folders';
const STORE_SIGNATURES = 'signatures';
const SETTINGS_KEY = 'pdf_master_settings_v1';
const SEEDED_FLAG = 'pdf_master_seeded_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'en',
  theme: 'dark',
  uiMode: 'auto',
  defaultViewMode: 'continuous',
  defaultPageSize: 'A4',
  defaultFont: 'DM Sans',
  scannerAutoCrop: true,
  scannerDefaultFilter: 'docPro',
  exportQuality: 'high',
  localOnlyMode: false,
  autoBackupIntervalDays: 7,
  panelDockSide: 'left',
  stylusPalmRejection: false,
  restoreLastSession: true,
  toolbarDensity: 'compact',
  viewerPreset: 'reader',
  pinnedViewerTools: ['markup', 'measure', 'loupe', 'split', 'reflow', 'print', 'edit'],
  showRulers: false,
  showGrid: false,
  orthoSnap: false,
};

const FIRST_SEEN_KEY = 'pdf_master_first_seen_v1';

export function loadSettings(): AppSettings {
  try {
    if (!localStorage.getItem(FIRST_SEEN_KEY)) {
      localStorage.setItem(FIRST_SEEN_KEY, String(Date.now()));
    }
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-browsing localStorage write restrictions
  }
}

export function isBackupDue(settings: AppSettings, docsCount: number): boolean {
  const intervalDays = settings.autoBackupIntervalDays ?? 7;
  if (intervalDays <= 0 || docsCount === 0) return false;
  let firstSeen = Date.now();
  try {
    const raw = localStorage.getItem(FIRST_SEEN_KEY);
    if (raw) firstSeen = Number(raw) || Date.now();
  } catch {
    firstSeen = Date.now();
  }
  const anchor = settings.lastBackupAt || firstSeen;
  return Date.now() - anchor >= intervalDays * 24 * 60 * 60 * 1000;
}

export interface ParsedVaultBackup {
  documents: DocumentRecord[];
  folders: FolderRecord[];
  signatures: SavedSignature[];
}

export interface VaultStorageStats {
  activeCount: number;
  trashedCount: number;
  oldVersionCount: number;
  totalDocBytes: number;
  totalVersionBytes: number;
  totalBaseBytes: number;
  totalBytes: number;
}

export function calculateVaultStorageStats(docs: DocumentRecord[]): VaultStorageStats {
  let activeCount = 0;
  let trashedCount = 0;
  let oldVersionCount = 0;
  let totalDocBytes = 0;
  let totalVersionBytes = 0;
  let totalBaseBytes = 0;

  for (const d of docs) {
    if (d.isTrashed) trashedCount += 1;
    else activeCount += 1;

    totalDocBytes += d.pdfBytes?.byteLength || d.sizeBytes || 0;
    if (d.basePdfBytes) totalBaseBytes += d.basePdfBytes.byteLength;
    const vers = d.versions || [];
    if (vers.length > 1) oldVersionCount += vers.length - 1;
    for (let i = 1; i < vers.length; i++) {
      totalVersionBytes += vers[i]?.pdfBytes?.byteLength || vers[i]?.sizeBytes || 0;
    }
  }

  return {
    activeCount,
    trashedCount,
    oldVersionCount,
    totalDocBytes,
    totalVersionBytes,
    totalBaseBytes,
    totalBytes: totalDocBytes + totalVersionBytes + totalBaseBytes,
  };
}

export async function exportVaultZipBackup(
  docs: DocumentRecord[],
  folders: FolderRecord[] = [],
  signatures: SavedSignature[] = [],
  options?: { skipDeviceSave?: boolean }
): Promise<{
  docCount: number;
  folderCount: number;
  signatureCount: number;
  sizeBytes: number;
  filename: string;
  zipBuffer: ArrayBuffer;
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
    const versionMetas = (d.versions || []).map((v, i) => {
      const vPath = `versions/${d.id}_v${i}.pdf`;
      zip.file(vPath, v.pdfBytes.slice(0));
      return {
        id: v.id,
        timestamp: v.timestamp,
        note: v.note,
        sizeBytes: v.sizeBytes,
        pdfPath: vPath,
        editorState: v.editorState,
      };
    });
    return {
      ...d,
      pdfBytes: undefined,
      basePdfBytes: undefined,
      pdfPath: mainPath,
      basePdfPath,
      versions: versionMetas,
    };
  });
  zip.file(
    'manifest.json',
    JSON.stringify({
      exportedAt: Date.now(),
      app: 'PDF MASTER',
      format: 'zip-v3',
      documents: manifestDocs,
      folders,
      signatures,
    })
  );
  const zipBuf = await zip.generateAsync({ type: 'arraybuffer' });
  const filename = `PDF-Master-Backup-${new Date().toISOString().slice(0, 10)}.zip`;
  if (!options?.skipDeviceSave) {
    await saveBufferToDeviceStorage(zipBuf, filename, 'application/zip');
  }
  return {
    docCount: docs.length,
    folderCount: folders.length,
    signatureCount: signatures.length,
    sizeBytes: zipBuf.byteLength,
    filename,
    zipBuffer: zipBuf,
  };
}

export async function parseVaultBackupFile(
  buf: ArrayBuffer,
  filename = ''
): Promise<ParsedVaultBackup> {
  const bytes = new Uint8Array(buf);
  const isZip =
    filename.toLowerCase().endsWith('.zip') ||
    (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b);

  if (isZip) {
    const zip = await JSZip.loadAsync(buf);
    const manifestFile = zip.file('manifest.json');
    if (!manifestFile) throw new Error('Missing manifest.json');
    const parsed = JSON.parse(await manifestFile.async('string')) as {
      documents?: Array<Record<string, unknown>>;
      folders?: FolderRecord[];
      signatures?: SavedSignature[];
    };
    if (!Array.isArray(parsed.documents)) throw new Error('Invalid backup format');

    const restoredDocs: DocumentRecord[] = [];
    for (const raw of parsed.documents) {
      const pdfPath = typeof raw.pdfPath === 'string' ? raw.pdfPath : '';
      const pdfEntry = pdfPath ? zip.file(pdfPath) : null;
      if (!pdfEntry) continue;
      const mainBuf = await pdfEntry.async('arraybuffer');
      const basePdfPath = typeof raw.basePdfPath === 'string' ? raw.basePdfPath : '';
      const baseEntry = basePdfPath ? zip.file(basePdfPath) : null;
      const baseBuf = baseEntry ? await baseEntry.async('arraybuffer') : undefined;
      const rawVersions = Array.isArray(raw.versions)
        ? (raw.versions as Array<{
            id: string;
            timestamp: number;
            note: string;
            sizeBytes: number;
            pdfPath?: string;
            editorState?: PdfEditorState;
          }>)
        : [];
      const restoredVersions: DocumentRecord['versions'] = [];
      for (const v of rawVersions) {
        const vEntry = v.pdfPath ? zip.file(v.pdfPath) : null;
        if (!vEntry) continue;
        const vBuf = await vEntry.async('arraybuffer');
        restoredVersions.push({
          id: v.id,
          timestamp: v.timestamp,
          note: v.note,
          sizeBytes: v.sizeBytes,
          pdfBytes: vBuf,
          editorState: v.editorState,
        });
      }
      const { pdfPath: _omit1, basePdfPath: _omit2, ...docMeta } = raw;
      restoredDocs.push({
        ...(docMeta as unknown as DocumentRecord),
        pdfBytes: mainBuf,
        basePdfBytes: baseBuf,
        versions: restoredVersions,
      });
    }

    return {
      documents: restoredDocs,
      folders: Array.isArray(parsed.folders) ? parsed.folders : [],
      signatures: Array.isArray(parsed.signatures) ? parsed.signatures : [],
    };
  }

  const text = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(text) as {
    documents?: Array<
      Omit<DocumentRecord, 'pdfBytes' | 'versions'> & {
        pdfBase64: string;
        versions?: Array<{
          pdfBase64: string;
          id: string;
          timestamp: number;
          note: string;
          sizeBytes: number;
        }>;
      }
    >;
    folders?: FolderRecord[];
    signatures?: SavedSignature[];
  };
  if (!Array.isArray(parsed.documents)) throw new Error('Invalid backup format');

  return {
    documents: parsed.documents.map((d) => ({
      ...d,
      pdfBytes: base64ToArrayBuffer(d.pdfBase64),
      versions: (d.versions || []).map((v) => ({
        id: v.id,
        timestamp: v.timestamp,
        note: v.note,
        sizeBytes: v.sizeBytes,
        pdfBytes: base64ToArrayBuffer(v.pdfBase64),
      })),
    })),
    folders: Array.isArray(parsed.folders) ? parsed.folders : [],
    signatures: Array.isArray(parsed.signatures) ? parsed.signatures : [],
  };
}

export async function pruneDocumentVersions(
  docs: DocumentRecord[],
  keepLatest = 1
): Promise<{ updatedDocs: DocumentRecord[]; prunedCount: number; freedBytes: number }> {
  let prunedCount = 0;
  let freedBytes = 0;
  const updatedDocs: DocumentRecord[] = [];
  const safeKeep = Math.max(1, keepLatest);

  for (const d of docs) {
    const versions = d.versions || [];
    if (versions.length > safeKeep) {
      const kept = versions.slice(0, safeKeep);
      const removed = versions.slice(safeKeep);
      prunedCount += removed.length;
      for (const rv of removed) {
        freedBytes += rv.pdfBytes?.byteLength || rv.sizeBytes || 0;
      }
      const nextDoc: DocumentRecord = {
        ...d,
        versions: kept,
      };
      await saveDocument(nextDoc);
      updatedDocs.push(nextDoc);
    } else {
      updatedDocs.push(d);
    }
  }

  return { updatedDocs, prunedCount, freedBytes };
}

let sharedDbPromise: Promise<IDBDatabase> | null = null;

function normalizeIdbError(err: DOMException | Error | null | undefined, fallback: string): Error {
  const name = err?.name || '';
  const msg = err?.message || '';
  if (name === 'QuotaExceededError' || /quota/i.test(msg)) {
    return new Error(
      'Local storage quota is full. Prune old versions or empty Trash in Settings to free space.'
    );
  }
  return err instanceof Error ? err : new Error(msg || fallback);
}

function openVaultDB(): Promise<IDBDatabase> {
  if (sharedDbPromise) return sharedDbPromise;
  sharedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      sharedDbPromise = null;
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DOCS)) {
        db.createObjectStore(STORE_DOCS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SIGNATURES)) {
        db.createObjectStore(STORE_SIGNATURES, { keyPath: 'id' });
      }
    };
    req.onblocked = () => {
      sharedDbPromise = null;
      reject(new Error('Document Vault database upgrade was blocked by another open tab.'));
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        sharedDbPromise = null;
      };
      db.onclose = () => {
        sharedDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      sharedDbPromise = null;
      reject(normalizeIdbError(req.error, 'Failed to open Document Vault database.'));
    };
  });
  return sharedDbPromise;
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openVaultDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(normalizeIdbError(req.error, `Failed to read from ${storeName}.`));
    tx.onabort = () => reject(normalizeIdbError(tx.error, `Transaction aborted while reading ${storeName}.`));
  });
}

async function putInStore<T>(storeName: string, item: T): Promise<void> {
  const db = await openVaultDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(normalizeIdbError(tx.error, `Failed to save item in ${storeName}.`));
    tx.onabort = () => reject(normalizeIdbError(tx.error, `Save aborted for ${storeName}.`));
  });
}

async function deleteFromStore(storeName: string, id: string): Promise<void> {
  const db = await openVaultDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(normalizeIdbError(tx.error, `Failed to delete item from ${storeName}.`));
    tx.onabort = () => reject(normalizeIdbError(tx.error, `Delete aborted for ${storeName}.`));
  });
}

export async function getAllDocuments(): Promise<DocumentRecord[]> {
  const docs = await getAllFromStore<DocumentRecord>(STORE_DOCS);
  return docs.sort((a, b) => b.updatedAt - a.updatedAt);
}

export const MAX_DOC_VERSIONS = 5;

export function cloneEditorState(state?: PdfEditorState | null): PdfEditorState | undefined {
  if (!state) return undefined;
  return {
    replacements: (state.replacements || []).map((r) => ({ ...r })),
    addedTexts: (state.addedTexts || []).map((tb) => ({ ...tb })),
    addedImages: (state.addedImages || []).map((im) => ({ ...im })),
    annotations: (state.annotations || []).map((an) => ({
      ...an,
      points: an.points ? an.points.map((pt) => ({ ...pt })) : undefined,
    })),
  };
}

export async function saveDocument(doc: DocumentRecord): Promise<void> {
  const safeDoc: DocumentRecord = {
    ...doc,
    pdfBytes: cloneBuffer(doc.pdfBytes),
    basePdfBytes: doc.basePdfBytes ? cloneBuffer(doc.basePdfBytes) : undefined,
    editorState: cloneEditorState(doc.editorState),
    versions: (doc.versions || []).slice(0, MAX_DOC_VERSIONS).map((v) => ({
      ...v,
      pdfBytes: cloneBuffer(v.pdfBytes),
      editorState: cloneEditorState(v.editorState),
    })),
  };
  await putInStore(STORE_DOCS, safeDoc);
  if (!safeDoc.isTrashed && !safeDoc.isVaultLocked) {
    void syncFileToNativeDocuments(safeDoc.pdfBytes, safeDoc.name);
  }
}

export async function deleteDocumentForever(id: string): Promise<void> {
  await deleteFromStore(STORE_DOCS, id);
}

export async function deleteAllDocuments(): Promise<void> {
  const db = await openVaultDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DOCS, 'readwrite');
    tx.objectStore(STORE_DOCS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(normalizeIdbError(tx.error, 'Failed to clear documents.'));
    tx.onabort = () => reject(normalizeIdbError(tx.error, 'Clear documents transaction aborted.'));
  });
}

export async function getAllFolders(): Promise<FolderRecord[]> {
  const folders = await getAllFromStore<FolderRecord>(STORE_FOLDERS);
  return folders.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveFolder(folder: FolderRecord): Promise<void> {
  await putInStore(STORE_FOLDERS, folder);
}

export async function deleteFolder(id: string): Promise<void> {
  await deleteFromStore(STORE_FOLDERS, id);
}

export async function getAllSignatures(): Promise<SavedSignature[]> {
  const sigs = await getAllFromStore<SavedSignature>(STORE_SIGNATURES);
  return sigs.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveSignature(sig: SavedSignature): Promise<void> {
  await putInStore(STORE_SIGNATURES, sig);
}

export async function deleteSignature(id: string): Promise<void> {
  await deleteFromStore(STORE_SIGNATURES, id);
}

export async function seedInitialDocumentsIfNeeded(): Promise<DocumentRecord[]> {
  const existing = await getAllDocuments();
  let alreadySeeded = false;
  try {
    alreadySeeded = Boolean(localStorage.getItem(SEEDED_FLAG));
  } catch {
    alreadySeeded = false;
  }
  if (existing.length > 0 || alreadySeeded) {
    return existing;
  }

  try {
    const samples = await createStarterSamplePdfs();
    const now = Date.now();
    const created: DocumentRecord[] = [];
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const thumb = await renderPageThumbnail(s.pdfBytes, 1, 200).catch(() => undefined);
      const record: DocumentRecord = {
        id: `doc_seed_${now}_${i}`,
        name: s.name,
        origin: s.origin,
        createdAt: now - i * 60000,
        updatedAt: now - i * 60000,
        lastOpenedAt: now - i * 60000,
        sizeBytes: s.pdfBytes.byteLength,
        pageCount: s.pageCount,
        isStarred: i === 0,
        isShared: false,
        isTrashed: false,
        folderId: null,
        thumbnailDataUrl: thumb,
        pdfBytes: cloneBuffer(s.pdfBytes),
        bookmarks: [],
        versions: [
          {
            id: `ver_${now}_${i}`,
            timestamp: now - i * 60000,
            note: 'Initial document',
            sizeBytes: s.pdfBytes.byteLength,
            pdfBytes: cloneBuffer(s.pdfBytes),
          },
        ],
      };
      await saveDocument(record);
      created.push(record);
    }
    try {
      localStorage.setItem(SEEDED_FLAG, '1');
    } catch {
      // Ignore restricted localStorage write
    }
    return created;
  } catch (err) {
    console.warn('Could not seed starter PDFs:', err);
    return [];
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeTime(timestamp: number, lang: 'en' | 'bn' = 'en'): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return lang === 'bn' ? 'এইমাত্র' : 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return lang === 'bn' ? `${mins} মি. আগে` : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) {
    return lang === 'bn'
      ? `${hrs} ঘণ্টা আগে`
      : `${hrs} ${hrs === 1 ? 'hour' : 'hours'} ago`;
  }
  const days = Math.floor(hrs / 24);
  if (days < 30) {
    return lang === 'bn'
      ? `${days} দিন আগে`
      : `${days} ${days === 1 ? 'day' : 'days'} ago`;
  }
  return new Date(timestamp).toLocaleDateString();
}

export function downloadArrayBuffer(
  buf: ArrayBuffer,
  filename: string,
  mime = 'application/pdf'
) {
  void saveBufferToDeviceStorage(buf, filename, mime);
}

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(b64: string): ArrayBuffer {
  if (!b64 || typeof b64 !== 'string') {
    throw new Error('Missing or malformed base64 document payload.');
  }
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  } catch {
    throw new Error('Corrupted base64 document payload in backup.');
  }
}
