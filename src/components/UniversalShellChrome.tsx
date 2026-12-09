import React from 'react';
import {
  Camera,
  FilePlus2,
  FileText,
  FileUp,
  Folder,
  Globe,
  Home,
  LayoutGrid,
  Monitor,
  Moon,
  PlusCircle,
  Settings as SettingsIcon,
  Smartphone,
  Sun,
  Tablet,
} from 'lucide-react';
import type { ActiveWorkspace, AppLanguage, NavTab, ThemeMode } from '../types';
import { getT } from '../i18n/translations';
import { useUiMode } from '../hooks/useUiMode';

interface UniversalShellHeaderProps {
  language: AppLanguage;
  isDarkResolved: boolean;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onImportPdf: () => void;
  onOpenWorkspace: (ws: ActiveWorkspace) => void;
  onToggleLanguage: () => void;
  onSetTheme: (theme: ThemeMode) => void;
}

export const TabletTopHeader: React.FC<UniversalShellHeaderProps> = ({
  language,
  isDarkResolved,
  onSelectTab,
  onImportPdf,
  onOpenWorkspace,
  onToggleLanguage,
  onSetTheme,
}) => {
  const { isTabletMode, selectedUiMode, setUiMode } = useUiMode();
  if (!isTabletMode) return null;
  const isBn = language === 'bn';
  const t = getT(language);

  return (
    <header className="sticky top-0 z-30 h-[54px] px-4 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
      {/* Zone 1: Brand Wordmark */}
      <button
        type="button"
        onClick={() => onSelectTab('home')}
        className="flex items-center gap-2 whitespace-nowrap shrink-0"
      >
        <span className="w-7 h-7 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shadow-xs shrink-0">
          <FileText className="w-4 h-4 stroke-[2.2]" />
        </span>
        <span className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
          PDF MASTER
        </span>
      </button>

      {/* Zone 2: Quick Workspace & Mode Controls */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => onOpenWorkspace({ type: 'scanner' })}
          className="min-h-[38px] px-3 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <Camera className="w-4 h-4 text-[#2563EB]" />
          <span>{t.home.actions.scanDoc}</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenWorkspace({ type: 'wordCreator' })}
          className="min-h-[38px] px-3 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <FilePlus2 className="w-4 h-4 text-[#2563EB]" />
          <span>{t.home.actions.createDoc}</span>
        </button>
        <div className="hidden sm:flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setUiMode('desktop')}
            title={t.settings.layoutDesktop}
            className={`min-h-[32px] px-2 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors ${
              selectedUiMode === 'desktop'
                ? 'bg-white dark:bg-[#1E293B] text-[#2563EB]'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setUiMode('tablet')}
            title={t.settings.layoutTablet}
            className="min-h-[32px] px-2 rounded-md text-[11px] font-semibold flex items-center gap-1 bg-white dark:bg-[#1E293B] text-[#2563EB] shadow-2xs"
          >
            <Tablet className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setUiMode('mobile')}
            title={t.settings.layoutMobile}
            className={`min-h-[32px] px-2 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors ${
              selectedUiMode === 'mobile'
                ? 'bg-white dark:bg-[#1E293B] text-[#2563EB]'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Zone 3: Theme, Language & Primary Import CTA */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onToggleLanguage}
          aria-label={isBn ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
          className="min-h-[40px] px-2.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          {isBn ? 'EN' : 'বাংলা'}
        </button>
        <button
          type="button"
          onClick={() => onSetTheme(isDarkResolved ? 'light' : 'dark')}
          aria-label="Toggle theme"
          className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          {isDarkResolved ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={onImportPdf}
          className="min-h-[40px] px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <FileUp className="w-4 h-4" />
          <span>{t.home.importPdf}</span>
        </button>
      </div>
    </header>
  );
};

interface TabletSideRailProps {
  language: AppLanguage;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

export const TabletSideRail: React.FC<TabletSideRailProps> = ({
  language,
  activeTab,
  onSelectTab,
}) => {
  const { isTabletMode } = useUiMode();
  if (!isTabletMode) return null;
  const t = getT(language);

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: t.nav.home, icon: <Home className="w-5 h-5" /> },
    { id: 'files', label: t.nav.files, icon: <Folder className="w-5 h-5" /> },
    { id: 'tools', label: t.nav.tools, icon: <LayoutGrid className="w-5 h-5" /> },
    { id: 'create', label: t.nav.create, icon: <PlusCircle className="w-5 h-5" /> },
    { id: 'settings', label: t.nav.settings, icon: <SettingsIcon className="w-5 h-5" /> },
  ];

  return (
    <aside
      aria-label="Tablet navigation"
      className="hidden min-[560px]:flex flex-col w-[76px] shrink-0 bg-white dark:bg-[#111827] border-r border-slate-200 dark:border-slate-800 py-3 px-1.5 gap-1.5 sticky top-[54px] h-[calc(100vh-54px)]"
    >
      {navItems.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            className={`min-h-[56px] w-full rounded-xl flex flex-col items-center justify-center gap-1 transition-colors px-1 ${
              active
                ? 'bg-[#2563EB]/12 text-[#2563EB] dark:text-[#60A5FA] font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {item.icon}
            <span className="text-[11px] leading-none truncate max-w-full">{item.label}</span>
          </button>
        );
      })}
    </aside>
  );
};

interface MobileHeaderProps {
  language: AppLanguage;
  isDarkResolved: boolean;
  onSelectTab: (tab: NavTab) => void;
  onImportPdf: () => void;
  onToggleLanguage: () => void;
  onSetTheme: (theme: ThemeMode) => void;
}

export const MobileTopHeader: React.FC<MobileHeaderProps> = ({
  language,
  isDarkResolved,
  onSelectTab,
  onImportPdf,
  onToggleLanguage,
  onSetTheme,
}) => {
  const { isMobileMode } = useUiMode();
  if (!isMobileMode) return null;
  const isBn = language === 'bn';
  const t = getT(language);

  return (
    <header className="sticky top-0 z-30 h-[50px] px-3.5 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 pt-safe">
      <button
        type="button"
        onClick={() => onSelectTab('home')}
        className="flex items-center gap-2 whitespace-nowrap shrink-0 min-h-[44px]"
      >
        <span className="w-7 h-7 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0">
          <FileText className="w-4 h-4 stroke-[2.2]" />
        </span>
        <span className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
          PDF MASTER
        </span>
      </button>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onToggleLanguage}
          aria-label={isBn ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
          className="min-h-[44px] min-w-[40px] px-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1"
        >
          <Globe className="w-3.5 h-3.5" />
          <span>{isBn ? 'EN' : 'বাং'}</span>
        </button>
        <button
          type="button"
          onClick={() => onSetTheme(isDarkResolved ? 'light' : 'dark')}
          aria-label="Toggle theme"
          className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          {isDarkResolved ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={onImportPdf}
          className="min-h-[38px] px-3 rounded-lg bg-[#2563EB] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <FileUp className="w-3.5 h-3.5" />
          <span>{t.home.importPdf}</span>
        </button>
      </div>
    </header>
  );
};

interface BottomNavBarProps {
  language: AppLanguage;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

export const UniversalBottomNavBar: React.FC<BottomNavBarProps> = ({
  language,
  activeTab,
  onSelectTab,
}) => {
  const { isMobileMode, isTabletMode } = useUiMode();
  if (!isMobileMode && !isTabletMode) return null;

  const t = getT(language);
  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: t.nav.home, icon: <Home className="w-5 h-5" /> },
    { id: 'files', label: t.nav.files, icon: <Folder className="w-5 h-5" /> },
    { id: 'tools', label: t.nav.tools, icon: <LayoutGrid className="w-5 h-5" /> },
    { id: 'create', label: t.nav.create, icon: <PlusCircle className="w-5 h-5" /> },
    { id: 'settings', label: t.nav.settings, icon: <SettingsIcon className="w-5 h-5" /> },
  ];

  // In Tablet mode, hide bottom bar when >= 560px because TabletSideRail handles navigation cleanly
  return (
    <nav
      aria-label="Bottom navigation"
      className={`${
        isTabletMode ? 'min-[560px]:hidden' : ''
      } fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-[#0D1322]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe`}
    >
      <div className="grid grid-cols-5 items-center h-[60px] max-w-xl mx-auto">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`min-h-[44px] h-full flex flex-col items-center justify-center gap-1 relative transition-colors ${
                active
                  ? 'text-[#2563EB] dark:text-[#60A5FA] font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {active && (
                <span className="absolute top-0 inset-x-4 h-[2px] bg-[#2563EB] dark:bg-[#60A5FA] rounded-b-full" />
              )}
              {item.icon}
              <span className="text-[10.5px] leading-none tracking-tight whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
