import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib';
import type { PdfFontFamily, WordPageSettings } from '../types';
import {
  PAPER_DIMENSIONS,
  assertPdfNotEncrypted,
  canUseNotoBengaliVector,
  cloneBuffer,
  embedBengaliVectorFonts,
  getSharedPdfDocument,
  hasNonWinAnsiChars,
  hexToRgb,
  renderPageToCanvas,
  renderPageToDataUrl,
  renderUnicodeTextPng,
} from './pdfEngine';
import { createOcrWorkerSession, type OcrLanguage, type OcrWorkerSession } from './ocrService';
import { renderHtmlToVectorPdf } from './desktopBridge';
import {
  detectRepeatingHeaderFooterTexts,
  extractRichPdfLayout,
  normalizeHeaderFooterKey,
  type ExtractedPageImage,
  type ExtractedPageLayout,
  type ExtractedVectorLine,
  type RichTextSpan,
} from './pdfLayoutExtractor';

export type ImageToPdfFitMode = 'a4-fit' | 'a4-fill' | 'auto' | 'letter-fit';

function requireConversionCanvas2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas rendering context is unavailable.');
  }
  return ctx;
}

function decodeDataUrlBase64Bytes(dataUrl: string, label = 'encoded image'): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1).trim() : '';
  if (!base64) {
    throw new Error(`Invalid or empty ${label} payload.`);
  }
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export type ConversionProgressCallback = (pct: number, detail?: string) => void;

export interface ImagesToPdfOptions {
  fitMode?: ImageToPdfFitMode;
  marginPt?: number;
  quality?: number;
  preserveOriginalEncoding?: boolean;
  onProgress?: ConversionProgressCallback;
}

export interface PdfToDocxOptions {
  includeVisualOnScanned?: boolean;
  useOcr?: boolean;
  preservePageBreaks?: boolean;
  layoutMode?: 'flowing' | 'exact';
  ocrLang?: OcrLanguage;
  onProgress?: ConversionProgressCallback;
}

export interface PdfToXlsxOptions {
  mergeSheets?: boolean;
  useOcr?: boolean;
  tablesOnly?: boolean;
  ocrLang?: OcrLanguage;
  onProgress?: ConversionProgressCallback;
}

export interface PdfToPptxOptions {
  mode?: 'editable' | 'visual';
  useOcr?: boolean;
  ocrLang?: OcrLanguage;
  onProgress?: ConversionProgressCallback;
}

function isPngMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

function isJpegMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function readJpegExifOrientation(bytes: Uint8Array): number {
  if (!isJpegMagic(bytes) || bytes.length < 16) return 1;
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;
    if (
      marker === 0xe1 &&
      offset + 10 < bytes.length &&
      bytes[offset + 4] === 0x45 &&
      bytes[offset + 5] === 0x78 &&
      bytes[offset + 6] === 0x69 &&
      bytes[offset + 7] === 0x66
    ) {
      const tiffStart = offset + 10;
      const littleEndian = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49;
      const readU16 = (pos: number) =>
        littleEndian
          ? bytes[pos] | (bytes[pos + 1] << 8)
          : (bytes[pos] << 8) | bytes[pos + 1];
      const readU32 = (pos: number) =>
        littleEndian
          ? (bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16) | (bytes[pos + 3] << 24)) >>> 0
          : ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
      if (tiffStart + 8 <= bytes.length) {
        const ifdOffset = readU32(tiffStart + 4);
        const dirStart = tiffStart + ifdOffset;
        if (dirStart + 2 <= bytes.length) {
          const count = readU16(dirStart);
          for (let i = 0; i < count; i++) {
            const entry = dirStart + 2 + i * 12;
            if (entry + 12 > bytes.length) break;
            if (readU16(entry) === 0x0112) {
              return readU16(entry + 8) || 1;
            }
          }
        }
      }
      return 1;
    }
    offset += 2 + segLen;
  }
  return 1;
}

export async function imagesToPdf(
  files: File[],
  options?: ImagesToPdfOptions
): Promise<ArrayBuffer> {
  if (!files || files.length === 0) {
    throw new Error('Select at least one image file to convert to PDF.');
  }
  const fitMode: ImageToPdfFitMode = options?.fitMode || 'a4-fit';
  const quality = Math.max(0.6, Math.min(0.98, options?.quality ?? 0.92));
  const preserveOriginal = options?.preserveOriginalEncoding ?? true;
  const onProgress = options?.onProgress;
  const doc = await PDFDocument.create();

  for (let fileIdx = 0; fileIdx < files.length; fileIdx++) {
    const file = files[fileIdx];
    onProgress?.(
      Math.round((fileIdx / Math.max(1, files.length)) * 90),
      `Image ${fileIdx + 1} / ${files.length}`
    );
    const rawBuf = await file.arrayBuffer();
    const rawBytes = new Uint8Array(rawBuf);
    const isPng = isPngMagic(rawBytes);
    const isJpeg = isJpegMagic(rawBytes);
    const exifOrientation = isJpeg ? readJpegExifOrientation(rawBytes) : 1;

    let embedded;
    if (preserveOriginal && isPng) {
      embedded = await doc.embedPng(rawBytes);
    } else if (preserveOriginal && isJpeg && exifOrientation === 1) {
      embedded = await doc.embedJpg(rawBytes);
    } else {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error(`Unable to read image file "${file.name}".`));
        reader.readAsDataURL(file);
      });

      const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Image "${file.name}" is corrupted or unsupported.`));
        img.src = dataUrl;
      });

      const rawW = imgEl.naturalWidth || 800;
      const rawH = imgEl.naturalHeight || 1000;
      const maxDim = 2800;
      const downScale = Math.max(rawW, rawH) > maxDim ? maxDim / Math.max(rawW, rawH) : 1;

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(rawW * downScale));
      canvas.height = Math.max(1, Math.round(rawH * downScale));
      let jpgUrl = '';
      try {
        const ctx = requireConversionCanvas2d(canvas);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height);
        jpgUrl = canvas.toDataURL('image/jpeg', quality);
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }

      const bytes = decodeDataUrlBase64Bytes(jpgUrl, file.name);
      embedded = await doc.embedJpg(bytes);
    }

    if (fitMode === 'auto') {
      const widthPt = 595.28;
      const heightPt = (embedded.height / Math.max(1, embedded.width)) * widthPt;
      const page = doc.addPage([widthPt, heightPt]);
      page.drawImage(embedded, { x: 0, y: 0, width: widthPt, height: heightPt });
    } else {
      const isLandscape = embedded.width > embedded.height * 1.05;
      const baseW = fitMode === 'letter-fit' ? 612 : 595.28;
      const baseH = fitMode === 'letter-fit' ? 792 : 841.89;
      const pageW = isLandscape ? baseH : baseW;
      const pageH = isLandscape ? baseW : baseH;
      const margin =
        typeof options?.marginPt === 'number'
          ? Math.max(0, options.marginPt)
          : fitMode === 'a4-fill'
          ? 0
          : 24;
      const availW = Math.max(40, pageW - margin * 2);
      const availH = Math.max(40, pageH - margin * 2);
      const scale = Math.min(
        availW / Math.max(1, embedded.width),
        availH / Math.max(1, embedded.height)
      );
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;
      const page = doc.addPage([pageW, pageH]);
      page.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: rgb(1, 1, 1) });
      page.drawImage(embedded, {
        x: (pageW - drawW) / 2,
        y: (pageH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
  }
  onProgress?.(95, 'Saving PDF...');
  const out = await doc.save();
  onProgress?.(100);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

export async function pdfToImagesZip(
  pdfBytes: ArrayBuffer,
  format: 'image/png' | 'image/jpeg' | 'image/webp' = 'image/png',
  renderScale = 2,
  options?: { quality?: number; pageNumbers?: number[]; onProgress?: ConversionProgressCallback }
): Promise<{ zipBuffer: ArrayBuffer; previewImages: string[]; renderedPages: number[] }> {
  const pdf = await getSharedPdfDocument(pdfBytes);
  const count = pdf.numPages;

  const targetPages =
    options?.pageNumbers && options.pageNumbers.length > 0
      ? Array.from(
          new Set(options.pageNumbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= count))
        ).sort((a, b) => a - b)
      : Array.from({ length: count }, (_, i) => i + 1);

  const zip = new JSZip();
  const previewImages: string[] = [];
  const renderedPages: number[] = [];
  const ext = format === 'image/png' ? 'png' : format === 'image/webp' ? 'webp' : 'jpg';
  const quality = options?.quality ?? 0.92;
  const onProgress = options?.onProgress;

  for (let idx = 0; idx < targetPages.length; idx++) {
    const p = targetPages[idx];
    onProgress?.(
      Math.round((idx / Math.max(1, targetPages.length)) * 90),
      `Page ${idx + 1} / ${targetPages.length}`
    );
    const dataUrl = await renderPageToDataUrl(pdfBytes, p, renderScale, format, quality);
    previewImages.push(dataUrl);
    renderedPages.push(p);
    const base64 = dataUrl.split(',')[1];
    zip.file(`page-${String(p).padStart(3, '0')}.${ext}`, base64, { base64: true });
    if (idx % 6 === 5) await new Promise((r) => setTimeout(r, 0));
  }

  onProgress?.(94, 'Archiving...');
  const zipBuffer = await zip.generateAsync({ type: 'arraybuffer' });
  onProgress?.(100);
  return { zipBuffer, previewImages, renderedPages };
}

export async function splitPdfPagesAsZip(
  pdfBytes: ArrayBuffer,
  pageNumbers1Based: number[],
  baseName: string,
  onProgress?: ConversionProgressCallback
): Promise<ArrayBuffer> {
  const src = await PDFDocument.load(cloneBuffer(pdfBytes), { ignoreEncryption: true });
  assertPdfNotEncrypted(src);
  const totalPages = src.getPageCount();
  const validPages = Array.from(
    new Set(pageNumbers1Based.filter((n) => Number.isInteger(n) && n >= 1 && n <= totalPages))
  );
  if (validPages.length === 0) {
    throw new Error('No valid pages selected to split.');
  }
  const zip = new JSZip();
  const cleanBase = baseName.replace(/\.pdf$/i, '') || 'document';

  for (let idx = 0; idx < validPages.length; idx++) {
    const pageNum = validPages[idx];
    onProgress?.(
      Math.round((idx / Math.max(1, validPages.length)) * 90),
      `Page ${idx + 1} / ${validPages.length}`
    );
    const singleDoc = await PDFDocument.create();
    const [copied] = await singleDoc.copyPages(src, [pageNum - 1]);
    singleDoc.addPage(copied);
    const out = await singleDoc.save();
    zip.file(
      `${cleanBase}_page_${String(pageNum).padStart(3, '0')}.pdf`,
      out
    );
  }
  onProgress?.(95, 'Building ZIP...');
  const zipOut = await zip.generateAsync({ type: 'arraybuffer' });
  onProgress?.(100);
  return zipOut;
}

type PositionedSpan = RichTextSpan;

interface RowCell {
  x: number;
  right: number;
  fontSize: number;
  text: string;
  spans: PositionedSpan[];
}

interface ClusteredRow {
  avgY: number;
  topY: number;
  avgFontSize: number;
  spans: PositionedSpan[];
  cells: RowCell[];
  left: number;
  right: number;
  align: 'left' | 'center' | 'right';
}

interface ColInterval {
  left: number;
  right: number;
  center: number;
}

type PageBlock =
  | {
      kind: 'table';
      topY: number;
      bottomY: number;
      left: number;
      right: number;
      colWidths: number[];
      rows: Array<Array<{ text: string; spans: PositionedSpan[]; isNumeric: boolean; fillHex?: string }>>;
    }
  | {
      kind: 'image';
      topY: number;
      bottomY: number;
      image: ExtractedPageImage;
    }
  | {
      kind: 'paragraph';
      topY: number;
      bottomY: number;
      left: number;
      right: number;
      fontSize: number;
      align: 'left' | 'center' | 'right';
      isList: boolean;
      runs: Array<{
        text: string;
        bold: boolean;
        italics: boolean;
        fontTone: 'sans' | 'serif' | 'mono';
        fontSize: number;
        colorHex: string;
      }>;
    };

function splitRowIntoCells(spans: PositionedSpan[]): RowCell[] {
  const cells: RowCell[] = [];
  for (const sp of spans) {
    const clean = sp.str.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const prev = cells[cells.length - 1];
    const gap = prev ? sp.x - prev.right : Infinity;
    const joinThreshold = prev ? Math.max(prev.fontSize, sp.fontSize) * 1.15 : 0;
    if (prev && gap <= joinThreshold) {
      const needsSpace =
        gap > Math.min(sp.fontSize, prev.fontSize) * 0.16 &&
        !prev.text.endsWith(' ') &&
        !clean.startsWith(' ');
      prev.text = `${prev.text}${needsSpace ? ' ' : ''}${clean}`;
      prev.right = Math.max(prev.right, sp.right);
      prev.fontSize = Math.max(prev.fontSize, sp.fontSize);
      prev.spans.push(sp);
    } else {
      cells.push({
        x: sp.x,
        right: sp.right,
        fontSize: sp.fontSize,
        text: clean,
        spans: [sp],
      });
    }
  }
  return cells;
}

function inferRowAlignment(
  left: number,
  right: number,
  pageWidth: number
): 'left' | 'center' | 'right' {
  const contentW = right - left;
  if (contentW >= pageWidth * 0.74) return 'left';
  const leftMargin = Math.max(0, left);
  const rightMargin = Math.max(0, pageWidth - right);
  if (leftMargin > pageWidth * 0.14 && Math.abs(leftMargin - rightMargin) <= pageWidth * 0.1) {
    return 'center';
  }
  if (leftMargin > pageWidth * 0.45 && rightMargin <= pageWidth * 0.16) {
    return 'right';
  }
  return 'left';
}

function clusterSpansIntoRows(spans: PositionedSpan[], pageWidth = 595): ClusteredRow[] {
  const sorted = [...spans].sort((a, b) => a.baselineY - b.baselineY || a.x - b.x);
  const rawRows: Array<{ avgY: number; avgFontSize: number; spans: PositionedSpan[] }> = [];

  for (const sp of sorted) {
    const last = rawRows[rawRows.length - 1];
    if (
      last &&
      Math.abs(sp.baselineY - last.avgY) <=
        Math.max(2.6, Math.min(sp.fontSize, last.avgFontSize) * 0.45)
    ) {
      const n = last.spans.length;
      last.avgY = (last.avgY * n + sp.baselineY) / (n + 1);
      last.avgFontSize = (last.avgFontSize * n + sp.fontSize) / (n + 1);
      last.spans.push(sp);
    } else {
      rawRows.push({ avgY: sp.baselineY, avgFontSize: sp.fontSize, spans: [sp] });
    }
  }

  return rawRows
    .map((r) => {
      r.spans.sort((a, b) => a.x - b.x);
      const cells = splitRowIntoCells(r.spans);
      const left = r.spans.reduce((m, s) => Math.min(m, s.x), Infinity);
      const right = r.spans.reduce((m, s) => Math.max(m, s.right), -Infinity);
      const topY = r.spans.reduce((m, s) => Math.min(m, s.topY), r.avgY - r.avgFontSize * 0.85);
      return {
        avgY: r.avgY,
        topY,
        avgFontSize: r.avgFontSize,
        spans: r.spans,
        cells,
        left: Number.isFinite(left) ? left : 0,
        right: Number.isFinite(right) ? right : 0,
        align: inferRowAlignment(left, right, pageWidth),
      };
    })
    .filter((r) => r.cells.length > 0);
}

/**
 * Clusters horizontal cell intervals from multi-cell rows into clean non-overlapping column tracks.
 * Handles both left-aligned text columns and right-aligned numeric/currency columns accurately.
 */
function buildColumnIntervals(multiCellRows: RowCell[][]): ColInterval[] {
  const flat = multiCellRows.flat().sort((a, b) => a.x - b.x || a.right - b.right);
  const intervals: ColInterval[] = [];

  for (const cell of flat) {
    let bestIdx = -1;
    let bestScore = Infinity;

    for (let i = 0; i < intervals.length; i++) {
      const col = intervals[i];
      const overlap = Math.min(col.right, cell.right) - Math.max(col.left, cell.x);
      const minW = Math.max(4, Math.min(col.right - col.left, cell.right - cell.x));
      // Strong horizontal overlap OR tight left/right edge alignment (for right-aligned numbers)
      if (
        overlap > minW * 0.22 ||
        Math.abs(cell.x - col.left) <= 12 ||
        Math.abs(cell.right - col.right) <= 10
      ) {
        const score = Math.abs((cell.x + cell.right) / 2 - col.center);
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }

    if (bestIdx >= 0) {
      const c = intervals[bestIdx];
      c.left = Math.min(c.left, cell.x);
      c.right = Math.max(c.right, cell.right);
      c.center = (c.left + c.right) / 2;
    } else {
      intervals.push({
        left: cell.x,
        right: cell.right,
        center: (cell.x + cell.right) / 2,
      });
    }
  }

  intervals.sort((a, b) => a.left - b.left);
  // Merge intervals that ended up overlapping significantly after expansion
  const merged: ColInterval[] = [];
  for (const col of intervals) {
    const prev = merged[merged.length - 1];
    if (prev && col.left < prev.right - 4) {
      prev.left = Math.min(prev.left, col.left);
      prev.right = Math.max(prev.right, col.right);
      prev.center = (prev.left + prev.right) / 2;
    } else {
      merged.push({ ...col });
    }
  }
  return merged;
}

function matchCellToColumn(cell: RowCell, cols: ColInterval[]): number {
  let bestCol = 0;
  let bestScore = -Infinity;
  const cellCenter = (cell.x + cell.right) / 2;

  for (let i = 0; i < cols.length; i++) {
    const col = cols[i];
    const overlap = Math.min(col.right, cell.right) - Math.max(col.left, cell.x);
    if (overlap > 0) {
      const score = overlap * 10 - Math.abs(cellCenter - col.center);
      if (score > bestScore) {
        bestScore = score;
        bestCol = i;
      }
    } else {
      const dist = cell.right < col.left ? col.left - cell.right : cell.x - col.right;
      const score = -1000 - dist;
      if (score > bestScore) {
        bestScore = score;
        bestCol = i;
      }
    }
  }
  return bestCol;
}

function isBulletOrNumberedLine(text: string): boolean {
  return /^([•●○▪▫■◆➤➢✓✔\-*]\s+|(\d{1,3}|[a-zA-Z])[.)]\s+)/.test(text.trim());
}

function mergeSpansIntoStyledRuns(
  spans: PositionedSpan[]
): Array<{
  text: string;
  bold: boolean;
  italics: boolean;
  fontTone: 'sans' | 'serif' | 'mono';
  fontSize: number;
  colorHex: string;
}> {
  const runs: Array<{
    text: string;
    bold: boolean;
    italics: boolean;
    fontTone: 'sans' | 'serif' | 'mono';
    fontSize: number;
    colorHex: string;
  }> = [];
  let lastRight = -Infinity;

  for (const sp of spans) {
    const gap = lastRight === -Infinity ? 0 : sp.x - lastRight;
    let prefix = '';
    if (runs.length > 0 && lastRight !== -Infinity) {
      if (gap > sp.fontSize * 1.9) {
        prefix = '    ';
      } else if (
        gap > sp.fontSize * 0.16 &&
        !runs[runs.length - 1].text.endsWith(' ') &&
        !sp.str.startsWith(' ')
      ) {
        prefix = ' ';
      }
    }
    const piece = `${prefix}${sp.str}`;
    lastRight = Math.max(lastRight, sp.right);

    const roundedFs = Math.round(sp.fontSize * 2) / 2;
    const prev = runs[runs.length - 1];
    if (
      prev &&
      prev.bold === sp.isBold &&
      prev.italics === sp.isItalic &&
      prev.fontTone === sp.fontTone &&
      prev.colorHex === sp.colorHex &&
      Math.abs(prev.fontSize - roundedFs) <= 0.8
    ) {
      prev.text += piece;
    } else {
      runs.push({
        text: piece,
        bold: sp.isBold,
        italics: sp.isItalic,
        fontTone: sp.fontTone,
        fontSize: roundedFs,
        colorHex: sp.colorHex || '1E293B',
      });
    }
  }
  return runs.filter((r) => r.text.length > 0);
}

function buildColumnIntervalsWithLines(
  multiCellRows: RowCell[][],
  verticalLines: ExtractedVectorLine[] = []
): ColInterval[] {
  const cols = buildColumnIntervals(multiCellRows);
  if (cols.length >= 2 || verticalLines.length === 0 || multiCellRows.length === 0) {
    return cols;
  }
  // If vertical divider lines exist across the rows, split using unique vertical x coordinates
  const xs = Array.from(
    new Set(
      verticalLines
        .filter((l) => l.orientation === 'v' && Math.abs(l.y2 - l.y1) >= 24)
        .map((l) => Math.round(l.x1))
    )
  ).sort((a, b) => a - b);
  if (xs.length >= 3) {
    const derived: ColInterval[] = [];
    for (let i = 0; i < xs.length - 1; i++) {
      if (xs[i + 1] - xs[i] >= 16) {
        derived.push({ left: xs[i], right: xs[i + 1], center: (xs[i] + xs[i + 1]) / 2 });
      }
    }
    if (derived.length >= 2) return derived;
  }
  return cols;
}

function analyzePageBlocks(
  rows: ClusteredRow[],
  pageWidth: number,
  layout?: Pick<ExtractedPageLayout, 'lines' | 'rects'>
): PageBlock[] {
  const blocks: PageBlock[] = [];
  let idx = 0;
  const vLines = (layout?.lines || []).filter((l) => l.orientation === 'v');
  const shadedRects = layout?.rects || [];

  while (idx < rows.length) {
    if (rows[idx].cells.length >= 2) {
      let endIdx = idx + 1;
      while (endIdx < rows.length) {
        const yGap = rows[endIdx].avgY - rows[endIdx - 1].avgY;
        const maxGap = Math.max(rows[endIdx].avgFontSize, rows[endIdx - 1].avgFontSize) * 3.1;
        if (yGap > maxGap) break;
        if (rows[endIdx].cells.length >= 2) {
          endIdx++;
          continue;
        }
        if (
          endIdx + 1 < rows.length &&
          rows[endIdx + 1].cells.length >= 2 &&
          rows[endIdx + 1].avgY - rows[endIdx].avgY <= maxGap
        ) {
          endIdx++;
          continue;
        }
        break;
      }

      const candidateRows = rows.slice(idx, endIdx);
      const multiRows = candidateRows.filter((r) => r.cells.length >= 2);
      if (multiRows.length >= 2) {
        const cols = buildColumnIntervalsWithLines(
          multiRows.map((r) => r.cells),
          vLines
        );
        if (cols.length >= 2) {
          const tableRows = candidateRows.map((r) => {
            const matchingRect = shadedRects.find(
              (rect) =>
                rect.fillHex &&
                r.avgY >= rect.y - 2 &&
                r.avgY <= rect.y + rect.height + 2 &&
                rect.width >= (cols[cols.length - 1].right - cols[0].left) * 0.4
            );
            const rowCells: Array<{
              text: string;
              spans: PositionedSpan[];
              isNumeric: boolean;
              fillHex?: string;
            }> = Array.from({ length: cols.length }, () => ({
              text: '',
              spans: [],
              isNumeric: false,
              fillHex: matchingRect?.fillHex,
            }));
            for (const c of r.cells) {
              const ci = matchCellToColumn(c, cols);
              const existing = rowCells[ci];
              existing.text = existing.text ? `${existing.text} ${c.text}` : c.text;
              existing.spans.push(...c.spans);
              existing.isNumeric = /^[$(£€₹৳+\-]?[\d,]+(\.\d+)?%?\)?$/.test(existing.text.trim());
            }
            return rowCells;
          });

          const totalSpanW = Math.max(120, cols[cols.length - 1].right - cols[0].left);
          const colWidths = cols.map((c) =>
            Math.max(0.08, Math.max(24, c.right - c.left) / totalSpanW)
          );

          blocks.push({
            kind: 'table',
            topY: candidateRows[0].topY,
            bottomY: candidateRows[candidateRows.length - 1].avgY + 4,
            left: cols[0].left,
            right: cols[cols.length - 1].right,
            colWidths,
            rows: tableRows,
          });
          idx = endIdx;
          continue;
        }
      }
    }

    const paraRows: ClusteredRow[] = [rows[idx]];
    let j = idx + 1;
    while (j < rows.length) {
      const prev = paraRows[paraRows.length - 1];
      const next = rows[j];
      if (next.cells.length >= 2 && j + 1 < rows.length && rows[j + 1].cells.length >= 2) {
        break;
      }
      if (next.cells.length >= 3) break;

      const yGap = next.avgY - prev.avgY;
      const fs = Math.max(prev.avgFontSize, next.avgFontSize);
      const prevText = prev.cells.map((c) => c.text).join('  ').trim();
      const nextText = next.cells.map((c) => c.text).join('  ').trim();

      const sameFontScale = Math.abs(prev.avgFontSize - next.avgFontSize) <= 1.6;
      const closeLineGap = yGap <= fs * 1.65;
      const similarIndentOrCentered =
        (prev.align === 'center' && next.align === 'center') ||
        Math.abs(prev.left - next.left) <= 22;
      const endsWithTerminal = /[.!?:।]$/.test(prevText);
      const nextIsBullet = isBulletOrNumberedLine(nextText);
      const prevWasWideLine = prev.right >= pageWidth * 0.72;

      if (
        sameFontScale &&
        closeLineGap &&
        similarIndentOrCentered &&
        !nextIsBullet &&
        (!endsWithTerminal || prevWasWideLine) &&
        prev.cells.length === 1 &&
        next.cells.length === 1
      ) {
        paraRows.push(next);
        j++;
      } else {
        break;
      }
    }

    const combinedSpans: PositionedSpan[] = [];
    paraRows.forEach((pr, rIdx) => {
      if (rIdx > 0 && pr.spans.length > 0 && combinedSpans.length > 0) {
        const last = combinedSpans[combinedSpans.length - 1];
        const first = pr.spans[0];
        if (!last.str.endsWith(' ') && !first.str.startsWith(' ')) {
          combinedSpans.push({
            ...first,
            str: ' ',
            x: last.right,
            right: last.right + 2,
            width: 2,
          });
        }
      }
      combinedSpans.push(...pr.spans);
    });

    const runs = mergeSpansIntoStyledRuns(combinedSpans);
    const fullText = runs.map((r) => r.text).join('').trim();
    const maxFs = paraRows.reduce((m, r) => Math.max(m, r.avgFontSize), 10);
    const minLeft = paraRows.reduce((m, r) => Math.min(m, r.left), pageWidth);
    const maxRight = paraRows.reduce((m, r) => Math.max(m, r.right), 0);

    blocks.push({
      kind: 'paragraph',
      topY: paraRows[0].topY,
      bottomY: paraRows[paraRows.length - 1].avgY + 4,
      left: minLeft,
      right: maxRight,
      fontSize: maxFs,
      align: paraRows[0].align,
      isList: isBulletOrNumberedLine(fullText),
      runs,
    });
    idx = j;
  }

  return blocks;
}

function buildFlowBlocksForPage(page: ExtractedPageLayout, spans: PositionedSpan[]): PageBlock[] {
  if (page.columnGutterX !== null) {
    const gx = page.columnGutterX;
    const bannerTop: PositionedSpan[] = [];
    const leftSpans: PositionedSpan[] = [];
    const rightSpans: PositionedSpan[] = [];
    const footerSpans: PositionedSpan[] = [];

    const colTopMinY = spans
      .filter((s) => s.width <= page.width * 0.48)
      .reduce((m, s) => Math.min(m, s.topY), page.height);
    const colBotMaxY = spans
      .filter((s) => s.width <= page.width * 0.48)
      .reduce((m, s) => Math.max(m, s.baselineY), 0);

    for (const sp of spans) {
      if (sp.width > page.width * 0.48) {
        if (sp.baselineY <= colTopMinY + 24) bannerTop.push(sp);
        else if (sp.topY >= colBotMaxY - 24) footerSpans.push(sp);
        else leftSpans.push(sp);
      } else if (sp.right <= gx + 4) {
        leftSpans.push(sp);
      } else {
        rightSpans.push(sp);
      }
    }

    const colBlocks = [
      ...analyzePageBlocks(clusterSpansIntoRows(bannerTop, page.width), page.width, page),
      ...analyzePageBlocks(clusterSpansIntoRows(leftSpans, page.width), page.width, page),
      ...analyzePageBlocks(clusterSpansIntoRows(rightSpans, page.width), page.width, page),
      ...analyzePageBlocks(clusterSpansIntoRows(footerSpans, page.width), page.width, page),
    ];
    return colBlocks;
  }

  const rows = clusterSpansIntoRows(spans, page.width);
  const textBlocks = analyzePageBlocks(rows, page.width, page);
  if (page.images.length === 0) return textBlocks;

  const imageBlocks: PageBlock[] = page.images.map((image) => ({
    kind: 'image',
    topY: image.y,
    bottomY: image.y + image.height,
    image,
  }));
  return [...textBlocks, ...imageBlocks].sort((a, b) => a.topY - b.topY);
}

function mapToneToWordFont(tone: 'sans' | 'serif' | 'mono'): string {
  if (tone === 'serif') return 'Times New Roman';
  if (tone === 'mono') return 'Courier New';
  return 'Calibri';
}

function uint8ArrayFromDataUrl(dataUrl: string): Uint8Array {
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function pdfToDocxBytes(
  pdfBytes: ArrayBuffer,
  title: string,
  options?: PdfToDocxOptions
): Promise<{ buffer: ArrayBuffer; extractedChars: number; ocrUsed: boolean }> {
  const includeVisualOnScanned = options?.includeVisualOnScanned ?? true;
  const useOcr = options?.useOcr ?? false;
  const preservePageBreaks = options?.preservePageBreaks ?? true;
  const layoutMode = options?.layoutMode ?? 'flowing';
  const ocrLang: OcrLanguage = options?.ocrLang ?? 'eng+ben';
  const onProgress = options?.onProgress;

  onProgress?.(8, 'Analyzing PDF layout...');
  const pages = await extractRichPdfLayout(pdfBytes, { extractImages: true });
  const { headerTexts, footerTexts } = detectRepeatingHeaderFooterTexts(pages);

  const allFontSizes: number[] = [];
  let extractedChars = 0;
  let ocrUsed = false;
  let detectedHeaderLabel = '';
  let detectedFooterLabel = '';

  for (const pg of pages) {
    for (const sp of pg.spans) {
      extractedChars += sp.str.trim().length;
      allFontSizes.push(Math.round(sp.fontSize * 2) / 2);
    }
  }
  allFontSizes.sort((a, b) => a - b);
  const bodySize =
    allFontSizes.length > 0 ? allFontSizes[Math.floor(allFontSizes.length * 0.5)] : 11;

  const children: Array<Paragraph | Table> = [];
  const cleanDocTitle = title.replace(/\.pdf$/i, '');
  let ocrSession: OcrWorkerSession | null = null;

  try {
    for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
      onProgress?.(
        15 + Math.round((pageIdx / Math.max(1, pages.length)) * 75),
        `Page ${pageIdx + 1} / ${pages.length}`
      );
      const page = pages[pageIdx];
      if (pageIdx > 0 && preservePageBreaks) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }

      // Separate repeating running header/footer bands cleanly on multi-page docs
      const bodySpans = page.spans.filter((sp) => {
        const key = normalizeHeaderFooterKey(sp.str);
        if (sp.baselineY <= page.height * 0.1 && headerTexts.has(key)) {
          if (!detectedHeaderLabel) detectedHeaderLabel = sp.str.trim();
          return false;
        }
        if (sp.topY >= page.height * 0.9 && footerTexts.has(key)) {
          if (!detectedFooterLabel && !/^\d+$/.test(sp.str.trim())) {
            detectedFooterLabel = sp.str.trim();
          }
          return false;
        }
        return true;
      });

      if (bodySpans.length === 0 && page.images.length === 0) {
        if (useOcr) {
          const canvas = document.createElement('canvas');
          try {
            if (!ocrSession) {
              ocrSession = await createOcrWorkerSession(ocrLang);
            }
            await renderPageToCanvas(pdfBytes, page.pageNumber, canvas, 2);
            const ocrText = await ocrSession.recognize(canvas);
            if (ocrText.trim()) {
              ocrUsed = true;
              extractedChars += ocrText.trim().length;
              ocrText
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter(Boolean)
                .forEach((line) => {
                  children.push(
                    new Paragraph({
                      spacing: { after: 120, line: 276 },
                      children: [
                        new TextRun({
                          text: line,
                          font: 'Calibri',
                          size: 22,
                        }),
                      ],
                    })
                  );
                });
            }
          } catch {
            // ignore OCR error on page
          } finally {
            canvas.width = 0;
            canvas.height = 0;
          }
        }

        if (includeVisualOnScanned) {
          try {
            const imgUrl = await renderPageToDataUrl(pdfBytes, page.pageNumber, 2, 'image/jpeg');
            const { width, height } = await measureImageDataUrlSize(imgUrl);
            const targetW = 580;
            const targetH = Math.min(760, Math.round((height / Math.max(1, width)) * targetW));
            children.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new ImageRun({
                    data: uint8ArrayFromDataUrl(imgUrl),
                    transformation: { width: targetW, height: targetH },
                    type: 'jpg',
                  }),
                ],
              })
            );
          } catch {
            children.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: `(Page ${page.pageNumber}: Scanned graphic page)`,
                    italics: true,
                    color: '64748B',
                  }),
                ],
              })
            );
          }
        } else if (!useOcr) {
          children.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: `(Page ${page.pageNumber}: No extractable text — enable OCR or visual fallback for scanned pages)`,
                  italics: true,
                  color: '64748B',
                }),
              ],
            })
          );
        }
        continue;
      }

      const blocks =
        layoutMode === 'exact'
          ? [
              ...analyzePageBlocks(clusterSpansIntoRows(bodySpans, page.width), page.width, page),
              ...page.images.map(
                (image): PageBlock => ({
                  kind: 'image',
                  topY: image.y,
                  bottomY: image.y + image.height,
                  image,
                })
              ),
            ].sort((a, b) => a.topY - b.topY)
          : buildFlowBlocksForPage(page, bodySpans);

      if (
        pageIdx === 0 &&
        blocks.length > 0 &&
        blocks[0].kind === 'paragraph' &&
        blocks[0].fontSize < bodySize * 1.35
      ) {
        children.push(
          new Paragraph({
            text: cleanDocTitle,
            heading: HeadingLevel.HEADING_1,
            spacing: { after: 180 },
          })
        );
      }

      for (const blk of blocks) {
        if (blk.kind === 'image') {
          try {
            const imgData = uint8ArrayFromDataUrl(blk.image.dataUrl);
            const maxImgW = 520;
            const scale = blk.image.width > maxImgW ? maxImgW / blk.image.width : 1;
            const drawW = Math.max(48, Math.round(blk.image.width * scale * 1.25));
            const drawH = Math.max(36, Math.round(blk.image.height * scale * 1.25));
            children.push(
              new Paragraph({
                alignment:
                  blk.image.x > page.width * 0.2 ? AlignmentType.CENTER : AlignmentType.LEFT,
                spacing: { before: 80, after: 120 },
                children: [
                  new ImageRun({
                    data: imgData,
                    transformation: { width: Math.min(560, drawW), height: Math.min(680, drawH) },
                    type: 'jpg',
                  }),
                ],
              })
            );
          } catch {
            // Skip invalid image
          }
          continue;
        }

        if (blk.kind === 'table') {
          const totalDxa = 9360;
          const colSum = blk.colWidths.reduce((s, w) => s + w, 0) || 1;
          const dxaWidths = blk.colWidths.map((w) =>
            Math.max(600, Math.round((w / colSum) * totalDxa))
          );

          const tableRows = blk.rows.map((r, rIdx) => {
            const isHeader = rIdx === 0;
            const defaultFill = isHeader ? 'EFF6FF' : rIdx % 2 === 1 ? 'FFFFFF' : 'F8FAFC';

            return new TableRow({
              tableHeader: isHeader,
              children: r.map((cell, cIdx) => {
                const fillColor = cell.fillHex || defaultFill;
                const cellRuns = cell.spans.length
                  ? mergeSpansIntoStyledRuns(cell.spans).map(
                      (run) =>
                        new TextRun({
                          text: run.text,
                          bold: isHeader || run.bold,
                          italics: run.italics,
                          font: mapToneToWordFont(run.fontTone),
                          size: Math.max(16, Math.min(28, Math.round(run.fontSize * 2))),
                          color: run.colorHex !== '1E293B' ? run.colorHex : isHeader ? '142B4A' : '1E293B',
                        })
                    )
                  : [
                      new TextRun({
                        text: cell.text || ' ',
                        bold: isHeader,
                        font: 'Calibri',
                        size: 20,
                        color: isHeader ? '142B4A' : '1E293B',
                      }),
                    ];

                return new TableCell({
                  width: { size: dxaWidths[cIdx] || 1500, type: WidthType.DXA },
                  shading: { fill: fillColor, type: ShadingType.CLEAR },
                  margins: { top: 80, bottom: 80, left: 110, right: 110 },
                  borders: {
                    top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                    left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                    right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                  },
                  children: [
                    new Paragraph({
                      alignment:
                        cell.isNumeric && !isHeader ? AlignmentType.RIGHT : AlignmentType.LEFT,
                      spacing: { after: 0, before: 0 },
                      children: cellRuns,
                    }),
                  ],
                });
              }),
            });
          });

          children.push(
            new Table({
              width: { size: totalDxa, type: WidthType.DXA },
              rows: tableRows,
            })
          );
          children.push(new Paragraph({ spacing: { after: 100 }, text: '' }));
          continue;
        }

        const plainText = blk.runs.map((r) => r.text).join('').trim();
        if (!plainText) continue;

        const alignEnum =
          blk.align === 'center'
            ? AlignmentType.CENTER
            : blk.align === 'right'
            ? AlignmentType.RIGHT
            : AlignmentType.LEFT;

        const allBold = blk.runs.every((r) => r.bold || !r.text.trim());
        const isMajorHeading = blk.fontSize >= bodySize * 1.48 && plainText.length <= 130;
        const isSubHeading =
          (blk.fontSize >= bodySize * 1.18 || (allBold && plainText.length <= 85 && !blk.isList)) &&
          plainText.length <= 130;

        if (isMajorHeading) {
          children.push(
            new Paragraph({
              heading: HeadingLevel.HEADING_2,
              alignment: alignEnum,
              spacing: { before: 160, after: 100 },
              children: blk.runs.map(
                (r) =>
                  new TextRun({
                    text: r.text,
                    bold: true,
                    italics: r.italics,
                    font: mapToneToWordFont(r.fontTone),
                    size: Math.max(24, Math.min(48, Math.round(r.fontSize * 2))),
                    color: r.colorHex !== '1E293B' ? r.colorHex : '142B4A',
                  })
              ),
            })
          );
        } else if (isSubHeading) {
          children.push(
            new Paragraph({
              heading: HeadingLevel.HEADING_3,
              alignment: alignEnum,
              spacing: { before: 120, after: 80 },
              children: blk.runs.map(
                (r) =>
                  new TextRun({
                    text: r.text,
                    bold: true,
                    italics: r.italics,
                    font: mapToneToWordFont(r.fontTone),
                    size: Math.max(20, Math.min(36, Math.round(r.fontSize * 2))),
                    color: r.colorHex || '1E293B',
                  })
              ),
            })
          );
        } else {
          children.push(
            new Paragraph({
              alignment: alignEnum,
              indent: blk.isList ? { left: 360, hanging: 180 } : undefined,
              spacing: { after: 110, line: 276 },
              children: blk.runs.map(
                (r) =>
                  new TextRun({
                    text: r.text,
                    bold: r.bold,
                    italics: r.italics,
                    font: mapToneToWordFont(r.fontTone),
                    size: Math.max(16, Math.min(32, Math.round(r.fontSize * 2))),
                    color: r.colorHex || '1E293B',
                  })
              ),
            })
          );
        }
      }
    }
  } finally {
    await ocrSession?.terminate().catch(() => {});
  }

  const docx = new Document({
    title: cleanDocTitle,
    creator: 'PDF MASTER',
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1080, bottom: 1080, left: 1080, right: 1080 },
          },
        },
        ...(detectedHeaderLabel
          ? {
              headers: {
                default: new Header({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      children: [
                        new TextRun({
                          text: detectedHeaderLabel,
                          font: 'Calibri',
                          size: 18,
                          color: '64748B',
                        }),
                      ],
                    }),
                  ],
                }),
              },
            }
          : {}),
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  ...(detectedFooterLabel
                    ? [
                        new TextRun({
                          text: `${detectedFooterLabel}   `,
                          font: 'Calibri',
                          size: 18,
                          color: '64748B',
                        }),
                      ]
                    : []),
                  new TextRun({
                    children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES],
                    font: 'Calibri',
                    size: 18,
                    color: '64748B',
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
  onProgress?.(94, 'Packaging DOCX...');
  const blob = await Packer.toBlob(docx);
  const outBuf = await blob.arrayBuffer();
  onProgress?.(100);
  return { buffer: outBuf, extractedChars, ocrUsed };
}

interface ParsedExcelCell {
  value: string | number;
  numFmt?: string;
}

function parseExcelCellValue(raw: string): ParsedExcelCell {
  const trimmed = raw.trim();
  if (!trimmed) return { value: '' };

  // Preserve phone numbers / IDs with leading zeros like "017123456" as text
  if (/^0\d+$/.test(trimmed)) return { value: trimmed };

  // ISO dates YYYY-MM-DD -> Excel serial date with date numFmt
  const isoDateMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateMatch) {
    const y = Number(isoDateMatch[1]);
    const m = Number(isoDateMatch[2]);
    const d = Number(isoDateMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const utcMs = Date.UTC(y, m - 1, d);
      const excelSerial = Math.round((utcMs - Date.UTC(1899, 11, 30)) / 86400000);
      if (Number.isFinite(excelSerial) && excelSerial > 0) {
        return { value: excelSerial, numFmt: 'yyyy-mm-dd' };
      }
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const slashDateMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (slashDateMatch) {
    const a = Number(slashDateMatch[1]);
    const b = Number(slashDateMatch[2]);
    const y = Number(slashDateMatch[3]);
    const month = b <= 12 && a > 12 ? b : a <= 12 ? a : b;
    const day = b <= 12 && a > 12 ? a : a <= 12 ? b : a;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && y >= 1900 && y <= 2100) {
      const utcMs = Date.UTC(y, month - 1, day);
      const excelSerial = Math.round((utcMs - Date.UTC(1899, 11, 30)) / 86400000);
      if (Number.isFinite(excelSerial) && excelSerial > 0) {
        return { value: excelSerial, numFmt: 'yyyy-mm-dd' };
      }
    }
  }

  // Percentage: e.g. "12.5%" or "-4%"
  const pctMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*%$/);
  if (pctMatch) {
    const n = Number(pctMatch[1]);
    if (Number.isFinite(n)) return { value: n / 100, numFmt: '0.0%' };
  }

  // Parenthesized accounting negative e.g. "(1,234.50)" or "($1,234.50)"
  const parenNeg = trimmed.match(
    /^\(\s*([$€£₹৳])?\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*\)$/
  );
  if (parenNeg) {
    const n = Number(parenNeg[2].replace(/,/g, ''));
    if (Number.isFinite(n)) {
      return {
        value: -n,
        numFmt: parenNeg[1] ? `${parenNeg[1]}#,##0.00` : '#,##0.00',
      };
    }
  }

  // Currency values e.g. "$1,200.50", "৳ 500", "-$45.00"
  const curMatch = trimmed.match(
    /^(-?)\s*([$€£₹৳])\s*(-?\d{1,3}(?:,\d{3})*(?:\.\d+)?|-?\d+(?:\.\d+)?)$/
  );
  if (curMatch) {
    const sign = curMatch[1] === '-' || curMatch[3].startsWith('-') ? -1 : 1;
    const rawNum = curMatch[3].replace(/^-/, '').replace(/,/g, '');
    const n = Number(rawNum);
    if (Number.isFinite(n)) {
      return {
        value: sign * n,
        numFmt: `${curMatch[2]}#,##0.00`,
      };
    }
  }

  // Comma-grouped integers/decimals
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed.replace(/,/g, ''));
    if (Number.isFinite(n)) {
      return { value: n, numFmt: trimmed.includes('.') ? '#,##0.00' : '#,##0' };
    }
  }

  // Plain integer/decimal
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    if (Number.isFinite(n)) return { value: n };
  }

  return { value: trimmed };
}

function buildSheetFromRows(parsedRows: Array<Array<ParsedExcelCell>>): XLSX.WorkSheet {
  const aoa =
    parsedRows.length > 0
      ? parsedRows.map((r) => r.map((c) => c.value))
      : [['No tabular text detected']];
  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Apply number/currency/percentage/date formatting cleanly to individual cells
  parsedRows.forEach((row, rIdx) => {
    row.forEach((cell, cIdx) => {
      if (cell.numFmt && typeof cell.value === 'number') {
        const ref = XLSX.utils.encode_cell({ r: rIdx, c: cIdx });
        if (ws[ref]) {
          ws[ref].z = cell.numFmt;
        }
      }
    });
  });

  const maxCols = Math.max(...aoa.map((r) => r.length), 1);
  ws['!cols'] = Array.from({ length: maxCols }, (_, cIdx) => {
    const longest = aoa.reduce((max, r) => Math.max(max, String(r[cIdx] ?? '').length), 8);
    return { wch: Math.min(52, Math.max(11, longest + 3)) };
  });

  // Merge single-cell title banner rows across the detected table width
  if (maxCols >= 2) {
    const merges: XLSX.Range[] = [];
    for (let rIdx = 0; rIdx < aoa.length; rIdx++) {
      const nonEmpty = aoa[rIdx].filter((v) => v !== '' && v !== undefined && v !== null);
      if (
        nonEmpty.length === 1 &&
        aoa[rIdx][0] !== '' &&
        rIdx + 1 < aoa.length &&
        aoa[rIdx + 1].filter((v) => v !== '').length >= 2
      ) {
        merges.push({ s: { r: rIdx, c: 0 }, e: { r: rIdx, c: maxCols - 1 } });
      }
    }
    if (merges.length > 0) {
      ws['!merges'] = merges;
    }
  }

  // Enable Excel AutoFilter + frozen header row when tabular rows have >= 2 columns & >= 2 rows
  if (maxCols >= 2 && aoa.length >= 2) {
    const headerIdx = aoa.findIndex((r) => r.filter((v) => v !== '').length >= 2);
    if (headerIdx >= 0 && headerIdx < aoa.length - 1) {
      ws['!autofilter'] = {
        ref: XLSX.utils.encode_range({
          s: { r: headerIdx, c: 0 },
          e: { r: aoa.length - 1, c: maxCols - 1 },
        }),
      };
      (ws as Record<string, unknown>)['!views'] = [
        { state: 'frozen', ySplit: headerIdx + 1 },
      ];
    }
  }
  return ws;
}

export async function pdfToXlsxBytes(
  pdfBytes: ArrayBuffer,
  options?: PdfToXlsxOptions
): Promise<{ buffer: ArrayBuffer; extractedChars: number; ocrUsed: boolean }> {
  const mergeSheets = options?.mergeSheets ?? false;
  const useOcr = options?.useOcr ?? false;
  const tablesOnly = options?.tablesOnly ?? false;
  const ocrLang: OcrLanguage = options?.ocrLang ?? 'eng+ben';
  const onProgress = options?.onProgress;

  onProgress?.(10, 'Scanning tables...');
  const pages = await extractRichPdfLayout(pdfBytes, { extractImages: false });
  const wb = XLSX.utils.book_new();
  let extractedChars = 0;
  let ocrUsed = false;

  const combinedRows: Array<Array<ParsedExcelCell>> = [];
  let ocrSession: OcrWorkerSession | null = null;

  try {
    for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
      const page = pages[pageIdx];
      onProgress?.(
        18 + Math.round((pageIdx / Math.max(1, pages.length)) * 74),
        `Page ${pageIdx + 1} / ${pages.length}`
      );
      const rows = clusterSpansIntoRows(page.spans, page.width);
      let pageParsedRows: Array<Array<ParsedExcelCell>> = [];

      if (rows.length > 0) {
        rows.forEach((r) =>
          r.cells.forEach((c) => {
            extractedChars += c.text.length;
          })
        );

        const multiCellRows = rows.filter((r) => r.cells.length >= 2).map((r) => r.cells);
        const vLines = page.lines.filter((l) => l.orientation === 'v');
        const colIntervals = buildColumnIntervalsWithLines(multiCellRows, vLines);

        const candidateRows = tablesOnly
          ? rows.filter((r) => r.cells.length >= 2 || colIntervals.length >= 2)
          : rows;

        pageParsedRows = candidateRows
          .filter((row) => !tablesOnly || row.cells.length >= 2)
          .map((row) => {
            if (colIntervals.length <= 1 || row.cells.length === 1) {
              if (row.cells.length === 1 && colIntervals.length > 1) {
                const ci = matchCellToColumn(row.cells[0], colIntervals);
                const arr: ParsedExcelCell[] = Array.from({ length: ci + 1 }, () => ({
                  value: '',
                }));
                const targetIdx =
                  row.cells[0].right - row.cells[0].x > page.width * 0.45 ? 0 : ci;
                arr[targetIdx] = parseExcelCellValue(row.cells[0].text);
                return arr;
              }
              return row.cells.map((c) => parseExcelCellValue(c.text));
            }

            const rowArr: Array<{ raw: string }> = Array.from(
              { length: colIntervals.length },
              () => ({ raw: '' })
            );
            for (const cell of row.cells) {
              const ci = matchCellToColumn(cell, colIntervals);
              rowArr[ci].raw = rowArr[ci].raw ? `${rowArr[ci].raw} ${cell.text}` : cell.text;
            }
            const parsed = rowArr.map((c) => parseExcelCellValue(c.raw));
            while (parsed.length > 1 && parsed[parsed.length - 1].value === '') {
              parsed.pop();
            }
            return parsed;
          });
      } else if (useOcr) {
        const canvas = document.createElement('canvas');
        try {
          if (!ocrSession) {
            ocrSession = await createOcrWorkerSession(ocrLang);
          }
          await renderPageToCanvas(pdfBytes, page.pageNumber, canvas, 2);
          const ocrText = await ocrSession.recognize(canvas);
          if (ocrText.trim()) {
            ocrUsed = true;
            extractedChars += ocrText.trim().length;
            pageParsedRows = ocrText
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line) =>
                line.split(/\s{2,}|\t+/).map((col) => parseExcelCellValue(col))
              )
              .filter((r) => !tablesOnly || r.length >= 2);
          }
        } catch {
          // leave empty fallback message
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      }

      if (mergeSheets) {
        if (pages.length > 1) {
          combinedRows.push([{ value: `--- Page ${page.pageNumber} ---` }]);
        }
        if (pageParsedRows.length > 0) {
          combinedRows.push(...pageParsedRows);
        } else {
          combinedRows.push([{ value: `(Page ${page.pageNumber}: No tabular text detected)` }]);
        }
        combinedRows.push([]);
      } else {
        const ws = buildSheetFromRows(pageParsedRows);
        XLSX.utils.book_append_sheet(wb, ws, `Page_${page.pageNumber}`.slice(0, 31));
      }
    }
  } finally {
    await ocrSession?.terminate().catch(() => {});
  }

  if (mergeSheets) {
    const ws = buildSheetFromRows(combinedRows);
    XLSX.utils.book_append_sheet(wb, ws, 'All_Pages');
  }

  onProgress?.(95, 'Writing XLSX...');
  const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  onProgress?.(100);
  return { buffer, extractedChars, ocrUsed };
}

function measureImageDataUrlSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () =>
      resolve({
        width: img.naturalWidth || 1200,
        height: img.naturalHeight || 900,
      });
    img.onerror = () => resolve({ width: 1200, height: 900 });
    img.src = dataUrl;
  });
}

function escapeXmlAttr(str: string): string {
  return str
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeXmlText(str: string): string {
  return str
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function mapToneToPptxFont(tone: 'sans' | 'serif' | 'mono'): string {
  if (tone === 'serif') return 'Georgia';
  if (tone === 'mono') return 'Courier New';
  return 'Calibri';
}

export async function pdfToPptxBytes(
  pdfBytes: ArrayBuffer,
  options?: PdfToPptxOptions
): Promise<{ buffer: ArrayBuffer; slideCount: number; editableBlocks: number }> {
  const mode = options?.mode ?? 'editable';
  const useOcr = options?.useOcr ?? false;
  const ocrLang: OcrLanguage = options?.ocrLang ?? 'eng+ben';
  const onProgress = options?.onProgress;

  onProgress?.(8, 'Reading slides...');
  const pages = await extractRichPdfLayout(pdfBytes, { extractImages: mode === 'editable' });
  const firstPage = pages[0] || {
    pageNumber: 1,
    width: 792,
    height: 612,
    spans: [],
    lines: [],
    rects: [],
    images: [],
    columnGutterX: null,
  };
  const isFirstLandscape = firstPage.width >= firstPage.height;
  const slideW = isFirstLandscape ? 12192000 : 6858000;
  const slideH = Math.max(
    4572000,
    Math.min(13716000, Math.round((firstPage.height / Math.max(1, firstPage.width)) * slideW))
  );

  const zip = new JSZip();
  const slideCount = Math.max(1, pages.length);
  let editableBlocks = 0;

  if (mode === 'visual') {
    const { previewImages } = await pdfToImagesZip(pdfBytes, 'image/jpeg', 2.2, {
      onProgress: (p, d) => onProgress?.(Math.min(92, Math.round(p * 0.92)), d),
    });
    const dimsList = await Promise.all(previewImages.map((url) => measureImageDataUrlSize(url)));

    zip.file(
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  ${previewImages
    .map(
      (_, i) =>
        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    )
    .join('\n  ')}
</Types>`
    );

    zip.file(
      '_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`
    );

    zip.file(
      'ppt/presentation.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldIdLst>
    ${previewImages.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('\n    ')}
  </p:sldIdLst>
  <p:sldSz cx="${slideW}" cy="${slideH}" type="custom"/>
  <p:notesSz cx="${slideH}" cy="${slideW}"/>
</p:presentation>`
    );

    zip.file(
      'ppt/_rels/presentation.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${previewImages
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`
    )
    .join('\n  ')}
</Relationships>`
    );

    previewImages.forEach((imgDataUrl, i) => {
      const idx = i + 1;
      const b64 = imgDataUrl.split(',')[1];
      const { width, height } = dimsList[i] || { width: 1200, height: 900 };
      const ratio = Math.min(slideW / Math.max(1, width), slideH / Math.max(1, height));
      const drawCx = Math.max(1, Math.round(width * ratio));
      const drawCy = Math.max(1, Math.round(height * ratio));
      const offX = Math.max(0, Math.round((slideW - drawCx) / 2));
      const offY = Math.max(0, Math.round((slideH - drawCy) / 2));

      zip.file(`ppt/media/image${idx}.jpg`, b64, { base64: true });
      zip.file(
        `ppt/slides/slide${idx}.xml`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:pic>
        <p:nvPicPr><p:cNvPr id="2" name="SlideImage${idx}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
        <p:spPr>
          <a:xfrm><a:off x="${offX}" y="${offY}"/><a:ext cx="${drawCx}" cy="${drawCy}"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
      </p:pic>
    </p:spTree>
  </p:cSld>
</p:sld>`
      );
      zip.file(
        `ppt/slides/_rels/slide${idx}.xml.rels`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${idx}.jpg"/>
</Relationships>`
      );
    });

    const buffer = await zip.generateAsync({ type: 'arraybuffer' });
    return { buffer, slideCount: previewImages.length, editableBlocks: 0 };
  }

  let hasAnyImage = false;
  let ocrSession: OcrWorkerSession | null = null;
  let globalMediaIdx = 0;

  try {
    for (let pIdx = 0; pIdx < pages.length; pIdx++) {
      onProgress?.(
        15 + Math.round((pIdx / Math.max(1, pages.length)) * 78),
        `Slide ${pIdx + 1} / ${pages.length}`
      );
      const page = pages[pIdx];
      const slideIdx = pIdx + 1;
      const rows = clusterSpansIntoRows(page.spans, page.width);
      const scaleToSlide = Math.min(
        slideW / Math.max(1, page.width),
        slideH / Math.max(1, page.height)
      );
      const offsetX = Math.round((slideW - page.width * scaleToSlide) / 2);
      const offsetY = Math.round((slideH - page.height * scaleToSlide) / 2);

      const shapesXml: string[] = [];
      const relEntries: string[] = [];
      let nextRelIdx = 1;
      let nextShapeId = 2;

      if (rows.length === 0 && page.images.length === 0) {
        hasAnyImage = true;
        const imgUrl = await renderPageToDataUrl(pdfBytes, page.pageNumber, 2, 'image/jpeg');
        const { width, height } = await measureImageDataUrlSize(imgUrl);
        const b64 = imgUrl.split(',')[1];
        const mediaName = `image${++globalMediaIdx}.jpg`;
        const rId = `rId${nextRelIdx++}`;
        zip.file(`ppt/media/${mediaName}`, b64, { base64: true });
        relEntries.push(
          `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${mediaName}"/>`
        );

        const ratio = Math.min(slideW / Math.max(1, width), slideH / Math.max(1, height));
        const drawCx = Math.max(1, Math.round(width * ratio));
        const drawCy = Math.max(1, Math.round(height * ratio));
        const picX = Math.max(0, Math.round((slideW - drawCx) / 2));
        const picY = Math.max(0, Math.round((slideH - drawCy) / 2));

        shapesXml.push(`
      <p:pic>
        <p:nvPicPr><p:cNvPr id="${nextShapeId++}" name="ScannedSlide${slideIdx}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
        <p:spPr>
          <a:xfrm><a:off x="${picX}" y="${picY}"/><a:ext cx="${drawCx}" cy="${drawCy}"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
      </p:pic>`);

        if (useOcr) {
          const canvas = document.createElement('canvas');
          try {
            if (!ocrSession) {
              ocrSession = await createOcrWorkerSession(ocrLang);
            }
            await renderPageToCanvas(pdfBytes, page.pageNumber, canvas, 2);
            const ocrText = await ocrSession.recognize(canvas);
            if (ocrText.trim()) {
              editableBlocks++;
              const paras = ocrText
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter(Boolean)
                .map(
                  (l) =>
                    `<a:p><a:r><a:rPr lang="en-US" sz="1200"><a:solidFill><a:srgbClr val="1E293B"/></a:solidFill></a:rPr><a:t>${escapeXmlText(l)}</a:t></a:r></a:p>`
                )
                .join('');
              shapesXml.push(`
      <p:sp>
        <p:nvSpPr><p:cNvPr id="${nextShapeId++}" name="OcrTextBox${slideIdx}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="457200" y="457200"/><a:ext cx="${Math.max(914400, slideW - 914400)}" cy="${Math.max(914400, slideH - 914400)}"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          <a:solidFill><a:srgbClr val="FFFFFF"><a:alpha val="88000"/></a:srgbClr></a:solidFill>
        </p:spPr>
        <p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${paras}</p:txBody>
      </p:sp>`);
            }
          } catch {
            // ignore OCR error
          } finally {
            canvas.width = 0;
            canvas.height = 0;
          }
        }
      } else {
        // Render background shaded card rects before foreground text/tables
        for (const rect of page.rects.slice(0, 12)) {
          if (!rect.fillHex) continue;
          const rX = Math.max(0, Math.round(offsetX + rect.x * scaleToSlide));
          const rY = Math.max(0, Math.round(offsetY + rect.y * scaleToSlide));
          const rW = Math.max(120000, Math.round(rect.width * scaleToSlide));
          const rH = Math.max(100000, Math.round(rect.height * scaleToSlide));
          shapesXml.push(`
      <p:sp>
        <p:nvSpPr><p:cNvPr id="${nextShapeId++}" name="CardShape${slideIdx}_${nextShapeId}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="${rX}" y="${rY}"/><a:ext cx="${rW}" cy="${rH}"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          <a:solidFill><a:srgbClr val="${rect.fillHex}"/></a:solidFill>
          ${rect.strokeHex ? `<a:ln w="12700"><a:solidFill><a:srgbClr val="${rect.strokeHex}"/></a:solidFill></a:ln>` : '<a:ln><a:noFill/></a:ln>'}
        </p:spPr>
      </p:sp>`);
        }

        // Embed extracted figures/photos as movable PowerPoint pictures
        for (const img of page.images) {
          hasAnyImage = true;
          editableBlocks++;
          const b64 = img.dataUrl.split(',')[1] || '';
          const mediaName = `image${++globalMediaIdx}.jpg`;
          const rId = `rId${nextRelIdx++}`;
          zip.file(`ppt/media/${mediaName}`, b64, { base64: true });
          relEntries.push(
            `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${mediaName}"/>`
          );
          const picX = Math.max(0, Math.round(offsetX + img.x * scaleToSlide));
          const picY = Math.max(0, Math.round(offsetY + img.y * scaleToSlide));
          const picW = Math.max(180000, Math.round(img.width * scaleToSlide));
          const picH = Math.max(180000, Math.round(img.height * scaleToSlide));
          shapesXml.push(`
      <p:pic>
        <p:nvPicPr><p:cNvPr id="${nextShapeId++}" name="EmbeddedFigure${slideIdx}_${nextShapeId}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
        <p:spPr>
          <a:xfrm><a:off x="${picX}" y="${picY}"/><a:ext cx="${picW}" cy="${picH}"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
      </p:pic>`);
        }

        const blocks = analyzePageBlocks(rows, page.width, page);
        for (const blk of blocks) {
          if (blk.kind === 'image') continue;
          editableBlocks++;
          if (blk.kind === 'table') {
            const tblX = Math.max(180000, Math.round(offsetX + blk.left * scaleToSlide));
            const tblY = Math.max(180000, Math.round(offsetY + blk.topY * scaleToSlide));
            const tblW = Math.max(
              914400,
              Math.min(
                slideW - tblX - 180000,
                Math.round((blk.right - blk.left) * scaleToSlide + 260000)
              )
            );
            const rowH = Math.max(
              290000,
              Math.round(((blk.bottomY - blk.topY) * scaleToSlide) / Math.max(1, blk.rows.length))
            );
            const tblH = Math.min(slideH - tblY - 120000, rowH * blk.rows.length);

            const colSum = blk.colWidths.reduce((s, w) => s + w, 0) || 1;
            const gridColsXml = blk.colWidths
              .map((w) => `<a:gridCol w="${Math.max(360000, Math.round((w / colSum) * tblW))}"/>`)
              .join('');

            const trXml = blk.rows
              .map((r, rIdx) => {
                const isHeader = rIdx === 0;
                const defaultFill = isHeader ? '142B4A' : rIdx % 2 === 1 ? 'FFFFFF' : 'F8FAFC';
                const cellsXml = r
                  .map((c) => {
                    const fillHex = c.fillHex || defaultFill;
                    const textHex = isHeader && !c.fillHex ? 'FFFFFF' : '1E293B';
                    return `<a:tc>
                    <a:txBody>
                      <a:bodyPr wrap="square"/>
                      <a:lstStyle/>
                      <a:p>
                        <a:pPr algn="${c.isNumeric && !isHeader ? 'r' : 'l'}"/>
                        <a:r>
                          <a:rPr lang="en-US" sz="1100"${isHeader ? ' b="1"' : ''}><a:solidFill><a:srgbClr val="${textHex}"/></a:solidFill><a:latin typeface="Calibri"/></a:rPr>
                          <a:t>${escapeXmlText(c.text || ' ')}</a:t>
                        </a:r>
                      </a:p>
                    </a:txBody>
                    <a:tcPr marL="72000" marR="72000" marT="45720" marB="45720">
                      <a:lnL w="12700"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:lnL>
                      <a:lnR w="12700"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:lnR>
                      <a:lnT w="12700"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:lnT>
                      <a:lnB w="12700"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:lnB>
                      <a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill>
                    </a:tcPr>
                  </a:tc>`;
                  })
                  .join('');
                return `<a:tr h="${Math.round(tblH / Math.max(1, blk.rows.length))}">${cellsXml}</a:tr>`;
              })
              .join('');

            shapesXml.push(`
      <p:graphicFrame>
        <p:nvGraphicFramePr><p:cNvPr id="${nextShapeId++}" name="${escapeXmlAttr(`Table${slideIdx}_${nextShapeId}`)}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>
        <p:xfrm><a:off x="${tblX}" y="${tblY}"/><a:ext cx="${tblW}" cy="${Math.max(360000, tblH)}"/></p:xfrm>
        <a:graphic>
          <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">
            <a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${gridColsXml}</a:tblGrid>${trXml}</a:tbl>
          </a:graphicData>
        </a:graphic>
      </p:graphicFrame>`);
            continue;
          }

          const algn = blk.align === 'center' ? 'ctr' : blk.align === 'right' ? 'r' : 'l';
          const boxLeftPt = blk.align === 'center' ? Math.max(20, blk.left - 30) : blk.left;
          const boxRightPt =
            blk.align === 'center'
              ? Math.min(page.width - 20, blk.right + 30)
              : Math.max(blk.right + 32, Math.min(page.width - 16, blk.left + 260));
          const spX = Math.max(91440, Math.round(offsetX + boxLeftPt * scaleToSlide));
          const spY = Math.max(91440, Math.round(offsetY + blk.topY * scaleToSlide));
          const spW = Math.max(
            914400,
            Math.min(slideW - spX - 91440, Math.round((boxRightPt - boxLeftPt) * scaleToSlide))
          );
          const spH = Math.max(
            260000,
            Math.round((blk.bottomY - blk.topY) * scaleToSlide + blk.fontSize * scaleToSlide * 0.9)
          );

          const runsXml = blk.runs
            .map((r) => {
              const ptScaled = Math.max(
                8,
                Math.min(54, Math.round(r.fontSize * (scaleToSlide / 12700)))
              );
              const sz = ptScaled * 100;
              const colHex =
                r.colorHex && r.colorHex !== '1E293B'
                  ? r.colorHex
                  : blk.fontSize >= 14
                  ? '142B4A'
                  : '1E293B';
              return `<a:r><a:rPr lang="en-US" sz="${sz}"${r.bold ? ' b="1"' : ''}${r.italics ? ' i="1"' : ''}><a:solidFill><a:srgbClr val="${colHex}"/></a:solidFill><a:latin typeface="${mapToneToPptxFont(r.fontTone)}"/></a:rPr><a:t>${escapeXmlText(r.text)}</a:t></a:r>`;
            })
            .join('');

          shapesXml.push(`
      <p:sp>
        <p:nvSpPr><p:cNvPr id="${nextShapeId++}" name="TextBox${slideIdx}_${nextShapeId}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="${spX}" y="${spY}"/><a:ext cx="${spW}" cy="${spH}"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          <a:noFill/>
        </p:spPr>
        <p:txBody>
          <a:bodyPr wrap="square" lIns="36000" rIns="36000" tIns="18000" bIns="18000"/>
          <a:lstStyle/>
          <a:p><a:pPr algn="${algn}"/>${runsXml}</a:p>
        </p:txBody>
      </p:sp>`);
        }
      }

      zip.file(
        `ppt/slides/slide${slideIdx}.xml`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>${shapesXml.join('')}
    </p:spTree>
  </p:cSld>
</p:sld>`
      );

      if (relEntries.length > 0) {
        zip.file(
          `ppt/slides/_rels/slide${slideIdx}.xml.rels`,
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${relEntries.join('\n  ')}
</Relationships>`
        );
      }
    }
  } finally {
    await ocrSession?.terminate().catch(() => {});
  }

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${hasAnyImage ? '<Default Extension="jpg" ContentType="image/jpeg"/>' : ''}
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  ${pages
    .map(
      (_, i) =>
        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    )
    .join('\n  ')}
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`
  );

  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldIdLst>
    ${pages.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('\n    ')}
  </p:sldIdLst>
  <p:sldSz cx="${slideW}" cy="${slideH}" type="custom"/>
  <p:notesSz cx="${slideH}" cy="${slideW}"/>
</p:presentation>`
  );

  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${pages
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`
    )
    .join('\n  ')}
</Relationships>`
  );

  onProgress?.(95, 'Packaging PPTX...');
  const buffer = await zip.generateAsync({ type: 'arraybuffer' });
  onProgress?.(100);
  return { buffer, slideCount, editableBlocks };
}

export async function docxFileToPdf(file: File): Promise<{ pdfBytes: ArrayBuffer; html: string }> {
  const buf = await file.arrayBuffer();
  const header = new Uint8Array(buf.slice(0, 4));
  const isZip = header[0] === 0x50 && header[1] === 0x4b;
  if (!isZip) {
    throw new Error(
      'Legacy binary .DOC files are not supported. Please save the file as .DOCX and try again.'
    );
  }
  const result = await mammoth.convertToHtml({ arrayBuffer: buf });
  const html = result.value || '<p>(Empty document)</p>';
  const pdfBytes = await htmlDocumentToPdf(html, {
    paperSize: 'A4',
    orientation: 'portrait',
    customWidthMm: 210,
    customHeightMm: 297,
    marginTopMm: 20,
    marginBottomMm: 20,
    marginLeftMm: 20,
    marginRightMm: 20,
    backgroundColor: '#FFFFFF',
    borderEnabled: false,
    borderColor: '#CBD5E1',
    headerText: file.name,
    footerText: '',
    pageNumbering: true,
  });
  return { pdfBytes, html };
}

export async function xlsxFileToPdf(file: File): Promise<ArrayBuffer> {
  const isCsv = /\.csv$/i.test(file.name);
  const wb = isCsv
    ? XLSX.read(await file.text(), { type: 'string' })
    : XLSX.read(await file.arrayBuffer(), { type: 'array' });
  if (!wb || !Array.isArray(wb.SheetNames) || wb.SheetNames.length === 0) {
    throw new Error('The selected spreadsheet is empty or unreadable.');
  }
  let html = '';
  for (let sIdx = 0; sIdx < wb.SheetNames.length; sIdx++) {
    const sheetName = wb.SheetNames[sIdx];
    const sheet = wb.Sheets[sheetName];
    if (!sheet) continue;
    const aoa = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, {
      header: 1,
      defval: '',
    });
    const maxCols = Math.max(...aoa.map((r) => r.length), 1);
    const tableRowsHtml = aoa
      .map((row, rIdx) => {
        const isHeader = rIdx === 0;
        const cellsHtml = Array.from({ length: maxCols }, (_, cIdx) => {
          const val = row[cIdx] ?? '';
          const tag = isHeader ? 'th' : 'td';
          const isNum = !isHeader && typeof val === 'number';
          const bg = isHeader ? '#EFF6FF' : rIdx % 2 === 0 ? '#F8FAFC' : '#FFFFFF';
          return `<${tag} style="background:${bg};border:1px solid #CBD5E1;padding:6px 8px;text-align:${isNum ? 'right' : 'left'};">${escapeHtmlText(String(val))}</${tag}>`;
        }).join('');
        return `<tr>${cellsHtml}</tr>`;
      })
      .join('');
    html += `${sIdx > 0 ? '<hr class="pdf-page-break"/>' : ''}<h2 style="margin:10px 0 8px;font-size:15px;font-weight:700;color:#142B4A;">${escapeHtmlText(sheetName)}</h2><table style="width:100%;border-collapse:collapse;font-size:10px;">${tableRowsHtml}</table>`;
  }
  return htmlDocumentToPdf(html || '<p>(Empty spreadsheet)</p>', {
    paperSize: 'A4',
    orientation: 'landscape',
    customWidthMm: 210,
    customHeightMm: 297,
    marginTopMm: 14,
    marginBottomMm: 14,
    marginLeftMm: 14,
    marginRightMm: 14,
    backgroundColor: '#FFFFFF',
    borderEnabled: false,
    borderColor: '#CBD5E1',
    headerText: file.name,
    footerText: '',
    pageNumbering: true,
  });
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function pptxFileToPdf(file: File): Promise<ArrayBuffer> {
  const buf = await file.arrayBuffer();
  const header = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  const isZipArchive = header.length >= 2 && header[0] === 0x50 && header[1] === 0x4b;
  if (!isZipArchive) {
    throw new Error('Only modern .PPTX presentations are supported. Please save legacy .PPT files as .PPTX first.');
  }
  const zip = await JSZip.loadAsync(buf);
  const slideFiles = Object.keys(zip.files)
    .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => {
      const na = parseInt(a.match(/\d+/)?.[0] || '0', 10);
      const nb = parseInt(b.match(/\d+/)?.[0] || '0', 10);
      return na - nb;
    });
  if (slideFiles.length === 0) {
    throw new Error('No slides found in this .PPTX presentation.');
  }

  const sections: string[] = [];
  for (let sIdx = 0; sIdx < slideFiles.length; sIdx++) {
    const sf = slideFiles[sIdx];
    const xml = await zip.files[sf].async('string');
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, 'application/xml');

    // Resolve embedded images via slide relationships
    const slideName = sf.split('/').pop() || '';
    const relPath = `ppt/slides/_rels/${slideName}.rels`;
    const rIdToMedia = new Map<string, string>();
    if (zip.files[relPath]) {
      const relXml = await zip.files[relPath].async('string');
      const relDoc = parser.parseFromString(relXml, 'application/xml');
      Array.from(relDoc.getElementsByTagName('Relationship')).forEach((rel) => {
        const id = rel.getAttribute('Id') || '';
        const target = rel.getAttribute('Target') || '';
        if (id && target) {
          const normalized = target.replace(/^\.\.\//, 'ppt/');
          rIdToMedia.set(id, normalized.startsWith('ppt/') ? normalized : `ppt/slides/${target}`);
        }
      });
    }

    // Detect slide background solid color if defined
    let bgHex = '#FFFFFF';
    const bgNode = doc.getElementsByTagNameNS('*', 'bg')[0];
    if (bgNode) {
      const clr = bgNode.getElementsByTagNameNS('*', 'srgbClr')[0]?.getAttribute('val');
      if (clr && /^[0-9a-f]{6}$/i.test(clr)) bgHex = `#${clr}`;
    }

    // Extract embedded slide pictures (<p:pic>)
    const imgHtmlParts: string[] = [];
    const picNodes = Array.from(doc.getElementsByTagNameNS('*', 'pic'));
    for (const pic of picNodes.slice(0, 6)) {
      const blip = pic.getElementsByTagNameNS('*', 'blip')[0];
      const embedId = blip?.getAttribute('r:embed') || blip?.getAttributeNS('*', 'embed') || '';
      const mediaPath = embedId ? rIdToMedia.get(embedId) : undefined;
      if (mediaPath && zip.files[mediaPath]) {
        try {
          const base64 = await zip.files[mediaPath].async('base64');
          const ext = mediaPath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
          imgHtmlParts.push(
            `<p style="text-align:center;margin:8px 0;"><img src="data:${ext};base64,${base64}" style="max-width:85%;max-height:320px;" /></p>`
          );
        } catch {
          // ignore unreadable media
        }
      }
    }

    // Extract native PowerPoint tables (<a:tbl>)
    const tableHtmlParts: string[] = [];
    const tblNodes = Array.from(doc.getElementsByTagNameNS('*', 'tbl'));
    for (const tbl of tblNodes) {
      const trs = Array.from(tbl.getElementsByTagNameNS('*', 'tr')).map((tr, rIdx) => {
        const cells = Array.from(tr.getElementsByTagNameNS('*', 'tc')).map((tc) => {
          const txt = Array.from(tc.getElementsByTagNameNS('*', 't'))
            .map((t) => t.textContent || '')
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          const tag = rIdx === 0 ? 'th' : 'td';
          return `<${tag}>${escapeHtmlText(txt)}</${tag}>`;
        });
        return `<tr>${cells.join('')}</tr>`;
      });
      if (trs.length > 0) {
        tableHtmlParts.push(`<table>${trs.join('')}</table>`);
      }
    }

    // Extract paragraphs outside tables
    const pNodes = Array.from(doc.getElementsByTagNameNS('*', 'p')).filter(
      (p) => !p.closest('tbl') && p.parentElement?.localName !== 'tc'
    );
    const paragraphs = pNodes
      .map((pEl) =>
        Array.from(pEl.getElementsByTagNameNS('*', 't'))
          .map((tEl) => tEl.textContent || '')
          .join('')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter(Boolean);

    const textHtml = paragraphs
      .map((para, idx) =>
        idx === 0
          ? `<h2>${escapeHtmlText(para)}</h2>`
          : `<p style="font-size:13.5px;line-height:1.55;">${escapeHtmlText(para)}</p>`
      )
      .join('');

    const slideBody = [textHtml, ...tableHtmlParts, ...imgHtmlParts].filter(Boolean).join('');

    sections.push(
      `<div style="${bgHex !== '#FFFFFF' ? `background:${bgHex};padding:12px;` : ''}">
        <div style="font-size:11px;color:#64748b;margin-bottom:8px;">Slide ${sIdx + 1} of ${slideFiles.length}</div>
        ${slideBody || '<p>(Slide with graphic content)</p>'}
      </div>${sIdx + 1 < slideFiles.length ? '<hr class="pdf-page-break"/>' : ''}`
    );
  }
  return htmlDocumentToPdf(sections.join('') || '<p>No slides found</p>', {
    paperSize: 'A4',
    orientation: 'landscape',
    customWidthMm: 210,
    customHeightMm: 297,
    marginTopMm: 16,
    marginBottomMm: 16,
    marginLeftMm: 16,
    marginRightMm: 16,
    backgroundColor: '#FFFFFF',
    borderEnabled: false,
    borderColor: '#CBD5E1',
    headerText: file.name,
    footerText: '',
    pageNumbering: true,
  });
}

function inferFontFamilyFromStyle(styleStr: string): 'sans' | 'serif' | 'mono' {
  const s = styleStr.toLowerCase();
  if (s.includes('courier') || s.includes('mono') || s.includes('consolas')) return 'mono';
  if (s.includes('times') || s.includes('cambria') || s.includes('georgia') || s.includes('garamond') || s.includes('serif')) {
    return 'serif';
  }
  return 'sans';
}

function normalizeCssColorToHex(raw: string): string | undefined {
  const c = raw.trim();
  if (/^#[0-9a-f]{3,6}$/i.test(c)) return c;
  const m = c.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
  if (m) {
    const toHex = (n: string) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
    return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`;
  }
  return undefined;
}

/**
 * Renders rich HTML (English + Bengali Unicode, tables with dynamic wrapped rows, ordered/unordered lists,
 * font families, colors, images, borders, headers, footers) into clean paginated multi-page PDF bytes.
 */
export async function htmlDocumentToPdf(
  htmlContent: string,
  settings: WordPageSettings
): Promise<ArrayBuffer> {
  const mmToPt = 2.83464567;
  const baseDim = PAPER_DIMENSIONS[settings.paperSize];
  let pageWidthPt =
    settings.paperSize === 'Custom' ? Math.max(40, settings.customWidthMm) * mmToPt : baseDim.widthPt;
  let pageHeightPt =
    settings.paperSize === 'Custom' ? Math.max(40, settings.customHeightMm) * mmToPt : baseDim.heightPt;

  if (settings.orientation === 'landscape' && pageWidthPt < pageHeightPt) {
    [pageWidthPt, pageHeightPt] = [pageHeightPt, pageWidthPt];
  } else if (settings.orientation === 'portrait' && pageWidthPt > pageHeightPt) {
    [pageWidthPt, pageHeightPt] = [pageHeightPt, pageWidthPt];
  }

  const mTopPt = Math.max(12, settings.marginTopMm * mmToPt);
  const mBotPt = Math.max(12, settings.marginBottomMm * mmToPt);
  const mLeftPt = Math.max(12, settings.marginLeftMm * mmToPt);
  const mRightPt = Math.max(12, settings.marginRightMm * mmToPt);

  // Try Desktop Electron Headless Chromium Vector Print-to-PDF when available
  const desktopDocHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    @page {
      size: ${(pageWidthPt / mmToPt).toFixed(2)}mm ${(pageHeightPt / mmToPt).toFixed(2)}mm;
      margin: ${settings.marginTopMm}mm ${settings.marginRightMm}mm ${settings.marginBottomMm}mm ${settings.marginLeftMm}mm;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: ${settings.backgroundColor || '#FFFFFF'};
      color: #1E293B;
      font-family: 'Segoe UI', 'DM Sans', 'Noto Sans Bengali', Arial, sans-serif;
      font-size: 11.5pt;
      line-height: 1.5;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    h1 { font-size: 20pt; color: #142B4A; margin: 0 0 8pt; }
    h2 { font-size: 15.5pt; color: #142B4A; margin: 10pt 0 6pt; }
    h3 { font-size: 13pt; color: #1E293B; margin: 8pt 0 4pt; }
    p { margin: 0 0 6pt; }
    table { width: 100%; border-collapse: collapse; margin: 8pt 0; page-break-inside: auto; }
    tr { page-break-inside: avoid; }
    th, td { border: 1px solid #CBD5E1; padding: 5pt 7pt; font-size: 9.5pt; text-align: left; }
    th { background: #EFF6FF; font-weight: 700; color: #142B4A; }
    img { max-width: 100%; height: auto; }
    hr.pdf-page-break, .pdf-page-break { border: none; page-break-after: always; break-after: page; height: 0; margin: 0; }
  </style></head><body>${htmlContent}</body></html>`;

  const desktopPdfBuf = await renderHtmlToVectorPdf(desktopDocHtml, {
    pageSize: settings.paperSize === 'Letter' ? 'Letter' : 'A4',
    landscape: settings.orientation === 'landscape',
    preferCSSPageSize: true,
    marginInches: 0,
  });

  if (desktopPdfBuf) {
    try {
      const needsOverlay =
        settings.borderEnabled ||
        Boolean(settings.headerText.trim()) ||
        Boolean(settings.footerText.trim()) ||
        settings.pageNumbering;
      if (!needsOverlay) return desktopPdfBuf;

      const postDoc = await PDFDocument.load(desktopPdfBuf, { ignoreEncryption: true });
      const helv = await postDoc.embedFont(StandardFonts.Helvetica);
      const total = postDoc.getPageCount();
      for (let i = 0; i < total; i++) {
        const pg = postDoc.getPage(i);
        const { width, height } = pg.getSize();
        if (settings.borderEnabled) {
          pg.drawRectangle({
            x: mLeftPt * 0.55,
            y: mBotPt * 0.55,
            width: width - (mLeftPt + mRightPt) * 0.55,
            height: height - (mTopPt + mBotPt) * 0.55,
            borderColor: hexToRgb(settings.borderColor || '#CBD5E1'),
            borderWidth: 1.5,
          });
        }
        if (settings.headerText.trim()) {
          pg.drawText(settings.headerText.trim().slice(0, 90), {
            x: mLeftPt,
            y: height - mTopPt * 0.55,
            size: 9,
            font: helv,
            color: rgb(0.39, 0.45, 0.55),
          });
        }
        if (settings.footerText.trim()) {
          pg.drawText(settings.footerText.trim().slice(0, 90), {
            x: mLeftPt,
            y: mBotPt * 0.5,
            size: 9,
            font: helv,
            color: rgb(0.39, 0.45, 0.55),
          });
        }
        if (settings.pageNumbering) {
          const pn = `${i + 1} / ${total}`;
          const pw = helv.widthOfTextAtSize(pn, 9);
          pg.drawText(pn, {
            x: width - mRightPt - pw,
            y: mBotPt * 0.5,
            size: 9,
            font: helv,
            color: rgb(0.39, 0.45, 0.55),
          });
        }
      }
      postDoc.setProducer('PDF MASTER Desktop Vector Engine');
      const saved = await postDoc.save();
      return saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) as ArrayBuffer;
    } catch {
      return desktopPdfBuf;
    }
  }

  const contentW = Math.max(100, pageWidthPt - mLeftPt - mRightPt);
  const contentH = Math.max(100, pageHeightPt - mTopPt - mBotPt);

  const parser = new DOMParser();
  const parsed = parser.parseFromString(`<div>${htmlContent}</div>`, 'text/html');
  const rootEl = parsed.body.firstElementChild || parsed.body;

  interface InlineSegment {
    text: string;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    color: string;
    fontTone: 'sans' | 'serif' | 'mono';
  }

  interface TableCellMeta {
    text: string;
    colspan: number;
    bgHex?: string;
    align?: 'left' | 'center' | 'right';
    isHeader?: boolean;
  }

  interface RenderBlock {
    kind: 'heading' | 'paragraph' | 'list-item' | 'table' | 'image' | 'page-break';
    text?: string;
    segments?: InlineSegment[];
    fontSize?: number;
    fontTone?: 'sans' | 'serif' | 'mono';
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    color?: string;
    align?: 'left' | 'center' | 'right';
    rows?: TableCellMeta[][];
    imgSrc?: string;
  }

  const blocks: RenderBlock[] = [];
  const extractMetaFromEl = (node: Element) => {
    const styleAttr = node.getAttribute('style') || '';
    const alignMatch = styleAttr.match(/text-align:\s*(left|center|right)/i);
    const fontMatch = styleAttr.match(/font-family:\s*([^;]+)/i);
    const colorMatch = styleAttr.match(/(?:^|;)\s*color:\s*([^;]+)/i);
    const attrColor = node.getAttribute('color');
    const fwMatch = styleAttr.match(/font-weight:\s*(bold|[6-9]00)/i);
    const fsMatch = styleAttr.match(/font-style:\s*italic/i);
    const tdMatch = styleAttr.match(/text-decoration[^:]*:\s*[^;]*underline/i);
    return {
      align: (alignMatch?.[1]?.toLowerCase() as 'left' | 'center' | 'right') || 'left',
      fontTone: fontMatch?.[1] || styleAttr ? inferFontFamilyFromStyle(fontMatch?.[1] || styleAttr) : undefined,
      color: normalizeCssColorToHex(colorMatch?.[1] || attrColor || ''),
      bold: Boolean(fwMatch),
      italic: Boolean(fsMatch),
      underline: Boolean(tdMatch),
    };
  };

  interface InlineStyleCtx {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    color: string;
    fontTone: 'sans' | 'serif' | 'mono';
  }

  const extractInlineLineSegments = (rootNode: Node, baseStyle: InlineStyleCtx): InlineSegment[][] => {
    const lines: InlineSegment[][] = [[]];
    const appendText = (rawText: string, ctx: InlineStyleCtx) => {
      const cleaned = rawText.replace(/\s+/g, ' ');
      if (!cleaned) return;
      const curLine = lines[lines.length - 1];
      const prev = curLine[curLine.length - 1];
      if (
        prev &&
        prev.bold === ctx.bold &&
        prev.italic === ctx.italic &&
        prev.underline === ctx.underline &&
        prev.color === ctx.color &&
        prev.fontTone === ctx.fontTone
      ) {
        prev.text += cleaned;
      } else {
        curLine.push({ text: cleaned, ...ctx });
      }
    };

    const traverse = (n: Node, ctx: InlineStyleCtx) => {
      if (n.nodeType === Node.TEXT_NODE) {
        appendText(n.textContent || '', ctx);
        return;
      }
      if (n.nodeType !== Node.ELEMENT_NODE) return;
      const el = n as Element;
      const t = el.tagName.toLowerCase();
      if (t === 'br') {
        lines.push([]);
        return;
      }
      const meta = extractMetaFromEl(el);
      const nextCtx: InlineStyleCtx = {
        bold: ctx.bold || t === 'b' || t === 'strong' || meta.bold,
        italic: ctx.italic || t === 'i' || t === 'em' || meta.italic,
        underline: ctx.underline || t === 'u' || meta.underline,
        color: meta.color || ctx.color,
        fontTone: meta.fontTone || ctx.fontTone,
      };
      el.childNodes.forEach((c) => traverse(c, nextCtx));
    };

    rootNode.childNodes.forEach((c) => traverse(c, baseStyle));
    return lines
      .map((segList) => {
        const cloned = segList.map((s) => ({ ...s }));
        if (cloned.length > 0) {
          cloned[0].text = cloned[0].text.replace(/^\s+/, '');
          cloned[cloned.length - 1].text = cloned[cloned.length - 1].text.replace(/\s+$/, '');
        }
        return cloned.filter((s) => s.text.length > 0);
      })
      .filter((segList) => segList.length > 0);
  };

  const walkChildNodes = (parent: Node) => {
    parent.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const txt = (child.textContent || '').trim();
        if (txt) blocks.push({ kind: 'paragraph', text: txt, fontSize: 11.5 });
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        walk(child as Element);
      }
    });
  };
  const walk = (node: Element) => {
    const tag = node.tagName.toLowerCase();
    if (tag === 'hr' || node.classList.contains('pdf-page-break')) {
      blocks.push({ kind: 'page-break' });
      return;
    }
    if (tag === 'br') {
      return;
    }
    if (tag === 'img') {
      const src = node.getAttribute('src');
      if (src) blocks.push({ kind: 'image', imgSrc: src });
      return;
    }
    if (tag === 'table') {
      const rows: TableCellMeta[][] = [];
      node.querySelectorAll('tr').forEach((tr) => {
        const cols: TableCellMeta[] = [];
        tr.querySelectorAll('th,td').forEach((cell) => {
          const styleAttr = cell.getAttribute('style') || '';
          const bgMatch = styleAttr.match(/background(?:-color)?:\s*([^;]+)/i);
          const alignMatch = styleAttr.match(/text-align:\s*(left|center|right)/i);
          const colspanRaw = parseInt(cell.getAttribute('colspan') || '1', 10);
          cols.push({
            text: (cell.textContent || '').replace(/\s+/g, ' ').trim(),
            colspan: Number.isFinite(colspanRaw) && colspanRaw > 1 ? colspanRaw : 1,
            bgHex: bgMatch ? normalizeCssColorToHex(bgMatch[1]) : undefined,
            align: (alignMatch?.[1]?.toLowerCase() as 'left' | 'center' | 'right') || undefined,
            isHeader: cell.tagName.toLowerCase() === 'th',
          });
        });
        if (cols.length) rows.push(cols);
      });
      if (rows.length) blocks.push({ kind: 'table', rows });
      return;
    }
    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(node.children).filter((c) => c.tagName.toLowerCase() === 'li');
      items.forEach((li, idx) => {
        const prefix = tag === 'ol' ? `${idx + 1}. ` : '• ';
        const meta = extractMetaFromEl(li);
        const segLines = extractInlineLineSegments(li, {
          bold: meta.bold,
          italic: meta.italic,
          underline: meta.underline,
          color: meta.color || '#1E293B',
          fontTone: meta.fontTone || 'sans',
        });
        segLines.forEach((segs, lIdx) => {
          const withPrefix =
            lIdx === 0
              ? [{ ...segs[0], text: `${prefix}${segs[0].text}` }, ...segs.slice(1)]
              : segs;
          blocks.push({
            kind: 'list-item',
            text: withPrefix.map((s) => s.text).join(''),
            segments: withPrefix,
            fontSize: 11.5,
            fontTone: meta.fontTone || 'sans',
            color: meta.color,
            align: meta.align,
            bold: withPrefix.every((s) => s.bold),
            italic: withPrefix.every((s) => s.italic),
          });
        });
      });
      return;
    }
    if (tag === 'li') {
      const meta = extractMetaFromEl(node);
      const segLines = extractInlineLineSegments(node, {
        bold: meta.bold,
        italic: meta.italic,
        underline: meta.underline,
        color: meta.color || '#1E293B',
        fontTone: meta.fontTone || 'sans',
      });
      segLines.forEach((segs, lIdx) => {
        const withPrefix =
          lIdx === 0 ? [{ ...segs[0], text: `• ${segs[0].text}` }, ...segs.slice(1)] : segs;
        blocks.push({
          kind: 'list-item',
          text: withPrefix.map((s) => s.text).join(''),
          segments: withPrefix,
          fontSize: 11.5,
        });
      });
      return;
    }
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      const meta = extractMetaFromEl(node);
      const segLines = extractInlineLineSegments(node, {
        bold: true,
        italic: meta.italic,
        underline: meta.underline,
        color: meta.color || '#142B4A',
        fontTone: meta.fontTone || 'sans',
      });
      segLines.forEach((segs) => {
        blocks.push({
          kind: 'heading',
          text: segs.map((s) => s.text).join(''),
          segments: segs,
          fontSize: tag === 'h1' ? 20 : tag === 'h2' ? 15.5 : 13.5,
          fontTone: meta.fontTone || 'sans',
          bold: true,
          color: meta.color || '#142B4A',
          align: meta.align,
        });
      });
      return;
    }
    if (tag === 'p' || tag === 'div' || tag === 'blockquote') {
      const hasBlocks = Array.from(node.children).some((c) =>
        ['p', 'div', 'h1', 'h2', 'h3', 'table', 'ul', 'ol', 'hr', 'img'].includes(
          c.tagName.toLowerCase()
        )
      );
      if (hasBlocks) {
        walkChildNodes(node);
      } else {
        const meta = extractMetaFromEl(node);
        const segLines = extractInlineLineSegments(node, {
          bold: meta.bold,
          italic: meta.italic,
          underline: meta.underline,
          color: meta.color || '#1E293B',
          fontTone: meta.fontTone || 'sans',
        });
        for (const segs of segLines) {
          blocks.push({
            kind: 'paragraph',
            text: segs.map((s) => s.text).join(''),
            segments: segs,
            fontSize: 11.5,
            fontTone: meta.fontTone || 'sans',
            color: meta.color,
            bold: segs.every((s) => s.bold),
            italic: segs.every((s) => s.italic),
            underline: segs.every((s) => s.underline),
            align: meta.align,
          });
        }
      }
      return;
    }
    if (['span', 'b', 'strong', 'i', 'em', 'u', 'a', 'font', 'sub', 'sup'].includes(tag)) {
      const meta = extractMetaFromEl(node);
      const wrapDiv = parser.parseFromString(`<div></div>`, 'text/html').body.firstElementChild!;
      wrapDiv.appendChild(node.cloneNode(true));
      const segLines = extractInlineLineSegments(wrapDiv, {
        bold: meta.bold,
        italic: meta.italic,
        underline: meta.underline,
        color: meta.color || '#1E293B',
        fontTone: meta.fontTone || 'sans',
      });
      for (const segs of segLines) {
        blocks.push({
          kind: 'paragraph',
          text: segs.map((s) => s.text).join(''),
          segments: segs,
          fontSize: 11.5,
          fontTone: meta.fontTone || 'sans',
          color: meta.color,
          bold: segs.every((s) => s.bold),
          italic: segs.every((s) => s.italic),
          underline: segs.every((s) => s.underline),
        });
      }
      return;
    }
    walkChildNodes(node);
  };

  walkChildNodes(rootEl);
  if (blocks.length === 0 && (rootEl.textContent || '').trim()) {
    blocks.push({ kind: 'paragraph', text: (rootEl.textContent || '').trim(), fontSize: 11.5 });
  }

  const pdfDoc = await PDFDocument.create();
  const fonts = {
    sans: {
      reg: await pdfDoc.embedFont(StandardFonts.Helvetica),
      bold: await pdfDoc.embedFont(StandardFonts.HelveticaBold),
      italic: await pdfDoc.embedFont(StandardFonts.HelveticaOblique),
      boldItalic: await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique),
    },
    serif: {
      reg: await pdfDoc.embedFont(StandardFonts.TimesRoman),
      bold: await pdfDoc.embedFont(StandardFonts.TimesRomanBold),
      italic: await pdfDoc.embedFont(StandardFonts.TimesRomanItalic),
      boldItalic: await pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic),
    },
    mono: {
      reg: await pdfDoc.embedFont(StandardFonts.Courier),
      bold: await pdfDoc.embedFont(StandardFonts.CourierBold),
      italic: await pdfDoc.embedFont(StandardFonts.CourierOblique),
      boldItalic: await pdfDoc.embedFont(StandardFonts.CourierBoldOblique),
    },
  };

  let bnBundlePromise: Promise<{ regular: PDFFont; bold: PDFFont } | null> | null = null;
  const getBengaliFont = async (bold: boolean): Promise<PDFFont | null> => {
    if (!bnBundlePromise) {
      bnBundlePromise = embedBengaliVectorFonts(pdfDoc);
    }
    const b = await bnBundlePromise;
    if (!b) return null;
    return bold ? b.bold : b.regular;
  };

  const pickFont = (
    tone: 'sans' | 'serif' | 'mono' = 'sans',
    bold?: boolean,
    italic?: boolean
  ): PDFFont => {
    const f = fonts[tone];
    if (bold && italic) return f.boldItalic;
    if (bold) return f.bold;
    if (italic) return f.italic;
    return f.reg;
  };

  const isWinAnsiSafe = (font: PDFFont, text: string): boolean => {
    if (hasNonWinAnsiChars(text)) return false;
    try {
      font.encodeText(text);
      return true;
    } catch {
      return false;
    }
  };

  const tryPickVectorFontForText = async (
    text: string,
    tone: 'sans' | 'serif' | 'mono',
    bold?: boolean,
    italic?: boolean
  ): Promise<PDFFont | null> => {
    const std = pickFont(tone, bold, italic);
    if (isWinAnsiSafe(std, text)) return std;
    if (canUseNotoBengaliVector(text)) {
      const bn = await getBengaliFont(Boolean(bold));
      if (bn) {
        try {
          bn.widthOfTextAtSize(text, 12);
          return bn;
        } catch {
          return null;
        }
      }
    }
    return null;
  };

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');

  try {
  const measureTextWithFallback = async (
    text: string,
    fontSize: number,
    tone: 'sans' | 'serif' | 'mono',
    bold?: boolean,
    italic?: boolean
  ): Promise<number> => {
    const vec = await tryPickVectorFontForText(text, tone, bold, italic);
    if (vec) {
      return vec.widthOfTextAtSize(text, fontSize);
    }
    if (!mCtx) {
      return text.length * fontSize * 0.52;
    }
    const familyCss =
      tone === 'serif'
        ? "'Times New Roman', Georgia, 'Noto Sans Bengali', serif"
        : tone === 'mono'
        ? "'Courier New', monospace"
        : "'DM Sans', Arial, 'Noto Sans Bengali', sans-serif";
    mCtx.font = `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}${fontSize}px ${familyCss}`;
    return mCtx.measureText(text).width;
  };

  const wrapWordsToWidth = async (
    text: string,
    maxW: number,
    fontSize: number,
    tone: 'sans' | 'serif' | 'mono',
    bold?: boolean,
    italic?: boolean
  ): Promise<string[]> => {
    const out: string[] = [];
    const words = text.split(/\s+/).filter(Boolean);
    let cur = '';

    const pushTokenChars = async (tok: string) => {
      let chunk = '';
      for (const ch of tok) {
        const test = chunk + ch;
        if ((await measureTextWithFallback(test, fontSize, tone, bold, italic)) > maxW && chunk) {
          out.push(chunk);
          chunk = ch;
        } else {
          chunk = test;
        }
      }
      cur = chunk;
    };

    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if ((await measureTextWithFallback(test, fontSize, tone, bold, italic)) > maxW) {
        if (cur) {
          out.push(cur);
          cur = '';
        }
        if ((await measureTextWithFallback(w, fontSize, tone, bold, italic)) > maxW) {
          await pushTokenChars(w);
        } else {
          cur = w;
        }
      } else {
        cur = test;
      }
    }
    if (cur) out.push(cur);
    return out.length ? out : [''];
  };

  interface WrappedSegmentRun {
    text: string;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    color: string;
    fontTone: 'sans' | 'serif' | 'mono';
    width: number;
    font: PDFFont;
  }

  const wrapSegmentsVectorLines = async (
    segments: InlineSegment[],
    maxW: number,
    fontSize: number
  ): Promise<WrappedSegmentRun[][] | null> => {
    // Tokenize segments by whitespace while keeping spaces attached smoothly
    const tokens: Array<{
      text: string;
      bold: boolean;
      italic: boolean;
      underline: boolean;
      color: string;
      fontTone: 'sans' | 'serif' | 'mono';
      font: PDFFont;
      width: number;
    }> = [];

    for (const seg of segments) {
      const vec = await tryPickVectorFontForText(seg.text, seg.fontTone, seg.bold, seg.italic);
      if (!vec) return null; // Fall back to line-level Unicode/PNG handler if emoji/unsupported char exists
      const parts = seg.text.match(/\S+\s*|\s+/g) || [];
      for (const p of parts) {
        tokens.push({
          text: p,
          bold: seg.bold,
          italic: seg.italic,
          underline: seg.underline,
          color: seg.color,
          fontTone: seg.fontTone,
          font: vec,
          width: vec.widthOfTextAtSize(p, fontSize),
        });
      }
    }

    const lines: WrappedSegmentRun[][] = [[]];
    let curW = 0;

    for (const tok of tokens) {
      const curLine = lines[lines.length - 1];
      if (curLine.length === 0 && !tok.text.trim()) continue;
      if (curLine.length > 0 && curW + tok.width > maxW && tok.text.trim()) {
        // Trim trailing whitespace on previous run of line
        const lastRun = curLine[curLine.length - 1];
        lastRun.text = lastRun.text.replace(/\s+$/, '');
        lastRun.width = lastRun.font.widthOfTextAtSize(lastRun.text, fontSize);
        lines.push([]);
        curW = 0;
      }

      const targetLine = lines[lines.length - 1];
      const prevRun = targetLine[targetLine.length - 1];
      if (
        prevRun &&
        prevRun.font === tok.font &&
        prevRun.color === tok.color &&
        prevRun.underline === tok.underline
      ) {
        prevRun.text += tok.text;
        prevRun.width = prevRun.font.widthOfTextAtSize(prevRun.text, fontSize);
      } else {
        targetLine.push({ ...tok });
      }
      curW += tok.width;
    }

    const cleaned = lines
      .map((lineRuns) => {
        if (lineRuns.length > 0) {
          const last = lineRuns[lineRuns.length - 1];
          last.text = last.text.replace(/\s+$/, '');
          last.width = last.font.widthOfTextAtSize(last.text, fontSize);
        }
        return lineRuns.filter((r) => r.text.length > 0);
      })
      .filter((lineRuns) => lineRuns.length > 0);

    return cleaned.length > 0 ? cleaned : [];
  };

  const createdPages: ReturnType<typeof pdfDoc.addPage>[] = [];
  const addNewPage = () => {
    const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);
    const bgHex = settings.backgroundColor || '#FFFFFF';
    if (bgHex.toUpperCase() !== '#FFFFFF') {
      page.drawRectangle({ x: 0, y: 0, width: pageWidthPt, height: pageHeightPt, color: hexToRgb(bgHex) });
    }
    if (settings.borderEnabled) {
      page.drawRectangle({
        x: mLeftPt * 0.55,
        y: mBotPt * 0.55,
        width: pageWidthPt - (mLeftPt + mRightPt) * 0.55,
        height: pageHeightPt - (mTopPt + mBotPt) * 0.55,
        borderColor: hexToRgb(settings.borderColor || '#CBD5E1'),
        borderWidth: 1.5,
      });
    }
    createdPages.push(page);
    return page;
  };

  let currentPage = addNewPage();
  let cursorTopOffset = mTopPt;

  const ensureSpace = (neededH: number) => {
    if (cursorTopOffset + neededH > mTopPt + contentH) {
      currentPage = addNewPage();
      cursorTopOffset = mTopPt;
    }
  };

  for (const blk of blocks) {
    if (blk.kind === 'page-break') {
      currentPage = addNewPage();
      cursorTopOffset = mTopPt;
      continue;
    }

    if (blk.kind === 'image' && blk.imgSrc) {
      const c = document.createElement('canvas');
      try {
        const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = blk.imgSrc!;
        });
        c.width = imgEl.naturalWidth || 400;
        c.height = imgEl.naturalHeight || 300;
        requireConversionCanvas2d(c).drawImage(imgEl, 0, 0);
        const pngDataUrl = c.toDataURL('image/png');
        const bytes = decodeDataUrlBase64Bytes(pngDataUrl, 'embedded HTML image');
        const embedded = await pdfDoc.embedPng(bytes);

        const drawW = Math.min(contentW, (imgEl.naturalWidth || 300) * 0.75);
        const drawH = ((imgEl.naturalHeight || 200) / Math.max(1, imgEl.naturalWidth || 300)) * drawW;
        ensureSpace(drawH + 10);
        currentPage.drawImage(embedded, {
          x: mLeftPt,
          y: pageHeightPt - cursorTopOffset - drawH,
          width: drawW,
          height: drawH,
        });
        cursorTopOffset += drawH + 10;
      } catch {
        // Skip broken embedded image without aborting document export
      } finally {
        c.width = 0;
        c.height = 0;
      }
      continue;
    }

    if (blk.kind === 'table' && blk.rows) {
      const totalLogicalCols = Math.max(
        ...blk.rows.map((r) => r.reduce((s, c) => s + Math.max(1, c.colspan), 0)),
        1
      );
      const colUnitW = contentW / totalLogicalCols;
      const cellFs = 9.5;
      const cellLineH = 12.5;

      for (let rIdx = 0; rIdx < blk.rows.length; rIdx++) {
        const row = blk.rows[rIdx];
        const isHeaderRow = rIdx === 0 || row.every((c) => c.isHeader);
        const wrappedCells = await Promise.all(
          row.map((cell) => {
            const cSpan = Math.max(1, cell.colspan);
            const cellW = Math.max(20, colUnitW * cSpan - 10);
            return wrapWordsToWidth(
              cell.text,
              cellW,
              cellFs,
              'sans',
              isHeaderRow || Boolean(cell.isHeader),
              false
            );
          })
        );
        const maxLines = Math.max(...wrappedCells.map((lines) => lines.length), 1);
        const rowH = Math.max(22, maxLines * cellLineH + 10);
        ensureSpace(rowH);

        const defaultFill = isHeaderRow ? '#EFF6FF' : rIdx % 2 === 0 ? '#F8FAFC' : '#FFFFFF';
        const rowBottomY = pageHeightPt - cursorTopOffset - rowH;

        let logicalColCursor = 0;
        for (let cIdx = 0; cIdx < row.length; cIdx++) {
          const cell = row[cIdx];
          const cSpan = Math.max(1, cell.colspan);
          const cellBoxW = colUnitW * cSpan;
          const cellBoxX = mLeftPt + logicalColCursor * colUnitW;
          logicalColCursor += cSpan;

          currentPage.drawRectangle({
            x: cellBoxX,
            y: rowBottomY,
            width: cellBoxW,
            height: rowH,
            color: hexToRgb(cell.bgHex || defaultFill),
            borderColor: hexToRgb('#CBD5E1'),
            borderWidth: 0.75,
          });

          const cellText = cell.text;
          if (!cellText) continue;
          const innerW = Math.max(16, cellBoxW - 10);
          const isBoldCell = isHeaderRow || Boolean(cell.isHeader);
          const vecCellFont = await tryPickVectorFontForText(cellText, 'sans', isBoldCell, false);
          if (vecCellFont) {
            wrappedCells[cIdx].forEach((lineStr, lIdx) => {
              if (!lineStr) return;
              const y = rowBottomY + rowH - 5 - cellFs * 0.85 - lIdx * cellLineH;
              const lw = vecCellFont.widthOfTextAtSize(lineStr, cellFs);
              let textX = cellBoxX + 5;
              if (cell.align === 'center') textX = cellBoxX + Math.max(4, (cellBoxW - lw) / 2);
              if (cell.align === 'right') textX = cellBoxX + Math.max(4, cellBoxW - lw - 5);
              currentPage.drawText(lineStr, {
                x: textX,
                y,
                size: cellFs,
                font: vecCellFont,
                color: hexToRgb('#1E293B'),
              });
            });
          } else {
            const rendered = await renderUnicodeTextPng({
              text: cellText,
              fontSize: cellFs,
              fontFamily: 'sans',
              color: '#1E293B',
              bold: isBoldCell,
              italic: false,
              underline: false,
              align: cell.align || 'left',
              maxWidth: innerW,
            });
            const img = await pdfDoc.embedPng(rendered.pngBytes);
            const drawH = Math.min(rowH - 4, rendered.heightPt);
            const drawW =
              rendered.heightPt > rowH - 4
                ? Math.min(innerW, rendered.widthPt * (drawH / rendered.heightPt))
                : Math.min(innerW, rendered.widthPt);
            currentPage.drawImage(img, {
              x: cellBoxX + 4,
              y: rowBottomY + rowH - 3 - drawH,
              width: drawW,
              height: drawH,
            });
          }
        }
        cursorTopOffset += rowH;
      }
      cursorTopOffset += 10;
      continue;
    }

    const fontSize = blk.fontSize || 11.5;
    const tone = blk.fontTone || 'sans';
    const lineH = fontSize * 1.48;

    if (blk.kind === 'heading') cursorTopOffset += 6;

    const segs = blk.segments && blk.segments.length > 0
      ? blk.segments
      : [
          {
            text: blk.text || '',
            bold: Boolean(blk.bold),
            italic: Boolean(blk.italic),
            underline: Boolean(blk.underline),
            color: blk.color || '#1E293B',
            fontTone: tone,
          },
        ];

    const vectorSegLines = await wrapSegmentsVectorLines(segs, contentW, fontSize);
    if (vectorSegLines !== null) {
      for (const lineRuns of vectorSegLines) {
        ensureSpace(lineH);
        const totalLineW = lineRuns.reduce((s, r) => s + r.width, 0);
        let runX = mLeftPt;
        if (blk.align === 'center') runX = mLeftPt + Math.max(0, (contentW - totalLineW) / 2);
        if (blk.align === 'right') runX = mLeftPt + Math.max(0, contentW - totalLineW);
        const baselineY = pageHeightPt - cursorTopOffset - fontSize * 0.9;

        for (const run of lineRuns) {
          currentPage.drawText(run.text, {
            x: runX,
            y: baselineY,
            size: fontSize,
            font: run.font,
            color: hexToRgb(run.color),
          });
          if (run.underline && run.width > 0) {
            currentPage.drawLine({
              start: { x: runX, y: baselineY - 2 },
              end: { x: runX + run.width, y: baselineY - 2 },
              thickness: Math.max(0.7, fontSize * 0.06),
              color: hexToRgb(run.color),
            });
          }
          runX += run.width;
        }
        cursorTopOffset += lineH;
      }
    } else {
      const lines = await wrapWordsToWidth(
        blk.text || '',
        contentW,
        fontSize,
        tone,
        blk.bold,
        blk.italic
      );
      const unicodeFontFamily: PdfFontFamily =
        tone === 'serif' ? 'times' : tone === 'mono' ? 'courier' : 'arial';

      for (const line of lines) {
        ensureSpace(lineH);
        const colorHex = blk.color || '#1E293B';
        const vecFont = await tryPickVectorFontForText(line, tone, blk.bold, blk.italic);
        if (vecFont) {
          const lw = vecFont.widthOfTextAtSize(line, fontSize);
          let x = mLeftPt;
          if (blk.align === 'center') x = mLeftPt + Math.max(0, (contentW - lw) / 2);
          if (blk.align === 'right') x = mLeftPt + Math.max(0, contentW - lw);
          const baselineY = pageHeightPt - cursorTopOffset - fontSize * 0.9;
          currentPage.drawText(line, {
            x,
            y: baselineY,
            size: fontSize,
            font: vecFont,
            color: hexToRgb(colorHex),
          });
          if (blk.underline && lw > 0) {
            currentPage.drawLine({
              start: { x, y: baselineY - 2 },
              end: { x: x + lw, y: baselineY - 2 },
              thickness: Math.max(0.7, fontSize * 0.06),
              color: hexToRgb(colorHex),
            });
          }
        } else {
          const rendered = await renderUnicodeTextPng({
            text: line,
            fontSize,
            fontFamily: unicodeFontFamily,
            color: colorHex,
            bold: Boolean(blk.bold),
            italic: Boolean(blk.italic),
            underline: Boolean(blk.underline),
            align: blk.align || 'left',
            maxWidth: contentW,
          });
          const img = await pdfDoc.embedPng(rendered.pngBytes);
          let x = mLeftPt - 4;
          if (blk.align === 'center') x = mLeftPt + Math.max(0, (contentW - rendered.widthPt) / 2);
          if (blk.align === 'right') x = mLeftPt + Math.max(0, contentW - rendered.widthPt);
          currentPage.drawImage(img, {
            x,
            y: pageHeightPt - cursorTopOffset - rendered.heightPt + 2,
            width: rendered.widthPt,
            height: rendered.heightPt,
          });
        }
        cursorTopOffset += lineH;
      }
    }

    cursorTopOffset += blk.kind === 'heading' ? 8 : 6;
  }

  // Draw Header, Footer & Page Numbers
  const totalPages = createdPages.length;
  const fontReg = fonts.sans.reg;
  for (let i = 0; i < totalPages; i++) {
    const page = createdPages[i];
    const headerStr = settings.headerText.trim();
    const footerStr = settings.footerText.trim();

    if (headerStr) {
      const vecHeader = await tryPickVectorFontForText(headerStr, 'sans', false, false);
      if (vecHeader) {
        page.drawText(headerStr, {
          x: mLeftPt,
          y: pageHeightPt - mTopPt * 0.55,
          size: 9,
          font: vecHeader,
          color: rgb(0.39, 0.45, 0.55),
        });
      } else {
        const rendered = await renderUnicodeTextPng({
          text: headerStr,
          fontSize: 9,
          fontFamily: 'sans',
          color: '#64748B',
          bold: false,
          italic: false,
          underline: false,
          align: 'left',
          maxWidth: contentW,
        });
        const img = await pdfDoc.embedPng(rendered.pngBytes);
        page.drawImage(img, {
          x: mLeftPt,
          y: pageHeightPt - mTopPt * 0.55 - 4,
          width: rendered.widthPt,
          height: rendered.heightPt,
        });
      }
    }

    if (footerStr) {
      const vecFooter = await tryPickVectorFontForText(footerStr, 'sans', false, false);
      if (vecFooter) {
        page.drawText(footerStr, {
          x: mLeftPt,
          y: mBotPt * 0.5,
          size: 9,
          font: vecFooter,
          color: rgb(0.39, 0.45, 0.55),
        });
      } else {
        const rendered = await renderUnicodeTextPng({
          text: footerStr,
          fontSize: 9,
          fontFamily: 'sans',
          color: '#64748B',
          bold: false,
          italic: false,
          underline: false,
          align: 'left',
          maxWidth: contentW,
        });
        const img = await pdfDoc.embedPng(rendered.pngBytes);
        page.drawImage(img, {
          x: mLeftPt,
          y: mBotPt * 0.45,
          width: rendered.widthPt,
          height: rendered.heightPt,
        });
      }
    }

    if (settings.pageNumbering) {
      const pn = `${i + 1} / ${totalPages}`;
      const pw = fontReg.widthOfTextAtSize(pn, 9);
      page.drawText(pn, {
        x: pageWidthPt - mRightPt - pw,
        y: mBotPt * 0.5,
        size: 9,
        font: fontReg,
        color: rgb(0.39, 0.45, 0.55),
      });
    }
  }

  pdfDoc.setProducer('PDF MASTER Document Creator');
  const out = await pdfDoc.save();
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
  } finally {
    measureCanvas.width = 0;
    measureCanvas.height = 0;
  }
}
