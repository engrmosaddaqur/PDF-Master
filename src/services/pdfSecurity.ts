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
  const padLen = ((56 - (input.length + 1) % 64) + 64) % 64;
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

function encryptObjectStringsInPlace(obj: unknown, objKey: Uint8Array): void {
  if (obj instanceof PDFDict) {
    const entries = obj.entries();
    for (const [k, v] of entries) {
      if (v instanceof PDFString || v instanceof PDFHexString) {
        const raw = v.asBytes();
        const enc = rc4(objKey, raw);
        obj.set(k, PDFHexString.of(toHex(enc)));
      } else {
        encryptObjectStringsInPlace(v, objKey);
      }
    }
  } else if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i++) {
      const v = obj.get(i);
      if (v instanceof PDFString || v instanceof PDFHexString) {
        const raw = v.asBytes();
        const enc = rc4(objKey, raw);
        obj.set(i, PDFHexString.of(toHex(enc)));
      } else {
        encryptObjectStringsInPlace(v, objKey);
      }
    }
  }
}

/**
 * Encrypts a PDF using standard ISO 32000-1 RC4-128 (V=2, R=3) password security.
 * Compatible with Chrome, Edge, Adobe Acrobat, macOS Preview, Android viewers, and pdfjs-dist.
 */
export async function encryptPdfWithPassword(
  buf: ArrayBuffer,
  userPassword: string,
  ownerPassword?: string
): Promise<ArrayBuffer> {
  const cleanUserPw = userPassword;
  if (!cleanUserPw) {
    throw new Error('Password cannot be empty');
  }
  const cleanOwnerPw = ownerPassword && ownerPassword.length > 0 ? ownerPassword : cleanUserPw;

  // Step 1: Normalize document without object streams so every object has a direct xref entry
  const srcCopy = new ArrayBuffer(buf.byteLength);
  new Uint8Array(srcCopy).set(new Uint8Array(buf));
  const initialDoc = await PDFDocument.load(srcCopy, { ignoreEncryption: true });
  const normalizedBytes = await initialDoc.save({
    useObjectStreams: false,
    updateFieldAppearances: false,
  });

  const doc = await PDFDocument.load(normalizedBytes, { updateMetadata: false });

  // Generate random 16-byte PDF file ID
  const idBytes = new Uint8Array(16);
  crypto.getRandomValues(idBytes);

  // /P permissions: allow print & copy/accessibility once unlocked (-4 = 0xFFFFFFFC)
  const permissions = -4;
  const pBytes = new Uint8Array(4);
  new DataView(pBytes.buffer).setInt32(0, permissions, true);

  // Algorithm 3 (Revision 3): Compute O entry (32 bytes)
  let oKey = md5Bytes(padPassword(cleanOwnerPw));
  for (let i = 0; i < 50; i++) {
    oKey = md5Bytes(oKey.slice(0, 16));
  }
  let oValue = rc4(oKey, padPassword(cleanUserPw));
  for (let i = 1; i <= 19; i++) {
    oValue = rc4(xorKeyWithByte(oKey, i), oValue);
  }

  // Algorithm 2 (Revision 3): Compute 16-byte encryption key
  const paddedUser = padPassword(cleanUserPw);
  const keySeed = new Uint8Array(paddedUser.length + oValue.length + 4 + idBytes.length);
  keySeed.set(paddedUser, 0);
  keySeed.set(oValue, paddedUser.length);
  keySeed.set(pBytes, paddedUser.length + oValue.length);
  keySeed.set(idBytes, paddedUser.length + oValue.length + 4);

  let encKey = md5Bytes(keySeed);
  for (let i = 0; i < 50; i++) {
    encKey = md5Bytes(encKey.slice(0, 16));
  }

  // Algorithm 5 (Revision 3): Compute U entry (32 bytes)
  const uSeed = new Uint8Array(PDF_PADDING.length + idBytes.length);
  uSeed.set(PDF_PADDING, 0);
  uSeed.set(idBytes, PDF_PADDING.length);
  let uHash = rc4(encKey, md5Bytes(uSeed));
  for (let i = 1; i <= 19; i++) {
    uHash = rc4(xorKeyWithByte(encKey, i), uHash);
  }
  const uValue = new Uint8Array(32);
  uValue.set(uHash, 0);

  // Step 2: Encrypt every indirect object (streams and strings) with per-object RC4 key (Algorithm 1)
  const indirects = doc.context.enumerateIndirectObjects();
  for (const [ref, obj] of indirects) {
    const objKeyInput = new Uint8Array(encKey.length + 5);
    objKeyInput.set(encKey, 0);
    objKeyInput[encKey.length] = ref.objectNumber & 0xff;
    objKeyInput[encKey.length + 1] = (ref.objectNumber >> 8) & 0xff;
    objKeyInput[encKey.length + 2] = (ref.objectNumber >> 16) & 0xff;
    objKeyInput[encKey.length + 3] = ref.generationNumber & 0xff;
    objKeyInput[encKey.length + 4] = (ref.generationNumber >> 8) & 0xff;
    const objKey = md5Bytes(objKeyInput); // min(16, 16 + 5) = 16 bytes

    if (obj instanceof PDFRawStream) {
      encryptObjectStringsInPlace(obj.dict, objKey);
      const encryptedStream = rc4(objKey, obj.contents);
      doc.context.assign(ref, PDFRawStream.of(obj.dict, encryptedStream));
    } else {
      encryptObjectStringsInPlace(obj, objKey);
    }
  }

  // Step 3: Attach Standard Security Handler /Encrypt dictionary & /ID trailer entries
  const encryptDict = doc.context.obj({
    Filter: PDFName.of('Standard'),
    V: PDFNumber.of(2),
    R: PDFNumber.of(3),
    Length: PDFNumber.of(128),
    P: PDFNumber.of(permissions),
    O: PDFHexString.of(toHex(oValue)),
    U: PDFHexString.of(toHex(uValue)),
  });
  const encryptRef = doc.context.register(encryptDict);
  doc.context.trailerInfo.Encrypt = encryptRef;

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
