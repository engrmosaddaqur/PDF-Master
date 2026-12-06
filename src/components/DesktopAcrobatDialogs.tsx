import React from 'react';
import { FileText, Info, Keyboard, X } from 'lucide-react';
import type { AppLanguage } from '../types';

interface ShortcutsModalProps {
  open: boolean;
  language: AppLanguage;
  isDesktop: boolean;
  onClose: () => void;
}

export const DesktopShortcutsModal: React.FC<ShortcutsModalProps> = ({
  open,
  language,
  isDesktop,
  onClose,
}) => {
  if (!open) return null;
  const isBn = language === 'bn';

  const sections = [
    {
      title: isBn ? 'ফাইল ও ওয়ার্কস্পেস' : 'File & Workspace',
      items: [
        { keys: 'Ctrl + O', label: isBn ? 'পিডিএফ ফাইল খুলুন' : 'Open PDF Document' },
        { keys: 'Ctrl + N', label: isBn ? 'নতুন ওয়ার্ড ডকুমেন্ট তৈরি' : 'New Word Document' },
        { keys: 'Ctrl + S', label: isBn ? 'ডকুমেন্ট সেভ (এডিটর)' : 'Save Document (in Editor)' },
        { keys: 'Ctrl + P', label: isBn ? 'পিডিএফ প্রিন্ট (ভিউয়ার)' : 'Print PDF (in Viewer)' },
        { keys: 'Ctrl + ,', label: isBn ? 'সেটিংস / প্রেফারেন্স' : 'Open Settings' },
      ],
    },
    {
      title: isBn ? 'ভিউ ও জুম' : 'View & Navigation',
      items: [
        { keys: 'Ctrl + =', label: isBn ? 'জুম ইন' : 'Zoom In' },
        { keys: 'Ctrl + -', label: isBn ? 'জুম আউট' : 'Zoom Out' },
        { keys: 'Ctrl + 0', label: isBn ? 'পৃষ্ঠা ফিট করুন' : 'Fit Page to Window' },
        { keys: 'Ctrl + 1', label: isBn ? 'প্রস্থ অনুযায়ী ফিট' : 'Fit Width' },
        { keys: 'Ctrl + F', label: isBn ? 'ডকুমেন্টে খুঁজুন' : 'Find Text in PDF' },
        ...(isDesktop
          ? [{ keys: 'F11', label: isBn ? 'ফুল স্ক্রিন টগল' : 'Toggle Full Screen' }]
          : []),
      ],
    },
    {
      title: isBn ? 'এডিটর ও অ্যানোটেশন' : 'Editor & Annotations',
      items: [
        { keys: 'Ctrl + Z', label: isBn ? 'আনডু (পূর্বাবস্থায়)' : 'Undo Last Action' },
        { keys: 'Ctrl + Y', label: isBn ? 'রিডু (পুনরায়)' : 'Redo Action' },
        { keys: 'Esc', label: isBn ? 'মেনু বা নির্বাচন বাতিল' : 'Close Menu / Clear Selection' },
      ],
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-xl bg-white dark:bg-[#191E28] border border-slate-200 dark:border-[#2B3342] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 bg-[#F5F7FA] dark:bg-[#141821] border-b border-slate-200 dark:border-[#2B3342] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#DC2626]/10 text-[#DC2626] dark:text-rose-400 flex items-center justify-center">
              <Keyboard className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                {isBn ? 'কীবোর্ড শর্টকাট' : 'Keyboard Shortcuts'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isBn ? 'ডেস্কটপ ওয়ার্কফ্লো দ্রুতগতিতে ব্যবহার করুন' : 'Quick navigation and editing commands'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-8 h-8 rounded-md flex items-center justify-center text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 dark:text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {sections.map((section) => (
            <div key={section.title} className="space-y-1.5">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {section.title}
              </h4>
              <div className="rounded-lg border border-slate-200 dark:border-[#2A3242] divide-y divide-slate-100 dark:divide-[#252C3A] bg-slate-50/50 dark:bg-[#131720]">
                {section.items.map((item) => (
                  <div
                    key={item.keys}
                    className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="text-slate-700 dark:text-slate-200 font-medium">
                      {item.label}
                    </span>
                    <kbd className="px-2 py-0.5 rounded bg-white dark:bg-[#1E2430] border border-slate-300 dark:border-[#343E52] font-mono-nums text-[11px] font-semibold text-slate-700 dark:text-slate-200 shrink-0 shadow-xs">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="px-5 py-3 bg-[#F5F7FA] dark:bg-[#141821] border-t border-slate-200 dark:border-[#2B3342] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 h-8 rounded-md bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
          >
            {isBn ? 'বন্ধ করুন' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface AboutModalProps {
  open: boolean;
  language: AppLanguage;
  appVersion: string;
  onClose: () => void;
}

export const DesktopAboutModal: React.FC<AboutModalProps> = ({
  open,
  language,
  appVersion,
  onClose,
}) => {
  if (!open) return null;
  const isBn = language === 'bn';

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl bg-white dark:bg-[#191E28] border border-slate-200 dark:border-[#2B3342] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 bg-gradient-to-r from-[#1A202C] to-[#283142] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#DC2626] flex items-center justify-center shadow-md">
              <FileText className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="font-display text-base font-bold tracking-tight">PDF MASTER</div>
              <div className="text-[11px] text-slate-300 font-mono-nums">
                Desktop Edition · v{appVersion}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-8 h-8 rounded-md flex items-center justify-center text-slate-300 hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-[#131720] border border-slate-200 dark:border-[#2A3242]">
            <Info className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              {isBn
                ? '১০০% অফলাইন ও প্রাইভেট পিডিএফ ওয়ার্কস্টেশন — দেখা, এডিট, স্ক্যান, OCR, কনভার্ট, মার্জ, স্প্লিট ও ডিজিটাল স্বাক্ষর সব এক জায়গায়।'
                : '100% offline, privacy-first PDF workstation for viewing, editing, scanning, OCR, converting, organizing, and signing documents locally.'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#131720] border border-slate-200 dark:border-[#2A3242]">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                {isBn ? 'ভার্সন' : 'Version'}
              </div>
              <div className="font-mono-nums font-bold text-slate-900 dark:text-white mt-0.5">
                v{appVersion}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#131720] border border-slate-200 dark:border-[#2A3242]">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                {isBn ? 'ডেভেলপার' : 'Developer'}
              </div>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                Mosaddaq
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 bg-[#F5F7FA] dark:bg-[#141821] border-t border-slate-200 dark:border-[#2B3342] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 h-8 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold"
          >
            {isBn ? 'ঠিক আছে' : 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
};
