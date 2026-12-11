import React from 'react';
import type { AppLanguage, NavTab } from '../types';

interface DesktopAcrobatToolbarProps {
  language: AppLanguage;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

// Navigation is integrated directly into the Windows 10-Tab Ribbon (Home Workspace group + Home tab).
// Keep exported symbol so imports stay intact cleanly.
export const DesktopAcrobatToolbar: React.FC<DesktopAcrobatToolbarProps> = () => null;
