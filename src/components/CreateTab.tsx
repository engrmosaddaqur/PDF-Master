import React, { useState } from 'react';
import {
  FilePlus2,
  FileText,
  Image as ImageIcon,
  Loader2,
  ScanLine,
} from 'lucide-react';
import type {
  ActiveWorkspace,
  AppLanguage,
  DocumentRecord,
  PaperSizeKey,
} from '../types';
import { getT } from '../i18n/translations';
import { PAPER_DIMENSIONS } from '../services/pdfEngine';
import { formatBytes } from '../services/storageService';
import { useUiMode } from '../hooks/useUiMode';

interface CreateTabProps {
  language: AppLanguage;
  docs: DocumentRecord[];
  defaultPageSize: PaperSizeKey;
  onCreateBlankPdf: (options: {
    paperSize: PaperSizeKey;
    orientation: 'portrait' | 'landscape';
    pageCount: number;
    fileName: string;
    customWidthMm?: number;
    customHeightMm?: number;
  }) => Promise<void>;
  onOpenWorkspace: (ws: ActiveWorkspace) => void;
  onStartFromTemplate: (html: string) => void;
}

const TEMPLATES = [
  {
    id: 'proposal',
    title: { en: 'Business Proposal', bn: 'ব্যবসায়িক প্রস্তাবনা' },
    desc: {
      en: 'A4 executive summary, milestones & pricing table',
      bn: 'A4 সারসংক্ষেপ, ধাপ ও মূল্য তালিকাসহ টেবিল',
    },
    html: `<h1>Business Proposal 2026</h1><p><strong>Prepared For:</strong> Client Operations</p><h2>1. Executive Overview</h2><p>Outline your project scope, deliverables, and timeline here.</p><h2>2. Investment Breakdown</h2><table style="width:100%;border-collapse:collapse;"><tr><th style="border:1px solid #cbd5e1;padding:6px;background:#eff6ff;">Phase</th><th style="border:1px solid #cbd5e1;padding:6px;background:#eff6ff;">Timeline</th><th style="border:1px solid #cbd5e1;padding:6px;background:#eff6ff;">Amount</th></tr><tr><td style="border:1px solid #cbd5e1;padding:6px;">Discovery &amp; Design</td><td style="border:1px solid #cbd5e1;padding:6px;">2 Weeks</td><td style="border:1px solid #cbd5e1;padding:6px;">$2,400</td></tr><tr><td style="border:1px solid #cbd5e1;padding:6px;">Delivery</td><td style="border:1px solid #cbd5e1;padding:6px;">4 Weeks</td><td style="border:1px solid #cbd5e1;padding:6px;">$4,800</td></tr></table>`,
  },
  {
    id: 'bengali_letter',
    title: { en: 'বাংলা Notice / Letter', bn: 'বাংলা আবেদনপত্র / নোটিশ' },
    desc: {
      en: 'Formal Bengali Unicode template ready for A4 PDF',
      bn: 'A4 প্রিন্টের উপযোগী প্রাতিষ্ঠানিক বাংলা আবেদনপত্র',
    },
    html: `<h1>দাপ্তরিক আবেদনপত্র</h1><p>তারিখ: ১৪ নভেম্বর ২০২৬</p><p>বরাবর,<br/>প্রধান নির্বাহী কর্মকর্তা<br/>প্রতিষ্ঠানের নাম</p><p><strong>বিষয়: প্রয়োজনীয় নথিপত্র অনুমোদনের আবেদন।</strong></p><p>মহোদয়,<br/>সবিনয় নিবেদন এই যে, আমাদের চলমান প্রকল্পের কাজের জন্য প্রয়োজনীয় দলিলপত্র পর্যালোচনা ও স্বাক্ষরের জন্য সংযুক্ত করা হলো।</p><p>বিনীত,<br/>আপনার নাম ও পদবি</p>`,
  },
  {
    id: 'report',
    title: { en: 'Academic / Field Report', bn: 'একাডেমিক / ফিল্ড রিপোর্ট' },
    desc: {
      en: 'Structured headings, findings & bulleted takeaways',
      bn: 'শিরোনাম, পর্যবেক্ষণ ও সুপারিশসহ সুশৃঙ্খল ফরম্যাট',
    },
    html: `<h1>Field Inspection Report</h1><p>Date: November 2026 · Location: Regional Facility</p><h2>Key Findings</h2><ul><li>Primary equipment calibration verified within tolerance.</li><li>Safety compliance checklist completed across all stations.</li></ul><h2>Recommendations</h2><p>Schedule follow-up review in 30 days.</p>`,
  },
];

export const CreateTab: React.FC<CreateTabProps> = ({
  language,
  docs,
  defaultPageSize,
  onCreateBlankPdf,
  onOpenWorkspace,
  onStartFromTemplate,
}) => {
  const t = getT(language);
  const { isDesktopMode, isTabletMode } = useUiMode();
  const [paperSize, setPaperSize] = useState<PaperSizeKey>(defaultPageSize || 'A4');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [pageCount, setPageCount] = useState<number>(1);
  const [fileName, setFileName] = useState<string>('Untitled');
  const [customWidthMm, setCustomWidthMm] = useState<number>(210);
  const [customHeightMm, setCustomHeightMm] = useState<number>(297);
  const [creating, setCreating] = useState(false);

  const createdDrafts = docs.filter(
    (d) => !d.isTrashed && d.origin === 'created' && d.editableHtml
  );

  const handleBlankSubmit = async () => {
    setCreating(true);
    try {
      await onCreateBlankPdf({
        paperSize,
        orientation,
        pageCount: Math.max(1, Math.min(200, pageCount || 1)),
        fileName: fileName.trim() || `Untitled ${paperSize}`,
        customWidthMm,
        customHeightMm,
      });
    } finally {
      setCreating(false);
    }
  };

  const quickCreateCards = (
    <div className="grid grid-cols-3 gap-2.5">
      <button
        onClick={() => onOpenWorkspace({ type: 'toolRunner', toolId: 'imagesToPdf' })}
        className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] hover:border-emerald-500/45 p-3 flex flex-col items-center justify-center gap-2 min-h-[104px] text-center active:scale-[0.98] transition-colors"
      >
        <div className="w-10 h-10 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
          <ImageIcon className="w-5 h-5" />
        </div>
        <span className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
          {language === 'bn' ? 'ছবি থেকে পিডিএফ' : 'Images to PDF'}
        </span>
      </button>

      <button
        onClick={() => onOpenWorkspace({ type: 'scanner' })}
        className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] hover:border-sky-500/45 p-3 flex flex-col items-center justify-center gap-2 min-h-[104px] text-center active:scale-[0.98] transition-colors"
      >
        <div className="w-10 h-10 rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center">
          <ScanLine className="w-5 h-5" />
        </div>
        <span className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
          {language === 'bn' ? 'ডকুমেন্ট স্ক্যান' : 'Scan document'}
        </span>
      </button>

      <button
        onClick={() => onOpenWorkspace({ type: 'wordCreator' })}
        className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] hover:border-[#2563EB]/45 p-3 flex flex-col items-center justify-center gap-2 min-h-[104px] text-center active:scale-[0.98] transition-colors"
      >
        <div className="w-10 h-10 rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center">
          <FileText className="w-5 h-5" />
        </div>
        <span className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
          {language === 'bn' ? 'ওয়ার্ড ডকুমেন্ট' : 'Word-style document'}
        </span>
      </button>
    </div>
  );

  const blankPdfBuilder = (
    <div className="space-y-4">
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] p-4 sm:p-5 space-y-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
            <FilePlus2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {language === 'bn' ? 'ফাঁকা পিডিএফ' : 'Blank PDF'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'bn'
                ? 'যেকোনো কাগজের মাপে খালি পৃষ্ঠা তৈরি করুন'
                : 'Empty pages in any standard or custom paper size'}
            </p>
          </div>
        </div>

        {/* Paper Size Segmented Grid */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {language === 'bn' ? 'কাগজের মাপ' : 'Page size'}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(PAPER_DIMENSIONS) as PaperSizeKey[]).map((key) => {
              const selected = paperSize === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPaperSize(key)}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-bold border whitespace-nowrap transition-colors ${
                    selected
                      ? 'border-[#2563EB] bg-[#2563EB] text-white'
                      : 'border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1220] text-slate-700 dark:text-slate-300 hover:border-[#2563EB]/40'
                  }`}
                >
                  {key}
                </button>
              );
            })}
          </div>
        </div>

        {paperSize === 'Custom' && (
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Width (mm)
              </span>
              <input
                type="number"
                min={40}
                max={2000}
                value={customWidthMm}
                onChange={(e) => setCustomWidthMm(Number(e.target.value) || 210)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1220] text-sm font-mono-nums text-slate-900 dark:text-white focus:outline-none focus:border-[#2563EB]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Height (mm)
              </span>
              <input
                type="number"
                min={40}
                max={2000}
                value={customHeightMm}
                onChange={(e) => setCustomHeightMm(Number(e.target.value) || 297)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1220] text-sm font-mono-nums text-slate-900 dark:text-white focus:outline-none focus:border-[#2563EB]"
              />
            </label>
          </div>
        )}

        {/* Orientation Segmented Toggle */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t.creator.orientation}
          </p>
          <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1220] border border-slate-200 dark:border-[#1E293B]">
            {(['portrait', 'landscape'] as const).map((ori) => {
              const selected = orientation === ori;
              return (
                <button
                  key={ori}
                  type="button"
                  onClick={() => setOrientation(ori)}
                  className={`min-h-[38px] px-3 rounded-md text-xs font-bold whitespace-nowrap transition-colors ${
                    selected
                      ? 'bg-white dark:bg-[#1E293B] text-[#2563EB] dark:text-[#60A5FA] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {ori === 'portrait' ? t.creator.portrait : t.creator.landscape}
                </button>
              );
            })}
          </div>
        </div>

        {/* Page Count & File Name Inputs */}
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
              {language === 'bn' ? 'পৃষ্ঠা সংখ্যা' : 'Number of pages'}
            </span>
            <input
              type="number"
              min={1}
              max={200}
              value={pageCount}
              onChange={(e) => setPageCount(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1220] text-sm font-mono-nums text-slate-900 dark:text-white focus:outline-none focus:border-[#2563EB]"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
              {language === 'bn' ? 'ফাইলের নাম' : 'File name'}
            </span>
            <div className="relative">
              <input
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !creating) void handleBlankSubmit();
                }}
                placeholder="Untitled"
                className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1220] text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#2563EB]"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-mono-nums text-slate-400 pointer-events-none">
                .pdf
              </span>
            </div>
          </label>
        </div>

        <button
          onClick={handleBlankSubmit}
          disabled={creating}
          className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-xs active:scale-[0.99] transition-colors disabled:opacity-60 whitespace-nowrap"
        >
          {creating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <FilePlus2 className="w-4 h-4" />
          )}
          <span>{language === 'bn' ? 'ফাঁকা পিডিএফ তৈরি করুন' : 'Create blank PDF'}</span>
        </button>
      </section>
    </div>
  );

  const templatesAndDrafts = (
    <div className="space-y-5">
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            {t.creator.templates}
          </h3>
          <button
            onClick={() => onOpenWorkspace({ type: 'wordCreator' })}
            className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline whitespace-nowrap"
          >
            {language === 'bn' ? 'খালি ওয়ার্ড ডক' : 'Blank Word Doc'}
          </button>
        </div>
        <div
          className={`grid gap-2.5 ${
            isDesktopMode ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3'
          }`}
        >
          {TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              onClick={() => onStartFromTemplate(tpl.html)}
              className="p-3.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] hover:border-[#2563EB]/45 text-left space-y-1 active:scale-[0.99] transition-colors"
            >
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {tpl.title[language]}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{tpl.desc[language]}</p>
            </button>
          ))}
        </div>
      </section>

      {createdDrafts.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            {language === 'bn' ? 'সংরক্ষিত ড্রাফট' : 'Editable Drafts'}
          </h3>
          <div className="space-y-2">
            {createdDrafts.map((d) => (
              <button
                key={d.id}
                onClick={() => onOpenWorkspace({ type: 'wordCreator', docId: d.id })}
                className="w-full flex items-center justify-between p-3.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] hover:border-[#2563EB]/45 text-left transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileText className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {d.name}
                    </p>
                    <p className="text-xs text-slate-500 font-mono-nums">
                      {formatBytes(d.sizeBytes)} · {new Date(d.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] shrink-0 ml-2 whitespace-nowrap">
                  {language === 'bn' ? 'ড্রাফট এডিট' : 'Edit Draft'}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );

  return (
    <div
      className={`space-y-5 pb-8 mx-auto ${
        isDesktopMode ? 'max-w-5xl' : isTabletMode ? 'max-w-4xl' : 'max-w-xl'
      }`}
    >
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          {t.nav.create}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {language === 'bn' ? 'নতুন কিছু তৈরি শুরু করুন' : 'Start a new PDF, Word document, or scan'}
        </p>
      </div>

      {isDesktopMode ? (
        <div className="grid grid-cols-[1.15fr_0.85fr] gap-6 items-start">
          {blankPdfBuilder}
          <div className="space-y-5">
            {quickCreateCards}
            {templatesAndDrafts}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {quickCreateCards}
          {blankPdfBuilder}
          {templatesAndDrafts}
        </div>
      )}
    </div>
  );
};
