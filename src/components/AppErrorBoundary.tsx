import React from 'react';
import { AlertTriangle, FolderOpen, RefreshCw } from 'lucide-react';
import type { AppLanguage } from '../types';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
  language?: AppLanguage;
  onResetWorkspace?: () => void;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'An unexpected error occurred in the workspace.';
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('Workspace boundary caught error:', error, info.componentStack);
    const msg = error instanceof Error ? error.message : String(error || '');
    const isStaleReactMismatch =
      /Invalid hook call|Cannot read properties of null \(reading '(?:useRef|useState|useEffect|useMemo|useCallback|useContext|useLayoutEffect)'\)/i.test(
        msg
      );
    if (isStaleReactMismatch && typeof window !== 'undefined') {
      try {
        const lastReload = Number(window.sessionStorage.getItem('pm_hook_reload_ts') || '0');
        if (Date.now() - lastReload > 10_000) {
          window.sessionStorage.setItem('pm_hook_reload_ts', String(Date.now()));
          window.location.reload();
        }
      } catch {
        // Ignore sessionStorage restrictions in private frames
      }
    }
  }

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  private handleBackToVault = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onResetWorkspace?.();
  };

  private handleReload = () => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isBn = this.props.language === 'bn';
    return (
      <div className="min-h-[320px] h-full w-full flex items-center justify-center p-6 bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
        <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#121929] border border-slate-200 dark:border-[#1E293B] p-6 shadow-2xl space-y-4 text-center">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 text-rose-500 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {isBn ? 'ওয়ার্কস্পেসে একটি ত্রুটি ঘটেছে' : 'Something went wrong'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed break-words">
              {this.state.errorMessage}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            {this.props.onResetWorkspace && (
              <button
                type="button"
                onClick={this.handleBackToVault}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <FolderOpen className="w-4 h-4" />
                <span>{isBn ? 'ফাইল ভল্টে ফিরুন' : 'Back to Vault'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={this.handleRetry}
              className="flex-1 min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold"
            >
              {isBn ? 'আবার চেষ্টা করুন' : 'Try Again'}
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isBn ? 'রিলোড' : 'Reload'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
