import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Calendar,
  Circle,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  FolderKanban,
  GripVertical,
  Highlighter,
  Image as ImageIcon,
  Layers,
  Lock,
  MessageSquare,
  Pen,
  PenTool,
  Square,
  Strikethrough,
  Trash2,
  Type as TypeIcon,
  Underline,
  Ungroup,
  Unlock,
  X,
} from 'lucide-react';
import type {
  AddedImageOverlay,
  AddedTextBox,
  AnnotationOverlay,
  AppLanguage,
} from '../types';
import { getT } from '../i18n/translations';

export interface SelectedElementRef {
  kind: 'image' | 'textBox' | 'annotation';
  id: string;
}

export type UnifiedOverlayItem =
  | { kind: 'textBox'; id: string; z: number; order: number; behind: boolean; item: AddedTextBox }
  | { kind: 'image'; id: string; z: number; order: number; behind: boolean; item: AddedImageOverlay }
  | { kind: 'annotation'; id: string; z: number; order: number; behind: boolean; item: AnnotationOverlay };

interface EditorLayerPanelProps {
  open: boolean;
  language: AppLanguage;
  pageNumber: number;
  frontItems: UnifiedOverlayItem[]; // bottom-to-top stacking order
  behindItems: UnifiedOverlayItem[]; // bottom-to-top stacking order
  selectedElements: SelectedElementRef[];
  onClose: () => void;
  onSelectLayer: (ref: SelectedElementRef, additive: boolean) => void;
  onToggleVisibility: (ref: SelectedElementRef) => void;
  onToggleLock: (ref: SelectedElementRef) => void;
  onDeleteLayer: (ref: SelectedElementRef) => void;
  onReorderLayers: (
    frontBottomToTop: SelectedElementRef[],
    behindBottomToTop: SelectedElementRef[]
  ) => void;
  onGroupSelected: () => void;
  onUngroupSelected: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  dockSide?: 'left' | 'right';
}

function getLayerKey(kind: SelectedElementRef['kind'], id: string): string {
  return `${kind}:${id}`;
}

function getLayerSummary(
  entry: UnifiedOverlayItem,
  language: AppLanguage
): { title: string; subtitle: string; colorDot?: string } {
  if (entry.kind === 'textBox') {
    const tb = entry.item;
    const raw = (tb.layerName || tb.text || '').replace(/\s+/g, ' ').trim();
    return {
      title: raw ? (raw.length > 26 ? `${raw.slice(0, 26)}…` : raw) : (language === 'bn' ? 'টেক্সট বক্স' : 'Text Box'),
      subtitle: `${Math.round(tb.fontSize)}pt`,
      colorDot: tb.color,
    };
  }
  if (entry.kind === 'image') {
    const im = entry.item;
    return {
      title: im.layerName || (language === 'bn' ? 'সংযুক্ত ছবি' : 'Image'),
      subtitle: `${Math.round(im.width)}×${Math.round(im.height)}pt`,
    };
  }
  const an = entry.item;
  switch (an.kind) {
    case 'sticky': {
      const txt = (an.layerName || an.comment || '').replace(/\s+/g, ' ').trim();
      return {
        title: txt ? (txt.length > 24 ? `${txt.slice(0, 24)}…` : txt) : (language === 'bn' ? 'নোট' : 'Sticky Note'),
        subtitle: language === 'bn' ? 'স্টিকি নোট' : 'Note',
        colorDot: an.fillColor || an.color,
      };
    }
    case 'stamp':
      return {
        title: an.layerName || an.comment || (language === 'bn' ? 'স্ট্যাম্প' : 'Stamp'),
        subtitle: language === 'bn' ? 'স্ট্যাম্প' : 'Stamp',
        colorDot: an.color,
      };
    case 'signature':
      return {
        title: an.layerName || an.signerName || (language === 'bn' ? 'স্বাক্ষর' : 'Signature'),
        subtitle: an.dateStr || (language === 'bn' ? 'স্বাক্ষর' : 'Signature'),
      };
    case 'highlight':
      return {
        title: an.layerName || (language === 'bn' ? 'হাইলাইট' : 'Highlight'),
        subtitle: `${Math.round(Math.abs(an.width))}×${Math.round(Math.abs(an.height))}`,
        colorDot: an.color,
      };
    case 'underline':
      return {
        title: an.layerName || (language === 'bn' ? 'আন্ডারলাইন' : 'Underline'),
        subtitle: `${Math.round(Math.abs(an.width))}pt`,
        colorDot: an.color,
      };
    case 'strikethrough':
      return {
        title: an.layerName || (language === 'bn' ? 'স্ট্রাইকথ্রু' : 'Strikethrough'),
        subtitle: `${Math.round(Math.abs(an.width))}pt`,
        colorDot: an.color,
      };
    case 'freehand':
      return {
        title: an.layerName || (language === 'bn' ? 'হাতে আঁকা কালি' : 'Freehand Ink'),
        subtitle: `${an.points?.length || 0} pts`,
        colorDot: an.color,
      };
    case 'rect':
      return {
        title: an.layerName || (language === 'bn' ? 'আয়তক্ষেত্র' : 'Rectangle'),
        subtitle: `${Math.round(Math.abs(an.width))}×${Math.round(Math.abs(an.height))}`,
        colorDot: an.color,
      };
    case 'circle':
      return {
        title: an.layerName || (language === 'bn' ? 'বৃত্ত' : 'Circle / Oval'),
        subtitle: `${Math.round(Math.abs(an.width))}×${Math.round(Math.abs(an.height))}`,
        colorDot: an.color,
      };
    case 'arrow':
      return {
        title: an.layerName || (language === 'bn' ? 'তীর চিহ্ন' : 'Arrow / Line'),
        subtitle: `${Math.round(Math.hypot(an.width, an.height))}pt`,
        colorDot: an.color,
      };
    case 'whiteout':
      return {
        title: an.layerName || (language === 'bn' ? 'হোয়াইটআউট' : 'Whiteout Mask'),
        subtitle: `${Math.round(Math.abs(an.width))}×${Math.round(Math.abs(an.height))}`,
        colorDot: an.fillColor || an.color || '#FFFFFF',
      };
    case 'redact':
      return {
        title: an.layerName || (language === 'bn' ? 'স্থায়ী গোপন (Redact)' : 'Permanent Redact'),
        subtitle: `${Math.round(Math.abs(an.width))}×${Math.round(Math.abs(an.height))}`,
        colorDot: '#0F172A',
      };
    default:
      return {
        title: language === 'bn' ? 'অ্যানোটেশন' : 'Annotation',
        subtitle: an.kind,
        colorDot: an.color,
      };
  }
}

function renderLayerIcon(entry: UnifiedOverlayItem) {
  if (entry.kind === 'textBox') {
    return (
      <div
        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center shrink-0"
        style={{ color: entry.item.color }}
      >
        <TypeIcon className="w-4 h-4" />
      </div>
    );
  }
  if (entry.kind === 'image') {
    return (
      <div className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
        {entry.item.dataUrl ? (
          <img
            src={entry.item.dataUrl}
            alt=""
            className="w-full h-full object-cover pointer-events-none"
          />
        ) : (
          <ImageIcon className="w-4 h-4 text-slate-500" />
        )}
      </div>
    );
  }
  const an = entry.item;
  if (an.kind === 'signature' && an.signatureDataUrl) {
    return (
      <div className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white overflow-hidden flex items-center justify-center p-0.5 shrink-0">
        <img src={an.signatureDataUrl} alt="" className="max-w-full max-h-full object-contain pointer-events-none" />
      </div>
    );
  }
  let Icon = Pen;
  if (an.kind === 'sticky') Icon = MessageSquare;
  else if (an.kind === 'stamp') Icon = Calendar;
  else if (an.kind === 'signature') Icon = PenTool;
  else if (an.kind === 'highlight') Icon = Highlighter;
  else if (an.kind === 'underline') Icon = Underline;
  else if (an.kind === 'strikethrough') Icon = Strikethrough;
  else if (an.kind === 'rect') Icon = Square;
  else if (an.kind === 'circle') Icon = Circle;
  else if (an.kind === 'arrow') Icon = ArrowUpRight;
  else if (an.kind === 'whiteout') Icon = Eraser;
  else if (an.kind === 'redact') Icon = EyeOff;

  return (
    <div
      className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center shrink-0"
      style={{
        backgroundColor:
          an.kind === 'sticky'
            ? an.fillColor || '#FEF3C7'
            : an.kind === 'redact'
              ? '#0F172A'
              : undefined,
        color:
          an.kind === 'whiteout'
            ? '#64748B'
            : an.kind === 'redact'
              ? '#F87171'
              : an.color,
      }}
    >
      <Icon className="w-4 h-4" />
    </div>
  );
}

export const EditorLayerPanel: React.FC<EditorLayerPanelProps> = ({
  open,
  language,
  pageNumber,
  frontItems,
  behindItems,
  selectedElements,
  onClose,
  onSelectLayer,
  onToggleVisibility,
  onToggleLock,
  onDeleteLayer,
  onReorderLayers,
  onGroupSelected,
  onUngroupSelected,
  onDuplicateSelected,
  onDeleteSelected,
  dockSide = 'right',
}) => {
  const t = getT(language);

  // Visual stacking order: top-most item at index 0
  const frontTopDown = useMemo(() => [...frontItems].reverse(), [frontItems]);
  const behindTopDown = useMemo(() => [...behindItems].reverse(), [behindItems]);
  const totalCount = frontTopDown.length + behindTopDown.length;

  const selectedSet = useMemo(
    () => new Set(selectedElements.map((s) => getLayerKey(s.kind, s.id))),
    [selectedElements]
  );

  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const sectionRefs = useRef<{ front: HTMLDivElement | null; behind: HTMLDivElement | null }>({
    front: null,
    behind: null,
  });

  const [dragState, setDragState] = useState<{
    sourceKey: string;
    sourceKind: SelectedElementRef['kind'];
    sourceId: string;
    targetSection: 'front' | 'behind';
    targetIndexInSection: number; // insertion index inside top-down list
  } | null>(null);

  const dragStateRef = useRef(dragState);
  dragStateRef.current = dragState;

  const selectedEntries = useMemo(() => {
    const all = [...frontTopDown, ...behindTopDown];
    return all.filter((e) => selectedSet.has(getLayerKey(e.kind, e.id)));
  }, [frontTopDown, behindTopDown, selectedSet]);

  const unlockedSelectedCount = selectedEntries.filter((e) => !e.item.locked).length;
  const anySelectedGrouped = selectedEntries.some((e) => Boolean(e.item.groupId));
  const distinctSelectedGroups = new Set(
    selectedEntries.map((e) => e.item.groupId).filter(Boolean)
  );
  const canGroup =
    unlockedSelectedCount >= 2 &&
    (distinctSelectedGroups.size !== 1 ||
      selectedEntries.some((e) => !e.item.groupId));

  if (!open) return null;

  const computeDropTarget = (clientY: number, sourceKey: string): {
    section: 'front' | 'behind';
    indexInSection: number;
  } => {
    const behindHeaderRect = sectionRefs.current.behind?.getBoundingClientRect();
    const frontListWithoutSrc = frontTopDown.filter(
      (e) => getLayerKey(e.kind, e.id) !== sourceKey
    );
    const behindListWithoutSrc = behindTopDown.filter(
      (e) => getLayerKey(e.kind, e.id) !== sourceKey
    );

    const targetSection: 'front' | 'behind' =
      behindHeaderRect && clientY >= behindHeaderRect.top ? 'behind' : 'front';
    const targetList = targetSection === 'front' ? frontListWithoutSrc : behindListWithoutSrc;

    let insertIdx = targetList.length;
    for (let i = 0; i < targetList.length; i++) {
      const k = getLayerKey(targetList[i].kind, targetList[i].id);
      const el = rowRefs.current.get(k);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      if (clientY < midY) {
        insertIdx = i;
        break;
      }
    }
    return { section: targetSection, indexInSection: insertIdx };
  };

  const commitDragOrder = (
    sourceKind: SelectedElementRef['kind'],
    sourceId: string,
    targetSection: 'front' | 'behind',
    targetIndexInSection: number
  ) => {
    const sourceKey = getLayerKey(sourceKind, sourceId);
    const nextFrontTopDown: SelectedElementRef[] = frontTopDown
      .filter((e) => getLayerKey(e.kind, e.id) !== sourceKey)
      .map((e) => ({ kind: e.kind, id: e.id }));
    const nextBehindTopDown: SelectedElementRef[] = behindTopDown
      .filter((e) => getLayerKey(e.kind, e.id) !== sourceKey)
      .map((e) => ({ kind: e.kind, id: e.id }));

    const ref: SelectedElementRef = { kind: sourceKind, id: sourceId };
    if (targetSection === 'front') {
      const clamped = Math.max(0, Math.min(nextFrontTopDown.length, targetIndexInSection));
      nextFrontTopDown.splice(clamped, 0, ref);
    } else {
      const clamped = Math.max(0, Math.min(nextBehindTopDown.length, targetIndexInSection));
      nextBehindTopDown.splice(clamped, 0, ref);
    }

    onReorderLayers([...nextFrontTopDown].reverse(), [...nextBehindTopDown].reverse());
  };

  const moveStepInSection = (
    entry: UnifiedOverlayItem,
    direction: 'up' | 'down'
  ) => {
    const section = entry.behind ? 'behind' : 'front';
    const listTopDown = section === 'front' ? frontTopDown : behindTopDown;
    const idx = listTopDown.findIndex((e) => e.kind === entry.kind && e.id === entry.id);
    if (idx === -1) return;

    const frontRefs = frontTopDown.map((e) => ({ kind: e.kind, id: e.id }));
    const behindRefs = behindTopDown.map((e) => ({ kind: e.kind, id: e.id }));

    if (section === 'front') {
      if (direction === 'up' && idx > 0) {
        const tmp = frontRefs[idx - 1];
        frontRefs[idx - 1] = frontRefs[idx];
        frontRefs[idx] = tmp;
      } else if (direction === 'down' && idx < frontRefs.length - 1) {
        const tmp = frontRefs[idx + 1];
        frontRefs[idx + 1] = frontRefs[idx];
        frontRefs[idx] = tmp;
      } else if (direction === 'down' && idx === frontRefs.length - 1) {
        // Move to top of Behind PDF section
        const [moved] = frontRefs.splice(idx, 1);
        behindRefs.unshift(moved);
      } else {
        return;
      }
    } else {
      if (direction === 'up' && idx > 0) {
        const tmp = behindRefs[idx - 1];
        behindRefs[idx - 1] = behindRefs[idx];
        behindRefs[idx] = tmp;
      } else if (direction === 'up' && idx === 0) {
        // Move to bottom of Above PDF section
        const [moved] = behindRefs.splice(0, 1);
        frontRefs.push(moved);
      } else if (direction === 'down' && idx < behindRefs.length - 1) {
        const tmp = behindRefs[idx + 1];
        behindRefs[idx + 1] = behindRefs[idx];
        behindRefs[idx] = tmp;
      } else {
        return;
      }
    }

    onReorderLayers([...frontRefs].reverse(), [...behindRefs].reverse());
  };

  const handleGripPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    entry: UnifiedOverlayItem
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const key = getLayerKey(entry.kind, entry.id);
    const el = e.currentTarget;
    try {
      el.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer errors
    }

    const initSection: 'front' | 'behind' = entry.behind ? 'behind' : 'front';
    const listTopDown = initSection === 'front' ? frontTopDown : behindTopDown;
    const initIdx = Math.max(
      0,
      listTopDown.findIndex((x) => x.kind === entry.kind && x.id === entry.id)
    );

    const nextDrag = {
      sourceKey: key,
      sourceKind: entry.kind,
      sourceId: entry.id,
      targetSection: initSection,
      targetIndexInSection: initIdx,
    };
    dragStateRef.current = nextDrag;
    setDragState(nextDrag);
  };

  const handleGripPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const cur = dragStateRef.current;
    if (!cur) return;
    e.preventDefault();
    const drop = computeDropTarget(e.clientY, cur.sourceKey);
    if (
      drop.section !== cur.targetSection ||
      drop.indexInSection !== cur.targetIndexInSection
    ) {
      const updated = {
        ...cur,
        targetSection: drop.section,
        targetIndexInSection: drop.indexInSection,
      };
      dragStateRef.current = updated;
      setDragState(updated);
    }
  };

  const handleGripPointerUp = () => {
    const cur = dragStateRef.current;
    if (!cur) return;
    dragStateRef.current = null;
    setDragState(null);
    commitDragOrder(
      cur.sourceKind,
      cur.sourceId,
      cur.targetSection,
      cur.targetIndexInSection
    );
  };

  const handleGripPointerCancel = () => {
    dragStateRef.current = null;
    setDragState(null);
  };

  const renderSection = (
    section: 'front' | 'behind',
    title: string,
    itemsTopDown: UnifiedOverlayItem[]
  ) => {
    const draggingHere = dragState && dragState.targetSection === section;
    const filteredCount = dragState
      ? itemsTopDown.filter((e) => getLayerKey(e.kind, e.id) !== dragState.sourceKey).length
      : itemsTopDown.length;

    let visibleSlotIdx = 0;

    return (
      <div
        ref={(el) => {
          sectionRefs.current[section] = el;
        }}
        className="space-y-1.5"
      >
        <div className="flex items-center justify-between px-1 pt-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {title}
          </span>
          <span className="text-[11px] font-mono-nums font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            {itemsTopDown.length}
          </span>
        </div>

        {itemsTopDown.length === 0 ? (
          <div
            className={`rounded-xl border border-dashed px-3 py-3 text-center text-[11px] transition-colors ${
              draggingHere
                ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] font-semibold'
                : 'border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500'
            }`}
          >
            {section === 'behind'
              ? (language === 'bn' ? 'পেছনের লেয়ারে আনতে এখানে ড্রপ করুন' : 'Drop here to place behind PDF text')
              : (language === 'bn' ? 'উপরের লেয়ারে আনতে এখানে ড্রপ করুন' : 'Drop here to place above PDF')}
          </div>
        ) : (
          <div className="space-y-1">
            {itemsTopDown.map((entry) => {
              const key = getLayerKey(entry.kind, entry.id);
              const isDraggedSource = dragState?.sourceKey === key;
              const currentSlotIndex = isDraggedSource ? -1 : visibleSlotIdx++;
              const showDropLineBefore =
                Boolean(draggingHere) &&
                !isDraggedSource &&
                dragState!.targetIndexInSection === currentSlotIndex;

              const isSel = selectedSet.has(key);
              const isHidden = entry.item.visible === false;
              const isLocked = Boolean(entry.item.locked);
              const isGrouped = Boolean(entry.item.groupId);
              const summary = getLayerSummary(entry, language);

              return (
                <React.Fragment key={key}>
                  {showDropLineBefore && (
                    <div className="h-1 rounded-full bg-[#2563EB] mx-1 shadow-sm" />
                  )}
                  <div
                    ref={(el) => {
                      if (el) rowRefs.current.set(key, el);
                      else rowRefs.current.delete(key);
                    }}
                    onClick={(e) => {
                      onSelectLayer(
                        { kind: entry.kind, id: entry.id },
                        e.shiftKey || e.ctrlKey || e.metaKey
                      );
                    }}
                    className={`flex items-center gap-1.5 p-1.5 rounded-xl border transition-colors cursor-pointer ${
                      isDraggedSource
                        ? 'opacity-45 border-[#2563EB] bg-[#2563EB]/10'
                        : isSel
                        ? 'border-[#2563EB] bg-[#2563EB]/10 dark:bg-[#2563EB]/15'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                    } ${isHidden ? 'opacity-60' : ''}`}
                  >
                    {/* Touch-friendly drag grip handle */}
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={t.editor.dragToReorder}
                      title={t.editor.dragToReorder}
                      style={{ touchAction: 'none' }}
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => handleGripPointerDown(e, entry)}
                      onPointerMove={handleGripPointerMove}
                      onPointerUp={handleGripPointerUp}
                      onPointerCancel={handleGripPointerCancel}
                      className="min-w-[34px] min-h-[40px] rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-grab active:cursor-grabbing shrink-0"
                    >
                      <GripVertical className="w-4 h-4" />
                    </div>

                    {renderLayerIcon(entry)}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {summary.colorDot && (
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-slate-300 dark:border-slate-600 shrink-0"
                            style={{ backgroundColor: summary.colorDot }}
                          />
                        )}
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {summary.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        <span className="text-[10px] font-mono-nums text-slate-400 dark:text-slate-500">
                          {summary.subtitle}
                        </span>
                        {isGrouped && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300">
                            {t.editor.groupedBadge}
                          </span>
                        )}
                        {isLocked && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300">
                            {t.editor.layerLockedBadge}
                          </span>
                        )}
                        {isHidden && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {t.editor.layerHidden}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Quick Z-order & Hide / Lock / Delete controls */}
                    <div
                      className="flex items-center gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => moveStepInSection(entry, 'up')}
                        title={t.editor.bringForward}
                        aria-label={t.editor.bringForward}
                        className="w-8 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-[#2563EB] hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveStepInSection(entry, 'down')}
                        title={t.editor.sendBackward}
                        aria-label={t.editor.sendBackward}
                        className="w-8 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-[#2563EB] hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleVisibility({ kind: entry.kind, id: entry.id })}
                        title={isHidden ? t.editor.showLayer : t.editor.hideLayer}
                        aria-label={isHidden ? t.editor.showLayer : t.editor.hideLayer}
                        className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                          isHidden
                            ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {isHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleLock({ kind: entry.kind, id: entry.id })}
                        title={isLocked ? t.editor.unlockLayer : t.editor.lockLayer}
                        aria-label={isLocked ? t.editor.unlockLayer : t.editor.lockLayer}
                        className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                          isLocked
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {isLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteLayer({ kind: entry.kind, id: entry.id })}
                        title={t.editor.deleteLayer}
                        aria-label={t.editor.deleteLayer}
                        className="w-8 h-9 rounded-lg flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </React.Fragment>
              );
            })}
            {Boolean(draggingHere) && dragState!.targetIndexInSection >= filteredCount && (
              <div className="h-1 rounded-full bg-[#2563EB] mx-1 shadow-sm" />
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex ${
        dockSide === 'left' ? 'justify-start' : 'justify-end'
      } bg-black/35 backdrop-blur-[1px]`}
    >
      {dockSide === 'right' && <div className="flex-1" onClick={onClose} aria-hidden="true" />}
      <aside
        role="dialog"
        aria-label={t.editor.layersPanel}
        className={`w-full max-w-[360px] h-full bg-white dark:bg-slate-900 ${
          dockSide === 'left' ? 'border-r' : 'border-l'
        } border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#2563EB]/10 text-[#2563EB] flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#142B4A] dark:text-white truncate">
                {t.editor.layersPanel}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {t.viewer.page} {pageNumber} · {totalCount} {t.editor.layersBtn}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close layers panel"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Batch Group / Ungroup / Actions Bar when items are selected */}
        {selectedEntries.length > 0 && (
          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 flex-wrap shrink-0">
            <span className="text-[11px] font-bold text-[#2563EB] px-1.5">
              {selectedEntries.length} {t.editor.selectedCount}
            </span>
            {canGroup && (
              <button
                type="button"
                onClick={onGroupSelected}
                className="min-h-[36px] px-2.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold flex items-center gap-1"
              >
                <FolderKanban className="w-3.5 h-3.5" />
                {t.editor.groupElements}
              </button>
            )}
            {anySelectedGrouped && (
              <button
                type="button"
                onClick={onUngroupSelected}
                className="min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 text-slate-700 dark:text-slate-200"
              >
                <Ungroup className="w-3.5 h-3.5" />
                {t.editor.ungroupElements}
              </button>
            )}
            <button
              type="button"
              onClick={onDuplicateSelected}
              title={t.editor.duplicate}
              className="min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 text-slate-700 dark:text-slate-200"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onDeleteSelected}
              title={t.editor.deleteLayer}
              className="min-h-[36px] px-2.5 rounded-lg bg-rose-500 text-white text-xs font-semibold flex items-center gap-1 ml-auto"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Layer Stack Body */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {totalCount === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center space-y-2 my-6">
              <Layers className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {t.editor.noLayersYet}
              </p>
            </div>
          ) : (
            <>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 px-1">
                {t.editor.dragToReorder} · {t.editor.layerOrderLabel}
              </p>
              {renderSection('front', t.editor.abovePdfSection, frontTopDown)}
              {renderSection('behind', t.editor.belowPdfSection, behindTopDown)}
            </>
          )}
        </div>
      </aside>
      {dockSide === 'left' && <div className="flex-1" onClick={onClose} aria-hidden="true" />}
    </div>
  );
};
