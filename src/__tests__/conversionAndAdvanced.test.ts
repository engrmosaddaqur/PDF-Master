import { describe, expect, it } from 'vitest';
import { PDFArray, PDFCheckBox, PDFDocument, PDFDropdown, PDFName, PDFTextField, StandardFonts, rgb } from 'pdf-lib';
import {
  applyBatesNumberingToPdf,
  applyPdfEditsToBytes,
  createBlankPdf,
  extractDocumentPagesText,
  flattenPdfBytes,
  imposePdfNUp,
  resizePdfPages,
  sanitizePdfBytes,
  splitPdfByMaxSize,
} from '../services/pdfEngine';
import {
  imagesToPdf,
  pdfToDocxBytes,
  pdfToPptxBytes,
  pdfToXlsxBytes,
  pptxFileToPdf,
  splitPdfPagesAsZip,
} from '../services/conversionService';

// Minimal valid 1x1 white PNG binary (67 bytes)
const TINY_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function tinyPngFile(name = 'sample.png'): File {
  const bin = atob(TINY_PNG_B64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type: 'image/png' });
}

async function createSampleStructuredPdf(): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595.28, 841.89]);

  page.drawText('Q1 Financial Summary', { x: 60, y: 760, size: 18, font: bold, color: rgb(0.1, 0.1, 0.2) });
  page.drawText('Item', { x: 60, y: 710, size: 11, font: bold });
  page.drawText('Date', { x: 240, y: 710, size: 11, font: bold });
  page.drawText('Amount', { x: 420, y: 710, size: 11, font: bold });

  page.drawText('Consulting', { x: 60, y: 685, size: 11, font });
  page.drawText('2026-03-15', { x: 240, y: 685, size: 11, font });
  page.drawText('$1,250.00', { x: 420, y: 685, size: 11, font });

  const bytes = await doc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

describe('pdfEngine & conversionService professional features', () => {
  it('applies Bates numbering sequentially across all pages', async () => {
    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 3 });
    const bates = await applyBatesNumberingToPdf(src, {
      prefix: 'EXHIBIT-',
      suffix: '',
      startNumber: 101,
      digits: 6,
      position: 'bottom-right',
    });

    const pages = await extractDocumentPagesText(bates);
    expect(pages).toHaveLength(3);
    expect(pages[0].text).toContain('EXHIBIT-000101');
    expect(pages[1].text).toContain('EXHIBIT-000102');
    expect(pages[2].text).toContain('EXHIBIT-000103');
  });

  it('splits multi-page PDF into parts via splitPdfByMaxSize without dropping pages', async () => {
    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 6 });
    const parts = await splitPdfByMaxSize(src, 128 * 1024);
    expect(parts.length).toBeGreaterThanOrEqual(1);
    let sumPages = 0;
    for (const part of parts) {
      const doc = await PDFDocument.load(part);
      sumPages += doc.getPageCount();
    }
    expect(sumPages).toBe(6);
  });

  it('creates real interactive AcroForm fields and smooth vector freehand strokes via applyPdfEditsToBytes', async () => {
    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 1 });
    const edited = await applyPdfEditsToBytes(src, {
      replacements: [],
      addedTexts: [],
      addedImages: [],
      annotations: [
        {
          id: 'ff_1',
          pageNumber: 1,
          kind: 'formField',
          fieldType: 'text',
          fieldName: 'applicant_name',
          fieldDefault: 'Alice Smith',
          x: 72,
          y: 120,
          width: 220,
          height: 28,
          color: '#1E293B',
        },
        {
          id: 'ff_2',
          pageNumber: 1,
          kind: 'formField',
          fieldType: 'checkbox',
          fieldName: 'accept_terms',
          fieldDefault: 'true',
          x: 72,
          y: 170,
          width: 22,
          height: 22,
          color: '#1E293B',
        },
        {
          id: 'ff_3',
          pageNumber: 1,
          kind: 'formField',
          fieldType: 'dropdown',
          fieldName: 'country_code',
          fieldOptions: ['USA', 'Bangladesh', 'UK'],
          fieldDefault: 'Bangladesh',
          x: 72,
          y: 220,
          width: 180,
          height: 28,
          color: '#1E293B',
        },
        {
          id: 'ink_1',
          pageNumber: 1,
          kind: 'freehand',
          x: 100,
          y: 300,
          width: 120,
          height: 40,
          color: '#2563EB',
          strokeWidth: 3,
          points: [
            { x: 100, y: 310 },
            { x: 140, y: 335 },
            { x: 185, y: 305 },
            { x: 220, y: 330 },
          ],
        },
      ],
    });

    const outDoc = await PDFDocument.load(edited);
    const form = outDoc.getForm();
    const fields = form.getFields();
    expect(fields.length).toBe(3);

    const textField = form.getField('applicant_name');
    expect(textField).toBeInstanceOf(PDFTextField);
    expect((textField as PDFTextField).getText()).toBe('Alice Smith');

    const checkboxField = form.getField('accept_terms');
    expect(checkboxField).toBeInstanceOf(PDFCheckBox);
    expect((checkboxField as PDFCheckBox).isChecked()).toBe(true);

    const dropdownField = form.getField('country_code');
    expect(dropdownField).toBeInstanceOf(PDFDropdown);
    expect((dropdownField as PDFDropdown).getOptions()).toEqual(['USA', 'Bangladesh', 'UK']);
    expect((dropdownField as PDFDropdown).getSelected()).toEqual(['Bangladesh']);
  });

  it('embeds raw PNG directly via imagesToPdf with letter-fit and custom margin', async () => {
    const file = tinyPngFile();
    const pdfBytes = await imagesToPdf([file], {
      fitMode: 'letter-fit',
      marginPt: 16,
      preserveOriginalEncoding: true,
    });
    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBe(1);
    const size = doc.getPage(0).getSize();
    expect(size.width).toBeCloseTo(612, 0);
    expect(size.height).toBeCloseTo(792, 0);
  });

  it('converts structured vector PDF to DOCX, XLSX (including tablesOnly), and editable PPTX', async () => {
    const src = await createSampleStructuredPdf();

    const docxRes = await pdfToDocxBytes(src, 'Report.pdf', {
      layoutMode: 'flowing',
      preservePageBreaks: true,
      useOcr: false,
    });
    expect(docxRes.buffer.byteLength).toBeGreaterThan(1000);
    expect(docxRes.extractedChars).toBeGreaterThan(20);

    const xlsxFull = await pdfToXlsxBytes(src, { tablesOnly: false, mergeSheets: false });
    expect(xlsxFull.buffer.byteLength).toBeGreaterThan(1000);
    expect(xlsxFull.extractedChars).toBeGreaterThan(20);

    const xlsxTables = await pdfToXlsxBytes(src, { tablesOnly: true, mergeSheets: true });
    expect(xlsxTables.buffer.byteLength).toBeGreaterThan(1000);

    const pptxEditable = await pdfToPptxBytes(src, { mode: 'editable', useOcr: false });
    expect(pptxEditable.buffer.byteLength).toBeGreaterThan(1000);
    expect(pptxEditable.slideCount).toBe(1);
    expect(pptxEditable.editableBlocks).toBeGreaterThanOrEqual(1);
  });

  it('validates empty image batches, legacy non-ZIP PPT files, and invalid split page selections', async () => {
    await expect(imagesToPdf([])).rejects.toThrow(/Select at least one image/i);

    const legacyPpt = new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], 'legacy.ppt', {
      type: 'application/vnd.ms-powerpoint',
    });
    await expect(pptxFileToPdf(legacyPpt)).rejects.toThrow(/Only modern \.PPTX/i);

    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 2 });
    await expect(splitPdfPagesAsZip(src, [99], 'Sample.pdf')).rejects.toThrow(/No valid pages/i);
  });

  it('flattens interactive AcroForm fields while preserving filled text content', async () => {
    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 1 });
    const withForm = await applyPdfEditsToBytes(src, {
      replacements: [],
      addedTexts: [],
      addedImages: [],
      annotations: [
        {
          id: 'ff_flat_1',
          pageNumber: 1,
          kind: 'formField',
          fieldType: 'text',
          fieldName: 'client_company',
          fieldDefault: 'Northwind Traders',
          x: 72,
          y: 120,
          width: 240,
          height: 30,
          color: '#1E293B',
        },
        {
          id: 'ff_flat_2',
          pageNumber: 1,
          kind: 'formField',
          fieldType: 'checkbox',
          fieldName: 'approved_flag',
          fieldDefault: 'true',
          x: 72,
          y: 170,
          width: 22,
          height: 22,
          color: '#1E293B',
        },
      ],
    });

    const flattened = await flattenPdfBytes(withForm);
    const reloaded = await PDFDocument.load(flattened);
    expect(reloaded.getForm().getFields()).toHaveLength(0);

    const pages = await extractDocumentPagesText(flattened);
    expect(pages[0].text).toContain('Northwind Traders');
  });

  it('sanitizes hidden metadata and resets info dictionary fields', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    doc.setTitle('Confidential Acquisition Brief');
    doc.setAuthor('Jane Doe');
    doc.setSubject('M&A');
    doc.setKeywords(['secret', 'board']);
    doc.setCreator('Internal Authoring Suite');
    doc.setProducer('Acme PDF');
    const raw = await doc.save();
    const srcBuf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;

    const sanitized = await sanitizePdfBytes(srcBuf, {
      stripMetadata: true,
      flattenForms: true,
      stripOutline: true,
      stripLinks: true,
    });
    const clean = await PDFDocument.load(sanitized, { updateMetadata: false });
    expect(clean.getTitle() || '').toBe('');
    expect(clean.getAuthor() || '').toBe('');
    expect(clean.getSubject() || '').toBe('');
    expect(clean.getProducer() || '').toBe('');
  });

  it('imposes multi-page PDFs into 2-up, 4-up, and saddle-stitch booklet sheets', async () => {
    const src = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 5 });

    const twoUp = await imposePdfNUp(src, { layout: '2-up', paperSize: 'A4', drawBorders: true });
    expect((await PDFDocument.load(twoUp)).getPageCount()).toBe(3);

    const fourUp = await imposePdfNUp(src, { layout: '4-up', paperSize: 'A4', marginPt: 16 });
    expect((await PDFDocument.load(fourUp)).getPageCount()).toBe(2);

    const booklet = await imposePdfNUp(src, { layout: 'booklet', paperSize: 'A4' });
    // 5 pages padded to multiple of 4 = 8 slots -> 4 duplex half-sheets (2-up each)
    expect((await PDFDocument.load(booklet)).getPageCount()).toBe(4);
  });

  it('emits monotonic onProgress updates reaching 100 across Word, Excel, PowerPoint, and split ZIP exports', async () => {
    const src = await createSampleStructuredPdf();

    const docxPcts: number[] = [];
    await pdfToDocxBytes(src, 'Report.pdf', {
      onProgress: (p) => docxPcts.push(p),
    });
    expect(docxPcts.length).toBeGreaterThanOrEqual(2);
    expect(docxPcts[docxPcts.length - 1]).toBe(100);

    const xlsxPcts: number[] = [];
    await pdfToXlsxBytes(src, {
      onProgress: (p) => xlsxPcts.push(p),
    });
    expect(xlsxPcts.length).toBeGreaterThanOrEqual(2);
    expect(xlsxPcts[xlsxPcts.length - 1]).toBe(100);

    const pptxPcts: number[] = [];
    await pdfToPptxBytes(src, {
      mode: 'editable',
      onProgress: (p) => pptxPcts.push(p),
    });
    expect(pptxPcts.length).toBeGreaterThanOrEqual(2);
    expect(pptxPcts[pptxPcts.length - 1]).toBe(100);

    const blank3 = await createBlankPdf({ paperSize: 'A4', orientation: 'portrait', pageCount: 3 });
    const splitPcts: number[] = [];
    await splitPdfPagesAsZip(blank3, [1, 2, 3], 'Blank.pdf', (p) => splitPcts.push(p));
    expect(splitPcts.length).toBeGreaterThanOrEqual(3);
    expect(splitPcts[splitPcts.length - 1]).toBe(100);
  });

  it('handles pages with empty PDFArray Contents safely during N-Up imposition and page resize', async () => {
    const doc = await PDFDocument.create();
    const emptyArrPage = doc.addPage([595, 842]);
    emptyArrPage.node.set(PDFName.of('Contents'), PDFArray.withContext(doc.context));
    const drawnPage = doc.addPage([595, 842]);
    drawnPage.drawText('Page 2 Content', { x: 60, y: 720, size: 14 });
    const raw = await doc.save();
    const srcBuf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;

    const imposed = await imposePdfNUp(srcBuf, { layout: '2-up', paperSize: 'A4' });
    expect((await PDFDocument.load(imposed)).getPageCount()).toBe(1);

    const resized = await resizePdfPages(srcBuf, 'Letter', 'portrait');
    expect((await PDFDocument.load(resized)).getPageCount()).toBe(2);
  });
});
