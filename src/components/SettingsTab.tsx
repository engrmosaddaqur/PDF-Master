import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Download,
  HardDrive,
  HardDriveDownload,
  Info,
  Languages,
  Loader2,
  Monitor,
  MonitorSmartphone,
  Moon,
  Shield,
  Smartphone,
  Sun,
  Tablet,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppSettings,
  DocumentRecord,
  FolderRecord,
  PaperSizeKey,
  UiLayoutMode,
} from '../types';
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
import { useUiMode } from '../hooks/useUiMode';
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
  const { selectedUiMode, resolvedUiMode, isMobileMode } = useUiMode();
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
  const isBn = settings.language === 'bn';

  const layoutModeChoices: Array<{
    id: UiLayoutMode;
    label: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'auto',
      label: t.settings.layoutAuto,
      desc: t.settings.layoutAutoDesc,
      icon: <MonitorSmartphone className="w-5 h-5" />,
    },
    {
      id: 'desktop',
      label: t.settings.layoutDesktop,
      desc: t.settings.layoutDesktopDesc,
      icon: <Monitor className="w-5 h-5" />,
    },
    {
      id: 'tablet',
      label: t.settings.layoutTablet,
      desc: t.settings.layoutTabletDesc,
      icon: <Tablet className="w-5 h-5" />,
    },
    {
      id: 'mobile',
      label: t.settings.layoutMobile,
      desc: t.settings.layoutMobileDesc,
      icon: <Smartphone className="w-5 h-5" />,
    },
  ];

  const resolvedModeLabel =
    resolvedUiMode === 'desktop'
      ? t.settings.layoutDesktop
      : resolvedUiMode === 'tablet'
      ? t.settings.layoutTablet
      : t.settings.layoutMobile;

  const handleExportBackup = async () => {
    try {
      const signatures = await getAllSignatures().catch(() => []);
      const res = await exportVaultZipBackup(docs, folders, signatures);
      onUpdateSettings({ lastBackupAt: Date.now() });
      setBackupNotice(
        isBn
          ? `ZIP ব্যাকআপ সম্পন্ন (${res.docCount} ফাইল, ${res.folderCount} ফোল্ডার)।`
          : `ZIP backup exported (${res.docCount} files, ${res.folderCount} folders).`
      );
    } catch {
      setBackupNotice(isBn ? 'ব্যাকআপ এক্সপোর্ট ব্যর্থ হয়েছে।' : 'Failed to export backup.');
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
        isBn
          ? `${parsed.documents.length}টি ডকুমেন্ট ও ${parsed.folders.length}টি ফোল্ডার পুনরুদ্ধার হয়েছে।`
          : `Restored ${parsed.documents.length} document(s) and ${parsed.folders.length} folder(s).`
      );
    } catch {
      setBackupNotice(
        isBn ? 'ব্যাকআপ ফাইল পুনরুদ্ধার করা যায়নি।' : 'Failed to restore backup file.'
      );
    }
    setTimeout(() => setBackupNotice(null), 3000);
  };

  return (
    <div className={`space-y-5 pb-8 mx-auto ${isMobileMode ? 'max-w-xl' : 'max-w-5xl'}`}>
      {/* Executive Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {t.settings.title}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isBn
              ? 'ওয়ার্কস্পেস লেআউট, থিম, ডিফল্ট পেপার ও অফলাইন ভল্ট নিয়ন্ত্রণ করুন'
              : 'Configure workspace layout mode, appearance, defaults, and offline vault storage.'}
          </p>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-nums flex items-center gap-2">
          <span>{resolvedModeLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{settings.language === 'bn' ? 'বাংলা' : 'English'}</span>
          <span aria-hidden="true">·</span>
          <span>{settings.defaultPageSize}</span>
        </div>
      </div>

      {/* Primary Featured Section: Display & Workspace Mode (Auto / Desktop / Tablet / Mobile) */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <MonitorSmartphone className="w-4 h-4 text-[#2563EB]" />
              <span>{t.settings.layoutModeTitle}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t.settings.layoutModeDesc}
            </p>
          </div>
          <span className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] whitespace-nowrap">
            {isBn ? `সক্রিয়: ${resolvedModeLabel}` : `Active: ${resolvedModeLabel}`}
          </span>
        </div>

        <div
          className={`grid gap-2.5 ${
            isMobileMode ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'
          }`}
        >
          {layoutModeChoices.map((item) => {
            const active = selectedUiMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onUpdateSettings({ uiMode: item.id })}
                aria-pressed={active}
                className={`min-h-[96px] p-3.5 rounded-xl border text-left flex flex-col justify-between gap-2 transition-colors ${
                  active
                    ? 'border-[#2563EB] bg-[#2563EB]/8 text-slate-900 dark:text-white ring-1 ring-[#2563EB]/40'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={
                      active
                        ? 'text-[#2563EB] dark:text-[#60A5FA]'
                        : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {item.icon}
                  </span>
                  {active && (
                    <CheckCircle2 className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                  )}
                </div>
                <div>
                  <div className="text-xs font-bold leading-snug">{item.label}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5 line-clamp-2">
                    {item.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Two-Column Enterprise Grid on Desktop & Tablet; Single Column on Mobile */}
      <div className={`grid gap-4 ${isMobileMode ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'}`}>
        {/* Left Column: Language, Appearance & Viewer Defaults */}
        <div className="space-y-4">
          {/* Language & Appearance */}
          <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <div className="space-y-2.5">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Languages className="w-4 h-4 text-[#2563EB]" />
                <span>{t.settings.language}</span>
              </h2>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800">
                {(
                  [
                    { id: 'en', label: 'English' },
                    { id: 'bn', label: 'বাংলা (Bengali)' },
                  ] as const
                ).map((item) => {
                  const active = settings.language === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdateSettings({ language: item.id })}
                      className={`min-h-[40px] rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Sun className="w-4 h-4 text-[#2563EB]" />
                <span>{t.settings.appearance}</span>
              </h2>
              <div className="grid grid-cols-3 gap-2">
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
                      type="button"
                      onClick={() => onUpdateSettings({ theme: item.id })}
                      className={`min-h-[58px] px-2 rounded-lg border flex flex-col items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-[#60A5FA]'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      {item.icon}
                      <span className="whitespace-nowrap">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Viewer & Paper Preferences */}
          <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Monitor className="w-4 h-4 text-[#2563EB]" />
              <span>{t.settings.preferences}</span>
            </h2>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t.settings.defaultView}
              </p>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800 max-w-xs">
                {(
                  [
                    { id: 'continuous', label: isBn ? 'ধারাবাহিক' : 'Continuous' },
                    { id: 'single', label: isBn ? 'একক পৃষ্ঠা' : 'Single page' },
                  ] as const
                ).map((item) => {
                  const active = settings.defaultViewMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdateSettings({ defaultViewMode: item.id })}
                      className={`min-h-[38px] px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t.settings.defaultPaper}
              </p>
              <div className="grid grid-cols-5 gap-1.5">
                {DEFAULT_PAPER_CHOICES.filter((k) => PAPER_DIMENSIONS[k]).map((key) => {
                  const active = settings.defaultPageSize === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onUpdateSettings({ defaultPageSize: key })}
                      className={`min-h-[38px] px-2 rounded-lg border text-xs font-semibold font-mono-nums transition-colors ${
                        active
                          ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-[#60A5FA]'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      {key}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 cursor-pointer min-h-[42px]">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {t.settings.autoCrop}
              </span>
              <input
                type="checkbox"
                checked={settings.scannerAutoCrop}
                onChange={(e) => onUpdateSettings({ scannerAutoCrop: e.target.checked })}
                className="w-4 h-4 accent-[#2563EB]"
              />
            </label>
          </section>
        </div>

        {/* Right Column: Storage, Backup, Privacy & About */}
        <div className="space-y-4">
          {/* Storage & Offline OCR */}
          <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-[#2563EB]" />
              <span>{t.settings.storageTitle}</span>
            </h2>

            <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white font-mono-nums">
                  {docs.length} {isBn ? 'টি ফাইল সংরক্ষিত' : 'files stored'}
                  {folders.length > 0 &&
                    ` · ${folders.length} ${isBn ? 'টি ফোল্ডার' : 'folders'}`}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-nums">
                  {formatBytes(storageStats.totalBytes)}{' '}
                  {isBn ? 'মোট ব্যবহৃত' : 'total used'}
                  {storageStats.totalVersionBytes > 0 &&
                    ` · ${formatBytes(storageStats.totalVersionBytes)} ${
                      isBn ? 'পুরনো সংস্করণ' : 'version history'
                    }`}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {isBn ? 'শেষ ব্যাকআপ:' : 'Last backup:'}{' '}
                  <span className="font-semibold text-slate-800 dark:text-slate-200 font-mono-nums">
                    {settings.lastBackupAt
                      ? formatRelativeTime(settings.lastBackupAt, settings.language)
                      : isBn
                      ? 'নেওয়া হয়নি'
                      : 'Never'}
                  </span>
                </p>
                {backupDue && (
                  <p className="mt-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    <span>{isBn ? 'ব্যাকআপ নেওয়ার সময় হয়েছে' : 'Backup recommended'}</span>
                  </p>
                )}
              </div>
            </div>

            {backupNotice && (
              <p className="text-xs text-[#2563EB] dark:text-[#60A5FA] font-semibold">
                {backupNotice}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="min-h-[42px] rounded-lg bg-slate-50 dark:bg-[#0B1120] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 text-slate-800 dark:text-slate-200 transition-colors"
              >
                <Download className="w-4 h-4 text-[#2563EB]" />
                <span>{t.settings.exportBackup}</span>
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="min-h-[42px] rounded-lg bg-slate-50 dark:bg-[#0B1120] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 text-slate-800 dark:text-slate-200 transition-colors"
              >
                <Upload className="w-4 h-4 text-[#2563EB]" />
                <span>{t.settings.importBackup}</span>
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
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <BellRing className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>{isBn ? 'ব্যাকআপ রিমাইন্ডার' : 'Auto-backup reminder'}</span>
              </p>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800">
                {(
                  [
                    { days: 0 as const, label: isBn ? 'বন্ধ' : 'Off' },
                    { days: 1 as const, label: isBn ? 'প্রতিদিন' : 'Daily' },
                    { days: 7 as const, label: isBn ? 'সাপ্তাহিক' : 'Weekly' },
                  ] as const
                ).map((opt) => {
                  const active = (settings.autoBackupIntervalDays ?? 7) === opt.days;
                  return (
                    <button
                      key={opt.days}
                      type="button"
                      onClick={() => onUpdateSettings({ autoBackupIntervalDays: opt.days })}
                      className={`min-h-[36px] rounded-md text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Offline OCR Language Pack Pre-Downloader */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {isBn ? 'অফলাইন OCR ল্যাঙ্গুয়েজ প্যাক' : 'Offline OCR Language Pack'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isBn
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
                      isBn
                        ? 'অফলাইন OCR প্যাক (EN + বাংলা) সংরক্ষিত হয়েছে।'
                        : 'Offline OCR Pack (EN + বাংলা) cached.'
                    );
                    setTimeout(() => setBackupNotice(null), 2600);
                  } catch {
                    setBackupNotice(
                      isBn ? 'OCR প্যাক ডাউনলোড ব্যর্থ হয়েছে।' : 'Failed to cache OCR pack.'
                    );
                    setTimeout(() => setBackupNotice(null), 2600);
                  } finally {
                    setDownloadingOcr(false);
                  }
                }}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 ${
                  ocrPackStatus.eng && ocrPackStatus.ben
                    ? 'bg-emerald-600/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                    : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
                }`}
              >
                {downloadingOcr ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span className="font-mono-nums">{ocrProgress}%</span>
                  </>
                ) : ocrPackStatus.eng && ocrPackStatus.ben ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{isBn ? 'প্রস্তুত' : 'Ready'}</span>
                  </>
                ) : (
                  <>
                    <HardDriveDownload className="w-3.5 h-3.5" />
                    <span>{isBn ? 'ডাউনলোড' : 'Download'}</span>
                  </>
                )}
              </button>
            </div>

            {(storageStats.oldVersionCount > 0 || docs.length > 0 || trashedCount > 0) && (
              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                {storageStats.oldVersionCount > 0 && onPruneOldVersions && (
                  <button
                    type="button"
                    disabled={pruningVersions}
                    onClick={async () => {
                      setPruningVersions(true);
                      try {
                        const res = await onPruneOldVersions();
                        setBackupNotice(
                          isBn
                            ? `${res.prunedCount}টি পুরনো সংস্করণ মুছে ${formatBytes(res.freedBytes)} জায়গা খালি হয়েছে।`
                            : `Cleared ${res.prunedCount} old version(s), freeing ${formatBytes(res.freedBytes)}.`
                        );
                        setTimeout(() => setBackupNotice(null), 3200);
                      } catch {
                        setBackupNotice(
                          isBn
                            ? 'পুরনো সংস্করণ মুছতে সমস্যা হয়েছে।'
                            : 'Failed to prune old versions.'
                        );
                        setTimeout(() => setBackupNotice(null), 3200);
                      } finally {
                        setPruningVersions(false);
                      }
                    }}
                    className="min-h-[38px] px-2 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {pruningVersions ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <HardDrive className="w-4 h-4" />
                    )}
                    <span>
                      {isBn
                        ? `পুরনো সংস্করণ মুছুন (${storageStats.oldVersionCount})`
                        : `Prune Old Versions (${storageStats.oldVersionCount})`}
                    </span>
                  </button>
                )}
                {docs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAll(true)}
                    className="min-h-[38px] px-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{t.settings.deleteAllFiles}</span>
                  </button>
                )}
                {trashedCount > 0 && (
                  <button
                    type="button"
                    onClick={onEmptyTrash}
                    className="min-h-[38px] px-2 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>
                      {t.settings.emptyTrash} ({trashedCount})
                    </span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Privacy & About */}
          <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <div className="space-y-2.5">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#2563EB]" />
                <span>{t.settings.privacyTitle}</span>
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {isBn
                  ? 'আপনার ফাইলগুলো কেবল আপনার ডিভাইসেই প্রক্রিয়াজাত ও সংরক্ষিত হয়। অনুমতি ছাড়া কিছুই আপলোড করা হয় না।'
                  : 'Your files are processed and stored strictly on this device. Nothing is uploaded.'}
              </p>

              <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[40px]">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {t.settings.localOnly}
                </span>
                <input
                  type="checkbox"
                  checked={settings.localOnlyMode}
                  onChange={(e) => onUpdateSettings({ localOnlyMode: e.target.checked })}
                  className="w-4 h-4 accent-[#2563EB]"
                />
              </label>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Info className="w-4 h-4 text-[#2563EB]" />
                <span>{t.settings.aboutTitle}</span>
              </h2>
              <div className="flex items-center gap-3">
                <PdfMasterLogo
                  size={44}
                  showWordmark
                  showTagline
                  tagline={t.tagline}
                />
              </div>
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                <span>
                  {isBn ? 'তৈরি করেছেন:' : 'Developed by'}{' '}
                  <strong className="font-semibold text-slate-900 dark:text-white">Mosaddaq</strong>
                </span>
                <span className="font-mono-nums text-slate-500 dark:text-slate-400">
                  Version {typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0'}
                </span>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* In-App Delete All Files Confirmation Modal */}
      {confirmDeleteAll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {isBn ? 'সব ফাইল মুছে ফেলবেন?' : 'Delete all files?'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {isBn
                ? 'এই ডিভাইস থেকে সংরক্ষিত সব পিডিএফ স্থায়ীভাবে মুছে যাবে। আগে ব্যাকআপ এক্সপোর্ট করে নিতে পারেন।'
                : 'This permanently removes all documents stored on this device. Export a backup first if you want to keep a copy.'}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDeleteAll(false)}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteAllFiles();
                  setConfirmDeleteAll(false);
                }}
                className="min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
              >
                {isBn ? 'সব মুছুন' : 'Delete all'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
