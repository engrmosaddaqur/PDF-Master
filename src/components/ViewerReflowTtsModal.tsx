import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pause,
  Play,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { AppLanguage } from '../types';
import { extractSinglePageText } from '../services/pdfEngine';

interface ViewerReflowTtsModalProps {
  open: boolean;
  pdfBytes: ArrayBuffer;
  totalPages: number;
  initialPage: number;
  initialReadAloudText?: string | null;
  language: AppLanguage;
  onJumpToPage: (page: number) => void;
  onClose: () => void;
}

export const ViewerReflowTtsModal: React.FC<ViewerReflowTtsModalProps> = ({
  open,
  pdfBytes,
  totalPages,
  initialPage,
  initialReadAloudText,
  language,
  onJumpToPage,
  onClose,
}) => {
  const isBn = language === 'bn';
  const [pageNum, setPageNum] = useState(initialPage || 1);
  const [pageText, setPageText] = useState('');
  const [loading, setLoading] = useState(false);
  const [fontSize, setFontSize] = useState(17);
  const [paperTheme, setPaperTheme] = useState<'light' | 'sepia' | 'night'>('light');
  const [speechRate, setSpeechRate] = useState(1.0);
  const [speaking, setSpeaking] = useState(false);
  const [paused, setPaused] = useState(false);
  const autoAdvanceRef = useRef(false);

  const stopSpeech = () => {
    autoAdvanceRef.current = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
    setPaused(false);
  };

  useEffect(() => {
    if (!open) {
      stopSpeech();
      return;
    }
    setPageNum(Math.max(1, Math.min(totalPages, initialPage || 1)));
  }, [open, initialPage, totalPages]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    extractSinglePageText(pdfBytes, pageNum)
      .then((text) => {
        if (!cancelled) {
          setPageText(text.trim());
        }
      })
      .catch(() => {
        if (!cancelled) setPageText('');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, pdfBytes, pageNum]);

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, []);

  const speakContent = (textToSpeak: string, autoContinue: boolean) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const clean = textToSpeak.trim();
    if (!clean) return;

    window.speechSynthesis.cancel();
    autoAdvanceRef.current = autoContinue;
    const utter = new SpeechSynthesisUtterance(clean);
    utter.rate = speechRate;
    utter.lang = /[\u0980-\u09FF]/.test(clean) ? 'bn-BD' : 'en-US';
    utter.onend = () => {
      if (autoAdvanceRef.current && pageNum < totalPages) {
        const nextP = pageNum + 1;
        setPageNum(nextP);
        onJumpToPage(nextP);
        extractSinglePageText(pdfBytes, nextP)
          .then((nextTxt) => {
            if (autoAdvanceRef.current && nextTxt.trim()) {
              speakContent(nextTxt, true);
            } else {
              setSpeaking(false);
              setPaused(false);
            }
          })
          .catch(() => {
            setSpeaking(false);
            setPaused(false);
          });
      } else {
        setSpeaking(false);
        setPaused(false);
      }
    };
    utter.onerror = () => {
      setSpeaking(false);
      setPaused(false);
    };
    setSpeaking(true);
    setPaused(false);
    window.speechSynthesis.speak(utter);
  };

  useEffect(() => {
    if (open && initialReadAloudText && initialReadAloudText.trim().length > 0) {
      speakContent(initialReadAloudText, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialReadAloudText]);

  if (!open) return null;

  const speechAvailable = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const themeClasses =
    paperTheme === 'sepia'
      ? 'bg-[#F4ECD8] text-[#3B2F1E]'
      : paperTheme === 'night'
      ? 'bg-[#0B1120] text-slate-200'
      : 'bg-white text-slate-800';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-3xl h-[86vh] rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Controls Bar */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-[#0F172A]">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[#2563EB]" />
            <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {isBn ? 'রিফ্লো রিডার ও ভয়েস পাঠ' : 'Reflow Reader & Read Aloud'}
            </span>
            <span className="text-xs font-mono-nums text-slate-500 dark:text-slate-400">
              {pageNum} / {totalPages}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Font size */}
            <div className="flex items-center gap-1 border border-slate-200 dark:border-slate-700 rounded-lg px-1.5 py-0.5 bg-white dark:bg-[#111827] text-xs">
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.max(13, s - 1))}
                className="px-1.5 py-0.5 font-semibold text-slate-700 dark:text-slate-200"
              >
                A-
              </button>
              <span className="font-mono-nums text-[11px] text-slate-500">{fontSize}</span>
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.min(28, s + 1))}
                className="px-1.5 py-0.5 font-semibold text-slate-700 dark:text-slate-200"
              >
                A+
              </button>
            </div>

            {/* Paper Theme */}
            <div className="flex items-center gap-1 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 bg-white dark:bg-[#111827] text-[11px] font-semibold">
              {(['light', 'sepia', 'night'] as const).map((th) => (
                <button
                  key={th}
                  type="button"
                  onClick={() => setPaperTheme(th)}
                  className={`px-2 py-1 rounded ${
                    paperTheme === th
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {th === 'light' ? 'Light' : th === 'sepia' ? 'Sepia' : 'Night'}
                </button>
              ))}
            </div>

            {/* Speech Controls */}
            {speechAvailable && (
              <div className="flex items-center gap-1 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 bg-white dark:bg-[#111827]">
                {!speaking ? (
                  <button
                    type="button"
                    disabled={!pageText}
                    onClick={() => speakContent(pageText, true)}
                    className="flex items-center gap-1 text-xs font-semibold text-[#2563EB] disabled:opacity-40"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{isBn ? 'শুনুন' : 'Listen'}</span>
                  </button>
                ) : paused ? (
                  <button
                    type="button"
                    onClick={() => {
                      window.speechSynthesis.resume();
                      setPaused(false);
                    }}
                    className="flex items-center gap-1 text-xs font-semibold text-[#2563EB]"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{isBn ? 'চালান' : 'Resume'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      window.speechSynthesis.pause();
                      setPaused(true);
                    }}
                    className="flex items-center gap-1 text-xs font-semibold text-amber-600"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>{isBn ? 'বিরতি' : 'Pause'}</span>
                  </button>
                )}
                {speaking && (
                  <button
                    type="button"
                    onClick={stopSpeech}
                    className="p-1 text-rose-500 hover:text-rose-600"
                    title="Stop"
                  >
                    <Square className="w-3 h-3" />
                  </button>
                )}
                <select
                  value={speechRate}
                  onChange={(e) => setSpeechRate(Number(e.target.value))}
                  className="text-[11px] font-mono-nums bg-transparent text-slate-600 dark:text-slate-300 focus:outline-none ml-1"
                  title="Speech Speed"
                >
                  {[0.8, 1.0, 1.25, 1.5, 1.8].map((r) => (
                    <option key={r} value={r}>
                      {r}x
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                stopSpeech();
                onClose();
              }}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Reflow Reading Body */}
        <div className={`flex-1 overflow-y-auto px-6 sm:px-10 py-6 transition-colors ${themeClasses}`}>
          {loading ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#2563EB]" />
            </div>
          ) : pageText ? (
            <div
              className="max-w-2xl mx-auto whitespace-pre-wrap leading-relaxed"
              style={{ fontSize: `${fontSize}px`, lineHeight: 1.7 }}
            >
              {pageText}
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center opacity-70">
              <p className="text-sm font-semibold">
                {isBn
                  ? 'এই পৃষ্ঠায় কোনো পাঠযোগ্য টেক্সট পাওয়া যায়নি (স্ক্যান বা ছবি হতে পারে)।'
                  : 'No selectable text stream found on this page (may be a scanned image).'}
              </p>
            </div>
          )}
        </div>

        {/* Page Footer Bar */}
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F172A] flex items-center justify-between">
          <button
            type="button"
            disabled={pageNum <= 1}
            onClick={() => {
              stopSpeech();
              const prev = Math.max(1, pageNum - 1);
              setPageNum(prev);
              onJumpToPage(prev);
            }}
            className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>{isBn ? 'পূর্ববর্তী' : 'Prev Page'}</span>
          </button>
          <span className="text-xs font-mono-nums text-slate-500 dark:text-slate-400">
            Page {pageNum} of {totalPages}
          </span>
          <button
            type="button"
            disabled={pageNum >= totalPages}
            onClick={() => {
              stopSpeech();
              const next = Math.min(totalPages, pageNum + 1);
              setPageNum(next);
              onJumpToPage(next);
            }}
            className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 disabled:opacity-40"
          >
            <span>{isBn ? 'পরবর্তী' : 'Next Page'}</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
