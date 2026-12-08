import * as pdfjsLib from 'pdfjs-dist';
import { getSharedPdfDocument } from './pdfEngine';

export interface RichTextSpan {
  str: string;
  x: number;
  right: number;
  baselineY: number;
  topY: number;
  width: number;
  fontSize: number;
  isBold: boolean;
  isItalic: boolean;
  fontTone: 'sans' | 'serif' | 'mono';
  colorHex: string;
}

export interface ExtractedVectorLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  orientation: 'h' | 'v';
  colorHex: string;
  thickness: number;
}

export interface ExtractedShadedRect {
  x: number;
  y: number;
  width: number;
  height: number;
  fillHex?: string;
  strokeHex?: string;
}

export interface ExtractedPageImage {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  dataUrl: string;
  byteLength: number;
}

export interface ExtractedPageLayout {
  pageNumber: number;
  width: number;
  height: number;
  spans: RichTextSpan[];
  lines: ExtractedVectorLine[];
  rects: ExtractedShadedRect[];
  images: ExtractedPageImage[];
  columnGutterX: number | null;
}

type Matrix6 = [number, number, number, number, number, number];

function mulMatrix(m1: Matrix6, m2: Matrix6): Matrix6 {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMatrixToPoint(m: Matrix6, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function parseColorArgsToHex(args: unknown): string | null {
  if (!Array.isArray(args) || args.length === 0) return null;
  if (typeof args[0] === 'string') {
    const s = args[0].trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.slice(1).toUpperCase();
    if (/^#[0-9a-f]{3}$/i.test(s)) {
      return (s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toUpperCase();
    }
    const rgbMatch = s.match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i);
    if (rgbMatch) {
      return [rgbMatch[1], rgbMatch[2], rgbMatch[3]]
        .map((v) => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    }
  }
  if (args.length >= 3 && typeof args[0] === 'number') {
    const nums = [Number(args[0]), Number(args[1]), Number(args[2])];
    const scale = nums.every((n) => n >= 0 && n <= 1) ? 255 : 1;
    return nums
      .map((n) => Math.max(0, Math.min(255, Math.round(n * scale))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }
  if (args.length === 1 && typeof args[0] === 'number') {
    const g = Math.max(0, Math.min(255, Math.round((args[0] <= 1 ? args[0] * 255 : args[0]))));
    const h = g.toString(16).padStart(2, '0').toUpperCase();
    return `${h}${h}${h}`;
  }
  return null;
}

function cmykArgsToHex(args: unknown): string | null {
  if (!Array.isArray(args) || args.length < 4) return null;
  const c = Number(args[0]) || 0;
  const m = Number(args[1]) || 0;
  const y = Number(args[2]) || 0;
  const k = Number(args[3]) || 0;
  const r = Math.max(0, Math.min(255, Math.round(255 * (1 - c) * (1 - k))));
  const g = Math.max(0, Math.min(255, Math.round(255 * (1 - m) * (1 - k))));
  const b = Math.max(0, Math.min(255, Math.round(255 * (1 - y) * (1 - k))));
  return [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function isNearWhiteHex(hex: string): boolean {
  if (hex.length !== 6) return false;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return r >= 248 && g >= 248 && b >= 248;
}

async function resolvePageObject(
  objs: { has: (id: string) => boolean; get: (id: string, cb?: (obj: unknown) => void) => unknown },
  id: string
): Promise<unknown | null> {
  try {
    if (objs.has(id)) {
      const val = objs.get(id);
      if (val) return val;
    }
    return await new Promise<unknown | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), 500);
      try {
        objs.get(id, (obj) => {
          clearTimeout(timer);
          resolve(obj || null);
        });
      } catch {
        clearTimeout(timer);
        resolve(null);
      }
    });
  } catch {
    return null;
  }
}

async function encodePdfJsImageToPngDataUrl(imgObj: unknown): Promise<{ dataUrl: string; byteLength: number } | null> {
  if (typeof document === 'undefined' || !imgObj || typeof imgObj !== 'object') return null;
  const rec = imgObj as {
    width?: number;
    height?: number;
    kind?: number;
    data?: Uint8ClampedArray | Uint8Array;
    bitmap?: ImageBitmap;
  };

  const w = Math.max(1, Number(rec.width || rec.bitmap?.width || 0));
  const h = Math.max(1, Number(rec.height || rec.bitmap?.height || 0));
  if (w < 8 || h < 8) return null; // skip tiny 1px spacers/masks

  const maxSide = 1280;
  const scale = Math.max(w, h) > maxSide ? maxSide / Math.max(w, h) : 1;
  const targetW = Math.max(1, Math.round(w * scale));
  const targetH = Math.max(1, Math.round(h * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetW;
  outCanvas.height = targetH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return null;

  try {
    if (rec.bitmap) {
      outCtx.drawImage(rec.bitmap, 0, 0, targetW, targetH);
    } else if (rec.data && rec.data.length > 0) {
      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = w;
      srcCanvas.height = h;
      const srcCtx = srcCanvas.getContext('2d');
      if (!srcCtx) return null;
      const rgba = new Uint8ClampedArray(w * h * 4);
      const pxCount = w * h;
      if (rec.data.length === pxCount * 4) {
        rgba.set(rec.data);
      } else if (rec.data.length === pxCount * 3) {
        for (let i = 0, j = 0; i < pxCount; i++, j += 3) {
          rgba[i * 4] = rec.data[j];
          rgba[i * 4 + 1] = rec.data[j + 1];
          rgba[i * 4 + 2] = rec.data[j + 2];
          rgba[i * 4 + 3] = 255;
        }
      } else if (rec.data.length === pxCount) {
        for (let i = 0; i < pxCount; i++) {
          const v = rec.data[i];
          rgba[i * 4] = v;
          rgba[i * 4 + 1] = v;
          rgba[i * 4 + 2] = v;
          rgba[i * 4 + 3] = 255;
        }
      } else {
        srcCanvas.width = 0;
        srcCanvas.height = 0;
        outCanvas.width = 0;
        outCanvas.height = 0;
        return null;
      }
      srcCtx.putImageData(new ImageData(rgba, w, h), 0, 0);
      outCtx.drawImage(srcCanvas, 0, 0, targetW, targetH);
      srcCanvas.width = 0;
      srcCanvas.height = 0;
    } else {
      outCanvas.width = 0;
      outCanvas.height = 0;
      return null;
    }

    // Prefer JPEG for large opaque photos so DOCX/PPTX stays compact
    const dataUrl = outCanvas.toDataURL('image/jpeg', 0.86);
    const b64 = dataUrl.split(',')[1] || '';
    const byteLength = Math.round((b64.length * 3) / 4);
    return { dataUrl, byteLength };
  } catch {
    return null;
  } finally {
    outCanvas.width = 0;
    outCanvas.height = 0;
  }
}

export function detectTwoColumnGutter(spans: RichTextSpan[], pageWidth: number): number | null {
  if (spans.length < 14 || pageWidth < 300) return null;
  const searchMinX = pageWidth * 0.4;
  const searchMaxX = pageWidth * 0.6;
  const binSize = 4;
  const startBin = Math.floor(searchMinX / binSize);
  const endBin = Math.ceil(searchMaxX / binSize);
  const binCounts = new Array<number>(Math.max(1, endBin - startBin + 1)).fill(0);

  for (const sp of spans) {
    if (sp.str.trim().length < 2) continue;
    // Ignore spans wider than half the page (banners/titles/headers)
    if (sp.width > pageWidth * 0.48) continue;
    const bStart = Math.max(startBin, Math.floor(sp.x / binSize));
    const bEnd = Math.min(endBin, Math.floor(sp.right / binSize));
    for (let b = bStart; b <= bEnd; b++) {
      binCounts[b - startBin]++;
    }
  }

  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < binCounts.length; i++) {
    if (binCounts[i] === 0) {
      if (curStart < 0) curStart = i;
      curLen++;
      if (curLen > bestLen) {
        bestLen = curLen;
        bestStart = curStart;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }

  if (bestLen * binSize < 14 || bestStart < 0) return null;
  const gutterX = (startBin + bestStart + bestLen / 2) * binSize;

  const leftSpans = spans.filter((s) => s.right <= gutterX - 2 && s.width <= pageWidth * 0.48);
  const rightSpans = spans.filter((s) => s.x >= gutterX + 2 && s.width <= pageWidth * 0.48);
  if (leftSpans.length < 6 || rightSpans.length < 6) return null;

  // Verify vertical overlap between left and right columns
  const leftMinY = Math.min(...leftSpans.map((s) => s.topY));
  const leftMaxY = Math.max(...leftSpans.map((s) => s.baselineY));
  const rightMinY = Math.min(...rightSpans.map((s) => s.topY));
  const rightMaxY = Math.max(...rightSpans.map((s) => s.baselineY));
  const overlapY = Math.min(leftMaxY, rightMaxY) - Math.max(leftMinY, rightMinY);
  if (overlapY < 80) return null;

  // Guard against multi-column tables: in a real 2-col prose layout, average line width in each column is substantial
  const avgLeftW = leftSpans.reduce((s, x) => s + x.width, 0) / leftSpans.length;
  const avgRightW = rightSpans.reduce((s, x) => s + x.width, 0) / rightSpans.length;
  if (avgLeftW < 18 && avgRightW < 18) return null;

  return gutterX;
}

export function detectRepeatingHeaderFooterTexts(
  pages: Array<{ width: number; height: number; spans: RichTextSpan[] }>
): { headerTexts: Set<string>; footerTexts: Set<string> } {
  const headerTexts = new Set<string>();
  const footerTexts = new Set<string>();
  if (pages.length < 3) return { headerTexts, footerTexts };

  const normalize = (s: string) => s.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
  const topCounts = new Map<string, number>();
  const botCounts = new Map<string, number>();

  for (const pg of pages) {
    const topBand = pg.height * 0.1;
    const botBand = pg.height * 0.9;
    const seenTop = new Set<string>();
    const seenBot = new Set<string>();
    for (const sp of pg.spans) {
      const n = normalize(sp.str);
      if (n.length < 2) continue;
      if (sp.baselineY <= topBand && !seenTop.has(n)) {
        seenTop.add(n);
        topCounts.set(n, (topCounts.get(n) || 0) + 1);
      } else if (sp.topY >= botBand && !seenBot.has(n)) {
        seenBot.add(n);
        botCounts.set(n, (botCounts.get(n) || 0) + 1);
      }
    }
  }

  const threshold = Math.max(2, Math.ceil(pages.length * 0.6));
  for (const [txt, cnt] of topCounts) {
    if (cnt >= threshold) headerTexts.add(txt);
  }
  for (const [txt, cnt] of botCounts) {
    if (cnt >= threshold) footerTexts.add(txt);
  }
  return { headerTexts, footerTexts };
}

export function normalizeHeaderFooterKey(s: string): string {
  return s.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
}

export async function extractRichPdfLayout(
  pdfBytes: ArrayBuffer,
  options?: { extractImages?: boolean }
): Promise<ExtractedPageLayout[]> {
  const extractImages = options?.extractImages ?? true;
  const pdf = await getSharedPdfDocument(pdfBytes);
  const OPS = pdfjsLib.OPS;
  const pages: ExtractedPageLayout[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const vpMat = viewport.transform as Matrix6;

    const lines: ExtractedVectorLine[] = [];
    const rects: ExtractedShadedRect[] = [];
    const images: ExtractedPageImage[] = [];
    const textColorAnchors: Array<{ x: number; y: number; colorHex: string }> = [];

    try {
      const opList = await page.getOperatorList();
      const stack: Array<{ ctm: Matrix6; fillHex: string; strokeHex: string; lineWidth: number }> = [];
      let ctm: Matrix6 = [1, 0, 0, 1, 0, 0];
      let fillHex = '1E293B';
      let strokeHex = 'CBD5E1';
      let lineWidth = 1;
      let tm: Matrix6 = [1, 0, 0, 1, 0, 0];
      let tlm: Matrix6 = [1, 0, 0, 1, 0, 0];
      let leading = 0;

      for (let i = 0; i < opList.fnArray.length; i++) {
        const fn = opList.fnArray[i];
        const args = opList.argsArray[i];

        if (fn === OPS.save) {
          stack.push({ ctm: [...ctm] as Matrix6, fillHex, strokeHex, lineWidth });
        } else if (fn === OPS.restore) {
          const prev = stack.pop();
          if (prev) {
            ctm = prev.ctm;
            fillHex = prev.fillHex;
            strokeHex = prev.strokeHex;
            lineWidth = prev.lineWidth;
          }
        } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
          ctm = mulMatrix(ctm, [
            Number(args[0]),
            Number(args[1]),
            Number(args[2]),
            Number(args[3]),
            Number(args[4]),
            Number(args[5]),
          ]);
        } else if (fn === OPS.paintFormXObjectBegin && Array.isArray(args)) {
          stack.push({ ctm: [...ctm] as Matrix6, fillHex, strokeHex, lineWidth });
          if (Array.isArray(args[0]) && args[0].length >= 6) {
            const m = args[0] as number[];
            ctm = mulMatrix(ctm, [m[0], m[1], m[2], m[3], m[4], m[5]]);
          }
        } else if (fn === OPS.paintFormXObjectEnd) {
          const prev = stack.pop();
          if (prev) {
            ctm = prev.ctm;
            fillHex = prev.fillHex;
            strokeHex = prev.strokeHex;
            lineWidth = prev.lineWidth;
          }
        } else if (fn === OPS.setLineWidth && Array.isArray(args)) {
          lineWidth = Math.max(0.25, Number(args[0]) || 1);
        } else if (fn === OPS.setFillRGBColor || fn === OPS.setFillGray) {
          const parsed = parseColorArgsToHex(args);
          if (parsed) fillHex = parsed;
        } else if (fn === OPS.setFillCMYKColor) {
          const parsed = cmykArgsToHex(args);
          if (parsed) fillHex = parsed;
        } else if (fn === OPS.setStrokeRGBColor || fn === OPS.setStrokeGray) {
          const parsed = parseColorArgsToHex(args);
          if (parsed) strokeHex = parsed;
        } else if (fn === OPS.setStrokeCMYKColor) {
          const parsed = cmykArgsToHex(args);
          if (parsed) strokeHex = parsed;
        } else if (fn === OPS.beginText) {
          tm = [1, 0, 0, 1, 0, 0];
          tlm = [1, 0, 0, 1, 0, 0];
        } else if (fn === OPS.setLeading && Array.isArray(args)) {
          leading = Number(args[0]) || 0;
        } else if (fn === OPS.setTextMatrix && Array.isArray(args)) {
          const rawM = Array.isArray(args[0]) || ArrayBuffer.isView(args[0]) ? Array.from(args[0] as Iterable<number>) : args;
          if (rawM.length >= 6) {
            tm = [Number(rawM[0]), Number(rawM[1]), Number(rawM[2]), Number(rawM[3]), Number(rawM[4]), Number(rawM[5])];
            tlm = [...tm] as Matrix6;
          }
        } else if (fn === OPS.moveText && Array.isArray(args) && args.length >= 2) {
          tlm = mulMatrix(tlm, [1, 0, 0, 1, Number(args[0]) || 0, Number(args[1]) || 0]);
          tm = [...tlm] as Matrix6;
        } else if (fn === OPS.setLeadingMoveText && Array.isArray(args) && args.length >= 2) {
          const ty = Number(args[1]) || 0;
          leading = -ty;
          tlm = mulMatrix(tlm, [1, 0, 0, 1, Number(args[0]) || 0, ty]);
          tm = [...tlm] as Matrix6;
        } else if (fn === OPS.nextLine) {
          tlm = mulMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
          tm = [...tlm] as Matrix6;
        } else if (
          fn === OPS.showText ||
          fn === OPS.showSpacedText ||
          fn === OPS.nextLineShowText ||
          fn === OPS.nextLineSetSpacingShowText
        ) {
          if (fn === OPS.nextLineShowText || fn === OPS.nextLineSetSpacingShowText) {
            tlm = mulMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
            tm = [...tlm] as Matrix6;
          }
          const combined = mulMatrix(vpMat, mulMatrix(ctm, tm));
          textColorAnchors.push({ x: combined[4], y: combined[5], colorHex: fillHex });
        } else if (fn === OPS.constructPath && Array.isArray(args) && args[2]) {
          const paintOp = Number(args[0]);
          const minMax = args[2] as ArrayLike<number>;
          if (minMax.length >= 4) {
            const fullMat = mulMatrix(vpMat, ctm);
            const [xA, yA] = applyMatrixToPoint(fullMat, minMax[0], minMax[1]);
            const [xB, yB] = applyMatrixToPoint(fullMat, minMax[2], minMax[3]);
            const minX = Math.min(xA, xB);
            const maxX = Math.max(xA, xB);
            const minY = Math.min(yA, yB);
            const maxY = Math.max(yA, yB);
            const boxW = maxX - minX;
            const boxH = maxY - minY;

            const isStroked =
              paintOp === OPS.stroke ||
              paintOp === OPS.closeStroke ||
              paintOp === OPS.fillStroke ||
              paintOp === OPS.eoFillStroke ||
              paintOp === OPS.closeFillStroke ||
              paintOp === OPS.closeEOFillStroke;
            const isFilled =
              paintOp === OPS.fill ||
              paintOp === OPS.eoFill ||
              paintOp === OPS.fillStroke ||
              paintOp === OPS.eoFillStroke ||
              paintOp === OPS.closeFillStroke ||
              paintOp === OPS.closeEOFillStroke;

            if (boxH <= 2.5 && boxW >= 12) {
              lines.push({
                x1: minX,
                y1: (minY + maxY) / 2,
                x2: maxX,
                y2: (minY + maxY) / 2,
                orientation: 'h',
                colorHex: isFilled && !isStroked ? fillHex : strokeHex,
                thickness: Math.max(0.5, boxH || lineWidth),
              });
            } else if (boxW <= 2.5 && boxH >= 10) {
              lines.push({
                x1: (minX + maxX) / 2,
                y1: minY,
                x2: (minX + maxX) / 2,
                y2: maxY,
                orientation: 'v',
                colorHex: isFilled && !isStroked ? fillHex : strokeHex,
                thickness: Math.max(0.5, boxW || lineWidth),
              });
            } else if (boxW >= 16 && boxH >= 10 && boxW * boxH < viewport.width * viewport.height * 0.85) {
              if ((isFilled && !isNearWhiteHex(fillHex)) || isStroked) {
                rects.push({
                  x: minX,
                  y: minY,
                  width: boxW,
                  height: boxH,
                  fillHex: isFilled && !isNearWhiteHex(fillHex) ? fillHex : undefined,
                  strokeHex: isStroked ? strokeHex : undefined,
                });
              }
            }
          }
        } else if (
          extractImages &&
          fn === OPS.paintImageXObject &&
          Array.isArray(args) &&
          typeof args[0] === 'string' &&
          images.length < 12
        ) {
          const fullMat = mulMatrix(vpMat, ctm);
          const [p0x, p0y] = applyMatrixToPoint(fullMat, 0, 0);
          const [p1x, p1y] = applyMatrixToPoint(fullMat, 1, 0);
          const [p2x, p2y] = applyMatrixToPoint(fullMat, 0, 1);
          const [p3x, p3y] = applyMatrixToPoint(fullMat, 1, 1);
          const minX = Math.min(p0x, p1x, p2x, p3x);
          const maxX = Math.max(p0x, p1x, p2x, p3x);
          const minY = Math.min(p0y, p1y, p2y, p3y);
          const maxY = Math.max(p0y, p1y, p2y, p3y);
          const drawW = maxX - minX;
          const drawH = maxY - minY;
          // Skip tiny decorative bullets/rules and full-bleed background page scans > 94% area
          const pageArea = viewport.width * viewport.height;
          if (drawW >= 24 && drawH >= 24 && drawW * drawH < pageArea * 0.94) {
            const imgObj = await resolvePageObject(page.objs, args[0]);
            const encoded = await encodePdfJsImageToPngDataUrl(imgObj);
            if (encoded) {
              images.push({
                id: `${p}_${args[0]}_${images.length}`,
                x: minX,
                y: minY,
                width: drawW,
                height: drawH,
                dataUrl: encoded.dataUrl,
                byteLength: encoded.byteLength,
              });
            }
          }
        }
      }
    } catch {
      // Non-fatal: continue with text content extraction
    }

    const tc = await page.getTextContent();
    const stylesMap = (tc as unknown as { styles?: Record<string, { fontFamily?: string }> }).styles || {};
    const spans: RichTextSpan[] = [];

    for (const item of tc.items) {
      if (!('str' in item) || !item.str || !item.str.trim()) continue;
      const tx = pdfjsLib.Util.transform(vpMat, item.transform);
      const scaleX = Math.hypot(tx[0], tx[1]);
      const scaleY = Math.hypot(tx[2], tx[3]);
      const fontSize = Math.max(5.5, Math.max(scaleX, scaleY));
      const x = tx[4];
      const baselineY = tx[5];
      const width =
        item.width && item.width > 0
          ? item.width
          : Math.max(4, item.str.length * fontSize * 0.48);

      const styleEntry = item.fontName ? stylesMap[item.fontName] : undefined;
      const combinedFontDesc = `${item.fontName || ''} ${styleEntry?.fontFamily || ''}`.toLowerCase();
      const isBold =
        combinedFontDesc.includes('bold') ||
        combinedFontDesc.includes('black') ||
        combinedFontDesc.includes('heavy') ||
        combinedFontDesc.includes('semibold') ||
        combinedFontDesc.includes('demi');
      const isItalic =
        combinedFontDesc.includes('italic') ||
        combinedFontDesc.includes('oblique') ||
        combinedFontDesc.includes('slant');
      const fontTone: 'sans' | 'serif' | 'mono' =
        combinedFontDesc.includes('courier') ||
        combinedFontDesc.includes('mono') ||
        combinedFontDesc.includes('consolas')
          ? 'mono'
          : combinedFontDesc.includes('times') ||
            combinedFontDesc.includes('serif') ||
            combinedFontDesc.includes('georgia') ||
            combinedFontDesc.includes('cambria') ||
            combinedFontDesc.includes('garamond')
          ? 'serif'
          : 'sans';

      // Match nearest text color anchor from operator list
      let matchedColor = '1E293B';
      let bestDist = 48;
      for (const anchor of textColorAnchors) {
        const dy = Math.abs(anchor.y - baselineY);
        if (dy > 6) continue;
        const dx = Math.abs(anchor.x - x);
        const dist = dx + dy * 4;
        if (dist < bestDist) {
          bestDist = dist;
          matchedColor = anchor.colorHex;
        }
      }

      spans.push({
        str: item.str,
        x,
        right: x + width,
        baselineY,
        topY: baselineY - fontSize * 0.85,
        width,
        fontSize,
        isBold,
        isItalic,
        fontTone,
        colorHex: matchedColor,
      });
    }

    pages.push({
      pageNumber: p,
      width: viewport.width,
      height: viewport.height,
      spans,
      lines,
      rects,
      images,
      columnGutterX: detectTwoColumnGutter(spans, viewport.width),
    });
    if (p % 8 === 0) await new Promise((r) => setTimeout(r, 0));
  }

  return pages;
}
