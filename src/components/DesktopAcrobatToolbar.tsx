import React from 'react';
import {
  Camera,
  Crop,
  Edit3,
  FileText,
  FileUp,
  Folder,
  FolderOpen,
  Gauge,
  Home,
  Layers,
  LayoutGrid,
  PlusCircle,
  ScanText,
  Settings as SettingsIcon,
} from 'lucide-react';
import type { ActiveWorkspace, AppLanguage, NavTab } from '../types';
import { getT } from '../i18n/translations';
import { useUiMode } from '../hooks/useUiMode';
import { PWAInstallButton } from './PWAComponents';

interface DesktopAcrobatToolbarProps {
  language: AppLanguage;
  activeTab: NavTab;
  isDesktopApp: boolean;
  onSelectTab: (tab: NavTab) => void;
  onImportPdf: () => void;
  onOpenWorkspace: (ws: ActiveWorkspace) => void;
  onPickDocForWorkspace: (mode: 'editor' | 'organizer') => void;
}

export const DesktopAcrobatToolbar: React.FC<DesktopAcrobatToolbarProps> = ({
  language,
  activeTab,
  isDesktopApp: _isDesktopApp,
  onSelectTab,
  onImportPdf,
  onOpenWorkspace,
  onPickDocForWorkspace,
}) => {
  const isBn = language === 'bn';
  const t = getT(language);
  const { isDesktopMode } = useUiMode();

  if (!isDesktopMode) return null;

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: t.nav.home, icon: <Home className="w-3.5 h-3.5" /> },
    { id: 'files', label: t.nav.files, icon: <Folder className="w-3.5 h-3.5" /> },
    { id: 'tools', label: t.nav.tools, icon: <LayoutGrid className="w-3.5 h-3.5" /> },
    { id: 'create', label: t.nav.create, icon: <PlusCircle className="w-3.5 h-3.5" /> },
    { id: 'settings', label: t.nav.settings, icon: <SettingsIcon className="w-3.5 h-3.5" /> },
  ];

  const openTool = (toolId: string) => {
    onOpenWorkspace({ type: 'toolRunner', toolId });
  };

  return (
    <header
      className="flex sticky top-[var(--pm-desktop-top,0px)] z-30 h-[44px] px-3 sm:px-5 bg-white dark:bg-[#171B24] border-b border-slate-200 dark:border-[#272F3D] items-center justify-between gap-4 overflow-x-auto no-scrollbar"
    >
      {/* Workspace Navigation Group */}
      <nav className="flex items-center gap-0.5 shrink-0" aria-label="Primary sections">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`h-[30px] px-2.5 rounded-[5px] text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors border ${
                active
                  ? 'bg-slate-100 dark:bg-[#232A38] text-[#2563EB] dark:text-[#60A5FA] border-slate-200/90 dark:border-[#343E52] shadow-2xs'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-white/6 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Adobe Acrobat Quick Action Strip */}
      <div className="hidden lg:flex items-center gap-0.5 border-l border-slate-200 dark:border-[#2B3342] pl-2.5">
        <button
          type="button"
          onClick={onImportPdf}
          title={isBn ? 'পিডিএফ খুলুন (Ctrl+O)' : 'Open PDF (Ctrl+O)'}
          className="h-[30px] px-2 rounded-[5px] text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <FolderOpen className="w-3.5 h-3.5 text-[#DC2626]" />
          <span>{isBn ? 'খুলুন' : 'Open'}</span>
        </button>

        <button
          type="button"
          onClick={() => onPickDocForWorkspace('editor')}
          title={t.home.actions.editPdf}
          className="h-[30px] px-2 rounded-[5px] text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <Edit3 className="w-3.5 h-3.5 text-[#2563EB]" />
          <span>{isBn ? 'এডিট' : 'Edit PDF'}</span>
        </button>

        <span className="h-4 w-px bg-slate-200 dark:bg-[#2B3342] mx-1" />

        <button
          type="button"
          onClick={() => openTool('merge')}
          title={t.home.actions.mergePdf}
          className="h-[30px] px-2 rounded-[5px] text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <Layers className="w-3.5 h-3.5 text-indigo-500" />
          <span>{isBn ? 'একত্রিত' : 'Combine'}</span>
        </button>

        <button
          type="button"
          onClick={() => openTool('compress')}
          title={t.home.actions.compressPdf}
          className="h-[30px] px-2 rounded-[5px] text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <Gauge className="w-3.5 h-3.5 text-emerald-500" />
          <span>{isBn ? 'কম্প্রেস' : 'Compress'}</span>
        </button>

        <button
          type="button"
          onClick={() => openTool('cropPdf')}
          title={t.viewer.cropPage}
          className="h-[30px] px-2 rounded-[5px] text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <Crop className="w-3.5 h-3.5 text-cyan-500" />
          <span>{isBn ? 'ক্রপ' : 'Crop'}</span>
        </button>

        <button
          type="button"
          onClick={() => openTool('pdfToDocx')}
          title={isBn ? 'পিডিএফ থেকে ওয়ার্ড (.docx)' : 'PDF to Word (.docx)'}
          className="h-[30px] px-2 rounded-[5px] text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <FileText className="w-3.5 h-3.5 text-blue-600" />
          <span>{isBn ? 'টু ওয়ার্ড' : 'To Word'}</span>
        </button>

        <span className="h-4 w-px bg-slate-200 dark:bg-[#2B3342] mx-1" />

        <button
          type="button"
          onClick={() => onOpenWorkspace({ type: 'scanner' })}
          title={t.home.actions.scanDoc}
          className="h-[30px] px-2 rounded-[5px] text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <Camera className="w-3.5 h-3.5 text-cyan-500" />
          <span>{isBn ? 'স্ক্যান' : 'Scan'}</span>
        </button>

        <button
          type="button"
          onClick={() => onOpenWorkspace({ type: 'ocr' })}
          title={t.home.actions.ocrText}
          className="h-[30px] px-2 rounded-[5px] text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <ScanText className="w-3.5 h-3.5 text-amber-500" />
          <span>OCR</span>
        </button>
      </div>

      {/* Right CTA & Install */}
      <div className="flex items-center gap-2 shrink-0">
        <PWAInstallButton compact label="Install" />
        <button
          type="button"
          onClick={onImportPdf}
          className="h-[30px] px-3 rounded-[5px] bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs active:scale-[0.98] transition-all"
        >
          <FileUp className="w-3.5 h-3.5" />
          <span>{t.home.importPdf}</span>
        </button>
      </div>
    </header>
  );
};
