import { describe, expect, it, vi } from 'vitest';
import {
  type ActiveWorkspaceTelemetry,
  dispatchWorkspaceCommand,
  emitWorkspaceTelemetry,
  isElectronDesktop,
  toArrayBufferFromDesktopBytes,
} from '../services/desktopBridge';

describe('desktopBridge helpers', () => {
  it('converts Uint8Array, ArrayBuffer, number[], and Buffer-like payloads into ArrayBuffer copies', () => {
    const u8 = new Uint8Array([37, 80, 68, 70]);
    const fromU8 = toArrayBufferFromDesktopBytes(u8);
    expect(fromU8).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(fromU8!))).toEqual([37, 80, 68, 70]);

    const fromArr = toArrayBufferFromDesktopBytes([1, 2, 3]);
    expect(Array.from(new Uint8Array(fromArr!))).toEqual([1, 2, 3]);

    const fromSerializedBuf = toArrayBufferFromDesktopBytes({ type: 'Buffer', data: [9, 8, 7] });
    expect(Array.from(new Uint8Array(fromSerializedBuf!))).toEqual([9, 8, 7]);

    expect(toArrayBufferFromDesktopBytes(null)).toBeNull();
  });

  it('detects Electron desktop bridge when injected on window', () => {
    const win = window as unknown as { desktopPdfBridge?: unknown };
    const prev = win.desktopPdfBridge;
    win.desktopPdfBridge = { isDesktop: true };
    expect(isElectronDesktop()).toBe(true);
    win.desktopPdfBridge = prev;
  });

  it('dispatches pm-workspace-command CustomEvent with optional scale payload cleanly', () => {
    const listener = vi.fn();
    window.addEventListener('pm-workspace-command', listener);
    dispatchWorkspaceCommand('zoomIn');
    dispatchWorkspaceCommand('setScale', { scale: 1.5 });
    window.removeEventListener('pm-workspace-command', listener);
    expect(listener).toHaveBeenCalledTimes(2);
    const ev1 = listener.mock.calls[0][0] as CustomEvent<{ command: string }>;
    const ev2 = listener.mock.calls[1][0] as CustomEvent<{
      command: string;
      payload?: { scale?: number };
    }>;
    expect(ev1.detail.command).toBe('zoomIn');
    expect(ev2.detail.command).toBe('setScale');
    expect(ev2.detail.payload?.scale).toBe(1.5);
  });

  it('emits pm-workspace-telemetry CustomEvent cleanly', () => {
    const listener = vi.fn();
    window.addEventListener('pm-workspace-telemetry', listener);
    const sample: ActiveWorkspaceTelemetry = {
      currentPage: 3,
      pageCount: 12,
      scale: 1.25,
      viewMode: 'continuous',
      readingMode: 'normal',
      pageWidthPt: 595,
      pageHeightPt: 842,
      hasUnsavedChanges: true,
    };
    emitWorkspaceTelemetry(sample);
    window.removeEventListener('pm-workspace-telemetry', listener);
    expect(listener).toHaveBeenCalledTimes(1);
    const ev = listener.mock.calls[0][0] as CustomEvent<ActiveWorkspaceTelemetry>;
    expect(ev.detail).toEqual(sample);
  });
});
