import React, { useMemo, useState } from 'react';
import {
  Camera,
  Combine,
  Download,
  Edit3,
  FilePlus2,
  FileText,
  FileUp,
  LayoutGrid,
  List,
  Loader2,
  Minimize2,
  RefreshCw,
  ScanText,
  ShieldCheck,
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
  const [backingUp, setBackingUp] = useState(false);
  const [recentLayout, setRecentLayout] = useState<'grid' | 'table'>('grid');

  const activeDocs = useMemo(
    () => docs.filter((d) => !d.isTrashed).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt),
    [docs]
  );

  const filteredDocs = useMemo(() => {
    return activeDocs.slice(0, isDesktopMode ? 10 : 8);
  }, [activeDocs, isDesktopMode]);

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

  const showTableOption = !isMobileMode && filteredDocs.length > 0;
  const activeRecentLayout = isMobileMode ? 'grid' : recentLayout;

  return (
    <div className="space-y-6 pb-8">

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
              {t.home.noDocs}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onImportPdf}
                className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileUp className="w-3.5 h-3.5" />
                <span>{t.home.importPdf}</span>
              </button>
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
    </div>
  );
};
