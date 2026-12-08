import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName, PDFNumber, StandardFonts, rgb } from 'pdf-lib';
import {
  buildPdfPermissionsBitmask,
  decryptPdfWithPassword,
  encryptPdfWithPassword,
} from '../services/pdfSecurity';
import { extractDocumentPagesText } from '../services/pdfEngine';

async function createTextPdf(line: string): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595.28, 841.89]);
  page.drawText(line, { x: 72, y: 740, size: 14, font, color: rgb(0.1, 0.1, 0.1) });
  const bytes = await doc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

describe('pdfSecurity encryption & decryption', () => {
  it('builds ISO permission bitmasks accurately', () => {
    const allAllowed = buildPdfPermissionsBitmask({
      allowPrint: true,
      allowModify: true,
      allowCopy: true,
      allowAnnotate: true,
    });
    const printOnly = buildPdfPermissionsBitmask({
      allowPrint: true,
      allowModify: false,
      allowCopy: false,
      allowAnnotate: false,
    });
    const restricted = buildPdfPermissionsBitmask({
      allowPrint: false,
      allowModify: false,
      allowCopy: false,
      allowAnnotate: false,
    });

    expect(allAllowed).not.toBe(restricted);
    expect((printOnly & (1 << 2)) !== 0).toBe(true);
    expect((printOnly & (1 << 4)) === 0).toBe(true);
    expect((restricted & (1 << 2)) === 0).toBe(true);
    expect((restricted & (1 << 3)) === 0).toBe(true);
  });

  it('encrypts with AES-256 (V=5, R=6), AES-128 (V=4, R=4), and RC4-128 (V=2, R=3) and round-trips losslessly', async () => {
    const src = await createTextPdf('Confidential Vector Clause 2026');

    for (const cipher of ['aes-256', 'aes-128', 'rc4-128'] as const) {
      const encrypted = await encryptPdfWithPassword(src, 'userPass!1', 'ownerPass!2', {
        cipher,
        permissions: { allowPrint: true, allowCopy: false, allowModify: false, allowAnnotate: true },
      });

      const encDoc = await PDFDocument.load(encrypted, { ignoreEncryption: true });
      expect(encDoc.isEncrypted).toBe(true);
      const encRef = encDoc.context.trailerInfo.Encrypt;
      const encDict = encRef ? encDoc.context.lookup(encRef) : null;
      expect(encDict).toBeInstanceOf(PDFDict);
      if (encDict instanceof PDFDict) {
        const vNum = encDict.lookup(PDFName.of('V'));
        const rNum = encDict.lookup(PDFName.of('R'));
        expect(vNum).toBeInstanceOf(PDFNumber);
        expect(rNum).toBeInstanceOf(PDFNumber);
        if (cipher === 'aes-256') {
          expect((vNum as PDFNumber).asNumber()).toBe(5);
          expect((rNum as PDFNumber).asNumber()).toBe(6);
        } else if (cipher === 'aes-128') {
          expect((vNum as PDFNumber).asNumber()).toBe(4);
          expect((rNum as PDFNumber).asNumber()).toBe(4);
        } else {
          expect((vNum as PDFNumber).asNumber()).toBe(2);
          expect((rNum as PDFNumber).asNumber()).toBe(3);
        }
      }

      // Wrong password must fail
      await expect(decryptPdfWithPassword(encrypted, 'wrongPass')).rejects.toThrow();

      // Decrypt with user password preserves vector text
      const decUser = await decryptPdfWithPassword(encrypted, 'userPass!1');
      const decDocUser = await PDFDocument.load(decUser);
      expect(decDocUser.isEncrypted).toBe(false);
      expect(decDocUser.getPageCount()).toBe(1);
      const extracted = await extractDocumentPagesText(decUser);
      expect(extracted[0]?.text).toContain('Confidential Vector Clause 2026');

      // Decrypt with owner password also works
      const decOwner = await decryptPdfWithPassword(encrypted, 'ownerPass!2');
      const decDocOwner = await PDFDocument.load(decOwner);
      expect(decDocOwner.isEncrypted).toBe(false);
    }
  });
});
