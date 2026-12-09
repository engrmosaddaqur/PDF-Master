import React, { useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  Archive,
  ArrowUpDown,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  FileUp,
  Folder,
  FolderInput,
  FolderPlus,
  History,
  Info,
  Layers,
  LayoutGrid,
  List,
  Lock,
  MoreVertical,
  Pencil,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Square,
  Star,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  DocumentCategory,
  DocumentRecord,
  FolderRecord,
} from '../types';
import { getT } from '../i18n/translations';
import {
  cloneBuffer,
  computeSha256Hex,
  decryptVaultBytes,
  getPdfDocumentInfo,
  mergePdfs,
  renderPageThumbnail,
} from '../services/pdfEngine';
import {
  downloadArrayBuffer,
  formatBytes,
  formatRelativeTime,
} from '../services/storageService';
import {
  emitAppToast,
  saveBufferToDeviceStorage,
  shareBufferNativeOrWeb,
} from '../services/deviceFileActions';
import { useUiMode } from '../hooks/useUiMode';

interface FilesTabProps {
  language: AppLanguage;
  docs: DocumentRecord[];
  folders: FolderRecord[];
  initialCategory?: DocumentCategory;
  onImportPdf: () => void;
  onOpenDoc: (doc: DocumentRecord) => void;
  onEditDoc: (doc: DocumentRecord) => void;
  onUpdateDoc: (doc: DocumentRecord) => Promise<void>;
  onSaveNewDoc?: (newDoc: DocumentRecord) => Promise<void>;
  onDuplicateDoc: (doc: DocumentRecord) => Promise<void>;
  onDeleteForever: (id: string) => Promise<void>;
  onEmptyTrash?: () => Promise<void>;
  onCreateFolder: (name: string, color?: string) => Promise<void>;
  onUpdateFolder?: (folder: FolderRecord) => Promise<void>;
  onDeleteFolder?: (folderId: string) => Promise<void>;
}

const FOLDER_COLORS = ['#2563EB', '#06B6D4', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6'];

export const FilesTab: React.FC<FilesTabProps> = ({
  language,
  docs,
  folders,
  initialCategory = 'my',
  onImportPdf,
  onOpenDoc,
  onEditDoc,
  onUpdateDoc,
  onSaveNewDoc,
  onDuplicateDoc,
  onDeleteForever,
  onEmptyTrash,
  onCreateFolder,
  onUpdateFolder,
  onDeleteFolder,
}) => {
  const t = getT(language);
  const { isDesktopMode, isMobileMode } = useUiMode();
  const [category, setCategory] = useState<DocumentCategory>(initialCategory);
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'date' | 'name' | 'size' | 'pages'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [viewLayout, setViewLayout] = useState<'table' | 'cards'>('table');
  const [contextMenu, setContextMenu] = useState<{
    doc: DocumentRecord;
    x: number;
    y: number;
  } | null>(null);
  const [menuDoc, setMenuDoc] = useState<DocumentRecord | null>(null);
  const [infoDoc, setInfoDoc] = useState<DocumentRecord | null>(null);
  const [infoLiveHash, setInfoLiveHash] = useState<string | null>(null);
  const [infoHashChecking, setInfoHashChecking] = useState(false);
  const [infoHashCopied, setInfoHashCopied] = useState(false);
  const [unlockTarget, setUnlockTarget] = useState<DocumentRecord | null>(null);
  const [unlockPass, setUnlockPass] = useState('');
  const [showUnlockPass, setShowUnlockPass] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<DocumentRecord | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderColor, setNewFolderColor] = useState('#2563EB');
  const [editFolderTarget, setEditFolderTarget] = useState<FolderRecord | null>(null);
  const [editFolderName, setEditFolderName] = useState('');
  const [editFolderColor, setEditFolderColor] = useState('#2563EB');
  const [confirmTrashAction, setConfirmTrashAction] = useState<'empty' | 'batchDelete' | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [showBatchMoveModal, setShowBatchMoveModal] = useState(false);
  const [batchTargetFolderId, setBatchTargetFolderId] = useState('');

  useEffect(() => {
    if (!infoDoc || infoDoc.isVaultLocked) {
      setInfoLiveHash(null);
      setInfoHashChecking(false);
      return;
    }
    let cancelled = false;
    setInfoHashChecking(true);
    setInfoHashCopied(false);
    computeSha256Hex(infoDoc.pdfBytes)
      .then((hex) => {
        if (!cancelled) {
          setInfoLiveHash(hex);
          setInfoHashChecking(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setInfoLiveHash(null);
          setInfoHashChecking(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [infoDoc]);

  useEffect(() => {
    if (!contextMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [contextMenu]);

  useEffect(() => {
    setCategory(initialCategory);
    setActiveFolderId(null);
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, [initialCategory]);

  const categories: Array<{ id: DocumentCategory; label: string }> = [
    { id: 'my', label: language === 'bn' ? 'সব' : 'All' },
    { id: 'recent', label: t.files.categories.recent },
    { id: 'scanned', label: t.files.categories.scanned },
    { id: 'created', label: t.files.categories.created },
    { id: 'edited', label: t.files.categories.edited },
    { id: 'starred', label: t.files.categories.starred },
    { id: 'shared', label: t.files.categories.shared },
    { id: 'trash', label: t.files.categories.trash },
  ];

  const activeTotalCount = useMemo(
    () => docs.filter((d) => !d.isTrashed).length,
    [docs]
  );

  const filteredDocs = useMemo(() => {
    let list = docs.filter((d) => {
      if (category === 'trash') return d.isTrashed;
      if (d.isTrashed) return false;
      if (activeFolderId && d.folderId !== activeFolderId) return false;
      if (category === 'scanned') return d.origin === 'scanned';
      if (category === 'created') return d.origin === 'created';
      if (category === 'edited') return d.origin === 'edited';
      if (category === 'starred') return d.isStarred;
      if (category === 'shared') return d.isShared;
      return true;
    });

    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((d) => d.name.toLowerCase().includes(q));
    }

    return [...list].sort((a, b) => {
      let diff = 0;
      if (sortBy === 'name') {
        diff = a.name.localeCompare(b.name);
      } else if (sortBy === 'size') {
        diff = a.sizeBytes - b.sizeBytes;
      } else if (sortBy === 'pages') {
        diff = a.pageCount - b.pageCount;
      } else if (category === 'recent') {
        diff = a.lastOpenedAt - b.lastOpenedAt;
      } else {
        diff = a.updatedAt - b.updatedAt;
      }
      return sortDir === 'asc' ? diff : -diff;
    });
  }, [docs, category, activeFolderId, query, sortBy, sortDir]);

  const handleSortColumn = (col: 'date' | 'name' | 'size' | 'pages') => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'name' ? 'asc' : 'desc');
    }
  };

  const cycleSort = () => {
    setSortBy((prev) => {
      const next = prev === 'date' ? 'name' : prev === 'name' ? 'size' : 'date';
      setSortDir(next === 'name' ? 'asc' : 'desc');
      return next;
    });
  };

  const sortLabel =
    sortBy === 'date'
      ? language === 'bn'
        ? 'নতুন আগে'
        : 'Newest first'
      : sortBy === 'name'
      ? language === 'bn'
        ? 'নাম অনুযায়ী'
        : 'Name A–Z'
      : sortBy === 'pages'
      ? language === 'bn'
        ? 'পৃষ্ঠা অনুযায়ী'
        : 'Pages'
      : language === 'bn'
      ? 'বড় ফাইল আগে'
      : 'Largest first';

  const openRenameModal = (doc: DocumentRecord) => {
    setRenameTarget(doc);
    setRenameValue(doc.name);
    setMenuDoc(null);
  };

  const handleRenameSubmit = async () => {
    if (!renameTarget || !renameValue.trim()) return;
    try {
      const trimmed = renameValue.trim();
      const normalized = trimmed.toLowerCase().endsWith('.pdf') ? trimmed : `${trimmed}.pdf`;
      await onUpdateDoc({ ...renameTarget, name: normalized, updatedAt: Date.now() });
      setRenameTarget(null);
      setRenameValue('');
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to rename document.',
        variant: 'error',
      });
    }
  };

  const handleNewFolderSubmit = async () => {
    if (!newFolderName.trim()) return;
    try {
      await onCreateFolder(newFolderName.trim(), newFolderColor);
      setNewFolderName('');
      setNewFolderColor('#2563EB');
      setShowNewFolderModal(false);
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to create folder.',
        variant: 'error',
      });
    }
  };

  const handleSaveEditFolder = async () => {
    if (!editFolderTarget || !editFolderName.trim() || !onUpdateFolder) return;
    try {
      await onUpdateFolder({
        ...editFolderTarget,
        name: editFolderName.trim(),
        color: editFolderColor,
      });
      setEditFolderTarget(null);
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to update folder.',
        variant: 'error',
      });
    }
  };

  const handleDeleteEditFolder = async () => {
    if (!editFolderTarget || !onDeleteFolder) return;
    try {
      const targetId = editFolderTarget.id;
      await onDeleteFolder(targetId);
      if (activeFolderId === targetId) setActiveFolderId(null);
      setEditFolderTarget(null);
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to delete folder.',
        variant: 'error',
      });
    }
  };

  const handleUnlockSubmit = async () => {
    if (!unlockTarget || !unlockTarget.vaultSalt || !unlockTarget.vaultIv) return;
    try {
      const plain = await decryptVaultBytes(
        unlockTarget.pdfBytes,
        unlockPass,
        unlockTarget.vaultSalt,
        unlockTarget.vaultIv
      );
      await onUpdateDoc({
        ...unlockTarget,
        isVaultLocked: false,
        vaultSalt: undefined,
        vaultIv: undefined,
        pdfBytes: plain,
        updatedAt: Date.now(),
      });
      setUnlockTarget(null);
      setUnlockPass('');
      setUnlockError(null);
    } catch {
      setUnlockError(language === 'bn' ? 'পাসওয়ার্ড ভুল হয়েছে' : 'Incorrect password');
    }
  };

  const selectedDocs = useMemo(
    () => docs.filter((d) => selectedIds.has(d.id)),
    [docs, selectedIds]
  );

  const toggleSelectDoc = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allFilteredSelected =
    filteredDocs.length > 0 && filteredDocs.every((d) => selectedIds.has(d.id));

  const toggleSelectAllDocs = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredDocs.map((d) => d.id)));
    }
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const handleBatchMerge = async () => {
    const mergeable = selectedDocs.filter((d) => !d.isVaultLocked && !d.isTrashed);
    if (mergeable.length < 2 || !onSaveNewDoc) return;
    setBatchBusy(true);
    try {
      const merged = await mergePdfs(mergeable.map((d) => d.pdfBytes));
      const info = await getPdfDocumentInfo(merged).catch(() => ({ pageCount: 1 }));
      const thumb = await renderPageThumbnail(merged, 1, 200).catch(() => undefined);
      const now = Date.now();
      const outName = `Merged_${new Date(now).toISOString().slice(0, 10)}.pdf`;
      await onSaveNewDoc({
        id: `doc_merge_${now}`,
        name: outName,
        origin: 'edited',
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now,
        sizeBytes: merged.byteLength,
        pageCount: info.pageCount,
        isStarred: false,
        isShared: false,
        isTrashed: false,
        folderId: null,
        thumbnailDataUrl: thumb,
        pdfBytes: cloneBuffer(merged),
        versions: [
          {
            id: `ver_${now}`,
            timestamp: now,
            note: `Merged ${mergeable.length} PDFs`,
            sizeBytes: merged.byteLength,
            pdfBytes: cloneBuffer(merged),
          },
        ],
      });
      emitAppToast({
        message:
          language === 'bn'
            ? `${mergeable.length}টি পিডিএফ একসাথে মার্জ হয়েছে`
            : `Merged ${mergeable.length} PDFs into ${outName}`,
        variant: 'success',
      });
      exitSelectionMode();
    } catch {
      emitAppToast({
        message: language === 'bn' ? 'পিডিএফ মার্জ করা যায়নি' : 'Failed to merge selected PDFs',
        variant: 'error',
      });
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchZip = async () => {
    const exportable = selectedDocs.filter((d) => !d.isVaultLocked);
    if (exportable.length === 0) return;
    setBatchBusy(true);
    try {
      const zip = new JSZip();
      const usedNames = new Set<string>();
      for (const d of exportable) {
        let fname = d.name;
        let idx = 2;
        while (usedNames.has(fname)) {
          fname = d.name.replace(/\.pdf$/i, `_${idx}.pdf`);
          idx += 1;
        }
        usedNames.add(fname);
        zip.file(fname, d.pdfBytes.slice(0));
      }
      const zipBuf = await zip.generateAsync({ type: 'arraybuffer' });
      await saveBufferToDeviceStorage(
        zipBuf,
        `PDF-Master-Selected-${new Date().toISOString().slice(0, 10)}.zip`,
        'application/zip'
      );
      exitSelectionMode();
    } catch {
      emitAppToast({
        message: language === 'bn' ? 'ZIP এক্সপোর্ট করা যায়নি' : 'Failed to export ZIP archive',
        variant: 'error',
      });
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchTrashOrRestore = async () => {
    if (selectedDocs.length === 0) return;
    setBatchBusy(true);
    try {
      const targetTrashed = category !== 'trash';
      for (const d of selectedDocs) {
        await onUpdateDoc({ ...d, isTrashed: targetTrashed, updatedAt: Date.now() });
      }
      exitSelectionMode();
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to update selected documents.',
        variant: 'error',
      });
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchDeleteForever = async () => {
    if (selectedDocs.length === 0) return;
    setBatchBusy(true);
    try {
      for (const d of selectedDocs) {
        await onDeleteForever(d.id);
      }
      setConfirmTrashAction(null);
      exitSelectionMode();
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to permanently delete documents.',
        variant: 'error',
      });
    } finally {
      setBatchBusy(false);
    }
  };

  const handleConfirmEmptyTrash = async () => {
    if (!onEmptyTrash) return;
    setBatchBusy(true);
    try {
      await onEmptyTrash();
      setConfirmTrashAction(null);
      exitSelectionMode();
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to empty Trash.',
        variant: 'error',
      });
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchMoveSubmit = async () => {
    if (selectedDocs.length === 0) return;
    setBatchBusy(true);
    try {
      const folderVal = batchTargetFolderId || null;
      for (const d of selectedDocs) {
        await onUpdateDoc({ ...d, folderId: folderVal, updatedAt: Date.now() });
      }
      setShowBatchMoveModal(false);
      exitSelectionMode();
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to move selected documents.',
        variant: 'error',
      });
    } finally {
      setBatchBusy(false);
    }
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            {t.nav.files}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-nums mt-0.5">
            {activeTotalCount} {language === 'bn' ? 'টি ফাইল' : 'files'}
          </p>
        </div>

        <button
          onClick={onImportPdf}
          className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-xs active:scale-[0.98] transition-colors shrink-0 whitespace-nowrap"
        >
          <FileUp className="w-4 h-4 shrink-0" />
          <span>{t.home.importPdf}</span>
        </button>
      </div>

      {/* Search & New Folder Bar */}
      <div className="flex items-center gap-2">
        <div className="flex-1 flex items-center gap-2.5 min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] focus-within:border-[#2563EB] transition-colors">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              language === 'bn' ? 'আপনার ডকুমেন্ট খুঁজুন' : 'Search your documents'
            }
            className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={language === 'bn' ? 'সার্চ মুছুন' : 'Clear search'}
              className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1A243B]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <button
          onClick={() => {
            setNewFolderName('');
            setNewFolderColor('#2563EB');
            setShowNewFolderModal(true);
          }}
          title={t.files.newFolder}
          aria-label={t.files.newFolder}
          className="min-h-[44px] px-3.5 flex items-center justify-center gap-1.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] text-[#2563EB] dark:text-[#60A5FA] hover:border-[#2563EB]/45 text-xs font-semibold shrink-0 whitespace-nowrap"
        >
          <FolderPlus className="w-4 h-4 shrink-0" />
          {!isMobileMode && <span>{t.files.newFolder}</span>}
        </button>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {categories.map((cat) => {
          const isActive = category === cat.id && !activeFolderId;
          return (
            <button
              key={cat.id}
              onClick={() => {
                setCategory(cat.id);
                setActiveFolderId(null);
              }}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 border transition-colors ${
                isActive
                  ? 'bg-[#2563EB] text-white border-[#2563EB]'
                  : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-[#1E293B] text-slate-600 dark:text-slate-300 hover:border-[#2563EB]/40'
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Folders Row */}
      {folders.length > 0 && category !== 'trash' && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {folders.map((f) => {
            const isActive = activeFolderId === f.id;
            const folderColor = f.color || '#2563EB';
            return (
              <div
                key={f.id}
                className={`min-h-[38px] rounded-lg border flex items-center shrink-0 transition-colors ${
                  isActive
                    ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-[#60A5FA]'
                    : 'border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveFolderId(isActive ? null : f.id)}
                  className="min-h-[36px] pl-3 pr-1.5 flex items-center gap-2 text-xs font-semibold whitespace-nowrap"
                >
                  <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: folderColor }} />
                  <span>{f.name}</span>
                </button>
                {(onUpdateFolder || onDeleteFolder) && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditFolderTarget(f);
                      setEditFolderName(f.name);
                      setEditFolderColor(f.color || '#2563EB');
                    }}
                    aria-label={language === 'bn' ? `${f.name} সম্পাদনা` : `Edit folder ${f.name}`}
                    className="min-h-[36px] pr-2.5 pl-1 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Sort & Multi-Select Control Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-mono-nums text-slate-500 dark:text-slate-400">
          {filteredDocs.length} {language === 'bn' ? 'টি ডকুমেন্ট' : 'shown'}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {filteredDocs.length > 0 && selectionMode && (
            <button
              type="button"
              onClick={toggleSelectAllDocs}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 border whitespace-nowrap transition-colors ${
                allFilteredSelected
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-[#1E293B] text-[#2563EB] dark:text-[#60A5FA]'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>{allFilteredSelected ? t.files.deselectAll : t.files.selectAll}</span>
            </button>
          )}
          {filteredDocs.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (selectionMode) {
                  exitSelectionMode();
                } else {
                  setSelectionMode(true);
                }
              }}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 border whitespace-nowrap transition-colors ${
                selectionMode
                  ? 'bg-[#2563EB] text-white border-[#2563EB]'
                  : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-[#1E293B] text-slate-600 dark:text-slate-300'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>{selectionMode ? t.files.doneSelecting : t.files.selectMode}</span>
            </button>
          )}
          {category === 'trash' && filteredDocs.length > 0 && onEmptyTrash && !selectionMode && (
            <button
              type="button"
              onClick={() => setConfirmTrashAction('empty')}
              className="min-h-[36px] px-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t.settings.emptyTrash}</span>
            </button>
          )}
          <button
            onClick={cycleSort}
            className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1.5 whitespace-nowrap"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span>{sortLabel}</span>
          </button>

          {/* Details / Cards Switcher (Desktop & Tablet Modes) */}
          {!isMobileMode && (
            <div className="flex items-center p-0.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B]">
              <button
                type="button"
                onClick={() => setViewLayout('table')}
                title={language === 'bn' ? 'টেবিল তালিকা' : 'Explorer Table View'}
                className={`min-h-[30px] px-2.5 rounded-md flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  viewLayout === 'table'
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>{language === 'bn' ? 'তালিকা' : 'Details'}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewLayout('cards')}
                title={language === 'bn' ? 'গ্রিড কার্ড' : 'Grid Cards View'}
                className={`min-h-[30px] px-2.5 rounded-md flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  viewLayout === 'cards'
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>{language === 'bn' ? 'গ্রিড' : 'Cards'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Batch Actions Bar when items are selected */}
      {selectionMode && selectedIds.size > 0 && (
        <div className="sticky top-2 z-20 rounded-2xl bg-[#142B4A] text-white p-2.5 shadow-xl border border-white/15 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold px-2 font-mono-nums">
              {selectedIds.size} {t.files.selectedCount}
            </span>
            <button
              type="button"
              onClick={toggleSelectAllDocs}
              className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold"
            >
              {allFilteredSelected ? t.files.deselectAll : t.files.selectAll}
            </button>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {category !== 'trash' &&
              onSaveNewDoc &&
              selectedDocs.filter((d) => !d.isVaultLocked && !d.isTrashed).length >= 2 && (
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={handleBatchMerge}
                  className="min-h-[36px] px-2.5 rounded-xl bg-[#2563EB] text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>{t.files.batchMerge}</span>
                </button>
              )}
            {category !== 'trash' && folders.length > 0 && (
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => {
                  setBatchTargetFolderId('');
                  setShowBatchMoveModal(true);
                }}
                className="min-h-[36px] px-2.5 rounded-xl bg-white/15 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
              >
                <FolderInput className="w-3.5 h-3.5" />
                <span>{t.files.batchMove}</span>
              </button>
            )}
            <button
              type="button"
              disabled={batchBusy || selectedDocs.every((d) => d.isVaultLocked)}
              onClick={handleBatchZip}
              className="min-h-[36px] px-2.5 rounded-xl bg-white/15 disabled:opacity-40 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>{t.files.batchZip}</span>
            </button>
            <button
              type="button"
              disabled={batchBusy}
              onClick={handleBatchTrashOrRestore}
              className={`min-h-[36px] px-2.5 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap ${
                category === 'trash' ? 'bg-emerald-600' : 'bg-rose-600'
              }`}
            >
              {category === 'trash' ? (
                <>
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t.files.batchRestore}</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t.files.batchTrash}</span>
                </>
              )}
            </button>
            {category === 'trash' && (
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => setConfirmTrashAction('batchDelete')}
                className="min-h-[36px] px-2.5 rounded-xl bg-rose-600 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.files.deleteForever}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Documents List */}
      {filteredDocs.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] py-12 px-6 text-center space-y-3">
          <FileText className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {query.trim() || activeFolderId
              ? language === 'bn'
                ? 'এই ফিল্টার বা সার্চে কোনো ডকুমেন্ট পাওয়া যায়নি।'
                : 'No documents match your current search or folder.'
              : t.files.emptyCategory}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {(query.trim() || activeFolderId) && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setActiveFolderId(null);
                }}
                className="min-h-[38px] px-4 rounded-xl bg-slate-100 dark:bg-[#1A243B] text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                {language === 'bn' ? 'ফিল্টার রিসেট' : 'Clear Filter'}
              </button>
            )}
            {category !== 'trash' && (
              <button
                type="button"
                onClick={onImportPdf}
                className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <FileUp className="w-3.5 h-3.5" />
                <span>{t.home.importPdf}</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Explorer Details Table (Desktop & Tablet modes when viewLayout === 'table') */}
          {!isMobileMode && viewLayout === 'table' && (
            <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] overflow-hidden shadow-xs">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F5F7FA] dark:bg-[#161E2E] border-b border-slate-200 dark:border-[#242F44] text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 select-none">
                    {selectionMode && <th className="w-10 px-3 py-2" />}
                    <th className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => handleSortColumn('name')}
                        className="flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>{language === 'bn' ? 'নাম' : 'Name'}</span>
                        {sortBy === 'name' &&
                          (sortDir === 'asc' ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          ))}
                      </button>
                    </th>
                    <th className="px-3 py-2 w-24">
                      <button
                        type="button"
                        onClick={() => handleSortColumn('pages')}
                        className="flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>{language === 'bn' ? 'পৃষ্ঠা' : 'Pages'}</span>
                        {sortBy === 'pages' &&
                          (sortDir === 'asc' ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          ))}
                      </button>
                    </th>
                    <th className="px-3 py-2 w-28">
                      <button
                        type="button"
                        onClick={() => handleSortColumn('size')}
                        className="flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>{language === 'bn' ? 'আকার' : 'Size'}</span>
                        {sortBy === 'size' &&
                          (sortDir === 'asc' ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          ))}
                      </button>
                    </th>
                    <th className="px-3 py-2 w-40">
                      <button
                        type="button"
                        onClick={() => handleSortColumn('date')}
                        className="flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>{language === 'bn' ? 'পরিবর্তিত' : 'Modified'}</span>
                        {sortBy === 'date' &&
                          (sortDir === 'asc' ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          ))}
                      </button>
                    </th>
                    <th className="px-3 py-2 w-32 text-right">
                      {language === 'bn' ? 'কাজ' : 'Actions'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B] text-xs">
                  {filteredDocs.map((doc) => {
                    const isSelected = selectedIds.has(doc.id);
                    return (
                      <tr
                        key={`tbl_${doc.id}`}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setContextMenu({
                            doc,
                            x: Math.min(e.clientX, window.innerWidth - 220),
                            y: Math.min(e.clientY, window.innerHeight - 290),
                          });
                        }}
                        className={`transition-colors ${
                          isSelected
                            ? 'bg-[#2563EB]/8'
                            : 'hover:bg-slate-50 dark:hover:bg-[#182135]'
                        }`}
                      >
                        {selectionMode && (
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => toggleSelectDoc(doc.id)}
                              aria-label={isSelected ? 'Deselect file' : 'Select file'}
                              className="text-[#2563EB]"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4 h-4" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400" />
                              )}
                            </button>
                          </td>
                        )}
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (selectionMode) {
                                toggleSelectDoc(doc.id);
                                return;
                              }
                              if (doc.isVaultLocked) {
                                setUnlockTarget(doc);
                                return;
                              }
                              onOpenDoc(doc);
                            }}
                            className="flex items-center gap-2.5 text-left min-w-0 max-w-md group"
                          >
                            <div className="w-7 h-8 rounded bg-slate-100 dark:bg-[#0D1322] border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                              {doc.isVaultLocked ? (
                                <Lock className="w-3.5 h-3.5 text-[#3B82F6]" />
                              ) : doc.thumbnailDataUrl ? (
                                <img
                                  src={doc.thumbnailDataUrl}
                                  alt=""
                                  loading="lazy"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <FileText className="w-3.5 h-3.5 text-rose-500" />
                              )}
                            </div>
                            <span className="font-semibold text-slate-900 dark:text-white truncate group-hover:text-[#2563EB] dark:group-hover:text-cyan-400">
                              {doc.name}
                            </span>
                          </button>
                        </td>
                        <td className="px-3 py-2 font-mono-nums text-slate-600 dark:text-slate-300">
                          {doc.pageCount}
                        </td>
                        <td className="px-3 py-2 font-mono-nums text-slate-600 dark:text-slate-300">
                          {formatBytes(doc.sizeBytes)}
                        </td>
                        <td className="px-3 py-2 font-mono-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatRelativeTime(doc.updatedAt, language)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {!selectionMode && (
                            <div className="inline-flex items-center gap-0.5">
                              {!doc.isTrashed && !doc.isVaultLocked && (
                                <button
                                  type="button"
                                  onClick={() => onEditDoc(doc)}
                                  title={t.files.editPdf}
                                  className="w-7 h-7 rounded hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-500 hover:text-[#2563EB] flex items-center justify-center"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onUpdateDoc({ ...doc, isStarred: !doc.isStarred })}
                                aria-label={doc.isStarred ? t.files.unstar : t.files.star}
                                className="w-7 h-7 rounded hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-400 hover:text-amber-500 flex items-center justify-center"
                              >
                                <Star
                                  className={`w-3.5 h-3.5 ${
                                    doc.isStarred ? 'fill-amber-400 text-amber-400' : ''
                                  }`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => setMenuDoc(doc)}
                                aria-label="More actions"
                                className="w-7 h-7 rounded hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center"
                              >
                                <MoreVertical className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Cards List (Always active in Mobile mode; shown when viewLayout === 'cards' in Desktop/Tablet) */}
          {(isMobileMode || viewLayout === 'cards') && (
            <div
              className={`grid gap-3 ${
                isDesktopMode ? 'grid-cols-3' : isMobileMode ? 'grid-cols-1' : 'grid-cols-2'
              }`}
            >
              {filteredDocs.map((doc) => {
                const isSelected = selectedIds.has(doc.id);
                return (
                  <div
                    key={doc.id}
                    onContextMenu={(e) => {
                      if (!isMobileMode) {
                        e.preventDefault();
                        setContextMenu({
                          doc,
                          x: Math.min(e.clientX, window.innerWidth - 220),
                          y: Math.min(e.clientY, window.innerHeight - 290),
                        });
                      }
                    }}
                    className={`flex items-center gap-3.5 p-3.5 rounded-xl bg-white dark:bg-[#111827] border transition-colors ${
                      isSelected
                        ? 'border-[#2563EB] bg-[#2563EB]/5'
                        : 'border-slate-200 dark:border-[#1E293B] hover:border-[#2563EB]/45'
                    }`}
                  >
                  {selectionMode && (
                    <button
                      type="button"
                      onClick={() => toggleSelectDoc(doc.id)}
                      aria-label={isSelected ? 'Deselect file' : 'Select file'}
                      className="min-h-[44px] min-w-[36px] flex items-center justify-center text-[#2563EB] shrink-0"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-5 h-5" />
                      ) : (
                        <Square className="w-5 h-5 text-slate-400" />
                      )}
                    </button>
                  )}

                  <button
                    onClick={() => {
                      if (selectionMode) {
                        toggleSelectDoc(doc.id);
                        return;
                      }
                      if (doc.isVaultLocked) {
                        setUnlockTarget(doc);
                        return;
                      }
                      onOpenDoc(doc);
                    }}
                    className="flex items-center gap-3.5 flex-1 min-w-0 text-left min-h-[68px]"
                  >
                    <div className="w-14 h-[72px] rounded-xl bg-white border border-slate-200 dark:border-slate-700/70 overflow-hidden relative flex items-center justify-center shrink-0">
                      {doc.isVaultLocked ? (
                        <Lock className="w-5 h-5 text-[#3B82F6]" />
                      ) : doc.thumbnailDataUrl ? (
                        <img
                          src={doc.thumbnailDataUrl}
                          alt={doc.name}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <FileText className="w-5 h-5 text-slate-400" />
                      )}
                      <span className="absolute bottom-1 left-1 px-1.5 py-[1px] rounded bg-rose-500 text-white text-[8.5px] font-extrabold tracking-wide">
                        PDF
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {doc.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-nums mt-1 truncate">
                        {formatBytes(doc.sizeBytes)} · {doc.pageCount}{' '}
                        {language === 'bn' ? 'পৃষ্ঠা' : 'pages'} ·{' '}
                        {formatRelativeTime(doc.updatedAt, language)}
                      </p>
                    </div>
                  </button>

                  {!selectionMode && (
                    <div className="flex items-center shrink-0">
                      <button
                        onClick={() => onUpdateDoc({ ...doc, isStarred: !doc.isStarred })}
                        aria-label={doc.isStarred ? t.files.unstar : t.files.star}
                        className="min-h-[44px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-amber-500"
                      >
                        <Star
                          className={`w-4 h-4 ${doc.isStarred ? 'fill-amber-400 text-amber-400' : ''}`}
                        />
                      </button>
                      <button
                        onClick={() => setMenuDoc(doc)}
                        aria-label="More actions"
                        className="min-h-[44px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1A243B]"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          )}
        </>
      )}

      {/* Desktop Right-Click Context Menu for Files */}
      {contextMenu && (
        <>
          <div
            className="fixed inset-0 z-[75]"
            onClick={() => setContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu(null);
            }}
          />
          <div
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="fixed z-[80] w-52 rounded-md bg-white dark:bg-[#1E2430] border border-slate-300 dark:border-[#323B4D] shadow-2xl py-1 text-[12px]"
          >
            {!contextMenu.doc.isTrashed ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const d = contextMenu.doc;
                    setContextMenu(null);
                    if (d.isVaultLocked) {
                      setUnlockTarget(d);
                    } else {
                      onOpenDoc(d);
                    }
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2 font-semibold"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'খুলুন' : 'Open PDF'}</span>
                </button>
                {!contextMenu.doc.isVaultLocked && (
                  <button
                    type="button"
                    onClick={() => {
                      const d = contextMenu.doc;
                      setContextMenu(null);
                      onEditDoc(d);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{t.files.editPdf}</span>
                  </button>
                )}
                <div className="my-1 border-t border-slate-200 dark:border-[#2C3546]" />
                <button
                  type="button"
                  onClick={() => {
                    const d = contextMenu.doc;
                    setContextMenu(null);
                    void onUpdateDoc({ ...d, isStarred: !d.isStarred });
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
                >
                  <Star className="w-3.5 h-3.5" />
                  <span>{contextMenu.doc.isStarred ? t.files.unstar : t.files.star}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = contextMenu.doc;
                    setContextMenu(null);
                    openRenameModal(d);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{t.files.rename}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = contextMenu.doc;
                    setContextMenu(null);
                    void onDuplicateDoc(d);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{t.files.duplicate}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = contextMenu.doc;
                    setContextMenu(null);
                    void saveBufferToDeviceStorage(d.pdfBytes, d.name, 'application/pdf');
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t.files.downloadToDevice}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = contextMenu.doc;
                    setContextMenu(null);
                    setInfoDoc(d);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
                >
                  <Info className="w-3.5 h-3.5" />
                  <span>{t.files.info}</span>
                </button>
                <div className="my-1 border-t border-slate-200 dark:border-[#2C3546]" />
                <button
                  type="button"
                  onClick={() => {
                    const d = contextMenu.doc;
                    setContextMenu(null);
                    void onUpdateDoc({ ...d, isTrashed: true, updatedAt: Date.now() });
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-rose-600 hover:text-white text-rose-500 flex items-center gap-2"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t.files.delete}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const d = contextMenu.doc;
                    setContextMenu(null);
                    void onUpdateDoc({ ...d, isTrashed: false, updatedAt: Date.now() });
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-[#3B82F6] flex items-center gap-2"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t.files.restore}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = contextMenu.doc;
                    setContextMenu(null);
                    void onDeleteForever(d.id);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-rose-600 hover:text-white text-rose-500 flex items-center gap-2"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t.files.deleteForever}</span>
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* Action Bottom Sheet */}
      {menuDoc && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setMenuDoc(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#121929] border-t sm:border border-slate-200 dark:border-[#1E293B] p-5 shadow-2xl space-y-1.5"
          >
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-2 sm:hidden" />
            <p className="font-display text-sm font-bold truncate px-2 pb-2 border-b border-slate-100 dark:border-[#1E293B] text-slate-900 dark:text-white">
              {menuDoc.name}
            </p>

            {!menuDoc.isTrashed ? (
              <>
                {!menuDoc.isVaultLocked && (
                  <button
                    onClick={() => {
                      const d = menuDoc;
                      setMenuDoc(null);
                      onEditDoc(d);
                    }}
                    className="w-full min-h-[46px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium hover:bg-slate-100 dark:hover:bg-[#1A243B]"
                  >
                    <Edit3 className="w-4 h-4 text-[#3B82F6]" /> {t.files.editPdf}
                  </button>
                )}
                <button
                  onClick={() => openRenameModal(menuDoc)}
                  className="w-full min-h-[46px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium hover:bg-slate-100 dark:hover:bg-[#1A243B]"
                >
                  <FileText className="w-4 h-4" /> {t.files.rename}
                </button>
                <button
                  onClick={async () => {
                    await onDuplicateDoc(menuDoc);
                    setMenuDoc(null);
                  }}
                  className="w-full min-h-[46px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium hover:bg-slate-100 dark:hover:bg-[#1A243B]"
                >
                  <Copy className="w-4 h-4" /> {t.files.duplicate}
                </button>
                <button
                  onClick={async () => {
                    const target = menuDoc;
                    setMenuDoc(null);
                    await saveBufferToDeviceStorage(target.pdfBytes, target.name, 'application/pdf');
                  }}
                  className="w-full min-h-[46px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium hover:bg-slate-100 dark:hover:bg-[#1A243B]"
                >
                  <Download className="w-4 h-4 text-[#3B82F6]" /> {t.files.downloadToDevice}
                </button>
                <button
                  onClick={async () => {
                    const target = menuDoc;
                    setMenuDoc(null);
                    await shareBufferNativeOrWeb(target.pdfBytes, target.name, 'application/pdf');
                    await onUpdateDoc({ ...target, isShared: true });
                  }}
                  className="w-full min-h-[46px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium hover:bg-slate-100 dark:hover:bg-[#1A243B]"
                >
                  <Share2 className="w-4 h-4" /> {t.files.share}
                </button>
                {folders.length > 0 && (
                  <div className="px-3 py-1.5">
                    <label className="text-xs text-slate-500 block mb-1">
                      {t.files.moveToFolder}
                    </label>
                    <select
                      value={menuDoc.folderId || ''}
                      onChange={async (e) => {
                        await onUpdateDoc({
                          ...menuDoc,
                          folderId: e.target.value || null,
                        });
                        setMenuDoc(null);
                      }}
                      className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1322] text-xs"
                    >
                      <option value="">{t.files.rootVault}</option>
                      {folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <button
                  onClick={() => {
                    setInfoDoc(menuDoc);
                    setMenuDoc(null);
                  }}
                  className="w-full min-h-[46px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium hover:bg-slate-100 dark:hover:bg-[#1A243B]"
                >
                  <Info className="w-4 h-4" /> {t.files.info} &amp; {t.files.versions}
                </button>
                <button
                  onClick={async () => {
                    await onUpdateDoc({ ...menuDoc, isTrashed: true });
                    setMenuDoc(null);
                  }}
                  className="w-full min-h-[46px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium text-rose-500 hover:bg-rose-500/10"
                >
                  <Trash2 className="w-4 h-4" /> {t.files.delete}
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={async () => {
                    await onUpdateDoc({ ...menuDoc, isTrashed: false });
                    setMenuDoc(null);
                  }}
                  className="w-full min-h-[46px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium text-[#3B82F6]"
                >
                  <RotateCcw className="w-4 h-4" /> {t.files.restore}
                </button>
                <button
                  onClick={async () => {
                    await onDeleteForever(menuDoc.id);
                    setMenuDoc(null);
                  }}
                  className="w-full min-h-[46px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium text-rose-500"
                >
                  <Trash2 className="w-4 h-4" /> {t.files.deleteForever}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* File Info & Version History Modal */}
      {infoDoc && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-5 shadow-2xl max-h-[80vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">{t.files.info}</h3>
              <button onClick={() => setInfoDoc(null)} className="min-h-[40px] min-w-[40px] flex items-center justify-center">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 font-mono-nums">
              <p>{language === 'bn' ? 'নাম' : 'Name'}: {infoDoc.name}</p>
              <p>{language === 'bn' ? 'উৎস' : 'Origin'}: {infoDoc.origin}</p>
              <p>{language === 'bn' ? 'পৃষ্ঠা' : 'Pages'}: {infoDoc.pageCount}</p>
              <p>{language === 'bn' ? 'আকার' : 'Size'}: {formatBytes(infoDoc.sizeBytes)}</p>
              <p>{language === 'bn' ? 'আপডেট' : 'Updated'}: {new Date(infoDoc.updatedAt).toLocaleString()}</p>
            </div>

            {!infoDoc.isVaultLocked && (
              <div
                className={`p-3 rounded-2xl border text-xs space-y-1.5 ${
                  infoDoc.sha256Seal && !infoHashChecking && infoLiveHash !== infoDoc.sha256Seal
                    ? 'bg-rose-500/8 border-rose-500/35'
                    : 'bg-emerald-500/8 border-emerald-500/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                    {infoDoc.sha256Seal && !infoHashChecking && infoLiveHash !== infoDoc.sha256Seal ? (
                      <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
                    ) : infoDoc.sha256Seal && !infoHashChecking && infoLiveHash === infoDoc.sha256Seal ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                    )}
                    <span>
                      {infoDoc.sha256Seal
                        ? infoHashChecking
                          ? language === 'bn'
                            ? 'অখণ্ডতা যাচাই হচ্ছে...'
                            : 'Verifying SHA-256 Integrity...'
                          : infoLiveHash === infoDoc.sha256Seal
                          ? language === 'bn'
                            ? 'SHA-256 যাচাইকৃত (অপরিবর্তিত)'
                            : 'Verified Unmodified'
                          : language === 'bn'
                          ? 'সতর্কতা: স্বাক্ষরের পর ফাইল পরিবর্তিত'
                          : 'Modified Since Signature'
                        : language === 'bn'
                        ? 'SHA-256 ফিঙ্গারপ্রিন্ট'
                        : 'SHA-256 Digest'}
                    </span>
                  </div>
                  {(infoLiveHash || infoDoc.sha256Seal) && (
                    <button
                      type="button"
                      onClick={() => {
                        const hex = infoLiveHash || infoDoc.sha256Seal;
                        if (!hex) return;
                        navigator.clipboard?.writeText(hex).then(() => {
                          setInfoHashCopied(true);
                          setTimeout(() => setInfoHashCopied(false), 1800);
                        }).catch(() => {});
                      }}
                      className="px-2 py-1 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white/80 dark:bg-[#0D1322] text-[11px] font-semibold flex items-center gap-1 shrink-0"
                    >
                      {infoHashCopied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      <span>{infoHashCopied ? (language === 'bn' ? 'কপি' : 'Copied') : 'Copy'}</span>
                    </button>
                  )}
                </div>
                {(infoDoc.sha256Seal || infoLiveHash) && (
                  <p className="break-all font-mono-nums text-[11px] text-slate-600 dark:text-slate-300">
                    {infoDoc.sha256Seal
                      ? `${language === 'bn' ? 'সিল' : 'Sealed'}: ${infoDoc.sha256Seal}`
                      : `SHA-256: ${infoLiveHash}`}
                  </p>
                )}
                {infoDoc.sha256Seal && !infoHashChecking && infoLiveHash && infoLiveHash !== infoDoc.sha256Seal && (
                  <p className="break-all font-mono-nums text-[11px] text-rose-500">
                    {language === 'bn' ? 'বর্তমান' : 'Current'}: {infoLiveHash}
                  </p>
                )}
              </div>
            )}

            <div className="border-t border-slate-100 dark:border-[#1E293B] pt-3">
              <h4 className="text-xs font-bold flex items-center gap-1.5 mb-2">
                <History className="w-4 h-4 text-[#3B82F6]" />
                {t.files.versions} ({infoDoc.versions.length})
              </h4>
              <div className="space-y-2">
                {infoDoc.versions.map((v, idx) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D1322] text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold truncate">
                        v{infoDoc.versions.length - idx} · {v.note}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono-nums">
                        {new Date(v.timestamp).toLocaleString()} · {formatBytes(v.sizeBytes)}
                      </p>
                    </div>
                    <button
                      onClick={() => downloadArrayBuffer(v.pdfBytes, `v${infoDoc.versions.length - idx}_${infoDoc.name}`)}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#3B82F6]"
                      aria-label="Download version"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Vault Unlock Modal */}
      {unlockTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-5 shadow-2xl space-y-3">
            <div className="flex items-center gap-2">
              <Unlock className="w-5 h-5 text-[#3B82F6]" />
              <h3 className="font-display text-base font-bold">{t.files.unlockVault}</h3>
            </div>
            <p className="text-xs text-slate-500 truncate">{unlockTarget.name}</p>
            <div className="relative">
              <input
                type={showUnlockPass ? 'text' : 'password'}
                value={unlockPass}
                onChange={(e) => setUnlockPass(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleUnlockSubmit();
                }}
                placeholder={language === 'bn' ? 'ভল্ট পাসওয়ার্ড দিন' : 'Enter Vault password'}
                autoFocus
                className="w-full min-h-[44px] pl-3 pr-11 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1322] text-sm"
              />
              <button
                type="button"
                onClick={() => setShowUnlockPass((v) => !v)}
                aria-label={showUnlockPass ? 'Hide password' : 'Show password'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                {showUnlockPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {unlockError && <p className="text-xs text-rose-500">{unlockError}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => {
                  setUnlockTarget(null);
                  setUnlockPass('');
                  setShowUnlockPass(false);
                  setUnlockError(null);
                }}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-[#1A243B] text-xs font-semibold"
              >
                {t.files.cancel}
              </button>
              <button
                onClick={handleUnlockSubmit}
                className="min-h-[44px] rounded-xl bg-[#3B82F6] text-white text-xs font-semibold"
              >
                {t.files.decryptOpen}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Document Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-5 shadow-2xl space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {t.files.rename}
            </h3>
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleRenameSubmit()}
              autoFocus
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1322] text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setRenameTarget(null)}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-[#1A243B] text-xs font-semibold"
              >
                {t.files.cancel}
              </button>
              <button
                onClick={handleRenameSubmit}
                disabled={!renameValue.trim()}
                className="min-h-[44px] rounded-xl bg-[#3B82F6] disabled:opacity-40 text-white text-xs font-semibold"
              >
                {t.files.saveName}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Folder Modal */}
      {showNewFolderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-5 shadow-2xl space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {t.files.newFolder}
            </h3>
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleNewFolderSubmit()}
              placeholder={language === 'bn' ? 'যেমন: বিল, ট্যাক্স, পড়াশোনা' : 'e.g. Invoices, Tax, Study'}
              autoFocus
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1322] text-sm"
            />
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-500">
                {language === 'bn' ? 'রঙ:' : 'Color:'}
              </span>
              <div className="flex items-center gap-1.5">
                {FOLDER_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewFolderColor(c)}
                    aria-label={`Select color ${c}`}
                    className={`w-6 h-6 rounded-full border-2 transition-transform ${
                      newFolderColor === c ? 'border-white scale-110 ring-2 ring-[#3B82F6]' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setShowNewFolderModal(false)}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-[#1A243B] text-xs font-semibold"
              >
                {t.files.cancel}
              </button>
              <button
                onClick={handleNewFolderSubmit}
                disabled={!newFolderName.trim()}
                className="min-h-[44px] rounded-xl bg-[#3B82F6] disabled:opacity-40 text-white text-xs font-semibold"
              >
                {t.files.createFolder}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit / Delete Folder Modal */}
      {editFolderTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {language === 'bn' ? 'ফোল্ডার পরিচালনা' : 'Manage Folder'}
              </h3>
              <button
                type="button"
                onClick={() => setEditFolderTarget(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={editFolderName}
              onChange={(e) => setEditFolderName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleSaveEditFolder()}
              autoFocus
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1322] text-sm"
            />
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-500">
                {language === 'bn' ? 'রঙ:' : 'Color:'}
              </span>
              <div className="flex items-center gap-1.5">
                {FOLDER_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setEditFolderColor(c)}
                    aria-label={`Select color ${c}`}
                    className={`w-6 h-6 rounded-full border-2 transition-transform ${
                      editFolderColor === c ? 'border-white scale-110 ring-2 ring-[#3B82F6]' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {onDeleteFolder && (
                <button
                  type="button"
                  onClick={() => void handleDeleteEditFolder()}
                  className="min-h-[44px] rounded-xl bg-rose-500/10 text-rose-500 text-xs font-bold flex items-center justify-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'ফোল্ডার মুছুন' : 'Delete Folder'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSaveEditFolder()}
                disabled={!editFolderName.trim()}
                className={`min-h-[44px] rounded-xl bg-[#3B82F6] disabled:opacity-40 text-white text-xs font-semibold ${
                  !onDeleteFolder ? 'col-span-2' : ''
                }`}
              >
                {t.files.saveName}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {language === 'bn'
                ? 'ফোল্ডার মুছলেও ভেতরের ফাইলগুলো নিরাপদে মূল ভল্টে থাকবে।'
                : 'Deleting a folder keeps all PDFs inside your Root Vault safely.'}
            </p>
          </div>
        </div>
      )}

      {/* Trash Confirmation Modal */}
      {confirmTrashAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-5 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {confirmTrashAction === 'empty'
                ? language === 'bn'
                  ? 'ট্র্যাশ খালি করবেন?'
                  : 'Empty Trash?'
                : language === 'bn'
                ? `${selectedDocs.length}টি ফাইল স্থায়ীভাবে মুছবেন?`
                : `Delete ${selectedDocs.length} file(s) permanently?`}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {language === 'bn'
                ? 'এই ফাইলগুলো এই ডিভাইস থেকে স্থায়ীভাবে মুছে যাবে এবং পুনরুদ্ধার করা যাবে না।'
                : 'These documents will be permanently deleted from this device and cannot be recovered.'}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => setConfirmTrashAction(null)}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-[#1A243B] text-xs font-semibold"
              >
                {t.files.cancel}
              </button>
              <button
                type="button"
                disabled={batchBusy}
                onClick={() =>
                  confirmTrashAction === 'empty'
                    ? void handleConfirmEmptyTrash()
                    : void handleBatchDeleteForever()
                }
                className="min-h-[44px] rounded-xl bg-rose-600 text-white text-xs font-bold"
              >
                {t.files.deleteForever}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Move to Folder Modal */}
      {showBatchMoveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-5 shadow-2xl space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {t.files.moveToFolder}
            </h3>
            <select
              value={batchTargetFolderId}
              onChange={(e) => setBatchTargetFolderId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1322] text-sm"
            >
              <option value="">{t.files.rootVault}</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setShowBatchMoveModal(false)}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-[#1A243B] text-xs font-semibold"
              >
                {t.files.cancel}
              </button>
              <button
                onClick={handleBatchMoveSubmit}
                disabled={batchBusy}
                className="min-h-[44px] rounded-xl bg-[#3B82F6] text-white text-xs font-semibold"
              >
                {t.files.batchMove}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
