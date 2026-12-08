import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  FileText,
  HardDriveDownload,
  ImagePlus,
  Loader2,
  ScanText,
  Search,
  X,
} from 'lucide-react';
import type { AppLanguage, DocumentRecord } from '../types';
import { getT } from '../i18n/translations';
import {
  cloneBuffer,
  createSearchablePdfFromOcr,
  getPdfDocumentInfo,
  renderPageThumbnail,
  renderPageToDataUrl,
} from '../services/pdfEngine';
import {
  getOfflineOcrStatus,
  runOnDeviceOcrDetailedBatch,
  warmOfflineOcrPack,
  type OcrLanguage,
  type OcrPositionedWordBox,
  type OfflineOcrStatus,
} from '../services/ocrService';
import { emitAppToast, saveBufferToDeviceStorage } from '../services/deviceFileActions';
import { PdfSourcePicker } from './PdfSourcePicker';

interface OcrViewProps {
  language: AppLanguage;
  docs: DocumentRecord[];
  initialDocId?: string;
  onImportDoc?: (doc: DocumentRecord) => Promise<void>;
  onClose: () => void;
  onSaveSearchablePdf: (doc: DocumentRecord) => Promise<void>;
  onOpenInWordCreator: (initialHtml: string) => void;
}

export const OcrView: React.FC<OcrViewProps> = ({
  language,
  docs,
  initialDocId,
  onImportDoc,
  onClose,
  onSaveSearchablePdf,
  onOpenInWordCreator,
}) => {
  const t = getT(language);
  const [sourceType, setSourceType] = useState<'pdf' | 'image'>('pdf');
  const [selectedDocId, setSelectedDocId] = useState<string>(
    initialDocId || docs.find((d) => !d.isTrashed && !d.isVaultLocked)?.id || ''
  );
  const [uploadedPdf, setUploadedPdf] = useState<{ name: string; bytes: ArrayBuffer } | null>(null);
  const [pdfPageTotal, setPdfPageTotal] = useState(0);
  const [pdfRenderLimit, setPdfRenderLimit] = useState(10);
  const [loadingPdfPages, setLoadingPdfPages] = useState(false);

  const [pageImages, setPageImages] = useState<string[]>([]);
  const [ocrLang, setOcrLang] = useState<OcrLanguage>('eng+ben');
  const [preprocessScan, setPreprocessScan] = useState(true);
  const [binarizeScan, setBinarizeScan] = useState(false);
  const [running, setRunning] = useState(false);
  const [savingSearchable, setSavingSearchable] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [extractedPages, setExtractedPages] = useState<
    Array<{
      imageDataUrl: string;
      ocrText: string;
      confidence?: number;
      boxes?: OcrPositionedWordBox[];
    }>
  >([]);
  const [avgConfidence, setAvgConfidence] = useState<number | null>(null);
  const [combinedText, setCombinedText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [offlineStatus, setOfflineStatus] = useState<OfflineOcrStatus>(() => getOfflineOcrStatus());
  const [downloadingPack, setDownloadingPack] = useState(false);
  const [packProgress, setPackProgress] = useState(0);
  const [matchCursor, setMatchCursor] = useState(0);
  const ocrTextAreaRef = useRef<HTMLTextAreaElement | null>(null);

  const vaultDocs = docs.filter((d) => !d.isTrashed && !d.isVaultLocked);
  const selectedDoc = vaultDocs.find((d) => d.id === selectedDocId);
  const activePdfBytes = uploadedPdf ? uploadedPdf.bytes : selectedDoc?.pdfBytes || null;
  const activePdfName = uploadedPdf ? uploadedPdf.name : selectedDoc?.name || '';

  useEffect(() => {
    if (sourceType !== 'pdf' || !activePdfBytes) {
      if (sourceType === 'pdf') {
        setPageImages([]);
        setPdfPageTotal(0);
      }
      return;
    }

    let active = true;
    const loadPreview = async () => {
      setLoadingPdfPages(true);
      setErrorMsg(null);
      try {
        const info = await getPdfDocumentInfo(activePdfBytes);
        if (!active) return;
        setPdfPageTotal(info.pageCount);
        const imgs: string[] = [];
        const limit = Math.min(info.pageCount, pdfRenderLimit);
        for (let p = 1; p <= limit; p++) {
          const url = await renderPageToDataUrl(activePdfBytes, p, 1.8, 'image/jpeg');
          if (!active) return;
          imgs.push(url);
        }
        if (active) {
          setPageImages(imgs);
        }
      } catch (err) {
        if (active) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : language === 'bn'
              ? 'OCR-এর জন্য পিডিএফ পৃষ্ঠা পড়া যায়নি।'
              : 'Unable to read PDF pages for OCR.'
          );
          setPageImages([]);
        }
      } finally {
        if (active) setLoadingPdfPages(false);
      }
    };

    loadPreview();
    return () => {
      active = false;
    };
  }, [sourceType, activePdfBytes, pdfRenderLimit]);

  const handleUploadPdfFile = async (file: File) => {
    setErrorMsg(null);
    try {
      const buf = await file.arrayBuffer();
      setSourceType('pdf');
      setPdfRenderLimit(10);
      setUploadedPdf({ name: file.name, bytes: buf });
      setExtractedPages([]);
      setCombinedText('');
    } catch {
      setErrorMsg(
        language === 'bn'
          ? 'নির্বাচিত পিডিএফ ফাইলটি পড়া যায়নি।'
          : 'Failed to read selected PDF file.'
      );
    }
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setErrorMsg(null);

    const pdfFile = files.find(
      (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
    );
    if (pdfFile) {
      await handleUploadPdfFile(pdfFile);
      return;
    }

    const imageFiles = files.filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name)
    );
    if (!imageFiles.length) {
      setErrorMsg(
        language === 'bn'
          ? 'সঠিক ছবি (PNG, JPG, WEBP) নির্বাচন করুন অথবা পিডিএফ মোডে যান।'
          : 'Please select valid image files (PNG, JPG, WEBP) or switch to PDF OCR.'
      );
      return;
    }

    const urls = await Promise.all(
      imageFiles.map(
        (file) =>
          new Promise<string | null>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const res = typeof reader.result === 'string' ? reader.result : '';
              resolve(res.startsWith('data:image/') ? res : null);
            };
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(file);
          })
      )
    );
    const validUrls = urls.filter((u): u is string => Boolean(u));
    if (!validUrls.length) {
      setErrorMsg(
        language === 'bn'
          ? 'নির্বাচিত ছবিটি ডিকোড করা যায়নি।'
          : 'Selected image could not be decoded.'
      );
      return;
    }
    setSourceType('image');
    setUploadedPdf(null);
    setPageImages((prev) => [...prev, ...validUrls]);
    setExtractedPages([]);
    setCombinedText('');
  };

  const handleRunOcr = async () => {
    if (pageImages.length === 0) return;

    setRunning(true);
    setErrorMsg(null);
    setProgress(0);
    setStatusText(
      language === 'bn'
        ? `অফলাইন OCR প্রস্তুত হচ্ছে (${pageImages.length} পৃষ্ঠা)...`
        : `Preparing offline OCR (${pageImages.length} page${pageImages.length > 1 ? 's' : ''})...`
    );

    try {
      const detailed = await runOnDeviceOcrDetailedBatch(pageImages, ocrLang, {
        preprocess: preprocessScan,
        binarize: binarizeScan,
        onPageProgress: (pageIdx, pct, st) => {
          const overall = Math.round(((pageIdx + pct / 100) / pageImages.length) * 100);
          setProgress(overall);
          setStatusText(
            language === 'bn'
              ? `পৃষ্ঠা ${pageIdx + 1}/${pageImages.length}: ${st}`
              : `Page ${pageIdx + 1}/${pageImages.length}: ${st}`
          );
        },
      });

      const outPages = pageImages.map((imageDataUrl, idx) => ({
        imageDataUrl,
        ocrText: detailed[idx]?.text || '',
        confidence: detailed[idx]?.confidence,
        boxes: detailed[idx]?.boxes,
      }));
      const confList = outPages
        .map((p) => p.confidence)
        .filter((c): c is number => typeof c === 'number' && c > 0);
      setAvgConfidence(
        confList.length > 0
          ? Math.round(confList.reduce((acc, v) => acc + v, 0) / confList.length)
          : null
      );
      setExtractedPages(outPages);
      setCombinedText(
        outPages
          .map((p, idx) => (outPages.length > 1 ? `--- Page ${idx + 1} ---\n${p.ocrText}` : p.ocrText))
          .join('\n\n')
      );
      setProgress(100);
      setStatusText(language === 'bn' ? 'OCR সম্পন্ন হয়েছে' : 'OCR completed');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : language === 'bn'
          ? 'OCR প্রসেসিং ব্যর্থ হয়েছে।'
          : 'OCR processing failed'
      );
    } finally {
      setRunning(false);
    }
  };

  const handleSaveSearchable = async () => {
    if (extractedPages.length === 0 || savingSearchable) return;
    setSavingSearchable(true);
    setErrorMsg(null);
    try {
      const perPageEdits = new Map<number, string>();
      if (extractedPages.length > 1) {
        const markerRegex = /---\s*Page\s+(\d+)\s*---\s*\n?/gi;
        const matches = [...combinedText.matchAll(markerRegex)];
        for (let i = 0; i < matches.length; i++) {
          const pageIdx = parseInt(matches[i][1], 10) - 1;
          const start = (matches[i].index ?? 0) + matches[i][0].length;
          const end = i + 1 < matches.length ? (matches[i + 1].index ?? combinedText.length) : combinedText.length;
          if (pageIdx >= 0 && pageIdx < extractedPages.length) {
            perPageEdits.set(pageIdx, combinedText.slice(start, end).trim());
          }
        }
      }

      const pagesToSave = extractedPages.map((p, idx) => {
        const editedText =
          extractedPages.length === 1
            ? combinedText
            : perPageEdits.has(idx)
            ? perPageEdits.get(idx)!
            : p.ocrText;
        const useBoxes = editedText.trim() === p.ocrText.trim() && p.boxes && p.boxes.length > 0;
        return {
          imageDataUrl: p.imageDataUrl,
          ocrText: editedText,
          boxes: useBoxes
            ? p.boxes!.map((b) => ({
                text: b.text,
                xNorm: Math.max(0, Math.min(1, b.x / Math.max(1, b.pageWidth))),
                yNorm: Math.max(0, Math.min(1, b.y / Math.max(1, b.pageHeight))),
                wNorm: Math.max(0.002, Math.min(1, b.width / Math.max(1, b.pageWidth))),
                hNorm: Math.max(0.002, Math.min(1, b.height / Math.max(1, b.pageHeight))),
              }))
            : undefined,
        };
      });
      const pdfBytes = await createSearchablePdfFromOcr(pagesToSave);
      const thumb = await renderPageThumbnail(pdfBytes, 1, 200).catch(() => pagesToSave[0].imageDataUrl);
      const now = Date.now();
      const baseName =
        sourceType === 'pdf' && activePdfName
          ? activePdfName.replace(/\.pdf$/i, '_searchable.pdf')
          : `OCR_Searchable_${new Date(now).toISOString().slice(0, 10)}.pdf`;

      await onSaveSearchablePdf({
        id: `doc_ocr_${now}`,
        name: baseName,
        origin: 'scanned',
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now,
        sizeBytes: pdfBytes.byteLength,
        pageCount: pagesToSave.length,
        isStarred: false,
        isShared: false,
        isTrashed: false,
        folderId: null,
        thumbnailDataUrl: thumb,
        pdfBytes: cloneBuffer(pdfBytes),
        versions: [
          {
            id: `ver_${now}`,
            timestamp: now,
            note: `OCR Searchable PDF (${ocrLang})`,
            sizeBytes: pdfBytes.byteLength,
            pdfBytes: cloneBuffer(pdfBytes),
          },
        ],
      });
      emitAppToast({
        message:
          language === 'bn'
            ? `সার্চেবল পিডিএফ সেভ হয়েছে: ${baseName}`
            : `Saved Searchable PDF: ${baseName}`,
        variant: 'success',
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save searchable PDF.');
    } finally {
      setSavingSearchable(false);
    }
  };

  const matchCount =
    searchQuery.trim() && combinedText
      ? combinedText.toLowerCase().split(searchQuery.trim().toLowerCase()).length - 1
      : 0;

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
          <div>
            <h1 className="font-display text-sm font-bold text-[#142B4A] dark:text-white">
              {t.ocr.title}
            </h1>
            <p className="text-[11px] text-slate-500">
              {language === 'bn'
                ? 'ইংরেজি ও বাংলা লেখা শনাক্তকরণ'
                : 'English & বাংলা Recognition'}
            </p>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 max-w-3xl w-full mx-auto space-y-4">
        {/* Source Picker */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              onClick={() => {
                setSourceType('pdf');
                setErrorMsg(null);
                setExtractedPages([]);
                setCombinedText('');
              }}
              className={`min-h-[40px] rounded-lg text-xs font-semibold ${
                sourceType === 'pdf'
                  ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              {language === 'bn' ? 'পিডিএফ (ডিভাইস বা ভল্ট)' : 'PDF File (Upload or Vault)'}
            </button>
            <button
              onClick={() => {
                setSourceType('image');
                setErrorMsg(null);
                if (uploadedPdf || selectedDocId) {
                  setPageImages([]);
                }
                setExtractedPages([]);
                setCombinedText('');
              }}
              className={`min-h-[40px] rounded-lg text-xs font-semibold ${
                sourceType === 'image'
                  ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              {language === 'bn' ? 'ছবি / ফটো' : 'Image / Photo'}
            </button>
          </div>

          {sourceType === 'pdf' ? (
            <div className="space-y-2.5">
              <PdfSourcePicker
                language={language}
                docs={docs}
                selectedDocId={uploadedPdf ? '' : selectedDocId}
                maxListHeightClass="max-h-44"
                onImportDoc={async (rec) => {
                  if (onImportDoc) await onImportDoc(rec);
                }}
                onSelectDoc={(d) => {
                  setUploadedPdf(null);
                  setPdfRenderLimit(10);
                  setSelectedDocId(d.id);
                  setExtractedPages([]);
                  setCombinedText('');
                }}
              />

              {loadingPdfPages && (
                <div className="flex items-center gap-2 text-xs text-[#2563EB]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {language === 'bn'
                      ? 'OCR-এর জন্য পিডিএফ পৃষ্ঠা প্রস্তুত হচ্ছে...'
                      : 'Rendering PDF pages for OCR...'}
                  </span>
                </div>
              )}

              {!loadingPdfPages && pdfPageTotal > 0 && (
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {language === 'bn'
                      ? `প্রস্তুত: ${pdfPageTotal}টির মধ্যে ${pageImages.length}টি পৃষ্ঠা লোড হয়েছে`
                      : `Ready: ${pageImages.length} of ${pdfPageTotal} page(s) loaded`}
                  </span>
                  {pdfPageTotal > pageImages.length && (
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setPdfRenderLimit((n) => Math.min(pdfPageTotal, n + 10))}
                        className="text-[#2563EB] font-semibold hover:underline"
                      >
                        {language === 'bn' ? 'আরও (+১০)' : 'Load more (+10)'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPdfRenderLimit(pdfPageTotal)}
                        className="text-cyan-600 dark:text-cyan-400 font-semibold hover:underline"
                      >
                        {language === 'bn' ? `সব লোড (${pdfPageTotal})` : `Load All (${pdfPageTotal})`}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <label className="flex items-center justify-center gap-2 min-h-[56px] rounded-xl border-2 border-dashed border-[#2563EB]/45 bg-[#2563EB]/5 cursor-pointer hover:bg-[#2563EB]/10 text-sm font-semibold text-[#2563EB]">
                <ImagePlus className="w-5 h-5" />
                <span>
                  {language === 'bn'
                    ? 'ডিভাইস থেকে ছবি বা স্ক্যান নির্বাচন করুন'
                    : 'Import Photo / Image from Device Storage'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleUploadImage}
                  className="hidden"
                />
              </label>

              {vaultDocs.length > 0 && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
                    {language === 'bn'
                      ? 'অথবা রিসেন্ট ফাইল থেকে OCR করুন'
                      : 'Or OCR from Recent Files'}
                  </span>
                  <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    {[...vaultDocs]
                      .sort((a, b) => (b.lastOpenedAt || b.updatedAt) - (a.lastOpenedAt || a.updatedAt))
                      .slice(0, 6)
                      .map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => {
                            setSourceType('pdf');
                            setUploadedPdf(null);
                            setPdfRenderLimit(10);
                            setSelectedDocId(d.id);
                            setExtractedPages([]);
                            setCombinedText('');
                          }}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium whitespace-nowrap shrink-0 hover:border-[#2563EB]"
                        >
                          {d.name} ({d.pageCount}p)
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {pageImages.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
              {pageImages.map((img, i) => (
                <div
                  key={i}
                  className="relative shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-800"
                >
                  <img
                    src={img}
                    alt={`Page ${i + 1}`}
                    onError={() => {
                      setPageImages((prev) => prev.filter((_, idx) => idx !== i));
                    }}
                    className="h-24 w-auto block"
                  />
                  {sourceType === 'image' && (
                    <button
                      type="button"
                      onClick={() => setPageImages((prev) => prev.filter((_, idx) => idx !== i))}
                      aria-label={language === 'bn' ? 'ছবি সরান' : 'Remove image'}
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/80 text-white flex items-center justify-center hover:bg-rose-600"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-mono-nums">
                    P{i + 1}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Language & Engine Configuration */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
              {t.ocr.language}
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'eng', label: t.ocr.langEn },
                  { id: 'ben', label: t.ocr.langBn },
                  { id: 'eng+ben', label: t.ocr.langBoth },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  onClick={() => setOcrLang(item.id)}
                  className={`min-h-[42px] rounded-xl text-xs font-semibold border transition-colors ${
                    ocrLang === item.id
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-2 min-w-0">
              <ScanText className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span className="truncate">{t.ocr.engineDevice}</span>
            </div>
            <button
              type="button"
              disabled={downloadingPack || running}
              onClick={async () => {
                setDownloadingPack(true);
                setPackProgress(0);
                setErrorMsg(null);
                try {
                  const st = await warmOfflineOcrPack('eng+ben', (pct) => setPackProgress(pct));
                  setOfflineStatus(st);
                  emitAppToast({
                    message:
                      language === 'bn'
                        ? 'অফলাইন OCR প্যাক (EN + বাংলা) সংরক্ষিত হয়েছে!'
                        : 'Offline OCR Pack (EN + বাংলা) cached & ready!',
                    variant: 'success',
                  });
                } catch {
                  setErrorMsg(
                    language === 'bn'
                      ? 'অফলাইন OCR প্যাক ডাউনলোড করা যায়নি।'
                      : 'Could not download offline OCR language pack.'
                  );
                } finally {
                  setDownloadingPack(false);
                }
              }}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition-colors ${
                offlineStatus.eng && offlineStatus.ben
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[#2563EB]'
              }`}
            >
              {downloadingPack ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{packProgress}%</span>
                </>
              ) : offlineStatus.eng && offlineStatus.ben ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'অফলাইন প্রস্তুত' : 'Offline Ready'}</span>
                </>
              ) : (
                <>
                  <HardDriveDownload className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'অফলাইন প্যাক সেভ' : 'Download Offline Pack'}</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4 px-1 text-xs text-slate-700 dark:text-slate-300">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={preprocessScan}
                onChange={(e) => setPreprocessScan(e.target.checked)}
                className="accent-[#2563EB] w-4 h-4"
              />
              <span className="font-medium">
                {language === 'bn'
                  ? 'স্ক্যান করা ছবি পরিষ্কার করুন (উচ্চ স্পষ্টতা)'
                  : 'Enhance Scanned Image (Auto-Contrast & Upscale)'}
              </span>
            </label>
            {preprocessScan && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={binarizeScan}
                  onChange={(e) => setBinarizeScan(e.target.checked)}
                  className="accent-[#2563EB] w-4 h-4"
                />
                <span className="font-medium">
                  {language === 'bn' ? 'হাই-কনট্রাস্ট সাদা-কালো' : 'High-Contrast Binarize'}
                </span>
              </label>
            )}
          </div>

          <button
            onClick={handleRunOcr}
            disabled={running || loadingPdfPages || pageImages.length === 0}
            className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-blue-600 disabled:opacity-40 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanText className="w-4 h-4" />}
            <span>{running ? `${statusText} (${progress}%)` : t.ocr.startOcr}</span>
          </button>

          {running && (
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#06B6D4] transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{errorMsg}</p>
          )}
        </div>

        {/* Recognized Text Output */}
        {combinedText && (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            {avgConfidence !== null && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-500">
                  {language === 'bn' ? 'OCR ফলাফল' : 'Recognized Document Text'}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded font-mono-nums font-semibold ${
                    avgConfidence >= 80
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                      : avgConfidence >= 60
                      ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                      : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {language === 'bn' ? `সঠিকতার হার: ${avgConfidence}%` : `Confidence: ${avgConfidence}%`}
                </span>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-1 min-w-[180px] bg-slate-100 dark:bg-slate-800 rounded-xl px-3 min-h-[40px]">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setMatchCursor(0);
                  }}
                  placeholder={language === 'bn' ? 'শনাক্তকৃত লেখা খুঁজুন...' : 'Search recognized text...'}
                  className="bg-transparent text-xs flex-1 min-w-0 focus:outline-none"
                />
                {searchQuery && (
                  <>
                    <span className="text-[11px] font-mono-nums text-[#2563EB] shrink-0">
                      {matchCount} {language === 'bn' ? 'বার' : 'hits'}
                    </span>
                    {matchCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const q = searchQuery.trim().toLowerCase();
                          const lower = combinedText.toLowerCase();
                          let foundIdx = lower.indexOf(q, matchCursor);
                          if (foundIdx === -1) foundIdx = lower.indexOf(q, 0);
                          if (foundIdx !== -1 && ocrTextAreaRef.current) {
                            ocrTextAreaRef.current.focus();
                            ocrTextAreaRef.current.setSelectionRange(foundIdx, foundIdx + q.length);
                            setMatchCursor(foundIdx + q.length);
                          }
                        }}
                        title={language === 'bn' ? 'পরবর্তী মিল দেখুন' : 'Jump to next match'}
                        className="p-1 rounded-lg bg-[#2563EB]/15 text-[#2563EB] hover:bg-[#2563EB]/25 shrink-0"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setMatchCursor(0);
                      }}
                      aria-label={language === 'bn' ? 'সার্চ মুছুন' : 'Clear search'}
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  ocrTextAreaRef.current?.focus();
                  ocrTextAreaRef.current?.select();
                }}
                className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                {language === 'bn' ? 'সব সিলেক্ট' : 'Select All'}
              </button>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(combinedText);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                {copied ? (language === 'bn' ? 'কপি হয়েছে' : 'Copied') : t.ocr.copyAll}
              </button>
            </div>

            <textarea
              ref={ocrTextAreaRef}
              value={combinedText}
              onChange={(e) => setCombinedText(e.target.value)}
              rows={10}
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                onClick={() => {
                  const buf = new TextEncoder().encode(combinedText).buffer;
                  void saveBufferToDeviceStorage(buf, 'ocr-extracted.txt', 'text/plain;charset=utf-8');
                }}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                {t.ocr.exportTxt}
              </button>
              <button
                onClick={() => {
                  const escapeHtml = (s: string) =>
                    s
                      .replace(/&/g, '&amp;')
                      .replace(/</g, '&lt;')
                      .replace(/>/g, '&gt;')
                      .replace(/"/g, '&quot;');
                  const html = combinedText
                    .split('\n\n')
                    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`)
                    .join('');
                  onOpenInWordCreator(html);
                }}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <FileText className="w-4 h-4 text-[#2563EB]" />
                {t.ocr.exportDocx}
              </button>
              <button
                onClick={handleSaveSearchable}
                disabled={savingSearchable}
                className="min-h-[44px] rounded-xl bg-[#142B4A] dark:bg-[#2563EB] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                {savingSearchable ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ScanText className="w-4 h-4" />
                )}
                <span>
                  {savingSearchable
                    ? language === 'bn'
                      ? 'সেভ হচ্ছে...'
                      : 'Saving...'
                    : t.ocr.makeSearchablePdf}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
