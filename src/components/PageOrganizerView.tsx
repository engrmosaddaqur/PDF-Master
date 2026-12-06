import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Check,
  CheckSquare,
  CopyPlus,
  FilePlus2,
  FolderPlus,
  Loader2,
  RotateCw,
  Save,
  Scissors,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { AppLanguage, DocumentRecord } from '../types';
import { getT } from '../i18n/translations';
import {
  cloneBuffer,
  getPdfDocumentInfo,
  insertPdfIntoDocument,
  organizePdfPages,
  renderPageThumbnail,
} from '../services/pdfEngine';
import { emitAppToast } from '../services/deviceFileActions';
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

  const loadThumbnails = async (bytes: ArrayBuffer, count: number) => {
    setLoading(true);
    const list: PageTile[] = [];
    for (let i = 0; i < count; i++) {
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
    setTiles(list);
    setUndoStack([]);
    setLoading(false);
  };

  useEffect(() => {
    loadThumbnails(workingBytes, doc.pageCount);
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

  const toggleSelect = (idx: number) => {
    setTiles((prev) =>
      prev.map((t, i) => (i === idx ? { ...t, selected: !t.selected } : t))
    );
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

      <div className="flex-1 overflow-y-auto p-4">
        {!loading && tiles.length > 0 && (
          <div className="max-w-6xl mx-auto mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {selectedIndices.length === 0
                ? language === 'bn'
                  ? 'রোটেট, ডুপ্লিকেট বা ডিলিট করতে পৃষ্ঠায় ট্যাপ করে নির্বাচন করুন · ড্র্যাগ বা তীর দিয়ে ক্রম বদলান'
                  : 'Tap pages to select for Rotate, Duplicate, Extract, or Delete · Drag or use arrows to reorder'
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
                onDrop={() => {
                  if (dragIndex !== null) moveTile(dragIndex, idx);
                  setDragIndex(null);
                }}
                onClick={() => toggleSelect(idx)}
                className={`relative rounded-2xl p-2.5 bg-white dark:bg-slate-900 border-2 transition-all cursor-pointer ${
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
    </div>
  );
};
