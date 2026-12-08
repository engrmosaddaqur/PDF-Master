import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileText,
  GitCompare,
  Layers,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AppLanguage, DocumentRecord } from '../types';
import { getT } from '../i18n/translations';
import {
  extractDocumentPagesText,
  renderPageToCanvas,
  renderPageToDataUrl,
} from '../services/pdfEngine';
import { createOcrWorkerSession } from '../services/ocrService';
import {
  comparePdfPagesText,
  formatDiffReportText,
  type PageComparisonResult,
} from '../services/diffEngine';
import { emitAppToast, saveBufferToDeviceStorage } from '../services/deviceFileActions';
import { formatBytes } from '../services/storageService';
import { PdfSourcePicker } from './PdfSourcePicker';
import { usePdfPinchZoom } from '../hooks/usePdfPinchZoom';

interface CompareViewProps {
  language: AppLanguage;
  docs: DocumentRecord[];
  initialDocA?: string;
  initialDocB?: string;
  onImportDoc?: (doc: DocumentRecord) => Promise<void>;
  onClose: () => void;
}

export const CompareView: React.FC<CompareViewProps> = ({
  language,
  docs,
  initialDocA,
  initialDocB,
  onImportDoc,
  onClose,
}) => {
  const t = getT(language);
  const available = docs.filter((d) => !d.isTrashed && !d.isVaultLocked);
  const recentSorted = [...available].sort(
    (a, b) => (b.lastOpenedAt || b.updatedAt) - (a.lastOpenedAt || a.updatedAt)
  );
  const [docAId, setDocAId] = useState(initialDocA || recentSorted[0]?.id || '');
  const [docBId, setDocBId] = useState(
    initialDocB || recentSorted[1]?.id || recentSorted[0]?.id || ''
  );
  const [pickerSlot, setPickerSlot] = useState<'a' | 'b' | null>('a');
  const [running, setRunning] = useState(false);
  const [loadingMoreSide, setLoadingMoreSide] = useState(false);
  const [mode, setMode] = useState<'diff' | 'sideBySide' | 'visualDiff'>('diff');
  const [diffFilter, setDiffFilter] = useState<'all' | 'changes'>('all');
  const [changedPagesOnly, setChangedPagesOnly] = useState(false);
  const [summary, setSummary] = useState<{
    pages: PageComparisonResult[];
    totalAdded: number;
    totalDeleted: number;
    totalUnchanged: number;
  } | null>(null);
  const [sideImages, setSideImages] = useState<Array<{ a?: string; b?: string; page: number }>>([]);
  const [visualDiffs, setVisualDiffs] = useState<
    Array<{ page: number; dataUrl: string; changedPct: number; missingSide?: 'a' | 'b' }>
  >([]);
  const [loadingVisualDiff, setLoadingVisualDiff] = useState(false);
  const [comparedPair, setComparedPair] = useState<{ a: DocumentRecord; b: DocumentRecord } | null>(
    null
  );
  const [runningOcrCompare, setRunningOcrCompare] = useState(false);
  const [usedOcrCompare, setUsedOcrCompare] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sideScale, setSideScale] = useState(1.0);
  const sideRootRef = useRef<HTMLDivElement | null>(null);
  const sideScrollRef = useRef<HTMLDivElement | null>(null);
  const sideContentRef = useRef<HTMLDivElement | null>(null);

  usePdfPinchZoom({
    rootRef: sideRootRef,
    scrollRef: sideScrollRef,
    contentRef: sideContentRef,
    scale: sideScale,
    setScale: setSideScale,
    minScale: 0.75,
    maxScale: 3.0,
    dragPan: 'mouse',
    doubleTapZoom: true,
    defaultScale: 1.0,
    attachTrigger: `${Boolean(comparedPair)}:${mode}`,
  });

  const docAObj = available.find((d) => d.id === docAId);
  const docBObj = available.find((d) => d.id === docBId);

  const renderSideRange = async (
    docA: DocumentRecord,
    docB: DocumentRecord,
    startPage: number,
    endPage: number
  ) => {
    const imgs: Array<{ a?: string; b?: string; page: number }> = [];
    for (let p = startPage; p <= endPage; p++) {
      const aUrl =
        p <= docA.pageCount
          ? await renderPageToDataUrl(docA.pdfBytes, p, 1.0, 'image/jpeg')
          : undefined;
      const bUrl =
        p <= docB.pageCount
          ? await renderPageToDataUrl(docB.pdfBytes, p, 1.0, 'image/jpeg')
          : undefined;
      imgs.push({ a: aUrl, b: bUrl, page: p });
    }
    return imgs;
  };

  const runComparison = async () => {
    const docA = available.find((d) => d.id === docAId);
    const docB = available.find((d) => d.id === docBId);
    if (!docA || !docB) return;
    setPickerSlot(null);
    setRunning(true);
    setUsedOcrCompare(false);
    setErrorMsg(null);
    try {
      const [pagesA, pagesB] = await Promise.all([
        extractDocumentPagesText(docA.pdfBytes),
        extractDocumentPagesText(docB.pdfBytes),
      ]);
      const result = comparePdfPagesText(pagesA, pagesB);
      setSummary(result);
      setComparedPair({ a: docA, b: docB });
      setVisualDiffs([]);

      const initialMax = Math.min(6, Math.max(docA.pageCount, docB.pageCount));
      const imgs = await renderSideRange(docA, docB, 1, initialMax);
      setSideImages(imgs);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : language === 'bn'
          ? 'নির্বাচিত পিডিএফ দুটি তুলনা করা যায়নি।'
          : 'Failed to compare selected PDFs.'
      );
    } finally {
      setRunning(false);
    }
  };

  const handleRunOcrComparison = async () => {
    if (!comparedPair || runningOcrCompare) return;
    setRunningOcrCompare(true);
    setErrorMsg(null);
    let ocrSession: Awaited<ReturnType<typeof createOcrWorkerSession>> | null = null;
    try {
      ocrSession = await createOcrWorkerSession('eng+ben');
      const extractViaOcr = async (pdfBytes: ArrayBuffer, pageCount: number) => {
        const limit = Math.min(12, pageCount);
        const pages: Array<{ pageNumber: number; text: string }> = [];
        for (let p = 1; p <= limit; p++) {
          const canvas = document.createElement('canvas');
          try {
            await renderPageToCanvas(pdfBytes, p, canvas, 1.8);
            const ocrText = await ocrSession!.recognize(canvas);
            pages.push({ pageNumber: p, text: ocrText });
          } finally {
            canvas.width = 0;
            canvas.height = 0;
          }
        }
        return pages;
      };
      const pagesA = await extractViaOcr(comparedPair.a.pdfBytes, comparedPair.a.pageCount);
      const pagesB = await extractViaOcr(comparedPair.b.pdfBytes, comparedPair.b.pageCount);
      const result = comparePdfPagesText(pagesA, pagesB);
      setSummary(result);
      setUsedOcrCompare(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'OCR comparison failed.');
    } finally {
      await ocrSession?.terminate();
      setRunningOcrCompare(false);
    }
  };

  const computeVisualDiffRange = async (
    docA: DocumentRecord,
    docB: DocumentRecord,
    startPage: number,
    endPage: number
  ) => {
    const out: Array<{ page: number; dataUrl: string; changedPct: number; missingSide?: 'a' | 'b' }> = [];
    for (let p = startPage; p <= endPage; p++) {
      const hasA = p <= docA.pageCount;
      const hasB = p <= docB.pageCount;
      const canvasA = document.createElement('canvas');
      const canvasB = document.createElement('canvas');
      const diffCanvas = document.createElement('canvas');
      try {
        if (hasA) await renderPageToCanvas(docA.pdfBytes, p, canvasA, 1.25);
        if (hasB) await renderPageToCanvas(docB.pdfBytes, p, canvasB, 1.25);

        const w = Math.max(1, hasA ? canvasA.width : 0, hasB ? canvasB.width : 0);
        const h = Math.max(1, hasA ? canvasA.height : 0, hasB ? canvasB.height : 0);
        diffCanvas.width = w;
        diffCanvas.height = h;
        const dCtx = diffCanvas.getContext('2d');
        if (!dCtx) {
          throw new Error('2D canvas rendering context is unavailable for visual diff.');
        }

        if (!hasA || !hasB) {
          const present = hasA ? canvasA : canvasB;
          dCtx.drawImage(present, 0, 0, w, h);
          dCtx.fillStyle = hasA ? 'rgba(239, 68, 68, 0.24)' : 'rgba(16, 185, 129, 0.24)';
          dCtx.fillRect(0, 0, w, h);
          out.push({
            page: p,
            dataUrl: diffCanvas.toDataURL('image/jpeg', 0.9),
            changedPct: 100,
            missingSide: hasA ? 'b' : 'a',
          });
          continue;
        }

        const normA = document.createElement('canvas');
        const normB = document.createElement('canvas');
        try {
          normA.width = w;
          normA.height = h;
          const ctxA = normA.getContext('2d');
          normB.width = w;
          normB.height = h;
          const ctxB = normB.getContext('2d');
          if (!ctxA || !ctxB) {
            throw new Error('2D canvas rendering context is unavailable for visual diff.');
          }
          ctxA.fillStyle = '#FFFFFF';
          ctxA.fillRect(0, 0, w, h);
          ctxA.drawImage(canvasA, 0, 0);

          ctxB.fillStyle = '#FFFFFF';
          ctxB.fillRect(0, 0, w, h);
          ctxB.drawImage(canvasB, 0, 0);

          const dataA = ctxA.getImageData(0, 0, w, h).data;
          const dataB = ctxB.getImageData(0, 0, w, h).data;
          const outImg = dCtx.createImageData(w, h);
          const outPx = outImg.data;
          let changedPixels = 0;
          const totalPixels = w * h;

          for (let i = 0; i < dataA.length; i += 4) {
            const dR = Math.abs(dataA[i] - dataB[i]);
            const dG = Math.abs(dataA[i + 1] - dataB[i + 1]);
            const dB = Math.abs(dataA[i + 2] - dataB[i + 2]);
            if (dR + dG + dB > 42) {
              changedPixels++;
              outPx[i] = 239;
              outPx[i + 1] = 48;
              outPx[i + 2] = 48;
              outPx[i + 3] = 255;
            } else {
              const lum = (dataB[i] * 77 + dataB[i + 1] * 150 + dataB[i + 2] * 29) >> 8;
              const muted = Math.round(lum * 0.35 + 165);
              outPx[i] = muted;
              outPx[i + 1] = muted;
              outPx[i + 2] = muted;
              outPx[i + 3] = 255;
            }
          }
          dCtx.putImageData(outImg, 0, 0);

          out.push({
            page: p,
            dataUrl: diffCanvas.toDataURL('image/jpeg', 0.9),
            changedPct: Number(((changedPixels / Math.max(1, totalPixels)) * 100).toFixed(2)),
          });
        } finally {
          normA.width = 0;
          normA.height = 0;
          normB.width = 0;
          normB.height = 0;
        }
      } finally {
        canvasA.width = 0;
        canvasA.height = 0;
        canvasB.width = 0;
        canvasB.height = 0;
        diffCanvas.width = 0;
        diffCanvas.height = 0;
      }
    }
    return out;
  };

  const handleSwitchMode = async (nextMode: 'diff' | 'sideBySide' | 'visualDiff') => {
    setMode(nextMode);
    if (nextMode === 'visualDiff' && comparedPair && visualDiffs.length === 0 && !loadingVisualDiff) {
      setLoadingVisualDiff(true);
      try {
        const totalMax = Math.max(comparedPair.a.pageCount, comparedPair.b.pageCount);
        const initialEnd = Math.min(6, totalMax);
        const computed = await computeVisualDiffRange(comparedPair.a, comparedPair.b, 1, initialEnd);
        setVisualDiffs(computed);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to compute visual pixel diff.');
      } finally {
        setLoadingVisualDiff(false);
      }
    }
  };

  const handleLoadMoreVisualDiff = async (loadAll = false) => {
    if (!comparedPair || loadingVisualDiff) return;
    const totalMax = Math.max(comparedPair.a.pageCount, comparedPair.b.pageCount);
    const nextStart = visualDiffs.length + 1;
    if (nextStart > totalMax) return;
    const nextEnd = loadAll ? totalMax : Math.min(totalMax, visualDiffs.length + 6);
    setLoadingVisualDiff(true);
    try {
      const more = await computeVisualDiffRange(comparedPair.a, comparedPair.b, nextStart, nextEnd);
      setVisualDiffs((prev) => [...prev, ...more]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to compute visual pixel diff.');
    } finally {
      setLoadingVisualDiff(false);
    }
  };

  const handleLoadMoreSide = async (loadAll = false) => {
    if (!comparedPair || loadingMoreSide) return;
    const totalMax = Math.max(comparedPair.a.pageCount, comparedPair.b.pageCount);
    const nextStart = sideImages.length + 1;
    if (nextStart > totalMax) return;
    const nextEnd = loadAll ? totalMax : Math.min(totalMax, sideImages.length + 6);
    setLoadingMoreSide(true);
    try {
      const more = await renderSideRange(comparedPair.a, comparedPair.b, nextStart, nextEnd);
      setSideImages((prev) => [...prev, ...more]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to render additional pages.');
    } finally {
      setLoadingMoreSide(false);
    }
  };

  const handleSwapDocs = () => {
    setDocAId(docBId);
    setDocBId(docAId);
  };

  const handleExportReport = async () => {
    if (!summary || !comparedPair) return;
    try {
      const report = formatDiffReportText(comparedPair.a.name, comparedPair.b.name, summary);
      const buf = new TextEncoder().encode(report).buffer;
      const baseA = comparedPair.a.name.replace(/\.pdf$/i, '');
      const baseB = comparedPair.b.name.replace(/\.pdf$/i, '');
      const outName = `Compare_${baseA}_vs_${baseB}.txt`;
      await saveBufferToDeviceStorage(buf, outName, 'text/plain;charset=utf-8');
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to export comparison report.',
        variant: 'error',
      });
    }
  };

  const totalSidePages = comparedPair
    ? Math.max(comparedPair.a.pageCount, comparedPair.b.pageCount)
    : 0;

  const visibleDiffPages = summary
    ? summary.pages.filter((pg) => !changedPagesOnly || pg.addedCount > 0 || pg.deletedCount > 0)
    : [];

  return (
    <div className="fixed inset-x-0 bottom-[var(--pm-desktop-bottom,0px)] top-[var(--pm-desktop-top,0px)] z-40 flex flex-col bg-[#F8FAFC] dark:bg-[#0B1120]">
      <header className="flex items-center justify-between px-3 py-2 bg-white dark:bg-[#171B24] border-b border-slate-200 dark:border-[#272F3D] shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="font-display text-sm font-bold text-[#142B4A] dark:text-white">
            {t.compare.title}
          </h1>
        </div>
        {summary && (
          <button
            type="button"
            onClick={() => void handleExportReport()}
            className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>{language === 'bn' ? 'রিপোর্ট (.TXT)' : 'Export .TXT'}</span>
          </button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto p-4 max-w-4xl w-full mx-auto space-y-4">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-stretch gap-2.5">
            {/* Slot A Summary Toggle */}
            <button
              type="button"
              onClick={() => setPickerSlot((cur) => (cur === 'a' ? null : 'a'))}
              className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                pickerSlot === 'a'
                  ? 'border-[#2563EB] bg-[#2563EB]/10'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70'
              }`}
            >
              <div className="min-w-0">
                <span className="block text-[10.5px] font-bold uppercase tracking-wider text-[#2563EB]">
                  {t.compare.selectFirst}
                </span>
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#142B4A] dark:text-white truncate mt-0.5">
                  <FileText className="w-3.5 h-3.5 shrink-0 text-[#2563EB]" />
                  <span className="truncate">
                    {docAObj?.name || (language === 'bn' ? 'পিডিএফ A বাছুন' : 'Choose PDF A')}
                  </span>
                </span>
                {docAObj && (
                  <span className="block text-[10.5px] font-mono-nums text-slate-500 mt-0.5">
                    {docAObj.pageCount}p · {formatBytes(docAObj.sizeBytes)}
                  </span>
                )}
              </div>
              {pickerSlot === 'a' ? (
                <ChevronUp className="w-4 h-4 text-[#2563EB] shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={handleSwapDocs}
              disabled={!docAId || !docBId}
              aria-label="Swap A and B"
              title={language === 'bn' ? 'A এবং B অদলবদল করুন' : 'Swap A and B'}
              className="min-h-[40px] sm:min-w-[44px] px-3 sm:px-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span className="sm:hidden">{language === 'bn' ? 'অদলবদল' : 'Swap A ↔ B'}</span>
            </button>

            {/* Slot B Summary Toggle */}
            <button
              type="button"
              onClick={() => setPickerSlot((cur) => (cur === 'b' ? null : 'b'))}
              className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                pickerSlot === 'b'
                  ? 'border-[#06B6D4] bg-[#06B6D4]/10'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70'
              }`}
            >
              <div className="min-w-0">
                <span className="block text-[10.5px] font-bold uppercase tracking-wider text-[#06B6D4]">
                  {t.compare.selectSecond}
                </span>
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#142B4A] dark:text-white truncate mt-0.5">
                  <FileText className="w-3.5 h-3.5 shrink-0 text-[#06B6D4]" />
                  <span className="truncate">
                    {docBObj?.name || (language === 'bn' ? 'পিডিএফ B বাছুন' : 'Choose PDF B')}
                  </span>
                </span>
                {docBObj && (
                  <span className="block text-[10.5px] font-mono-nums text-slate-500 mt-0.5">
                    {docBObj.pageCount}p · {formatBytes(docBObj.sizeBytes)}
                  </span>
                )}
              </div>
              {pickerSlot === 'b' ? (
                <ChevronUp className="w-4 h-4 text-[#06B6D4] shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </button>
          </div>

          {pickerSlot && (
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
              <PdfSourcePicker
                language={language}
                docs={docs}
                selectedDocId={pickerSlot === 'a' ? docAId : docBId}
                compact
                maxListHeightClass="max-h-40"
                label={
                  pickerSlot === 'a'
                    ? `${t.compare.selectFirst} — ${language === 'bn' ? 'ডিভাইস স্টোরেজ বা রিসেন্ট ফাইল' : 'Device Storage or Recent Files'}`
                    : `${t.compare.selectSecond} — ${language === 'bn' ? 'ডিভাইস স্টোরেজ বা রিসেন্ট ফাইল' : 'Device Storage or Recent Files'}`
                }
                onImportDoc={onImportDoc}
                onSelectDoc={(d) => {
                  if (pickerSlot === 'a') {
                    setDocAId(d.id);
                    setPickerSlot('b');
                  } else {
                    setDocBId(d.id);
                    setPickerSlot(null);
                  }
                }}
              />
            </div>
          )}

          {docAId && docBId && docAId === docBId && (
            <p className="text-xs text-amber-600 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-3 py-2">
              {language === 'bn'
                ? 'দুটি আলাদা ডকুমেন্ট নির্বাচন করলে পরিবর্তনগুলো দেখা যাবে (বর্তমানে একই ফাইল নির্বাচিত)।'
                : 'Tip: Pick two different documents above to highlight differences (currently comparing the same file).'}
            </p>
          )}

          {errorMsg && (
            <p className="text-xs text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}

          <button
            onClick={runComparison}
            disabled={running || !docAObj || !docBObj}
            className="w-full min-h-[46px] rounded-xl bg-[#2563EB] hover:bg-blue-600 disabled:opacity-40 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitCompare className="w-4 h-4" />}
            <span>
              {running
                ? language === 'bn'
                  ? 'তুলনা হচ্ছে...'
                  : 'Comparing...'
                : t.compare.runCompare}
            </span>
          </button>
        </div>

        {summary && (
          <>
            {/* Summary Metrics */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 p-3 text-center">
                <p className="text-xl font-bold font-mono-nums text-emerald-700 dark:text-emerald-300">
                  +{summary.totalAdded}
                </p>
                <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  {t.compare.added}
                </p>
              </div>
              <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-3 text-center">
                <p className="text-xl font-bold font-mono-nums text-rose-700 dark:text-rose-300">
                  -{summary.totalDeleted}
                </p>
                <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                  {t.compare.deleted}
                </p>
              </div>
              <div className="rounded-2xl bg-slate-100 dark:bg-slate-800 p-3 text-center">
                <p className="text-xl font-bold font-mono-nums text-slate-800 dark:text-slate-200">
                  {summary.totalUnchanged}
                </p>
                <p className="text-[11px] font-semibold text-slate-500">
                  {t.compare.unchanged}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800">
              <button
                onClick={() => void handleSwitchMode('diff')}
                className={`min-h-[40px] rounded-lg text-xs font-semibold ${
                  mode === 'diff'
                    ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.compare.textDiff}
              </button>
              <button
                onClick={() => void handleSwitchMode('sideBySide')}
                className={`min-h-[40px] rounded-lg text-xs font-semibold ${
                  mode === 'sideBySide'
                    ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.compare.sideBySide}
              </button>
              <button
                onClick={() => void handleSwitchMode('visualDiff')}
                className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  mode === 'visualDiff'
                    ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{language === 'bn' ? 'পিক্সেল ডিফ' : 'Visual Diff'}</span>
              </button>
            </div>

            {mode === 'diff' ? (
              <div className="space-y-3">
                {/* Diff Filter Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDiffFilter('all')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                        diffFilter === 'all'
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {language === 'bn' ? 'সব লাইন' : 'All Lines'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiffFilter('changes')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                        diffFilter === 'changes'
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {language === 'bn' ? 'শুধু পরিবর্তন' : 'Differences Only'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setChangedPagesOnly((v) => !v)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                      changedPagesOnly
                        ? 'bg-[#06B6D4] text-white border-[#06B6D4]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {language === 'bn' ? 'শুধু পরিবর্তিত পৃষ্ঠা' : 'Changed Pages Only'}
                  </button>
                </div>

                {summary.totalAdded === 0 &&
                  summary.totalDeleted === 0 &&
                  summary.totalUnchanged === 0 &&
                  !usedOcrCompare && (
                    <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 p-4 space-y-2.5 text-xs">
                      <p className="font-semibold text-amber-900 dark:text-amber-200">
                        {language === 'bn'
                          ? 'এই পিডিএফগুলোতে কোনো সিলেক্টেবল টেক্সট পাওয়া যায়নি (সম্ভবত স্ক্যান করা ছবি)।'
                          : 'No selectable text layer was found (these look like scanned image PDFs).'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={runningOcrCompare}
                          onClick={() => void handleRunOcrComparison()}
                          className="min-h-[38px] px-3 rounded-xl bg-[#2563EB] disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
                        >
                          {runningOcrCompare && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>
                            {runningOcrCompare
                              ? language === 'bn'
                                ? 'OCR চলছে...'
                                : 'Running OCR...'
                              : language === 'bn'
                              ? 'OCR চালিয়ে টেক্সট তুলনা করুন'
                              : 'Run OCR Text Compare'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setMode('sideBySide')}
                          className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-semibold"
                        >
                          {language === 'bn'
                            ? 'পাশাপাশি ভিজ্যুয়াল তুলনায় যান'
                            : 'Switch to Side-by-Side'}
                        </button>
                      </div>
                    </div>
                  )}

                {visibleDiffPages.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500">
                    {language === 'bn'
                      ? 'উভয় ডকুমেন্টের টেক্সট একই রয়েছে।'
                      : 'No text differences detected between the two documents.'}
                  </div>
                ) : (
                  visibleDiffPages.map((pg) => {
                    const linesToShow =
                      diffFilter === 'changes'
                        ? pg.lines.filter((l) => l.type !== 'equal')
                        : pg.lines;
                    return (
                      <div
                        key={pg.pageNumber}
                        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-500 border-b border-slate-100 dark:border-slate-800 pb-2">
                          <div className="flex items-center gap-2">
                            <span>
                              {pg.alignmentKind === 'inserted'
                                ? `${t.viewer.page} ${pg.pageB ?? pg.pageNumber}`
                                : pg.alignmentKind === 'deleted'
                                ? `${t.viewer.page} ${pg.pageA ?? pg.pageNumber}`
                                : pg.pageA && pg.pageB && pg.pageA !== pg.pageB
                                ? `A p.${pg.pageA} ↔ B p.${pg.pageB}`
                                : `${t.viewer.page} ${pg.pageNumber}`}
                            </span>
                            {pg.alignmentKind === 'inserted' && (
                              <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                {language === 'bn' ? 'নতুন যুক্ত পৃষ্ঠা (B)' : 'Inserted Page (B)'}
                              </span>
                            )}
                            {pg.alignmentKind === 'deleted' && (
                              <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[10px] font-bold">
                                {language === 'bn' ? 'বাদ পড়া পৃষ্ঠা (A)' : 'Removed Page (A)'}
                              </span>
                            )}
                          </div>
                          <span className="font-mono-nums">
                            +{pg.addedCount} / -{pg.deletedCount}
                          </span>
                        </div>
                        {linesToShow.length === 0 ? (
                          <p className="text-xs text-slate-400">
                            {pg.lines.length === 0
                              ? language === 'bn'
                                ? 'এই পৃষ্ঠায় কোনো টেক্সট পাওয়া যায়নি।'
                                : 'No text extracted on this page.'
                              : language === 'bn'
                              ? 'এই পৃষ্ঠায় কোনো পরিবর্তন নেই।'
                              : 'No differences on this page.'}
                          </p>
                        ) : (
                          <div className="space-y-1 font-mono text-xs leading-relaxed">
                            {linesToShow.map((line, idx) => (
                              <div
                                key={idx}
                                className={`flex items-start gap-2 px-2 py-1 rounded-lg ${
                                  line.type === 'added'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                                    : line.type === 'deleted'
                                    ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                                    : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                <span className="shrink-0 mt-0.5">
                                  {line.type === 'added' ? (
                                    <Plus className="w-3.5 h-3.5" />
                                  ) : line.type === 'deleted' ? (
                                    <Minus className="w-3.5 h-3.5" />
                                  ) : (
                                    <span className="inline-block w-3.5" />
                                  )}
                                </span>
                                {line.wordTokens && line.wordTokens.length > 0 ? (
                                  <span className="break-words">
                                    {line.wordTokens.map((tok, tIdx) => (
                                      <React.Fragment key={tIdx}>
                                        {tIdx > 0 ? ' ' : ''}
                                        <span
                                          className={
                                            tok.type === 'deleted'
                                              ? 'bg-rose-200/85 dark:bg-rose-800/75 line-through px-0.5 rounded'
                                              : tok.type === 'added'
                                              ? 'bg-emerald-200/85 dark:bg-emerald-800/75 font-bold px-0.5 rounded'
                                              : ''
                                          }
                                        >
                                          {tok.text}
                                        </span>
                                      </React.Fragment>
                                    ))}
                                  </span>
                                ) : (
                                  <span
                                    className={`break-words ${
                                      line.type === 'deleted' ? 'line-through' : ''
                                    }`}
                                  >
                                    {line.text}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : mode === 'visualDiff' ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
                  <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                    <Eye className="w-3.5 h-3.5 text-rose-500" />
                    <span>
                      {language === 'bn'
                        ? 'লাল রঙের অংশে ডকুমেন্ট A ও B এর মধ্যে পার্থক্য চিহ্নিত হয়েছে'
                        : 'Changed pixels between A and B are highlighted in red'}
                    </span>
                  </div>
                  {loadingVisualDiff && <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />}
                </div>

                {visualDiffs.length === 0 && loadingVisualDiff ? (
                  <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
                    <Loader2 className="w-6 h-6 animate-spin text-[#2563EB]" />
                    <span>
                      {language === 'bn'
                        ? 'ভিজ্যুয়াল পিক্সেল তুলনা তৈরি হচ্ছে...'
                        : 'Computing pixel-level visual overlay...'}
                    </span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {visualDiffs.map((item) => (
                      <div
                        key={item.page}
                        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-600 dark:text-slate-300">
                            {t.viewer.page} {item.page}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded font-mono-nums font-semibold ${
                              item.missingSide
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                : item.changedPct > 0.05
                                ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {item.missingSide === 'b'
                              ? language === 'bn'
                                ? 'শুধু A তে আছে (100%)'
                                : 'Only in A (100%)'
                              : item.missingSide === 'a'
                              ? language === 'bn'
                                ? 'শুধু B তে আছে (100%)'
                                : 'Only in B (100%)'
                              : item.changedPct > 0
                              ? `${item.changedPct}% ${language === 'bn' ? 'পরিবর্তিত' : 'changed'}`
                              : language === 'bn'
                              ? 'হুবহু এক'
                              : 'Identical (0%)'}
                          </span>
                        </div>
                        <div className="rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                          <img
                            src={item.dataUrl}
                            alt={`Visual diff page ${item.page}`}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {visualDiffs.length > 0 && visualDiffs.length < totalSidePages && (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={loadingVisualDiff}
                      onClick={() => void handleLoadMoreVisualDiff(false)}
                      className="min-h-[42px] px-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {loadingVisualDiff && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {language === 'bn'
                          ? `আরও পৃষ্ঠা দেখুন (${visualDiffs.length}/${totalSidePages})`
                          : `Load More Pages (${visualDiffs.length}/${totalSidePages})`}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={loadingVisualDiff}
                      onClick={() => void handleLoadMoreVisualDiff(true)}
                      className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      {language === 'bn'
                        ? `বাকি সব (${totalSidePages - visualDiffs.length})`
                        : `Load All Remaining (${totalSidePages - visualDiffs.length})`}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div ref={sideRootRef} className="space-y-3">
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
                  <span className="font-medium text-slate-500">
                    {language === 'bn' ? 'পাশাপাশি জুম' : 'Side-by-Side Zoom'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSideScale((s) => Math.max(0.75, Number((s - 0.2).toFixed(2))))}
                      aria-label="Zoom out compare"
                      className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono-nums font-semibold min-w-[44px] text-center">
                      {Math.round(sideScale * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setSideScale((s) => Math.min(3.0, Number((s + 0.2).toFixed(2))))}
                      aria-label="Zoom in compare"
                      className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    {sideScale !== 1 && (
                      <button
                        type="button"
                        onClick={() => setSideScale(1.0)}
                        aria-label="Reset zoom"
                        className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div
                  ref={sideScrollRef}
                  style={{ touchAction: 'pan-x pan-y', overscrollBehavior: 'contain' }}
                  className="overflow-auto max-h-[68vh] rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-950/60 p-2"
                >
                  <div
                    ref={sideContentRef}
                    style={{ width: `${Math.round(sideScale * 100)}%`, minWidth: '100%' }}
                    className="space-y-4 mx-auto"
                  >
                    {sideImages.map((item) => (
                      <div
                        key={item.page}
                        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-2"
                      >
                        <p className="text-xs font-semibold text-slate-500">
                          {t.viewer.page} {item.page}
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                            {item.a ? (
                              <img src={item.a} alt={`A Page ${item.page}`} className="w-full rounded-lg" />
                            ) : (
                              <div className="h-40 flex items-center justify-center text-xs text-slate-400">
                                {language === 'bn' ? 'পৃষ্ঠা নেই' : 'No page'}
                              </div>
                            )}
                          </div>
                          <div className="rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                            {item.b ? (
                              <img src={item.b} alt={`B Page ${item.page}`} className="w-full rounded-lg" />
                            ) : (
                              <div className="h-40 flex items-center justify-center text-xs text-slate-400">
                                {language === 'bn' ? 'পৃষ্ঠা নেই' : 'No page'}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {sideImages.length < totalSidePages && (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={loadingMoreSide}
                      onClick={() => void handleLoadMoreSide(false)}
                      className="min-h-[42px] px-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {loadingMoreSide && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {language === 'bn'
                          ? `আরও পৃষ্ঠা লোড করুন (${sideImages.length}/${totalSidePages})`
                          : `Load More Pages (${sideImages.length}/${totalSidePages})`}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={loadingMoreSide}
                      onClick={() => void handleLoadMoreSide(true)}
                      className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      {language === 'bn'
                        ? `বাকি সব (${totalSidePages - sideImages.length})`
                        : `Load All Remaining (${totalSidePages - sideImages.length})`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

