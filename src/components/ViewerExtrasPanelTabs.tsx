import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Layers,
  MessageSquarePlus,
  Send,
  Trash2,
} from 'lucide-react';
import type { AppLanguage } from '../types';
import type {
  PdfOcgLayerItem,
  UnifiedReviewCommentItem,
} from '../services/universalSecurityAndCompliance';

interface ViewerReviewPanelTabProps {
  items: UnifiedReviewCommentItem[];
  currentPage: number;
  language: AppLanguage;
  onJumpToPage: (page: number) => void;
  onAddNote: (text: string, pageNumber: number) => void;
  onUpdateStatus: (id: string, status: 'open' | 'accepted' | 'rejected' | 'resolved') => void;
  onAddReply: (id: string, replyText: string) => void;
  onDeleteOverlayNote: (id: string) => void;
}

export const ViewerReviewPanelTab: React.FC<ViewerReviewPanelTabProps> = ({
  items,
  currentPage,
  language,
  onJumpToPage,
  onAddNote,
  onUpdateStatus,
  onAddReply,
  onDeleteOverlayNote,
}) => {
  const isBn = language === 'bn';
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [newNoteText, setNewNoteText] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const visibleItems = items.filter((item) => {
    if (filter === 'open') return item.status === 'open' || item.status === 'accepted';
    if (filter === 'resolved') return item.status === 'resolved' || item.status === 'rejected';
    return true;
  });

  const handleSubmitNote = () => {
    const clean = newNoteText.trim();
    if (!clean) return;
    onAddNote(clean, currentPage);
    setNewNoteText('');
  };

  return (
    <div className="space-y-3 text-xs">
      {/* Filter tabs */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800">
        {(
          [
            { id: 'all', label: `${isBn ? 'সব' : 'All'} (${items.length})` },
            {
              id: 'open',
              label: `${isBn ? 'খোলা' : 'Open'} (${
                items.filter((i) => i.status === 'open' || i.status === 'accepted').length
              })`,
            },
            {
              id: 'resolved',
              label: `${isBn ? 'সমাধান' : 'Done'} (${
                items.filter((i) => i.status === 'resolved' || i.status === 'rejected').length
              })`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[30px] rounded-md font-semibold text-[11px] transition-colors ${
              filter === tab.id
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Quick Add Note at Current Page */}
      <div className="space-y-1.5 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div className="flex gap-1.5">
          <input
            type="text"
            value={newNoteText}
            onChange={(e) => setNewNoteText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSubmitNote();
            }}
            placeholder={isBn ? `পৃষ্ঠা ${currentPage}-এ রিভিউ নোট লিখুন...` : `Add review note on page ${currentPage}...`}
            className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#2563EB]"
          />
          <button
            type="button"
            disabled={!newNoteText.trim()}
            onClick={handleSubmitNote}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#2563EB] text-white font-semibold flex items-center gap-1 disabled:opacity-40"
            title={isBn ? 'নোট যোগ করুন' : 'Add Note'}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Comment list */}
      {visibleItems.length === 0 ? (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 py-4 text-center">
          {isBn
            ? 'কোনো রিভিউ মন্তব্য বা অ্যানোটেশন নেই।'
            : 'No review comments or annotations match this filter.'}
        </p>
      ) : (
        <div className="space-y-2.5">
          {visibleItems.map((item) => {
            const draft = replyDrafts[item.id] || '';
            return (
              <div
                key={item.id}
                className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onJumpToPage(item.pageNumber)}
                    className="font-mono-nums text-[11px] font-bold text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                  >
                    Page {item.pageNumber} · {item.kind}
                  </button>
                  <div className="flex items-center gap-1.5">
                    {item.source === 'overlay' ? (
                      <select
                        value={item.status}
                        onChange={(e) =>
                          onUpdateStatus(
                            item.id,
                            e.target.value as 'open' | 'accepted' | 'rejected' | 'resolved'
                          )
                        }
                        className="text-[10px] font-semibold rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] px-1.5 py-0.5 text-slate-700 dark:text-slate-200"
                      >
                        <option value="open">Open</option>
                        <option value="accepted">Accepted</option>
                        <option value="rejected">Rejected</option>
                        <option value="resolved">Resolved</option>
                      </select>
                    ) : (
                      <span className="text-[10px] font-medium text-slate-500">PDF</span>
                    )}
                    {item.source === 'overlay' && (
                      <button
                        type="button"
                        onClick={() => onDeleteOverlayNote(item.id)}
                        className="p-0.5 text-slate-400 hover:text-rose-500"
                        title="Delete"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-[11px] text-slate-800 dark:text-slate-200 leading-snug break-words">
                  {item.text}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {item.author}
                  {item.createdAtLabel ? ` · ${item.createdAtLabel}` : ''}
                </p>

                {item.replies.length > 0 && (
                  <div className="pl-2.5 border-l border-slate-200 dark:border-slate-700 space-y-1">
                    {item.replies.map((r) => (
                      <div key={r.id} className="text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          {r.author}:{' '}
                        </span>
                        {r.text}
                      </div>
                    ))}
                  </div>
                )}

                {item.source === 'overlay' && (
                  <div className="flex items-center gap-1 pt-1">
                    <input
                      type="text"
                      value={draft}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && draft.trim()) {
                          onAddReply(item.id, draft.trim());
                          setReplyDrafts((prev) => ({ ...prev, [item.id]: '' }));
                        }
                      }}
                      placeholder={isBn ? 'উত্তর লিখুন...' : 'Reply...'}
                      className="flex-1 min-h-[28px] px-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#2563EB]"
                    />
                    <button
                      type="button"
                      disabled={!draft.trim()}
                      onClick={() => {
                        if (!draft.trim()) return;
                        onAddReply(item.id, draft.trim());
                        setReplyDrafts((prev) => ({ ...prev, [item.id]: '' }));
                      }}
                      className="p-1.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40"
                    >
                      <Send className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface ViewerLayersPanelTabProps {
  layers: PdfOcgLayerItem[];
  hiddenLayerIds: string[];
  language: AppLanguage;
  onToggleLayer: (layerId: string) => void;
  onShowAllLayers: () => void;
}

export const ViewerLayersPanelTab: React.FC<ViewerLayersPanelTabProps> = ({
  layers,
  hiddenLayerIds,
  language,
  onToggleLayer,
  onShowAllLayers,
}) => {
  const isBn = language === 'bn';
  const hiddenSet = new Set(hiddenLayerIds);

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-[#2563EB]" />
          <span>{isBn ? 'CAD / PDF লেয়ার (OCG)' : 'CAD / PDF Layers (OCG)'}</span>
        </span>
        {hiddenLayerIds.length > 0 && (
          <button
            type="button"
            onClick={onShowAllLayers}
            className="text-[11px] font-semibold text-[#2563EB] hover:underline flex items-center gap-1"
          >
            <CheckCircle2 className="w-3 h-3" />
            <span>{isBn ? 'সব দেখান' : 'Show All'}</span>
          </button>
        )}
      </div>

      {layers.length === 0 ? (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 py-4 text-center leading-relaxed">
          {isBn
            ? 'এই PDF ডকুমেন্টে কোনো CAD / Optional Content লেয়ার পাওয়া যায়নি।'
            : 'No CAD / Optional Content Groups (OCG layers) embedded in this PDF.'}
        </p>
      ) : (
        <div className="space-y-1.5">
          {layers.map((layer) => {
            const visible = !hiddenSet.has(layer.id);
            return (
              <button
                key={layer.id}
                type="button"
                onClick={() => onToggleLayer(layer.id)}
                className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-left hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              >
                <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                  {layer.name}
                </span>
                {visible ? (
                  <Eye className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
