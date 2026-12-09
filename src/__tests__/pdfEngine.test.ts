import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  addHeaderFooterToPdf,
  addPageNumbersToPdf,
  addWatermarkToPdf,
  computeSha256Hex,
  createBlankPdf,
  cropPdfPages,
  decryptVaultBytes,
  encryptVaultBytes,
  getPdfDocumentInfo,
  hexToRgb,
  insertBlankPagesIntoPdf,
  insertPdfIntoDocument,
  mergePdfs,
  organizePdfPages,
  parsePageSelectionSpec,
  remapBookmarksAfterPlan,
  repairPdfBytes,
  resizePdfPages,
  rotateAllPages,
  splitPdfByRanges,
  updatePdfMetadata,
} from '../services/pdfEngine';

describe('pdfEngine core operations', () => {
  it('creates blank PDFs with requested paper size, orientation, and page count', async () => {
    const bytes = await createBlankPdf({
      paperSize: 'A4',
      orientation: 'landscape',
      pageCount: 3,
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeGreaterThan(height);
  });

  it('merges multiple PDFs and preserves combined page count', async () => {
    const a = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 2 });
    const b = await createBlankPdf({ paperSize: 'Letter', orientation: 'portrait', pageCount: 3 });

    const merged = await mergePdfs([a, b]);
    const doc = await PDFDocument.load(merged);
    expect(doc.getPageCount()).toBe(5);
  });

  it('splits PDF by requested 1-based page numbers', async () => {
    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 5 });
    const split = await splitPdfByRanges(src, [1, 3, 5]);
    const doc = await PDFDocument.load(split);
    expect(doc.getPageCount()).toBe(3);
  });

  it('rotates all or specific pages accurately', async () => {
    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 2 });
    const rotated = await rotateAllPages(src, 90, [2]);
    const doc = await PDFDocument.load(rotated);
    expect(doc.getPage(0).getRotation().angle).toBe(0);
    expect(doc.getPage(1).getRotation().angle).toBe(90);
  });

  it('crops selected pages proportionally', async () => {
    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 2 });
    const beforeDoc = await PDFDocument.load(src);
    const origW = beforeDoc.getPage(0).getWidth();
    const origH = beforeDoc.getPage(0).getHeight();

    const cropped = await cropPdfPages(
      src,
      { topPct: 0.1, rightPct: 0.1, bottomPct: 0.1, leftPct: 0.1 },
      [1]
    );
    const afterDoc = await PDFDocument.load(cropped);
    expect(afterDoc.getPage(0).getCropBox().width).toBeCloseTo(origW * 0.8, 1);
    expect(afterDoc.getPage(0).getCropBox().height).toBeCloseTo(origH * 0.8, 1);
    expect(afterDoc.getPage(1).getCropBox().width).toBeCloseTo(origW, 1);
  });

  it('resizes PDF pages to target paper dimensions and orientation', async () => {
    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 1 });
    const resized = await resizePdfPages(src, 'Letter', 'landscape');
    const doc = await PDFDocument.load(resized);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeGreaterThan(height);
    expect(width).toBeCloseTo(792, 0);
    expect(height).toBeCloseTo(612, 0);
  });

  it('reorders and inserts blank pages via organizePdfPages', async () => {
    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 2 });
    const out = await organizePdfPages(src, [
      { sourcePageIndex: 1, rotationDelta: 90 },
      { sourcePageIndex: null, rotationDelta: 0, insertBlank: true },
      { sourcePageIndex: 0, rotationDelta: 0 },
    ]);
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getPage(0).getRotation().angle).toBe(90);
  });

  it('updates metadata cleanly and adds watermarks, page numbers, and headers/footers', async () => {
    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 2 });
    const withMeta = await updatePdfMetadata(src, {
      title: 'Annual Report',
      author: 'Finance Team',
      subject: 'Summary',
      keywords: 'q4, finance',
    });
    const metaDoc = await PDFDocument.load(withMeta);
    expect(metaDoc.getTitle()).toBe('Annual Report');
    expect(metaDoc.getAuthor()).toBe('Finance Team');
    expect(metaDoc.getSubject()).toBe('Summary');

    const wm = await addWatermarkToPdf(withMeta, {
      text: 'CONFIDENTIAL',
      opacity: 0.3,
      fontSize: 40,
      color: '#2563EB',
      angle: 45,
    });
    const numbered = await addPageNumbersToPdf(wm, 'bottom-center', 'pageOfTotal', {
      startNumber: 1,
      skipFirstPage: false,
      fontSize: 10,
    });
    const headed = await addHeaderFooterToPdf(numbered, 'Header Text', 'Footer Text');
    const repaired = await repairPdfBytes(headed);
    const finalDoc = await PDFDocument.load(repaired);
    expect(finalDoc.getPageCount()).toBe(2);
  });

  it('computes deterministic SHA-256 digests and round-trips AES-256-GCM vault encryption', async () => {
    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 1 });
    const h1 = await computeSha256Hex(src);
    const h2 = await computeSha256Hex(src);
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);

    const enc = await encryptVaultBytes(src, 'secret123');
    const dec = await decryptVaultBytes(enc.encrypted, 'secret123', enc.saltB64, enc.ivB64);
    expect(new Uint8Array(dec)).toEqual(new Uint8Array(src));

    await expect(
      decryptVaultBytes(enc.encrypted, 'wrongpass', enc.saltB64, enc.ivB64)
    ).rejects.toThrow();
  });

  it('guards malformed hex colors and reads PDF document info cleanly', async () => {
    const fallbackColor = hexToRgb('invalid');
    expect(fallbackColor.red).toBeGreaterThanOrEqual(0);
    expect(Number.isNaN(fallbackColor.red)).toBe(false);
    expect(hexToRgb('#FF0000').red).toBeCloseTo(1, 2);

    const pdf = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 2 });
    const info = await getPdfDocumentInfo(pdf);
    expect(info.pageCount).toBe(2);
    expect(info.title).toBeUndefined();
  });

  it('inserts blank pages matching target page size or explicit preset and supports selective PDF insertion', async () => {
    const base = await createBlankPdf({ paperSize: 'Letter', orientation: 'portrait', pageCount: 2 });
    const extra = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 4 });

    const withBlank = await insertBlankPagesIntoPdf(base, 1, 2, 'match-target');
    const blankDoc = await PDFDocument.load(withBlank);
    expect(blankDoc.getPageCount()).toBe(4);
    expect(blankDoc.getPage(1).getWidth()).toBeCloseTo(612, 0);
    expect(blankDoc.getPage(1).getHeight()).toBeCloseTo(792, 0);

    const withSelectiveExtra = await insertPdfIntoDocument(withBlank, extra, 2, [2, 4]);
    const combinedDoc = await PDFDocument.load(withSelectiveExtra);
    expect(combinedDoc.getPageCount()).toBe(6);
    expect(combinedDoc.getPage(2).getWidth()).toBeCloseTo(595.28, 0);
  });

  it('parses page selection specs and remaps bookmarks across deletions, insertions, and reorders', () => {
    expect(parsePageSelectionSpec('1, 3-5, 2, 99, 4', 6)).toEqual([1, 2, 3, 4, 5]);
    expect(parsePageSelectionSpec('5-3', 5)).toEqual([3, 4, 5]);

    // Original bookmarks on 1-based pages [1, 3, 4] (0-based [0, 2, 3])
    // Suppose blank page inserted before pos 1, page 2 removed, page 4 moved before page 1
    expect(remapBookmarksAfterPlan([1, 3, 4], [3, null, 0, 2])).toEqual([1, 3, 4]);
    expect(remapBookmarksAfterPlan([1, 3], [null, 2, 0])).toEqual([2, 3]);
    expect(remapBookmarksAfterPlan([2, 4], [0, 2])).toEqual([]);
  });
});
