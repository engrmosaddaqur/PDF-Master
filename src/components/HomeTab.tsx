import React, { useMemo, useState } from 'react';
import {
  Camera,
  ChevronRight,
  Combine,
  Download,
  Edit3,
  FilePlus2,
  FileText,
  FileUp,
  Folder,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  Minimize2,
  RefreshCw,
  RotateCw,
  ScanText,
  Scissors,
  Search,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import type {
  ActiveWorkspace,
  AppLanguage,
  DocumentCategory,
  DocumentRecord,
} from '../types';
import { getT } from '../i18n/translations';
import { formatBytes, formatRelativeTime } from '../services/storageService';
import { useUiMode } from '../hooks/useUiMode';
import { PdfMasterLogo } from './Logo';

interface HomeTabProps {
  language: AppLanguage;
  docs: DocumentRecord[];
  backupDue?: boolean;
  onBackupNow?: () => Promise<void>;
  onSnoozeBackup?: () => void;
  onImportPdf: () => void;
  onOpenWorkspace: (ws: ActiveWorkspace) => void;
  onPickDocForWorkspace: (mode: 'editor' | 'organizer') => void;
  onNavigateFiles: (cat: DocumentCategory) => void;
  onNavigateTools: () => void;
}

export const HomeTab: React.FC<HomeTabProps> = ({
  language,
  docs,
  backupDue = false,
  onBackupNow,
  onSnoozeBackup,
  onImportPdf,
  onOpenWorkspace,
  onPickDocForWorkspace,
  onNavigateFiles,
  onNavigateTools,
}) => {
  const t = getT(language);
  const { isDesktopMode, isTabletMode, isMobileMode } = useUiMode();
  const [search, setSearch] = useState('');
  const [backingUp, setBackingUp] = useState(false);
  const [recentLayout, setRecentLayout] = useState<'grid' | 'table'>('grid');

  const activeDocs = useMemo(
    () => docs.filter((d) => !d.isTrashed).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt),
    [docs]
  );

  const vaultStats = useMemo(() => {
    let totalPages = 0;
    let totalBytes = 0;
    for (const d of activeDocs) {
      totalPages += d.pageCount || 0;
      totalBytes += d.sizeBytes || 0;
    }
    return { count: activeDocs.length, totalPages, totalBytes };
  }, [activeDocs]);

  const filteredDocs = useMemo(() => {
    if (!search.trim()) return activeDocs.slice(0, isDesktopMode ? 10 : 8);
    const q = search.toLowerCase();
    return activeDocs.filter((d) => d.name.toLowerCase().includes(q)).slice(0, 12);
  }, [activeDocs, search, isDesktopMode]);

  const quickActions = [
    {
      id: 'edit',
      label: language === 'bn' ? 'এডিট পিডিএফ' : 'Edit PDF',
      icon: <Edit3 className="w-[18px] h-[18px]" />,
      accent: 'text-[#2563EB] dark:text-[#60A5FA] bg-[#2563EB]/10',
      onClick: () => onPickDocForWorkspace('editor'),
    },
    {
      id: 'scan',
      label: language === 'bn' ? 'স্ক্যান' : 'Scan',
      icon: <Camera className="w-[18px] h-[18px]" />,
      accent: 'text-sky-600 dark:text-sky-400 bg-sky-500/10',
      onClick: () => onOpenWorkspace({ type: 'scanner' }),
    },
    {
      id: 'create',
      label: language === 'bn' ? 'নতুন ডকুমেন্ট' : 'New document',
      icon: <FilePlus2 className="w-[18px] h-[18px]" />,
      accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10',
      onClick: () => onOpenWorkspace({ type: 'wordCreator' }),
    },
    {
      id: 'merge',
      label: language === 'bn' ? 'মার্জ পিডিএফ' : 'Merge PDF',
      icon: <Combine className="w-[18px] h-[18px]" />,
      accent: 'text-rose-600 dark:text-rose-400 bg-rose-500/10',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'merge' }),
    },
    {
      id: 'convert',
      label: language === 'bn' ? 'কনভার্ট' : 'Convert',
      icon: <RefreshCw className="w-[18px] h-[18px]" />,
      accent: 'text-amber-600 dark:text-amber-400 bg-amber-500/10',
      onClick: () => onNavigateTools(),
    },
    {
      id: 'compress',
      label: language === 'bn' ? 'কমপ্রেস' : 'Compress',
      icon: <Minimize2 className="w-[18px] h-[18px]" />,
      accent: 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/10',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'compress' }),
    },
    {
      id: 'ocr',
      label: language === 'bn' ? 'ওসিআর টেক্সট' : 'OCR Text',
      icon: <ScanText className="w-[18px] h-[18px]" />,
      accent: 'text-[#2563EB] dark:text-[#60A5FA] bg-[#2563EB]/10',
      onClick: () => onOpenWorkspace({ type: 'ocr' }),
    },
    {
      id: 'tools',
      label: language === 'bn' ? 'টুলস' : 'Tools',
      icon: <LayoutGrid className="w-[18px] h-[18px]" />,
      accent: 'text-slate-700 dark:text-slate-300 bg-slate-500/10',
      onClick: () => onNavigateTools(),
    },
  ];

  const collections: Array<{
    id: DocumentCategory;
    label: string;
    count: number;
    icon: React.ReactNode;
    iconBg: string;
  }> = [
    {
      id: 'my',
      label: language === 'bn' ? 'আমার ডকুমেন্ট' : 'My documents',
      count: activeDocs.length,
      icon: <Folder className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />,
      iconBg: 'bg-[#2563EB]/10',
    },
    {
      id: 'scanned',
      label: language === 'bn' ? 'স্ক্যান করা' : 'Scanned',
      count: activeDocs.filter((d) => d.origin === 'scanned').length,
      icon: <Camera className="w-4 h-4 text-sky-600 dark:text-sky-400" />,
      iconBg: 'bg-sky-500/10',
    },
    {
      id: 'created',
      label: language === 'bn' ? 'তৈরি করা' : 'Created',
      count: activeDocs.filter((d) => d.origin === 'created').length,
      icon: <FilePlus2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
      iconBg: 'bg-emerald-500/10',
    },
    {
      id: 'starred',
      label: language === 'bn' ? 'তারকাচিহ্নিত' : 'Starred',
      count: activeDocs.filter((d) => d.isStarred).length,
      icon: <Star className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
      iconBg: 'bg-amber-500/10',
    },
  ];

  const featuredTools = [
    {
      id: 'merge',
      name: language === 'bn' ? 'মার্জ পিডিএফ' : 'Merge PDF',
      desc: language === 'bn' ? 'একাধিক পিডিএফ একত্রিত করুন' : 'Combine several PDFs into one',
      icon: <Combine className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />,
      iconBg: 'bg-[#2563EB]/10',
    },
    {
      id: 'split',
      name: language === 'bn' ? 'স্প্লিট ও এক্সট্র্যাক্ট' : 'Split & Extract',
      desc: language === 'bn' ? 'প্রয়োজনীয় পৃষ্ঠা আলাদা করুন' : 'Pick pages to keep or split every page',
      icon: <Scissors className="w-4 h-4 text-rose-600 dark:text-rose-400" />,
      iconBg: 'bg-rose-500/10',
    },
    {
      id: 'rotate',
      name: language === 'bn' ? 'রোটেট পিডিএফ' : 'Rotate PDF',
      desc: language === 'bn' ? 'সব পৃষ্ঠা বামে বা ডানে ঘোরান' : 'Turn all pages left or right',
      icon: <RotateCw className="w-4 h-4 text-sky-600 dark:text-sky-400" />,
      iconBg: 'bg-sky-500/10',
    },
    {
      id: 'imagesToPdf',
      name: language === 'bn' ? 'ছবি থেকে পিডিএফ' : 'Images to PDF',
      desc: language === 'bn' ? 'JPG ও PNG ছবি পিডিএফ করুন' : 'Turn JPG and PNG photos into a PDF',
      icon: <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
      iconBg: 'bg-emerald-500/10',
    },
    {
      id: 'extractText',
      name: language === 'bn' ? 'পিডিএফ থেকে টেক্সট' : 'PDF to Text',
      desc: language === 'bn' ? 'পিডিএফ থেকে সব টেক্সট বের করুন' : 'Pull out all the text in a PDF',
      icon: <FileText className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />,
      iconBg: 'bg-[#2563EB]/10',
    },
  ];

  const showTableOption = !isMobileMode && filteredDocs.length > 0;
  const activeRecentLayout = isMobileMode ? 'grid' : recentLayout;

  return (
    <div className="space-y-6 pb-8">
      {/* Executive Architectural Workspace Header */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] p-4 sm:p-5 shadow-xs space-y-4">
        <div
          className={
            isMobileMode
              ? 'space-y-3.5'
              : 'flex flex-wrap items-center justify-between gap-4'
          }
        >
          <div className="space-y-1.5 min-w-0">
            {isMobileMode && (
              <div className="pb-1">
                <PdfMasterLogo
                  size={34}
                  showWordmark
                  showTagline
                  tagline={t.tagline}
                />
              </div>
            )}
            <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
              {language === 'bn'
                ? 'আপনার সব ডকুমেন্ট, এক জায়গায়'
                : 'Your documents, all in one place'}
            </h1>
            <p className="text-xs font-mono-nums text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                {vaultStats.count} {language === 'bn' ? 'টি ফাইল' : 'docs'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {vaultStats.totalPages} {language === 'bn' ? 'পৃষ্ঠা' : 'pages'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatBytes(vaultStats.totalBytes)}</span>
            </p>
          </div>

          <div
            className={
              isMobileMode
                ? 'flex items-center gap-2'
                : 'flex items-center gap-2.5 shrink-0'
            }
          >
            <div
              className={`flex items-center gap-2 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-[#243045] focus-within:border-[#2563EB] transition-colors ${
                isDesktopMode ? 'w-72' : isTabletMode ? 'w-60' : 'flex-1'
              }`}
            >
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  language === 'bn' ? 'আপনার ডকুমেন্ট খুঁজুন' : 'Search your documents'
                }
                className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label={language === 'bn' ? 'সার্চ মুছুন' : 'Clear search'}
                  className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {!isMobileMode && (
              <button
                type="button"
                onClick={onImportPdf}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors active:scale-[0.98]"
              >
                <FileUp className="w-4 h-4 shrink-0" />
                <span>{t.home.importPdf}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {backupDue && onBackupNow && (
        <section className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                {language === 'bn'
                  ? 'আপনার PDF ভল্টের ব্যাকআপ নেওয়ার সময় হয়েছে'
                  : 'Time to back up your PDF Vault'}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                {language === 'bn'
                  ? `${docs.length}টি ফাইল একটি সুরক্ষিত .ZIP ফাইলে সেভ করে রাখুন।`
                  : `Save all ${docs.length} document(s) into a portable .ZIP snapshot.`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onSnoozeBackup && (
              <button
                type="button"
                onClick={onSnoozeBackup}
                className="min-h-[36px] px-3 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 whitespace-nowrap"
              >
                {language === 'bn' ? 'পরে' : 'Later'}
              </button>
            )}
            <button
              type="button"
              disabled={backingUp}
              onClick={async () => {
                setBackingUp(true);
                try {
                  await onBackupNow();
                } finally {
                  setBackingUp(false);
                }
              }}
              className="min-h-[36px] px-3.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
            >
              {backingUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>{language === 'bn' ? 'এখনই ব্যাকআপ' : 'Backup Now'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Quick Actions Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {language === 'bn' ? 'দ্রুত কাজ' : 'Quick actions'}
          </h2>
        </div>

        <div
          className={`grid gap-2.5 ${
            isDesktopMode ? 'grid-cols-8' : 'grid-cols-4'
          }`}
        >
          {quickActions.map((act) => (
            <button
              key={act.id}
              onClick={act.onClick}
              className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] hover:border-[#2563EB]/45 px-2.5 py-3 flex flex-col items-center justify-center gap-2 min-h-[84px] active:scale-[0.98] transition-colors group"
            >
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${act.accent}`}
              >
                {act.icon}
              </div>
              <span className="text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 text-center leading-tight line-clamp-2">
                {act.label}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Recent Documents */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {language === 'bn' ? 'সাম্প্রতিক ডকুমেন্ট' : 'Recent documents'}
          </h2>
          <div className="flex items-center gap-2">
            {showTableOption && (
              <div className="flex items-center p-0.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B]">
                <button
                  type="button"
                  onClick={() => setRecentLayout('grid')}
                  title={language === 'bn' ? 'গ্রিড ভিউ' : 'Grid View'}
                  className={`min-h-[30px] px-2.5 rounded-md flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    activeRecentLayout === 'grid'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'গ্রিড' : 'Grid'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRecentLayout('table')}
                  title={language === 'bn' ? 'তালিকা ভিউ' : 'Table View'}
                  className={`min-h-[30px] px-2.5 rounded-md flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    activeRecentLayout === 'table'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'তালিকা' : 'Table'}</span>
                </button>
              </div>
            )}
            <button
              onClick={() => onNavigateFiles('recent')}
              className="min-h-[36px] px-2 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline whitespace-nowrap"
            >
              {language === 'bn' ? 'সব দেখুন' : 'See all'}
            </button>
          </div>
        </div>

        {filteredDocs.length === 0 ? (
          <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] p-6 text-center space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {search.trim()
                ? language === 'bn'
                  ? `"${search.trim()}" নামে কোনো ডকুমেন্ট পাওয়া যায়নি`
                  : `No documents matching "${search.trim()}"`
                : t.home.noDocs}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {search.trim() ? (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                >
                  {language === 'bn' ? 'সার্চ মুছুন' : 'Clear Search'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onImportPdf}
                  className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>{t.home.importPdf}</span>
                </button>
              )}
            </div>
          </div>
        ) : activeRecentLayout === 'table' && !isMobileMode ? (
          <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] overflow-hidden shadow-xs">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#161E2E] border-b border-slate-200 dark:border-[#242F44] text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="px-3.5 py-2.5">{language === 'bn' ? 'নাম' : 'Name'}</th>
                  <th className="px-3 py-2.5 w-20">{language === 'bn' ? 'পৃষ্ঠা' : 'Pages'}</th>
                  <th className="px-3 py-2.5 w-24">{language === 'bn' ? 'আকার' : 'Size'}</th>
                  <th className="px-3 py-2.5 w-36">{language === 'bn' ? 'সময়' : 'Opened'}</th>
                  <th className="px-3.5 py-2.5 w-24 text-right">{language === 'bn' ? 'কাজ' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B] text-xs">
                {filteredDocs.map((doc) => (
                  <tr key={`home_tbl_${doc.id}`} className="hover:bg-slate-50 dark:hover:bg-[#182135]">
                    <td className="px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenWorkspace({ type: 'viewer', docId: doc.id })}
                        className="flex items-center gap-2 text-left max-w-md group"
                      >
                        <FileText className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        <span className="font-semibold text-slate-900 dark:text-white truncate group-hover:text-[#2563EB] dark:group-hover:text-cyan-400">
                          {doc.name}
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-2.5 font-mono-nums text-slate-600 dark:text-slate-300">
                      {doc.pageCount}
                    </td>
                    <td className="px-3 py-2.5 font-mono-nums text-slate-600 dark:text-slate-300">
                      {formatBytes(doc.sizeBytes)}
                    </td>
                    <td className="px-3 py-2.5 font-mono-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatRelativeTime(doc.lastOpenedAt || doc.updatedAt, language)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenWorkspace({ type: 'editor', docId: doc.id })}
                        className="h-7 px-2.5 rounded-md bg-[#2563EB]/10 hover:bg-[#2563EB] text-[#2563EB] hover:text-white text-[11px] font-semibold transition-colors whitespace-nowrap"
                      >
                        {language === 'bn' ? 'এডিট' : 'Edit'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div
            className={
              isMobileMode
                ? 'flex gap-3 overflow-x-auto no-scrollbar pb-1'
                : isTabletMode
                ? 'grid grid-cols-3 gap-3'
                : 'grid grid-cols-5 gap-3'
            }
          >
            {filteredDocs.map((doc) => (
              <button
                key={doc.id}
                onClick={() => onOpenWorkspace({ type: 'viewer', docId: doc.id })}
                className={`rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] hover:border-[#2563EB]/50 p-2.5 text-left transition-colors active:scale-[0.98] ${
                  isMobileMode ? 'w-38 shrink-0' : 'w-full'
                }`}
              >
                <div className="aspect-[3/4] w-full rounded-lg bg-slate-50 dark:bg-[#0B1220] border border-slate-200/80 dark:border-slate-700/60 overflow-hidden relative flex items-center justify-center mb-2">
                  {doc.thumbnailDataUrl ? (
                    <img
                      src={doc.thumbnailDataUrl}
                      alt={doc.name}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <FileText className="w-8 h-8 text-slate-300" />
                  )}
                  <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold tracking-wide shadow-xs">
                    PDF
                  </span>
                </div>
                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {doc.name}
                </p>
                <p className="text-[11px] font-mono-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {doc.pageCount}p · {formatRelativeTime(doc.updatedAt, language)}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Collections */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
          {language === 'bn' ? 'সংগ্রহ' : 'Collections'}
        </h2>
        <div
          className={`grid gap-3 ${
            isDesktopMode ? 'grid-cols-4' : isTabletMode ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'
          }`}
        >
          {collections.map((col) => (
            <button
              key={col.id}
              onClick={() => onNavigateFiles(col.id)}
              className="flex items-center gap-3 p-3.5 min-h-[68px] rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] hover:border-[#2563EB]/45 text-left transition-colors active:scale-[0.98]"
            >
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${col.iconBg}`}
              >
                {col.icon}
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                  {col.label}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-nums mt-0.5">
                  {col.count} {language === 'bn' ? 'টি ফাইল' : 'files'}
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Featured PDF Tools */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {language === 'bn' ? 'সকল পিডিএফ টুলস' : 'All PDF tools'}
          </h2>
          <button
            onClick={onNavigateTools}
            className="min-h-[36px] px-2 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline whitespace-nowrap"
          >
            {language === 'bn' ? 'সব দেখুন' : 'See all'}
          </button>
        </div>

        <div
          className={`grid gap-2.5 ${
            isDesktopMode ? 'grid-cols-3' : isTabletMode ? 'grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {featuredTools.map((tool) => (
            <button
              key={tool.id}
              onClick={() => onOpenWorkspace({ type: 'toolRunner', toolId: tool.id })}
              className="w-full flex items-center justify-between gap-3 px-3.5 py-3 min-h-[64px] rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] hover:border-[#2563EB]/45 text-left transition-colors active:scale-[0.99]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${tool.iconBg}`}
                >
                  {tool.icon}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {tool.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {tool.desc}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
