import {
  type CoreEnhanceOptions,
  type CorePoint2D,
  dewarpBookSpreadRgba,
  enhanceRgbaBufferInPlace,
  warpRgbaBuffer,
} from './imageFiltersCore';

function requireCanvas2d(
  canvas: HTMLCanvasElement,
  options?: CanvasRenderingContext2DSettings
): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', options);
  if (!ctx) {
    throw new Error('2D canvas rendering context is unavailable.');
  }
  return ctx;
}

interface WorkerResponse {
  id: number;
  ok: boolean;
  buffer?: ArrayBuffer;
  width?: number;
  height?: number;
  error?: string;
}

let sharedWorker: Worker | null = null;
let workerDisabled = false;
let reqSeq = 1;
const pending = new Map<
  number,
  { resolve: (res: WorkerResponse) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker | null {
  if (workerDisabled || typeof Worker === 'undefined') return null;
  if (sharedWorker) return sharedWorker;
  try {
    const w = new Worker(new URL('./scanWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg);
      else entry.reject(new Error(msg.error || 'Worker processing error'));
    };
    w.onerror = () => {
      workerDisabled = true;
      sharedWorker = null;
      pending.forEach((p) => p.reject(new Error('Scan worker crashed')));
      pending.clear();
    };
    sharedWorker = w;
    return w;
  } catch {
    workerDisabled = true;
    return null;
  }
}

function runWorkerOp(
  payload: Record<string, unknown>,
  transfer: Transferable[]
): Promise<WorkerResponse | null> {
  const w = getWorker();
  if (!w) return Promise.resolve(null);
  const id = reqSeq++;
  return new Promise<WorkerResponse>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ ...payload, id }, transfer);
  }).catch(() => null);
}

export async function warpCanvasAsync(
  sourceCanvas: HTMLCanvasElement,
  corners: [CorePoint2D, CorePoint2D, CorePoint2D, CorePoint2D],
  options?: { maxDim?: number; allowUpscale?: boolean; bicubic?: boolean }
): Promise<HTMLCanvasElement> {
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  const srcCtx = requireCanvas2d(sourceCanvas, { willReadFrequently: true });
  const imgData = srcCtx.getImageData(0, 0, sw, sh);
  const copyBuf = imgData.data.buffer.slice(0);

  const workerRes = await runWorkerOp(
    {
      op: 'warp',
      buffer: copyBuf,
      width: sw,
      height: sh,
      corners,
      options,
    },
    [copyBuf]
  );

  let outData: Uint8ClampedArray;
  let outW: number;
  let outH: number;
  if (workerRes && workerRes.buffer && workerRes.width && workerRes.height) {
    outData = new Uint8ClampedArray(workerRes.buffer);
    outW = workerRes.width;
    outH = workerRes.height;
  } else {
    const fallback = warpRgbaBuffer(imgData.data, sw, sh, corners, options);
    outData = fallback.data;
    outW = fallback.width;
    outH = fallback.height;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = requireCanvas2d(outCanvas, { willReadFrequently: true });
  const outImg = outCtx.createImageData(outW, outH);
  outImg.data.set(outData);
  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

export async function dewarpBookCanvasAsync(
  sourceCanvas: HTMLCanvasElement
): Promise<HTMLCanvasElement> {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const srcCtx = requireCanvas2d(sourceCanvas, { willReadFrequently: true });
  const imgData = srcCtx.getImageData(0, 0, w, h);
  const copyBuf = imgData.data.buffer.slice(0);

  const workerRes = await runWorkerOp(
    {
      op: 'dewarpBook',
      buffer: copyBuf,
      width: w,
      height: h,
    },
    [copyBuf]
  );

  const outData =
    workerRes && workerRes.buffer
      ? new Uint8ClampedArray(workerRes.buffer)
      : dewarpBookSpreadRgba(imgData.data, w, h);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = requireCanvas2d(outCanvas, { willReadFrequently: true });
  const outImg = outCtx.createImageData(w, h);
  outImg.data.set(outData);
  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

export async function enhanceCanvasAsync(
  sourceCanvas: HTMLCanvasElement,
  opts: CoreEnhanceOptions & {
    rotation: number;
    skewDeg?: number;
    outputFormat?: 'jpeg' | 'png';
    jpegQuality?: number;
  }
): Promise<string> {
  const rot = ((opts.rotation % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const w = swap ? sourceCanvas.height : sourceCanvas.width;
  const h = swap ? sourceCanvas.width : sourceCanvas.height;
  const skew = Math.max(-15, Math.min(15, opts.skewDeg ?? 0));
  const totalRad = ((rot + skew) * Math.PI) / 180;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  try {
    const ctx = requireCanvas2d(canvas, { willReadFrequently: true });
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(totalRad);
    if (Math.abs(skew) > 0.05) {
      const aRad = (Math.abs(skew) * Math.PI) / 180;
      const cos = Math.cos(aRad);
      const sin = Math.sin(aRad);
      const fillScale = Math.max((w * cos + h * sin) / w, (w * sin + h * cos) / h);
      ctx.scale(fillScale, fillScale);
    }
    ctx.drawImage(sourceCanvas, -sourceCanvas.width / 2, -sourceCanvas.height / 2);
    ctx.restore();

    const img = ctx.getImageData(0, 0, w, h);
    const copyBuf = img.data.buffer.slice(0);
    const coreOpts: CoreEnhanceOptions = {
      filter: opts.filter,
      brightness: opts.brightness,
      contrast: opts.contrast,
      shadowClean: opts.shadowClean,
      sharpen: opts.sharpen,
      sharpenLevel: opts.sharpenLevel,
    };

    const workerRes = await runWorkerOp(
      {
        op: 'enhance',
        buffer: copyBuf,
        width: w,
        height: h,
        opts: coreOpts,
      },
      [copyBuf]
    );

    if (workerRes && workerRes.buffer) {
      img.data.set(new Uint8ClampedArray(workerRes.buffer));
    } else {
      enhanceRgbaBufferInPlace(img.data, w, h, coreOpts);
    }

    ctx.putImageData(img, 0, 0);
    if (opts.outputFormat === 'png') {
      return canvas.toDataURL('image/png');
    }
    return canvas.toDataURL('image/jpeg', opts.jpegQuality ?? 0.95);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
