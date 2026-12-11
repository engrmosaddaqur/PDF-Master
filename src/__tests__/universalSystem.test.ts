import { beforeEach, describe, expect, it } from 'vitest';
import { PDFDocument, rgb } from 'pdf-lib';
import type { DocumentRecord, FolderRecord, SavedSignature } from '../types';
import { DEFAULT_SETTINGS } from '../services/storageService';
import {
  clearSessionSnapshot,
  exportPortableSyncBundle,
  importPortableSyncBundle,
  isEncryptedSyncBundle,
  loadSessionSnapshot,
  saveSessionSnapshot,
} from '../services/continuityService';
import { extractPageTextBoxes } from '../services/pdfEngine';
import {
  checkPdfACompliance,
  computeDistanceUnits,
  computePolygonAreaUnits,
  computePolylineLengthUnits,
  convertToPdfA2b,
  formatMeasurementLabel,
  signDocumentBytesCryptographic,
  trueRedactPdfBytes,
  verifyDigitalSignature,
} from '../services/universalSecurityAndCompliance';

async function createSamplePdfWithText(text = 'Confidential Secret SSN 123-45-6789'): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  page.drawText(text, { x: 50, y: 740, size: 16, color: rgb(0, 0, 0) });
  doc.addPage([595, 842]);
  const bytes = await doc.save();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

describe('Universal PDF System — Security, Compliance, Continuity & CAD Math', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('signs PDF bytes with ECDSA P-256 and detects post-signing tampering', async () => {
    const pdfBytes = await createSamplePdfWithText('Contract Agreement');
    const { signedBytes, digitalSignature } = await signDocumentBytesCryptographic(pdfBytes, {
      signerName: 'Alice Rahman',
      signerOrg: 'Engineering Corp',
      reason: 'Final Approval',
      stampPageNumber: 1,
    });

    expect(digitalSignature.algorithm).toBe('ECDSA-P256');
    expect(digitalSignature.signerName).toBe('Alice Rahman');
    expect(digitalSignature.contentSha256Hex).toHaveLength(64);
    expect(digitalSignature.signatureHex.length).toBeGreaterThan(20);

    const validRes = await verifyDigitalSignature(signedBytes, digitalSignature);
    expect(validRes.status).toBe('valid');
    expect(validRes.signerName).toBe('Alice Rahman');

    // Mutate one byte to verify tamper detection
    const tampered = new Uint8Array(signedBytes.slice(0));
    tampered[Math.floor(tampered.length / 2)] ^= 0xff;
    const tamperedRes = await verifyDigitalSignature(tampered.buffer, digitalSignature);
    expect(tamperedRes.status).toBe('tampered');

    const unsignedRes = await verifyDigitalSignature(pdfBytes, undefined);
    expect(unsignedRes.status).toBe('unsigned');
  });

  it('permanently redacts target regions and strips underlying content stream text', async () => {
    const pdfBytes = await createSamplePdfWithText('SECRET_TOKEN_XYZ_9988');
    const boxesBefore = await extractPageTextBoxes(pdfBytes, 1, 0);
    const textBefore = boxesBefore.map((b) => b.str).join(' ');
    expect(textBefore.includes('SECRET_TOKEN_XYZ_9988')).toBe(true);

    const result = await trueRedactPdfBytes(pdfBytes, [
      { pageNumber: 1, xPct: 0.05, yPct: 0.08, wPct: 0.6, hPct: 0.08 },
    ]);

    expect(result.redactedPages).toEqual([1]);
    expect(result.redactionCount).toBe(1);

    const outDoc = await PDFDocument.load(result.bytes);
    expect(outDoc.getPageCount()).toBe(2);

    const boxesAfter = await extractPageTextBoxes(result.bytes, 1, 0);
    const textAfter = boxesAfter.map((b) => b.str).join(' ');
    expect(textAfter.includes('SECRET_TOKEN_XYZ_9988')).toBe(false);
    expect(boxesAfter).toHaveLength(0);
  });

  it('audits PDF/A-2b preflight and converts PDF with ISO 19005-2 XMP stream', async () => {
    const rawPdf = await createSamplePdfWithText('Archival Policy');
    const docWithForm = await PDFDocument.load(rawPdf);
    const form = docWithForm.getForm();
    const field = form.createTextField('applicant');
    field.setText('Jane Doe');
    field.addToPage(docWithForm.getPage(0), { x: 50, y: 650, width: 180, height: 24 });
    const formBytes = (await docWithForm.save()).buffer as ArrayBuffer;

    const initialReport = await checkPdfACompliance(formBytes);
    expect(initialReport.isCompliant).toBe(false);
    expect(initialReport.hasXmpPdfAId).toBe(false);
    expect(initialReport.hasInteractiveForms).toBe(true);

    const { bytes: convertedBytes, report: afterReport } = await convertToPdfA2b(formBytes, {
      title: 'Signed Policy 2026',
      author: 'Legal Archive',
    });

    expect(afterReport.isCompliant).toBe(true);
    expect(afterReport.hasXmpPdfAId).toBe(true);
    expect(afterReport.hasTitleMetadata).toBe(true);
    expect(afterReport.hasInteractiveForms).toBe(false);
    expect(afterReport.hasJavaScriptActions).toBe(false);

    const verifyDoc = await PDFDocument.load(convertedBytes);
    expect(verifyDoc.getTitle()).toBe('Signed Policy 2026');
  });

  it('persists session snapshots and round-trips plain & AES-GCM encrypted .pmbundle sync packages', async () => {
    saveSessionSnapshot({
      activeTab: 'files',
      workspace: { type: 'viewer', docId: 'doc_1' },
      openTabs: [
        { id: 'doc_doc_1', title: 'Blueprint.pdf', docId: 'doc_1', workspaceType: 'viewer' },
        { id: 'doc_ext_99', title: 'Transient.pdf', docId: 'ext_99', workspaceType: 'viewer' },
      ],
      activeTabId: 'doc_doc_1',
      savedAt: Date.now(),
    });

    const loadedSnap = loadSessionSnapshot();
    expect(loadedSnap).not.toBeNull();
    expect(loadedSnap?.openTabs).toHaveLength(1);
    expect(loadedSnap?.openTabs[0].docId).toBe('doc_1');

    clearSessionSnapshot();
    expect(loadSessionSnapshot()).toBeNull();

    const pdfBytes = await createSamplePdfWithText('Bundle Doc');
    const doc: DocumentRecord = {
      id: 'doc_sync_1',
      name: 'Blueprint.pdf',
      origin: 'imported',
      createdAt: 1000,
      updatedAt: 2000,
      lastOpenedAt: 2000,
      sizeBytes: pdfBytes.byteLength,
      pageCount: 2,
      isStarred: true,
      isShared: false,
      isTrashed: false,
      folderId: 'fld_1',
      pdfBytes,
      versions: [],
    };
    const folders: FolderRecord[] = [{ id: 'fld_1', name: 'CAD', color: '#2563EB', createdAt: 900 }];
    const signatures: SavedSignature[] = [];

    // Unencrypted bundle round-trip
    const plainBundle = await exportPortableSyncBundle(
      [doc],
      folders,
      signatures,
      DEFAULT_SETTINGS,
      undefined,
      { skipDeviceSave: true }
    );
    expect(plainBundle.encrypted).toBe(false);
    expect(await isEncryptedSyncBundle(plainBundle.bundleBuffer)).toBe(false);

    const restoredPlain = await importPortableSyncBundle(plainBundle.bundleBuffer);
    expect(restoredPlain.documents).toHaveLength(1);
    expect(restoredPlain.documents[0].name).toBe('Blueprint.pdf');
    expect(restoredPlain.folders).toEqual(folders);

    // Encrypted AES-GCM bundle round-trip
    const encBundle = await exportPortableSyncBundle(
      [doc],
      folders,
      signatures,
      DEFAULT_SETTINGS,
      'strong-pass-99',
      { skipDeviceSave: true }
    );
    expect(encBundle.encrypted).toBe(true);
    expect(await isEncryptedSyncBundle(encBundle.bundleBuffer)).toBe(true);

    await expect(importPortableSyncBundle(encBundle.bundleBuffer, 'wrong-pass')).rejects.toThrow();

    const restoredEnc = await importPortableSyncBundle(encBundle.bundleBuffer, 'strong-pass-99');
    expect(restoredEnc.documents).toHaveLength(1);
    expect(restoredEnc.documents[0].pdfBytes.byteLength).toBe(pdfBytes.byteLength);
  });

  it('computes accurate physical and calibrated CAD measurements for distance, polyline, and polygon area', () => {
    // Physical 72 DPI: 72 pt span equals exactly 1.00 in (or 25.4 mm)
    const distInches = computeDistanceUnits(
      { x: 0, y: 0 },
      { x: 0.1, y: 0 },
      720,
      1000,
      'in'
    );
    expect(distInches).toBeCloseTo(1.0, 4);

    // Calibrated architectural scale: 36 pt = 1 m => 72 pt span = 2.000 m
    const distMeters = computeDistanceUnits(
      { x: 0, y: 0 },
      { x: 0.1, y: 0 },
      720,
      1000,
      'm',
      36
    );
    expect(distMeters).toBeCloseTo(2.0, 4);
    expect(formatMeasurementLabel(distMeters, 'm', 'distance')).toBe('2.000 m');

    const perimeter = computePolylineLengthUnits(
      [
        { x: 0, y: 0 },
        { x: 0.1, y: 0 },
        { x: 0.1, y: 0.1 },
      ],
      720,
      720,
      'in'
    );
    expect(perimeter).toBeCloseTo(2.0, 4);

    // Square of 1 inch x 1 inch => area 1.00 in²
    const area = computePolygonAreaUnits(
      [
        { x: 0, y: 0 },
        { x: 0.1, y: 0 },
        { x: 0.1, y: 0.1 },
        { x: 0, y: 0.1 },
      ],
      720,
      720,
      'in'
    );
    expect(area).toBeCloseTo(1.0, 4);
    expect(formatMeasurementLabel(area, 'in', 'area')).toBe('1.00 in²');
  });
});
