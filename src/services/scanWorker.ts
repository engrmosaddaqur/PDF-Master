import {
  type CoreEnhanceOptions,
  type CorePoint2D,
  dewarpBookSpreadRgba,
  enhanceRgbaBufferInPlace,
  warpRgbaBuffer,
} from './imageFiltersCore';

type WorkerRequest =
  | {
      id: number;
      op: 'warp';
      buffer: ArrayBuffer;
      width: number;
      height: number;
      corners: [CorePoint2D, CorePoint2D, CorePoint2D, CorePoint2D];
      options?: { maxDim?: number; allowUpscale?: boolean; bicubic?: boolean };
    }
  | {
      id: number;
      op: 'enhance';
      buffer: ArrayBuffer;
      width: number;
      height: number;
      opts: CoreEnhanceOptions;
    }
  | {
      id: number;
      op: 'dewarpBook';
      buffer: ArrayBuffer;
      width: number;
      height: number;
    };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  try {
    if (msg.op === 'warp') {
      const src = new Uint8ClampedArray(msg.buffer);
      const res = warpRgbaBuffer(src, msg.width, msg.height, msg.corners, msg.options);
      const outBuf = res.data.buffer as ArrayBuffer;
      self.postMessage(
        { id: msg.id, ok: true, buffer: outBuf, width: res.width, height: res.height },
        { transfer: [outBuf] }
      );
      return;
    }

    if (msg.op === 'dewarpBook') {
      const src = new Uint8ClampedArray(msg.buffer);
      const dewarped = dewarpBookSpreadRgba(src, msg.width, msg.height);
      const outBuf = dewarped.buffer as ArrayBuffer;
      self.postMessage(
        { id: msg.id, ok: true, buffer: outBuf, width: msg.width, height: msg.height },
        { transfer: [outBuf] }
      );
      return;
    }

    const buf = new Uint8ClampedArray(msg.buffer);
    enhanceRgbaBufferInPlace(buf, msg.width, msg.height, msg.opts);
    const outBuf = buf.buffer as ArrayBuffer;
    self.postMessage(
      { id: msg.id, ok: true, buffer: outBuf, width: msg.width, height: msg.height },
      { transfer: [outBuf] }
    );
  } catch (err) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Scan worker failed',
    });
  }
};
