import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { sanitizePageContentStreamsForBoxes } from '../services/pdfContentStream';
import { extractDocumentPagesText } from '../services/pdfEngine';

describe('pdfContentStream permanent redaction sanitization', () => {
  it('removes only text operators intersecting target redaction boxes while preserving other vector text', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595.28, 841.89]);

    page.drawText('SECRET_TOKEN_999', { x: 72, y: 700, size: 14, font, color: rgb(0, 0, 0) });
    page.drawText('PUBLIC_HEADER_INFO', { x: 72, y: 400, size: 14, font, color: rgb(0, 0, 0) });

    const initialBytes = await doc.save({ useObjectStreams: false });
    const loadedDoc = await PDFDocument.load(initialBytes);
    const loadedPage = loadedDoc.getPage(0);

    // PDF coordinates for y=700 baseline with size 14: approx [695..720]
    const result = sanitizePageContentStreamsForBoxes(loadedDoc, loadedPage, [
      { x1: 60, y1: 690, x2: 280, y2: 725 },
    ]);

    expect(result.modified).toBe(true);
    expect(result.strippedTextOps).toBeGreaterThan(0);

    const saved = await loadedDoc.save();
    const buf = saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) as ArrayBuffer;
    const pages = await extractDocumentPagesText(buf);
    const text = pages[0]?.text || '';
    expect(text).not.toContain('SECRET_TOKEN_999');
    expect(text).toContain('PUBLIC_HEADER_INFO');
  });
});
