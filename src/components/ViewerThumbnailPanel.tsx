import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Check,
  CheckSquare,
  Columns2,
  CopyPlus,
  Crop,
  FilePlus2,
  GripVertical,
  Hash,
  ImagePlus,
  Layers,
  Loader2,
  MoreVertical,
  MoveRight,
  RotateCcw,
  RotateCw,
  Rows3,
  Scissors,
  SlidersHorizontal,
  Square,
  Trash2,
} from 'lucide-react';
import type { AppLanguage } from '../types';
import { renderPageThumbnail } from '../services/pdfEngine';

export interface ThumbContextMenuState {
  pageNumber: number;
  x: number;
  y: number;
}

interface ThumbGridTileProps {
  pdfBytes: ArrayBuffer;
  revisionKey: string;
  pageNumber: number;
  totalPages: number;
  isActive: boolean;
  isSelected: boolean;
  selectionMode: boolean;
  isBookmarked: boolean;
  largePreview: boolean;
  isDropBefore: boolean;
  isDropAfter: boolean;
  busy: boolean;
  language: AppLanguage;
  onTileClick: (pageNumber: number, e: React.MouseEvent<HTMLDivElement>) => void;
  onToggleCheckbox: (pageNumber: number, shiftKey: boolean) => void;
  onRotateSingle: (pageNumber: number) => void;
  onOpenMenu: (pageNumber: number, x: number, y: number) => void;
  onDragStartPage: (pageNumber: number) => void;
  onDragOverPage: (pageNumber: number, insertAfter: boolean) => void;
  onDragEnd: () => void;
  onDropPage: (targetPage: number, insertAfter: boolean) => void;
}

const ThumbGridTile: React.FC<ThumbGridTileProps> = React.memo(
  ({
    pdfBytes,
    revisionKey,
    pageNumber,
    totalPages,
    isActive,
    isSelected,
    selectionMode,
    isBookmarked,
    largePreview,
    isDropBefore,
    isDropAfter,
    busy,
    language,
    onTileClick,
    onToggleCheckbox,
    onRotateSingle,
    onOpenMenu,
    onDragStartPage,
    onDragOverPage,
    onDragEnd,
    onDropPage,
  }) => {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const [thumbUrl, setThumbUrl] = useState<string | null>(null);

    useEffect(() => {
      const el = hostRef.current;
      if (!el) return;
      let active = true;
      setThumbUrl(null);
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            obs.disconnect();
            renderPageThumbnail(pdfBytes, pageNumber, largePreview ? 210 : 135)
              .then((url) => {
                if (active) setThumbUrl(url);
              })
              .catch(() => {});
          }
        },
        { rootMargin: '220px' }
      );
      obs.observe(el);
      return () => {
        active = false;
        obs.disconnect();
      };
    }, [pdfBytes, revisionKey, pageNumber, largePreview]);

    const computeInsertAfter = (e: React.DragEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      if (largePreview) {
        return e.clientY - rect.top > rect.height / 2;
      }
      return e.clientX - rect.left > rect.width / 2;
    };

    return (
      <div
        ref={hostRef}
        role="button"
        tabIndex={0}
        draggable={!busy && totalPages > 1}
        onDragStart={(e) => {
          if (busy || totalPages <= 1) return;
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(pageNumber));
          onDragStartPage(pageNumber);
        }}
        onDragOver={(e) => {
          if (busy || totalPages <= 1) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          onDragOverPage(pageNumber, computeInsertAfter(e));
        }}
        onDrop={(e) => {
          if (busy || totalPages <= 1) return;
          e.preventDefault();
          onDropPage(pageNumber, computeInsertAfter(e));
        }}
        onDragEnd={onDragEnd}
        onClick={(e) => onTileClick(pageNumber, e)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggleCheckbox(pageNumber, e.shiftKey);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onOpenMenu(pageNumber, e.clientX, e.clientY);
        }}
        className={`group relative rounded-xl p-1.5 border text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
          isSelected
            ? 'border-[#2563EB] ring-2 ring-[#2563EB]/25 bg-[#2563EB]/10 dark:bg-[#2563EB]/15'
            : isActive
            ? 'border-[#06B6D4] bg-[#06B6D4]/8 dark:bg-[#06B6D4]/12 shadow-sm'
            : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#1B212D] hover:border-slate-300 dark:hover:border-slate-600'
        }`}
      >
        {/* Drag-and-Drop Insertion Indicator */}
        {isDropBefore && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute z-20 rounded-full bg-[#2563EB] shadow-[0_0_8px_rgba(37,99,235,0.75)] ${
              largePreview
                ? '-top-1.5 inset-x-1 h-1'
                : '-left-1.5 inset-y-1 w-1'
            }`}
          />
        )}
        {isDropAfter && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute z-20 rounded-full bg-[#2563EB] shadow-[0_0_8px_rgba(37,99,235,0.75)] ${
              largePreview
                ? '-bottom-1.5 inset-x-1 h-1'
                : '-right-1.5 inset-y-1 w-1'
            }`}
          />
        )}

        <div className="aspect-[3/4] rounded-lg bg-slate-100 dark:bg-slate-900 overflow-hidden relative flex items-center justify-center border border-slate-200/70 dark:border-slate-800">
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={language === 'bn' ? `পৃষ্ঠা ${pageNumber}` : `Page ${pageNumber}`}
              draggable={false}
              className="w-full h-full object-contain bg-white select-none"
            />
          ) : (
            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              {pageNumber}
            </span>
          )}

          {/* Multi-select Checkbox */}
          <button
            type="button"
            aria-label={
              language === 'bn' ? `পৃষ্ঠা ${pageNumber} নির্বাচন` : `Select page ${pageNumber}`
            }
            onClick={(e) => {
              e.stopPropagation();
              onToggleCheckbox(pageNumber, e.shiftKey);
            }}
            className={`absolute top-1 left-1 w-5 h-5 rounded-md flex items-center justify-center border transition-opacity ${
              isSelected
                ? 'opacity-100 bg-[#2563EB] border-[#2563EB] text-white shadow-sm'
                : selectionMode
                ? 'opacity-95 bg-white/95 dark:bg-slate-900/95 border-slate-300 dark:border-slate-600 text-slate-500'
                : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 bg-white/95 dark:bg-slate-900/95 border-slate-300 dark:border-slate-600 text-slate-500'
            }`}
          >
            {isSelected ? <Check className="w-3 h-3 stroke-[2.5]" /> : <Square className="w-3 h-3" />}
          </button>

          {/* Bookmark Ribbon */}
          {isBookmarked && (
            <span
              title={language === 'bn' ? 'বুকমার্ক করা' : 'Bookmarked'}
              className="absolute top-1 right-1 p-0.5 rounded bg-[#2563EB] text-white shadow-xs"
            >
              <Bookmark className="w-2.5 h-2.5 fill-current" />
            </span>
          )}

          {/* Hover Quick Action Overlay (Rotate + Context Menu) */}
          <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <button
              type="button"
              disabled={busy}
              title={language === 'bn' ? '৯০° ঘোরান' : 'Rotate 90° CW'}
              aria-label={language === 'bn' ? `পৃষ্ঠা ${pageNumber} ঘোরান` : `Rotate page ${pageNumber}`}
              onClick={(e) => {
                e.stopPropagation();
                onRotateSingle(pageNumber);
              }}
              className="w-6 h-6 rounded-md bg-slate-900/80 hover:bg-[#2563EB] text-white flex items-center justify-center shadow-sm backdrop-blur-xs disabled:opacity-40"
            >
              <RotateCw className="w-3 h-3" />
            </button>
            <button
              type="button"
              disabled={busy}
              title={language === 'bn' ? 'পৃষ্ঠার অপশন' : 'Page options'}
              aria-label={
                language === 'bn' ? `পৃষ্ঠা ${pageNumber} মেনু` : `Page ${pageNumber} options`
              }
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                onOpenMenu(pageNumber, rect.right, rect.bottom + 4);
              }}
              className="w-6 h-6 rounded-md bg-slate-900/80 hover:bg-[#2563EB] text-white flex items-center justify-center shadow-sm backdrop-blur-xs disabled:opacity-40"
            >
              <MoreVertical className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Footer Page Number + Subtle Drag Grip */}
        <div className="mt-1 px-0.5 flex items-center justify-between gap-1">
          {totalPages > 1 ? (
            <GripVertical className="w-3 h-3 text-slate-300 dark:text-slate-600 group-hover:text-slate-500 shrink-0" />
          ) : (
            <span className="w-3 shrink-0" />
          )}
          <span
            className={`text-[11px] font-mono tabular-nums font-semibold ${
              isActive
                ? 'text-[#0284C7] dark:text-cyan-400'
                : 'text-slate-700 dark:text-slate-200'
            }`}
          >
            {pageNumber}
          </span>
          <button
            type="button"
            aria-label={language === 'bn' ? 'অপশন' : 'Menu'}
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              onOpenMenu(pageNumber, rect.right, rect.bottom + 4);
            }}
            className="w-4 h-4 rounded flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <MoreVertical className="w-2.5 h-2.5" />
          </button>
        </div>
      </div>
    );
  }
);

export interface ViewerThumbnailPanelProps {
  pdfBytes: ArrayBuffer;
  revisionKey: string;
  pageCount: number;
  currentPage: number;
  bookmarks: number[];
  selectedPages: number[];
  selectionMode: boolean;
  thumbColumns: 1 | 2 | 3;
  busy: boolean;
  language: AppLanguage;
  compact?: boolean;
  onJumpToPage: (page: number) => void;
  onToggleSelectionMode: () => void;
  onTogglePageSelected: (page: number, shiftKey: boolean) => void;
  onSelectPreset: (preset: 'all' | 'none' | 'current' | 'odd' | 'even') => void;
  onChangeColumns: (cols: 1 | 2) => void;
  onOpenInsertModal: (
    mode: 'blank' | 'pdf' | 'image',
    anchorPage: number,
    position: 'before' | 'after'
  ) => void;
  onRotatePages: (pages: number[], angleDelta: 90 | -90 | 180) => void;
  onRequestDeletePages: (pages: number[]) => void;
  onOpenExtractModal: (pages: number[]) => void;
  onDuplicatePages: (pages: number[]) => void;
  onReorderDragDrop: (fromPage: number, toPage: number, insertAfter: boolean) => void;
  onMoveSinglePage: (fromPage: number, direction: 'up' | 'down') => void;
  onOpenMoveToModal: (pages: number[]) => void;
  onReversePages: () => void;
  onCropPage: (page: number) => void;
  onToggleBookmarkPage: (page: number) => void;
  onOpenBatesModal: () => void;
  onOpenSplitByMbModal: () => void;
  onOpenFullOrganizer: () => void;
}

export const ViewerThumbnailPanel: React.FC<ViewerThumbnailPanelProps> = ({
  pdfBytes,
  revisionKey,
  pageCount,
  currentPage,
  bookmarks,
  selectedPages,
  selectionMode,
  thumbColumns,
  busy,
  language,
  compact = false,
  onJumpToPage,
  onToggleSelectionMode,
  onTogglePageSelected,
  onSelectPreset,
  onChangeColumns,
  onOpenInsertModal,
  onRotatePages,
  onRequestDeletePages,
  onOpenExtractModal,
  onDuplicatePages,
  onReorderDragDrop,
  onMoveSinglePage,
  onOpenMoveToModal,
  onReversePages,
  onCropPage,
  onToggleBookmarkPage,
  onOpenBatesModal,
  onOpenSplitByMbModal,
  onOpenFullOrganizer,
}) => {
  const [openDropdown, setOpenDropdown] = useState<'select' | 'organize' | null>(null);
  const [contextMenu, setContextMenu] = useState<ThumbContextMenuState | null>(null);
  const [dragFromPage, setDragFromPage] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ page: number; insertAfter: boolean } | null>(null);

  const selectedSet = React.useMemo(() => new Set(selectedPages), [selectedPages]);
  const effectiveTargetPages = selectedPages.length > 0 ? selectedPages : [currentPage];

  useEffect(() => {
    if (!contextMenu && !openDropdown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setOpenDropdown(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [contextMenu, openDropdown]);

  const handleTileClick = React.useCallback(
    (pageNumber: number, e: React.MouseEvent<HTMLDivElement>) => {
      if (selectionMode || e.ctrlKey || e.metaKey || e.shiftKey) {
        onTogglePageSelected(pageNumber, e.shiftKey);
        return;
      }
      onJumpToPage(pageNumber);
    },
    [selectionMode, onTogglePageSelected, onJumpToPage]
  );

  const handleOpenMenu = React.useCallback((pageNumber: number, clientX: number, clientY: number) => {
    setOpenDropdown(null);
    const menuW = 232;
    const menuH = 490;
    const x = Math.max(8, Math.min(clientX, window.innerWidth - menuW - 8));
    const y = Math.max(8, Math.min(clientY, window.innerHeight - menuH - 8));
    setContextMenu({ pageNumber, x, y });
  }, []);

  const handleDragStartPage = React.useCallback((p: number) => {
    setDragFromPage(p);
    setContextMenu(null);
  }, []);

  const handleDragOverPage = React.useCallback((p: number, insertAfter: boolean) => {
    setDropTarget((prev) =>
      prev && prev.page === p && prev.insertAfter === insertAfter ? prev : { page: p, insertAfter }
    );
  }, []);

  const handleDragEnd = React.useCallback(() => {
    setDragFromPage(null);
    setDropTarget(null);
  }, []);

  const handleDropPage = React.useCallback(
    (targetPage: number, insertAfter: boolean) => {
      if (dragFromPage !== null && dragFromPage !== targetPage) {
        onReorderDragDrop(dragFromPage, targetPage, insertAfter);
      }
      setDragFromPage(null);
      setDropTarget(null);
    },
    [dragFromPage, onReorderDragDrop]
  );

  const ctxPage = contextMenu?.pageNumber ?? currentPage;
  const ctxPagesForBatch =
    contextMenu && selectedSet.has(contextMenu.pageNumber) && selectedPages.length > 1
      ? selectedPages
      : [ctxPage];

  const gridClass =
    thumbColumns === 3
      ? 'grid-cols-3 gap-2'
      : thumbColumns === 1
      ? 'grid-cols-1 gap-2.5'
      : 'grid-cols-2 gap-2';

  return (
    <div className="flex flex-col flex-1 min-h-0 relative">
      {/* Page Customization Toolbar */}
      <div className="px-2 py-2 border-b border-slate-200 dark:border-[#252D3B] bg-white/80 dark:bg-[#171C26] space-y-1.5 shrink-0">
        {/* Top Row: Selection Controls + Layout Switch */}
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={onToggleSelectionMode}
              title={language === 'bn' ? 'একাধিক পৃষ্ঠা নির্বাচন' : 'Toggle multi-select mode'}
              className={`h-7 px-2 rounded-md text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                selectionMode
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-slate-100 dark:bg-[#222938] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-[#2A3346]'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'সিলেক্ট' : 'Select'}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown((v) => (v === 'select' ? null : 'select'))}
                className="h-7 px-1.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-[#222938] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#2A3346] whitespace-nowrap shrink-0"
              >
                {language === 'bn' ? 'বাছাই ▾' : 'Pick ▾'}
              </button>
              {openDropdown === 'select' && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setOpenDropdown(null)}
                  />
                  <div className="absolute left-0 top-8 z-40 w-40 rounded-lg bg-white dark:bg-[#1E2430] border border-slate-200 dark:border-[#323B4D] shadow-xl py-1 text-[11.5px]">
                    {(
                      [
                        { id: 'all', label: language === 'bn' ? `সব পৃষ্ঠা (${pageCount})` : `All Pages (${pageCount})` },
                        { id: 'current', label: language === 'bn' ? `বর্তমান পৃষ্ঠা (${currentPage})` : `Current Page (${currentPage})` },
                        { id: 'odd', label: language === 'bn' ? 'বিজোড় পৃষ্ঠা (১, ৩...)' : 'Odd Pages (1, 3...)' },
                        { id: 'even', label: language === 'bn' ? 'জোড় পৃষ্ঠা (২, ৪...)' : 'Even Pages (2, 4...)' },
                        { id: 'none', label: language === 'bn' ? 'সিলেকশন বাতিল' : 'Clear Selection' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onSelectPreset(opt.id);
                          setOpenDropdown(null);
                        }}
                        className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <div className="relative">
              <button
                type="button"
                disabled={busy}
                onClick={() => setOpenDropdown((v) => (v === 'organize' ? null : 'organize'))}
                title={language === 'bn' ? 'আরও অর্গানাইজ টুলস' : 'More Organize Tools'}
                aria-label="More organize tools"
                className="h-7 px-1.5 rounded-md bg-slate-100 dark:bg-[#222938] hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-1 text-[11px] font-medium transition-colors disabled:opacity-40"
              >
                <Layers className="w-3 h-3" />
                <span>{language === 'bn' ? 'আরও ▾' : 'More ▾'}</span>
              </button>
              {openDropdown === 'organize' && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setOpenDropdown(null)} />
                  <div className="absolute right-0 top-8 z-40 w-48 rounded-lg bg-white dark:bg-[#1E2430] border border-slate-200 dark:border-[#323B4D] shadow-xl py-1 text-[11.5px]">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenDropdown(null);
                        onOpenInsertModal('image', effectiveTargetPages[effectiveTargetPages.length - 1], 'after');
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{language === 'bn' ? 'ছবি থেকে পৃষ্ঠা যোগ...' : 'Insert Image(s)...'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={pageCount <= 1}
                      onClick={() => {
                        setOpenDropdown(null);
                        onOpenMoveToModal(effectiveTargetPages);
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2 disabled:opacity-40"
                    >
                      <MoveRight className="w-3.5 h-3.5" />
                      <span>{language === 'bn' ? 'নির্দিষ্ট নম্বরে সরান...' : 'Move to Page #...'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenDropdown(null);
                        onRotatePages(effectiveTargetPages, -90);
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{language === 'bn' ? 'বামে ৯০° ঘোরান' : 'Rotate 90° CCW'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenDropdown(null);
                        onCropPage(effectiveTargetPages[0]);
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
                    >
                      <Crop className="w-3.5 h-3.5" />
                      <span>{language === 'bn' ? 'পৃষ্ঠা ক্রপ করুন...' : 'Crop Page...'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={pageCount <= 1}
                      onClick={() => {
                        setOpenDropdown(null);
                        onReversePages();
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2 disabled:opacity-40"
                    >
                      <ArrowUpDown className="w-3.5 h-3.5" />
                      <span>{language === 'bn' ? 'সব পৃষ্ঠা উল্টে সাজান' : 'Reverse Page Order'}</span>
                    </button>
                    <div className="my-1 border-t border-slate-200 dark:border-[#2C3546]" />
                    <button
                      type="button"
                      onClick={() => {
                        setOpenDropdown(null);
                        onOpenFullOrganizer();
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-[#2563EB] dark:text-cyan-400 font-semibold flex items-center gap-2"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>{language === 'bn' ? 'ফুল পেজ অর্গানাইজার' : 'Full Page Organizer'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>

            {!compact && (
              <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-[#222938] shrink-0">
                <button
                  type="button"
                  onClick={() => onChangeColumns(1)}
                  title={language === 'bn' ? 'বড় থাম্বনেইল' : 'Large 1-column thumbnails'}
                  aria-label="1 column thumbnails"
                  className={`w-6 h-6 rounded flex items-center justify-center ${
                    thumbColumns === 1
                      ? 'bg-white dark:bg-[#313B4F] text-[#2563EB] dark:text-cyan-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Rows3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onChangeColumns(2)}
                  title={language === 'bn' ? '২-কলাম গ্রিড' : 'Compact 2-column thumbnails'}
                  aria-label="2 column thumbnails"
                  className={`w-6 h-6 rounded flex items-center justify-center ${
                    thumbColumns === 2
                      ? 'bg-white dark:bg-[#313B4F] text-[#2563EB] dark:text-cyan-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* All 8 Organizer Control Tools: Blank Page | Insert PDF | Rotate | Duplicate | Extract | Bates Stamp | Split by MB | Delete */}
        <div className="grid grid-cols-4 gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              onOpenInsertModal('blank', effectiveTargetPages[effectiveTargetPages.length - 1], 'after')
            }
            title={language === 'bn' ? 'খালি পৃষ্ঠা যোগ করুন' : 'Blank Page'}
            className="h-7 px-1 rounded-md bg-slate-100 dark:bg-[#222938] hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 text-[10px] font-semibold transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <FilePlus2 className="w-3 h-3 shrink-0" />
            <span className="truncate">{language === 'bn' ? 'খালি' : 'Blank'}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              onOpenInsertModal('pdf', effectiveTargetPages[effectiveTargetPages.length - 1], 'after')
            }
            title={language === 'bn' ? 'অন্য পিডিএফ থেকে পেজ' : 'Insert PDF'}
            className="h-7 px-1 rounded-md bg-slate-100 dark:bg-[#222938] hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 text-[10px] font-semibold transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <ImagePlus className="w-3 h-3 shrink-0" />
            <span className="truncate">{language === 'bn' ? 'পিডিএফ' : 'Insert'}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => onRotatePages(effectiveTargetPages, 90)}
            title={
              selectedPages.length > 0
                ? language === 'bn'
                  ? `নির্বাচিত ${selectedPages.length}টি পৃষ্ঠা ঘোরান`
                  : `Rotate ${selectedPages.length} selected page(s) 90° CW`
                : language === 'bn'
                ? `পৃষ্ঠা ${currentPage} ঘোরান (৯০°)`
                : `Rotate page ${currentPage} 90° CW`
            }
            className="h-7 px-1 rounded-md bg-slate-100 dark:bg-[#222938] hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 text-[10px] font-semibold transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <RotateCw className="w-3 h-3 shrink-0" />
            <span className="truncate">{language === 'bn' ? 'ঘোরান' : 'Rotate'}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => onDuplicatePages(effectiveTargetPages)}
            title={language === 'bn' ? 'পৃষ্ঠা ডুপ্লিকেট করুন' : 'Duplicate'}
            className="h-7 px-1 rounded-md bg-slate-100 dark:bg-[#222938] hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 text-[10px] font-semibold transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <CopyPlus className="w-3 h-3 shrink-0" />
            <span className="truncate">{language === 'bn' ? 'কপি' : 'Dup'}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => onOpenExtractModal(effectiveTargetPages)}
            title={language === 'bn' ? 'পৃষ্ঠা এক্সট্র্যাক্ট করুন' : 'Extract'}
            className="h-7 px-1 rounded-md bg-slate-100 dark:bg-[#222938] hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 text-[10px] font-semibold transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <Scissors className="w-3 h-3 shrink-0" />
            <span className="truncate">{language === 'bn' ? 'আলাদা' : 'Extract'}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onOpenBatesModal}
            title={language === 'bn' ? 'বেটস নম্বর স্ট্যাম্প' : 'Bates Stamp'}
            className="h-7 px-1 rounded-md bg-slate-100 dark:bg-[#222938] hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 text-[10px] font-semibold transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <Hash className="w-3 h-3 shrink-0" />
            <span className="truncate">{language === 'bn' ? 'বেটস' : 'Bates'}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onOpenSplitByMbModal}
            title={language === 'bn' ? 'সাইজ অনুযায়ী ভাগ করুন' : 'Split by MB'}
            className="h-7 px-1 rounded-md bg-slate-100 dark:bg-[#222938] hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 text-[10px] font-semibold transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3 h-3 shrink-0" />
            <span className="truncate">{language === 'bn' ? 'স্প্লিট' : 'Split'}</span>
          </button>

          <button
            type="button"
            disabled={busy || pageCount <= 1}
            onClick={() => onRequestDeletePages(effectiveTargetPages)}
            title={
              pageCount <= 1
                ? language === 'bn'
                  ? 'একমাত্র পৃষ্ঠা মোছা যাবে না'
                  : 'Cannot delete the only page'
                : language === 'bn'
                ? 'পৃষ্ঠা মুছুন'
                : 'Delete'
            }
            className="h-7 px-1 rounded-md bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-600 hover:text-white text-rose-600 dark:text-rose-400 flex items-center justify-center gap-1 text-[10px] font-semibold transition-colors disabled:opacity-35 whitespace-nowrap"
          >
            <Trash2 className="w-3 h-3 shrink-0" />
            <span className="truncate">{language === 'bn' ? 'মুছুন' : 'Delete'}</span>
          </button>
        </div>

        {/* Selection Summary / Drag Hint */}
        {selectedPages.length > 0 ? (
          <div className="flex items-center justify-between gap-1 pt-0.5 text-[11px] text-[#2563EB] dark:text-cyan-400 font-medium">
            <span className="truncate font-mono tabular-nums">
              {language === 'bn'
                ? `${selectedPages.length}টি পৃষ্ঠা নির্বাচিত`
                : `${selectedPages.length} selected`}
            </span>
            <button
              type="button"
              onClick={() => onSelectPreset('none')}
              className="text-[10.5px] text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white underline shrink-0"
            >
              {language === 'bn' ? 'বাতিল' : 'Clear'}
            </button>
          </div>
        ) : (
          <p className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
            {language === 'bn'
              ? 'ডান-ক্লিক করলে সব কন্ট্রোল টুলস পাবেন · ড্র্যাগ করে সাজান'
              : 'Right-click thumbnail for Control Tools · Drag to reorder'}
          </p>
        )}
      </div>

      {/* Busy Overlay Strip */}
      {busy && (
        <div className="px-2.5 py-1.5 bg-[#2563EB]/10 border-b border-[#2563EB]/20 flex items-center gap-2 text-[11px] font-medium text-[#2563EB] dark:text-cyan-300 shrink-0">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span className="truncate">
            {language === 'bn' ? 'পৃষ্ঠা আপডেট হচ্ছে...' : 'Updating PDF pages...'}
          </span>
        </div>
      )}

      {/* Thumbnail Grid */}
      <div
        className="flex-1 overflow-y-auto p-2.5"
        onContextMenu={(e) => {
          e.preventDefault();
          handleOpenMenu(currentPage, e.clientX, e.clientY);
        }}
      >
        <div className={`grid ${gridClass}`}>
          {Array.from({ length: pageCount }, (_, i) => i + 1).map((pNum) => (
            <ThumbGridTile
              key={pNum}
              pdfBytes={pdfBytes}
              revisionKey={revisionKey}
              pageNumber={pNum}
              totalPages={pageCount}
              isActive={currentPage === pNum}
              isSelected={selectedSet.has(pNum)}
              selectionMode={selectionMode}
              isBookmarked={bookmarks.includes(pNum)}
              largePreview={thumbColumns === 1}
              isDropBefore={
                Boolean(dropTarget && dropTarget.page === pNum && !dropTarget.insertAfter && dragFromPage !== pNum)
              }
              isDropAfter={
                Boolean(dropTarget && dropTarget.page === pNum && dropTarget.insertAfter && dragFromPage !== pNum)
              }
              busy={busy}
              language={language}
              onTileClick={handleTileClick}
              onToggleCheckbox={onTogglePageSelected}
              onRotateSingle={(p) => onRotatePages([p], 90)}
              onOpenMenu={handleOpenMenu}
              onDragStartPage={handleDragStartPage}
              onDragOverPage={handleDragOverPage}
              onDragEnd={handleDragEnd}
              onDropPage={handleDropPage}
            />
          ))}
        </div>
      </div>

      {/* Thumbnail Right-Click / More Actions Menu */}
      {contextMenu && (
        <>
          <div
            className="fixed inset-0 z-[85]"
            onClick={() => setContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu(null);
            }}
          />
          <div
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="fixed z-[90] w-56 rounded-lg bg-white dark:bg-[#1E2430] border border-slate-300 dark:border-[#323B4D] shadow-2xl py-1 text-[12px]"
          >
            <div className="px-3 py-1 text-[10.5px] font-mono tabular-nums font-semibold text-slate-400 border-b border-slate-100 dark:border-[#2C3546]">
              {ctxPagesForBatch.length > 1
                ? language === 'bn'
                  ? `পৃষ্ঠা ${ctxPage} (${ctxPagesForBatch.length}টি নির্বাচিত)`
                  : `Page ${ctxPage} (${ctxPagesForBatch.length} selected)`
                : language === 'bn'
                ? `পৃষ্ঠা ${ctxPage} / ${pageCount}`
                : `Page ${ctxPage} of ${pageCount}`}
            </div>

            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                onOpenInsertModal('blank', ctxPage, 'after');
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'খালি পৃষ্ঠা (Blank Page)...' : 'Blank Page (After)...'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                onOpenInsertModal('blank', ctxPage, 'before');
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'আগে খালি পৃষ্ঠা যোগ' : 'Blank Page (Before)...'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                onOpenInsertModal('pdf', ctxPage, 'after');
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'পিডিএফ যুক্ত করুন (Insert PDF)...' : 'Insert PDF...'}</span>
            </button>

            <div className="my-1 border-t border-slate-200 dark:border-[#2C3546]" />

            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                onRotatePages(ctxPagesForBatch, 90);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'ঘোরান (Rotate 90° CW)' : 'Rotate 90° CW'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                onRotatePages(ctxPagesForBatch, -90);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'বামে ৯০° ঘোরান' : 'Rotate 90° CCW'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                onDuplicatePages(ctxPagesForBatch);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <CopyPlus className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'ডুপ্লিকেট (Duplicate)' : 'Duplicate'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                onOpenExtractModal(ctxPagesForBatch);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'এক্সট্র্যাক্ট (Extract)...' : 'Extract...'}</span>
            </button>

            <div className="my-1 border-t border-slate-200 dark:border-[#2C3546]" />

            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                onOpenBatesModal();
              }}
              className="group w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <Hash className="w-3.5 h-3.5 text-[#2563EB] group-hover:text-white" />
              <span>{language === 'bn' ? 'বেটস স্ট্যাম্প (Bates Stamp)...' : 'Bates Stamp...'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                onOpenSplitByMbModal();
              }}
              className="group w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#06B6D4] group-hover:text-white" />
              <span>{language === 'bn' ? 'সাইজ অনুযায়ী ভাগ (Split by MB)...' : 'Split by MB...'}</span>
            </button>

            <div className="my-1 border-t border-slate-200 dark:border-[#2C3546]" />

            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                onCropPage(ctxPage);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <Crop className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'এই পৃষ্ঠা ক্রপ করুন...' : 'Crop This Page...'}</span>
            </button>
            {pageCount > 1 && (
              <>
                <button
                  type="button"
                  disabled={ctxPage <= 1}
                  onClick={() => {
                    setContextMenu(null);
                    onMoveSinglePage(ctxPage, 'up');
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2 disabled:opacity-40"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'এক ধাপ উপরে নিন' : 'Move Up'}</span>
                </button>
                <button
                  type="button"
                  disabled={ctxPage >= pageCount}
                  onClick={() => {
                    setContextMenu(null);
                    onMoveSinglePage(ctxPage, 'down');
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2 disabled:opacity-40"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'এক ধাপ নিচে নিন' : 'Move Down'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    onOpenMoveToModal(ctxPagesForBatch);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
                >
                  <MoveRight className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'নির্দিষ্ট নম্বরে নিন...' : 'Move to Page #...'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                onToggleBookmarkPage(ctxPage);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#2563EB] hover:text-white text-slate-700 dark:text-slate-200 flex items-center gap-2"
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>
                {bookmarks.includes(ctxPage)
                  ? language === 'bn'
                    ? 'বুকমার্ক সরান'
                    : 'Remove Bookmark'
                  : language === 'bn'
                  ? 'বুকমার্ক যোগ করুন'
                  : 'Bookmark Page'}
              </span>
            </button>

            <div className="my-1 border-t border-slate-200 dark:border-[#2C3546]" />

            <button
              type="button"
              disabled={pageCount <= 1}
              onClick={() => {
                setContextMenu(null);
                onRequestDeletePages(ctxPagesForBatch);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-rose-600 hover:text-white text-rose-600 dark:text-rose-400 flex items-center gap-2 disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'মুছুন (Delete)' : 'Delete'}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};
