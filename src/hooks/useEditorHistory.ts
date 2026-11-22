import { useCallback, useRef, useState } from 'react';
import type { PdfEditorState } from '../types';
import { cloneEditorState } from '../services/storageService';

export const MAX_EDITOR_HISTORY = 60;

export interface EditorHistoryEntry {
  snapshot: PdfEditorState;
  label: string;
}

interface EditorHistoryBucket {
  present: PdfEditorState;
  past: EditorHistoryEntry[];
  future: EditorHistoryEntry[];
}

export function createEmptyEditorState(): PdfEditorState {
  return {
    replacements: [],
    addedTexts: [],
    addedImages: [],
    annotations: [],
  };
}

function safeCloneState(s: PdfEditorState): PdfEditorState {
  return cloneEditorState(s) || createEmptyEditorState();
}

function areEditorStatesEqual(a: PdfEditorState, b: PdfEditorState): boolean {
  if (a === b) return true;
  if (
    a.replacements === b.replacements &&
    a.addedTexts === b.addedTexts &&
    a.addedImages === b.addedImages &&
    a.annotations === b.annotations
  ) {
    return true;
  }
  if (
    a.replacements.length !== b.replacements.length ||
    a.addedTexts.length !== b.addedTexts.length ||
    a.addedImages.length !== b.addedImages.length ||
    a.annotations.length !== b.annotations.length
  ) {
    return false;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export function useEditorHistory(initialState: PdfEditorState) {
  const clonedInit = safeCloneState(initialState);
  const [bucket, setBucket] = useState<EditorHistoryBucket>(() => ({
    present: clonedInit,
    past: [],
    future: [],
  }));

  const bucketRef = useRef<EditorHistoryBucket>(bucket);
  const stateRef = useRef<PdfEditorState>(bucket.present);
  const txRef = useRef<{ snapshot: PdfEditorState; label: string } | null>(null);

  const applyBucket = useCallback((next: EditorHistoryBucket) => {
    bucketRef.current = next;
    stateRef.current = next.present;
    setBucket(next);
  }, []);

  const commit = useCallback(
    (updater: (prev: PdfEditorState) => PdfEditorState, label = 'Edit') => {
      const cur = bucketRef.current;
      const nextPresent = updater(cur.present);
      if (areEditorStatesEqual(nextPresent, cur.present)) return false;

      const entry: EditorHistoryEntry = {
        snapshot: safeCloneState(cur.present),
        label,
      };
      const nextBucket: EditorHistoryBucket = {
        present: nextPresent,
        past: [...cur.past.slice(-(MAX_EDITOR_HISTORY - 1)), entry],
        future: [],
      };
      applyBucket(nextBucket);
      return true;
    },
    [applyBucket]
  );

  const beginTransaction = useCallback((label = 'Edit') => {
    txRef.current = {
      snapshot: safeCloneState(stateRef.current),
      label,
    };
  }, []);

  const updateLive = useCallback(
    (updater: (prev: PdfEditorState) => PdfEditorState) => {
      const cur = bucketRef.current;
      const nextPresent = updater(cur.present);
      if (nextPresent === cur.present) return;
      const nextBucket: EditorHistoryBucket = {
        ...cur,
        present: nextPresent,
      };
      applyBucket(nextBucket);
    },
    [applyBucket]
  );

  const commitTransaction = useCallback(
    (labelOverride?: string) => {
      const tx = txRef.current;
      txRef.current = null;
      if (!tx) return false;

      const cur = bucketRef.current;
      if (areEditorStatesEqual(tx.snapshot, cur.present)) {
        return false;
      }

      const entry: EditorHistoryEntry = {
        snapshot: tx.snapshot,
        label: labelOverride || tx.label,
      };
      const nextBucket: EditorHistoryBucket = {
        present: cur.present,
        past: [...cur.past.slice(-(MAX_EDITOR_HISTORY - 1)), entry],
        future: [],
      };
      applyBucket(nextBucket);
      return true;
    },
    [applyBucket]
  );

  const cancelTransaction = useCallback(() => {
    const tx = txRef.current;
    txRef.current = null;
    if (!tx) return;
    const cur = bucketRef.current;
    if (!areEditorStatesEqual(tx.snapshot, cur.present)) {
      applyBucket({
        ...cur,
        present: safeCloneState(tx.snapshot),
      });
    }
  }, [applyBucket]);

  const undo = useCallback(
    (onAfterRestore?: (restored: PdfEditorState, actionLabel: string) => void) => {
      txRef.current = null;
      const cur = bucketRef.current;
      if (cur.past.length === 0) return false;
      const target = cur.past[cur.past.length - 1];
      const restored = safeCloneState(target.snapshot);
      const redoEntry: EditorHistoryEntry = {
        snapshot: safeCloneState(cur.present),
        label: target.label,
      };
      const nextBucket: EditorHistoryBucket = {
        present: restored,
        past: cur.past.slice(0, -1),
        future: [...cur.future.slice(-(MAX_EDITOR_HISTORY - 1)), redoEntry],
      };
      applyBucket(nextBucket);
      onAfterRestore?.(restored, target.label);
      return true;
    },
    [applyBucket]
  );

  const redo = useCallback(
    (onAfterRestore?: (restored: PdfEditorState, actionLabel: string) => void) => {
      txRef.current = null;
      const cur = bucketRef.current;
      if (cur.future.length === 0) return false;
      const target = cur.future[cur.future.length - 1];
      const restored = safeCloneState(target.snapshot);
      const undoEntry: EditorHistoryEntry = {
        snapshot: safeCloneState(cur.present),
        label: target.label,
      };
      const nextBucket: EditorHistoryBucket = {
        present: restored,
        past: [...cur.past.slice(-(MAX_EDITOR_HISTORY - 1)), undoEntry],
        future: cur.future.slice(0, -1),
      };
      applyBucket(nextBucket);
      onAfterRestore?.(restored, target.label);
      return true;
    },
    [applyBucket]
  );

  const resetHistory = useCallback(
    (nextState: PdfEditorState) => {
      txRef.current = null;
      applyBucket({
        present: safeCloneState(nextState),
        past: [],
        future: [],
      });
    },
    [applyBucket]
  );

  return {
    state: bucket.present,
    stateRef,
    undoCount: bucket.past.length,
    redoCount: bucket.future.length,
    canUndo: bucket.past.length > 0,
    canRedo: bucket.future.length > 0,
    lastUndoLabel: bucket.past[bucket.past.length - 1]?.label ?? null,
    lastRedoLabel: bucket.future[bucket.future.length - 1]?.label ?? null,
    commit,
    beginTransaction,
    updateLive,
    commitTransaction,
    cancelTransaction,
    undo,
    redo,
    resetHistory,
  };
}
