import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Camera,
  Combine,
  Crop,
  Edit3,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  GitCompare,
  Hash,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  ListOrdered,
  Lock,
  Minimize2,
  PenTool,
  Presentation,
  RotateCw,
  Scaling,
  ScanText,
  Scissors,
  Search,
  ShieldAlert,
  Stamp,
  Type,
  Unlock,
  Wrench,
  X,
} from 'lucide-react';
import type { ActiveWorkspace, AppLanguage, DocumentRecord } from '../types';

interface ToolsTabProps {
  language: AppLanguage;
  docs: DocumentRecord[];
  onOpenWorkspace: (ws: ActiveWorkspace) => void;
  onPickDocForWorkspace: (mode: 'editor' | 'organizer') => void;
}

type ToolGroupId = 'organize' | 'convert' | 'edit' | 'security' | 'smart';

interface ToolCardItem {
  id: string;
  name: string;
  desc: string;
  group: ToolGroupId;
  icon: React.ReactNode;
  iconBg: string;
  onClick: () => void;
}

export const ToolsTab: React.FC<ToolsTabProps> = ({
  language,
  docs: _docs,
  onOpenWorkspace,
  onPickDocForWorkspace,
}) => {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<'all' | ToolGroupId>('all');

  const tools: ToolCardItem[] = [
    // ORGANIZE
    {
      id: 'merge',
      name: language === 'bn' ? 'মার্জ পিডিএফ' : 'Merge PDF',
      desc: language === 'bn' ? 'একাধিক পিডিএফ একটি ফাইলে যোগ করুন' : 'Combine several PDFs into one',
      group: 'organize',
      icon: <Combine className="w-5 h-5 text-[#3B82F6]" />,
      iconBg: 'bg-[#2563EB]/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'merge' }),
    },
    {
      id: 'split',
      name: language === 'bn' ? 'স্প্লিট ও এক্সট্র্যাক্ট' : 'Split & Extract',
      desc: language === 'bn' ? 'প্রয়োজনীয় পৃষ্ঠা বেছে আলাদা করুন' : 'Pick pages to keep or split every page',
      group: 'organize',
      icon: <Scissors className="w-5 h-5 text-rose-500" />,
      iconBg: 'bg-rose-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'split' }),
    },
    {
      id: 'rotate',
      name: language === 'bn' ? 'রোটেট পিডিএফ' : 'Rotate PDF',
      desc: language === 'bn' ? 'সব পৃষ্ঠা বামে বা ডানে ঘোরান' : 'Turn all pages left or right',
      group: 'organize',
      icon: <RotateCw className="w-5 h-5 text-[#06B6D4]" />,
      iconBg: 'bg-[#06B6D4]/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'rotate' }),
    },
    {
      id: 'organize',
      name: language === 'bn' ? 'পৃষ্ঠা সাজান' : 'Organize pages',
      desc: language === 'bn' ? 'পৃষ্ঠা ক্রম পরিবর্তন, ডিলিট ও ডুপ্লিকেট' : 'Reorder, delete and duplicate pages',
      group: 'organize',
      icon: <LayoutGrid className="w-5 h-5 text-[#3B82F6]" />,
      iconBg: 'bg-[#2563EB]/15',
      onClick: () => onPickDocForWorkspace('organizer'),
    },
    {
      id: 'cropPdf',
      name: language === 'bn' ? 'পেজ ক্রপ করুন' : 'Crop PDF Pages',
      desc: language === 'bn' ? 'অবাঞ্ছিত মার্জিন কেটে পেজ ছোট করুন' : 'Trim unwanted margins from pages',
      group: 'organize',
      icon: <Crop className="w-5 h-5 text-[#06B6D4]" />,
      iconBg: 'bg-[#06B6D4]/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'cropPdf' }),
    },
    {
      id: 'pageSetup',
      name: language === 'bn' ? 'পেজ সাইজ ও দিক' : 'Page Size & Orientation',
      desc: language === 'bn' ? 'A0–A6, Letter, Legal ও Portrait/Landscape' : 'Resize pages and switch orientation',
      group: 'organize',
      icon: <Scaling className="w-5 h-5 text-indigo-400" />,
      iconBg: 'bg-indigo-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'pageSetup' }),
    },
    {
      id: 'splitBySize',
      name: language === 'bn' ? 'সাইজ অনুযায়ী ভাগ' : 'Split by File Size',
      desc:
        language === 'bn'
          ? 'ইমেইল বা পোর্টাল সীমা (MB) অনুযায়ী ভাগ করুন'
          : 'Auto-split PDF into ZIP parts under a MB limit',
      group: 'organize',
      icon: <Scissors className="w-5 h-5 text-orange-500" />,
      iconBg: 'bg-orange-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'splitBySize' }),
    },
    {
      id: 'nUpPrint',
      name: language === 'bn' ? 'এন-আপ ও বুকলেট প্রিন্ট' : 'N-Up & Booklet Print',
      desc:
        language === 'bn'
          ? 'এক শিটে ২/৪ পৃষ্ঠা বা ভাঁজযোগ্য বুকলেট সাজান'
          : '2-up, 4-up grids or saddle-stitch booklet sheets',
      group: 'organize',
      icon: <BookOpen className="w-5 h-5 text-indigo-400" />,
      iconBg: 'bg-indigo-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'nUpPrint' }),
    },
    {
      id: 'compare',
      name: language === 'bn' ? 'পিডিএফ তুলনা' : 'Compare PDFs',
      desc: language === 'bn' ? 'দুটি ফাইলের পার্থক্য দেখুন' : 'Spot differences between two files',
      group: 'organize',
      icon: <GitCompare className="w-5 h-5 text-amber-500" />,
      iconBg: 'bg-amber-500/15',
      onClick: () => onOpenWorkspace({ type: 'compare' }),
    },

    // CONVERT
    {
      id: 'imagesToPdf',
      name: language === 'bn' ? 'ছবি থেকে পিডিএফ' : 'Images to PDF',
      desc: language === 'bn' ? 'JPG ও PNG ছবি পিডিএফ বানান' : 'Turn JPG and PNG photos into a PDF',
      group: 'convert',
      icon: <ImageIcon className="w-5 h-5 text-emerald-500" />,
      iconBg: 'bg-emerald-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'imagesToPdf' }),
    },
    {
      id: 'extractText',
      name: language === 'bn' ? 'পিডিএফ থেকে টেক্সট' : 'PDF to Text',
      desc: language === 'bn' ? 'সব লেখা .TXT হিসেবে বের করুন' : 'Pull out all the text in a PDF',
      group: 'convert',
      icon: <FileText className="w-5 h-5 text-[#3B82F6]" />,
      iconBg: 'bg-[#2563EB]/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'extractText' }),
    },
    {
      id: 'extractImages',
      name: language === 'bn' ? 'পিডিএফ থেকে ছবি' : 'PDF to Images',
      desc: language === 'bn' ? 'প্রতিটি পৃষ্ঠা ছবি হিসেবে সেভ' : 'Save each page as a picture',
      group: 'convert',
      icon: <ImageIcon className="w-5 h-5 text-amber-500" />,
      iconBg: 'bg-amber-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'extractImages' }),
    },
    {
      id: 'pdfToDocx',
      name: language === 'bn' ? 'পিডিএফ থেকে ওয়ার্ড' : 'PDF to Word',
      desc: language === 'bn' ? 'সম্পাদনাযোগ্য DOCX ফাইলে নিন' : 'Convert to an editable DOCX',
      group: 'convert',
      icon: <FileText className="w-5 h-5 text-[#3B82F6]" />,
      iconBg: 'bg-[#2563EB]/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'pdfToDocx' }),
    },
    {
      id: 'wordToPdf',
      name: language === 'bn' ? 'ওয়ার্ড (.DOCX) → পিডিএফ' : 'Word (.DOCX) to PDF',
      desc:
        language === 'bn'
          ? 'ওয়ার্ড ও অফিস ডকুমেন্ট পিডিএফ করুন'
          : 'Convert Word documents into paginated PDF',
      group: 'convert',
      icon: <FileText className="w-5 h-5 text-blue-500" />,
      iconBg: 'bg-blue-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'wordToPdf' }),
    },
    {
      id: 'excelToPdf',
      name: language === 'bn' ? 'এক্সেল (.XLSX) → পিডিএফ' : 'Excel (.XLSX) to PDF',
      desc:
        language === 'bn'
          ? 'এক্সেল শিট ও CSV টেবিল পিডিএফ করুন'
          : 'Turn spreadsheets & CSV tables into PDF',
      group: 'convert',
      icon: <FileSpreadsheet className="w-5 h-5 text-emerald-500" />,
      iconBg: 'bg-emerald-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'excelToPdf' }),
    },
    {
      id: 'pptToPdf',
      name: language === 'bn' ? 'পাওয়ারপয়েন্ট (.PPTX) → পিডিএফ' : 'PowerPoint (.PPTX) to PDF',
      desc:
        language === 'bn'
          ? 'স্লাইড ডেক পিডিএফ ফাইলে রূপান্তর করুন'
          : 'Convert .PPTX presentation decks to PDF',
      group: 'convert',
      icon: <Presentation className="w-5 h-5 text-rose-500" />,
      iconBg: 'bg-rose-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'pptToPdf' }),
    },
    {
      id: 'compress',
      name: language === 'bn' ? 'কমপ্রেস পিডিএফ' : 'Compress PDF',
      desc: language === 'bn' ? 'পিডিএফের ফাইল সাইজ ছোট করুন' : 'Make a PDF smaller cleanly',
      group: 'convert',
      icon: <Minimize2 className="w-5 h-5 text-[#06B6D4]" />,
      iconBg: 'bg-[#06B6D4]/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'compress' }),
    },
    {
      id: 'pdfToXlsx',
      name: language === 'bn' ? 'পিডিএফ থেকে এক্সেল (.XLSX)' : 'PDF to Excel (.XLSX)',
      desc:
        language === 'bn'
          ? 'পিডিএফের টেবিল এক্সেল স্প্রেডশিটে নিন'
          : 'Extract tables into Excel spreadsheets',
      group: 'convert',
      icon: <FileSpreadsheet className="w-5 h-5 text-emerald-500" />,
      iconBg: 'bg-emerald-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'pdfToXlsx' }),
    },
    {
      id: 'pdfToPptx',
      name: language === 'bn' ? 'পিডিএফ থেকে পাওয়ারপয়েন্ট' : 'PDF to PowerPoint',
      desc:
        language === 'bn'
          ? 'পৃষ্ঠাগুলো .PPTX স্লাইডে রূপান্তর করুন'
          : 'Convert pages into .PPTX slide decks',
      group: 'convert',
      icon: <Presentation className="w-5 h-5 text-amber-500" />,
      iconBg: 'bg-amber-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'pdfToPptx' }),
    },

    // EDIT & ANNOTATE
    {
      id: 'watermark',
      name: language === 'bn' ? 'ওয়াটারমার্ক যোগ' : 'Add Watermark',
      desc: language === 'bn' ? 'সব পৃষ্ঠায় জলছাপ বসান' : 'Stamp text across every page',
      group: 'edit',
      icon: <Stamp className="w-5 h-5 text-[#06B6D4]" />,
      iconBg: 'bg-[#06B6D4]/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'watermark' }),
    },
    {
      id: 'pageNumbers',
      name: language === 'bn' ? 'পেজ নম্বর' : 'Page Numbers',
      desc: language === 'bn' ? 'প্রতিটি পৃষ্ঠায় নম্বর বসান' : 'Number every page automatically',
      group: 'edit',
      icon: <Hash className="w-5 h-5 text-amber-500" />,
      iconBg: 'bg-amber-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'pageNumbers' }),
    },
    {
      id: 'editMetadata',
      name: language === 'bn' ? 'মেটাডাটা এডিট' : 'Edit Metadata',
      desc: language === 'bn' ? 'শিরোনাম, লেখক ও কিওয়ার্ড বদলান' : 'Change title, author and keywords',
      group: 'edit',
      icon: <Info className="w-5 h-5 text-emerald-500" />,
      iconBg: 'bg-emerald-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'editMetadata' }),
    },
    {
      id: 'editPdf',
      name: language === 'bn' ? 'পিডিএফ টেক্সট এডিট' : 'Edit PDF text',
      desc: language === 'bn' ? 'পিডিএফের লেখা, ছবি ও নোট বদলান' : 'Change the words inside a PDF',
      group: 'edit',
      icon: <Edit3 className="w-5 h-5 text-[#3B82F6]" />,
      iconBg: 'bg-[#2563EB]/15',
      onClick: () => onPickDocForWorkspace('editor'),
    },
    {
      id: 'signature',
      name: language === 'bn' ? 'স্বাক্ষর যোগ করুন' : 'Sign PDF',
      desc: language === 'bn' ? 'হাতে এঁকে বা ছবি থেকে স্বাক্ষর' : 'Draw and place your signature',
      group: 'edit',
      icon: <PenTool className="w-5 h-5 text-indigo-400" />,
      iconBg: 'bg-indigo-500/15',
      onClick: () => onPickDocForWorkspace('editor'),
    },
    {
      id: 'headerFooter',
      name: language === 'bn' ? 'হেডার ও ফুটার' : 'Header & Footer',
      desc: language === 'bn' ? 'উপরে ও নিচে লেখা যোগ করুন' : 'Apply top and bottom margin labels',
      group: 'edit',
      icon: <Type className="w-5 h-5 text-[#3B82F6]" />,
      iconBg: 'bg-[#2563EB]/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'headerFooter' }),
    },
    {
      id: 'batesNumbering',
      name: language === 'bn' ? 'বেটস নম্বর (লিগ্যাল)' : 'Bates Numbering',
      desc:
        language === 'bn'
          ? 'আইনি ও আর্কাইভ দলিলে ধারাবাহিক কোড বসান'
          : 'Stamp sequential legal prefixes on pages',
      group: 'edit',
      icon: <ListOrdered className="w-5 h-5 text-indigo-500" />,
      iconBg: 'bg-indigo-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'batesNumbering' }),
    },
    {
      id: 'flattenPdf',
      name: language === 'bn' ? 'ফ্ল্যাটেন পিডিএফ' : 'Flatten PDF',
      desc:
        language === 'bn'
          ? 'ফর্ম ফিল্ড, স্বাক্ষর ও টীকা স্থায়ী করুন'
          : 'Lock interactive forms & markups permanently',
      group: 'edit',
      icon: <FileCheck2 className="w-5 h-5 text-emerald-500" />,
      iconBg: 'bg-emerald-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'flattenPdf' }),
    },

    // SECURITY
    {
      id: 'protectVault',
      name: language === 'bn' ? 'পাসওয়ার্ড সুরক্ষা' : 'Protect with password',
      desc:
        language === 'bn'
          ? 'স্ট্যান্ডার্ড PDF পাসওয়ার্ড বা AES-256 ভল্ট লক'
          : 'Encrypt PDF with standard password or AES-256 Vault',
      group: 'security',
      icon: <Lock className="w-5 h-5 text-rose-500" />,
      iconBg: 'bg-rose-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'protectVault' }),
    },
    {
      id: 'unlockPdf',
      name: language === 'bn' ? 'পাসওয়ার্ড সরান' : 'Remove password',
      desc: language === 'bn' ? 'আপনার পিডিএফ আনলক করুন' : 'Unlock a PDF you own',
      group: 'security',
      icon: <Unlock className="w-5 h-5 text-emerald-500" />,
      iconBg: 'bg-emerald-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'unlockPdf' }),
    },
    {
      id: 'sanitizePdf',
      name: language === 'bn' ? 'স্যানিটাইজ ও গোপন তথ্য মুছুন' : 'Sanitize & Strip Info',
      desc:
        language === 'bn'
          ? 'শেয়ারের আগে লেখক, মেটাডাটা, স্ক্রিপ্ট ও ফর্ম মুছুন'
          : 'Purge hidden metadata, scripts & form data',
      group: 'security',
      icon: <ShieldAlert className="w-5 h-5 text-rose-500" />,
      iconBg: 'bg-rose-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'sanitizePdf' }),
    },
    {
      id: 'repairPdf',
      name: language === 'bn' ? 'রিপেয়ার পিডিএফ' : 'Repair PDF',
      desc: language === 'bn' ? 'ক্ষতিগ্রস্ত পিডিএফ ঠিক করুন' : 'Rebuild damaged PDF structure',
      group: 'security',
      icon: <Wrench className="w-5 h-5 text-amber-500" />,
      iconBg: 'bg-amber-500/15',
      onClick: () => onOpenWorkspace({ type: 'toolRunner', toolId: 'repairPdf' }),
    },

    // SMART TOOLS
    {
      id: 'scanner',
      name: language === 'bn' ? 'ডকুমেন্ট স্ক্যানার' : 'Document scanner',
      desc: language === 'bn' ? 'ক্যামেরা দিয়ে কাগজ স্ক্যান করুন' : 'Scan paper with your camera',
      group: 'smart',
      icon: <Camera className="w-5 h-5 text-[#06B6D4]" />,
      iconBg: 'bg-[#06B6D4]/15',
      onClick: () => onOpenWorkspace({ type: 'scanner' }),
    },
    {
      id: 'ocr',
      name: language === 'bn' ? 'ওসিআর – ছবি ও পিডিএফ থেকে টেক্সট' : 'OCR – Image & PDF to text',
      desc:
        language === 'bn'
          ? 'স্ক্যান বা ছবি থেকে লেখা পড়ুন (ইংরেজি ও বাংলা)'
          : 'Read text from scans (English & বাংলা)',
      group: 'smart',
      icon: <ScanText className="w-5 h-5 text-amber-500" />,
      iconBg: 'bg-amber-500/15',
      onClick: () => onOpenWorkspace({ type: 'ocr' }),
    },
  ];

  const groups: Array<{ id: ToolGroupId; label: string }> = [
    { id: 'organize', label: language === 'bn' ? 'সাজান' : 'ORGANIZE' },
    { id: 'convert', label: language === 'bn' ? 'কনভার্ট' : 'CONVERT' },
    { id: 'edit', label: language === 'bn' ? 'এডিট ও টীকা' : 'EDIT & ANNOTATE' },
    { id: 'security', label: language === 'bn' ? 'সুরক্ষা' : 'SECURITY' },
    { id: 'smart', label: language === 'bn' ? 'স্ক্যান ও ওসিআর' : 'SCAN & OCR' },
  ];

  const filteredTools = useMemo(() => {
    return tools.filter((item) => {
      if (activeCategory !== 'all' && item.group !== activeCategory) return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        item.name.toLowerCase().includes(q) ||
        item.desc.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q)
      );
    });
  }, [query, activeCategory, language]);

  return (
    <div className="space-y-5 pb-8">
      {/* Page Title */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          {language === 'bn' ? 'পিডিএফ টুলস' : 'PDF Tools'}
        </h1>
        <span className="text-xs font-mono-nums font-semibold text-slate-500 dark:text-slate-400">
          {filteredTools.length} {language === 'bn' ? 'টি টুল' : 'tools'}
        </span>
      </div>

      {/* Search Pill */}
      <div className="flex items-center gap-2.5 min-h-[46px] px-4 rounded-full bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B]">
        <Search className="w-4 h-4 text-slate-400 shrink-0" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={language === 'bn' ? 'টুল খুঁজুন (যেমন: মার্জ, ক্রপ, OCR)...' : 'Search tools (e.g. merge, crop, OCR)...'}
          className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label={language === 'bn' ? 'সার্চ মুছুন' : 'Clear search'}
            className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Category Quick Filter Strip */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        <button
          type="button"
          onClick={() => setActiveCategory('all')}
          className={`min-h-[36px] px-3.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 border transition-colors ${
            activeCategory === 'all'
              ? 'bg-[#2563EB] text-white border-[#2563EB]'
              : 'bg-white dark:bg-[#121929] border-slate-200 dark:border-[#1E293B] text-slate-600 dark:text-slate-300'
          }`}
        >
          {language === 'bn' ? 'সবগুলো' : 'All Tools'}
        </button>
        {groups.map((grp) => (
          <button
            key={grp.id}
            type="button"
            onClick={() => setActiveCategory(grp.id)}
            className={`min-h-[36px] px-3.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 border transition-colors ${
              activeCategory === grp.id
                ? 'bg-[#2563EB] text-white border-[#2563EB]'
                : 'bg-white dark:bg-[#121929] border-slate-200 dark:border-[#1E293B] text-slate-600 dark:text-slate-300'
            }`}
          >
            {grp.label}
          </button>
        ))}
      </div>

      {filteredTools.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] py-12 px-5 text-center space-y-3">
          <Search className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            {language === 'bn'
              ? 'আপনার খোঁজা টুলটি পাওয়া যায়নি।'
              : 'No matching PDF tools found.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setActiveCategory('all');
            }}
            className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold"
          >
            {language === 'bn' ? 'সব টুল দেখুন' : 'Show All Tools'}
          </button>
        </div>
      ) : (
        groups.map((grp) => {
          const items = filteredTools.filter((item) => item.group === grp.id);
          if (items.length === 0) return null;
          return (
            <section key={grp.id} className="space-y-3">
              <h2 className="text-[11px] font-bold tracking-widest uppercase text-slate-500 dark:text-slate-400">
                {grp.label}
              </h2>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {items.map((tool) => (
                  <button
                    key={tool.id}
                    onClick={tool.onClick}
                    className="rounded-2xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] hover:border-[#3B82F6]/50 p-4 text-left flex flex-col justify-between gap-3 min-h-[136px] active:scale-[0.98] transition-all"
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${tool.iconBg}`}
                    >
                      {tool.icon}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                        {tool.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-1 leading-relaxed">
                        {tool.desc}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
};
