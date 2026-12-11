import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Download,
  HardDrive,
  HardDriveDownload,
  Info,
  KeyRound,
  Languages,
  Loader2,
  Monitor,
  MonitorSmartphone,
  Moon,
  PenTool,
  RefreshCw,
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
import {
  exportPortableSyncBundle,
  importPortableSyncBundle,
  isEncryptedSyncBundle,
} from '../services/continuityService';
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
  const syncBundleInputRef = useRef<HTMLInputElement | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [pruningVersions, setPruningVersions] = useState(false);
  const [ocrPackStatus, setOcrPackStatus] = useState<OfflineOcrStatus>(() => getOfflineOcrStatus());
  const [downloadingOcr, setDownloadingOcr] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [syncPassphrase, setSyncPassphrase] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [pendingEncryptedBundle, setPendingEncryptedBundle] = useState<ArrayBuffer | null>(null);
  const [unlockPassphrase, setUnlockPassphrase] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);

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

  const handleExportSyncBundle = async () => {
    setSyncBusy(true);
    try {
      const signatures = await getAllSignatures().catch(() => []);
      const res = await exportPortableSyncBundle(
        docs,
        folders,
        signatures,
        settings,
        syncPassphrase.trim() || undefined
      );
      setBackupNotice(
        isBn
          ? `পোর্টেবল সিঙ্ক বান্ডেল (${res.docCount} ফাইল${res.encrypted ? ', পাসওয়ার্ড সুরক্ষিত' : ''}) ডাউনলোড হয়েছে।`
          : `Exported portable sync bundle (${res.docCount} docs${res.encrypted ? ', AES-GCM encrypted' : ''}).`
      );
      setSyncPassphrase('');
    } catch {
      setBackupNotice(isBn ? 'সিঙ্ক বান্ডেল তৈরি ব্যর্থ হয়েছে।' : 'Failed to create sync bundle.');
    } finally {
      setSyncBusy(false);
      setTimeout(() => setBackupNotice(null), 3200);
    }
  };

  const applyImportedSyncBundle = async (buf: ArrayBuffer, pass?: string) => {
    const restored = await importPortableSyncBundle(buf, pass);
    await onRestoreBackupDocs(restored);
    if (restored.settings) {
      onUpdateSettings(restored.settings);
    }
    setBackupNotice(
      isBn
        ? `সিঙ্ক বান্ডেল থেকে ${restored.documents.length}টি ডকুমেন্ট সিঙ্ক হয়েছে।`
        : `Synced ${restored.documents.length} document(s) from portable bundle.`
    );
    setTimeout(() => setBackupNotice(null), 3200);
  };

  const handleImportSyncBundleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSyncBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const encrypted = await isEncryptedSyncBundle(buf);
      if (encrypted) {
        setPendingEncryptedBundle(buf);
        setUnlockPassphrase('');
        setUnlockError(null);
      } else {
        await applyImportedSyncBundle(buf);
      }
    } catch (err) {
      setBackupNotice(
        err instanceof Error ? err.message : isBn ? 'সিঙ্ক বান্ডেল পড়া যায়নি।' : 'Failed to import sync bundle.'
      );
      setTimeout(() => setBackupNotice(null), 3200);
    } finally {
      setSyncBusy(false);
    }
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

            {/* Universal Input Ergonomics & Continuity */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <PenTool className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>{isBn ? 'ইউনিভার্সাল ইনপুট ও প্যানেল ডক' : 'Universal Input & Panel Ergonomics'}</span>
              </p>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {isBn ? 'থাম্বনেইল / টুলস প্যানেল অবস্থান (হ্যান্ডেডনেস)' : 'Panel Dock Side (Handedness)'}
                </p>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800">
                  {(
                    [
                      { id: 'left', label: isBn ? 'স্ট্যান্ডার্ড (বামে থাম্বনেইল)' : 'Standard (Left Rail)' },
                      { id: 'right', label: isBn ? 'বাঁ-হাতি (ডানে থাম্বনেইল)' : 'Left-Handed (Right Rail)' },
                    ] as const
                  ).map((opt) => {
                    const active = (settings.panelDockSide ?? 'left') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateSettings({ panelDockSide: opt.id })}
                        className={`min-h-[36px] px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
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

              <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[38px]">
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 block">
                    {isBn ? 'স্টাইলাস পাম রিজেকশন' : 'Stylus Palm Rejection'}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'আঁকার সময় হাতের স্পর্শ উপেক্ষা করে শুধু স্টাইলাস/মাউস গ্রহণ করবে'
                      : 'Ignore touch strokes while drawing or signing with a pen/stylus'}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settings.stylusPalmRejection)}
                  onChange={(e) => onUpdateSettings({ stylusPalmRejection: e.target.checked })}
                  className="w-4 h-4 accent-[#2563EB] shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[38px]">
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 block">
                    {isBn ? 'সর্বশেষ সেশন ও ট্যাব পুনরুদ্ধার' : 'Restore Last Session & Open Tabs'}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'অ্যাপ খুললে আগের খোলা ভল্ট ট্যাব ও পৃষ্ঠা স্বয়ংক্রিয়ভাবে চালু করবে'
                      : 'Automatically reopen previous Vault workspace tabs on launch'}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.restoreLastSession !== false}
                  onChange={(e) => onUpdateSettings({ restoreLastSession: e.target.checked })}
                  className="w-4 h-4 accent-[#2563EB] shrink-0"
                />
              </label>

              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {isBn ? 'রিবন ও কন্ট্রোল টুল ডেনসিটি' : 'Toolbar Control Density'}
                </p>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800">
                  {(
                    [
                      { id: 'compact', label: isBn ? 'কম্প্যাক্ট আইকন (ডেস্কটপ)' : 'Compact Icons' },
                      { id: 'touch', label: isBn ? 'টাচ কমফোর্টেবল (বড়)' : 'Touch Comfortable' },
                    ] as const
                  ).map((opt) => {
                    const active = (settings.toolbarDensity ?? 'compact') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateSettings({ toolbarDensity: opt.id })}
                        className={`min-h-[36px] px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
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

              <div className="grid grid-cols-3 gap-2 pt-1">
                <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800 cursor-pointer">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                    {isBn ? 'রুলার' : 'Rulers'}
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.showRulers)}
                    onChange={(e) => onUpdateSettings({ showRulers: e.target.checked })}
                    className="w-3.5 h-3.5 accent-[#2563EB] shrink-0"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800 cursor-pointer">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                    {isBn ? 'গ্রিড' : 'Grid'}
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.showGrid)}
                    onChange={(e) => onUpdateSettings({ showGrid: e.target.checked })}
                    className="w-3.5 h-3.5 accent-[#2563EB] shrink-0"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800 cursor-pointer">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                    {isBn ? 'অর্থো স্ন্যাপ' : 'Ortho Snap'}
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.orthoSnap)}
                    onChange={(e) => onUpdateSettings({ orthoSnap: e.target.checked })}
                    className="w-3.5 h-3.5 accent-[#2563EB] shrink-0"
                  />
                </label>
              </div>
            </div>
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

            {/* Local-First Portable Cross-Device Sync Bundle (.pmbundle) */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5 text-[#2563EB]" />
                    <span>{isBn ? 'পোর্টেবল ক্রস-ডিভাইস সিঙ্ক (.pmbundle)' : 'Portable Cross-Device Sync (.pmbundle)'}</span>
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'ডকুমেন্ট, বুকমার্ক, মাপ ও স্বাক্ষর অন্য ডিভাইসে অফলাইনে স্থানান্তর করুন'
                      : 'Transfer documents, bookmarks, measurements & signatures offline with optional AES-256 encryption'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[160px]">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="password"
                    value={syncPassphrase}
                    onChange={(e) => setSyncPassphrase(e.target.value)}
                    placeholder={isBn ? 'ঐচ্ছিক এনক্রিপশন পাসওয়ার্ড...' : 'Optional bundle passphrase...'}
                    className="w-full min-h-[38px] pl-8 pr-3 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={handleExportSyncBundle}
                  className="min-h-[38px] px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {syncBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  <span>{isBn ? 'বান্ডেল এক্সপোর্ট' : 'Export Bundle'}</span>
                </button>
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={() => syncBundleInputRef.current?.click()}
                  className="min-h-[38px] px-3 rounded-lg bg-slate-50 dark:bg-[#0B1120] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>{isBn ? 'বান্ডেল ইমপোর্ট' : 'Import Bundle'}</span>
                </button>
              </div>
              <input
                ref={syncBundleInputRef}
                type="file"
                accept=".pmbundle,.zip,application/octet-stream,application/zip"
                onChange={handleImportSyncBundleFile}
                className="hidden"
              />
            </div>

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
      {/* Encrypted Sync Bundle Passphrase Modal */}
      {pendingEncryptedBundle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#2563EB]" />
              <span>{isBn ? 'এনক্রিপ্টেড সিঙ্ক বান্ডেল আনলক করুন' : 'Unlock Encrypted Sync Bundle'}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isBn
                ? 'এই .pmbundle ফাইলটি AES-GCM এনক্রিপ্টেড। ভল্ট ইমপোর্ট করতে পাসওয়ার্ড দিন।'
                : 'This .pmbundle file is encrypted with AES-GCM. Enter its passphrase to import.'}
            </p>
            <input
              type="password"
              value={unlockPassphrase}
              onChange={(e) => {
                setUnlockPassphrase(e.target.value);
                setUnlockError(null);
              }}
              placeholder={isBn ? 'পাসওয়ার্ড লিখুন...' : 'Enter passphrase...'}
              autoFocus
              className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#2563EB]"
            />
            {unlockError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold">{unlockError}</p>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setPendingEncryptedBundle(null);
                  setUnlockPassphrase('');
                  setUnlockError(null);
                }}
                className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={syncBusy || !unlockPassphrase.trim()}
                onClick={async () => {
                  if (!pendingEncryptedBundle) return;
                  setSyncBusy(true);
                  try {
                    await applyImportedSyncBundle(pendingEncryptedBundle, unlockPassphrase);
                    setPendingEncryptedBundle(null);
                    setUnlockPassphrase('');
                  } catch (err) {
                    setUnlockError(
                      err instanceof Error
                        ? err.message
                        : isBn
                        ? 'পাসওয়ার্ড ভুল হয়েছে।'
                        : 'Incorrect passphrase.'
                    );
                  } finally {
                    setSyncBusy(false);
                  }
                }}
                className="min-h-[42px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold disabled:opacity-50"
              >
                {syncBusy ? (isBn ? 'আনলক হচ্ছে...' : 'Unlocking...') : isBn ? 'আনলক ও সিঙ্ক' : 'Unlock & Sync'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
