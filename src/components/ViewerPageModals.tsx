import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  FileOutput,
  FilePlus2,
  Hash,
  ImagePlus,
  Loader2,
  MoveRight,
  Plus,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AppLanguage, DocumentRecord } from '../types';
import type { BlankPageSizeSpec, PageNumberPosition } from '../services/pdfEngine';
import { parsePageSelectionSpec } from '../services/pdfEngine';
import { PdfSourcePicker } from './PdfSourcePicker';

export interface InsertModalInitialConfig {
  mode: 'blank' | 'pdf' | 'image';
  anchorPage: number;
  position: 'before' | 'after';
}

export interface InsertPageModalProps {
  open: boolean;
  config: InsertModalInitialConfig;
  pageCount: number;
  currentDocId: string;
  allDocs: DocumentRecord[];
  busy: boolean;
  language: AppLanguage;
  onClose: () => void;
  onInsertBlank: (args: {
    atIndex: number;
    count: number;
    size: BlankPageSizeSpec;
  }) => Promise<void>;
  onInsertPdf: (args: {
    atIndex: number;
    sourceDoc: DocumentRecord;
    pageRangeSpec: string;
  }) => Promise<void>;
  onInsertImages: (args: {
    atIndex: number;
    files: File[];
    fitMode: 'a4-fit' | 'auto';
  }) => Promise<void>;
}

export const InsertPageModal: React.FC<InsertPageModalProps> = ({
  open,
  config,
  pageCount,
  currentDocId,
  allDocs,
  busy,
  language,
  onClose,
  onInsertBlank,
  onInsertPdf,
  onInsertImages,
}) => {
  const [mode, setMode] = useState<'blank' | 'pdf' | 'image'>(config.mode);
  const [placement, setPlacement] = useState<'before' | 'after' | 'start' | 'end'>(config.position);
  const [anchorPage, setAnchorPage] = useState(config.anchorPage);
  const [blankCount, setBlankCount] = useState(1);
  const [blankSize, setBlankSize] = useState<'match-target' | 'a4' | 'letter'>('match-target');
  const [selectedSourceDoc, setSelectedSourceDoc] = useState<DocumentRecord | null>(null);
  const [pdfRangeSpec, setPdfRangeSpec] = useState('');
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [imageFitMode, setImageFitMode] = useState<'a4-fit' | 'auto'>('a4-fit');

  useEffect(() => {
    if (!open) return;
    setMode(config.mode);
    setPlacement(config.position);
    setAnchorPage(Math.max(1, Math.min(pageCount, config.anchorPage)));
    setBlankCount(1);
    setBlankSize('match-target');
    setSelectedSourceDoc(null);
    setPdfRangeSpec('');
    setImageFiles([]);
  }, [open, config.mode, config.position, config.anchorPage, pageCount]);

  if (!open) return null;

  const computeAtIndex = () => {
    if (placement === 'start') return 0;
    if (placement === 'end') return pageCount;
    const safeAnchor = Math.max(1, Math.min(pageCount, anchorPage));
    return placement === 'before' ? safeAnchor - 1 : safeAnchor;
  };

  const canSubmit =
    !busy &&
    (mode === 'blank' ||
      (mode === 'pdf' && selectedSourceDoc !== null) ||
      (mode === 'image' && imageFiles.length > 0));

  const handleSubmit = async () => {
    if (!canSubmit) return;
    const atIndex = computeAtIndex();
    if (mode === 'blank') {
      await onInsertBlank({ atIndex, count: blankCount, size: blankSize });
    } else if (mode === 'pdf' && selectedSourceDoc) {
      await onInsertPdf({ atIndex, sourceDoc: selectedSourceDoc, pageRangeSpec: pdfRangeSpec });
    } else if (mode === 'image' && imageFiles.length > 0) {
      await onInsertImages({ atIndex, files: imageFiles, fitMode: imageFitMode });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl max-h-[90vh] flex flex-col gap-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#2563EB]" />
            <span>{language === 'bn' ? 'নতুন পৃষ্ঠা যুক্ত করুন' : 'Insert Pages'}</span>
          </h3>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close insert dialog"
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source Mode Switch */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setMode('blank')}
            className={`h-9 rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'blank'
                ? 'bg-white dark:bg-slate-900 text-[#2563EB] shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>{language === 'bn' ? 'খালি পৃষ্ঠা' : 'Blank'}</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('pdf')}
            className={`h-9 rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'pdf'
                ? 'bg-white dark:bg-slate-900 text-[#2563EB] shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{language === 'bn' ? 'অন্য পিডিএফ' : 'From PDF'}</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('image')}
            className={`h-9 rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'image'
                ? 'bg-white dark:bg-slate-900 text-[#2563EB] shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span>{language === 'bn' ? 'ছবি' : 'Image(s)'}</span>
          </button>
        </div>

        {/* Insertion Position */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <label className="space-y-1">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {language === 'bn' ? 'অবস্থান' : 'Location'}
            </span>
            <select
              value={placement}
              onChange={(e) => setPlacement(e.target.value as typeof placement)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
            >
              <option value="after">{language === 'bn' ? 'পৃষ্ঠার পরে' : 'After page'}</option>
              <option value="before">{language === 'bn' ? 'পৃষ্ঠার আগে' : 'Before page'}</option>
              <option value="start">{language === 'bn' ? 'ডকুমেন্টের শুরুতে' : 'Beginning of document'}</option>
              <option value="end">{language === 'bn' ? 'ডকুমেন্টের শেষে' : 'End of document'}</option>
            </select>
          </label>

          {(placement === 'before' || placement === 'after') && (
            <label className="space-y-1">
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                {language === 'bn' ? `লক্ষ্য পৃষ্ঠা (১–${pageCount})` : `Target Page (1–${pageCount})`}
              </span>
              <input
                type="number"
                min={1}
                max={pageCount}
                value={anchorPage}
                onChange={(e) =>
                  setAnchorPage(Math.max(1, Math.min(pageCount, Number(e.target.value) || 1)))
                }
                className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>
          )}
        </div>

        {/* Mode-specific Options */}
        <div className="flex-1 overflow-y-auto space-y-3 pr-0.5 text-xs">
          {mode === 'blank' && (
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {language === 'bn' ? 'কতগুলো পৃষ্ঠা' : 'Page Count'}
                </span>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={blankCount}
                  onChange={(e) => setBlankCount(Math.max(1, Math.min(25, Number(e.target.value) || 1)))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {language === 'bn' ? 'পৃষ্ঠার মাপ' : 'Page Size'}
                </span>
                <select
                  value={blankSize}
                  onChange={(e) => setBlankSize(e.target.value as typeof blankSize)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="match-target">
                    {language === 'bn' ? 'বর্তমান পৃষ্ঠার সমান' : 'Match Current Page'}
                  </option>
                  <option value="a4">A4 Portrait</option>
                  <option value="letter">US Letter</option>
                </select>
              </label>
            </div>
          )}

          {mode === 'pdf' && (
            <div className="space-y-2.5">
              <PdfSourcePicker
                language={language}
                docs={allDocs}
                selectedDocId={selectedSourceDoc?.id}
                excludeDocId={currentDocId}
                compact
                maxListHeightClass="max-h-40"
                onSelectDoc={(d) => setSelectedSourceDoc(d)}
              />
              {selectedSourceDoc && (
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    {language === 'bn'
                      ? `পৃষ্ঠা নম্বর (খালি রাখলে সব ${selectedSourceDoc.pageCount} পৃষ্ঠা)`
                      : `Pages to insert (blank = all ${selectedSourceDoc.pageCount} pages, e.g. 1-3, 5)`}
                  </span>
                  <input
                    type="text"
                    value={pdfRangeSpec}
                    onChange={(e) => setPdfRangeSpec(e.target.value)}
                    placeholder={`1-${selectedSourceDoc.pageCount}`}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums"
                  />
                </label>
              )}
            </div>
          )}

          {mode === 'image' && (
            <div className="space-y-2.5">
              <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-2xl border-2 border-dashed border-[#2563EB]/45 bg-[#2563EB]/5 hover:bg-[#2563EB]/10 cursor-pointer text-center">
                <Upload className="w-5 h-5 text-[#2563EB]" />
                <span className="font-bold text-[#142B4A] dark:text-white">
                  {imageFiles.length > 0
                    ? language === 'bn'
                      ? `${imageFiles.length}টি ছবি নির্বাচিত হয়েছে`
                      : `${imageFiles.length} image(s) selected`
                    : language === 'bn'
                    ? 'ছবি নির্বাচন করুন (JPG, PNG, WebP)'
                    : 'Choose image(s) from device (JPG, PNG, WebP)'}
                </span>
                {imageFiles.length > 0 && (
                  <span className="text-[11px] text-slate-500 truncate max-w-full">
                    {imageFiles.map((f) => f.name).join(', ')}
                  </span>
                )}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => {
                    const list = Array.from(e.target.files || []);
                    if (list.length > 0) setImageFiles(list);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {language === 'bn' ? 'পেজ ফিট' : 'Image Fit Mode'}
                </span>
                <select
                  value={imageFitMode}
                  onChange={(e) => setImageFitMode(e.target.value as 'a4-fit' | 'auto')}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="a4-fit">{language === 'bn' ? 'A4 ফিট' : 'Fit on A4 Page'}</option>
                  <option value="auto">{language === 'bn' ? 'ছবির মাপ অনুযায়ী' : 'Auto Match Image Aspect'}</option>
                </select>
              </label>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold"
          >
            {language === 'bn' ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleSubmit()}
            className="h-11 rounded-xl bg-[#2563EB] hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>{language === 'bn' ? 'যুক্ত করুন' : 'Insert'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export interface ExtractPagesModalProps {
  open: boolean;
  initialPages: number[];
  pageCount: number;
  docName: string;
  canSaveToVault: boolean;
  busy: boolean;
  language: AppLanguage;
  onClose: () => void;
  onExtract: (args: {
    pages: number[];
    fileName: string;
    saveToVault: boolean;
    downloadCopy: boolean;
    deleteFromSource: boolean;
  }) => Promise<void>;
}

function formatPagesCompact(pages: number[]): string {
  const sorted = Array.from(new Set(pages)).sort((a, b) => a - b);
  if (sorted.length === 0) return '1';
  const parts: string[] = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      parts.push(start === end ? `${start}` : `${start}-${end}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  parts.push(start === end ? `${start}` : `${start}-${end}`);
  return parts.join(', ');
}

export const ExtractPagesModal: React.FC<ExtractPagesModalProps> = ({
  open,
  initialPages,
  pageCount,
  docName,
  canSaveToVault,
  busy,
  language,
  onClose,
  onExtract,
}) => {
  const [rangeText, setRangeText] = useState('');
  const [fileName, setFileName] = useState('');
  const [saveToVault, setSaveToVault] = useState(canSaveToVault);
  const [downloadCopy, setDownloadCopy] = useState(!canSaveToVault);
  const [deleteFromSource, setDeleteFromSource] = useState(false);

  useEffect(() => {
    if (!open) return;
    const spec = formatPagesCompact(initialPages);
    setRangeText(spec);
    const stem = docName.replace(/\.pdf$/i, '') || 'Document';
    const compactLabel = spec.replace(/\s+/g, '');
    setFileName(`${stem}_p${compactLabel}.pdf`);
    setSaveToVault(canSaveToVault);
    setDownloadCopy(!canSaveToVault);
    setDeleteFromSource(false);
  }, [open, initialPages, docName, canSaveToVault]);

  const parsedPages = useMemo(
    () => parsePageSelectionSpec(rangeText, pageCount),
    [rangeText, pageCount]
  );

  if (!open) return null;

  const canDeleteSource = parsedPages.length > 0 && parsedPages.length < pageCount;
  const canSubmit =
    !busy &&
    parsedPages.length > 0 &&
    (saveToVault || downloadCopy);

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white flex items-center gap-2">
            <FileOutput className="w-4 h-4 text-[#2563EB]" />
            <span>{language === 'bn' ? 'পৃষ্ঠা এক্সট্র্যাক্ট করুন' : 'Extract Pages'}</span>
          </h3>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close extract dialog"
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                {language === 'bn' ? 'পৃষ্ঠা নম্বর (যেমন ১, ৩-৫)' : 'Pages to extract (e.g. 1, 3-5)'}
              </span>
              <span className="font-mono tabular-nums text-[11px] text-[#2563EB] dark:text-cyan-400">
                {parsedPages.length} / {pageCount}
              </span>
            </div>
            <input
              type="text"
              value={rangeText}
              onChange={(e) => setRangeText(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {language === 'bn' ? 'নতুন ফাইলের নাম' : 'Output File Name'}
            </span>
            <input
              type="text"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </label>

          <div className="space-y-2 pt-1">
            {canSaveToVault && (
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveToVault}
                  onChange={(e) => setSaveToVault(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB]"
                />
                <span>
                  {language === 'bn'
                    ? 'অ্যাপ লাইব্রেরিতে (Vault) সেভ করুন'
                    : 'Save extracted PDF to App Vault'}
                </span>
              </label>
            )}
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={downloadCopy}
                onChange={(e) => setDownloadCopy(e.target.checked)}
                className="w-4 h-4 accent-[#2563EB]"
              />
              <span>
                {language === 'bn'
                  ? 'ডিভাইসে ডাউনলোড করুন'
                  : 'Download a copy to device storage'}
              </span>
            </label>
            <label
              className={`flex items-center gap-2.5 ${
                canDeleteSource ? 'cursor-pointer' : 'opacity-45 cursor-not-allowed'
              }`}
            >
              <input
                type="checkbox"
                disabled={!canDeleteSource}
                checked={deleteFromSource && canDeleteSource}
                onChange={(e) => setDeleteFromSource(e.target.checked)}
                className="w-4 h-4 accent-rose-600"
              />
              <span className="text-rose-600 dark:text-rose-400 font-medium">
                {language === 'bn'
                  ? 'এক্সট্র্যাক্ট করার পর মূল পিডিএফ থেকে মুছে ফেলুন'
                  : 'Delete extracted pages from source PDF'}
              </span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold"
          >
            {language === 'bn' ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() =>
              void onExtract({
                pages: parsedPages,
                fileName: fileName.trim() || 'Extracted.pdf',
                saveToVault,
                downloadCopy,
                deleteFromSource: deleteFromSource && canDeleteSource,
              })
            }
            className="h-11 rounded-xl bg-[#2563EB] hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>{language === 'bn' ? 'এক্সট্র্যাক্ট করুন' : 'Extract'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export interface MovePagesModalProps {
  open: boolean;
  pagesToMove: number[];
  pageCount: number;
  busy: boolean;
  language: AppLanguage;
  onClose: () => void;
  onMove: (targetPage: number, position: 'before' | 'after') => Promise<void>;
}

export const MovePagesModal: React.FC<MovePagesModalProps> = ({
  open,
  pagesToMove,
  pageCount,
  busy,
  language,
  onClose,
  onMove,
}) => {
  const [targetPage, setTargetPage] = useState(1);
  const [position, setPosition] = useState<'before' | 'after'>('after');

  useEffect(() => {
    if (!open) return;
    setTargetPage(Math.min(pageCount, Math.max(1, pagesToMove[0] || 1)));
    setPosition('after');
  }, [open, pagesToMove, pageCount]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white flex items-center gap-2">
            <MoveRight className="w-4 h-4 text-[#2563EB]" />
            <span>{language === 'bn' ? 'পৃষ্ঠা সরান' : 'Move Page(s)'}</span>
          </h3>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close move dialog"
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
          {language === 'bn'
            ? `নির্বাচিত পৃষ্ঠা: ${formatPagesCompact(pagesToMove)}`
            : `Moving page(s): ${formatPagesCompact(pagesToMove)}`}
        </p>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <label className="space-y-1">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {language === 'bn' ? 'অবস্থান' : 'Placement'}
            </span>
            <select
              value={position}
              onChange={(e) => setPosition(e.target.value as 'before' | 'after')}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="before">{language === 'bn' ? 'আগে' : 'Before'}</option>
              <option value="after">{language === 'bn' ? 'পরে' : 'After'}</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {language === 'bn' ? `পৃষ্ঠা নম্বর (১–${pageCount})` : `Page # (1–${pageCount})`}
            </span>
            <input
              type="number"
              min={1}
              max={pageCount}
              value={targetPage}
              onChange={(e) =>
                setTargetPage(Math.max(1, Math.min(pageCount, Number(e.target.value) || 1)))
              }
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold"
          >
            {language === 'bn' ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onMove(targetPage, position)}
            className="h-11 rounded-xl bg-[#2563EB] hover:bg-blue-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>{language === 'bn' ? 'সরান' : 'Move'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export interface DeletePagesConfirmModalProps {
  open: boolean;
  pagesToDelete: number[];
  pageCount: number;
  busy: boolean;
  language: AppLanguage;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export const DeletePagesConfirmModal: React.FC<DeletePagesConfirmModalProps> = ({
  open,
  pagesToDelete,
  pageCount,
  busy,
  language,
  onClose,
  onConfirm,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <Trash2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white">
              {language === 'bn' ? 'পৃষ্ঠা মুছে ফেলবেন?' : 'Delete Selected Page(s)?'}
            </h3>
            <p className="text-xs text-slate-500 font-mono tabular-nums">
              {language === 'bn'
                ? `পৃষ্ঠা ${formatPagesCompact(pagesToDelete)} (${pagesToDelete.length}টি / মোট ${pageCount}টি)`
                : `Pages ${formatPagesCompact(pagesToDelete)} (${pagesToDelete.length} of ${pageCount})`}
            </p>
          </div>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          {language === 'bn'
            ? 'এই পৃষ্ঠাগুলো ডকুমেন্ট থেকে সরানো হবে। প্রয়োজনে ভার্সন হিস্ট্রি থেকে আগের অবস্থা পাওয়া যাবে।'
            : 'These pages will be removed from the document. A snapshot is kept in your document history.'}
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold"
          >
            {language === 'bn' ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className="h-11 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            <span>{language === 'bn' ? 'মুছে ফেলুন' : 'Delete'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export interface BatesStampModalProps {
  open: boolean;
  pageCount: number;
  busy: boolean;
  language: AppLanguage;
  onClose: () => void;
  onApply: (opts: {
    prefix: string;
    suffix: string;
    startNumber: number;
    digits: number;
    position: PageNumberPosition;
  }) => Promise<void>;
}

export const BatesStampModal: React.FC<BatesStampModalProps> = ({
  open,
  pageCount,
  busy,
  language,
  onClose,
  onApply,
}) => {
  const [prefix, setPrefix] = useState('DOC-');
  const [suffix, setSuffix] = useState('');
  const [startNumber, setStartNumber] = useState(1);
  const [digits, setDigits] = useState(6);
  const [position, setPosition] = useState<PageNumberPosition>('bottom-right');

  if (!open) return null;

  const previewSample = `${prefix}${String(startNumber).padStart(digits, '0')}${suffix}`;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-3.5 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white flex items-center gap-2">
            <Hash className="w-4 h-4 text-[#2563EB]" />
            <span>
              {language === 'bn' ? 'বেটস নম্বর স্ট্যাম্প (Bates Stamp)' : 'Bates Numbering Stamp'}
            </span>
          </h3>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close Bates stamp dialog"
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {language === 'bn'
            ? `সব ${pageCount}টি পৃষ্ঠায় ক্রমিক বেটস স্ট্যাম্প যুক্ত হবে।`
            : `Applies sequential Bates numbers across all ${pageCount} page(s).`}
        </p>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="space-y-1">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {language === 'bn' ? 'প্রিফিক্স' : 'Prefix'}
            </span>
            <input
              type="text"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {language === 'bn' ? 'সাফিক্স' : 'Suffix'}
            </span>
            <input
              type="text"
              value={suffix}
              onChange={(e) => setSuffix(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="space-y-1">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {language === 'bn' ? 'শুরুর সংখ্যা' : 'Start #'}
            </span>
            <input
              type="number"
              min={0}
              value={startNumber}
              onChange={(e) => setStartNumber(Math.max(0, Number(e.target.value) || 0))}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {language === 'bn' ? 'ডিজিট সংখ্যা' : 'Digits'}
            </span>
            <input
              type="number"
              min={1}
              max={10}
              value={digits}
              onChange={(e) => setDigits(Math.max(1, Math.min(10, Number(e.target.value) || 6)))}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            {language === 'bn' ? 'অবস্থান' : 'Placement'}
          </span>
          <select
            value={position}
            onChange={(e) => setPosition(e.target.value as PageNumberPosition)}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          >
            <option value="bottom-right">Bottom Right</option>
            <option value="bottom-center">Bottom Center</option>
            <option value="bottom-left">Bottom Left</option>
            <option value="top-right">Top Right</option>
            <option value="top-center">Top Center</option>
            <option value="top-left">Top Left</option>
          </select>
        </label>

        <div className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-center font-mono tabular-nums font-bold text-[#2563EB] dark:text-cyan-400">
          {language === 'bn' ? 'নমুনা: ' : 'Preview: '}
          {previewSample}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold"
          >
            {language === 'bn' ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onApply({ prefix, suffix, startNumber, digits, position })}
            className="h-11 rounded-xl bg-[#2563EB] hover:bg-blue-600 text-white font-semibold flex items-center justify-center gap-1.5"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>{language === 'bn' ? 'প্রয়োগ করুন' : 'Apply Stamp'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export interface SplitByMbModalProps {
  open: boolean;
  canSaveToVault: boolean;
  busy: boolean;
  language: AppLanguage;
  onClose: () => void;
  onSplit: (opts: { maxMb: number; savePartsToVault: boolean }) => Promise<void>;
}

export const SplitByMbModal: React.FC<SplitByMbModalProps> = ({
  open,
  canSaveToVault,
  busy,
  language,
  onClose,
  onSplit,
}) => {
  const [maxMbInput, setMaxMbInput] = useState('5');
  const [savePartsToVault, setSavePartsToVault] = useState(canSaveToVault);

  useEffect(() => {
    if (open) setSavePartsToVault(canSaveToVault);
  }, [open, canSaveToVault]);

  if (!open) return null;

  const parsedMb = Math.max(0.25, parseFloat(maxMbInput) || 5);

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-3.5 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#06B6D4]" />
            <span>
              {language === 'bn' ? 'সাইজ অনুযায়ী ভাগ করুন (Split by MB)' : 'Split PDF by Max Size'}
            </span>
          </h3>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close split dialog"
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {language === 'bn'
            ? 'প্রতিটি আউটপুট পিডিএফ অংশের সর্বোচ্চ আকার (MB) নির্ধারণ করুন।'
            : 'Target maximum size per output PDF chunk (MB).'}
        </p>

        <div className="grid grid-cols-4 gap-1.5">
          {['2', '5', '10', '20'].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setMaxMbInput(preset)}
              className={`h-9 rounded-xl font-mono tabular-nums font-semibold border transition-colors ${
                maxMbInput === preset
                  ? 'bg-[#2563EB] text-white border-[#2563EB]'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              {preset} MB
            </button>
          ))}
        </div>

        <label className="block space-y-1">
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            {language === 'bn' ? 'সর্বোচ্চ সাইজ (MB)' : 'Max Size per Part (MB)'}
          </span>
          <input
            type="number"
            min={0.5}
            step={0.5}
            value={maxMbInput}
            onChange={(e) => setMaxMbInput(e.target.value)}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums"
          />
        </label>

        {canSaveToVault && (
          <label className="flex items-center gap-2.5 cursor-pointer pt-0.5">
            <input
              type="checkbox"
              checked={savePartsToVault}
              onChange={(e) => setSavePartsToVault(e.target.checked)}
              className="w-4 h-4 accent-[#2563EB]"
            />
            <span>
              {language === 'bn'
                ? 'অংশগুলো অ্যাপ ভল্টেও সেভ করুন'
                : 'Also save split parts to App Vault'}
            </span>
          </label>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold"
          >
            {language === 'bn' ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onSplit({ maxMb: parsedMb, savePartsToVault })}
            className="h-11 rounded-xl bg-[#2563EB] hover:bg-blue-600 text-white font-semibold flex items-center justify-center gap-1.5"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>{language === 'bn' ? 'ভাগ ও এক্সপোর্ট' : 'Split & Export'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
