import { createWorker } from 'tesseract.js';
import type { ExtractedTextRun } from '../types';

export type OcrLanguage = 'eng' | 'ben' | 'eng+ben';

export async function runOnDeviceOcr(
  imageInput: string | HTMLCanvasElement,
  lang: OcrLanguage,
  onProgress?: (pct: number, status: string) => void
): Promise<string> {
  const results = await runOnDeviceOcrBatch([imageInput], lang, (_idx, pct, status) => {
    onProgress?.(pct, status);
  });
  return results[0] || '';
}

export interface OcrWorkerSession {
  recognize: (imageInput: string | HTMLCanvasElement) => Promise<string>;
  terminate: () => Promise<void>;
}

function requireOcrCanvas2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas rendering context is unavailable for OCR.');
  }
  return ctx;
}

async function createConfiguredOcrWorker(
  lang: OcrLanguage,
  options?: Parameters<typeof createWorker>[2]
) {
  try {
    return await createWorker(lang, 1, options);
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    if (/network|fetch|failed to load|importScripts|offline|404/i.test(raw)) {
      throw new Error(
        `OCR language data (${lang}) could not be loaded. Connect once or cache the Offline OCR Pack in Settings.`
      );
    }
    throw err instanceof Error ? err : new Error(raw || 'Failed to initialize OCR engine.');
  }
}

export async function createOcrWorkerSession(lang: OcrLanguage): Promise<OcrWorkerSession> {
  const worker = await createConfiguredOcrWorker(lang);
  return {
    recognize: async (imageInput: string | HTMLCanvasElement) => {
      const {
        data: { text },
      } = await worker.recognize(imageInput);
      return text.trim();
    },
    terminate: async () => {
      await worker.terminate();
    },
  };
}

export interface OcrPositionedWordBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
  pageWidth: number;
  pageHeight: number;
}

export interface OcrDetailedPageResult {
  text: string;
  confidence: number;
  boxes: OcrPositionedWordBox[];
}

export async function preprocessForOcrCanvas(
  imageInput: string | HTMLCanvasElement,
  options?: { upscaleMinWidth?: number; binarize?: boolean; contrastBoost?: number }
): Promise<HTMLCanvasElement> {
  let srcCanvas: HTMLCanvasElement;
  let ownsSrcCanvas = false;
  if (typeof imageInput === 'string') {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image for OCR.'));
      el.src = imageInput;
    });
    srcCanvas = document.createElement('canvas');
    ownsSrcCanvas = true;
    srcCanvas.width = img.naturalWidth || 1000;
    srcCanvas.height = img.naturalHeight || 1400;
    requireOcrCanvas2d(srcCanvas).drawImage(img, 0, 0);
  } else {
    srcCanvas = imageInput;
  }

  try {
    const minTargetW = options?.upscaleMinWidth ?? 1650;
    const maxDim = 3200;
    let scale = 1;
    if (srcCanvas.width < minTargetW && srcCanvas.width > 0) {
      scale = Math.min(2.6, minTargetW / srcCanvas.width);
    }
    if (Math.max(srcCanvas.width, srcCanvas.height) * scale > maxDim) {
      scale = maxDim / Math.max(srcCanvas.width, srcCanvas.height);
    }

    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(srcCanvas.width * scale));
    out.height = Math.max(1, Math.round(srcCanvas.height * scale));
    const ctx = requireOcrCanvas2d(out);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(srcCanvas, 0, 0, out.width, out.height);

    const imgData = ctx.getImageData(0, 0, out.width, out.height);
    const data = imgData.data;
    const contrastBoost = options?.contrastBoost ?? 1.28;
    const binarize = options?.binarize ?? false;

    // Estimate document paper white level (90th percentile luminance)
    const hist = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 16) {
      const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      hist[lum]++;
    }
    const sampleTotal = Math.max(1, Math.floor(data.length / 16));
    let cum = 0;
    let whitePoint = 235;
    for (let l = 0; l < 256; l++) {
      cum += hist[l];
      if (cum >= sampleTotal * 0.88) {
        whitePoint = Math.max(140, l);
        break;
      }
    }

    const whiteGain = 250 / whitePoint;
    for (let i = 0; i < data.length; i += 4) {
      const gray = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      let v = gray * whiteGain;
      v = (v - 132) * contrastBoost + 132;
      if (binarize) {
        v = v < 156 ? 0 : 255;
      } else {
        v = v < 0 ? 0 : v > 255 ? 255 : v;
      }
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
    }
    ctx.putImageData(imgData, 0, 0);
    return out;
  } finally {
    if (ownsSrcCanvas) {
      srcCanvas.width = 0;
      srcCanvas.height = 0;
    }
  }
}

export async function runOnDeviceOcrDetailedBatch(
  imageInputs: Array<string | HTMLCanvasElement>,
  lang: OcrLanguage,
  options?: {
    preprocess?: boolean;
    binarize?: boolean;
    onPageProgress?: (pageIdx: number, pct: number, status: string) => void;
  }
): Promise<OcrDetailedPageResult[]> {
  if (imageInputs.length === 0) return [];

  let activeIdx = 0;
  const worker = await createConfiguredOcrWorker(lang, {
    logger: (m) => {
      if (options?.onPageProgress && typeof m.progress === 'number') {
        options.onPageProgress(
          activeIdx,
          Math.round(m.progress * 100),
          m.status || 'Recognizing...'
        );
      }
    },
  });

  try {
    const out: OcrDetailedPageResult[] = [];
    for (let i = 0; i < imageInputs.length; i++) {
      activeIdx = i;
      let target: string | HTMLCanvasElement = imageInputs[i];
      let tempCanvas: HTMLCanvasElement | null = null;
      if (options?.preprocess && typeof document !== 'undefined') {
        tempCanvas = await preprocessForOcrCanvas(imageInputs[i], {
          binarize: options.binarize,
        });
        target = tempCanvas;
      }

      try {
        const { data } = await worker.recognize(target, {}, { blocks: true });
        const pageWidth = tempCanvas?.width || (typeof target !== 'string' ? target.width : 1000) || 1000;
        const pageHeight = tempCanvas?.height || (typeof target !== 'string' ? target.height : 1400) || 1400;
        const boxes: OcrPositionedWordBox[] = [];

        for (const block of data.blocks || []) {
          for (const para of block.paragraphs || []) {
            for (const line of para.lines || []) {
              for (const word of line.words || []) {
                const wordText = (word.text || '').trim();
                if (!wordText) continue;
                const w = Math.max(2, word.bbox.x1 - word.bbox.x0);
                const h = Math.max(4, word.bbox.y1 - word.bbox.y0);
                boxes.push({
                  text: wordText,
                  x: word.bbox.x0,
                  y: word.bbox.y0,
                  width: w,
                  height: h,
                  confidence: typeof word.confidence === 'number' ? word.confidence : data.confidence || 0,
                  pageWidth,
                  pageHeight,
                });
              }
            }
          }
        }

        out.push({
          text: (data.text || '').trim(),
          confidence: typeof data.confidence === 'number' ? Math.round(data.confidence) : 0,
          boxes,
        });
      } finally {
        if (tempCanvas) {
          tempCanvas.width = 0;
          tempCanvas.height = 0;
        }
      }
    }
    return out;
  } finally {
    await worker.terminate();
  }
}

export async function runOnDeviceOcrBatch(
  imageInputs: Array<string | HTMLCanvasElement>,
  lang: OcrLanguage,
  onPageProgress?: (pageIdx: number, pct: number, status: string) => void
): Promise<string[]> {
  if (imageInputs.length === 0) return [];

  let activeIdx = 0;
  const worker = await createConfiguredOcrWorker(lang, {
    logger: (m) => {
      if (onPageProgress && typeof m.progress === 'number') {
        onPageProgress(activeIdx, Math.round(m.progress * 100), m.status || 'Recognizing...');
      }
    },
  });

  try {
    const out: string[] = [];
    for (let i = 0; i < imageInputs.length; i++) {
      activeIdx = i;
      const {
        data: { text },
      } = await worker.recognize(imageInputs[i]);
      out.push(text.trim());
    }
    return out;
  } finally {
    await worker.terminate();
  }
}

export async function detectOcrLineRuns(
  canvas: HTMLCanvasElement,
  pageNumber: number,
  pageWidthPt: number,
  pageHeightPt: number,
  existingRuns: ExtractedTextRun[],
  lang: OcrLanguage = 'eng+ben'
): Promise<ExtractedTextRun[]> {
  const worker = await createConfiguredOcrWorker(lang);
  try {
    const { data } = await worker.recognize(canvas, {}, { blocks: true });
    const scaleX = canvas.width / Math.max(1, pageWidthPt);
    const scaleY = canvas.height / Math.max(1, pageHeightPt);
    const discovered: ExtractedTextRun[] = [];
    let seq = 0;

    for (const block of data.blocks || []) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          const text = (line.text || '').replace(/\s+/g, ' ').trim().normalize('NFC');
          const hasBengali = /[\u0980-\u09FF]/.test(text);
          const minConf = hasBengali ? 18 : 30;
          if (!text || line.confidence < minConf) continue;
          if (text.length === 1 && /^[^\w\u0980-\u09FF]$/.test(text)) continue;

          const x = line.bbox.x0 / scaleX;
          const y = line.bbox.y0 / scaleY;
          const width = Math.max(8, (line.bbox.x1 - line.bbox.x0) / scaleX);
          const height = Math.max(8, (line.bbox.y1 - line.bbox.y0) / scaleY);
          if (height > 90 || height < 5) continue;

          const lineArea = width * height;
          const overlapsNative = existingRuns.some((ex) => {
            const ix1 = Math.max(x, ex.x);
            const iy1 = Math.max(y, ex.y);
            const ix2 = Math.min(x + width, ex.x + ex.width);
            const iy2 = Math.min(y + height, ex.y + ex.height);
            if (ix2 <= ix1 || iy2 <= iy1) return false;
            const inter = (ix2 - ix1) * (iy2 - iy1);
            return inter / lineArea > 0.4;
          });
          if (overlapsNative) continue;

          discovered.push({
            id: `ocr_${pageNumber}_${seq++}_${Date.now()}`,
            pageNumber,
            str: text,
            x,
            y,
            width,
            height,
            fontSize: Math.max(6, Math.min(44, Math.round(height * 0.78))),
            fontName: hasBengali ? 'Noto Sans Bengali' : (line.words?.[0]?.font_name || 'Arial'),
          });
        }
      }
    }
    return discovered;
  } finally {
    await worker.terminate();
  }
}

const OFFLINE_OCR_STORAGE_KEY = 'pm_ocr_offline_langs_v1';

export interface OfflineOcrStatus {
  eng: boolean;
  ben: boolean;
  updatedAt?: number;
}

export function getOfflineOcrStatus(): OfflineOcrStatus {
  try {
    const raw = localStorage.getItem(OFFLINE_OCR_STORAGE_KEY);
    if (!raw) return { eng: false, ben: false };
    const parsed = JSON.parse(raw) as Partial<OfflineOcrStatus>;
    return {
      eng: Boolean(parsed.eng),
      ben: Boolean(parsed.ben),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : undefined,
    };
  } catch {
    return { eng: false, ben: false };
  }
}

function saveOfflineOcrStatus(langs: OcrLanguage): OfflineOcrStatus {
  const prev = getOfflineOcrStatus();
  const next: OfflineOcrStatus = {
    eng: prev.eng || langs === 'eng' || langs === 'eng+ben',
    ben: prev.ben || langs === 'ben' || langs === 'eng+ben',
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(OFFLINE_OCR_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export async function warmOfflineOcrPack(
  lang: OcrLanguage = 'eng+ben',
  onProgress?: (pct: number, status: string) => void
): Promise<OfflineOcrStatus> {
  const worker = await createConfiguredOcrWorker(lang, {
    logger: (m) => {
      if (onProgress && typeof m.progress === 'number') {
        onProgress(Math.round(m.progress * 100), m.status || 'Downloading OCR pack...');
      }
    },
  });
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 24;
  try {
    // Warm up with a tiny blank canvas so both core WASM & traineddata are cached persistently
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, c.width, c.height);
    }
    await worker.recognize(c);
    return saveOfflineOcrStatus(lang);
  } finally {
    c.width = 0;
    c.height = 0;
    await worker.terminate().catch(() => {});
  }
}

