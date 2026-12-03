export type CoreScanFilter = 'docPro' | 'cleanNotes' | 'color' | 'magic' | 'grayscale' | 'bw';
export type CoreSharpenLevel = 'off' | 'normal' | 'ultra';

export interface CorePoint2D {
  x: number;
  y: number;
}

export interface CoreEnhanceOptions {
  filter: CoreScanFilter;
  brightness: number; // -50 .. +50
  contrast: number; // -50 .. +50
  shadowClean?: number; // 0 .. 100
  sharpen: boolean;
  sharpenLevel?: CoreSharpenLevel;
}

/**
 * Solves 8x8 linear system for planar projective homography mapping destination (u,v) -> source (x,y).
 */
export function solveHomographyMatrix(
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

export function computeWarpOutputSize(
  sw: number,
  sh: number,
  corners: [CorePoint2D, CorePoint2D, CorePoint2D, CorePoint2D],
  options?: { maxDim?: number; allowUpscale?: boolean }
): { outW: number; outH: number; srcPts: Array<[number, number]> } {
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
    const upScale = Math.min(1.25, maxDim / nativeMax);
    outW = Math.round(outW * upScale);
    outH = Math.round(outH * upScale);
  }

  return {
    outW: Math.max(240, outW),
    outH: Math.max(240, outH),
    srcPts,
  };
}

/**
 * Pure TypedArray 4-corner perspective warp (supports bicubic Catmull-Rom up to 10MP).
 */
export function warpRgbaBuffer(
  srcData: Uint8ClampedArray,
  sw: number,
  sh: number,
  corners: [CorePoint2D, CorePoint2D, CorePoint2D, CorePoint2D],
  options?: {
    maxDim?: number;
    allowUpscale?: boolean;
    bicubic?: boolean;
  }
): { data: Uint8ClampedArray; width: number; height: number } {
  const { outW, outH, srcPts } = computeWarpOutputSize(sw, sh, corners, options);
  const dstPts: Array<[number, number]> = [
    [0, 0],
    [outW - 1, 0],
    [outW - 1, outH - 1],
    [0, outH - 1],
  ];

  const H = solveHomographyMatrix(srcPts, dstPts);
  const h0 = H[0], h1 = H[1], h2 = H[2];
  const h3 = H[3], h4 = H[4], h5 = H[5];
  const h6 = H[6], h7 = H[7], h8 = H[8];

  const dst = new Uint8ClampedArray(outW * outH * 4);
  const swM1 = sw - 1;
  const shM1 = sh - 1;
  const swM2 = sw - 2;
  const shM2 = sh - 2;
  const stride = sw * 4;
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

        dst[outIdx] =
          (srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11 + 0.5) | 0;
        dst[outIdx + 1] =
          (srcData[i00 + 1] * w00 +
            srcData[i10 + 1] * w10 +
            srcData[i01 + 1] * w01 +
            srcData[i11 + 1] * w11 +
            0.5) |
          0;
        dst[outIdx + 2] =
          (srcData[i00 + 2] * w00 +
            srcData[i10 + 2] * w10 +
            srcData[i01 + 2] * w01 +
            srcData[i11 + 2] * w11 +
            0.5) |
          0;
        dst[outIdx + 3] = 255;
      } else {
        dst[outIdx] = 255;
        dst[outIdx + 1] = 255;
        dst[outIdx + 2] = 255;
        dst[outIdx + 3] = 255;
      }
    }
  }

  return { data: dst, width: outW, height: outH };
}

/**
 * Cylindrical spine dewarp + edge margin clean for open 2-page book spreads.
 * Straightens arched text lines near the center binding & lifts spine gutter shadows.
 */
export function dewarpBookSpreadRgba(
  srcData: Uint8ClampedArray,
  w: number,
  h: number
): Uint8ClampedArray {
  const dst = new Uint8ClampedArray(w * h * 4);
  const stride = w * 4;
  const maxAmpY = Math.max(4, h * 0.018);

  for (let y = 0; y < h; y++) {
    const ny = y / Math.max(1, h - 1);
    const vProfile = Math.sin(Math.PI * ny);
    for (let x = 0; x < w; x++) {
      const nx = x / Math.max(1, w - 1);
      const distCenter = Math.abs(nx - 0.5);
      // Spine cylindrical curve falloff around the center binding
      const spineFactor = Math.exp(-Math.pow(distCenter / 0.16, 2));
      // Gentle horizontal foreshortening correction near spine + subtle outer curl
      const sxOffset = (nx - 0.5) >= 0 ? -spineFactor * w * 0.008 : spineFactor * w * 0.008;
      const syOffset = spineFactor * maxAmpY * (0.45 + 0.55 * vProfile);

      const sx = Math.max(0, Math.min(w - 1.001, x + sxOffset));
      const sy = Math.max(0, Math.min(h - 1.001, y + syOffset));

      const x0 = sx | 0;
      const y0 = sy | 0;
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
      const outIdx = (y * w + x) * 4;

      // Lift center spine darkening proportionally while avoiding over-exposure
      const gutterLift = 1 + spineFactor * 0.24;
      const r =
        (srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11) * gutterLift;
      const g =
        (srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11) *
        gutterLift;
      const b =
        (srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11) *
        gutterLift;

      dst[outIdx] = r > 255 ? 255 : (r + 0.5) | 0;
      dst[outIdx + 1] = g > 255 ? 255 : (g + 0.5) | 0;
      dst[outIdx + 2] = b > 255 ? 255 : (b + 0.5) | 0;
      dst[outIdx + 3] = 255;
    }
  }
  return dst;
}

function estimatePaperIlluminationMapCore(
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

/**
 * Pure TypedArray studio enhancement (illumination normalization, halo-free curves, speckle denoise & sharpening).
 * Mutates `data` in place for zero extra allocation.
 */
export function enhanceRgbaBufferInPlace(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  opts: CoreEnhanceOptions
): void {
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

  if (shadowStrength > 0.01) {
    const { bw, bh, bgR, bgG, bgB } = estimatePaperIlluminationMapCore(data, w, h);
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
  const toneLut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    const t = contrastFactor * (v - 128) + 128 + opts.brightness;
    toneLut[v] = t <= 0 ? 0 : t >= 255 ? 255 : (t + 0.5) | 0;
  }

  if (opts.filter === 'bw') {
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
      const satBoost = lum > 230 ? 1 : 1.08;
      const sr = lum + (r - lum) * satBoost;
      const sg = lum + (g - lum) * satBoost;
      const sb = lum + (b - lum) * satBoost;
      data[i] = sr < 0 ? 0 : sr > 255 ? 255 : sr | 0;
      data[i + 1] = sg < 0 ? 0 : sg > 255 ? 255 : sg | 0;
      data[i + 2] = sb < 0 ? 0 : sb > 255 ? 255 : sb | 0;
    }
  } else {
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

  const effectiveSharpen: CoreSharpenLevel =
    opts.sharpenLevel ?? (opts.sharpen ? 'normal' : 'off');
  if (effectiveSharpen !== 'off') {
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
}
