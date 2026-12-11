import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  CornerDownLeft,
  Crop,
  Edit3,
  Eraser,
  EyeOff,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Gauge,
  GitCompare,
  Hash,
  Image as ImageIcon,
  Info,
  KeyRound,
  Keyboard,
  Layers,
  Lock,
  Presentation,
  RotateCw,
  ScanText,
  Scissors,
  Search,
  ShieldAlert,
  ShieldCheck,
  Stamp,
  Unlock,
  X,
} from 'lucide-react';
import type { ActiveWorkspace, AppLanguage, DocumentRecord } from '../types';
import { formatBytes } from '../services/storageService';
import { computeSha256Hex } from '../services/pdfEngine';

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
      title: isBn ? 'ফাইল, ট্যাব ও কমান্ড' : 'File, Tabs & Commands',
      items: [
        { keys: 'Ctrl + O', label: isBn ? 'পিডিএফ ফাইল খুলুন' : 'Open PDF Document' },
        { keys: 'Ctrl + N', label: isBn ? 'নতুন ওয়ার্ড ডকুমেন্ট তৈরি' : 'New Word Document' },
        { keys: 'Ctrl + W', label: isBn ? 'সক্রিয় ডকুমেন্ট ট্যাব বন্ধ' : 'Close Active Tab' },
        { keys: 'Ctrl + Tab', label: isBn ? 'পরবর্তী ট্যাবে যান' : 'Switch to Next Tab' },
        { keys: 'Ctrl + K', label: isBn ? 'দ্রুত টুল ও ফাইল খুঁজুন' : 'Quick Command & Tool Search' },
        { keys: 'Ctrl + D', label: isBn ? 'ডকুমেন্ট প্রোপার্টিজ দেখুন' : 'Document Properties' },
        { keys: 'Ctrl + S', label: isBn ? 'ডকুমেন্ট সেভ (এডিটর)' : 'Save Document (in Editor)' },
        { keys: 'Ctrl + P', label: isBn ? 'পিডিএফ প্রিন্ট (ভিউয়ার)' : 'Print PDF (in Viewer)' },
        { keys: 'Ctrl + ,', label: isBn ? 'সেটিংস / প্রেফারেন্স' : 'Open Settings' },
      ],
    },
    {
      title: isBn ? 'ভিউ, মেনু ও জুম' : 'View, Menus & Zoom',
      items: [
        { keys: 'Alt + F / E / V', label: isBn ? 'মেনুবার দ্রুত খুলুন' : 'Open Menu Bar (File / Edit / View)' },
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
      title: isBn ? 'ইউনিভার্সাল রিডার ও এডিটর' : 'Universal Reader & Editor',
      items: [
        { keys: 'V', label: isBn ? 'হ্যান্ড / প্যান টুল' : 'Hand / Pan Navigation Tool' },
        { keys: 'H', label: isBn ? 'দ্রুত হাইলাইট টীকা' : 'Quick Highlight Markup' },
        { keys: 'M', label: isBn ? 'CAD মাপ ও ক্যালিব্রেশন' : 'CAD Measure & Scale Tool' },
        { keys: 'L', label: isBn ? '২.৫× ম্যাগনিফাইং লুপ' : '2.5x Loupe Magnifier' },
        { keys: 'R', label: isBn ? 'রিফ্লো রিডার ও অডিও পাঠ' : 'Reflow Reader & Read Aloud' },
        { keys: 'Space / Shift+Space', label: isBn ? 'মসৃণ পৃষ্ঠা স্ক্রল' : 'Smooth Page Down / Up' },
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
                Windows Desktop Edition · v{appVersion}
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

interface DocumentPropertiesModalProps {
  open: boolean;
  language: AppLanguage;
  doc?: DocumentRecord;
  diskPath?: string;
  pageWidthPt?: number;
  pageHeightPt?: number;
  onClose: () => void;
}

export const DesktopDocumentPropertiesModal: React.FC<DocumentPropertiesModalProps> = ({
  open,
  language,
  doc,
  diskPath,
  pageWidthPt = 595,
  pageHeightPt = 842,
  onClose,
}) => {
  const [liveHash, setLiveHash] = useState<string | null>(null);
  const [hashChecking, setHashChecking] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  useEffect(() => {
    if (!open || !doc || doc.isVaultLocked) {
      setLiveHash(null);
      setHashChecking(false);
      return;
    }
    let cancelled = false;
    setHashChecking(true);
    setCopiedHash(false);
    computeSha256Hex(doc.pdfBytes)
      .then((hex) => {
        if (!cancelled) {
          setLiveHash(hex);
          setHashChecking(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLiveHash(null);
          setHashChecking(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, doc]);

  if (!open || !doc) return null;
  const isBn = language === 'bn';

  const sealStatus: 'none' | 'checking' | 'verified' | 'tampered' = !doc.sha256Seal
    ? 'none'
    : hashChecking
    ? 'checking'
    : liveHash && liveHash === doc.sha256Seal
    ? 'verified'
    : 'tampered';

  const displayHash = liveHash || doc.sha256Seal || null;

  const handleCopyHash = () => {
    if (!displayHash) return;
    navigator.clipboard?.writeText(displayHash).then(() => {
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 1800);
    }).catch(() => {});
  };

  const mmW = Math.round((pageWidthPt * 25.4) / 72);
  const mmH = Math.round((pageHeightPt * 25.4) / 72);
  const inW = ((pageWidthPt || 595) / 72).toFixed(2);
  const inH = ((pageHeightPt || 842) / 72).toFixed(2);

  const rows = [
    { label: isBn ? 'ফাইলের নাম' : 'File Name', value: doc.name },
    ...(diskPath ? [{ label: isBn ? 'ডিস্ক পাথ' : 'Location Path', value: diskPath }] : []),
    {
      label: isBn ? 'ফাইলের আকার' : 'File Size',
      value: `${formatBytes(doc.sizeBytes)} (${doc.sizeBytes.toLocaleString()} bytes)`,
    },
    {
      label: isBn ? 'মোট পৃষ্ঠা' : 'Page Count',
      value: `${doc.pageCount} ${isBn ? 'পৃষ্ঠা' : doc.pageCount === 1 ? 'page' : 'pages'}`,
    },
    {
      label: isBn ? 'পৃষ্ঠার মাপ' : 'Page Dimensions',
      value: `${mmW} × ${mmH} mm (${inW} × ${inH} in)`,
    },
    {
      label: isBn ? 'উৎস' : 'Origin',
      value: doc.origin.toUpperCase(),
    },
    {
      label: isBn ? 'তৈরির তারিখ' : 'Created',
      value: new Date(doc.createdAt).toLocaleString(),
    },
    {
      label: isBn ? 'সর্বশেষ পরিবর্তন' : 'Modified',
      value: new Date(doc.updatedAt).toLocaleString(),
    },
    {
      label: isBn ? 'সংস্করণ ইতিহাস' : 'Saved Versions',
      value: `${doc.versions.length}`,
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
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#2563EB]/10 text-[#2563EB] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                {isBn ? 'ডকুমেন্ট প্রোপার্টিজ' : 'Document Properties'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {doc.name}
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

        <div className="p-5 space-y-3 max-h-[70vh] overflow-y-auto">
          <div className="rounded-lg border border-slate-200 dark:border-[#2A3242] divide-y divide-slate-100 dark:divide-[#252C3A] bg-slate-50/50 dark:bg-[#131720]">
            {rows.map((r) => (
              <div key={r.label} className="px-3 py-2 grid grid-cols-3 gap-3 text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">
                  {r.label}
                </span>
                <span className="col-span-2 text-slate-900 dark:text-slate-100 font-mono-nums break-all">
                  {r.value}
                </span>
              </div>
            ))}
          </div>

          <div
            className={`p-3 rounded-lg border flex items-start gap-2.5 text-xs ${
              sealStatus === 'tampered'
                ? 'bg-rose-500/8 border-rose-500/35'
                : 'bg-emerald-500/8 border-emerald-500/25'
            }`}
          >
            {sealStatus === 'tampered' ? (
              <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="font-semibold text-slate-900 dark:text-white flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span>
                    {doc.isVaultLocked
                      ? isBn
                        ? 'ভল্ট পাসওয়ার্ড এনক্রিপ্টেড'
                        : 'Vault AES-GCM Encrypted'
                      : sealStatus === 'verified'
                      ? isBn
                        ? 'SHA-256 অখণ্ডতা যাচাইকৃত (অপরিবর্তিত)'
                        : 'SHA-256 Integrity Verified (Unmodified)'
                      : sealStatus === 'tampered'
                      ? isBn
                        ? 'হ্যাশ অমিল — স্বাক্ষরের পর পরিবর্তিত হয়েছে'
                        : 'Hash Mismatch — File Modified Since Signature'
                      : sealStatus === 'checking'
                      ? isBn
                        ? 'অখণ্ডতা যাচাই করা হচ্ছে...'
                        : 'Verifying SHA-256 Integrity...'
                      : isBn
                      ? 'লোকাল অফলাইন ডকুমেন্ট'
                      : 'Local Offline PDF Document'}
                  </span>
                  {sealStatus === 'verified' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                </div>
                {displayHash && (
                  <button
                    type="button"
                    onClick={handleCopyHash}
                    className="h-6 px-2 rounded border border-slate-200 dark:border-[#343E52] bg-white/80 dark:bg-[#1E2430] text-[10px] font-semibold flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white shrink-0"
                  >
                    {copiedHash ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedHash ? (isBn ? 'কপি হয়েছে' : 'Copied') : 'Copy SHA-256'}</span>
                  </button>
                )}
              </div>
              {displayHash && (
                <p className="text-[11px] font-mono-nums text-slate-600 dark:text-slate-300 break-all">
                  {doc.sha256Seal ? (isBn ? 'নথিভুক্ত সিল: ' : 'Sealed Hash: ') : 'SHA-256: '}
                  {displayHash}
                </p>
              )}
              {sealStatus === 'tampered' && doc.sha256Seal && liveHash && (
                <p className="text-[11px] font-mono-nums text-rose-600 dark:text-rose-400 break-all">
                  {isBn ? 'বর্তমান হ্যাশ: ' : 'Current Hash: '}
                  {liveHash}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 bg-[#F5F7FA] dark:bg-[#141821] border-t border-slate-200 dark:border-[#2B3342] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 h-8 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold"
          >
            {isBn ? 'ঠিক আছে' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface CommandPaletteModalProps {
  open: boolean;
  language: AppLanguage;
  docs: DocumentRecord[];
  onClose: () => void;
  onOpenWorkspace: (ws: ActiveWorkspace) => void;
  onOpenPdfFile: () => void;
  onPickDocForWorkspace: (mode: 'editor' | 'organizer') => void;
}

export const DesktopCommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  language,
  docs,
  onClose,
  onOpenWorkspace,
  onOpenPdfFile,
  onPickDocForWorkspace,
}) => {
  const isBn = language === 'bn';
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const items = useMemo(() => {
    const actions: Array<{
      id: string;
      title: string;
      subtitle: string;
      icon: React.ReactNode;
      run: () => void;
    }> = [
      {
        id: 'cmd-open',
        title: isBn ? 'পিডিএফ ফাইল খুলুন...' : 'Open PDF from Disk...',
        subtitle: 'Ctrl+O',
        icon: <FileText className="w-4 h-4 text-[#DC2626]" />,
        run: onOpenPdfFile,
      },
      {
        id: 'cmd-edit',
        title: isBn ? 'পিডিএফ টেক্সট ও অবজেক্ট এডিট' : 'Edit PDF Text & Objects',
        subtitle: isBn ? 'এডিটর ওয়ার্কস্পেস' : 'PDF Editor',
        icon: <Edit3 className="w-4 h-4 text-[#2563EB]" />,
        run: () => onPickDocForWorkspace('editor'),
      },
      {
        id: 'cmd-merge',
        title: isBn ? 'পিডিএফ একত্রিত করুন (Merge)' : 'Combine / Merge PDFs',
        subtitle: isBn ? 'টুলস' : 'PDF Toolkit',
        icon: <Layers className="w-4 h-4 text-indigo-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'merge' }),
      },
      {
        id: 'cmd-split',
        title: isBn ? 'পিডিএফ বিভক্ত করুন (Split)' : 'Split / Extract Pages',
        subtitle: isBn ? 'টুলস' : 'PDF Toolkit',
        icon: <Scissors className="w-4 h-4 text-orange-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'split' }),
      },
      {
        id: 'cmd-split-size',
        title: isBn ? 'ফাইল সাইজ অনুযায়ী বিভক্ত করুন' : 'Split PDF by Max File Size',
        subtitle: isBn ? 'টুলস' : 'PDF Toolkit',
        icon: <Scissors className="w-4 h-4 text-amber-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'splitBySize' }),
      },
      {
        id: 'cmd-nup',
        title: isBn ? 'N-Up ও বুকলেট ইমপোজিশন' : 'N-Up & Booklet Imposition (2-Up / 4-Up)',
        subtitle: isBn ? 'প্রিন্ট লেআউট' : 'Print Layout',
        icon: <BookOpen className="w-4 h-4 text-blue-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'nUpPrint' }),
      },
      {
        id: 'cmd-compress',
        title: isBn ? 'পিডিএফ সাইজ কমান (Compress)' : 'Compress PDF Size',
        subtitle: isBn ? 'টুলস' : 'PDF Toolkit',
        icon: <Gauge className="w-4 h-4 text-emerald-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'compress' }),
      },
      {
        id: 'cmd-crop',
        title: isBn ? 'পৃষ্ঠা ক্রপ করুন' : 'Crop PDF Pages',
        subtitle: isBn ? 'টুলস' : 'PDF Toolkit',
        icon: <Crop className="w-4 h-4 text-cyan-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'cropPdf' }),
      },
      {
        id: 'cmd-rotate',
        title: isBn ? 'পৃষ্ঠা ঘোরান (Rotate)' : 'Rotate PDF Pages',
        subtitle: isBn ? 'টুলস' : 'PDF Toolkit',
        icon: <RotateCw className="w-4 h-4 text-sky-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'rotate' }),
      },
      {
        id: 'cmd-word',
        title: isBn ? 'পিডিএফ থেকে ওয়ার্ড (.docx)' : 'Convert PDF to Word (.docx)',
        subtitle: isBn ? 'কনভার্টার' : 'Export Tool',
        icon: <FileText className="w-4 h-4 text-blue-600" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'pdfToDocx' }),
      },
      {
        id: 'cmd-excel',
        title: isBn ? 'পিডিএফ থেকে এক্সেল (.xlsx)' : 'Convert PDF to Excel (.xlsx)',
        subtitle: isBn ? 'কনভার্টার' : 'Export Tool',
        icon: <FileSpreadsheet className="w-4 h-4 text-emerald-600" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'pdfToXlsx' }),
      },
      {
        id: 'cmd-pptx',
        title: isBn ? 'পিডিএফ থেকে পাওয়ারপয়েন্ট (.pptx)' : 'Convert PDF to PowerPoint (.pptx)',
        subtitle: isBn ? 'কনভার্টার' : 'Export Tool',
        icon: <Presentation className="w-4 h-4 text-orange-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'pdfToPptx' }),
      },
      {
        id: 'cmd-pdf-to-img',
        title: isBn ? 'পিডিএফ থেকে ছবি (.png/.jpg)' : 'Export PDF Pages as Images',
        subtitle: isBn ? 'কনভার্টার' : 'Export Tool',
        icon: <ImageIcon className="w-4 h-4 text-purple-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'extractImages' }),
      },
      {
        id: 'cmd-img',
        title: isBn ? 'ছবি থেকে পিডিএফ' : 'Images to PDF',
        subtitle: isBn ? 'কনভার্টার' : 'Create PDF',
        icon: <ImageIcon className="w-4 h-4 text-purple-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'imagesToPdf' }),
      },
      {
        id: 'cmd-scan',
        title: isBn ? 'ডকুমেন্ট স্ক্যান করুন' : 'Document Scanner',
        subtitle: isBn ? 'ক্যামেরা / ইমেজ স্ক্যান' : 'Scan Studio',
        icon: <Camera className="w-4 h-4 text-cyan-500" />,
        run: () => onOpenWorkspace({ type: 'scanner' }),
      },
      {
        id: 'cmd-ocr',
        title: isBn ? 'OCR টেক্সট রিকগনিশন' : 'OCR Text Recognition',
        subtitle: 'Tesseract Offline',
        icon: <ScanText className="w-4 h-4 text-amber-500" />,
        run: () => onOpenWorkspace({ type: 'ocr' }),
      },
      {
        id: 'cmd-compare',
        title: isBn ? 'দুটি পিডিএফ তুলনা' : 'Compare Two PDFs',
        subtitle: isBn ? 'পার্থক্য দেখুন' : 'Diff Inspector',
        icon: <GitCompare className="w-4 h-4 text-cyan-600" />,
        run: () => onOpenWorkspace({ type: 'compare' }),
      },
      {
        id: 'cmd-bates',
        title: isBn ? 'বেটস নাম্বারিং (আইনি স্ট্যাম্প)' : 'Bates Numbering (Legal Indexing)',
        subtitle: isBn ? 'আইনি টুল' : 'Legal Indexing',
        icon: <Hash className="w-4 h-4 text-violet-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'batesNumbering' }),
      },
      {
        id: 'cmd-watermark',
        title: isBn ? 'ওয়াটারমার্ক যোগ' : 'Add Watermark',
        subtitle: isBn ? 'টুলস' : 'PDF Toolkit',
        icon: <Stamp className="w-4 h-4 text-rose-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'watermark' }),
      },
      {
        id: 'cmd-flatten',
        title: isBn ? 'ফ্ল্যাটেন পিডিএফ (ফর্ম ও মন্তব্য)' : 'Flatten PDF Forms & Annotations',
        subtitle: isBn ? 'ফাইনাল এক্সপোর্ট' : 'Final Export',
        icon: <Layers className="w-4 h-4 text-amber-600" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'flattenPdf' }),
      },
      {
        id: 'cmd-sanitize',
        title: isBn ? 'স্যানিটাইজ ও গোপন মেটাডেটা মুছুন' : 'Sanitize & Strip Hidden Metadata',
        subtitle: isBn ? 'নিরাপত্তা' : 'Security',
        icon: <Eraser className="w-4 h-4 text-rose-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'sanitizePdf' }),
      },
      {
        id: 'cmd-protect',
        title: isBn ? 'পাসওয়ার্ড সুরক্ষা' : 'Protect PDF with Password',
        subtitle: isBn ? 'নিরাপত্তা' : 'Security',
        icon: <Lock className="w-4 h-4 text-slate-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'protectVault' }),
      },
      {
        id: 'cmd-unlock',
        title: isBn ? 'পাসওয়ার্ড আনলক' : 'Unlock PDF Password',
        subtitle: isBn ? 'নিরাপত্তা' : 'Security',
        icon: <Unlock className="w-4 h-4 text-slate-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'unlockPdf' }),
      },
      {
        id: 'cmd-digital-sign',
        title: isBn ? 'ডিজিটাল সিল ও যাচাই (ECDSA P-256)' : 'Cryptographic Seal & Verify (ECDSA)',
        subtitle: isBn ? 'নিরাপত্তা ও সনদ' : 'Digital Security',
        icon: <KeyRound className="w-4 h-4 text-[#2563EB]" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'digitalSign' }),
      },
      {
        id: 'cmd-true-redact',
        title: isBn ? 'স্থায়ী রিড্যাকশন (মূল টেক্সট মুছুন)' : 'True Permanent Redaction',
        subtitle: isBn ? 'নিরাপত্তা' : 'Privacy',
        icon: <EyeOff className="w-4 h-4 text-rose-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'trueRedact' }),
      },
      {
        id: 'cmd-pdfa',
        title: isBn ? 'PDF/A-2b আর্কাইভ ও প্রিফ্লাইট' : 'PDF/A-2b Archival & Preflight',
        subtitle: 'ISO 19005-2',
        icon: <ShieldCheck className="w-4 h-4 text-emerald-500" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'pdfAExport' }),
      },
      {
        id: 'cmd-batch-pipeline',
        title: isBn ? 'ব্যাচ পাইপলাইন স্টুডিও' : 'Batch Pipeline Studio',
        subtitle: isBn ? 'অটোমেশন' : 'Automation',
        icon: <FileArchive className="w-4 h-4 text-[#2563EB]" />,
        run: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'batchPipeline' }),
      },
    ];

    const docEntries = docs
      .filter((d) => !d.isTrashed && !d.isVaultLocked)
      .slice(0, 12)
      .map((d) => ({
        id: `doc-${d.id}`,
        title: d.name,
        subtitle: `${d.pageCount}p · ${formatBytes(d.sizeBytes)}`,
        icon: <FileText className="w-4 h-4 text-[#DC2626]" />,
        run: () => onOpenWorkspace({ type: 'viewer', docId: d.id }),
      }));

    const combined = [...actions, ...docEntries];
    const q = query.trim().toLowerCase();
    if (!q) return combined.slice(0, 14);
    return combined
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q)
      )
      .slice(0, 16);
  }, [docs, isBn, onOpenPdfFile, onOpenWorkspace, onPickDocForWorkspace, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  useEffect(() => {
    if (activeIndex >= items.length) {
      setActiveIndex(Math.max(0, items.length - 1));
    }
  }, [items.length, activeIndex]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-start justify-center pt-[12vh] bg-black/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-xl bg-white dark:bg-[#191E28] border border-slate-200 dark:border-[#2B3342] shadow-2xl overflow-hidden"
      >
        <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-[#2B3342] flex items-center gap-2.5 bg-[#F8FAFC] dark:bg-[#141821]">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && items[activeIndex]) {
                e.preventDefault();
                const target = items[activeIndex];
                onClose();
                target.run();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder={
              isBn
                ? 'টুল, কমান্ড বা ডকুমেন্টের নাম লিখুন...'
                : 'Search PDF tools, commands, or recent documents...'
            }
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-[#1E2430] border border-slate-200 dark:border-[#2E3646] text-[10px] font-mono-nums text-slate-500">
            ESC
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto py-1.5 divide-y divide-slate-100/60 dark:divide-[#242B38]">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {isBn ? 'কোনো ফলাফল পাওয়া যায়নি' : 'No matching tools or documents found.'}
            </div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onClose();
                    item.run();
                  }}
                  className={`w-full px-3.5 py-2 flex items-center justify-between gap-3 text-left transition-colors ${
                    selected
                      ? 'bg-[#2563EB]/10 dark:bg-[#3B82F6]/20'
                      : 'hover:bg-slate-50 dark:hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 rounded-md bg-slate-100 dark:bg-[#232A38] flex items-center justify-center shrink-0">
                      {item.icon}
                    </span>
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {item.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono-nums text-slate-400">
                      {item.subtitle}
                    </span>
                    {selected && <CornerDownLeft className="w-3.5 h-3.5 text-[#2563EB]" />}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
