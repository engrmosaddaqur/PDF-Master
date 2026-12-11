import React, { useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Download,
  FileArchive,
  FolderOpen,
  Layers,
  Loader2,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AppLanguage, DocumentRecord } from '../types';
import {
  addWatermarkToPdf,
  applyBatesNumberingToPdf,
  cloneBuffer,
  compressPdfWithReport,
  encryptPdfWithPassword,
  flattenPdfBytes,
  getPdfDocumentInfo,
  renderPageThumbnail,
  rotateAllPages,
  sanitizePdfBytes,
} from '../services/pdfEngine';
import { convertToPdfA2b } from '../services/universalSecurityAndCompliance';
import { formatBytes } from '../services/storageService';
import { emitAppToast, saveBufferToDeviceStorage } from '../services/deviceFileActions';

interface BatchPipelineModalProps {
  language: AppLanguage;
  docs: DocumentRecord[];
  preselectedDocId?: string;
  onClose: () => void;
  onSaveResultDoc: (newDoc: DocumentRecord) => Promise<void>;
}

type PipelineStageId =
  | 'compress'
  | 'rotate90'
  | 'watermark'
  | 'flatten'
  | 'sanitize'
  | 'bates'
  | 'pdfA'
  | 'protect';

interface PipelineStageDef {
  id: PipelineStageId;
  en: string;
  bn: string;
  descEn: string;
  descBn: string;
}

const DEFAULT_STAGE_ORDER: PipelineStageDef[] = [
  {
    id: 'sanitize',
    en: 'Sanitize Metadata & Scripts',
    bn: 'মেটাডাটা ও স্ক্রিপ্ট মুছুন',
    descEn: 'Strip hidden author metadata, outlines & JavaScript',
    descBn: 'লেখক, বুকমার্ক ও জাভাস্ক্রিপ্ট স্ক্রিপ্ট পরিষ্কার করে',
  },
  {
    id: 'flatten',
    en: 'Flatten Forms & Annotations',
    bn: 'ফর্ম ও টীকা ফ্ল্যাটেন',
    descEn: 'Burn interactive fields into static page graphics',
    descBn: 'ফর্ম ফিল্ড ও টীকাগুলো স্থায়ী ভেক্টরে রূপান্তর করে',
  },
  {
    id: 'rotate90',
    en: 'Rotate Pages (+90°)',
    bn: 'সব পৃষ্ঠা ঘোরান (+৯০°)',
    descEn: 'Rotate every page clockwise by 90 degrees',
    descBn: 'প্রতিটি পৃষ্ঠা ঘড়ির কাঁটার দিকে ৯০° ঘোরায়',
  },
  {
    id: 'watermark',
    en: 'Apply Text Watermark',
    bn: 'ওয়াটারমার্ক বসান',
    descEn: 'Stamp diagonal text across all pages',
    descBn: 'সব পৃষ্ঠায় তির্যক জলছাপ বসায়',
  },
  {
    id: 'bates',
    en: 'Bates Legal Numbering',
    bn: 'বেটস কোড নাম্বারিং',
    descEn: 'Sequential archival stamp per page',
    descBn: 'ধারাবাহিক আইনি ও আর্কাইভ নম্বর বসায়',
  },
  {
    id: 'compress',
    en: 'Smart PDF Compression',
    bn: 'স্মার্ট কমপ্রেশন',
    descEn: 'Optimize embedded photos while keeping sharp vector text',
    descBn: 'ভেক্টর লেখা স্পষ্ট রেখে ফাইল সাইজ ছোট করে',
  },
  {
    id: 'pdfA',
    en: 'Convert to PDF/A-2b Archival',
    bn: 'PDF/A-2b আর্কাইভে রূপান্তর',
    descEn: 'Embed ISO 19005-2 XMP compliance stream',
    descBn: 'দীর্ঘমেয়াদী আর্কাইভের জন্য ISO XMP যুক্ত করে',
  },
  {
    id: 'protect',
    en: 'Protect with PDF Password',
    bn: 'পাসওয়ার্ড সুরক্ষা',
    descEn: 'Encrypt output PDFs with AES-256 open password',
    descBn: 'আউটপুট পিডিএফে AES-256 পাসওয়ার্ড লক বসায়',
  },
];

interface QueueDocItem {
  id: string;
  name: string;
  pageCount: number;
  sizeBytes: number;
  pdfBytes: ArrayBuffer;
}

export const BatchPipelineModal: React.FC<BatchPipelineModalProps> = ({
  language,
  docs,
  preselectedDocId,
  onClose,
  onSaveResultDoc,
}) => {
  const isBn = language === 'bn';
  const availableDocs = useMemo(
    () => docs.filter((d) => !d.isTrashed && !d.isVaultLocked),
    [docs]
  );

  const [selectedVaultIds, setSelectedVaultIds] = useState<string[]>(() =>
    preselectedDocId
      ? [preselectedDocId]
      : availableDocs[0]
      ? [availableDocs[0].id]
      : []
  );
  const [extraDeviceDocs, setExtraDeviceDocs] = useState<QueueDocItem[]>([]);
  const [stageOrder, setStageOrder] = useState<PipelineStageDef[]>(DEFAULT_STAGE_ORDER);
  const [enabledStages, setEnabledStages] = useState<Set<PipelineStageId>>(
    () => new Set(['sanitize', 'compress'])
  );
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  const [batesPrefix, setBatesPrefix] = useState('ARC-');
  const [passwordInput, setPasswordInput] = useState('');
  const [saveToVault, setSaveToVault] = useState(true);
  const [downloadZip, setDownloadZip] = useState(true);

  const [running, setRunning] = useState(false);
  const [completedCount, setCompletedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [currentLabel, setCurrentLabel] = useState('');
  const [resultZip, setResultZip] = useState<{ bytes: ArrayBuffer; name: string } | null>(null);
  const [summaryText, setSummaryText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const activeQueue: QueueDocItem[] = useMemo(() => {
    const vaultSelected = availableDocs
      .filter((d) => selectedVaultIds.includes(d.id))
      .map((d) => ({
        id: d.id,
        name: d.name,
        pageCount: d.pageCount,
        sizeBytes: d.sizeBytes,
        pdfBytes: d.pdfBytes,
      }));
    return [...vaultSelected, ...extraDeviceDocs];
  }, [availableDocs, selectedVaultIds, extraDeviceDocs]);

  const activeStages = useMemo(
    () => stageOrder.filter((s) => enabledStages.has(s.id)),
    [stageOrder, enabledStages]
  );

  const toggleStage = (id: PipelineStageId) => {
    setEnabledStages((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const moveStage = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= stageOrder.length) return;
    setStageOrder((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleImportDevicePdfs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const imported: QueueDocItem[] = [];
    for (const file of files) {
      try {
        const buf = await file.arrayBuffer();
        const info = await getPdfDocumentInfo(buf).catch(() => ({ pageCount: 1 }));
        imported.push({
          id: `ext_batch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          pageCount: info.pageCount,
          sizeBytes: buf.byteLength,
          pdfBytes: cloneBuffer(buf),
        });
      } catch {
        // Skip unreadable PDFs
      }
    }
    if (imported.length > 0) {
      setExtraDeviceDocs((prev) => [...prev, ...imported]);
    }
  };

  const handleRunPipeline = async () => {
    setErrorText(null);
    setSummaryText(null);
    setResultZip(null);

    if (activeQueue.length === 0) {
      setErrorText(
        isBn
          ? 'প্রথমে কমপক্ষে একটি PDF নির্বাচন বা ইমপোর্ট করুন।'
          : 'Select or import at least one PDF document.'
      );
      return;
    }
    if (activeStages.length === 0) {
      setErrorText(
        isBn
          ? 'কমপক্ষে একটি পাইপলাইন ধাপ চালু করুন।'
          : 'Enable at least one pipeline stage to execute.'
      );
      return;
    }
    if (enabledStages.has('watermark') && !watermarkText.trim()) {
      setErrorText(isBn ? 'ওয়াটারমার্ক টেক্সট লিখুন।' : 'Enter watermark text before running.');
      return;
    }
    if (enabledStages.has('protect') && passwordInput.trim().length < 4) {
      setErrorText(
        isBn
          ? 'পাসওয়ার্ড সুরক্ষার জন্য কমপক্ষে ৪ অক্ষরের পাসওয়ার্ড দিন।'
          : 'Enter a password of at least 4 characters for encryption.'
      );
      return;
    }

    setRunning(true);
    setCompletedCount(0);
    setTotalCount(activeQueue.length);

    try {
      const zip = new JSZip();
      const usedZipNames = new Set<string>();
      let batesCounter = 1;
      let totalInBytes = 0;
      let totalOutBytes = 0;

      for (let i = 0; i < activeQueue.length; i++) {
        const item = activeQueue[i];
        setCurrentLabel(`${item.name} (${i + 1}/${activeQueue.length})`);
        totalInBytes += item.sizeBytes;
        let working = cloneBuffer(item.pdfBytes);

        for (const stage of activeStages) {
          if (stage.id === 'sanitize') {
            working = await sanitizePdfBytes(working, {
              stripMetadata: true,
              flattenForms: false,
              stripOutline: true,
              stripLinks: false,
            });
          } else if (stage.id === 'flatten') {
            working = await flattenPdfBytes(working, { stripLinks: false });
          } else if (stage.id === 'rotate90') {
            working = await rotateAllPages(working, 90);
          } else if (stage.id === 'watermark') {
            working = await addWatermarkToPdf(working, {
              text: watermarkText.trim(),
              opacity: 0.24,
              fontSize: 42,
              color: '#2563EB',
              angle: 45,
            });
          } else if (stage.id === 'bates') {
            working = await applyBatesNumberingToPdf(working, {
              prefix: batesPrefix,
              suffix: '',
              startNumber: batesCounter,
              digits: 6,
              position: 'bottom-right',
              fontSize: 9.5,
              color: '#1E3A5F',
            });
            batesCounter += Math.max(1, item.pageCount);
          } else if (stage.id === 'compress') {
            const res = await compressPdfWithReport(working, 'smart-images');
            working = res.bytes;
          } else if (stage.id === 'pdfA') {
            const res = await convertToPdfA2b(working, {
              title: item.name.replace(/\.pdf$/i, ''),
            });
            working = res.bytes;
          } else if (stage.id === 'protect') {
            working = await encryptPdfWithPassword(working, passwordInput.trim(), undefined, {
              cipher: 'aes-256',
              permissions: {
                allowPrint: true,
                allowCopy: true,
                allowModify: true,
                allowAnnotate: true,
              },
            });
          }
        }

        totalOutBytes += working.byteLength;
        const outName = item.name.replace(/\.pdf$/i, '_pipeline.pdf');

        if (saveToVault) {
          const info = await getPdfDocumentInfo(working).catch(() => ({ pageCount: item.pageCount }));
          const thumb = await renderPageThumbnail(working, 1, 200).catch(() => undefined);
          const now = Date.now();
          await onSaveResultDoc({
            id: `doc_pipe_${now}_${Math.random().toString(36).slice(2, 6)}`,
            name: outName,
            origin: 'edited',
            createdAt: now,
            updatedAt: now,
            lastOpenedAt: now,
            sizeBytes: working.byteLength,
            pageCount: info.pageCount,
            isStarred: false,
            isShared: false,
            isTrashed: false,
            folderId: null,
            thumbnailDataUrl: thumb,
            pdfBytes: cloneBuffer(working),
            versions: [
              {
                id: `ver_${now}`,
                timestamp: now,
                note: `Batch Pipeline (${activeStages.map((s) => s.id).join(' -> ')})`,
                sizeBytes: working.byteLength,
                pdfBytes: cloneBuffer(working),
              },
            ],
          });
        }

        let zipEntry = outName;
        let dup = 2;
        while (usedZipNames.has(zipEntry.toLowerCase())) {
          zipEntry = outName.replace(/\.pdf$/i, `_${dup}.pdf`);
          dup += 1;
        }
        usedZipNames.add(zipEntry.toLowerCase());
        zip.file(zipEntry, cloneBuffer(working));
        setCompletedCount(i + 1);
      }

      const zipBytes = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
      const zipName = `PDF_Pipeline_${new Date().toISOString().slice(0, 10)}.zip`;
      setResultZip({ bytes: zipBytes, name: zipName });
      if (downloadZip) {
        await saveBufferToDeviceStorage(zipBytes, zipName, 'application/zip');
      }

      const summary = isBn
        ? `${activeQueue.length}টি ফাইলের ওপর ${activeStages.length}টি ধাপ সম্পন্ন (${formatBytes(totalInBytes)} → ${formatBytes(totalOutBytes)})।`
        : `Processed ${activeQueue.length} PDF(s) across ${activeStages.length} stage(s) (${formatBytes(totalInBytes)} → ${formatBytes(totalOutBytes)}).`;
      setSummaryText(summary);
      emitAppToast({ message: summary, variant: 'success' });
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : isBn
          ? 'ব্যাচ পাইপলাইন ব্যর্থ হয়েছে।'
          : 'Batch pipeline failed.'
      );
    } finally {
      setRunning(false);
      setCurrentLabel('');
    }
  };

  return (
    <div className="fixed inset-x-0 bottom-[var(--pm-desktop-bottom,0px)] top-[var(--pm-desktop-top,0px)] z-40 flex flex-col bg-[#F8FAFC] dark:bg-[#0B1120]">
      <header className="flex items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-[#171B24] border-b border-slate-200 dark:border-[#272F3D] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-sm font-bold text-[#142B4A] dark:text-white truncate">
              {isBn ? 'ব্যাচ পাইপলাইন স্টুডিও' : 'Batch Pipeline Studio'}
            </h1>
            <p className="text-[11px] text-slate-500 font-mono-nums truncate">
              {activeQueue.length} {isBn ? 'ফাইল' : 'PDF(s)'} · {activeStages.length}{' '}
              {isBn ? 'ধাপ সক্রিয়' : 'stage(s) active'}
            </p>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 max-w-3xl w-full mx-auto space-y-4">
        {/* Step 1: Select PDFs */}
        <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              {isBn ? '১. ইনপুট পিডিএফ নির্বাচন' : '1. Input PDF Queue'}
            </h2>
            <label className="px-2.5 py-1.5 rounded-lg bg-[#2563EB]/10 text-[#2563EB] hover:bg-[#2563EB]/20 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
              <FolderOpen className="w-3.5 h-3.5" />
              <span>{isBn ? 'ডিভাইস থেকে যোগ' : 'Add Local PDFs'}</span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                multiple
                onChange={(e) => void handleImportDevicePdfs(e)}
                className="hidden"
              />
            </label>
          </div>

          {extraDeviceDocs.length > 0 && (
            <div className="space-y-1">
              {extraDeviceDocs.map((item) => (
                <div
                  key={item.id}
                  className="px-3 py-1.5 rounded-lg border border-[#2563EB]/40 bg-[#2563EB]/5 flex items-center justify-between text-xs"
                >
                  <span className="truncate font-semibold">
                    {item.name} ({item.pageCount}p · {formatBytes(item.sizeBytes)})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setExtraDeviceDocs((prev) => prev.filter((x) => x.id !== item.id))
                    }
                    className="p-1 text-rose-500"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
            {availableDocs.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-500">
                {isBn
                  ? 'ভল্টে কোনো আনলক করা পিডিএফ নেই — উপরে ডিভাইস থেকে যোগ করুন।'
                  : 'No unlocked Vault PDFs — add PDFs from your device above.'}
              </p>
            ) : (
              availableDocs.map((d) => {
                const checked = selectedVaultIds.includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() =>
                      setSelectedVaultIds((prev) =>
                        prev.includes(d.id) ? prev.filter((id) => id !== d.id) : [...prev, d.id]
                      )
                    }
                    className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs transition-colors ${
                      checked ? 'bg-[#2563EB]/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">{d.name}</p>
                      <p className="text-[10.5px] font-mono-nums text-slate-500">
                        {d.pageCount}p · {formatBytes(d.sizeBytes)}
                      </p>
                    </div>
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                        checked
                          ? 'bg-[#2563EB] border-[#2563EB] text-white'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Step 2: Ordered Pipeline Stages */}
        <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>{isBn ? '২. পাইপলাইন ধাপ ও ক্রম' : '2. Ordered Pipeline Stages'}</span>
            </h2>
            <span className="text-[11px] font-mono-nums text-slate-500">
              {activeStages.length}/{stageOrder.length}
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
            {stageOrder.map((stage, idx) => {
              const active = enabledStages.has(stage.id);
              return (
                <div
                  key={stage.id}
                  className={`px-3 py-2 flex items-center justify-between gap-2 ${
                    active ? 'bg-[#2563EB]/5' : ''
                  }`}
                >
                  <label className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleStage(stage.id)}
                      className="w-4 h-4 accent-[#2563EB] rounded shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {isBn ? stage.bn : stage.en}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {isBn ? stage.descBn : stage.descEn}
                      </p>
                    </div>
                  </label>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveStage(idx, -1)}
                      aria-label="Move stage up"
                      className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === stageOrder.length - 1}
                      onClick={() => moveStage(idx, 1)}
                      aria-label="Move stage down"
                      className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {(enabledStages.has('watermark') ||
            enabledStages.has('bates') ||
            enabledStages.has('protect')) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs">
              {enabledStages.has('watermark') && (
                <label className="block">
                  <span className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {isBn ? 'ওয়াটারমার্ক টেক্সট' : 'Watermark Text'}
                  </span>
                  <input
                    type="text"
                    value={watermarkText}
                    onChange={(e) => setWatermarkText(e.target.value)}
                    className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </label>
              )}
              {enabledStages.has('bates') && (
                <label className="block">
                  <span className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {isBn ? 'বেটস প্রিফিক্স' : 'Bates Prefix'}
                  </span>
                  <input
                    type="text"
                    value={batesPrefix}
                    onChange={(e) => setBatesPrefix(e.target.value)}
                    className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-nums"
                  />
                </label>
              )}
              {enabledStages.has('protect') && (
                <label className="block">
                  <span className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {isBn ? 'পাসওয়ার্ড' : 'Open Password'}
                  </span>
                  <input
                    type="password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Min 4 chars"
                    className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </label>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={saveToVault}
                onChange={(e) => setSaveToVault(e.target.checked)}
                className="w-4 h-4 accent-[#2563EB] rounded"
              />
              <span className="font-medium">
                {isBn ? 'ভল্টে প্রতিটি ফাইল সেভ করুন' : 'Save processed PDFs to Vault'}
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={downloadZip}
                onChange={(e) => setDownloadZip(e.target.checked)}
                className="w-4 h-4 accent-[#2563EB] rounded"
              />
              <span className="font-medium">
                {isBn ? 'স্বয়ংক্রিয়ভাবে ZIP ডাউনলোড' : 'Download combined .ZIP archive'}
              </span>
            </label>
          </div>
        </section>

        {/* Progress & Execute */}
        <section className="space-y-3">
          {running && totalCount > 0 && (
            <div className="p-3 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                  {currentLabel || (isBn ? 'প্রসেস চলছে...' : 'Running pipeline...')}
                </span>
                <span className="font-mono-nums font-bold text-[#2563EB]">
                  {completedCount}/{totalCount}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#2563EB] transition-all duration-200 rounded-full"
                  style={{ width: `${Math.round((completedCount / Math.max(1, totalCount)) * 100)}%` }}
                />
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={running}
            onClick={() => void handleRunPipeline()}
            className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-blue-600 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            <span>
              {running
                ? isBn
                  ? `পাইপলাইন চলছে (${completedCount}/${totalCount})...`
                  : `Running Pipeline (${completedCount}/${totalCount})...`
                : isBn
                ? `পাইপলাইন চালান (${activeQueue.length} ফাইল · ${activeStages.length} ধাপ)`
                : `Run Pipeline (${activeQueue.length} PDF(s) · ${activeStages.length} stage(s))`}
            </span>
          </button>

          {summaryText && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 space-y-2.5">
              <div className="flex items-center gap-2 font-semibold">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{summaryText}</span>
              </div>
              {resultZip && (
                <button
                  type="button"
                  onClick={() =>
                    void saveBufferToDeviceStorage(
                      resultZip.bytes,
                      resultZip.name,
                      'application/zip'
                    )
                  }
                  className="min-h-[38px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center gap-1.5"
                >
                  <FileArchive className="w-3.5 h-3.5" />
                  <Download className="w-3.5 h-3.5" />
                  <span>{resultZip.name}</span>
                </button>
              )}
            </div>
          )}

          {errorText && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
              {errorText}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
