import React from 'react';
import {
  Folder,
  Home,
  LayoutGrid,
  PlusCircle,
  Settings as SettingsIcon,
} from 'lucide-react';
import type { AppLanguage, NavTab } from '../types';
import { getT } from '../i18n/translations';
import { useUiMode } from '../hooks/useUiMode';

interface DesktopAcrobatToolbarProps {
  language: AppLanguage;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

export const DesktopAcrobatToolbar: React.FC<DesktopAcrobatToolbarProps> = ({
  language,
  activeTab,
  onSelectTab,
}) => {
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

  return (
    <header
      className="flex sticky top-[var(--pm-desktop-top,0px)] z-30 h-[44px] px-3 sm:px-5 bg-white dark:bg-[#171B24] border-b border-slate-200 dark:border-[#272F3D] items-center gap-4 overflow-x-auto no-scrollbar"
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
    </header>
  );
};
