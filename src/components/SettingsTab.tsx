import React, { useRef, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Download,
  HardDrive,
  HardDriveDownload,
  Info,
  Languages,
  Loader2,
  Monitor,
  Moon,
  Shield,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppSettings, DocumentRecord, FolderRecord, PaperSizeKey } from '../types';
import { getT } from '../i18n/translations';
import { PAPER_DIMENSIONS } from '../services/pdfEngine';
import {
  calculateVaultStorageStats,
  exportVaultZipBackup,
  formatBytes,
  formatRelativeTime,
  getAllSignatures,
  isBackupDue,
  type ParsedVaultBackup,
  parseVaultBackupFile,
} from '../services/storageService';
import {
  getOfflineOcrStatus,
  warmOfflineOcrPack,
  type OfflineOcrStatus,
} from '../services/ocrService';
import { PdfMasterLogo } from './Logo';

interface SettingsTabProps {
  settings: AppSettings;
  docs: DocumentRecord[];
  folders?: FolderRecord[];
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onEmptyTrash: () => Promise<void>;
  onDeleteAllFiles: () => Promise<void>;
  onPruneOldVersions?: () => Promise<{ prunedCount: number; freedBytes: number }>;
  onRestoreBackupDocs: (payload: ParsedVaultBackup) => Promise<void>;
}

const DEFAULT_PAPER_CHOICES: PaperSizeKey[] = [
  'A0',
  'A1',
  'A2',
  'A3',
  'A4',
  'A5',
  'A6',
  'Letter',
  'Legal',
  'Executive',
];

export const SettingsTab: React.FC<SettingsTabProps> = ({
  settings,
  docs,
  folders = [],
  onUpdateSettings,
  onEmptyTrash,
  onDeleteAllFiles,
  onPruneOldVersions,
  onRestoreBackupDocs,
}) => {
  const t = getT(settings.language);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [pruningVersions, setPruningVersions] = useState(false);
  const [ocrPackStatus, setOcrPackStatus] = useState<OfflineOcrStatus>(() => getOfflineOcrStatus());
  const [downloadingOcr, setDownloadingOcr] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);

  const storageStats = calculateVaultStorageStats(docs);
  const trashedCount = storageStats.trashedCount;
  const backupDue = isBackupDue(settings, docs.length);

  const handleExportBackup = async () => {
    try {
      const signatures = await getAllSignatures().catch(() => []);
      const res = await exportVaultZipBackup(docs, folders, signatures);
      onUpdateSettings({ lastBackupAt: Date.now() });
      setBackupNotice(
        settings.language === 'bn'
          ? `ZIP ব্যাকআপ সম্পন্ন (${res.docCount} ফাইল, ${res.folderCount} ফোল্ডার)।`
          : `ZIP backup exported (${res.docCount} files, ${res.folderCount} folders).`
      );
    } catch {
      setBackupNotice(
        settings.language === 'bn' ? 'ব্যাকআপ এক্সপোর্ট ব্যর্থ হয়েছে।' : 'Failed to export backup.'
      );
    }
    setTimeout(() => setBackupNotice(null), 2600);
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseVaultBackupFile(buf, file.name);
      await onRestoreBackupDocs(parsed);
      setBackupNotice(
        settings.language === 'bn'
          ? `${parsed.documents.length}টি ডকুমেন্ট ও ${parsed.folders.length}টি ফোল্ডার পুনরুদ্ধার হয়েছে।`
          : `Restored ${parsed.documents.length} document(s) and ${parsed.folders.length} folder(s).`
      );
    } catch {
      setBackupNotice(
        settings.language === 'bn'
          ? 'ব্যাকআপ ফাইল পুনরুদ্ধার করা যায়নি।'
          : 'Failed to restore backup file.'
      );
    }
    setTimeout(() => setBackupNotice(null), 3000);
  };

  return (
    <div className="space-y-4 pb-8 max-w-2xl mx-auto">
      <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
        {t.settings.title}
      </h1>

      {/* Language Card */}
      <section className="rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-4 space-y-3">
        <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Languages className="w-4 h-4 text-[#3B82F6]" />
          {t.settings.language}
        </h2>
        <div className="grid grid-cols-2 gap-2.5">
          {(
            [
              { id: 'en', label: 'English' },
              { id: 'bn', label: 'বাংলা' },
            ] as const
          ).map((item) => {
            const active = settings.language === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onUpdateSettings({ language: item.id })}
                className={`min-h-[46px] rounded-full border text-sm font-bold transition-all ${
                  active
                    ? 'border-[#3B82F6] bg-[#2563EB]/15 text-[#2563EB] dark:text-[#60A5FA]'
                    : 'border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1322] text-slate-700 dark:text-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Appearance Card (Light | Dark | Automatic) */}
      <section className="rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-4 space-y-3">
        <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Sun className="w-4 h-4 text-[#3B82F6]" />
          {t.settings.appearance}
        </h2>
        <div className="grid grid-cols-3 gap-2.5">
          {(
            [
              { id: 'light', label: t.settings.light, icon: <Sun className="w-4 h-4" /> },
              { id: 'dark', label: t.settings.dark, icon: <Moon className="w-4 h-4" /> },
              { id: 'auto', label: t.settings.auto, icon: <Monitor className="w-4 h-4" /> },
            ] as const
          ).map((item) => {
            const active = settings.theme === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onUpdateSettings({ theme: item.id })}
                className={`min-h-[68px] px-2 rounded-2xl border flex flex-col items-center justify-center gap-1.5 text-xs font-bold transition-all ${
                  active
                    ? 'border-[#3B82F6] bg-[#2563EB]/15 text-[#2563EB] dark:text-[#60A5FA]'
                    : 'border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1322] text-slate-700 dark:text-slate-300'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Viewer Card */}
      <section className="rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-4 space-y-4">
        <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Monitor className="w-4 h-4 text-[#3B82F6]" />
          {t.settings.preferences}
        </h2>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t.settings.defaultView}
          </p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'continuous', label: settings.language === 'bn' ? 'ধারাবাহিক' : 'Continuous' },
                { id: 'single', label: settings.language === 'bn' ? 'একক পৃষ্ঠা' : 'Single page' },
              ] as const
            ).map((item) => {
              const active = settings.defaultViewMode === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onUpdateSettings({ defaultViewMode: item.id })}
                  className={`min-h-[40px] px-5 rounded-full border text-xs font-bold transition-all ${
                    active
                      ? 'border-[#3B82F6] bg-[#2563EB]/15 text-[#2563EB] dark:text-[#60A5FA]'
                      : 'border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1322] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t.settings.defaultPaper}
          </p>
          <div className="flex flex-wrap gap-2">
            {DEFAULT_PAPER_CHOICES.filter((k) => PAPER_DIMENSIONS[k]).map((key) => {
              const active = settings.defaultPageSize === key;
              return (
                <button
                  key={key}
                  onClick={() => onUpdateSettings({ defaultPageSize: key })}
                  className={`min-h-[38px] px-4 rounded-full border text-xs font-bold transition-all ${
                    active
                      ? 'border-[#3B82F6] bg-[#2563EB]/15 text-[#2563EB] dark:text-[#60A5FA]'
                      : 'border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1322] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {key}
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer min-h-[40px]">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t.settings.autoCrop}
          </span>
          <input
            type="checkbox"
            checked={settings.scannerAutoCrop}
            onChange={(e) => onUpdateSettings({ scannerAutoCrop: e.target.checked })}
            className="w-5 h-5 accent-[#3B82F6]"
          />
        </label>
      </section>

      {/* Storage Card */}
      <section className="rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-4 space-y-3">
        <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <HardDrive className="w-4 h-4 text-[#3B82F6]" />
          {t.settings.storageTitle}
        </h2>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white font-mono-nums">
              {docs.length} {settings.language === 'bn' ? 'টি ফাইল সংরক্ষিত' : 'files stored'}
              {folders.length > 0 &&
                ` · ${folders.length} ${settings.language === 'bn' ? 'টি ফোল্ডার' : 'folders'}`}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-nums">
              {formatBytes(storageStats.totalBytes)}{' '}
              {settings.language === 'bn' ? 'মোট ব্যবহৃত' : 'total used'}
              {storageStats.totalVersionBytes > 0 &&
                ` (${formatBytes(storageStats.totalVersionBytes)} ${
                  settings.language === 'bn' ? 'পুরনো সংস্করণ' : 'version history'
                })`}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {settings.language === 'bn' ? 'শেষ ব্যাকআপ:' : 'Last backup:'}{' '}
              <span className="text-slate-800 dark:text-slate-200">
                {settings.lastBackupAt
                  ? formatRelativeTime(settings.lastBackupAt, settings.language)
                  : settings.language === 'bn'
                  ? 'এখনো নেওয়া হয়নি'
                  : 'Never'}
              </span>
            </p>
            {backupDue && (
              <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-bold">
                {settings.language === 'bn' ? 'ব্যাকআপ নেওয়ার সময় হয়েছে' : 'Backup recommended'}
              </span>
            )}
          </div>
        </div>

        {backupNotice && (
          <p className="text-xs text-[#3B82F6] font-semibold">{backupNotice}</p>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={handleExportBackup}
            className="min-h-[42px] rounded-2xl bg-slate-100 dark:bg-[#0D1322] border border-slate-200 dark:border-[#1E293B] text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            {t.settings.exportBackup}
          </button>
          <button
            onClick={() => backupInputRef.current?.click()}
            className="min-h-[42px] rounded-2xl bg-slate-100 dark:bg-[#0D1322] border border-slate-200 dark:border-[#1E293B] text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Upload className="w-4 h-4" />
            {t.settings.importBackup}
          </button>
        </div>
        <input
          ref={backupInputRef}
          type="file"
          accept=".zip,.json,application/zip,application/json"
          onChange={handleImportBackup}
          className="hidden"
        />

        {/* Auto-Backup Reminder Cadence */}
        <div className="pt-2 border-t border-slate-100 dark:border-[#1E293B]/70 space-y-2">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
            <BellRing className="w-3.5 h-3.5 text-[#3B82F6]" />
            <span>
              {settings.language === 'bn' ? 'ব্যাকআপ রিমাইন্ডার' : 'Auto-backup reminder'}
            </span>
          </p>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { days: 0 as const, label: settings.language === 'bn' ? 'বন্ধ' : 'Off' },
                { days: 1 as const, label: settings.language === 'bn' ? 'প্রতিদিন' : 'Daily' },
                { days: 7 as const, label: settings.language === 'bn' ? 'সাপ্তাহিক' : 'Weekly' },
              ] as const
            ).map((opt) => {
              const active = (settings.autoBackupIntervalDays ?? 7) === opt.days;
              return (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => onUpdateSettings({ autoBackupIntervalDays: opt.days })}
                  className={`min-h-[38px] rounded-xl border text-xs font-bold transition-all ${
                    active
                      ? 'border-[#3B82F6] bg-[#2563EB]/15 text-[#2563EB] dark:text-[#60A5FA]'
                      : 'border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0D1322] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Offline OCR Language Pack Pre-Downloader */}
        <div className="pt-2 border-t border-slate-100 dark:border-[#1E293B]/70 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
              {settings.language === 'bn' ? 'অফলাইন OCR ল্যাঙ্গুয়েজ প্যাক' : 'Offline OCR Language Pack'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {settings.language === 'bn'
                ? 'ইন্টারনেট ছাড়াই English ও বাংলা OCR ব্যবহারের জন্য সেভ করুন'
                : 'Cache English & বাংলা OCR data locally for 100% offline use'}
            </p>
          </div>
          <button
            type="button"
            disabled={downloadingOcr}
            onClick={async () => {
              setDownloadingOcr(true);
              setOcrProgress(0);
              try {
                const st = await warmOfflineOcrPack('eng+ben', (pct) => setOcrProgress(pct));
                setOcrPackStatus(st);
                setBackupNotice(
                  settings.language === 'bn'
                    ? 'অফলাইন OCR প্যাক (EN + বাংলা) সংরক্ষিত হয়েছে।'
                    : 'Offline OCR Pack (EN + বাংলা) cached.'
                );
                setTimeout(() => setBackupNotice(null), 2600);
              } catch {
                setBackupNotice(
                  settings.language === 'bn'
                    ? 'OCR প্যাক ডাউনলোড ব্যর্থ হয়েছে।'
                    : 'Failed to cache OCR pack.'
                );
                setTimeout(() => setBackupNotice(null), 2600);
              } finally {
                setDownloadingOcr(false);
              }
            }}
            className={`min-h-[38px] px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 ${
              ocrPackStatus.eng && ocrPackStatus.ben
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                : 'bg-[#2563EB] text-white'
            }`}
          >
            {downloadingOcr ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{ocrProgress}%</span>
              </>
            ) : ocrPackStatus.eng && ocrPackStatus.ben ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{settings.language === 'bn' ? 'প্রস্তুত' : 'Ready'}</span>
              </>
            ) : (
              <>
                <HardDriveDownload className="w-3.5 h-3.5" />
                <span>{settings.language === 'bn' ? 'ডাউনলোড' : 'Download'}</span>
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          {storageStats.oldVersionCount > 0 && onPruneOldVersions && (
            <button
              type="button"
              disabled={pruningVersions}
              onClick={async () => {
                setPruningVersions(true);
                try {
                  const res = await onPruneOldVersions();
                  setBackupNotice(
                    settings.language === 'bn'
                      ? `${res.prunedCount}টি পুরনো সংস্করণ মুছে ${formatBytes(res.freedBytes)} জায়গা খালি হয়েছে।`
                      : `Cleared ${res.prunedCount} old version(s), freeing ${formatBytes(res.freedBytes)}.`
                  );
                  setTimeout(() => setBackupNotice(null), 3200);
                } catch {
                  setBackupNotice(
                    settings.language === 'bn'
                      ? 'পুরনো সংস্করণ মুছতে সমস্যা হয়েছে।'
                      : 'Failed to prune old versions.'
                  );
                  setTimeout(() => setBackupNotice(null), 3200);
                } finally {
                  setPruningVersions(false);
                }
              }}
              className="min-h-[40px] px-2 text-xs font-bold text-[#3B82F6] hover:text-blue-400 flex items-center gap-1.5 disabled:opacity-50"
            >
              {pruningVersions ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <HardDrive className="w-4 h-4" />
              )}
              <span>
                {settings.language === 'bn'
                  ? `পুরনো সংস্করণ মুছুন (${storageStats.oldVersionCount})`
                  : `Prune Old Versions (${storageStats.oldVersionCount})`}
              </span>
            </button>
          )}
          {docs.length > 0 && (
            <button
              onClick={() => setConfirmDeleteAll(true)}
              className="min-h-[40px] px-2 text-xs font-bold text-rose-500 hover:text-rose-400 flex items-center gap-1.5"
            >
              <Trash2 className="w-4 h-4" />
              <span>{t.settings.deleteAllFiles}</span>
            </button>
          )}
          {trashedCount > 0 && (
            <button
              onClick={onEmptyTrash}
              className="min-h-[40px] px-2 text-xs font-bold text-amber-500 hover:text-amber-400 flex items-center gap-1.5"
            >
              <Trash2 className="w-4 h-4" />
              <span>
                {t.settings.emptyTrash} ({trashedCount})
              </span>
            </button>
          )}
        </div>
      </section>

      {/* Privacy Card */}
      <section className="rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-4 space-y-3">
        <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#3B82F6]" />
          {t.settings.privacyTitle}
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          {settings.language === 'bn'
            ? 'আপনার ফাইলগুলো কেবল আপনার ডিভাইসেই প্রক্রিয়াজাত ও সংরক্ষিত হয়। অনুমতি ছাড়া কিছুই আপলোড করা হয় না।'
            : 'Your files are processed and stored only on this device. Nothing is uploaded.'}
        </p>

        <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[40px]">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            {t.settings.localOnly}
          </span>
          <input
            type="checkbox"
            checked={settings.localOnlyMode}
            onChange={(e) => onUpdateSettings({ localOnlyMode: e.target.checked })}
            className="w-5 h-5 accent-[#3B82F6]"
          />
        </label>
      </section>

      {/* About Card */}
      <section className="rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-4 space-y-3">
        <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Info className="w-4 h-4 text-[#3B82F6]" />
          {t.settings.aboutTitle}
        </h2>
        <div className="flex items-center gap-3">
          <PdfMasterLogo
            size={48}
            showWordmark
            showTagline
            tagline={t.tagline}
          />
        </div>
        <div className="pt-2 border-t border-slate-100 dark:border-[#1E293B]/70 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
          <span>
            {settings.language === 'bn' ? 'তৈরি করেছেন:' : 'Developed by'}{' '}
            <strong className="font-semibold text-slate-900 dark:text-white">Mosaddaq</strong>
          </span>
          <span className="font-mono-nums text-slate-500 dark:text-slate-400">
            Version {typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0'}
          </span>
        </div>
      </section>

      {/* In-App Delete All Files Confirmation Modal (No window.confirm) */}
      {confirmDeleteAll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-5 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {settings.language === 'bn' ? 'সব ফাইল মুছে ফেলবেন?' : 'Delete all files?'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {settings.language === 'bn'
                ? 'এই ডিভাইস থেকে সংরক্ষিত সব পিডিএফ স্থায়ীভাবে মুছে যাবে। আগে ব্যাকআপ এক্সপোর্ট করে নিতে পারেন।'
                : 'This permanently removes all documents stored on this device. Export a backup first if you want to keep a copy.'}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() => setConfirmDeleteAll(false)}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-[#1A243B] text-xs font-semibold"
              >
                {settings.language === 'bn' ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                onClick={async () => {
                  await onDeleteAllFiles();
                  setConfirmDeleteAll(false);
                }}
                className="min-h-[44px] rounded-xl bg-rose-600 text-white text-xs font-bold"
              >
                {settings.language === 'bn' ? 'সব মুছুন' : 'Delete all'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
