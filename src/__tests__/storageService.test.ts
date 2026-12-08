import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DocumentRecord, FolderRecord, SavedSignature } from '../types';
import {
  arrayBufferToBase64,
  calculateVaultStorageStats,
  cloneEditorState,
  deleteAllDocuments,
  deleteDocumentForever,
  deleteFolder,
  deleteSignature,
  exportVaultZipBackup,
  formatBytes,
  getAllDocuments,
  getAllFolders,
  getAllSignatures,
  isBackupDue,
  loadSettings,
  parseVaultBackupFile,
  pruneDocumentVersions,
  saveDocument,
  saveFolder,
  saveSignature,
  DEFAULT_SETTINGS,
} from '../services/storageService';

function makeBytes(len: number, fill = 0x41): ArrayBuffer {
  const arr = new Uint8Array(len);
  arr.fill(fill);
  return arr.buffer;
}

function makeDoc(id: string, opts?: Partial<DocumentRecord>): DocumentRecord {
  const now = 1730000000000;
  const bytes = opts?.pdfBytes || makeBytes(1024);
  return {
    id,
    name: `${id}.pdf`,
    origin: 'created',
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    sizeBytes: bytes.byteLength,
    pageCount: 1,
    isStarred: false,
    isShared: false,
    isTrashed: false,
    folderId: null,
    pdfBytes: bytes,
    versions: [
      {
        id: `${id}_v1`,
        timestamp: now,
        note: 'Initial',
        sizeBytes: bytes.byteLength,
        pdfBytes: bytes.slice(0),
      },
    ],
    ...opts,
  };
}

describe('storageService', () => {
  beforeEach(async () => {
    localStorage.clear();
    await deleteAllDocuments();
    const folders = await getAllFolders();
    for (const f of folders) await deleteFolder(f.id);
    const sigs = await getAllSignatures();
    for (const s of sigs) await deleteSignature(s.id);
  });

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(1024 * 1024 * 2)).toBe('2.00 MB');
  });

  it('computes accurate vault storage statistics including trashed docs and old versions', () => {
    const docs: DocumentRecord[] = [
      makeDoc('a', {
        pdfBytes: makeBytes(1000),
        basePdfBytes: makeBytes(500),
        versions: [
          { id: 'v2', timestamp: 20, note: 'latest', sizeBytes: 1000, pdfBytes: makeBytes(1000) },
          { id: 'v1', timestamp: 10, note: 'older', sizeBytes: 400, pdfBytes: makeBytes(400) },
        ],
      }),
      makeDoc('b', {
        isTrashed: true,
        pdfBytes: makeBytes(250),
        versions: [{ id: 'vb1', timestamp: 10, note: 'only', sizeBytes: 250, pdfBytes: makeBytes(250) }],
      }),
    ];

    const stats = calculateVaultStorageStats(docs);
    expect(stats.activeCount).toBe(1);
    expect(stats.trashedCount).toBe(1);
    expect(stats.oldVersionCount).toBe(1);
    expect(stats.totalDocBytes).toBe(1250);
    expect(stats.totalBaseBytes).toBe(500);
    expect(stats.totalVersionBytes).toBe(400);
    expect(stats.totalBytes).toBe(2150);
  });

  it('persists and retrieves documents, folders, and signatures in IndexedDB', async () => {
    const doc = makeDoc('doc_1', {
      editorState: {
        replacements: [],
        addedTexts: [
          {
            id: 'tb1',
            pageNumber: 1,
            x: 10,
            y: 20,
            width: 120,
            text: 'Hello',
            fontSize: 12,
            fontFamily: 'arial',
            color: '#000000',
            bold: false,
            italic: false,
            underline: false,
            align: 'left',
            letterSpacing: 0,
          },
        ],
        addedImages: [],
        annotations: [],
      },
    });
    const folder: FolderRecord = {
      id: 'fld_1',
      name: 'Contracts',
      color: '#2563EB',
      createdAt: Date.now(),
    };
    const sig: SavedSignature = {
      id: 'sig_1',
      label: 'My Sig',
      dataUrl: 'data:image/png;base64,AA==',
      type: 'drawn',
      createdAt: Date.now(),
    };

    await saveDocument(doc);
    await saveFolder(folder);
    await saveSignature(sig);

    const gotDocs = await getAllDocuments();
    const gotFolders = await getAllFolders();
    const gotSigs = await getAllSignatures();

    expect(gotDocs).toHaveLength(1);
    expect(gotDocs[0].id).toBe('doc_1');
    expect(gotDocs[0].editorState?.addedTexts).toHaveLength(1);
    expect(gotFolders).toEqual([folder]);
    expect(gotSigs).toEqual([sig]);

    await deleteDocumentForever('doc_1');
    expect(await getAllDocuments()).toHaveLength(0);
  });

  it('exports zip-v3 backups with documents, folders, and signatures and restores accurately', async () => {
    const docs = [makeDoc('d1', { pdfBytes: makeBytes(512, 0x25), basePdfBytes: makeBytes(128, 0x26) })];
    const folders: FolderRecord[] = [{ id: 'f1', name: 'Work', color: '#059669', createdAt: 1000 }];
    const signatures: SavedSignature[] = [
      { id: 's1', label: 'Primary', dataUrl: 'data:image/png;base64,AAAA', type: 'drawn', createdAt: 1001 },
    ];

    const exported = await exportVaultZipBackup(docs, folders, signatures, { skipDeviceSave: true });
    expect(exported.docCount).toBe(1);
    expect(exported.folderCount).toBe(1);
    expect(exported.signatureCount).toBe(1);

    const restored = await parseVaultBackupFile(exported.zipBuffer, exported.filename);
    expect(restored.documents).toHaveLength(1);
    expect(restored.documents[0].id).toBe('d1');
    expect(restored.documents[0].pdfBytes.byteLength).toBe(512);
    expect(restored.documents[0].basePdfBytes?.byteLength).toBe(128);
    expect(restored.folders).toEqual(folders);
    expect(restored.signatures).toEqual(signatures);
  });

  it('restores legacy JSON backups cleanly', async () => {
    const rawPdf = makeBytes(64, 0x33);
    const json = JSON.stringify({
      documents: [
        {
          id: 'legacy_1',
          name: 'legacy.pdf',
          origin: 'imported',
          createdAt: 10,
          updatedAt: 20,
          lastOpenedAt: 20,
          sizeBytes: 64,
          pageCount: 1,
          isStarred: false,
          isShared: false,
          isTrashed: false,
          folderId: null,
          pdfBase64: arrayBufferToBase64(rawPdf),
          versions: [],
        },
      ],
    });
    const buf = new TextEncoder().encode(json).buffer;
    const restored = await parseVaultBackupFile(buf, 'legacy-backup.json');
    expect(restored.documents).toHaveLength(1);
    expect(restored.documents[0].id).toBe('legacy_1');
    expect(new Uint8Array(restored.documents[0].pdfBytes)).toEqual(new Uint8Array(rawPdf));
    expect(restored.folders).toEqual([]);
    expect(restored.signatures).toEqual([]);
  });

  it('prunes older document versions while keeping the latest snapshot', async () => {
    const doc = makeDoc('multi', {
      versions: [
        { id: 'v3', timestamp: 300, note: 'newest', sizeBytes: 100, pdfBytes: makeBytes(100) },
        { id: 'v2', timestamp: 200, note: 'old1', sizeBytes: 200, pdfBytes: makeBytes(200) },
        { id: 'v1', timestamp: 100, note: 'old2', sizeBytes: 300, pdfBytes: makeBytes(300) },
      ],
    });
    await saveDocument(doc);

    const res = await pruneDocumentVersions([doc], 1);
    expect(res.prunedCount).toBe(2);
    expect(res.freedBytes).toBe(500);
    expect(res.updatedDocs[0].versions).toHaveLength(1);
    expect(res.updatedDocs[0].versions[0].id).toBe('v3');
  });

  it('clones editor state safely without mutating source objects', () => {
    const orig = {
      replacements: [],
      addedTexts: [
        {
          id: 't1',
          pageNumber: 1,
          x: 5,
          y: 5,
          width: 100,
          text: 'Test',
          fontSize: 12,
          fontFamily: 'arial' as const,
          color: '#111111',
          bold: false,
          italic: false,
          underline: false,
          align: 'left' as const,
          letterSpacing: 0,
        },
      ],
      addedImages: [],
      annotations: [
        {
          id: 'a1',
          pageNumber: 1,
          kind: 'freehand' as const,
          x: 0,
          y: 0,
          width: 20,
          height: 20,
          color: '#000',
          points: [{ x: 1, y: 2 }],
        },
      ],
    };
    const cloned = cloneEditorState(orig)!;
    cloned.addedTexts[0].text = 'Changed';
    cloned.annotations[0].points![0].x = 99;
    expect(orig.addedTexts[0].text).toBe('Test');
    expect(orig.annotations[0].points![0].x).toBe(1);
  });

  it('evaluates backup reminder schedule accurately', () => {
    const recent = { ...DEFAULT_SETTINGS, autoBackupIntervalDays: 7 as const, lastBackupAt: Date.now() - 1000 };
    expect(isBackupDue(recent, 2)).toBe(false);

    const stale = {
      ...DEFAULT_SETTINGS,
      autoBackupIntervalDays: 7 as const,
      lastBackupAt: Date.now() - 10 * 24 * 60 * 60 * 1000,
    };
    expect(isBackupDue(stale, 2)).toBe(true);
    expect(isBackupDue(stale, 0)).toBe(false);
  });

  it('recovers gracefully from malformed settings JSON and rejects corrupt backup archives', async () => {
    localStorage.setItem('pm_app_settings_v1', '{broken-json');
    const recovered = loadSettings();
    expect(recovered.language).toBe(DEFAULT_SETTINGS.language);
    expect(recovered.theme).toBe(DEFAULT_SETTINGS.theme);

    const corruptBuf = new TextEncoder().encode('not-a-valid-backup').buffer;
    await expect(parseVaultBackupFile(corruptBuf, 'corrupt.json')).rejects.toThrow();
  });
});
