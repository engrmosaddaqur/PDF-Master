import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFString,
} from 'pdf-lib';

// ISO 32000-1 Section 7.6.3.3 padding bytes (32 bytes)
const PDF_PADDING = new Uint8Array([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41,
  0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80,
  0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

export type PdfEncryptionCipher = 'aes-256' | 'aes-128' | 'rc4-128';

export interface PdfPermissionsOptions {
  allowPrint?: boolean;
  allowModify?: boolean;
  allowCopy?: boolean;
  allowAnnotate?: boolean;
}

export interface EncryptPdfOptions {
  cipher?: PdfEncryptionCipher;
  permissions?: PdfPermissionsOptions;
}

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = new Uint32Array(64);
for (let i = 0; i < 64; i++) {
  MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
}

function md5Bytes(input: Uint8Array): Uint8Array {
  const bitLen = input.length * 8;
  const padLen = ((56 - ((input.length + 1) % 64)) + 64) % 64;
  const msg = new Uint8Array(input.length + 1 + padLen + 8);
  msg.set(input, 0);
  msg[input.length] = 0x80;
  const dv = new DataView(msg.buffer);
  dv.setUint32(msg.length - 8, bitLen >>> 0, true);
  dv.setUint32(msg.length - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < msg.length; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) {
      M[j] = dv.getUint32(offset + j * 4, true);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;
    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      const rot = MD5_S[i];
      B = (B + ((F << rot) | (F >>> (32 - rot)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, a0, true);
  outDv.setUint32(4, b0, true);
  outDv.setUint32(8, c0, true);
  outDv.setUint32(12, d0, true);
  return out;
}

function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const S = new Uint8Array(256);
  for (let i = 0; i < 256; i++) S[i] = i;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + S[i] + key[i % key.length]) & 0xff;
    const tmp = S[i];
    S[i] = S[j];
    S[j] = tmp;
  }
  const out = new Uint8Array(data.length);
  let a = 0;
  let b = 0;
  for (let k = 0; k < data.length; k++) {
    a = (a + 1) & 0xff;
    b = (b + S[a]) & 0xff;
    const tmp = S[a];
    S[a] = S[b];
    S[b] = tmp;
    out[k] = data[k] ^ S[(S[a] + S[b]) & 0xff];
  }
  return out;
}

function padPassword(pw: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < pw.length && bytes.length < 32; i++) {
    bytes.push(pw.charCodeAt(i) & 0xff);
  }
  const padded = new Uint8Array(32);
  for (let i = 0; i < bytes.length; i++) padded[i] = bytes[i];
  for (let i = bytes.length; i < 32; i++) padded[i] = PDF_PADDING[i - bytes.length];
  return padded;
}

function toHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += bytes[i].toString(16).padStart(2, '0');
  }
  return s.toUpperCase();
}

function xorKeyWithByte(key: Uint8Array, val: number): Uint8Array {
  const out = new Uint8Array(key.length);
  for (let i = 0; i < key.length; i++) out[i] = key[i] ^ val;
  return out;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function bytesEqual(a: Uint8Array, b: Uint8Array, len?: number): boolean {
  const n = len ?? Math.min(a.length, b.length);
  if (a.length < n || b.length < n) return false;
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function buildPdfPermissionsBitmask(perms?: PdfPermissionsOptions): number {
  const allowPrint = perms?.allowPrint ?? true;
  const allowModify = perms?.allowModify ?? true;
  const allowCopy = perms?.allowCopy ?? true;
  const allowAnnotate = perms?.allowAnnotate ?? true;

  // ISO 32000-1 Table 22: Bits 1-2 = 0, Bits 7-8 = 1 (192), Bits 13-32 = 1 (-4096) -> base -3904
  let p = -3904;
  if (allowPrint) p |= 4 | 2048; // Print + High-quality print
  if (allowModify) p |= 8 | 1024; // Modify contents + Document assembly
  if (allowCopy) p |= 16 | 512; // Copy text + Accessibility extract
  if (allowAnnotate) p |= 32 | 256; // Annotations + Fill form fields
  if (allowModify && allowPrint && allowCopy && allowAnnotate) {
    return -4;
  }
  return p | 0;
}

async function shaDigest(alg: 'SHA-256' | 'SHA-384' | 'SHA-512', data: Uint8Array): Promise<Uint8Array> {
  const buf = await crypto.subtle.digest(alg, data as unknown as BufferSource);
  return new Uint8Array(buf);
}

async function aesCbcEncryptWithPkcs7(keyBytes: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes as unknown as BufferSource,
    { name: 'AES-CBC' },
    false,
    ['encrypt']
  );
  const enc = await crypto.subtle.encrypt(
    { name: 'AES-CBC', iv: iv as unknown as BufferSource },
    key,
    data as unknown as BufferSource
  );
  return new Uint8Array(enc);
}

async function aesCbcDecryptWithPkcs7(keyBytes: Uint8Array, iv: Uint8Array, ciphertext: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes as unknown as BufferSource,
    { name: 'AES-CBC' },
    false,
    ['decrypt']
  );
  const dec = await crypto.subtle.decrypt(
    { name: 'AES-CBC', iv: iv as unknown as BufferSource },
    key,
    ciphertext as unknown as BufferSource
  );
  return new Uint8Array(dec);
}

async function aesCbcEncryptRawBlocks(keyBytes: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  // WebCrypto adds 16 bytes PKCS#7 padding when data is a multiple of 16; slice off the final padding block
  const full = await aesCbcEncryptWithPkcs7(keyBytes, iv, data);
  return full.slice(0, data.length);
}

async function aesCbcDecryptRaw32(keyBytes: Uint8Array, iv: Uint8Array, cipher32: Uint8Array): Promise<Uint8Array> {
  // Decrypt 32-byte key blob (UE/OE) encrypted with zero IV and NoPadding:
  // Construct a synthetic 3rd ciphertext block that decrypts with valid 0x10 PKCS#7 padding via WebCrypto
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes as unknown as BufferSource,
    { name: 'AES-CBC' },
    false,
    ['encrypt', 'decrypt']
  );
  // First compute the expected padded block by encrypting 16 bytes of 0x10 with zero IV -> E_K(0x10^16)
  // Actually E_K(0x10.. ^ C_last) is needed, so encrypt (0x10 XOR C_last):
  const lastBlock = cipher32.slice(16, 32);
  const padInput = new Uint8Array(16);
  for (let i = 0; i < 16; i++) padInput[i] = 0x10 ^ lastBlock[i];
  const syntheticPadBlockFull = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-CBC', iv: new Uint8Array(16) as unknown as BufferSource },
      key,
      padInput as unknown as BufferSource
    )
  );
  const extended = concatBytes(cipher32, syntheticPadBlockFull.slice(0, 16));
  const dec = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-CBC', iv: iv as unknown as BufferSource },
      key,
      extended as unknown as BufferSource
    )
  );
  return dec.slice(0, 32);
}

async function aesPdfEncryptData(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const ciphertext = await aesCbcEncryptWithPkcs7(keyBytes, iv, data);
  return concatBytes(iv, ciphertext);
}

async function aesPdfDecryptData(keyBytes: Uint8Array, raw: Uint8Array): Promise<Uint8Array> {
  if (raw.length === 0) return new Uint8Array(0);
  if (raw.length < 32 || raw.length % 16 !== 0) {
    throw new Error('Malformed AES encrypted PDF stream/string.');
  }
  const iv = raw.slice(0, 16);
  const ct = raw.slice(16);
  return aesCbcDecryptWithPkcs7(keyBytes, iv, ct);
}

/**
 * ISO 32000-2 Algorithm 2.B: Hardened hash function for R=6 encryption.
 */
async function computeHashR6(
  passwordUtf8: Uint8Array,
  salt8: Uint8Array,
  u48?: Uint8Array
): Promise<Uint8Array> {
  const uSlice = u48 ? u48.slice(0, 48) : new Uint8Array(0);
  let k = await shaDigest('SHA-256', concatBytes(passwordUtf8, salt8, uSlice));

  for (let round = 0; round < 192; round++) {
    const unit = concatBytes(passwordUtf8, k, uSlice);
    const k1 = new Uint8Array(unit.length * 64);
    for (let r = 0; r < 64; r++) {
      k1.set(unit, r * unit.length);
    }

    const e = await aesCbcEncryptRawBlocks(k.slice(0, 16), k.slice(16, 32), k1);

    let sumMod3 = 0;
    for (let i = 0; i < 16; i++) {
      sumMod3 = (sumMod3 + e[i]) % 3;
    }
    if (sumMod3 === 0) k = await shaDigest('SHA-256', e);
    else if (sumMod3 === 1) k = await shaDigest('SHA-384', e);
    else k = await shaDigest('SHA-512', e);

    if (round >= 63 && e[e.length - 1] <= round - 31) {
      break;
    }
  }

  return k.slice(0, 32);
}

async function transformObjectStringsInPlaceAsync(
  obj: unknown,
  transform: (raw: Uint8Array) => Promise<Uint8Array>
): Promise<void> {
  if (obj instanceof PDFDict) {
    for (const [k, v] of obj.entries()) {
      if (v instanceof PDFString || v instanceof PDFHexString) {
        const res = await transform(v.asBytes());
        obj.set(k, PDFHexString.of(toHex(res)));
      } else {
        await transformObjectStringsInPlaceAsync(v, transform);
      }
    }
  } else if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i++) {
      const v = obj.get(i);
      if (v instanceof PDFString || v instanceof PDFHexString) {
        const res = await transform(v.asBytes());
        obj.set(i, PDFHexString.of(toHex(res)));
      } else {
        await transformObjectStringsInPlaceAsync(v, transform);
      }
    }
  }
}

function decryptStringsToPdfTextInPlace(
  obj: unknown,
  transform: (raw: Uint8Array) => Uint8Array
): void {
  if (obj instanceof PDFDict) {
    for (const [k, v] of obj.entries()) {
      if (v instanceof PDFString || v instanceof PDFHexString) {
        const res = transform(v.asBytes());
        obj.set(k, PDFHexString.of(toHex(res)));
      } else {
        decryptStringsToPdfTextInPlace(v, transform);
      }
    }
  } else if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i++) {
      const v = obj.get(i);
      if (v instanceof PDFString || v instanceof PDFHexString) {
        const res = transform(v.asBytes());
        obj.set(i, PDFHexString.of(toHex(res)));
      } else {
        decryptStringsToPdfTextInPlace(v, transform);
      }
    }
  }
}

function computeRc4ObjectKey(
  encKey: Uint8Array,
  objNum: number,
  genNum: number,
  isAesSalt: boolean
): Uint8Array {
  const extra = isAesSalt ? 9 : 5;
  const input = new Uint8Array(encKey.length + extra);
  input.set(encKey, 0);
  input[encKey.length] = objNum & 0xff;
  input[encKey.length + 1] = (objNum >> 8) & 0xff;
  input[encKey.length + 2] = (objNum >> 16) & 0xff;
  input[encKey.length + 3] = genNum & 0xff;
  input[encKey.length + 4] = (genNum >> 8) & 0xff;
  if (isAesSalt) {
    input[encKey.length + 5] = 0x73; // 's'
    input[encKey.length + 6] = 0x41; // 'A'
    input[encKey.length + 7] = 0x6c; // 'l'
    input[encKey.length + 8] = 0x54; // 'T'
  }
  const digest = md5Bytes(input);
  return digest.slice(0, Math.min(16, encKey.length + 5));
}

function deriveRc4OrAes128Keys(
  userPw: string,
  ownerPw: string,
  permissions: number,
  idBytes: Uint8Array,
  revision: 2 | 3 | 4,
  keyLenBytes = 16
): { encKey: Uint8Array; oValue: Uint8Array; uValue: Uint8Array } {
  const pBytes = new Uint8Array(4);
  new DataView(pBytes.buffer).setInt32(0, permissions, true);

  let oKey = md5Bytes(padPassword(ownerPw));
  if (revision >= 3) {
    for (let i = 0; i < 50; i++) {
      oKey = md5Bytes(oKey.slice(0, keyLenBytes));
    }
  }
  oKey = oKey.slice(0, keyLenBytes);

  let oValue = rc4(oKey, padPassword(userPw));
  if (revision >= 3) {
    for (let i = 1; i <= 19; i++) {
      oValue = rc4(xorKeyWithByte(oKey, i), oValue);
    }
  }

  const paddedUser = padPassword(userPw);
  const keySeed = concatBytes(paddedUser, oValue, pBytes, idBytes);
  let encKey = md5Bytes(keySeed);
  if (revision >= 3) {
    for (let i = 0; i < 50; i++) {
      encKey = md5Bytes(encKey.slice(0, keyLenBytes));
    }
  }
  encKey = encKey.slice(0, keyLenBytes);

  let uValue: Uint8Array;
  if (revision === 2) {
    uValue = rc4(encKey, PDF_PADDING);
  } else {
    const uSeed = concatBytes(PDF_PADDING, idBytes);
    let uHash = rc4(encKey, md5Bytes(uSeed));
    for (let i = 1; i <= 19; i++) {
      uHash = rc4(xorKeyWithByte(encKey, i), uHash);
    }
    uValue = new Uint8Array(32);
    uValue.set(uHash, 0);
  }

  return { encKey, oValue, uValue };
}

/**
 * Encrypts a PDF with password protection and granular permissions.
 * Supports:
 * - 'aes-256': ISO 32000-2 Standard Security Handler V=5, R=6 (AES-256-CBC)
 * - 'aes-128': ISO 32000-1 Standard Security Handler V=4, R=4 (AES-128-CBC)
 * - 'rc4-128': ISO 32000-1 Standard Security Handler V=2, R=3 (RC4-128)
 */
export async function encryptPdfWithPassword(
  buf: ArrayBuffer,
  userPassword: string,
  ownerPassword?: string,
  options?: EncryptPdfOptions
): Promise<ArrayBuffer> {
  const cleanUserPw = userPassword;
  if (!cleanUserPw) {
    throw new Error('Password cannot be empty');
  }
  const cleanOwnerPw = ownerPassword && ownerPassword.length > 0 ? ownerPassword : cleanUserPw;
  const cipher: PdfEncryptionCipher = options?.cipher || 'aes-256';
  const permissions = buildPdfPermissionsBitmask(options?.permissions);

  const srcCopy = new ArrayBuffer(buf.byteLength);
  new Uint8Array(srcCopy).set(new Uint8Array(buf));
  const initialDoc = await PDFDocument.load(srcCopy, { ignoreEncryption: true });
  const normalizedBytes = await initialDoc.save({
    useObjectStreams: false,
    updateFieldAppearances: false,
  });

  const doc = await PDFDocument.load(normalizedBytes, { updateMetadata: false });
  const idBytes = new Uint8Array(16);
  crypto.getRandomValues(idBytes);

  if (cipher === 'aes-256') {
    const utf8 = new TextEncoder();
    const userPwBytes = utf8.encode(cleanUserPw).slice(0, 127);
    const ownerPwBytes = utf8.encode(cleanOwnerPw).slice(0, 127);
    const fileEncKey = crypto.getRandomValues(new Uint8Array(32));

    const uValSalt = crypto.getRandomValues(new Uint8Array(8));
    const uKeySalt = crypto.getRandomValues(new Uint8Array(8));
    const uHash = await computeHashR6(userPwBytes, uValSalt);
    const uValue = concatBytes(uHash, uValSalt, uKeySalt);

    const ueKey = await computeHashR6(userPwBytes, uKeySalt);
    const ueValue = await aesCbcEncryptRawBlocks(ueKey, new Uint8Array(16), fileEncKey);

    const oValSalt = crypto.getRandomValues(new Uint8Array(8));
    const oKeySalt = crypto.getRandomValues(new Uint8Array(8));
    const oHash = await computeHashR6(ownerPwBytes, oValSalt, uValue);
    const oValue = concatBytes(oHash, oValSalt, oKeySalt);

    const oeKey = await computeHashR6(ownerPwBytes, oKeySalt, uValue);
    const oeValue = await aesCbcEncryptRawBlocks(oeKey, new Uint8Array(16), fileEncKey);

    // Build 16-byte /Perms block (Algorithm 2.A / 10): bytes 0..3 = P LE, 4..7 = 0xFFFFFFFF, 8 = 'T', 9..11 = 'adb', 12..15 = random
    const permsBlock = new Uint8Array(16);
    new DataView(permsBlock.buffer).setInt32(0, permissions, true);
    permsBlock[4] = 0xff;
    permsBlock[5] = 0xff;
    permsBlock[6] = 0xff;
    permsBlock[7] = 0xff;
    permsBlock[8] = 0x54; // 'T' (EncryptMetadata = true)
    permsBlock[9] = 0x61; // 'a'
    permsBlock[10] = 0x64; // 'd'
    permsBlock[11] = 0x62; // 'b'
    crypto.getRandomValues(permsBlock.subarray(12, 16));
    const permsEnc = await aesCbcEncryptRawBlocks(fileEncKey, new Uint8Array(16), permsBlock);

    const indirects = doc.context.enumerateIndirectObjects();
    for (const [ref, obj] of indirects) {
      await transformObjectStringsInPlaceAsync(obj, (raw) => aesPdfEncryptData(fileEncKey, raw));
      if (obj instanceof PDFRawStream) {
        const encStream = await aesPdfEncryptData(fileEncKey, obj.contents);
        doc.context.assign(ref, PDFRawStream.of(obj.dict, encStream));
      }
    }

    const stdCf = doc.context.obj({
      AuthEvent: PDFName.of('DocOpen'),
      CFM: PDFName.of('AESV3'),
      Length: PDFNumber.of(32),
    });
    const cfDict = doc.context.obj({ StdCF: stdCf });
    const encryptDict = doc.context.obj({
      Filter: PDFName.of('Standard'),
      V: PDFNumber.of(5),
      R: PDFNumber.of(6),
      Length: PDFNumber.of(256),
      CF: cfDict,
      StmF: PDFName.of('StdCF'),
      StrF: PDFName.of('StdCF'),
      EncryptMetadata: true,
      P: PDFNumber.of(permissions),
      O: PDFHexString.of(toHex(oValue)),
      U: PDFHexString.of(toHex(uValue)),
      OE: PDFHexString.of(toHex(oeValue)),
      UE: PDFHexString.of(toHex(ueValue)),
      Perms: PDFHexString.of(toHex(permsEnc)),
    });
    doc.context.trailerInfo.Encrypt = doc.context.register(encryptDict);
  } else if (cipher === 'aes-128') {
    const { encKey, oValue, uValue } = deriveRc4OrAes128Keys(
      cleanUserPw,
      cleanOwnerPw,
      permissions,
      idBytes,
      4,
      16
    );

    const indirects = doc.context.enumerateIndirectObjects();
    for (const [ref, obj] of indirects) {
      const objKey = computeRc4ObjectKey(encKey, ref.objectNumber, ref.generationNumber, true);
      await transformObjectStringsInPlaceAsync(obj, (raw) => aesPdfEncryptData(objKey, raw));
      if (obj instanceof PDFRawStream) {
        const encStream = await aesPdfEncryptData(objKey, obj.contents);
        doc.context.assign(ref, PDFRawStream.of(obj.dict, encStream));
      }
    }

    const stdCf = doc.context.obj({
      AuthEvent: PDFName.of('DocOpen'),
      CFM: PDFName.of('AESV2'),
      Length: PDFNumber.of(16),
    });
    const cfDict = doc.context.obj({ StdCF: stdCf });
    const encryptDict = doc.context.obj({
      Filter: PDFName.of('Standard'),
      V: PDFNumber.of(4),
      R: PDFNumber.of(4),
      Length: PDFNumber.of(128),
      CF: cfDict,
      StmF: PDFName.of('StdCF'),
      StrF: PDFName.of('StdCF'),
      P: PDFNumber.of(permissions),
      O: PDFHexString.of(toHex(oValue)),
      U: PDFHexString.of(toHex(uValue)),
    });
    doc.context.trailerInfo.Encrypt = doc.context.register(encryptDict);
  } else {
    // Legacy RC4-128 (V=2, R=3)
    const { encKey, oValue, uValue } = deriveRc4OrAes128Keys(
      cleanUserPw,
      cleanOwnerPw,
      permissions,
      idBytes,
      3,
      16
    );

    const indirects = doc.context.enumerateIndirectObjects();
    for (const [ref, obj] of indirects) {
      const objKey = computeRc4ObjectKey(encKey, ref.objectNumber, ref.generationNumber, false);
      decryptStringsToPdfTextInPlace(obj, (raw) => rc4(objKey, raw));
      if (obj instanceof PDFRawStream) {
        const encryptedStream = rc4(objKey, obj.contents);
        doc.context.assign(ref, PDFRawStream.of(obj.dict, encryptedStream));
      }
    }

    const encryptDict = doc.context.obj({
      Filter: PDFName.of('Standard'),
      V: PDFNumber.of(2),
      R: PDFNumber.of(3),
      Length: PDFNumber.of(128),
      P: PDFNumber.of(permissions),
      O: PDFHexString.of(toHex(oValue)),
      U: PDFHexString.of(toHex(uValue)),
    });
    doc.context.trailerInfo.Encrypt = doc.context.register(encryptDict);
  }

  const idHexStr = toHex(idBytes);
  doc.context.trailerInfo.ID = doc.context.obj([
    PDFHexString.of(idHexStr),
    PDFHexString.of(idHexStr),
  ]);

  const encryptedBytes = await doc.save({
    useObjectStreams: false,
    updateFieldAppearances: false,
  });
  return encryptedBytes.buffer.slice(
    encryptedBytes.byteOffset,
    encryptedBytes.byteOffset + encryptedBytes.byteLength
  ) as ArrayBuffer;
}

function readPdfBytesValue(val: unknown): Uint8Array | null {
  if (val instanceof PDFString || val instanceof PDFHexString) {
    return val.asBytes();
  }
  return null;
}

function readPdfNumberValue(val: unknown): number | null {
  if (val instanceof PDFNumber) return val.asNumber();
  return null;
}

/**
 * Vector-preserving PDF decryption for Standard Security Handler PDFs (RC4-40, RC4-128, AES-128, AES-256).
 * Decrypts indirect objects in-place and removes /Encrypt so vector text, fonts, bookmarks, and links remain 100% intact.
 */
export async function decryptPdfWithPassword(
  buf: ArrayBuffer,
  password: string
): Promise<ArrayBuffer> {
  const srcCopy = new ArrayBuffer(buf.byteLength);
  new Uint8Array(srcCopy).set(new Uint8Array(buf));
  const doc = await PDFDocument.load(srcCopy, { ignoreEncryption: true, updateMetadata: false });

  if (!doc.isEncrypted) {
    return srcCopy;
  }

  const encryptRef = doc.context.trailerInfo.Encrypt;
  const encryptObj = encryptRef ? doc.context.lookup(encryptRef) : null;
  if (!(encryptObj instanceof PDFDict)) {
    throw new Error('Unsupported or missing PDF encryption dictionary.');
  }

  const filterName = encryptObj.lookup(PDFName.of('Filter'));
  if (filterName && filterName !== PDFName.of('Standard')) {
    throw new Error('Only Standard password-encrypted PDFs can be decrypted losslessly.');
  }

  const V = readPdfNumberValue(encryptObj.lookup(PDFName.of('V'))) ?? 0;
  const R = readPdfNumberValue(encryptObj.lookup(PDFName.of('R'))) ?? 0;
  const P = readPdfNumberValue(encryptObj.lookup(PDFName.of('P'))) ?? -4;
  const lengthBits = readPdfNumberValue(encryptObj.lookup(PDFName.of('Length'))) ?? (V === 1 ? 40 : V === 5 ? 256 : 128);
  const keyLenBytes = Math.max(5, Math.min(32, Math.floor(lengthBits / 8)));

  const oBytes = readPdfBytesValue(encryptObj.lookup(PDFName.of('O')));
  const uBytes = readPdfBytesValue(encryptObj.lookup(PDFName.of('U')));
  if (!oBytes || !uBytes) {
    throw new Error('Encrypted PDF is missing /O or /U entries.');
  }

  let idBytes: Uint8Array = new Uint8Array(0);
  const idArr = doc.context.trailerInfo.ID ? doc.context.lookup(doc.context.trailerInfo.ID) : null;
  if (idArr instanceof PDFArray && idArr.size() > 0) {
    idBytes = readPdfBytesValue(idArr.get(0)) || new Uint8Array(0);
  }

  // Determine cipher mode for streams and strings
  let streamCfm: 'RC4' | 'AESV2' | 'AESV3' = V === 5 ? 'AESV3' : 'RC4';
  if (V === 4 || V === 5) {
    const cfDict = encryptObj.lookup(PDFName.of('CF'));
    const stmF = encryptObj.lookup(PDFName.of('StmF'));
    if (cfDict instanceof PDFDict && stmF instanceof PDFName) {
      const targetCf = cfDict.lookup(stmF);
      if (targetCf instanceof PDFDict) {
        const cfm = targetCf.lookup(PDFName.of('CFM'));
        if (cfm === PDFName.of('AESV2')) streamCfm = 'AESV2';
        else if (cfm === PDFName.of('AESV3')) streamCfm = 'AESV3';
        else if (cfm === PDFName.of('V2')) streamCfm = 'RC4';
      }
    }
  }

  let fileEncKey: Uint8Array | null = null;

  if (V === 5 && (R === 5 || R === 6)) {
    const oeBytes = readPdfBytesValue(encryptObj.lookup(PDFName.of('OE')));
    const ueBytes = readPdfBytesValue(encryptObj.lookup(PDFName.of('UE')));
    if (!oeBytes || !ueBytes || uBytes.length < 48 || oBytes.length < 48) {
      throw new Error('Malformed AES-256 encryption metadata.');
    }
    const pwBytes = new TextEncoder().encode(password).slice(0, 127);

    if (R === 6) {
      const uHashExp = await computeHashR6(pwBytes, uBytes.slice(32, 40));
      if (bytesEqual(uHashExp, uBytes, 32)) {
        const k = await computeHashR6(pwBytes, uBytes.slice(40, 48));
        fileEncKey = await aesCbcDecryptRaw32(k, new Uint8Array(16), ueBytes.slice(0, 32));
      } else {
        const oHashExp = await computeHashR6(pwBytes, oBytes.slice(32, 40), uBytes.slice(0, 48));
        if (bytesEqual(oHashExp, oBytes, 32)) {
          const k = await computeHashR6(pwBytes, oBytes.slice(40, 48), uBytes.slice(0, 48));
          fileEncKey = await aesCbcDecryptRaw32(k, new Uint8Array(16), oeBytes.slice(0, 32));
        }
      }
    } else {
      // R=5 (SHA-256)
      const uHashExp = await shaDigest('SHA-256', concatBytes(pwBytes, uBytes.slice(32, 40)));
      if (bytesEqual(uHashExp, uBytes, 32)) {
        const k = await shaDigest('SHA-256', concatBytes(pwBytes, uBytes.slice(40, 48)));
        fileEncKey = await aesCbcDecryptRaw32(k, new Uint8Array(16), ueBytes.slice(0, 32));
      } else {
        const oHashExp = await shaDigest('SHA-256', concatBytes(pwBytes, oBytes.slice(32, 40), uBytes.slice(0, 48)));
        if (bytesEqual(oHashExp, oBytes, 32)) {
          const k = await shaDigest('SHA-256', concatBytes(pwBytes, oBytes.slice(40, 48), uBytes.slice(0, 48)));
          fileEncKey = await aesCbcDecryptRaw32(k, new Uint8Array(16), oeBytes.slice(0, 32));
        }
      }
    }
  } else if (V >= 1 && V <= 4 && R >= 2 && R <= 4) {
    const pBytes = new Uint8Array(4);
    new DataView(pBytes.buffer).setInt32(0, P, true);

    const tryDeriveFromUser = (candidateUserPw: string): Uint8Array | null => {
      const paddedUser = padPassword(candidateUserPw);
      let encKey = md5Bytes(concatBytes(paddedUser, oBytes.slice(0, 32), pBytes, idBytes));
      if (R >= 3) {
        for (let i = 0; i < 50; i++) encKey = md5Bytes(encKey.slice(0, keyLenBytes));
      }
      encKey = encKey.slice(0, keyLenBytes);

      if (R === 2) {
        const check = rc4(encKey, PDF_PADDING);
        return bytesEqual(check, uBytes, 32) ? encKey : null;
      }
      let check = rc4(encKey, md5Bytes(concatBytes(PDF_PADDING, idBytes)));
      for (let i = 1; i <= 19; i++) {
        check = rc4(xorKeyWithByte(encKey, i), check);
      }
      return bytesEqual(check, uBytes, 16) ? encKey : null;
    };

    fileEncKey = tryDeriveFromUser(password);
    if (!fileEncKey) {
      // Try as Owner Password (Algorithm 7): recover padded user password from /O
      let oKey = md5Bytes(padPassword(password));
      if (R >= 3) {
        for (let i = 0; i < 50; i++) oKey = md5Bytes(oKey.slice(0, keyLenBytes));
      }
      oKey = oKey.slice(0, keyLenBytes);
      let recovered: Uint8Array = oBytes.slice(0, 32);
      if (R === 2) {
        recovered = rc4(oKey, recovered);
      } else {
        for (let i = 19; i >= 1; i--) {
          recovered = rc4(xorKeyWithByte(oKey, i), recovered);
        }
        recovered = rc4(oKey, recovered);
      }
      let encKey = md5Bytes(concatBytes(recovered, oBytes.slice(0, 32), pBytes, idBytes));
      if (R >= 3) {
        for (let i = 0; i < 50; i++) encKey = md5Bytes(encKey.slice(0, keyLenBytes));
      }
      encKey = encKey.slice(0, keyLenBytes);
      let check =
        R === 2
          ? rc4(encKey, PDF_PADDING)
          : (() => {
              let h = rc4(encKey, md5Bytes(concatBytes(PDF_PADDING, idBytes)));
              for (let i = 1; i <= 19; i++) h = rc4(xorKeyWithByte(encKey, i), h);
              return h;
            })();
      if (bytesEqual(check, uBytes, R === 2 ? 32 : 16)) {
        fileEncKey = encKey;
      }
    }
  }

  if (!fileEncKey) {
    throw new Error('Incorrect PDF password or unsupported encryption revision.');
  }

  const indirects = doc.context.enumerateIndirectObjects();
  for (const [ref, obj] of indirects) {
    if (encryptRef && ref === encryptRef) continue;
    if (obj === encryptObj) continue;

    if (streamCfm === 'AESV3') {
      await transformObjectStringsInPlaceAsync(obj, (raw) => aesPdfDecryptData(fileEncKey!, raw));
      if (obj instanceof PDFRawStream) {
        const typeName = obj.dict.lookup(PDFName.of('Type'));
        // Do not double-touch /XRef streams if present, though normalized PDFs use xref tables
        if (typeName !== PDFName.of('XRef')) {
          const decStream = await aesPdfDecryptData(fileEncKey, obj.contents);
          doc.context.assign(ref, PDFRawStream.of(obj.dict, decStream));
        }
      }
    } else if (streamCfm === 'AESV2') {
      const objKey = computeRc4ObjectKey(fileEncKey, ref.objectNumber, ref.generationNumber, true);
      await transformObjectStringsInPlaceAsync(obj, (raw) => aesPdfDecryptData(objKey, raw));
      if (obj instanceof PDFRawStream) {
        const typeName = obj.dict.lookup(PDFName.of('Type'));
        if (typeName !== PDFName.of('XRef')) {
          const decStream = await aesPdfDecryptData(objKey, obj.contents);
          doc.context.assign(ref, PDFRawStream.of(obj.dict, decStream));
        }
      }
    } else {
      const objKey = computeRc4ObjectKey(fileEncKey, ref.objectNumber, ref.generationNumber, false);
      decryptStringsToPdfTextInPlace(obj, (raw) => rc4(objKey, raw));
      if (obj instanceof PDFRawStream) {
        const typeName = obj.dict.lookup(PDFName.of('Type'));
        if (typeName !== PDFName.of('XRef')) {
          const decStream = rc4(objKey, obj.contents);
          doc.context.assign(ref, PDFRawStream.of(obj.dict, decStream));
        }
      }
    }
  }

  delete doc.context.trailerInfo.Encrypt;
  if (encryptRef && typeof (doc.context as unknown as { delete?: (r: unknown) => void }).delete === 'function') {
    try {
      (doc.context as unknown as { delete: (r: unknown) => void }).delete(encryptRef);
    } catch {
      // Ignore if context delete unavailable
    }
  }

  const decryptedBytes = await doc.save({
    useObjectStreams: true,
    updateFieldAppearances: false,
  });
  return decryptedBytes.buffer.slice(
    decryptedBytes.byteOffset,
    decryptedBytes.byteOffset + decryptedBytes.byteLength
  ) as ArrayBuffer;
}
