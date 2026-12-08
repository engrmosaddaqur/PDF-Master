import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';

function requireImageCanvas2d(
  canvas: HTMLCanvasElement,
  options?: CanvasRenderingContext2DSettings
): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', options);
  if (!ctx) {
    throw new Error('2D canvas rendering context is unavailable.');
  }
  return ctx;
}

export interface Point2D {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export type ScanFilter = 'docPro' | 'cleanNotes' | 'color' | 'magic' | 'grayscale' | 'bw';

export type EdgeSensitivity = 'standard' | 'high' | 'max';

export type ScanResolutionTier = 'standard' | 'high' | 'ultra';

export type SharpenLevel = 'off' | 'normal' | 'ultra';

export type ScanPdfCompression = 'max' | 'balanced' | 'compact';

export type ScanPaperSize = 'fit' | 'a4' | 'letter' | 'legal';

export type ScanMarginSize = 'none' | 'narrow' | 'standard';

export type ScanOrientation = 'auto' | 'portrait' | 'landscape';

export interface ScanCompileOptions {
  paperSize?: ScanPaperSize;
  margin?: ScanMarginSize;
  orientation?: ScanOrientation;
  addPageNumbers?: boolean;
  title?: string;
  watermarkText?: string;
  watermarkOpacity?: number;
  compression?: ScanPdfCompression;
}

export function getResolutionMaxDim(tier: ScanResolutionTier): number {
  if (tier === 'standard') return 1600;
  if (tier === 'high') return 2480;
  return 3508; // 300 DPI A4 print resolution
}

export interface DocumentBoundsResult {
  corners: [Point2D, Point2D, Point2D, Point2D];
  confidence: number; // 0..1
  sideLocked: {
    top: boolean;
    right: boolean;
    bottom: boolean;
    left: boolean;
  };
}

interface EdgeCandidate {
  indep: number; // y for vertical lines, x for horizontal lines
  dep: number;   // x for vertical lines, y for horizontal lines
  weight: number;
}

/**
 * Fits dep = m * indep + c using deterministic consensus (RANSAC-style) + weighted least squares.
 */
function fitRobustEdgeLine(
  pts: EdgeCandidate[],
  fallbackDep: number,
  tolerance = 3.5
): { m: number; c: number; inlierRatio: number } {
  if (pts.length < 6) {
    return { m: 0, c: fallbackDep, inlierRatio: 0 };
  }

  let bestInliers: EdgeCandidate[] = [];
  let bestScore = -1;
  const n = pts.length;
  const step = Math.max(1, Math.floor(n / 10));

  for (let i = 0; i < n; i += step) {
    for (let j = Math.min(n - 1, i + step * 2); j < n; j += step) {
      const di = pts[j].indep - pts[i].indep;
      if (Math.abs(di) < 8) continue;
      const m = (pts[j].dep - pts[i].dep) / di;
      // Paper edges rarely tilt beyond ~35 degrees in normal scanning
      if (Math.abs(m) > 0.72) continue;
      const c = pts[i].dep - m * pts[i].indep;

      let score = 0;
      const inliers: EdgeCandidate[] = [];
      for (let k = 0; k < n; k++) {
        const pred = m * pts[k].indep + c;
        const err = Math.abs(pts[k].dep - pred);
        if (err <= tolerance) {
          score += pts[k].weight * (1 - err / (tolerance + 1));
          inliers.push(pts[k]);
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestInliers = inliers;
      }
    }
  }

  if (bestInliers.length < 5) {
    // Median fallback
    const sorted = [...pts].sort((a, b) => a.dep - b.dep);
    const med = sorted[Math.floor(sorted.length / 2)].dep;
    return { m: 0, c: med, inlierRatio: pts.length / 80 };
  }

  // Weighted least squares refinement on inliers
  let sw = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of bestInliers) {
    const w = Math.max(0.1, p.weight);
    sw += w;
    sx += w * p.indep;
    sy += w * p.dep;
    sxx += w * p.indep * p.indep;
    sxy += w * p.indep * p.dep;
  }
  const denom = sw * sxx - sx * sx;
  let m = Math.abs(denom) > 1e-6 ? (sw * sxy - sx * sy) / denom : 0;
  if (Math.abs(m) > 0.72) m = 0;
  const c = (sy - m * sx) / (sw || 1);

  return {
    m,
    c,
    inlierRatio: Math.min(1, bestInliers.length / Math.max(12, n * 0.7)),
  };
}

function intersectLines(
  vLine: { m: number; c: number }, // x = mV * y + cV
  hLine: { m: number; c: number }  // y = mH * x + cH
): { x: number; y: number } {
  const denom = 1 - vLine.m * hLine.m;
  if (Math.abs(denom) < 1e-4) {
    return { x: vLine.c, y: hLine.c };
  }
  const x = (vLine.m * hLine.c + vLine.c) / denom;
  const y = hLine.m * x + hLine.c;
  return { x, y };
}

/**
 * High-sensitivity 4-side & 4-corner document edge sensor:
 * Combines 3x3 smoothed luminance + RGB color contrast gradients, adaptive percentile
 * thresholding, outermost-side scanning (left, right, top, bottom), and RANSAC line intersection.
 */
export function detectDocumentBoundsWithConfidence(
  sourceCanvas: HTMLCanvasElement,
  sensitivity: EdgeSensitivity = 'high'
): DocumentBoundsResult {
  const w = 180;
  const h = Math.max(100, Math.min(280, Math.round((sourceCanvas.height / Math.max(1, sourceCanvas.width)) * w)));
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  let data: Uint8ClampedArray;
  try {
    const ctx = requireImageCanvas2d(tmp, { willReadFrequently: true });
    ctx.drawImage(sourceCanvas, 0, 0, w, h);
    data = ctx.getImageData(0, 0, w, h).data;
  } finally {
    tmp.width = 0;
    tmp.height = 0;
  }

  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    gray[i] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
  }

  // 3x3 Gaussian-like blur suppresses interior printed text noise while preserving paper edges
  const blur = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(w - 1, x + 1);
      blur[y * w + x] =
        (gray[ym * w + xm] +
          2 * gray[ym * w + x] +
          gray[ym * w + xp] +
          2 * gray[y * w + xm] +
          4 * gray[y * w + x] +
          2 * gray[y * w + xp] +
          gray[yp * w + xm] +
          2 * gray[yp * w + x] +
          gray[yp * w + xp]) /
        16;
    }
  }

  // Directional Sobel gradients combining luminance + RGB color step
  const gxArr = new Float32Array(w * h);
  const gyArr = new Float32Array(w * h);
  let sumGx = 0;
  let sumGy = 0;
  let count = 0;

  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const lumGx =
        -blur[(y - 1) * w + (x - 1)] +
        blur[(y - 1) * w + (x + 1)] -
        2 * blur[y * w + (x - 1)] +
        2 * blur[y * w + (x + 1)] -
        blur[(y + 1) * w + (x - 1)] +
        blur[(y + 1) * w + (x + 1)];
      const lumGy =
        -blur[(y - 1) * w + (x - 1)] -
        2 * blur[(y - 1) * w + x] -
        blur[(y - 1) * w + (x + 1)] +
        blur[(y + 1) * w + (x - 1)] +
        2 * blur[(y + 1) * w + x] +
        blur[(y + 1) * w + (x + 1)];

      // Color contrast across edge (catches white paper vs colored desk even at similar luminance)
      const iL = (y * w + (x - 2)) * 4;
      const iR = (y * w + (x + 2)) * 4;
      const colDx =
        Math.abs(data[iR] - data[iL]) +
        Math.abs(data[iR + 1] - data[iL + 1]) +
        Math.abs(data[iR + 2] - data[iL + 2]);

      const iT = ((y - 2) * w + x) * 4;
      const iB = ((y + 2) * w + x) * 4;
      const colDy =
        Math.abs(data[iB] - data[iT]) +
        Math.abs(data[iB + 1] - data[iT + 1]) +
        Math.abs(data[iB + 2] - data[iT + 2]);

      const gxVal = Math.abs(lumGx) + colDx * 0.45;
      const gyVal = Math.abs(lumGy) + colDy * 0.45;
      gxArr[i] = gxVal;
      gyArr[i] = gyVal;
      sumGx += gxVal;
      sumGy += gyVal;
      count++;
    }
  }

  const meanGx = sumGx / Math.max(1, count);
  const meanGy = sumGy / Math.max(1, count);
  const mult = sensitivity === 'max' ? 1.05 : sensitivity === 'high' ? 1.35 : 1.75;
  const floorVal = sensitivity === 'max' ? 18 : sensitivity === 'high' ? 28 : 42;
  const threshX = Math.max(floorVal, meanGx * mult);
  const threshY = Math.max(floorVal, meanGy * mult);

  const leftPts: EdgeCandidate[] = [];
  const rightPts: EdgeCandidate[] = [];
  const topPts: EdgeCandidate[] = [];
  const bottomPts: EdgeCandidate[] = [];

  const yStart = Math.floor(h * 0.08);
  const yEnd = Math.floor(h * 0.92);
  const xLeftMax = Math.floor(w * 0.46);
  const xRightMin = Math.ceil(w * 0.54);

  // Scan rows across outer zones with inward-paper contrast bonus (prevents interior text or outer specks from stealing lock)
  for (let y = yStart; y <= yEnd; y += 2) {
    let bestL: EdgeCandidate | null = null;
    for (let x = 3; x <= xLeftMax; x++) {
      const idx = y * w + x;
      const vertDom = gxArr[idx] - gyArr[idx] * 0.18;
      if (vertDom > threshX) {
        const outLum = blur[y * w + Math.max(0, x - 3)];
        const inLum = blur[y * w + Math.min(w - 1, x + 3)];
        const paperBonus = inLum > outLum + 5 ? 1.38 : 1.0;
        const candidateScore = vertDom * paperBonus * (1.2 - (x / w) * 0.45);
        if (!bestL || candidateScore > bestL.weight) {
          bestL = { indep: y, dep: x, weight: candidateScore };
        }
      }
    }
    if (bestL) leftPts.push(bestL);

    let bestR: EdgeCandidate | null = null;
    for (let x = w - 4; x >= xRightMin; x--) {
      const idx = y * w + x;
      const vertDom = gxArr[idx] - gyArr[idx] * 0.18;
      if (vertDom > threshX) {
        const outLum = blur[y * w + Math.min(w - 1, x + 3)];
        const inLum = blur[y * w + Math.max(0, x - 3)];
        const paperBonus = inLum > outLum + 5 ? 1.38 : 1.0;
        const candidateScore = vertDom * paperBonus * (1.2 - ((w - x) / w) * 0.45);
        if (!bestR || candidateScore > bestR.weight) {
          bestR = { indep: y, dep: x, weight: candidateScore };
        }
      }
    }
    if (bestR) rightPts.push(bestR);
  }

  const xStart = Math.floor(w * 0.08);
  const xEnd = Math.floor(w * 0.92);
  const yTopMax = Math.floor(h * 0.46);
  const yBotMin = Math.ceil(h * 0.54);

  // Scan columns across outer zones for Top and Bottom physical paper boundaries
  for (let x = xStart; x <= xEnd; x += 2) {
    let bestT: EdgeCandidate | null = null;
    for (let y = 3; y <= yTopMax; y++) {
      const idx = y * w + x;
      const horizDom = gyArr[idx] - gxArr[idx] * 0.18;
      if (horizDom > threshY) {
        const outLum = blur[Math.max(0, y - 3) * w + x];
        const inLum = blur[Math.min(h - 1, y + 3) * w + x];
        const paperBonus = inLum > outLum + 5 ? 1.38 : 1.0;
        const candidateScore = horizDom * paperBonus * (1.2 - (y / h) * 0.45);
        if (!bestT || candidateScore > bestT.weight) {
          bestT = { indep: x, dep: y, weight: candidateScore };
        }
      }
    }
    if (bestT) topPts.push(bestT);

    let bestB: EdgeCandidate | null = null;
    for (let y = h - 4; y >= yBotMin; y--) {
      const idx = y * w + x;
      const horizDom = gyArr[idx] - gxArr[idx] * 0.18;
      if (horizDom > threshY) {
        const outLum = blur[Math.min(h - 1, y + 3) * w + x];
        const inLum = blur[Math.max(0, y - 3) * w + x];
        const paperBonus = inLum > outLum + 5 ? 1.38 : 1.0;
        const candidateScore = horizDom * paperBonus * (1.2 - ((h - y) / h) * 0.45);
        if (!bestB || candidateScore > bestB.weight) {
          bestB = { indep: x, dep: y, weight: candidateScore };
        }
      }
    }
    if (bestB) bottomPts.push(bestB);
  }

  const leftLine = fitRobustEdgeLine(leftPts, w * 0.06);
  const rightLine = fitRobustEdgeLine(rightPts, w * 0.94);
  const topLine = fitRobustEdgeLine(topPts, h * 0.06);
  const bottomLine = fitRobustEdgeLine(bottomPts, h * 0.94);

  const rawTL = intersectLines(leftLine, topLine);
  const rawTR = intersectLines(rightLine, topLine);
  const rawBR = intersectLines(rightLine, bottomLine);
  const rawBL = intersectLines(leftLine, bottomLine);

  const clampPt = (px: number, py: number): Point2D => ({
    x: Math.max(0.015, Math.min(0.985, px / w)),
    y: Math.max(0.015, Math.min(0.985, py / h)),
  });

  const tl = clampPt(rawTL.x, rawTL.y);
  const tr = clampPt(rawTR.x, rawTR.y);
  const br = clampPt(rawBR.x, rawBR.y);
  const bl = clampPt(rawBL.x, rawBL.y);

  const sideLocked = {
    left: leftPts.length >= 10 && leftLine.inlierRatio >= 0.3,
    right: rightPts.length >= 10 && rightLine.inlierRatio >= 0.3,
    top: topPts.length >= 10 && topLine.inlierRatio >= 0.3,
    bottom: bottomPts.length >= 10 && bottomLine.inlierRatio >= 0.3,
  };

  // Validate sane convex ordering & minimum paper size
  const validQuad =
    tr.x - tl.x >= 0.22 &&
    br.x - bl.x >= 0.22 &&
    bl.y - tl.y >= 0.22 &&
    br.y - tr.y >= 0.22;

  if (!validQuad) {
    return {
      corners: [
        { x: 0.06, y: 0.06 },
        { x: 0.94, y: 0.06 },
        { x: 0.94, y: 0.94 },
        { x: 0.06, y: 0.94 },
      ],
      confidence: 0.15,
      sideLocked: { top: false, right: false, bottom: false, left: false },
    };
  }

  const lockedCount =
    (sideLocked.left ? 1 : 0) +
    (sideLocked.right ? 1 : 0) +
    (sideLocked.top ? 1 : 0) +
    (sideLocked.bottom ? 1 : 0);
  const avgInlier =
    (leftLine.inlierRatio + rightLine.inlierRatio + topLine.inlierRatio + bottomLine.inlierRatio) / 4;
  const confidence = Math.max(0.15, Math.min(1, lockedCount * 0.18 + avgInlier * 0.28));

  return {
    corners: [tl, tr, br, bl],
    confidence,
    sideLocked,
  };
}

/**
 * Estimates document boundary quadrilateral using multi-side RANSAC edge sensing.
 */
export function detectDocumentBounds(
  sourceCanvas: HTMLCanvasElement,
  sensitivity: EdgeSensitivity = 'high'
): [Point2D, Point2D, Point2D, Point2D] {
  return detectDocumentBoundsWithConfidence(sourceCanvas, sensitivity).corners;
}

/**
 * Solves 8x8 linear system for planar projective homography mapping destination (u,v) -> source (x,y).
 */
function solveHomography(
  srcPts: Array<[number, number]>,
  dstPts: Array<[number, number]>
): number[] {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [sx, sy] = srcPts[i];
    const [dx, dy] = dstPts[i];
    A.push([dx, dy, 1, 0, 0, 0, -sx * dx, -sx * dy]);
    b.push(sx);
    A.push([0, 0, 0, dx, dy, 1, -sy * dx, -sy * dy]);
    b.push(sy);
  }

  // Gaussian elimination with partial pivoting
  const n = 8;
  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(A[r][col]) > Math.abs(A[maxRow][col])) maxRow = r;
    }
    [A[col], A[maxRow]] = [A[maxRow], A[col]];
    [b[col], b[maxRow]] = [b[maxRow], b[col]];

    const pivot = A[col][col] || 1e-10;
    for (let c = col; c < n; c++) A[col][c] /= pivot;
    b[col] /= pivot;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = A[r][col];
      for (let c = col; c < n; c++) A[r][c] -= factor * A[col][c];
      b[r] -= factor * b[col];
    }
  }
  return [...b, 1];
}

/**
 * Warps a 4-corner quadrilateral from sourceCanvas into a straightened rectangular document canvas
 * with configurable output resolution (up to 3508px / 300 DPI A4).
 */
export function perspectiveWarpCanvas(
  sourceCanvas: HTMLCanvasElement,
  corners: [Point2D, Point2D, Point2D, Point2D],
  options?: {
    maxDim?: number;
    allowUpscale?: boolean;
    bicubic?: boolean;
  }
): HTMLCanvasElement {
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  const srcPts: Array<[number, number]> = corners.map((c) => [c.x * sw, c.y * sh]);

  const topW = Math.hypot(srcPts[1][0] - srcPts[0][0], srcPts[1][1] - srcPts[0][1]);
  const botW = Math.hypot(srcPts[2][0] - srcPts[3][0], srcPts[2][1] - srcPts[3][1]);
  const leftH = Math.hypot(srcPts[3][0] - srcPts[0][0], srcPts[3][1] - srcPts[0][1]);
  const rightH = Math.hypot(srcPts[2][0] - srcPts[1][0], srcPts[2][1] - srcPts[1][1]);

  let outW = Math.round(Math.max(topW, botW));
  let outH = Math.round(Math.max(leftH, rightH));
  const nativeMax = Math.max(outW, outH);
  const maxDim = options?.maxDim ?? 2480;

  if (outW > maxDim || outH > maxDim) {
    const scale = maxDim / nativeMax;
    outW = Math.round(outW * scale);
    outH = Math.round(outH * scale);
  } else if (options?.allowUpscale && nativeMax >= 640 && nativeMax < maxDim) {
    // Cap super-sampling to 1.25x so captures remain fast while improving print crispness
    const upScale = Math.min(1.25, maxDim / nativeMax);
    outW = Math.round(outW * upScale);
    outH = Math.round(outH * upScale);
  }

  outW = Math.max(240, outW);
  outH = Math.max(240, outH);

  const dstPts: Array<[number, number]> = [
    [0, 0],
    [outW - 1, 0],
    [outW - 1, outH - 1],
    [0, outH - 1],
  ];

  const H = solveHomography(srcPts, dstPts);
  const h0 = H[0], h1 = H[1], h2 = H[2];
  const h3 = H[3], h4 = H[4], h5 = H[5];
  const h6 = H[6], h7 = H[7], h8 = H[8];

  const srcCtx = requireImageCanvas2d(sourceCanvas, { willReadFrequently: true });
  const srcData = srcCtx.getImageData(0, 0, sw, sh).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = requireImageCanvas2d(outCanvas, { willReadFrequently: true });
  const outImg = outCtx.createImageData(outW, outH);
  const dst = outImg.data;
  const swM1 = sw - 1;
  const shM1 = sh - 1;
  const swM2 = sw - 2;
  const shM2 = sh - 2;
  const stride = sw * 4;
  // High-precision 4x4 Catmull-Rom bicubic interpolation up to 10MP (covers Ultra 300 DPI A4 cleanly)
  const useBicubic = Boolean(options?.bicubic) && outW * outH <= 10_000_000;

  for (let y = 0; y < outH; y++) {
    const rowBaseSx = h1 * y + h2;
    const rowBaseSy = h4 * y + h5;
    const rowBaseD = h7 * y + h8;
    for (let x = 0; x < outW; x++) {
      const invD = 1 / (h6 * x + rowBaseD);
      const sx = (h0 * x + rowBaseSx) * invD;
      const sy = (h3 * x + rowBaseSy) * invD;

      const x0 = sx | 0;
      const y0 = sy | 0;
      const outIdx = (y * outW + x) * 4;

      if (useBicubic && sx >= 1 && x0 < swM2 && sy >= 1 && y0 < shM2) {
        const fx = sx - x0;
        const fy = sy - y0;
        const fx2 = fx * fx;
        const fx3 = fx2 * fx;
        const fy2 = fy * fy;
        const fy3 = fy2 * fy;

        const wx0 = -0.5 * fx + fx2 - 0.5 * fx3;
        const wx1 = 1 - 2.5 * fx2 + 1.5 * fx3;
        const wx2 = 0.5 * fx + 2 * fx2 - 1.5 * fx3;
        const wx3 = -0.5 * fx2 + 0.5 * fx3;

        const wy0 = -0.5 * fy + fy2 - 0.5 * fy3;
        const wy1 = 1 - 2.5 * fy2 + 1.5 * fy3;
        const wy2 = 0.5 * fy + 2 * fy2 - 1.5 * fy3;
        const wy3 = -0.5 * fy2 + 0.5 * fy3;

        const rowM1 = (y0 - 1) * stride + (x0 - 1) * 4;
        const row0 = rowM1 + stride;
        const rowP1 = row0 + stride;
        const rowP2 = rowP1 + stride;

        for (let c = 0; c < 3; c++) {
          const rM1 =
            srcData[rowM1 + c] * wx0 +
            srcData[rowM1 + 4 + c] * wx1 +
            srcData[rowM1 + 8 + c] * wx2 +
            srcData[rowM1 + 12 + c] * wx3;
          const r0 =
            srcData[row0 + c] * wx0 +
            srcData[row0 + 4 + c] * wx1 +
            srcData[row0 + 8 + c] * wx2 +
            srcData[row0 + 12 + c] * wx3;
          const rP1 =
            srcData[rowP1 + c] * wx0 +
            srcData[rowP1 + 4 + c] * wx1 +
            srcData[rowP1 + 8 + c] * wx2 +
            srcData[rowP1 + 12 + c] * wx3;
          const rP2 =
            srcData[rowP2 + c] * wx0 +
            srcData[rowP2 + 4 + c] * wx1 +
            srcData[rowP2 + 8 + c] * wx2 +
            srcData[rowP2 + 12 + c] * wx3;

          const val = rM1 * wy0 + r0 * wy1 + rP1 * wy2 + rP2 * wy3 + 0.5;
          dst[outIdx + c] = val < 0 ? 0 : val > 255 ? 255 : val | 0;
        }
        dst[outIdx + 3] = 255;
      } else if (sx >= 0 && x0 < swM1 && sy >= 0 && y0 < shM1) {
        const fx = sx - x0;
        const fy = sy - y0;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;
        const i00 = y0 * stride + x0 * 4;
        const i10 = i00 + 4;
        const i01 = i00 + stride;
        const i11 = i01 + 4;

        dst[outIdx] = (srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11 + 0.5) | 0;
        dst[outIdx + 1] = (srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11 + 0.5) | 0;
        dst[outIdx + 2] = (srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11 + 0.5) | 0;
        dst[outIdx + 3] = 255;
      } else {
        dst[outIdx] = 255;
        dst[outIdx + 1] = 255;
        dst[outIdx + 2] = 255;
        dst[outIdx + 3] = 255;
      }
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * Estimates the smooth paper illumination surface (shadows, lamp glare, ambient tint)
 * using downsampled morphological local-max envelope + 2-pass separable box smoothing.
 * Dividing pixels by this surface eliminates hand/phone shadows while preserving ink & color.
 */
function estimatePaperIlluminationMap(
  data: Uint8ClampedArray,
  w: number,
  h: number
): { bw: number; bh: number; bgR: Float32Array; bgG: Float32Array; bgB: Float32Array } {
  const bw = Math.min(160, Math.max(48, Math.round(w / 10)));
  const bh = Math.min(220, Math.max(48, Math.round((h / Math.max(1, w)) * bw)));
  const len = bw * bh;

  const r0 = new Float32Array(len);
  const g0 = new Float32Array(len);
  const b0 = new Float32Array(len);

  for (let by = 0; by < bh; by++) {
    const sy = Math.min(h - 1, Math.round((by / Math.max(1, bh - 1)) * (h - 1)));
    const rowOff = sy * w;
    for (let bx = 0; bx < bw; bx++) {
      const sx = Math.min(w - 1, Math.round((bx / Math.max(1, bw - 1)) * (w - 1)));
      const idx = (rowOff + sx) * 4;
      const bi = by * bw + bx;
      r0[bi] = data[idx];
      g0[bi] = data[idx + 1];
      b0[bi] = data[idx + 2];
    }
  }

  // Separable local-maximum dilation (radius 8 on ~160px grid spans ~10% page width)
  const rMax = 8;
  const maxTempR = new Float32Array(len);
  const maxTempG = new Float32Array(len);
  const maxTempB = new Float32Array(len);
  const maxOutR = new Float32Array(len);
  const maxOutG = new Float32Array(len);
  const maxOutB = new Float32Array(len);

  for (let y = 0; y < bh; y++) {
    const row = y * bw;
    for (let x = 0; x < bw; x++) {
      const xStart = Math.max(0, x - rMax);
      const xEnd = Math.min(bw - 1, x + rMax);
      let mr = 0, mg = 0, mb = 0;
      for (let xx = xStart; xx <= xEnd; xx++) {
        const i = row + xx;
        if (r0[i] > mr) mr = r0[i];
        if (g0[i] > mg) mg = g0[i];
        if (b0[i] > mb) mb = b0[i];
      }
      maxTempR[row + x] = mr;
      maxTempG[row + x] = mg;
      maxTempB[row + x] = mb;
    }
  }

  for (let y = 0; y < bh; y++) {
    const yStart = Math.max(0, y - rMax);
    const yEnd = Math.min(bh - 1, y + rMax);
    for (let x = 0; x < bw; x++) {
      let mr = 0, mg = 0, mb = 0;
      for (let yy = yStart; yy <= yEnd; yy++) {
        const i = yy * bw + x;
        if (maxTempR[i] > mr) mr = maxTempR[i];
        if (maxTempG[i] > mg) mg = maxTempG[i];
        if (maxTempB[i] > mb) mb = maxTempB[i];
      }
      const o = y * bw + x;
      maxOutR[o] = mr;
      maxOutG[o] = mg;
      maxOutB[o] = mb;
    }
  }

  // Smooth the dilated paper surface with 2 separable box-blur passes
  const rBlur = 6;
  const smoothPass = (src: Float32Array, dst: Float32Array) => {
    const tmp = new Float32Array(len);
    for (let y = 0; y < bh; y++) {
      const row = y * bw;
      for (let x = 0; x < bw; x++) {
        const x1 = Math.max(0, x - rBlur);
        const x2 = Math.min(bw - 1, x + rBlur);
        let sum = 0;
        for (let xx = x1; xx <= x2; xx++) sum += src[row + xx];
        tmp[row + x] = sum / (x2 - x1 + 1);
      }
    }
    for (let y = 0; y < bh; y++) {
      const y1 = Math.max(0, y - rBlur);
      const y2 = Math.min(bh - 1, y + rBlur);
      const cnt = y2 - y1 + 1;
      for (let x = 0; x < bw; x++) {
        let sum = 0;
        for (let yy = y1; yy <= y2; yy++) sum += tmp[yy * bw + x];
        dst[y * bw + x] = sum / cnt;
      }
    }
  };

  const pass1R = new Float32Array(len);
  const pass1G = new Float32Array(len);
  const pass1B = new Float32Array(len);
  const bgR = new Float32Array(len);
  const bgG = new Float32Array(len);
  const bgB = new Float32Array(len);

  smoothPass(maxOutR, pass1R);
  smoothPass(maxOutG, pass1G);
  smoothPass(maxOutB, pass1B);
  smoothPass(pass1R, bgR);
  smoothPass(pass1G, bgG);
  smoothPass(pass1B, bgB);

  return { bw, bh, bgR, bgG, bgB };
}

export function createScanPreviewCanvas(
  sourceCanvas: HTMLCanvasElement,
  maxDim = 1280
): HTMLCanvasElement {
  const sw = Math.max(1, sourceCanvas.width);
  const sh = Math.max(1, sourceCanvas.height);
  const curMax = Math.max(sw, sh);
  if (curMax <= maxDim) return sourceCanvas;
  const scale = maxDim / curMax;
  const pw = Math.max(120, Math.round(sw * scale));
  const ph = Math.max(120, Math.round(sh * scale));
  const out = document.createElement('canvas');
  out.width = pw;
  out.height = ph;
  const ctx = requireImageCanvas2d(out, { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, pw, ph);
  return out;
}

/**
 * Applies studio document enhancement: illumination/shadow normalization, crisp text contrast,
 * soft white-paper balance, anti-aliased B&W thresholding, and fast luminance unsharp masking.
 */
export function applyScanEnhancement(
  sourceCanvas: HTMLCanvasElement,
  opts: {
    filter: ScanFilter;
    brightness: number; // -50 .. +50
    contrast: number; // -50 .. +50
    shadowClean?: number; // 0 .. 100
    sharpen: boolean;
    sharpenLevel?: SharpenLevel;
    rotation: number; // 0, 90, 180, 270
    skewDeg?: number; // -15 .. +15 fine straighten
    outputFormat?: 'jpeg' | 'png';
    jpegQuality?: number;
  }
): string {
  const rot = ((opts.rotation % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const w = swap ? sourceCanvas.height : sourceCanvas.width;
  const h = swap ? sourceCanvas.width : sourceCanvas.height;
  const skew = Math.max(-15, Math.min(15, opts.skewDeg ?? 0));
  const totalRad = ((rot + skew) * Math.PI) / 180;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  try {
    const ctx = requireImageCanvas2d(canvas, { willReadFrequently: true });
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(totalRad);
    if (Math.abs(skew) > 0.05) {
      // Auto zoom-to-fill when deskewing so tilted borders show zero white triangle wedges
      const aRad = (Math.abs(skew) * Math.PI) / 180;
      const cos = Math.cos(aRad);
      const sin = Math.sin(aRad);
      const fillScale = Math.max((w * cos + h * sin) / w, (w * sin + h * cos) / h);
      ctx.scale(fillScale, fillScale);
    }
    ctx.drawImage(sourceCanvas, -sourceCanvas.width / 2, -sourceCanvas.height / 2);
    ctx.restore();

    const img = ctx.getImageData(0, 0, w, h);
    const data = img.data;

  const defaultShadow =
    opts.filter === 'docPro'
      ? 85
      : opts.filter === 'cleanNotes'
      ? 92
      : opts.filter === 'magic'
      ? 75
      : opts.filter === 'bw'
      ? 65
      : opts.filter === 'grayscale'
      ? 50
      : 10;
  const shadowStrength = Math.max(0, Math.min(1, (opts.shadowClean ?? defaultShadow) / 100));

  // Balanced illumination surface normalization removes uneven lighting & shadows without distorting ink color or amplifying shadow grain
  if (shadowStrength > 0.01) {
    const { bw, bh, bgR, bgG, bgB } = estimatePaperIlluminationMap(data, w, h);
    const invStrength = 1 - shadowStrength;
    const gainR = new Float32Array(bw * bh);
    const gainG = new Float32Array(bw * bh);
    const gainB = new Float32Array(bw * bh);
    for (let k = 0; k < bw * bh; k++) {
      const rBg = Math.max(54, bgR[k]);
      const gBg = Math.max(54, bgG[k]);
      const bBg = Math.max(54, bgB[k]);
      const lumBg = rBg * 0.299 + gBg * 0.587 + bBg * 0.114;
      const lumGain = Math.min(2.35, Math.max(0.92, 253 / lumBg));
      const cGainR = Math.min(2.45, Math.max(0.9, 253 / rBg));
      const cGainG = Math.min(2.45, Math.max(0.9, 253 / gBg));
      const cGainB = Math.min(2.45, Math.max(0.9, 253 / bBg));
      gainR[k] = lumGain * 0.68 + cGainR * 0.32;
      gainG[k] = lumGain * 0.68 + cGainG * 0.32;
      gainB[k] = lumGain * 0.68 + cGainB * 0.32;
    }
    const scaleX = (bw - 1) / Math.max(1, w - 1);
    const scaleY = (bh - 1) / Math.max(1, h - 1);

    for (let y = 0; y < h; y++) {
      const fy = y * scaleY;
      const y0 = Math.min(bh - 2, fy | 0);
      const wy = fy - y0;
      const wy0 = 1 - wy;
      const row0 = y0 * bw;
      const row1 = row0 + bw;
      const yPixelOff = y * w * 4;

      for (let x = 0; x < w; x++) {
        const fx = x * scaleX;
        const x0 = Math.min(bw - 2, fx | 0);
        const wx = fx - x0;
        const wx0 = 1 - wx;

        const w00 = wx0 * wy0;
        const w10 = wx * wy0;
        const w01 = wx0 * wy;
        const w11 = wx * wy;

        const i00 = row0 + x0;
        const i10 = i00 + 1;
        const i01 = row1 + x0;
        const i11 = i01 + 1;

        const gr = gainR[i00] * w00 + gainR[i10] * w10 + gainR[i01] * w01 + gainR[i11] * w11;
        const gg = gainG[i00] * w00 + gainG[i10] * w10 + gainG[i01] * w01 + gainG[i11] * w11;
        const gb = gainB[i00] * w00 + gainB[i10] * w10 + gainB[i01] * w01 + gainB[i11] * w11;

        const idx = yPixelOff + x * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        const nr = r * gr;
        const ng = g * gg;
        const nb = b * gb;

        data[idx] = (r * invStrength + (nr > 255 ? 255 : nr) * shadowStrength) | 0;
        data[idx + 1] = (g * invStrength + (ng > 255 ? 255 : ng) * shadowStrength) | 0;
        data[idx + 2] = (b * invStrength + (nb > 255 ? 255 : nb) * shadowStrength) | 0;
      }
    }
  }

  const contrastFactor = (259 * (opts.contrast + 255)) / (255 * (259 - opts.contrast));
  // Precomputed 256-entry Contrast + Brightness LUT eliminates millions of per-pixel float clamp operations
  const toneLut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    const t = contrastFactor * (v - 128) + 128 + opts.brightness;
    toneLut[v] = t <= 0 ? 0 : t >= 255 ? 255 : (t + 0.5) | 0;
  }

  if (opts.filter === 'bw') {
    // Anti-aliased adaptive integral-image local thresholding for razor-sharp, shadow-free B&W documents
    const gray = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const idx = i * 4;
      const lum = (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
      gray[i] = toneLut[lum];
    }

    const strideInt = w + 1;
    const integral = new Int32Array(strideInt * (h + 1));
    for (let y = 1; y <= h; y++) {
      let rowSum = 0;
      const gRow = (y - 1) * w;
      const iRow = y * strideInt;
      const iPrev = (y - 1) * strideInt;
      for (let x = 1; x <= w; x++) {
        rowSum += gray[gRow + x - 1];
        integral[iRow + x] = integral[iPrev + x] + rowSum;
      }
    }

    const radius = Math.max(12, Math.round(Math.min(w, h) * 0.024));
    const tMult = 1 - 0.11;
    const softBand = 16;
    const halfBand = softBand * 0.5;
    for (let y = 0; y < h; y++) {
      const y1 = Math.max(0, y - radius);
      const y2 = Math.min(h - 1, y + radius);
      const iY1 = y1 * strideInt;
      const iY2 = (y2 + 1) * strideInt;
      const yRow = y * w;
      for (let x = 0; x < w; x++) {
        const x1 = Math.max(0, x - radius);
        const x2 = Math.min(w - 1, x + radius);
        const count = (x2 - x1 + 1) * (y2 - y1 + 1);
        const sum =
          integral[iY2 + x2 + 1] -
          integral[iY1 + x2 + 1] -
          integral[iY2 + x1] +
          integral[iY1 + x1];
        const thresh = (sum / count) * tMult;
        const lum = gray[yRow + x];

        let val: number;
        if (lum >= thresh + halfBand) {
          val = 255;
        } else if (lum <= thresh - halfBand) {
          val = 12;
        } else {
          const u = (lum - (thresh - halfBand)) / softBand;
          val = (12 + u * u * (3 - 2 * u) * 243) | 0;
        }

        const idx = (yRow + x) * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
      }
    }
  } else if (opts.filter === 'color') {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = toneLut[data[i]];
      data[i + 1] = toneLut[data[i + 1]];
      data[i + 2] = toneLut[data[i + 2]];
    }
  } else if (opts.filter === 'grayscale') {
    const grayLut = new Uint8Array(256);
    for (let v = 0; v < 256; v++) {
      const dark = Math.max(0, v - 12);
      const stretched = (dark / 230) * 255;
      const u = stretched <= 200 ? 0 : stretched >= 238 ? 1 : (stretched - 200) / 38;
      const smoothWhite = stretched + (255 - stretched) * (u * u * (3 - 2 * u));
      const c = smoothWhite <= 0 ? 0 : smoothWhite >= 255 ? 255 : (smoothWhite + 0.5) | 0;
      grayLut[v] = toneLut[c];
    }
    for (let i = 0; i < data.length; i += 4) {
      const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      const out = grayLut[lum];
      data[i] = out;
      data[i + 1] = out;
      data[i + 2] = out;
    }
  } else if (opts.filter === 'magic') {
    const magicLut = new Uint8Array(256);
    for (let v = 0; v < 256; v++) {
      const blackLifted = Math.max(0, ((v - 10) / 236) * 255);
      const u = blackLifted <= 198 ? 0 : blackLifted >= 242 ? 1 : (blackLifted - 198) / 44;
      const lifted = blackLifted + (255 - blackLifted) * (u * u * (3 - 2 * u));
      const mv = 1.18 * (lifted - 128) + 128;
      const clamped = mv <= 0 ? 0 : mv >= 255 ? 255 : (mv + 0.5) | 0;
      magicLut[v] = toneLut[clamped];
    }
    for (let i = 0; i < data.length; i += 4) {
      const r = magicLut[data[i]];
      const g = magicLut[data[i + 1]];
      const b = magicLut[data[i + 2]];
      const lum = (r * 77 + g * 150 + b * 29) >> 8;
      const sr = lum + (r - lum) * 1.16;
      const sg = lum + (g - lum) * 1.16;
      const sb = lum + (b - lum) * 1.16;
      data[i] = sr <= 0 ? 0 : sr >= 255 ? 255 : sr | 0;
      data[i + 1] = sg <= 0 ? 0 : sg >= 255 ? 255 : sg | 0;
      data[i + 2] = sb <= 0 ? 0 : sb >= 255 ? 255 : sb | 0;
    }
  } else if (opts.filter === 'docPro') {
    // Continuous S-curve + smooth Hermite white paper floor: crisp deep ink & pure white background with zero halos
    const docLut = new Uint8Array(256);
    for (let v = 0; v < 256; v++) {
      const stretched = Math.max(0, Math.min(255, ((v - 14) / 226) * 255));
      const midPunch = Math.max(0, Math.min(255, 1.16 * (stretched - 118) + 114));
      const u = midPunch <= 196 ? 0 : midPunch >= 240 ? 1 : (midPunch - 196) / 44;
      const smoothLift = u * u * (3 - 2 * u);
      const out = midPunch + (255 - midPunch) * smoothLift;
      docLut[v] = toneLut[out <= 0 ? 0 : out >= 255 ? 255 : (out + 0.5) | 0];
    }
    for (let i = 0; i < data.length; i += 4) {
      const r = docLut[data[i]];
      const g = docLut[data[i + 1]];
      const b = docLut[data[i + 2]];
      const lum = (r * 77 + g * 150 + b * 29) >> 8;
      // Preserve crisp ink/stamp saturation while keeping near-white paper pure neutral
      const satBoost = lum > 230 ? 1 : 1.08;
      const sr = lum + (r - lum) * satBoost;
      const sg = lum + (g - lum) * satBoost;
      const sb = lum + (b - lum) * satBoost;
      data[i] = sr < 0 ? 0 : sr > 255 ? 255 : sr | 0;
      data[i + 1] = sg < 0 ? 0 : sg > 255 ? 255 : sg | 0;
      data[i + 2] = sb < 0 ? 0 : sb > 255 ? 255 : sb | 0;
    }
  } else {
    // cleanNotes: smooth chroma-aware paper cleaning + deep ink contrast with zero halo artifacts
    const notesLut = new Uint8Array(256);
    for (let v = 0; v < 256; v++) {
      const stretched = Math.max(0, Math.min(255, ((v - 16) / 224) * 255));
      const inkBoost = Math.max(0, Math.min(255, 1.24 * (stretched - 122) + 115));
      notesLut[v] = toneLut[(inkBoost + 0.5) | 0];
    }
    for (let i = 0; i < data.length; i += 4) {
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      const lum = (r * 77 + g * 150 + b * 29) >> 8;
      const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
      const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
      const chroma = maxC - minC;

      const uLum = lum <= 180 ? 0 : lum >= 228 ? 1 : (lum - 180) / 48;
      const uChroma = chroma >= 40 ? 0 : chroma <= 14 ? 1 : 1 - (chroma - 14) / 26;
      const whiteMask = uLum * uLum * (3 - 2 * uLum) * (uChroma * uChroma * (3 - 2 * uChroma));

      r = notesLut[r];
      g = notesLut[g];
      b = notesLut[b];
      const nLum = (r * 77 + g * 150 + b * 29) >> 8;
      const sr = nLum + (r - nLum) * 1.15;
      const sg = nLum + (g - nLum) * 1.15;
      const sb = nLum + (b - nLum) * 1.15;

      const fr = sr + (255 - sr) * whiteMask;
      const fg = sg + (255 - sg) * whiteMask;
      const fb = sb + (255 - sb) * whiteMask;
      data[i] = fr < 0 ? 0 : fr > 255 ? 255 : fr | 0;
      data[i + 1] = fg < 0 ? 0 : fg > 255 ? 255 : fg | 0;
      data[i + 2] = fb < 0 ? 0 : fb > 255 ? 255 : fb | 0;
    }
  }

  const effectiveSharpen: SharpenLevel =
    opts.sharpenLevel ?? (opts.sharpen ? 'normal' : 'off');
  if (effectiveSharpen !== 'off') {
    // Two-purpose Gaussian pass: suppresses flat-paper ISO grain while crisply sharpening true ink strokes
    const totalPx = w * h;
    const lumBuf = new Uint8Array(totalPx);
    for (let i = 0; i < totalPx; i++) {
      const idx = i * 4;
      lumBuf[i] = (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
    }
    const amount =
      effectiveSharpen === 'ultra'
        ? opts.filter === 'bw'
          ? 0.9
          : 1.22
        : opts.filter === 'bw'
        ? 0.6
        : 0.85;
    const edgeThresh = effectiveSharpen === 'ultra' ? 3 : 5;
    const denoisePaper = opts.filter !== 'bw';
    for (let y = 1; y < h - 1; y++) {
      const yOff = y * w;
      const ymOff = yOff - w;
      const ypOff = yOff + w;
      for (let x = 1; x < w - 1; x++) {
        const p = yOff + x;
        const origLum = lumBuf[p];
        const blurred =
          (lumBuf[ymOff + x - 1] +
            2 * lumBuf[ymOff + x] +
            lumBuf[ymOff + x + 1] +
            2 * lumBuf[p - 1] +
            4 * origLum +
            2 * lumBuf[p + 1] +
            lumBuf[ypOff + x - 1] +
            2 * lumBuf[ypOff + x] +
            lumBuf[ypOff + x + 1]) >>
          4;
        const detail = origLum - blurred;
        if (detail > edgeThresh || detail < -edgeThresh) {
          const boost = (detail * amount + 0.5) | 0;
          const idx = p * 4;
          const r = data[idx] + boost;
          const g = data[idx + 1] + boost;
          const b = data[idx + 2] + boost;
          data[idx] = r < 0 ? 0 : r > 255 ? 255 : r;
          data[idx + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
          data[idx + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
        } else if (denoisePaper && detail !== 0 && origLum > 80) {
          // Mildly damp sensor speckle on smooth paper areas without softening ink edges
          const damp = (-detail * 0.28) | 0;
          if (damp !== 0) {
            const idx = p * 4;
            const r = data[idx] + damp;
            const g = data[idx + 1] + damp;
            const b = data[idx + 2] + damp;
            data[idx] = r < 0 ? 0 : r > 255 ? 255 : r;
            data[idx + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
            data[idx + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
          }
        }
      }
    }
  }

    ctx.putImageData(img, 0, 0);
    if (opts.outputFormat === 'png') {
      return canvas.toDataURL('image/png');
    }
    return canvas.toDataURL('image/jpeg', opts.jpegQuality ?? 0.95);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Composes Front and Back captures of an ID card / NID / passport onto a clean A4 studio sheet.
 */
export function composeIdCardSheetCanvas(
  frontCanvas: HTMLCanvasElement,
  backCanvas: HTMLCanvasElement,
  targetHeight = 2480
): HTMLCanvasElement {
  const sheetH = Math.max(1400, targetHeight);
  const sheetW = Math.round(sheetH / 1.4142);
  const out = document.createElement('canvas');
  out.width = sheetW;
  out.height = sheetH;
  const ctx = requireImageCanvas2d(out);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, sheetW, sheetH);

  const marginX = Math.round(sheetW * 0.11);
  const marginY = Math.round(sheetH * 0.08);
  const midGap = Math.round(sheetH * 0.055);
  const slotW = sheetW - marginX * 2;
  const slotH = Math.round((sheetH - marginY * 2 - midGap) / 2);

  const drawSlot = (card: HTMLCanvasElement, topY: number) => {
    const scale = Math.min(slotW / Math.max(1, card.width), slotH / Math.max(1, card.height));
    const dw = Math.round(card.width * scale);
    const dh = Math.round(card.height * scale);
    const dx = Math.round((sheetW - dw) / 2);
    const dy = Math.round(topY + (slotH - dh) / 2);
    ctx.drawImage(card, dx, dy, dw, dh);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = Math.max(2, Math.round(sheetW * 0.0018));
    ctx.strokeRect(dx, dy, dw, dh);
  };

  drawSlot(frontCanvas, marginY);
  drawSlot(backCanvas, marginY + slotH + midGap);
  return out;
}

/**
 * Splits a 2-page open book spread into clean Left and Right portrait page canvases,
 * trimming a narrow center spine shadow gutter.
 */
export function splitBookSpreadCanvas(
  sourceCanvas: HTMLCanvasElement,
  gutterTrimRatio = 0.018
): { leftCanvas: HTMLCanvasElement; rightCanvas: HTMLCanvasElement } {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const trimPx = Math.round(w * Math.max(0, Math.min(0.08, gutterTrimRatio)));
  const leftW = Math.max(120, Math.floor(w / 2) - trimPx);
  const rightStart = Math.min(w - 120, Math.ceil(w / 2) + trimPx);
  const rightW = Math.max(120, w - rightStart);

  const leftCanvas = document.createElement('canvas');
  leftCanvas.width = leftW;
  leftCanvas.height = h;
  requireImageCanvas2d(leftCanvas).drawImage(sourceCanvas, 0, 0, leftW, h, 0, 0, leftW, h);

  const rightCanvas = document.createElement('canvas');
  rightCanvas.width = rightW;
  rightCanvas.height = h;
  requireImageCanvas2d(rightCanvas).drawImage(sourceCanvas, rightStart, 0, rightW, h, 0, 0, rightW, h);

  return { leftCanvas, rightCanvas };
}

const PAPER_DIMS_PT: Record<Exclude<ScanPaperSize, 'fit'>, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
  legal: [612, 1008],
};

export function resolveScanPageDimensions(
  imgWidth: number,
  imgHeight: number,
  options?: ScanCompileOptions
): {
  pageW: number;
  pageH: number;
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  footerReserve: number;
} {
  const paperSize = options?.paperSize ?? 'fit';
  const marginMode = options?.margin ?? 'none';
  const orientation = options?.orientation ?? 'auto';
  const safeImgW = Math.max(1, imgWidth);
  const safeImgH = Math.max(1, imgHeight);

  if (paperSize === 'fit') {
    const pageW = 595.28;
    const pageH = (safeImgH / safeImgW) * pageW;
    return {
      pageW,
      pageH,
      drawX: 0,
      drawY: 0,
      drawW: pageW,
      drawH: pageH,
      footerReserve: 0,
    };
  }

  const [baseW, baseH] = PAPER_DIMS_PT[paperSize];
  const isLandscape =
    orientation === 'landscape' || (orientation === 'auto' && safeImgW > safeImgH * 1.06);
  const pageW = isLandscape ? baseH : baseW;
  const pageH = isLandscape ? baseW : baseH;
  const marginPt = marginMode === 'standard' ? 38 : marginMode === 'narrow' ? 20 : 0;
  const footerReserve = options?.addPageNumbers ? 20 : 0;

  const availW = Math.max(40, pageW - marginPt * 2);
  const availH = Math.max(40, pageH - marginPt * 2 - footerReserve);
  const scale = Math.min(availW / safeImgW, availH / safeImgH);
  const drawW = safeImgW * scale;
  const drawH = safeImgH * scale;
  const drawX = (pageW - drawW) / 2;
  const drawY = footerReserve + marginPt + (availH - drawH) / 2;

  return { pageW, pageH, drawX, drawY, drawW, drawH, footerReserve };
}

async function recompressDataUrlForPdf(
  dataUrl: string,
  compression: ScanPdfCompression
): Promise<string> {
  if (compression === 'max') return dataUrl;
  const maxPx = compression === 'compact' ? 1750 : 2480;
  const q = compression === 'compact' ? 0.72 : 0.87;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('Image recompress decode failed'));
    im.src = dataUrl;
  });
  let w = img.naturalWidth || 1200;
  let h = img.naturalHeight || 1600;
  if (Math.max(w, h) > maxPx) {
    const s = maxPx / Math.max(w, h);
    w = Math.round(w * s);
    h = Math.round(h * s);
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  try {
    const ctx = requireImageCanvas2d(c);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', q);
  } finally {
    c.width = 0;
    c.height = 0;
  }
}

export async function compileScannedPagesToPdf(
  pageDataUrls: string[],
  options?: ScanCompileOptions
): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const totalPages = pageDataUrls.length;
  const watermarkText = options?.watermarkText?.trim() || '';
  const needFont = Boolean(options?.addPageNumbers || watermarkText);
  const font = needFont ? await doc.embedFont(StandardFonts.HelveticaBold) : null;
  const compression = options?.compression ?? 'max';

  for (let i = 0; i < totalPages; i++) {
    if (i > 0) {
      await new Promise((r) => setTimeout(r, 0));
    }
    const rawUrl = pageDataUrls[i];
    const dataUrl =
      compression === 'max' ? rawUrl : await recompressDataUrlForPdf(rawUrl, compression).catch(() => rawUrl);
    const base64 = dataUrl.split(',')[1];
    if (!base64) continue;
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
    const img = dataUrl.includes('image/png')
      ? await doc.embedPng(bytes)
      : await doc.embedJpg(bytes);

    const layout = resolveScanPageDimensions(img.width, img.height, options);
    const page = doc.addPage([layout.pageW, layout.pageH]);

    // Crisp pure white sheet background for framed paper sizes
    if ((options?.paperSize ?? 'fit') !== 'fit') {
      page.drawRectangle({
        x: 0,
        y: 0,
        width: layout.pageW,
        height: layout.pageH,
        color: rgb(1, 1, 1),
      });
    }

    page.drawImage(img, {
      x: layout.drawX,
      y: layout.drawY,
      width: layout.drawW,
      height: layout.drawH,
    });

    if (font && watermarkText) {
      const fontSize = Math.max(26, Math.min(54, Math.round(layout.pageW * 0.085)));
      const wmW = font.widthOfTextAtSize(watermarkText, fontSize);
      const rad = (42 * Math.PI) / 180;
      const cx = layout.pageW / 2 - (wmW / 2) * Math.cos(rad);
      const cy = layout.pageH / 2 - (wmW / 2) * Math.sin(rad);
      page.drawText(watermarkText, {
        x: cx,
        y: cy,
        size: fontSize,
        font,
        color: rgb(0.45, 0.5, 0.58),
        opacity: Math.max(0.06, Math.min(0.4, options?.watermarkOpacity ?? 0.16)),
        rotate: degrees(42),
      });
    }

    if (font && options?.addPageNumbers && (options.paperSize ?? 'fit') !== 'fit') {
      const label = `${i + 1} / ${totalPages}`;
      const textWidth = font.widthOfTextAtSize(label, 9);
      page.drawText(label, {
        x: (layout.pageW - textWidth) / 2,
        y: 10,
        size: 9,
        font,
        color: rgb(0.39, 0.45, 0.54),
      });
    }
  }

  if (options?.title?.trim()) {
    doc.setTitle(options.title.trim());
  }
  doc.setProducer('PDF MASTER High-Res Document Scanner');
  const out = await doc.save();
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}
