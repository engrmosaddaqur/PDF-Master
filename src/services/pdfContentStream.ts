import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFPage,
  PDFRawStream,
  decodePDFRawStream,
} from 'pdf-lib';

export interface PdfBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ContentStreamSanitizeResult {
  strippedTextOps: number;
  overlappingImageDetected: boolean;
  modified: boolean;
}

interface PdfToken {
  type: 'op' | 'atom';
  raw: string;
}

type Matrix6 = [number, number, number, number, number, number];

function mulMatrix(a: Matrix6, b: Matrix6): Matrix6 {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function transformPt(m: Matrix6, x: number, y: number): { x: number; y: number } {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

function boxesIntersect(a: PdfBox, b: PdfBox): boolean {
  return a.x1 <= b.x2 && a.x2 >= b.x1 && a.y1 <= b.y2 && a.y2 >= b.y1;
}

function normalizeBox(x: number, y: number, w: number, h: number): PdfBox {
  return {
    x1: Math.min(x, x + w),
    y1: Math.min(y, y + h),
    x2: Math.max(x, x + w),
    y2: Math.max(y, y + h),
  };
}

/**
 * Tokenizes a decoded PDF content stream into operand atoms and operator tokens.
 * Preserves literal strings, hex strings, arrays, dictionaries, and whitespace cleanly.
 */
function tokenizeContentStream(bytes: Uint8Array): PdfToken[] {
  const src = new TextDecoder('latin1').decode(bytes);
  const tokens: PdfToken[] = [];
  const len = src.length;
  let i = 0;

  const isWs = (ch: string) =>
    ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' || ch === '\f' || ch === '\0';
  const isDelim = (ch: string) =>
    isWs(ch) ||
    ch === '(' ||
    ch === ')' ||
    ch === '<' ||
    ch === '>' ||
    ch === '[' ||
    ch === ']' ||
    ch === '{' ||
    ch === '}' ||
    ch === '/' ||
    ch === '%';

  while (i < len) {
    const ch = src[i];
    if (isWs(ch)) {
      i++;
      continue;
    }
    if (ch === '%') {
      while (i < len && src[i] !== '\n' && src[i] !== '\r') i++;
      continue;
    }
    if (ch === '(') {
      let depth = 1;
      const start = i++;
      while (i < len && depth > 0) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === '(') depth++;
        else if (src[i] === ')') depth--;
        i++;
      }
      tokens.push({ type: 'atom', raw: src.slice(start, i) });
      continue;
    }
    if (ch === '<') {
      const start = i;
      if (src[i + 1] === '<') {
        i += 2;
        let depth = 1;
        while (i < len && depth > 0) {
          if (src[i] === '<' && src[i + 1] === '<') {
            depth++;
            i += 2;
          } else if (src[i] === '>' && src[i + 1] === '>') {
            depth--;
            i += 2;
          } else if (src[i] === '(') {
            let pDepth = 1;
            i++;
            while (i < len && pDepth > 0) {
              if (src[i] === '\\') i += 2;
              else {
                if (src[i] === '(') pDepth++;
                else if (src[i] === ')') pDepth--;
                i++;
              }
            }
          } else {
            i++;
          }
        }
        tokens.push({ type: 'atom', raw: src.slice(start, i) });
        continue;
      }
      i++;
      while (i < len && src[i] !== '>') i++;
      if (i < len) i++;
      tokens.push({ type: 'atom', raw: src.slice(start, i) });
      continue;
    }
    if (ch === '[') {
      const start = i++;
      let depth = 1;
      while (i < len && depth > 0) {
        if (src[i] === '(') {
          let pDepth = 1;
          i++;
          while (i < len && pDepth > 0) {
            if (src[i] === '\\') i += 2;
            else {
              if (src[i] === '(') pDepth++;
              else if (src[i] === ')') pDepth--;
              i++;
            }
          }
        } else {
          if (src[i] === '[') depth++;
          else if (src[i] === ']') depth--;
          i++;
        }
      }
      tokens.push({ type: 'atom', raw: src.slice(start, i) });
      continue;
    }
    if (ch === '/') {
      const start = i++;
      while (i < len && !isDelim(src[i])) i++;
      tokens.push({ type: 'atom', raw: src.slice(start, i) });
      continue;
    }

    const start = i;
    while (i < len && !isDelim(src[i])) i++;
    const word = src.slice(start, i);
    if (!word) {
      i++;
      continue;
    }
    // Numbers, booleans, null are operand atoms; other keywords are PDF operators
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word) || word === 'true' || word === 'false' || word === 'null') {
      tokens.push({ type: 'atom', raw: word });
    } else {
      tokens.push({ type: 'op', raw: word });
    }
  }

  return tokens;
}

function decodePdfLiteralOrHexLength(raw: string): number {
  if (raw.startsWith('<') && raw.endsWith('>')) {
    const hex = raw.slice(1, -1).replace(/\s+/g, '');
    return Math.max(1, Math.floor(hex.length / 2));
  }
  if (raw.startsWith('(') && raw.endsWith(')')) {
    let count = 0;
    for (let i = 1; i < raw.length - 1; i++) {
      if (raw[i] === '\\') {
        i++;
      }
      count++;
    }
    return Math.max(1, count);
  }
  return Math.max(1, raw.length);
}

function estimateTjArrayAdvance(rawArray: string, fontSize: number): { glyphCount: number; widthPt: number } {
  const inner = rawArray.slice(1, -1);
  let i = 0;
  let totalChars = 0;
  let kernOffset = 0;
  while (i < inner.length) {
    const ch = inner[i];
    if (ch === '(') {
      const start = i++;
      let depth = 1;
      while (i < inner.length && depth > 0) {
        if (inner[i] === '\\') i += 2;
        else {
          if (inner[i] === '(') depth++;
          else if (inner[i] === ')') depth--;
          i++;
        }
      }
      totalChars += decodePdfLiteralOrHexLength(inner.slice(start, i));
    } else if (ch === '<') {
      const start = i++;
      while (i < inner.length && inner[i] !== '>') i++;
      if (i < inner.length) i++;
      const byteLen = decodePdfLiteralOrHexLength(inner.slice(start, i));
      // Identity-H CID fonts commonly use 2 bytes per glyph
      totalChars += byteLen >= 4 ? Math.max(1, Math.round(byteLen / 2)) : byteLen;
    } else if (/[-+\d.]/.test(ch)) {
      const start = i++;
      while (i < inner.length && /[-+\d.]/.test(inner[i])) i++;
      const num = parseFloat(inner.slice(start, i));
      if (Number.isFinite(num)) kernOffset += num;
    } else {
      i++;
    }
  }
  const charAdvance = totalChars * fontSize * 0.52 - (kernOffset / 1000) * fontSize;
  return {
    glyphCount: Math.max(1, totalChars),
    widthPt: Math.max(fontSize * 0.4, charAdvance),
  };
}

/**
 * Strips text-showing operators (and detects overlapping image XObjects) inside `targetBoxes`
 * in PDF page coordinate space while preserving every unrelated vector character and graphic.
 */
export function sanitizePageContentStreamsForBoxes(
  doc: PDFDocument,
  page: PDFPage,
  targetBoxes: PdfBox[],
  options?: { stripPathsInBoxes?: boolean }
): ContentStreamSanitizeResult {
  if (targetBoxes.length === 0) {
    return { strippedTextOps: 0, overlappingImageDetected: false, modified: false };
  }

  page.node.normalize();
  const contents = page.node.Contents();
  if (!(contents instanceof PDFArray) || contents.size() === 0) {
    return { strippedTextOps: 0, overlappingImageDetected: false, modified: false };
  }

  // Track graphics state sequentially across all page streams
  const ctmStack: Matrix6[] = [];
  let ctm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let tm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let tlm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let fontSize = 11;
  let leading = 14;
  let inText = false;

  let strippedTextOps = 0;
  let overlappingImageDetected = false;
  let modified = false;

  const paddedBoxes = targetBoxes.map((b) => ({
    x1: b.x1 - 1.5,
    y1: b.y1 - 1.5,
    x2: b.x2 + 1.5,
    y2: b.y2 + 1.5,
  }));

  for (let sIdx = 0; sIdx < contents.size(); sIdx++) {
    const ref = contents.get(sIdx);
    const streamObj = doc.context.lookup(ref);
    if (!(streamObj instanceof PDFRawStream)) continue;

    let decodedBytes: Uint8Array;
    try {
      decodedBytes = decodePDFRawStream(streamObj).decode();
    } catch {
      continue;
    }

    const tokens = tokenizeContentStream(decodedBytes);
    const outChunks: string[] = [];
    let operands: string[] = [];
    let streamModified = false;

    const flushCommand = (op: string) => {
      if (op === 'q') {
        ctmStack.push([...ctm]);
      } else if (op === 'Q') {
        ctm = ctmStack.pop() || [1, 0, 0, 1, 0, 0];
      } else if (op === 'cm' && operands.length >= 6) {
        const m = operands.slice(-6).map(Number) as Matrix6;
        if (m.every(Number.isFinite)) {
          ctm = mulMatrix(ctm, m);
        }
      } else if (op === 'BT') {
        inText = true;
        tm = [1, 0, 0, 1, 0, 0];
        tlm = [1, 0, 0, 1, 0, 0];
      } else if (op === 'ET') {
        inText = false;
      } else if (op === 'Tf' && operands.length >= 2) {
        const fs = Number(operands[operands.length - 1]);
        if (Number.isFinite(fs) && Math.abs(fs) > 0.1) fontSize = Math.abs(fs);
      } else if (op === 'TL' && operands.length >= 1) {
        const l = Number(operands[operands.length - 1]);
        if (Number.isFinite(l)) leading = l;
      } else if ((op === 'Td' || op === 'TD') && operands.length >= 2) {
        const tx = Number(operands[operands.length - 2]) || 0;
        const ty = Number(operands[operands.length - 1]) || 0;
        if (op === 'TD') leading = -ty;
        const next: Matrix6 = [1, 0, 0, 1, tx, ty];
        tlm = mulMatrix(tlm, next);
        tm = [...tlm];
      } else if (op === 'Tm' && operands.length >= 6) {
        const m = operands.slice(-6).map(Number) as Matrix6;
        if (m.every(Number.isFinite)) {
          tlm = [...m];
          tm = [...m];
        }
      } else if (op === 'T*') {
        tlm = mulMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
        tm = [...tlm];
      } else if (op === 'Do' && operands.length >= 1) {
        // Unit square [0,0]..[1,1] transformed through CTM approximates XObject / Image bounds
        const p0 = transformPt(ctm, 0, 0);
        const p1 = transformPt(ctm, 1, 0);
        const p2 = transformPt(ctm, 0, 1);
        const p3 = transformPt(ctm, 1, 1);
        const imgBox: PdfBox = {
          x1: Math.min(p0.x, p1.x, p2.x, p3.x),
          y1: Math.min(p0.y, p1.y, p2.y, p3.y),
          x2: Math.max(p0.x, p1.x, p2.x, p3.x),
          y2: Math.max(p0.y, p1.y, p2.y, p3.y),
        };
        if (paddedBoxes.some((b) => boxesIntersect(imgBox, b))) {
          overlappingImageDetected = true;
        }
      } else if (
        options?.stripPathsInBoxes &&
        op === 're' &&
        operands.length >= 4
      ) {
        const rx = Number(operands[0]) || 0;
        const ry = Number(operands[1]) || 0;
        const rw = Number(operands[2]) || 0;
        const rh = Number(operands[3]) || 0;
        const a = transformPt(ctm, rx, ry);
        const b = transformPt(ctm, rx + rw, ry + rh);
        const rBox = normalizeBox(a.x, a.y, b.x - a.x, b.y - a.y);
        // Only strip small interior rules/boxes contained largely inside the redaction box (don't strip full-page border rects)
        const area = Math.max(1, (rBox.x2 - rBox.x1) * (rBox.y2 - rBox.y1));
        if (area < 120000 && paddedBoxes.some((tb) => rBox.x1 >= tb.x1 - 2 && rBox.x2 <= tb.x2 + 2 && rBox.y1 >= tb.y1 - 2 && rBox.y2 <= tb.y2 + 2)) {
          streamModified = true;
          operands = [];
          return;
        }
      } else if (inText && (op === 'Tj' || op === 'TJ' || op === "'" || op === '"')) {
        if (op === "'" || op === '"') {
          tlm = mulMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
          tm = [...tlm];
        }
        const effectiveM = mulMatrix(ctm, tm);
        const effScaleY = Math.max(3, Math.hypot(effectiveM[2], effectiveM[3]) * fontSize);
        const effScaleX = Math.max(3, Math.hypot(effectiveM[0], effectiveM[1]) * fontSize);
        const argRaw = operands[operands.length - 1] || '';

        let estWidth = effScaleX * 2;
        if (op === 'TJ' && argRaw.startsWith('[')) {
          const est = estimateTjArrayAdvance(argRaw, effScaleX);
          estWidth = est.widthPt;
        } else {
          const chars = decodePdfLiteralOrHexLength(argRaw);
          estWidth = Math.max(effScaleX * 0.5, chars * effScaleX * 0.52);
        }

        const originPt = { x: effectiveM[4], y: effectiveM[5] };
        const endPt = {
          x: effectiveM[4] + (effectiveM[0] / (Math.hypot(effectiveM[0], effectiveM[1]) || 1)) * estWidth,
          y: effectiveM[5] + (effectiveM[1] / (Math.hypot(effectiveM[0], effectiveM[1]) || 1)) * estWidth,
        };
        const textBox: PdfBox = {
          x1: Math.min(originPt.x, endPt.x),
          y1: Math.min(originPt.y, endPt.y) - effScaleY * 0.25,
          x2: Math.max(originPt.x, endPt.x),
          y2: Math.max(originPt.y, endPt.y) + effScaleY * 0.9,
        };

        // Advance text matrix horizontally by estimated text advance so subsequent Tj/TJ keep accurate coordinates
        const advLocal = estWidth / Math.max(0.01, Math.hypot(effectiveM[0], effectiveM[1]));
        tm = mulMatrix(tm, [1, 0, 0, 1, advLocal, 0]);

        if (paddedBoxes.some((b) => boxesIntersect(textBox, b))) {
          strippedTextOps++;
          streamModified = true;
          // Emit [offset] TJ (updates Tm only, preserving Tlm for subsequent T* lines)
          const tjOffset = -(advLocal / Math.max(0.1, fontSize)) * 1000;
          if (Math.abs(tjOffset) > 1 && Number.isFinite(tjOffset)) {
            outChunks.push(`[${tjOffset.toFixed(1)}] TJ`);
          }
          operands = [];
          return;
        }
      }

      if (operands.length > 0) {
        outChunks.push(`${operands.join(' ')} ${op}`);
      } else {
        outChunks.push(op);
      }
      operands = [];
    };

    for (const tok of tokens) {
      if (tok.type === 'atom') {
        operands.push(tok.raw);
      } else {
        flushCommand(tok.raw);
      }
    }

    if (operands.length > 0) {
      outChunks.push(operands.join(' '));
    }

    if (streamModified) {
      modified = true;
      const rewritten = outChunks.join('\n');
      const compressedStream = doc.context.flateStream(rewritten);
      const newRef = doc.context.register(compressedStream);
      contents.set(sIdx, newRef);
    }
  }

  return { strippedTextOps, overlappingImageDetected, modified };
}
