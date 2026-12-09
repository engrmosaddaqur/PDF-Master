import React, { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Check,
  CheckSquare,
  CopyPlus,
  FilePlus2,
  FolderPlus,
  Hash,
  Loader2,
  RotateCw,
  Save,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import type { AppLanguage, DocumentRecord } from '../types';
import { getT } from '../i18n/translations';
import {
  applyBatesNumberingToPdf,
  cloneBuffer,
  getPdfDocumentInfo,
  insertPdfIntoDocument,
  organizePdfPages,
  renderPageThumbnail,
  splitPdfByMaxSize,
  type PageNumberPosition,
} from '../services/pdfEngine';
import { emitAppToast, saveBufferToDeviceStorage } from '../services/deviceFileActions';
import { PdfSourcePicker } from './PdfSourcePicker';

interface PageOrganizerViewProps {
  doc: DocumentRecord;
  allDocs: DocumentRecord[];
  language: AppLanguage;
  onClose: () => void;
  onSaveDocument: (updated: DocumentRecord) => Promise<void>;
  onCreateExtractedDoc: (newDoc: DocumentRecord) => Promise<void>;
  onImportDoc?: (doc: DocumentRecord) => Promise<void>;
}

interface PageTile {
  uid: string;
  sourcePageIndex: number | null; // null = new blank page
  rotationDelta: number;
  thumbUrl: string;
  label: string;
  selected: boolean;
}

export const PageOrganizerView: React.FC<PageOrganizerViewProps> = ({
  doc,
  allDocs,
  language,
  onClose,
  onSaveDocument,
  onCreateExtractedDoc,
  onImportDoc,
}) => {
  const t = getT(language);
  const [tiles, setTiles] = useState<PageTile[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showInsertPicker, setShowInsertPicker] = useState(false);
  const [workingBytes, setWorkingBytes] = useState<ArrayBuffer>(() => cloneBuffer(doc.pdfBytes));
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [moveModalFrom, setMoveModalFrom] = useState<number | null>(null);
  const [moveTargetInput, setMoveTargetInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<PageTile[][]>([]);
  const [lastClickedIdx, setLastClickedIdx] = useState<number | null>(null);
  const [externalDragOver, setExternalDragOver] = useState(false);

  // Bates Numbering modal state
  const [showBatesModal, setShowBatesModal] = useState(false);
  const [batesPrefix, setBatesPrefix] = useState('DOC-');
  const [batesSuffix, setBatesSuffix] = useState('');
  const [batesStart, setBatesStart] = useState(1);
  const [batesDigits, setBatesDigits] = useState(6);
  const [batesPosition, setBatesPosition] = useState<PageNumberPosition>('bottom-right');

  // Split by Max Size (MB) modal state
  const [showSplitSizeModal, setShowSplitSizeModal] = useState(false);
  const [splitMaxMb, setSplitMaxMb] = useState('5');

  const pushUndoSnapshot = (snapshot: PageTile[]) => {
    setUndoStack((prev) => [...prev.slice(-24), snapshot.map((t) => ({ ...t }))]);
  };

  const handleUndo = () => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setTiles(last);
      return prev.slice(0, -1);
    });
  };

  const loadSeqRef = useRef(0);

  const loadThumbnails = async (bytes: ArrayBuffer, count: number) => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    const list: PageTile[] = [];
    for (let i = 0; i < count; i++) {
      if (loadSeqRef.current !== seq) return;
      const thumb = await renderPageThumbnail(bytes, i + 1, 180).catch(() => '');
      list.push({
        uid: `tile_${i}_${Date.now()}`,
        sourcePageIndex: i,
        rotationDelta: 0,
        thumbUrl: thumb,
        label: `Page ${i + 1}`,
        selected: false,
      });
    }
    if (loadSeqRef.current !== seq) return;
    setTiles(list);
    setUndoStack([]);
    setLoading(false);
  };

  useEffect(() => {
    const freshBytes = cloneBuffer(doc.pdfBytes);
    setWorkingBytes(freshBytes);
    setErrorMsg(null);
    void loadThumbnails(freshBytes, doc.pageCount);
  }, [doc.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        if (e.key === 'Escape') {
          setMoveModalFrom(null);
          setShowInsertPicker(false);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!saving && tiles.length > 0) void handleSaveOrder();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (e.key === 'Escape') {
        if (moveModalFrom !== null) setMoveModalFrom(null);
        else if (showInsertPicker) setShowInsertPicker(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const selectedIndices = tiles
    .map((t, idx) => (t.selected ? idx : -1))
    .filter((i) => i !== -1);

  const allPagesSelected = tiles.length > 0 && selectedIndices.length === tiles.length;

  const toggleSelect = (idx: number, shiftKey = false) => {
    if (shiftKey && lastClickedIdx !== null && lastClickedIdx >= 0 && lastClickedIdx < tiles.length) {
      const start = Math.min(lastClickedIdx, idx);
      const end = Math.max(lastClickedIdx, idx);
      setTiles((prev) =>
        prev.map((t, i) => (i >= start && i <= end ? { ...t, selected: true } : t))
      );
      setLastClickedIdx(idx);
      return;
    }
    setTiles((prev) =>
      prev.map((t, i) => (i === idx ? { ...t, selected: !t.selected } : t))
    );
    setLastClickedIdx(idx);
  };

  const toggleSelectAll = () => {
    const nextVal = !allPagesSelected;
    setTiles((prev) => prev.map((t) => ({ ...t, selected: nextVal })));
  };

  const selectOddOrEven = (parity: 'odd' | 'even') => {
    setTiles((prev) =>
      prev.map((t, i) => ({
        ...t,
        selected: parity === 'odd' ? (i + 1) % 2 === 1 : (i + 1) % 2 === 0,
      }))
    );
  };

  const handleAddBlank = () => {
    pushUndoSnapshot(tiles);
    setTiles((prev) => [
      ...prev,
      {
        uid: `blank_${Date.now()}`,
        sourcePageIndex: null,
        rotationDelta: 0,
        thumbUrl: '',
        label: 'Blank Page',
        selected: false,
      },
    ]);
  };

  const handleDuplicateSelected = () => {
    if (selectedIndices.length === 0) return;
    pushUndoSnapshot(tiles);
    const next: PageTile[] = [];
    tiles.forEach((t) => {
      next.push(t);
      if (t.selected) {
        next.push({
          ...t,
          uid: `dup_${Date.now()}_${Math.random()}`,
          selected: false,
          label: `${t.label} (Copy)`,
        });
      }
    });
    setTiles(next);
  };

  const handleDeleteSelected = () => {
    if (selectedIndices.length === 0 || selectedIndices.length >= tiles.length) return;
    pushUndoSnapshot(tiles);
    setTiles((prev) => prev.filter((t) => !t.selected));
  };

  const handleRotateSelected = () => {
    if (selectedIndices.length === 0) return;
    pushUndoSnapshot(tiles);
    setTiles((prev) =>
      prev.map((t) =>
        t.selected ? { ...t, rotationDelta: (t.rotationDelta + 90) % 360 } : t
      )
    );
  };

  const moveTile = (from: number, to: number) => {
    if (to < 0 || to >= tiles.length || from === to) return;
    pushUndoSnapshot(tiles);
    const copy = [...tiles];
    const [item] = copy.splice(from, 1);
    copy.splice(to, 0, item);
    setTiles(copy);
  };

  const handleMoveToNumber = () => {
    if (selectedIndices.length !== 1) return;
    const from = selectedIndices[0];
    setMoveModalFrom(from);
    setMoveTargetInput(String(from + 1));
  };

  const confirmMoveToNumber = () => {
    if (moveModalFrom === null) return;
    const target = Math.max(1, Math.min(tiles.length, parseInt(moveTargetInput, 10) || moveModalFrom + 1)) - 1;
    moveTile(moveModalFrom, target);
    setMoveModalFrom(null);
  };

  const handleInsertFromOtherPdf = async (other: DocumentRecord) => {
    setShowInsertPicker(false);
    setSaving(true);
    setErrorMsg(null);
    try {
      const currentPlan = tiles.map((t) => ({
        sourcePageIndex: t.sourcePageIndex,
        rotationDelta: t.rotationDelta,
        insertBlank: t.sourcePageIndex === null,
      }));
      const currentBytes =
        currentPlan.length > 0 ? await organizePdfPages(workingBytes, currentPlan) : workingBytes;
      const merged = await insertPdfIntoDocument(currentBytes, other.pdfBytes, currentPlan.length);
      const info = await getPdfDocumentInfo(merged);
      setWorkingBytes(merged);
      await loadThumbnails(merged, info.pageCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to insert pages from selected PDF.');
    } finally {
      setSaving(false);
    }
  };

  const handleExternalPdfDrop = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const pdfFiles = Array.from(files).filter(
      (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
    );
    if (pdfFiles.length === 0) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const currentPlan = tiles.map((t) => ({
        sourcePageIndex: t.sourcePageIndex,
        rotationDelta: t.rotationDelta,
        insertBlank: t.sourcePageIndex === null,
      }));
      let currentBytes =
        currentPlan.length > 0 ? await organizePdfPages(workingBytes, currentPlan) : workingBytes;
      let currentInfo = await getPdfDocumentInfo(currentBytes);
      for (const f of pdfFiles) {
        const ab = await f.arrayBuffer();
        currentBytes = await insertPdfIntoDocument(currentBytes, ab, currentInfo.pageCount);
        currentInfo = await getPdfDocumentInfo(currentBytes);
      }
      setWorkingBytes(currentBytes);
      await loadThumbnails(currentBytes, currentInfo.pageCount);
      emitAppToast({
        message:
          language === 'bn'
            ? `${pdfFiles.length}টি পিডিএফ পৃষ্ঠা যোগ করা হয়েছে`
            : `Inserted pages from ${pdfFiles.length} PDF file(s)`,
        variant: 'success',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import dropped PDF.');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyBatesNumbering = async () => {
    if (tiles.length === 0 || saving) return;
    setShowBatesModal(false);
    setSaving(true);
    setErrorMsg(null);
    try {
      const currentPlan = tiles.map((t) => ({
        sourcePageIndex: t.sourcePageIndex,
        rotationDelta: t.rotationDelta,
        insertBlank: t.sourcePageIndex === null,
      }));
      const prepared = await organizePdfPages(workingBytes, currentPlan);
      const stamped = await applyBatesNumberingToPdf(prepared, {
        prefix: batesPrefix,
        suffix: batesSuffix,
        startNumber: Math.max(0, batesStart),
        digits: Math.max(1, Math.min(10, batesDigits)),
        position: batesPosition,
      });
      const info = await getPdfDocumentInfo(stamped);
      setWorkingBytes(stamped);
      await loadThumbnails(stamped, info.pageCount);
      emitAppToast({
        message:
          language === 'bn'
            ? `${info.pageCount} পৃষ্ঠায় বেটস নম্বর যোগ হয়েছে`
            : `Applied Bates numbering across ${info.pageCount} pages`,
        variant: 'success',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to apply Bates numbering.');
    } finally {
      setSaving(false);
    }
  };

  const handleSplitByMaxSize = async () => {
    const mb = Math.max(0.25, parseFloat(splitMaxMb) || 5);
    if (tiles.length === 0 || saving) return;
    setShowSplitSizeModal(false);
    setSaving(true);
    setErrorMsg(null);
    try {
      const currentPlan = tiles.map((t) => ({
        sourcePageIndex: t.sourcePageIndex,
        rotationDelta: t.rotationDelta,
        insertBlank: t.sourcePageIndex === null,
      }));
      const prepared = await organizePdfPages(workingBytes, currentPlan);
      const parts = await splitPdfByMaxSize(prepared, Math.round(mb * 1024 * 1024));
      const base = doc.name.replace(/\.pdf$/i, '');

      if (parts.length <= 1) {
        const singleBytes = parts[0] || prepared;
        await saveBufferToDeviceStorage(singleBytes, `${base}_part1.pdf`, 'application/pdf');
        emitAppToast({
          message:
            language === 'bn'
              ? `ফাইলটি ইতিমধ্যেই ${mb} MB-এর নিচে রয়েছে`
              : `Document already fits in 1 file under ${mb} MB`,
          variant: 'info',
        });
        return;
      }

      const zip = new JSZip();
      for (let i = 0; i < parts.length; i++) {
        const partBytes = parts[i];
        const partName = `${base}_part${i + 1}.pdf`;
        zip.file(partName, new Uint8Array(partBytes));
        if (i < 8) {
          const info = await getPdfDocumentInfo(partBytes).catch(() => ({ pageCount: 1 }));
          const thumb = await renderPageThumbnail(partBytes, 1, 180).catch(() => undefined);
          const now = Date.now() + i;
          await onCreateExtractedDoc({
            ...doc,
            id: `doc_split_${now}`,
            name: partName,
            origin: 'edited',
            createdAt: now,
            updatedAt: now,
            lastOpenedAt: now,
            sizeBytes: partBytes.byteLength,
            pageCount: info.pageCount,
            isStarred: false,
            isShared: false,
            bookmarks: [],
            lastReadPage: 1,
            basePdfBytes: undefined,
            editorState: undefined,
            editableHtml: undefined,
            wordSettings: undefined,
            sha256Seal: undefined,
            thumbnailDataUrl: thumb,
            pdfBytes: cloneBuffer(partBytes),
            versions: [
              {
                id: `ver_${now}`,
                timestamp: now,
                note: `Split part ${i + 1}/${parts.length} (<= ${mb} MB)`,
                sizeBytes: partBytes.byteLength,
                pdfBytes: cloneBuffer(partBytes),
              },
            ],
          });
        }
      }
      const zipBuf = await zip.generateAsync({ type: 'arraybuffer' });
      await saveBufferToDeviceStorage(zipBuf, `${base}_split_${mb}MB.zip`, 'application/zip');
      emitAppToast({
        message:
          language === 'bn'
            ? `${parts.length}টি অংশে ভাগ করে ZIP ও ভল্টে সেভ হয়েছে`
            : `Split into ${parts.length} parts (<= ${mb} MB) and exported ZIP`,
        variant: 'success',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to split PDF by max size.');
    } finally {
      setSaving(false);
    }
  };

  const handleExtractSelected = async () => {
    const selectedTiles = tiles.filter((t) => t.selected);
    if (selectedTiles.length === 0) return;

    setSaving(true);
    setErrorMsg(null);
    try {
      const plan = selectedTiles.map((t) => ({
        sourcePageIndex: t.sourcePageIndex,
        rotationDelta: t.rotationDelta,
        insertBlank: t.sourcePageIndex === null,
      }));
      const extracted = await organizePdfPages(workingBytes, plan);
      const thumb = await renderPageThumbnail(extracted, 1, 200).catch(() => undefined);
      const now = Date.now();
      await onCreateExtractedDoc({
        ...doc,
        id: `doc_ext_${now}`,
        name: `${doc.name.replace(/\.pdf$/i, '')}_extracted.pdf`,
        origin: 'edited',
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now,
        sizeBytes: extracted.byteLength,
        pageCount: selectedTiles.length,
        isStarred: false,
        isShared: false,
        bookmarks: [],
        lastReadPage: 1,
        basePdfBytes: undefined,
        editorState: undefined,
        editableHtml: undefined,
        wordSettings: undefined,
        sha256Seal: undefined,
        thumbnailDataUrl: thumb,
        pdfBytes: cloneBuffer(extracted),
        versions: [
          {
            id: `ver_${now}`,
            timestamp: now,
            note: `Extracted ${selectedTiles.length} pages`,
            sizeBytes: extracted.byteLength,
            pdfBytes: cloneBuffer(extracted),
          },
        ],
      });
      emitAppToast({
        message:
          language === 'bn'
            ? `${selectedTiles.length}টি পৃষ্ঠা আলাদা করে ভল্টে সেভ হয়েছে`
            : `Extracted ${selectedTiles.length} page(s) as a new PDF`,
        variant: 'success',
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to extract selected pages.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOrder = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const plan = tiles.map((t) => ({
        sourcePageIndex: t.sourcePageIndex,
        rotationDelta: t.rotationDelta,
        insertBlank: t.sourcePageIndex === null,
      }));
      const outBytes = await organizePdfPages(workingBytes, plan);
      const thumb = await renderPageThumbnail(outBytes, 1, 200).catch(() => doc.thumbnailDataUrl);
      const now = Date.now();
      await onSaveDocument({
        ...doc,
        origin: 'edited',
        updatedAt: now,
        pageCount: tiles.length,
        sizeBytes: outBytes.byteLength,
        thumbnailDataUrl: thumb,
        pdfBytes: cloneBuffer(outBytes),
        basePdfBytes: undefined,
        editorState: undefined,
        versions: [
          {
            id: `ver_${now}`,
            timestamp: now,
            note: `Reorganized pages (${tiles.length} pages)`,
            sizeBytes: outBytes.byteLength,
            pdfBytes: cloneBuffer(outBytes),
          },
          ...doc.versions,
        ],
      });
      emitAppToast({
        message:
          language === 'bn'
            ? `সাজানো পৃষ্ঠা (${tiles.length}p) সেভ হয়েছে`
            : `Saved updated page layout (${tiles.length} pages)`,
        variant: 'success',
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save organized PDF.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-x-0 bottom-[var(--pm-desktop-bottom,0px)] top-[var(--pm-desktop-top,0px)] z-40 flex flex-col bg-[#F8FAFC] dark:bg-[#0B1120]">
      <header className="flex items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-[#171B24] border-b border-slate-200 dark:border-[#272F3D] shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-sm font-bold text-[#142B4A] dark:text-white truncate">
              {t.organizer.title}
            </h1>
            <p className="text-[11px] font-mono-nums text-slate-500">
              {tiles.length} {language === 'bn' ? 'পৃষ্ঠা' : 'pages'} · {selectedIndices.length}{' '}
              {language === 'bn' ? 'নির্বাচিত' : 'selected'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {undoStack.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              title={language === 'bn' ? 'পূর্বাবস্থায় ফিরুন' : 'Undo'}
              className="min-h-[44px] px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 text-slate-700 dark:text-slate-200"
            >
              <Undo2 className="w-4 h-4" />
              <span className="hidden sm:inline">{language === 'bn' ? 'আনডু' : 'Undo'}</span>
            </button>
          )}
          <div className="hidden sm:flex items-center gap-1">
            <button
              type="button"
              onClick={() => selectOddOrEven('odd')}
              disabled={tiles.length === 0}
              className="min-h-[44px] px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
            >
              {language === 'bn' ? 'বিজোড়' : 'Odd'}
            </button>
            <button
              type="button"
              onClick={() => selectOddOrEven('even')}
              disabled={tiles.length < 2}
              className="min-h-[44px] px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
            >
              {language === 'bn' ? 'জোড়' : 'Even'}
            </button>
          </div>
          <button
            type="button"
            onClick={toggleSelectAll}
            disabled={tiles.length === 0}
            className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors disabled:opacity-40 ${
              allPagesSelected
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            <CheckSquare className="w-4 h-4" />
            <span>{allPagesSelected ? t.organizer.deselectAll : t.organizer.selectAll}</span>
          </button>
          <button
            onClick={handleSaveOrder}
            disabled={saving || tiles.length === 0}
            className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-blue-600 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? t.organizer.applying : t.organizer.saveChanges}</span>
          </button>
        </div>
      </header>

      <div
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            setExternalDragOver(true);
          }
        }}
        onDragLeave={() => setExternalDragOver(false)}
        onDrop={(e) => {
          if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
            e.preventDefault();
            setExternalDragOver(false);
            void handleExternalPdfDrop(e.dataTransfer.files);
          }
        }}
        className={`flex-1 overflow-y-auto p-4 relative transition-colors ${
          externalDragOver ? 'bg-[#2563EB]/10 ring-2 ring-inset ring-[#2563EB]' : ''
        }`}
      >
        {externalDragOver && (
          <div className="max-w-6xl mx-auto mb-3 p-3 rounded-xl bg-[#2563EB] text-white text-xs font-semibold flex items-center justify-center gap-2 shadow">
            <Upload className="w-4 h-4" />
            <span>
              {language === 'bn'
                ? 'পিডিএফ পৃষ্ঠা যুক্ত করতে এখানে ছাড়ুন'
                : 'Drop PDF files here to append pages'}
            </span>
          </div>
        )}
        {!loading && tiles.length > 0 && (
          <div className="max-w-6xl mx-auto mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {selectedIndices.length === 0
                ? language === 'bn'
                  ? 'ট্যাপ বা Shift+ট্যাপ করে একাধিক পৃষ্ঠা নির্বাচন করুন · ড্র্যাগ বা অন্য পিডিএফ ড্রপ করুন'
                  : 'Click or Shift+Click to select ranges · Drag tiles to reorder · Drop PDF files to append'
                : language === 'bn'
                ? `${selectedIndices.length}টি পৃষ্ঠা নির্বাচিত`
                : `${selectedIndices.length} page(s) selected`}
            </span>
            <div className="flex sm:hidden items-center gap-1.5">
              <button
                type="button"
                onClick={() => selectOddOrEven('odd')}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                {language === 'bn' ? 'বিজোড়' : 'Odd'}
              </button>
              <button
                type="button"
                onClick={() => selectOddOrEven('even')}
                disabled={tiles.length < 2}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
              >
                {language === 'bn' ? 'জোড়' : 'Even'}
              </button>
            </div>
          </div>
        )}
        {errorMsg && (
          <div className="max-w-6xl mx-auto mb-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="font-semibold underline shrink-0"
            >
              {language === 'bn' ? 'বন্ধ করুন' : 'Dismiss'}
            </button>
          </div>
        )}
        {loading ? (
          <div className="py-20 text-center text-sm text-slate-500">
            {t.organizer.loadingThumbs}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 max-w-6xl mx-auto">
            {tiles.map((tile, idx) => (
              <div
                key={tile.uid}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) return;
                  if (dragIndex !== null) moveTile(dragIndex, idx);
                  setDragIndex(null);
                }}
                onClick={(e) => toggleSelect(idx, e.shiftKey)}
                className={`relative rounded-2xl p-2.5 bg-white dark:bg-slate-900 border-2 transition-all cursor-pointer select-none ${
                  tile.selected
                    ? 'border-[#2563EB] shadow-md'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-mono-nums font-bold text-slate-600 dark:text-slate-300">
                    #{idx + 1}
                  </span>
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center border ${
                      tile.selected
                        ? 'bg-[#2563EB] border-[#2563EB] text-white'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {tile.selected && <Check className="w-3.5 h-3.5" />}
                  </div>
                </div>

                <div className="aspect-[3/4] rounded-xl bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center">
                  {tile.thumbUrl ? (
                    <img
                      src={tile.thumbUrl}
                      alt={tile.label}
                      style={{ transform: `rotate(${tile.rotationDelta}deg)` }}
                      className="w-full h-full object-contain transition-transform"
                    />
                  ) : (
                    <span className="text-xs text-slate-400">
                      {language === 'bn' ? 'খালি A4' : 'Blank A4'}
                    </span>
                  )}
                </div>

                <div
                  className="mt-2 flex items-center justify-between gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    onClick={() => moveTile(idx, idx - 1)}
                    disabled={idx === 0}
                    aria-label="Move page earlier"
                    className="min-h-[36px] flex-1 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-30 flex items-center justify-center"
                  >
                    <ArrowUp className="w-3.5 h-3.5 -rotate-90" />
                  </button>
                  <button
                    onClick={() => moveTile(idx, idx + 1)}
                    disabled={idx === tiles.length - 1}
                    aria-label="Move page later"
                    className="min-h-[36px] flex-1 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-30 flex items-center justify-center"
                  >
                    <ArrowDown className="w-3.5 h-3.5 -rotate-90" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Page Action Dock */}
      <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-3 py-2.5 pb-safe flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
        <button
          onClick={handleAddBlank}
          className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <FilePlus2 className="w-4 h-4 text-[#2563EB]" />
          {t.organizer.blankPage}
        </button>
        <button
          onClick={() => setShowInsertPicker(true)}
          className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <FolderPlus className="w-4 h-4 text-[#2563EB]" />
          {t.organizer.insertPdf}
        </button>
        <button
          onClick={handleRotateSelected}
          disabled={selectedIndices.length === 0}
          className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <RotateCw className="w-4 h-4" />
          {t.organizer.rotate}
        </button>
        <button
          onClick={handleDuplicateSelected}
          disabled={selectedIndices.length === 0}
          className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <CopyPlus className="w-4 h-4" />
          {t.organizer.duplicate}
        </button>
        <button
          onClick={handleExtractSelected}
          disabled={selectedIndices.length === 0}
          className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Scissors className="w-4 h-4" />
          {t.organizer.extract}
        </button>
        <button
          onClick={() => setShowBatesModal(true)}
          disabled={tiles.length === 0}
          className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Hash className="w-4 h-4 text-[#2563EB]" />
          {language === 'bn' ? 'বেটস নম্বর' : 'Bates Stamp'}
        </button>
        <button
          onClick={() => setShowSplitSizeModal(true)}
          disabled={tiles.length === 0}
          className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <SlidersHorizontal className="w-4 h-4 text-[#06B6D4]" />
          {language === 'bn' ? 'সাইজ স্প্লিট' : 'Split by MB'}
        </button>
        {selectedIndices.length === 1 && (
          <button
            onClick={handleMoveToNumber}
            className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            {t.organizer.moveTo}
          </button>
        )}
        <button
          onClick={handleDeleteSelected}
          disabled={selectedIndices.length === 0 || selectedIndices.length >= tiles.length}
          className="min-h-[44px] px-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Trash2 className="w-4 h-4" />
          {t.organizer.delete}
        </button>
      </div>

      {/* Insert from Device Storage or Recent PDFs Picker */}
      {showInsertPicker && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 shadow-2xl max-h-[82vh] flex flex-col">
            <h3 className="font-display text-base font-bold mb-3">
              {language === 'bn'
                ? 'অন্য পিডিএফ থেকে পৃষ্ঠা যোগ করুন'
                : 'Insert Pages from Another PDF'}
            </h3>
            <div className="flex-1 overflow-y-auto pr-0.5">
              <PdfSourcePicker
                language={language}
                docs={allDocs}
                excludeDocId={doc.id}
                maxListHeightClass="max-h-60"
                onImportDoc={onImportDoc}
                onSelectDoc={(other) => void handleInsertFromOtherPdf(other)}
              />
            </div>
            <button
              onClick={() => setShowInsertPicker(false)}
              className="mt-3 w-full min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-semibold"
            >
              {language === 'bn' ? 'বাতিল' : 'Cancel'}
            </button>
          </div>
        </div>
      )}

      {/* Move Page Position Modal */}
      {moveModalFrom !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
          <div className="w-full max-w-xs rounded-3xl bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-3">
            <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white">
              {t.organizer.movePageTitle} #{moveModalFrom + 1}
            </h3>
            <p className="text-xs text-slate-500">
              {t.organizer.movePrompt} (1 – {tiles.length})
            </p>
            <input
              type="number"
              min={1}
              max={tiles.length}
              value={moveTargetInput}
              onChange={(e) => setMoveTargetInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && confirmMoveToNumber()}
              autoFocus
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono-nums"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setMoveModalFrom(null)}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
              >
                {t.organizer.cancel}
              </button>
              <button
                onClick={confirmMoveToNumber}
                className="min-h-[44px] rounded-xl bg-[#2563EB] text-white text-xs font-semibold"
              >
                {t.organizer.moveAction}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bates Numbering Modal */}
      {showBatesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-3 text-xs">
            <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white">
              {language === 'bn' ? 'বেটস নম্বর স্ট্যাম্প (Bates Numbering)' : 'Bates Numbering Stamp'}
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold mb-1">{language === 'bn' ? 'প্রিফিক্স' : 'Prefix'}</label>
                <input
                  type="text"
                  value={batesPrefix}
                  onChange={(e) => setBatesPrefix(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{language === 'bn' ? 'সাফিক্স' : 'Suffix'}</label>
                <input
                  type="text"
                  value={batesSuffix}
                  onChange={(e) => setBatesSuffix(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold mb-1">{language === 'bn' ? 'শুরুর সংখ্যা' : 'Start #'} </label>
                <input
                  type="number"
                  min={0}
                  value={batesStart}
                  onChange={(e) => setBatesStart(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-nums"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{language === 'bn' ? 'ডিজিট সংখ্যা' : 'Digits'}</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={batesDigits}
                  onChange={(e) => setBatesDigits(Math.max(1, Math.min(10, Number(e.target.value) || 6)))}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-nums"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">{language === 'bn' ? 'অবস্থান' : 'Placement'}</label>
              <select
                value={batesPosition}
                onChange={(e) => setBatesPosition(e.target.value as PageNumberPosition)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="bottom-right">Bottom Right</option>
                <option value="bottom-center">Bottom Center</option>
                <option value="bottom-left">Bottom Left</option>
                <option value="top-right">Top Right</option>
                <option value="top-center">Top Center</option>
                <option value="top-left">Top Left</option>
              </select>
            </div>
            <div className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-center font-mono font-bold text-[#2563EB]">
              {language === 'bn' ? 'নমুনা: ' : 'Preview: '}
              {`${batesPrefix}${String(batesStart).padStart(batesDigits, '0')}${batesSuffix}`}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setShowBatesModal(false)}
                className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 font-semibold"
              >
                {t.organizer.cancel}
              </button>
              <button
                onClick={() => void handleApplyBatesNumbering()}
                className="min-h-[42px] rounded-xl bg-[#2563EB] text-white font-semibold"
              >
                {language === 'bn' ? 'প্রয়োগ করুন' : 'Apply Stamp'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Split by Max File Size (MB) Modal */}
      {showSplitSizeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
          <div className="w-full max-w-xs rounded-3xl bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-3 text-xs">
            <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white">
              {language === 'bn' ? 'সর্বোচ্চ ফাইল সাইজ অনুযায়ী ভাগ করুন' : 'Split PDF by Max File Size'}
            </h3>
            <p className="text-slate-500">
              {language === 'bn'
                ? 'প্রতিটি অংশের সর্বোচ্চ আকার (MB) নির্ধারণ করুন।'
                : 'Target maximum size per output PDF chunk (MB).'}
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {['2', '5', '10', '20'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSplitMaxMb(preset)}
                  className={`py-2 rounded-xl font-mono-nums font-semibold border ${
                    splitMaxMb === preset
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {preset} MB
                </button>
              ))}
            </div>
            <input
              type="number"
              min={0.5}
              step={0.5}
              value={splitMaxMb}
              onChange={(e) => setSplitMaxMb(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-nums"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setShowSplitSizeModal(false)}
                className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 font-semibold"
              >
                {t.organizer.cancel}
              </button>
              <button
                onClick={() => void handleSplitByMaxSize()}
                className="min-h-[42px] rounded-xl bg-[#2563EB] text-white font-semibold"
              >
                {language === 'bn' ? 'ভাগ ও এক্সপোর্ট' : 'Split & Export'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
