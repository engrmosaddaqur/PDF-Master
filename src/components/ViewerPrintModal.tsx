import React, { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Printer, X } from 'lucide-react';
import type { AnnotationOverlay, AppLanguage, PaperSizeKey } from '../types';
import {
  applyPdfEditsToBytes,
  imposePdfNUp,
  renderPageToDataUrl,
  splitPdfByRanges,
} from '../services/pdfEngine';
import {
  emitAppToast,
  saveBufferToDeviceStorage,
} from '../services/deviceFileActions';

interface ViewerPrintModalProps {
  open: boolean;
  pdfBytes: ArrayBuffer;
  docTitle: string;
  totalPages: number;
  currentPage: number;
  language: AppLanguage;
  annotations?: AnnotationOverlay[];
  onClose: () => void;
}

function parsePageRangeList(spec: string, totalPages: number): number[] {
  const out = new Set<number>();
  const parts = spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const part of parts) {
    const match = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    if (match) {
      const a = Math.max(1, Math.min(totalPages, Number(match[1])));
      const b = Math.max(1, Math.min(totalPages, Number(match[2])));
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      for (let p = lo; p <= hi; p++) out.add(p);
    } else if (/^\d+$/.test(part)) {
      const n = Number(part);
      if (n >= 1 && n <= totalPages) out.add(n);
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

export const ViewerPrintModal: React.FC<ViewerPrintModalProps> = ({
  open,
  pdfBytes,
  docTitle,
  totalPages,
  currentPage,
  language,
  annotations = [],
  onClose,
}) => {
  const isBn = language === 'bn';
  const [rangeMode, setRangeMode] = useState<'all' | 'current' | 'custom'>('all');
  const [customRange, setCustomRange] = useState(() => `1-${Math.min(5, totalPages)}`);
  const [nUpMode, setNUpMode] = useState<'1-up' | '2-up' | '4-up'>('1-up');
  const [orientation, setOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [paperSize, setPaperSize] = useState<PaperSizeKey>('A4');
  const [includeMarkup, setIncludeMarkup] = useState(true);
  const [scaleMode, setScaleMode] = useState<'fit' | 'actual'>('fit');
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedPages = useMemo(() => {
    if (rangeMode === 'all') {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    if (rangeMode === 'current') {
      return [Math.max(1, Math.min(totalPages, currentPage))];
    }
    return parsePageRangeList(customRange, totalPages);
  }, [rangeMode, customRange, totalPages, currentPage]);

  const previewPageNum = selectedPages[0] || currentPage || 1;
  const sheetCount = useMemo(() => {
    if (selectedPages.length === 0) return 0;
    const perSheet = nUpMode === '4-up' ? 4 : nUpMode === '2-up' ? 2 : 1;
    return Math.ceil(selectedPages.length / perSheet);
  }, [selectedPages.length, nUpMode]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setPreviewDataUrl(null);
    renderPageToDataUrl(pdfBytes, previewPageNum, 0.9, 'image/jpeg', 0.82)
      .then((url) => {
        if (!cancelled) setPreviewDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setPreviewDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, pdfBytes, previewPageNum]);

  if (!open) return null;

  const buildPrintablePdfBuffer = async (): Promise<ArrayBuffer> => {
    if (selectedPages.length === 0) {
      throw new Error(isBn ? 'কোনো বৈধ পৃষ্ঠা নির্বাচন করা হয়নি।' : 'No valid pages selected.');
    }

    let working = pdfBytes;
    if (includeMarkup && annotations.length > 0) {
      working = await applyPdfEditsToBytes(working, {
        replacements: [],
        addedTexts: [],
        addedImages: [],
        annotations,
      });
    }

    if (selectedPages.length < totalPages) {
      working = await splitPdfByRanges(working, selectedPages);
    }

    if (nUpMode === '2-up' || nUpMode === '4-up') {
      working = await imposePdfNUp(working, {
        layout: nUpMode,
        paperSize,
        orientation:
          orientation === 'auto'
            ? nUpMode === '2-up'
              ? 'landscape'
              : 'portrait'
            : orientation,
        drawBorders: true,
      });
    }

    return working;
  };

  const handlePrintNow = async () => {
    setBusy(true);
    try {
      const printBuf = await buildPrintablePdfBuffer();
      const blob = new Blob([printBuf], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '1px';
      iframe.style.height = '1px';
      iframe.style.opacity = '0';
      iframe.src = url;
      iframe.onload = () => {
        setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {
            emitAppToast({
              message: isBn
                ? 'প্রিন্ট ডায়ালগ খোলা যায়নি; নিচের ডাউনলোড বাটন ব্যবহার করুন।'
                : 'Browser print dialog blocked; download the imposed print PDF instead.',
              variant: 'info',
            });
          }
          setTimeout(() => {
            iframe.remove();
            URL.revokeObjectURL(url);
          }, 4000);
        }, 250);
      };
      document.body.appendChild(iframe);
      onClose();
    } catch (err) {
      emitAppToast({
        message:
          err instanceof Error
            ? err.message
            : isBn
            ? 'প্রিন্ট প্রস্তুতি ব্যর্থ হয়েছে।'
            : 'Print preparation failed.',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPrintPdf = async () => {
    setBusy(true);
    try {
      const printBuf = await buildPrintablePdfBuffer();
      const base = docTitle.replace(/\.pdf$/i, '');
      await saveBufferToDeviceStorage(printBuf, `${base}-print-${nUpMode}.pdf`, 'application/pdf');
      emitAppToast({
        message: isBn ? 'প্রিন্ট রেডি PDF ডাউনলোড হয়েছে।' : 'Print-ready PDF downloaded.',
        variant: 'success',
      });
      onClose();
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : isBn ? 'ডাউনলোড ব্যর্থ হয়েছে।' : 'Download failed.',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-[#2563EB]" />
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {isBn ? 'প্রিন্ট ও প্লট প্রিভিউ' : 'Universal Print & Plot Setup'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Preview Column */}
          <div className="md:col-span-5 flex flex-col items-center justify-center rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-4 min-h-[240px]">
            {previewDataUrl ? (
              <div
                className={`bg-white shadow-md border border-slate-200 overflow-hidden transition-transform ${
                  orientation === 'landscape' ? 'aspect-[4/3] w-48' : 'aspect-[3/4] w-40'
                }`}
              >
                <img
                  src={previewDataUrl}
                  alt={`Preview page ${previewPageNum}`}
                  className={`w-full h-full ${scaleMode === 'fit' ? 'object-contain' : 'object-cover'}`}
                />
              </div>
            ) : (
              <Loader2 className="w-6 h-6 animate-spin text-[#2563EB]" />
            )}
            <p className="mt-3 text-[11px] font-mono-nums text-slate-500 dark:text-slate-400 text-center">
              {isBn
                ? `${selectedPages.length} পৃষ্ঠা → ${sheetCount} শীট (${nUpMode})`
                : `${selectedPages.length} page(s) → ${sheetCount} sheet(s) (${nUpMode})`}
            </p>
          </div>

          {/* Options Column */}
          <div className="md:col-span-7 space-y-3.5 text-xs">
            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700 dark:text-slate-200 block">
                {isBn ? 'পৃষ্ঠার পরিসর' : 'Page Range'}
              </label>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800">
                {(
                  [
                    { id: 'all', label: isBn ? `সব (${totalPages})` : `All (${totalPages})` },
                    { id: 'current', label: isBn ? `বর্তমান (${currentPage})` : `Page ${currentPage}` },
                    { id: 'custom', label: isBn ? 'কাস্টম' : 'Custom' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRangeMode(opt.id)}
                    className={`min-h-[34px] rounded-md font-semibold transition-colors ${
                      rangeMode === opt.id
                        ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {rangeMode === 'custom' && (
                <input
                  type="text"
                  value={customRange}
                  onChange={(e) => setCustomRange(e.target.value)}
                  placeholder="e.g. 1-3, 5, 8-10"
                  className="w-full min-h-[36px] px-3 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 font-mono-nums text-slate-900 dark:text-white focus:outline-none focus:border-[#2563EB]"
                />
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700 dark:text-slate-200 block">
                  {isBn ? 'প্রতি শীটে পৃষ্ঠা (N-Up)' : 'Pages per Sheet'}
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800">
                  {(['1-up', '2-up', '4-up'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setNUpMode(mode)}
                      className={`min-h-[32px] rounded-md font-mono-nums font-semibold ${
                        nUpMode === mode
                          ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700 dark:text-slate-200 block">
                  {isBn ? 'পেপার সাইজ' : 'Sheet Size'}
                </label>
                <select
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as PaperSizeKey)}
                  className="w-full min-h-[40px] px-2.5 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                >
                  {(['A4', 'Letter', 'Legal', 'A3', 'A5'] as PaperSizeKey[]).map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700 dark:text-slate-200 block">
                  {isBn ? 'ওরিয়েন্টেশন' : 'Orientation'}
                </label>
                <select
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value as 'auto' | 'portrait' | 'landscape')}
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="auto">{isBn ? 'স্বয়ংক্রিয়' : 'Auto'}</option>
                  <option value="portrait">{isBn ? 'পোর্ট্রেট' : 'Portrait'}</option>
                  <option value="landscape">{isBn ? 'ল্যান্ডস্কেপ' : 'Landscape'}</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700 dark:text-slate-200 block">
                  {isBn ? 'স্কেল' : 'Scaling'}
                </label>
                <select
                  value={scaleMode}
                  onChange={(e) => setScaleMode(e.target.value as 'fit' | 'actual')}
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="fit">{isBn ? 'পৃষ্ঠায় ফিট করুন' : 'Fit to Printable Area'}</option>
                  <option value="actual">{isBn ? 'প্রকৃত মাপ (১০০%)' : 'Actual Size (100%)'}</option>
                </select>
              </div>
            </div>

            <label className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 cursor-pointer min-h-[36px]">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {isBn ? 'মার্কআপ ও টীকা প্রিন্টে অন্তর্ভুক্ত করুন' : 'Include annotations & highlights in print'}
              </span>
              <input
                type="checkbox"
                checked={includeMarkup}
                onChange={(e) => setIncludeMarkup(e.target.checked)}
                className="w-4 h-4 accent-[#2563EB]"
              />
            </label>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={busy || selectedPages.length === 0}
            onClick={handleDownloadPrintPdf}
            className="min-h-[38px] px-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>{isBn ? 'প্রিন্ট PDF সেভ' : 'Export Print PDF'}</span>
          </button>
          <button
            type="button"
            disabled={busy || selectedPages.length === 0}
            onClick={handlePrintNow}
            className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
            <span>{isBn ? 'প্রিন্ট করুন' : 'Print'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
