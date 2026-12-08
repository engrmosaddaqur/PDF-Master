import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Camera,
  Check,
  Columns2,
  Copy,
  CreditCard,
  Crop,
  Download,
  Eye,
  FileText,
  Grid3x3,
  ImagePlus,
  Images,
  Layers,
  Loader2,
  Maximize2,
  Pencil,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanLine,
  ScanText,
  SlidersHorizontal,
  Sparkles,
  Spline,
  Trash2,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AppLanguage, DocumentRecord } from '../types';
import { getT } from '../i18n/translations';
import {
  applyScanEnhancement,
  compileScannedPagesToPdf,
  composeIdCardSheetCanvas,
  createScanPreviewCanvas,
  detectDocumentBoundsWithConfidence,
  getResolutionMaxDim,
  perspectiveWarpCanvas,
  splitBookSpreadCanvas,
  type DocumentBoundsResult,
  type EdgeSensitivity,
  type Point2D,
  type ScanCompileOptions,
  type ScanFilter,
  type ScanMarginSize,
  type ScanOrientation,
  type ScanPaperSize,
  type ScanPdfCompression,
  type ScanResolutionTier,
  type SharpenLevel,
} from '../services/imageProcessing';
import {
  cloneBuffer,
  createSearchablePdfFromOcr,
  renderPageThumbnail,
} from '../services/pdfEngine';
import {
  runOnDeviceOcrBatch,
  runOnDeviceOcrDetailedBatch,
  type OcrLanguage,
} from '../services/ocrService';
import {
  dewarpBookCanvasAsync,
  enhanceCanvasAsync,
  warpCanvasAsync,
} from '../services/scanWorkerClient';
import { emitAppToast, saveBufferToDeviceStorage } from '../services/deviceFileActions';
import { usePdfPinchZoom } from '../hooks/usePdfPinchZoom';

export type ScannerNextAction = 'viewer' | 'ocr' | 'editor';
type ScanCaptureMode = 'doc' | 'idCard' | 'book';

interface ScannerViewProps {
  language: AppLanguage;
  autoCropDefault: boolean;
  defaultFilter: ScanFilter;
  onClose: () => void;
  onSaveScannedPdf: (
    doc: DocumentRecord,
    nextAction?: ScannerNextAction | boolean
  ) => Promise<void>;
  onOpenInWordCreator?: (html: string) => void;
}

interface ScannedPageItem {
  id: string;
  rawCanvas: HTMLCanvasElement;
  rawPreviewUrl: string;
  warpedCanvas: HTMLCanvasElement;
  previewCanvas: HTMLCanvasElement;
  warpedOriginalUrl: string;
  corners: [Point2D, Point2D, Point2D, Point2D];
  sideLocked: { top: boolean; right: boolean; bottom: boolean; left: boolean };
  filter: ScanFilter;
  brightness: number;
  contrast: number;
  shadowClean: number;
  sharpen: boolean;
  sharpenLevel: SharpenLevel;
  rotation: number;
  skewDeg: number;
  processedUrl: string;
  needsFullResSync?: boolean;
  needsFullResWarp?: boolean;
}

type DragTarget =
  | { type: 'corner'; index: number }
  | {
      type: 'edge';
      edge: 'top' | 'right' | 'bottom' | 'left';
      startX: number;
      startY: number;
      origCorners: [Point2D, Point2D, Point2D, Point2D];
    };

function getDefaultShadowForFilter(filter: ScanFilter): number {
  if (filter === 'cleanNotes') return 92;
  if (filter === 'docPro') return 85;
  if (filter === 'magic') return 75;
  if (filter === 'bw') return 65;
  if (filter === 'grayscale') return 50;
  return 10;
}

function renderRotatedPreviewUrl(
  sourceCanvas: HTMLCanvasElement,
  rotation: number
): string {
  const rot = ((rotation % 360) + 360) % 360;
  if (rot === 0) {
    return sourceCanvas.toDataURL('image/jpeg', 0.92);
  }
  const swap = rot === 90 || rot === 270;
  const c = document.createElement('canvas');
  c.width = swap ? sourceCanvas.height : sourceCanvas.width;
  c.height = swap ? sourceCanvas.width : sourceCanvas.height;
  try {
    const ctx = c.getContext('2d');
    if (!ctx) {
      return sourceCanvas.toDataURL('image/jpeg', 0.88);
    }
    ctx.save();
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(sourceCanvas, -sourceCanvas.width / 2, -sourceCanvas.height / 2);
    ctx.restore();
    return c.toDataURL('image/jpeg', 0.88);
  } finally {
    c.width = 0;
    c.height = 0;
  }
}

function dataUrlToBuffer(dataUrl: string): ArrayBuffer {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1).trim() : '';
  if (!base64) {
    throw new Error('Encoded image payload is empty.');
  }
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export const ScannerView: React.FC<ScannerViewProps> = ({
  language,
  autoCropDefault,
  defaultFilter,
  onClose,
  onSaveScannedPdf,
  onOpenInWordCreator,
}) => {
  const t = getT(language);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cropBoxRef = useRef<HTMLDivElement | null>(null);
  const probeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const reviewRootRef = useRef<HTMLDivElement | null>(null);
  const reviewScrollRef = useRef<HTMLDivElement | null>(null);
  const reviewContentRef = useRef<HTMLDivElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [continuousMode, setContinuousMode] = useState(true);
  const [autoCapture, setAutoCapture] = useState(false);
  const [scanMode, setScanMode] = useState<ScanCaptureMode>('doc');
  const [idFrontCanvas, setIdFrontCanvas] = useState<{ canvas: HTMLCanvasElement; thumbUrl: string } | null>(null);
  const idFrontRef = useRef<{ canvas: HTMLCanvasElement; thumbUrl: string } | null>(null);
  const setIdFrontState = (val: { canvas: HTMLCanvasElement; thumbUrl: string } | null) => {
    idFrontRef.current = val;
    setIdFrontCanvas(val);
  };
  const [retakeTargetIdx, setRetakeTargetIdx] = useState<number | null>(null);
  const [edgeSensitivity, setEdgeSensitivity] = useState<EdgeSensitivity>('high');
  const [resolutionTier, setResolutionTier] = useState<ScanResolutionTier>('high');
  const [liveBounds, setLiveBounds] = useState<DocumentBoundsResult | null>(null);
  const [videoAspect, setVideoAspect] = useState<number>(3 / 4);
  const [captureFlash, setCaptureFlash] = useState(false);
  const [capturing, setCapturing] = useState(false);

  const [pages, setPages] = useState<ScannedPageItem[]>([]);
  const pagesRef = useRef<ScannedPageItem[]>([]);
  pagesRef.current = pages;
  const fullResTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewRafRef = useRef<number | null>(null);
  const [activeIdx, setActiveIdx] = useState<number>(0);
  const [step, setStep] = useState<'capture' | 'crop' | 'review'>('capture');
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);
  const [loupeFocus, setLoupeFocus] = useState<Point2D | null>(null);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [cropZoomed, setCropZoomed] = useState(false);
  const [reviewScale, setReviewScale] = useState(1.0);
  const [reviewZoomHud, setReviewZoomHud] = useState<{ active: boolean; pct: number }>({
    active: false,
    pct: 100,
  });

  // Complete-Document Options
  const [docTitle, setDocTitle] = useState(
    () => `Document_${new Date().toISOString().slice(0, 10)}`
  );
  const [paperSize, setPaperSize] = useState<ScanPaperSize>('a4');
  const [marginSize, setMarginSize] = useState<ScanMarginSize>('narrow');
  const [orientation, setOrientation] = useState<ScanOrientation>('auto');
  const [addPageNumbers, setAddPageNumbers] = useState(true);
  const [pdfCompression, setPdfCompression] = useState<ScanPdfCompression>('max');
  const [watermarkText, setWatermarkText] = useState('');
  const [ocrLang, setOcrLang] = useState<OcrLanguage>(
    language === 'bn' ? 'eng+ben' : 'eng'
  );

  const [saving, setSaving] = useState(false);
  const [processingBusy, setProcessingBusy] = useState<string | null>(null);
  const [dragPageIdx, setDragPageIdx] = useState<number | null>(null);
  const [dragOverPageIdx, setDragOverPageIdx] = useState<number | null>(null);
  const [ocrProgress, setOcrProgress] = useState<{
    page: number;
    total: number;
    pct: number;
  } | null>(null);
  const [applyBatchNotice, setApplyBatchNotice] = useState<string | null>(null);

  const smoothedBoundsRef = useRef<DocumentBoundsResult | null>(null);
  const stableLockTicksRef = useRef<number>(0);
  const lastAutoSnapRef = useRef<number>(0);

  // Smooth pinch/wheel/double-tap zoom on Review stage without zooming browser screen
  usePdfPinchZoom({
    rootRef: reviewRootRef,
    scrollRef: reviewScrollRef,
    contentRef: reviewContentRef,
    scale: reviewScale,
    setScale: setReviewScale,
    minScale: 1.0,
    maxScale: 3.5,
    dragPan: 'all',
    doubleTapZoom: true,
    defaultScale: 1.0,
    attachTrigger: step,
    onZoomGestureChange: (active, previewScale) => {
      setReviewZoomHud({ active, pct: Math.round(previewScale * 100) });
    },
  });

  // Prefer Doc Pro cleanly if user kept legacy default 'magic' or explicit choice
  const initialFilter: ScanFilter = defaultFilter || 'docPro';

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setTorchSupported(false);
    setTorchOn(false);
    setLiveBounds(null);
    smoothedBoundsRef.current = null;
    stableLockTicksRef.current = 0;
  };

  useEffect(() => {
    return () => {
      stopCamera();
      if (fullResTimerRef.current) clearTimeout(fullResTimerRef.current);
      if (previewRafRef.current) cancelAnimationFrame(previewRafRef.current);
    };
  }, []);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const startCamera = async (overrideFacing?: 'environment' | 'user') => {
    setCameraError(null);
    const targetFacing = overrideFacing ?? facingMode;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    try {
      let stream: MediaStream;
      try {
        // Request highest available 4K / UHD camera stream first
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 3840 },
            height: { ideal: 2160 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
      }
      streamRef.current = stream;
      const track = stream.getVideoTracks()?.[0];
      const caps = track?.getCapabilities?.() as { torch?: boolean; focusMode?: string[] } | undefined;
      setTorchSupported(Boolean(caps?.torch));
      setTorchOn(false);
      // Request continuous autofocus where supported so live stream frames stay razor-sharp
      if (track && caps?.focusMode?.includes('continuous')) {
        void track
          .applyConstraints({
            advanced: [{ focusMode: 'continuous' } as unknown as MediaTrackConstraintSet],
          })
          .catch(() => {});
      }
      setCameraActive(true);
      setStep('capture');
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 40);
    } catch {
      setCameraError(
        language === 'bn'
          ? 'লাইভ ক্যামেরা চালু করা যায়নি বা অনুমতি দেওয়া হয়নি। "গ্যালারি থেকে নিন" ব্যবহার করুন।'
          : 'Live camera unavailable or permission denied. Use "Choose Photo" to scan from camera/gallery.'
      );
    }
  };

  const buildPageItemFromWarped = (
    rawCanvas: HTMLCanvasElement,
    warped: HTMLCanvasElement,
    corners: [Point2D, Point2D, Point2D, Point2D],
    sideLocked: { top: boolean; right: boolean; bottom: boolean; left: boolean },
    tier: ScanResolutionTier,
    deferFullRes = false,
    deferFullResWarp = false
  ): ScannedPageItem => {
    const chosenFilter = initialFilter;
    const shadowClean = getDefaultShadowForFilter(chosenFilter);
    const sharpenLevel: SharpenLevel = 'normal';
    const previewCanvas = createScanPreviewCanvas(warped, 1280);
    const rawPreviewCanvas = createScanPreviewCanvas(rawCanvas, 1280);
    const enhanceTarget = deferFullRes ? previewCanvas : warped;
    const processedUrl = applyScanEnhancement(enhanceTarget, {
      filter: chosenFilter,
      brightness: 0,
      contrast: 8,
      shadowClean,
      sharpen: true,
      sharpenLevel,
      rotation: 0,
      skewDeg: 0,
      jpegQuality: deferFullRes ? 0.9 : tier === 'ultra' ? 0.96 : 0.94,
    });
    return {
      id: `scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      rawCanvas,
      rawPreviewUrl: rawPreviewCanvas.toDataURL('image/jpeg', 0.88),
      warpedCanvas: warped,
      previewCanvas,
      warpedOriginalUrl: '',
      corners,
      sideLocked,
      filter: chosenFilter,
      brightness: 0,
      contrast: 8,
      shadowClean,
      sharpen: true,
      sharpenLevel,
      rotation: 0,
      skewDeg: 0,
      processedUrl,
      needsFullResSync: deferFullRes,
      needsFullResWarp: deferFullResWarp,
    };
  };

  const ingestSourceCanvas = (
    rawCanvas: HTMLCanvasElement,
    options?: {
      stayInCamera?: boolean;
      overrideSensitivity?: EdgeSensitivity;
      hintBounds?: DocumentBoundsResult | null;
      tier?: ScanResolutionTier;
    }
  ) => {
    const sens = options?.overrideSensitivity ?? edgeSensitivity;
    const tier = options?.tier ?? resolutionTier;
    const targetMaxDim = getResolutionMaxDim(tier);
    const detected = autoCropDefault
      ? options?.hintBounds && options.hintBounds.confidence >= 0.52
        ? options.hintBounds
        : detectDocumentBoundsWithConfidence(rawCanvas, sens)
      : {
          corners: [
            { x: 0.02, y: 0.02 },
            { x: 0.98, y: 0.02 },
            { x: 0.98, y: 0.98 },
            { x: 0.02, y: 0.98 },
          ] as [Point2D, Point2D, Point2D, Point2D],
          confidence: 1,
          sideLocked: { top: true, right: true, bottom: true, left: true },
        };

    const nativeMax = Math.max(rawCanvas.width, rawCanvas.height);

    // Guided 2-sided ID Card Mode -> capture Front, then Back -> combine cleanly on 1 A4 sheet
    if (scanMode === 'idCard' && retakeTargetIdx === null) {
      const warped = perspectiveWarpCanvas(rawCanvas, detected.corners, {
        maxDim: Math.min(2000, targetMaxDim),
        allowUpscale: tier === 'ultra' && nativeMax < 1200,
        bicubic: true,
      });
      const currentFront = idFrontRef.current;
      if (!currentFront) {
        setIdFrontState({
          canvas: warped,
          thumbUrl: warped.toDataURL('image/jpeg', 0.86),
        });
        emitAppToast({
          message: t.scanner.idBackPrompt,
          variant: 'success',
        });
        return;
      }
      const mergedSheet = composeIdCardSheetCanvas(currentFront.canvas, warped, targetMaxDim);
      setIdFrontState(null);
      const sheetItem = buildPageItemFromWarped(
        mergedSheet,
        mergedSheet,
        [
          { x: 0.01, y: 0.01 },
          { x: 0.99, y: 0.01 },
          { x: 0.99, y: 0.99 },
          { x: 0.01, y: 0.99 },
        ],
        { top: true, right: true, bottom: true, left: true },
        tier
      );
      setPages((prev) => {
        const next = [...prev, sheetItem];
        setActiveIdx(next.length - 1);
        return next;
      });
      if (!options?.stayInCamera) {
        stopCamera();
        setStep('review');
      }
      return;
    }

    // Book Spread 2-page Auto Split
    if (scanMode === 'book' && retakeTargetIdx === null) {
      const warped = perspectiveWarpCanvas(rawCanvas, detected.corners, {
        maxDim: targetMaxDim,
        allowUpscale: tier === 'ultra' && nativeMax < 1400,
        bicubic: false,
      });
      const { leftCanvas, rightCanvas } = splitBookSpreadCanvas(warped);
      const fullCorners: [Point2D, Point2D, Point2D, Point2D] = [
        { x: 0.01, y: 0.01 },
        { x: 0.99, y: 0.01 },
        { x: 0.99, y: 0.99 },
        { x: 0.01, y: 0.99 },
      ];
      const allLocked = { top: true, right: true, bottom: true, left: true };
      const leftItem = buildPageItemFromWarped(leftCanvas, leftCanvas, fullCorners, allLocked, tier, true);
      const rightItem = buildPageItemFromWarped(rightCanvas, rightCanvas, fullCorners, allLocked, tier, true);
      setPages((prev) => {
        const next = [...prev, leftItem, rightItem];
        setActiveIdx(next.length - 2);
        return next;
      });
      if (!options?.stayInCamera) {
        stopCamera();
        setStep('review');
      }
      return;
    }

    // Single-shot mode opens Crop immediately: skip heavy warp/enhancement until user applies crop (<25ms transition)
    if (!options?.stayInCamera) {
      const rawPreviewCanvas = createScanPreviewCanvas(rawCanvas, 1280);
      const chosenFilter = initialFilter;
      const deferredItem: ScannedPageItem = {
        id: `scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        rawCanvas,
        rawPreviewUrl: rawPreviewCanvas.toDataURL('image/jpeg', 0.88),
        warpedCanvas: rawPreviewCanvas,
        previewCanvas: rawPreviewCanvas,
        warpedOriginalUrl: '',
        corners: detected.corners,
        sideLocked: detected.sideLocked,
        filter: chosenFilter,
        brightness: 0,
        contrast: 8,
        shadowClean: getDefaultShadowForFilter(chosenFilter),
        sharpen: true,
        sharpenLevel: 'normal',
        rotation: 0,
        skewDeg: 0,
        processedUrl: rawPreviewCanvas.toDataURL('image/jpeg', 0.86),
        needsFullResSync: true,
        needsFullResWarp: true,
      };
      if (retakeTargetIdx !== null) {
        const replaceAt = Math.max(0, Math.min(pages.length - 1, retakeTargetIdx));
        setRetakeTargetIdx(null);
        setPages((prev) => prev.map((p, i) => (i === replaceAt ? deferredItem : p)));
        setActiveIdx(replaceAt);
        stopCamera();
        setStep('crop');
        return;
      }
      setPages((prev) => {
        const next = [...prev, deferredItem];
        setActiveIdx(next.length - 1);
        return next;
      });
      setStep('crop');
      return;
    }

    // Continuous/batch mode: snap ultra-fast preview warp (~18ms), promote to full bicubic 300 DPI automatically in Review
    const fastWarped = perspectiveWarpCanvas(rawCanvas, detected.corners, {
      maxDim: 960,
      allowUpscale: false,
      bicubic: false,
    });
    const newItem = buildPageItemFromWarped(
      rawCanvas,
      fastWarped,
      detected.corners,
      detected.sideLocked,
      tier,
      true,
      true
    );

    setPages((prev) => {
      const next = [...prev, newItem];
      setActiveIdx(next.length - 1);
      return next;
    });
  };

  const captureFromVideo = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || capturing) return;
    setCapturing(true);
    const lockedHint = smoothedBoundsRef.current;
    // Preserve full optical camera detail (up to 3840px) so cropped sheets retain maximum DPI
    const rawCap = Math.max(3840, getResolutionMaxDim(resolutionTier));

    try {
      let c: HTMLCanvasElement | null = null;

      // Instant zero-lag UHD stream capture when video feed already delivers HD/4K (>=960px);
      // avoids multi-second hardware takePhoto() autofocus/flash shutter pauses.
      if (video.videoWidth < 960) {
        const track = streamRef.current?.getVideoTracks()?.[0];
        const ImageCaptureCtor = (
          window as unknown as {
            ImageCapture?: new (track: MediaStreamTrack) => {
              takePhoto?: () => Promise<Blob>;
            };
          }
        ).ImageCapture;

        if (track && ImageCaptureCtor) {
          try {
            const ic = new ImageCaptureCtor(track);
            if (typeof ic.takePhoto === 'function') {
              const blob = await Promise.race<Blob | null>([
                ic.takePhoto(),
                new Promise<null>((resolve) => setTimeout(() => resolve(null), 700)),
              ]);
              if (blob) {
                const bitmap =
                  typeof createImageBitmap === 'function' ? await createImageBitmap(blob) : null;
                if (bitmap) {
                  let cw = bitmap.width;
                  let ch = bitmap.height;
                  if (cw > rawCap || ch > rawCap) {
                    const s = rawCap / Math.max(cw, ch);
                    cw = Math.round(cw * s);
                    ch = Math.round(ch * s);
                  }
                  c = document.createElement('canvas');
                  c.width = cw;
                  c.height = ch;
                  const bCtx = c.getContext('2d');
                  if (bCtx) {
                    bCtx.drawImage(bitmap, 0, 0, cw, ch);
                  } else {
                    c = null;
                  }
                  bitmap.close?.();
                }
              }
            }
          } catch {
            c = null;
          }
        }
      }

      if (!c) {
        c = document.createElement('canvas');
        let cw = video.videoWidth;
        let ch = video.videoHeight;
        if (cw > rawCap || ch > rawCap) {
          const s = rawCap / Math.max(cw, ch);
          cw = Math.round(cw * s);
          ch = Math.round(ch * s);
        }
        c.width = cw;
        c.height = ch;
        const vCtx = c.getContext('2d');
        if (!vCtx) {
          c.width = 0;
          c.height = 0;
          return;
        }
        vCtx.drawImage(video, 0, 0, cw, ch);
      }

      setCaptureFlash(true);
      setTimeout(() => setCaptureFlash(false), 120);
      stableLockTicksRef.current = 0;

      const capturedCanvas = c;
      if (continuousMode) {
        ingestSourceCanvas(capturedCanvas, { stayInCamera: true, hintBounds: lockedHint });
      } else {
        stopCamera();
        ingestSourceCanvas(capturedCanvas, { stayInCamera: false, hintBounds: lockedHint });
      }
    } finally {
      setCapturing(false);
    }
  };

  const captureFromVideoRef = useRef(captureFromVideo);
  captureFromVideoRef.current = captureFromVideo;

  // Real-time 4-side & 4-corner live camera sensor loop with EMA smoothing & Auto-Capture
  useEffect(() => {
    if (!cameraActive || step !== 'capture') return;
    const id = setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || video.videoHeight === 0) return;
      if (!probeCanvasRef.current) {
        probeCanvasRef.current = document.createElement('canvas');
      }
      const probe = probeCanvasRef.current;
      const pw = 240;
      const ph = Math.max(135, Math.round((video.videoHeight / video.videoWidth) * pw));
      if (probe.width !== pw || probe.height !== ph) {
        probe.width = pw;
        probe.height = ph;
      }
      const pctx = probe.getContext('2d');
      if (!pctx) return;
      pctx.drawImage(video, 0, 0, pw, ph);
      const raw = detectDocumentBoundsWithConfidence(probe, edgeSensitivity);

      const prev = smoothedBoundsRef.current;
      let nextBounds = raw;
      if (prev && raw.confidence >= 0.45 && prev.confidence >= 0.45) {
        const maxJump = Math.max(
          ...raw.corners.map((c, idx) =>
            Math.hypot(c.x - prev.corners[idx].x, c.y - prev.corners[idx].y)
          )
        );
        if (maxJump < 0.16) {
          const alpha = 0.42;
          nextBounds = {
            ...raw,
            corners: raw.corners.map((c, idx) => ({
              x: prev.corners[idx].x + (c.x - prev.corners[idx].x) * alpha,
              y: prev.corners[idx].y + (c.y - prev.corners[idx].y) * alpha,
            })) as [Point2D, Point2D, Point2D, Point2D],
          };
        }
      }
      smoothedBoundsRef.current = nextBounds;
      setLiveBounds(nextBounds);

      const lockedCount =
        (nextBounds.sideLocked.top ? 1 : 0) +
        (nextBounds.sideLocked.right ? 1 : 0) +
        (nextBounds.sideLocked.bottom ? 1 : 0) +
        (nextBounds.sideLocked.left ? 1 : 0);

      if (autoCapture && lockedCount === 4 && nextBounds.confidence >= 0.62) {
        stableLockTicksRef.current += 1;
        const now = Date.now();
        if (stableLockTicksRef.current >= 4 && now - lastAutoSnapRef.current > 2200) {
          lastAutoSnapRef.current = now;
          void captureFromVideoRef.current();
        }
      } else {
        stableLockTicksRef.current = 0;
      }
    }, 220);
    return () => clearInterval(id);
  }, [cameraActive, step, edgeSensitivity, autoCapture, continuousMode, resolutionTier]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    const isMultiBatch = files.length > 1;
    const maxDim = Math.max(3508, getResolutionMaxDim(resolutionTier));

    for (let idx = 0; idx < files.length; idx++) {
      const file = files[idx];
      try {
        let srcDrawable: CanvasImageSource;
        let natW: number;
        let natH: number;
        let cleanup: (() => void) | null = null;

        if (typeof createImageBitmap === 'function') {
          const bitmap = await createImageBitmap(file);
          srcDrawable = bitmap;
          natW = bitmap.width;
          natH = bitmap.height;
          cleanup = () => bitmap.close?.();
        } else {
          const blobUrl = URL.createObjectURL(file);
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error('Failed to decode image'));
            image.src = blobUrl;
          }).finally(() => URL.revokeObjectURL(blobUrl));
          srcDrawable = img;
          natW = img.naturalWidth || 1600;
          natH = img.naturalHeight || 2200;
        }

        let w = natW;
        let h = natH;
        if (w > maxDim || h > maxDim) {
          const s = maxDim / Math.max(w, h);
          w = Math.round(w * s);
          h = Math.round(h * s);
        }
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) {
          c.width = 0;
          c.height = 0;
          cleanup?.();
          continue;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(srcDrawable, 0, 0, w, h);
        cleanup?.();
        ingestSourceCanvas(c, { stayInCamera: isMultiBatch });
      } catch {
        // Skip unreadable image file without blocking batch
      }
    }

    if (isMultiBatch) {
      setStep('review');
    }
  };

  const activePage = pages[activeIdx];

  const renderPageFullResUrl = (p: ScannedPageItem, tier: ScanResolutionTier): string =>
    applyScanEnhancement(p.warpedCanvas, {
      filter: p.filter,
      brightness: p.brightness,
      contrast: p.contrast,
      shadowClean: p.shadowClean,
      sharpen: p.sharpenLevel !== 'off',
      sharpenLevel: p.sharpenLevel,
      rotation: p.rotation,
      skewDeg: p.skewDeg,
      jpegQuality: tier === 'ultra' ? 0.96 : 0.94,
    });

  const renderPageFullResUrlAsync = (
    p: ScannedPageItem,
    tier: ScanResolutionTier
  ): Promise<string> =>
    enhanceCanvasAsync(p.warpedCanvas, {
      filter: p.filter,
      brightness: p.brightness,
      contrast: p.contrast,
      shadowClean: p.shadowClean,
      sharpen: p.sharpenLevel !== 'off',
      sharpenLevel: p.sharpenLevel,
      rotation: p.rotation,
      skewDeg: p.skewDeg,
      jpegQuality: tier === 'ultra' ? 0.96 : 0.94,
    });

  const ensureFullResPages = async (): Promise<ScannedPageItem[]> => {
    if (fullResTimerRef.current) {
      clearTimeout(fullResTimerRef.current);
      fullResTimerRef.current = null;
    }
    const current = pagesRef.current;
    const dirtyCount = current.filter((p) => p.needsFullResSync || p.needsFullResWarp).length;
    if (dirtyCount === 0) return current;
    const targetMaxDim = getResolutionMaxDim(resolutionTier);
    setProcessingBusy(
      language === 'bn'
        ? `হাই-রেজোলিউশন প্রসেসিং হচ্ছে (${dirtyCount} পৃষ্ঠা)...`
        : `Refining ${dirtyCount} page${dirtyCount > 1 ? 's' : ''} in background...`
    );
    try {
      const updatedList: ScannedPageItem[] = [];
      let done = 0;
      for (let i = 0; i < current.length; i++) {
        let p = current[i];
        if (!p.needsFullResSync && !p.needsFullResWarp) {
          updatedList.push(p);
          continue;
        }
        done += 1;
        if (dirtyCount > 1) {
          setProcessingBusy(
            language === 'bn'
              ? `উন্নত স্ক্যান প্রস্তুত হচ্ছে (${done}/${dirtyCount})...`
              : `Enhancing HD page ${done}/${dirtyCount}...`
          );
        }
        if (p.needsFullResWarp) {
          const nativeMax = Math.max(p.rawCanvas.width, p.rawCanvas.height);
          const warped = await warpCanvasAsync(p.rawCanvas, p.corners, {
            maxDim: targetMaxDim,
            allowUpscale: resolutionTier === 'ultra' && nativeMax < 1400,
            bicubic: true,
          });
          p = {
            ...p,
            warpedCanvas: warped,
            previewCanvas: createScanPreviewCanvas(warped, 1280),
            warpedOriginalUrl: '',
            needsFullResWarp: false,
          };
        }
        const processedUrl = await renderPageFullResUrlAsync(p, resolutionTier);
        updatedList.push({
          ...p,
          processedUrl,
          needsFullResSync: false,
          needsFullResWarp: false,
        });
      }
      pagesRef.current = updatedList;
      setPages(updatedList);
      return updatedList;
    } finally {
      setProcessingBusy(null);
    }
  };

  // Automatically upgrade any fast-captured preview pages to full 300 DPI bicubic studio output upon entering Review
  useEffect(() => {
    if (step !== 'review') return;
    if (!pagesRef.current.some((p) => p.needsFullResSync || p.needsFullResWarp)) return;
    const id = setTimeout(() => {
      void ensureFullResPages();
    }, 65);
    return () => clearTimeout(id);
  }, [step, pages.length]);

  const reprocessActivePage = (
    patch: Partial<ScannedPageItem>,
    overrideTier?: ScanResolutionTier,
    fastInteractive = false
  ) => {
    const targetIdx = activeIdx;
    const currentPage = pagesRef.current[targetIdx];
    if (!currentPage) return;
    const tier = overrideTier ?? resolutionTier;
    const updated: ScannedPageItem = { ...currentPage, ...patch };
    if (patch.filter && patch.shadowClean === undefined) {
      updated.shadowClean = getDefaultShadowForFilter(patch.filter);
    }
    if (patch.sharpenLevel !== undefined) {
      updated.sharpen = patch.sharpenLevel !== 'off';
    }
    const mustWarpFull =
      patch.corners !== undefined ||
      overrideTier !== undefined ||
      (!fastInteractive && updated.needsFullResWarp);
    if (mustWarpFull) {
      const nativeMax = Math.max(updated.rawCanvas.width, updated.rawCanvas.height);
      const warped = perspectiveWarpCanvas(updated.rawCanvas, updated.corners, {
        maxDim: fastInteractive ? 960 : getResolutionMaxDim(tier),
        allowUpscale: !fastInteractive && tier === 'ultra' && nativeMax < 1400,
        bicubic: !fastInteractive,
      });
      updated.warpedCanvas = warped;
      updated.previewCanvas = createScanPreviewCanvas(warped, 1280);
      updated.warpedOriginalUrl = '';
      updated.needsFullResWarp = fastInteractive ? true : false;
    } else if (patch.rotation !== undefined && compareOriginal) {
      updated.warpedOriginalUrl = renderRotatedPreviewUrl(updated.previewCanvas, updated.rotation);
    }

    if (fastInteractive) {
      // Stage 1: Instant (<12ms) preview update for silky slider responsiveness
      updated.processedUrl = applyScanEnhancement(updated.previewCanvas, {
        filter: updated.filter,
        brightness: updated.brightness,
        contrast: updated.contrast,
        shadowClean: updated.shadowClean,
        sharpen: updated.sharpenLevel !== 'off',
        sharpenLevel: updated.sharpenLevel,
        rotation: updated.rotation,
        skewDeg: updated.skewDeg,
        jpegQuality: 0.9,
      });
      updated.needsFullResSync = true;

      if (previewRafRef.current) cancelAnimationFrame(previewRafRef.current);
      const pageId = updated.id;
      previewRafRef.current = requestAnimationFrame(() => {
        previewRafRef.current = null;
        setPages((prev) => prev.map((p) => (p.id === pageId ? updated : p)));
      });

      // Stage 2: Commit crisp full-res render asynchronously via Web Worker once user pauses dragging
      if (fullResTimerRef.current) clearTimeout(fullResTimerRef.current);
      fullResTimerRef.current = setTimeout(() => {
        fullResTimerRef.current = null;
        void (async () => {
          const latest = pagesRef.current.find((p) => p.id === pageId);
          if (!latest || (!latest.needsFullResSync && !latest.needsFullResWarp)) return;
          let ready = latest;
          if (ready.needsFullResWarp) {
            const nativeMax = Math.max(ready.rawCanvas.width, ready.rawCanvas.height);
            const warped = await warpCanvasAsync(ready.rawCanvas, ready.corners, {
              maxDim: getResolutionMaxDim(tier),
              allowUpscale: tier === 'ultra' && nativeMax < 1400,
              bicubic: true,
            });
            ready = {
              ...ready,
              warpedCanvas: warped,
              previewCanvas: createScanPreviewCanvas(warped, 1280),
              warpedOriginalUrl: '',
              needsFullResWarp: false,
            };
          }
          const fullUrl = await renderPageFullResUrlAsync(ready, tier);
          setPages((prev) =>
            prev.map((p) =>
              p.id === pageId
                ? { ...ready, processedUrl: fullUrl, needsFullResSync: false, needsFullResWarp: false }
                : p
            )
          );
        })();
      }, 180);
      return;
    }

    if (fullResTimerRef.current) {
      clearTimeout(fullResTimerRef.current);
      fullResTimerRef.current = null;
    }
    updated.processedUrl = renderPageFullResUrl(updated, tier);
    updated.needsFullResSync = false;
    updated.needsFullResWarp = false;
    setPages((prev) => prev.map((p, i) => (i === targetIdx ? updated : p)));
  };

  const handleResolutionTierChange = async (nextTier: ScanResolutionTier) => {
    setResolutionTier(nextTier);
    const snapshot = pagesRef.current;
    if (snapshot.length === 0) return;
    const maxDim = getResolutionMaxDim(nextTier);
    setProcessingBusy(
      language === 'bn'
        ? `রেজোলিউশন আপডেট হচ্ছে (${snapshot.length} পৃষ্ঠা)...`
        : `Updating ${snapshot.length} page${snapshot.length > 1 ? 's' : ''} to ${nextTier.toUpperCase()}...`
    );
    try {
      const rebuilt: ScannedPageItem[] = [];
      for (let i = 0; i < snapshot.length; i++) {
        const p = snapshot[i];
        const nativeMax = Math.max(p.rawCanvas.width, p.rawCanvas.height);
        const warped = await warpCanvasAsync(p.rawCanvas, p.corners, {
          maxDim,
          allowUpscale: nextTier === 'ultra' && nativeMax < 1400,
          bicubic: true,
        });
        const nextItem: ScannedPageItem = {
          ...p,
          warpedCanvas: warped,
          previewCanvas: createScanPreviewCanvas(warped, 1280),
          warpedOriginalUrl: '',
          needsFullResSync: false,
          needsFullResWarp: false,
        };
        nextItem.processedUrl = await renderPageFullResUrlAsync(nextItem, nextTier);
        rebuilt.push(nextItem);
      }
      setPages(rebuilt);
    } finally {
      setProcessingBusy(null);
    }
  };

  const applyEnhancementsToAll = async () => {
    if (!activePage || pagesRef.current.length <= 1) return;
    const { filter, brightness, contrast, shadowClean, sharpen, sharpenLevel } = activePage;
    const snapshot = pagesRef.current;
    setProcessingBusy(
      language === 'bn'
        ? `সব পৃষ্ঠায় ফিল্টার প্রয়োগ হচ্ছে (0/${snapshot.length})...`
        : `Applying filter across ${snapshot.length} pages...`
    );
    try {
      const rebuilt: ScannedPageItem[] = [];
      for (let i = 0; i < snapshot.length; i++) {
        setProcessingBusy(
          language === 'bn'
            ? `সব পৃষ্ঠায় ফিল্টার প্রয়োগ হচ্ছে (${i + 1}/${snapshot.length})...`
            : `Applying filter (${i + 1}/${snapshot.length})...`
        );
        const p = snapshot[i];
        const nextItem: ScannedPageItem = {
          ...p,
          filter,
          brightness,
          contrast,
          shadowClean,
          sharpen,
          sharpenLevel,
          needsFullResSync: false,
        };
        nextItem.processedUrl = await renderPageFullResUrlAsync(nextItem, resolutionTier);
        rebuilt.push(nextItem);
      }
      setPages(rebuilt);
      setApplyBatchNotice(t.scanner.applyToAllDone);
      setTimeout(() => setApplyBatchNotice(null), 2400);
    } finally {
      setProcessingBusy(null);
    }
  };

  const handleDewarpActiveBook = async () => {
    if (!activePage || processingBusy) return;
    const targetIdx = activeIdx;
    const pageSnapshot = activePage;
    setProcessingBusy(
      language === 'bn' ? 'বইয়ের বাঁকা পৃষ্ঠা সোজা করা হচ্ছে...' : 'Flattening book page curve...'
    );
    try {
      const dewarped = await dewarpBookCanvasAsync(pageSnapshot.warpedCanvas);
      const nextPreview = createScanPreviewCanvas(dewarped, 1280);
      const nextItem: ScannedPageItem = {
        ...pageSnapshot,
        warpedCanvas: dewarped,
        previewCanvas: nextPreview,
        warpedOriginalUrl: '',
        needsFullResSync: false,
        needsFullResWarp: false,
      };
      nextItem.processedUrl = await renderPageFullResUrlAsync(nextItem, resolutionTier);
      setPages((prev) => prev.map((p, i) => (i === targetIdx ? nextItem : p)));
      emitAppToast({
        message:
          language === 'bn'
            ? 'বইয়ের বাঁকা অংশ ও মাঝের ছায়া সোজা করা হয়েছে।'
            : 'Book curve straightened & spine shadow cleaned.',
        variant: 'success',
      });
    } finally {
      setProcessingBusy(null);
    }
  };

  const handleSplitActiveSpread = () => {
    if (!activePage) return;
    const { leftCanvas, rightCanvas } = splitBookSpreadCanvas(activePage.warpedCanvas);
    const fullCorners: [Point2D, Point2D, Point2D, Point2D] = [
      { x: 0.01, y: 0.01 },
      { x: 0.99, y: 0.01 },
      { x: 0.99, y: 0.99 },
      { x: 0.01, y: 0.99 },
    ];
    const allLocked = { top: true, right: true, bottom: true, left: true };
    const leftItem = buildPageItemFromWarped(leftCanvas, leftCanvas, fullCorners, allLocked, resolutionTier);
    const rightItem = buildPageItemFromWarped(rightCanvas, rightCanvas, fullCorners, allLocked, resolutionTier);
    setPages((prev) => [
      ...prev.slice(0, activeIdx),
      leftItem,
      rightItem,
      ...prev.slice(activeIdx + 1),
    ]);
    emitAppToast({
      message: language === 'bn' ? '২টি পৃথক পৃষ্ঠায় ভাগ হয়েছে।' : 'Split into 2 separate pages.',
      variant: 'success',
    });
  };

  // Render live zoomed magnifier loupe while dragging crop handles
  useEffect(() => {
    if (!loupeFocus || !activePage || !loupeCanvasRef.current) return;
    const lc = loupeCanvasRef.current;
    const lctx = lc.getContext('2d');
    if (!lctx) return;
    const size = 104;
    lc.width = size;
    lc.height = size;
    const src = activePage.rawCanvas;
    const cx = loupeFocus.x * src.width;
    const cy = loupeFocus.y * src.height;
    const sampleRadius = Math.max(48, Math.round(Math.min(src.width, src.height) * 0.08));

    lctx.fillStyle = '#0F172A';
    lctx.fillRect(0, 0, size, size);
    lctx.drawImage(
      src,
      cx - sampleRadius,
      cy - sampleRadius,
      sampleRadius * 2,
      sampleRadius * 2,
      0,
      0,
      size,
      size
    );
    // Crosshair reticle
    lctx.strokeStyle = '#06B6D4';
    lctx.lineWidth = 1.5;
    lctx.beginPath();
    lctx.moveTo(size / 2, 10);
    lctx.lineTo(size / 2, size - 10);
    lctx.moveTo(10, size / 2);
    lctx.lineTo(size - 10, size / 2);
    lctx.stroke();
    lctx.beginPath();
    lctx.arc(size / 2, size / 2, 4, 0, Math.PI * 2);
    lctx.stroke();
  }, [loupeFocus, activePage]);

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragTarget || !cropBoxRef.current || !activePage) return;
    const rect = cropBoxRef.current.getBoundingClientRect();
    const nx = Math.max(0.01, Math.min(0.99, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.01, Math.min(0.99, (e.clientY - rect.top) / rect.height));

    if (dragTarget.type === 'corner') {
      const nextCorners = [...activePage.corners] as [Point2D, Point2D, Point2D, Point2D];
      nextCorners[dragTarget.index] = { x: nx, y: ny };
      setLoupeFocus({ x: nx, y: ny });
      setPages((prev) =>
        prev.map((p, i) => (i === activeIdx ? { ...p, corners: nextCorners } : p))
      );
      return;
    }

    const dx = nx - dragTarget.startX;
    const dy = ny - dragTarget.startY;
    const base = dragTarget.origCorners.map((pt) => ({ ...pt })) as [
      Point2D,
      Point2D,
      Point2D,
      Point2D
    ];
    const clamp = (v: number) => Math.max(0.01, Math.min(0.99, v));

    if (dragTarget.edge === 'top') {
      base[0].y = clamp(base[0].y + dy);
      base[1].y = clamp(base[1].y + dy);
      setLoupeFocus({
        x: (base[0].x + base[1].x) / 2,
        y: (base[0].y + base[1].y) / 2,
      });
    } else if (dragTarget.edge === 'bottom') {
      base[2].y = clamp(base[2].y + dy);
      base[3].y = clamp(base[3].y + dy);
      setLoupeFocus({
        x: (base[2].x + base[3].x) / 2,
        y: (base[2].y + base[3].y) / 2,
      });
    } else if (dragTarget.edge === 'left') {
      base[0].x = clamp(base[0].x + dx);
      base[3].x = clamp(base[3].x + dx);
      setLoupeFocus({
        x: (base[0].x + base[3].x) / 2,
        y: (base[0].y + base[3].y) / 2,
      });
    } else if (dragTarget.edge === 'right') {
      base[1].x = clamp(base[1].x + dx);
      base[2].x = clamp(base[2].x + dx);
      setLoupeFocus({
        x: (base[1].x + base[2].x) / 2,
        y: (base[1].y + base[2].y) / 2,
      });
    }
    setPages((prev) =>
      prev.map((p, i) => (i === activeIdx ? { ...p, corners: base } : p))
    );
  };

  const runAutoDetectOnActive = (sens: EdgeSensitivity = edgeSensitivity) => {
    if (!activePage) return;
    const res = detectDocumentBoundsWithConfidence(activePage.rawCanvas, sens);
    setPages((prev) =>
      prev.map((p, i) =>
        i === activeIdx
          ? { ...p, corners: res.corners, sideLocked: res.sideLocked }
          : p
      )
    );
  };

  const resetFullFrameOnActive = () => {
    if (!activePage) return;
    setPages((prev) =>
      prev.map((p, i) =>
        i === activeIdx
          ? {
              ...p,
              corners: [
                { x: 0.01, y: 0.01 },
                { x: 0.99, y: 0.01 },
                { x: 0.99, y: 0.99 },
                { x: 0.01, y: 0.99 },
              ],
              sideLocked: { top: true, right: true, bottom: true, left: true },
            }
          : p
      )
    );
  };

  const applyCropAndProceed = () => {
    if (!activePage) return;
    reprocessActivePage({ corners: activePage.corners }, undefined, true);
    setStep('review');
  };

  const compileOptions: ScanCompileOptions = useMemo(
    () => ({
      paperSize,
      margin: marginSize,
      orientation,
      addPageNumbers: paperSize !== 'fit' && addPageNumbers,
      title: docTitle.trim() || `Document_${new Date().toISOString().slice(0, 10)}`,
      watermarkText: watermarkText.trim() || undefined,
      watermarkOpacity: 0.16,
      compression: pdfCompression,
    }),
    [paperSize, marginSize, orientation, addPageNumbers, docTitle, watermarkText, pdfCompression]
  );

  const buildSanitizedPdfName = (suffix = '') => {
    const base = (docTitle.trim() || `Document_${new Date().toISOString().slice(0, 10)}`)
      .replace(/\.pdf$/i, '')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
    return `${base}${suffix}.pdf`;
  };

  const persistPdfDocument = async (
    pdfBytes: ArrayBuffer,
    filename: string,
    note: string,
    nextAction: ScannerNextAction
  ) => {
    const thumb = await renderPageThumbnail(pdfBytes, 1, 220).catch(
      () => pages[0].processedUrl
    );
    const now = Date.now();
    const newDoc: DocumentRecord = {
      id: `doc_scan_${now}`,
      name: filename,
      origin: 'scanned',
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
      sizeBytes: pdfBytes.byteLength,
      pageCount: pages.length,
      isStarred: false,
      isShared: false,
      isTrashed: false,
      folderId: null,
      thumbnailDataUrl: thumb,
      pdfBytes: cloneBuffer(pdfBytes),
      versions: [
        {
          id: `ver_${now}`,
          timestamp: now,
          note,
          sizeBytes: pdfBytes.byteLength,
          pdfBytes: cloneBuffer(pdfBytes),
        },
      ],
    };
    await onSaveScannedPdf(newDoc, nextAction);
  };

  const handleSaveStandardPdf = async (nextAction: ScannerNextAction) => {
    if (pagesRef.current.length === 0 || saving) return;
    setSaving(true);
    try {
      const readyPages = await ensureFullResPages();
      const pdfBytes = await compileScannedPagesToPdf(
        readyPages.map((p) => p.processedUrl),
        compileOptions
      );
      await persistPdfDocument(
        pdfBytes,
        buildSanitizedPdfName(),
        `Scanned ${readyPages.length} page(s) · ${paperSize.toUpperCase()}`,
        nextAction
      );
    } catch (err) {
      emitAppToast({
        message:
          err instanceof Error
            ? err.message
            : language === 'bn'
            ? 'স্ক্যান করা পিডিএফ সেভ করা যায়নি।'
            : 'Could not save scanned PDF.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSearchablePdf = async () => {
    if (pagesRef.current.length === 0 || saving) return;
    setSaving(true);
    setOcrProgress({ page: 1, total: pagesRef.current.length, pct: 0 });
    try {
      const readyPages = await ensureFullResPages();
      const detailed = await runOnDeviceOcrDetailedBatch(
        readyPages.map((p) => p.processedUrl),
        ocrLang,
        {
          preprocess: true,
          onPageProgress: (pageIdx, pct) => {
            setOcrProgress({ page: pageIdx + 1, total: readyPages.length, pct });
          },
        }
      );
      const pdfBytes = await createSearchablePdfFromOcr(
        readyPages.map((p, i) => {
          const item = detailed[i];
          return {
            imageDataUrl: p.processedUrl,
            ocrText: item?.text || '',
            boxes: item?.boxes.map((b) => ({
              text: b.text,
              xNorm: Math.max(0, Math.min(1, b.x / Math.max(1, b.pageWidth))),
              yNorm: Math.max(0, Math.min(1, b.y / Math.max(1, b.pageHeight))),
              wNorm: Math.max(0.002, Math.min(1, b.width / Math.max(1, b.pageWidth))),
              hNorm: Math.max(0.002, Math.min(1, b.height / Math.max(1, b.pageHeight))),
            })),
          };
        }),
        compileOptions
      );
      await persistPdfDocument(
        pdfBytes,
        buildSanitizedPdfName('_Searchable'),
        `Searchable OCR Scan (${readyPages.length} page${readyPages.length > 1 ? 's' : ''})`,
        'viewer'
      );
    } catch {
      emitAppToast({
        message:
          language === 'bn'
            ? 'সার্চেবল পিডিএফ তৈরি করা যায়নি। পুনরায় চেষ্টা করুন।'
            : 'Could not generate searchable PDF. Please retry.',
        variant: 'error',
      });
    } finally {
      setOcrProgress(null);
      setSaving(false);
    }
  };

  const handleConvertToWord = async () => {
    if (pagesRef.current.length === 0 || saving || !onOpenInWordCreator) return;
    setSaving(true);
    setOcrProgress({ page: 1, total: pagesRef.current.length, pct: 0 });
    try {
      const readyPages = await ensureFullResPages();
      const texts = await runOnDeviceOcrBatch(
        readyPages.map((p) => p.processedUrl),
        ocrLang,
        (pageIdx, pct) => {
          setOcrProgress({ page: pageIdx + 1, total: readyPages.length, pct });
        }
      );
      const heading = escapeHtml(docTitle.trim() || 'Scanned Document');
      const sections = texts.map((txt, idx) => {
        const paragraphs = txt
          .split(/\n\s*\n/)
          .map((block) => block.trim())
          .filter(Boolean)
          .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br/>')}</p>`)
          .join('');
        const body = paragraphs || '<p></p>';
        return readyPages.length > 1
          ? `<h2>${language === 'bn' ? `পৃষ্ঠা ${idx + 1}` : `Page ${idx + 1}`}</h2>${body}`
          : body;
      });
      const html = `<h1>${heading}</h1>${sections.join('')}`;
      stopCamera();
      onOpenInWordCreator(html);
    } catch {
      emitAppToast({
        message:
          language === 'bn'
            ? 'ওয়ার্ড ডকুমেন্ট তৈরি করা যায়নি।'
            : 'Could not extract document text for Word export.',
        variant: 'error',
      });
    } finally {
      setOcrProgress(null);
      setSaving(false);
    }
  };

  const handleDownloadActiveHdImage = async () => {
    if (!activePage) return;
    try {
      const readyPages = await ensureFullResPages();
      const target = readyPages[activeIdx] ?? activePage;
      // Generate lossless PNG at full bicubic warped resolution for maximum print/image quality
      const pngUrl = applyScanEnhancement(target.warpedCanvas, {
        filter: target.filter,
        brightness: target.brightness,
        contrast: target.contrast,
        shadowClean: target.shadowClean,
        sharpen: target.sharpenLevel !== 'off',
        sharpenLevel: target.sharpenLevel,
        rotation: target.rotation,
        skewDeg: target.skewDeg,
        outputFormat: 'png',
      });
      const base = (docTitle.trim() || 'Scanned_Page')
        .replace(/\.pdf$/i, '')
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
      const filename =
        readyPages.length > 1 ? `${base}_Page_${activeIdx + 1}.png` : `${base}.png`;
      await saveBufferToDeviceStorage(dataUrlToBuffer(pngUrl), filename, 'image/png');
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to export HD PNG.',
        variant: 'error',
      });
    }
  };

  const handleDownloadAllHdImages = async () => {
    if (pagesRef.current.length === 0 || saving) return;
    setSaving(true);
    try {
      const readyPages = await ensureFullResPages();
      const base = (docTitle.trim() || 'Scanned_Page')
        .replace(/\.pdf$/i, '')
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
      for (let i = 0; i < readyPages.length; i++) {
        const p = readyPages[i];
        const pngUrl = applyScanEnhancement(p.warpedCanvas, {
          filter: p.filter,
          brightness: p.brightness,
          contrast: p.contrast,
          shadowClean: p.shadowClean,
          sharpen: p.sharpenLevel !== 'off',
          sharpenLevel: p.sharpenLevel,
          rotation: p.rotation,
          skewDeg: p.skewDeg,
          outputFormat: 'png',
        });
        await saveBufferToDeviceStorage(
          dataUrlToBuffer(pngUrl),
          `${base}_Page_${i + 1}.png`,
          'image/png'
        );
      }
    } catch (err) {
      emitAppToast({
        message: err instanceof Error ? err.message : 'Failed to export HD PNG pages.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const sensOptions: Array<{ id: EdgeSensitivity; label: string }> = [
    { id: 'standard', label: language === 'bn' ? 'স্বাভাবিক' : 'Normal' },
    { id: 'high', label: language === 'bn' ? 'উচ্চ' : 'High' },
    { id: 'max', label: language === 'bn' ? 'সর্বোচ্চ' : 'Max' },
  ];

  const resOptions: Array<{ id: ScanResolutionTier; label: string }> = [
    { id: 'standard', label: t.scanner.resStandard },
    { id: 'high', label: t.scanner.resHigh },
    { id: 'ultra', label: t.scanner.resUltra },
  ];

  const lockedSidesCount = liveBounds
    ? (liveBounds.sideLocked.top ? 1 : 0) +
      (liveBounds.sideLocked.right ? 1 : 0) +
      (liveBounds.sideLocked.bottom ? 1 : 0) +
      (liveBounds.sideLocked.left ? 1 : 0)
    : 0;

  const activeDims = useMemo(() => {
    if (!activePage) return { w: 0, h: 0 };
    const swap = activePage.rotation % 180 !== 0;
    return {
      w: swap ? activePage.warpedCanvas.height : activePage.warpedCanvas.width,
      h: swap ? activePage.warpedCanvas.width : activePage.warpedCanvas.height,
    };
  }, [activePage]);

  const activeResolutionLabel =
    resOptions.find((r) => r.id === resolutionTier)?.label || t.scanner.resUltra;

  return (
    <div className="fixed inset-x-0 bottom-[var(--pm-desktop-bottom,0px)] top-[var(--pm-desktop-top,0px)] z-40 flex flex-col bg-[#0F172A] text-white">
      <header className="flex items-center justify-between px-3 py-2 bg-slate-900 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close scanner"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-800 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-sm font-bold truncate">
              {t.scanner.title}
            </h1>
            <p className="text-[11px] font-mono tabular-nums text-slate-400 truncate">
              {pages.length} {t.scanner.pagesScanned} · {activeResolutionLabel}
            </p>
          </div>
        </div>

        {pages.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                stopCamera();
                void handleSaveSearchablePdf();
              }}
              disabled={saving}
              className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <ScanText className="w-4 h-4 text-[#06B6D4]" />
              <span className="hidden sm:inline">{t.scanner.runOcr}</span>
            </button>
            <button
              onClick={() => {
                stopCamera();
                void handleSaveStandardPdf('viewer');
              }}
              disabled={saving}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-blue-600 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>
                {saving
                  ? language === 'bn'
                    ? 'তৈরি হচ্ছে...'
                    : 'Saving...'
                  : t.scanner.saveAsPdf}
              </span>
            </button>
          </div>
        )}
      </header>

      {/* Progress banner for Searchable PDF / Word OCR generation */}
      {ocrProgress && (
        <div className="px-4 py-2 bg-slate-900/95 border-b border-cyan-500/30 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 text-cyan-300 font-medium">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>
              {language === 'bn'
                ? `ডকুমেন্ট টেক্সট প্রসেস হচ্ছে: পৃষ্ঠা ${ocrProgress.page}/${ocrProgress.total}`
                : `Recognizing document text: Page ${ocrProgress.page}/${ocrProgress.total}`}
            </span>
          </div>
          <span className="font-mono tabular-nums font-bold text-cyan-300">
            {ocrProgress.pct}%
          </span>
        </div>
      )}

      <div className="flex-1 overflow-y-auto flex flex-col items-center justify-start lg:justify-center p-3 sm:p-4">
        {step === 'capture' && (
          <div className="w-full max-w-lg my-auto space-y-3">
            {cameraActive ? (
              <div className="space-y-2.5">
                {/* Mode, Auto-Capture, Grid & Edge Sensor Controls */}
                <div className="flex flex-wrap items-center justify-between gap-1.5 px-1">
                  <div className="flex items-center gap-1">
                    <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl p-0.5">
                      <button
                        type="button"
                        onClick={() => setContinuousMode(true)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap transition-colors ${
                          continuousMode
                            ? 'bg-[#2563EB] text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>{language === 'bn' ? 'ধারাবাহিক' : 'Batch'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setContinuousMode(false)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                          !continuousMode
                            ? 'bg-[#2563EB] text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <span>{language === 'bn' ? 'একক' : 'Single'}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setAutoCapture((v) => !v)}
                      className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold whitespace-nowrap transition-colors ${
                        autoCapture
                          ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {language === 'bn' ? 'অটো' : 'Auto'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowGrid((v) => !v)}
                      title={t.scanner.gridGuide}
                      aria-label={t.scanner.gridGuide}
                      className={`p-1.5 rounded-xl border transition-colors ${
                        showGrid
                          ? 'bg-cyan-500/20 border-cyan-500 text-cyan-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Grid3x3 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl p-0.5">
                      {sensOptions.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setEdgeSensitivity(opt.id)}
                          className={`px-2 py-1.5 rounded-lg text-[10.5px] font-semibold whitespace-nowrap transition-colors ${
                            edgeSensitivity === opt.id
                              ? 'bg-[#06B6D4] text-slate-950'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {torchSupported && (
                      <button
                        type="button"
                        onClick={toggleTorch}
                        aria-label="Toggle Flashlight"
                        className={`p-1.5 rounded-xl border transition-colors ${
                          torchOn
                            ? 'bg-amber-400 text-slate-950 border-amber-300'
                            : 'bg-slate-900 border-slate-800 text-slate-300'
                        }`}
                      >
                        <Zap className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
                        setFacingMode(nextFacing);
                        void startCamera(nextFacing);
                      }}
                      aria-label="Switch Camera"
                      className="p-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Live Camera Viewfinder with 4-Side & 4-Corner Auto Edge Sensor */}
                <div className="relative rounded-3xl overflow-hidden bg-black border border-slate-700 aspect-[3/4] max-h-[68vh] w-full flex items-center justify-center">
                  <div
                    className={`relative ${videoAspect < 0.75 ? 'h-full' : 'w-full'}`}
                    style={{ aspectRatio: String(videoAspect) }}
                  >
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      onLoadedMetadata={(e) => {
                        const v = e.currentTarget;
                        if (v.videoWidth && v.videoHeight) {
                          setVideoAspect(v.videoWidth / v.videoHeight);
                        }
                      }}
                      className="w-full h-full block object-fill"
                    />

                    {/* Optional alignment grid */}
                    {showGrid && (
                      <svg
                        className="pointer-events-none absolute inset-0 w-full h-full"
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                      >
                        <line x1="33.33" y1="0" x2="33.33" y2="100" stroke="rgba(255,255,255,0.2)" strokeWidth="0.3" />
                        <line x1="66.66" y1="0" x2="66.66" y2="100" stroke="rgba(255,255,255,0.2)" strokeWidth="0.3" />
                        <line x1="0" y1="33.33" x2="100" y2="33.33" stroke="rgba(255,255,255,0.2)" strokeWidth="0.3" />
                        <line x1="0" y1="66.66" x2="100" y2="66.66" stroke="rgba(255,255,255,0.2)" strokeWidth="0.3" />
                      </svg>
                    )}

                    {/* Live 4-side & 4-corner detection overlay */}
                    <svg
                      className="pointer-events-none absolute inset-0 w-full h-full"
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                    >
                      {liveBounds ? (
                        <>
                          <polygon
                            points={liveBounds.corners
                              .map((c) => `${c.x * 100},${c.y * 100}`)
                              .join(' ')}
                            fill={
                              lockedSidesCount >= 3
                                ? 'rgba(16, 185, 129, 0.12)'
                                : 'rgba(6, 182, 212, 0.08)'
                            }
                          />
                          <line
                            x1={liveBounds.corners[0].x * 100}
                            y1={liveBounds.corners[0].y * 100}
                            x2={liveBounds.corners[1].x * 100}
                            y2={liveBounds.corners[1].y * 100}
                            stroke={liveBounds.sideLocked.top ? '#10B981' : '#06B6D4'}
                            strokeWidth="0.9"
                            strokeDasharray={liveBounds.sideLocked.top ? undefined : '2 1.5'}
                          />
                          <line
                            x1={liveBounds.corners[1].x * 100}
                            y1={liveBounds.corners[1].y * 100}
                            x2={liveBounds.corners[2].x * 100}
                            y2={liveBounds.corners[2].y * 100}
                            stroke={liveBounds.sideLocked.right ? '#10B981' : '#06B6D4'}
                            strokeWidth="0.9"
                            strokeDasharray={liveBounds.sideLocked.right ? undefined : '2 1.5'}
                          />
                          <line
                            x1={liveBounds.corners[2].x * 100}
                            y1={liveBounds.corners[2].y * 100}
                            x2={liveBounds.corners[3].x * 100}
                            y2={liveBounds.corners[3].y * 100}
                            stroke={liveBounds.sideLocked.bottom ? '#10B981' : '#06B6D4'}
                            strokeWidth="0.9"
                            strokeDasharray={liveBounds.sideLocked.bottom ? undefined : '2 1.5'}
                          />
                          <line
                            x1={liveBounds.corners[3].x * 100}
                            y1={liveBounds.corners[3].y * 100}
                            x2={liveBounds.corners[0].x * 100}
                            y2={liveBounds.corners[0].y * 100}
                            stroke={liveBounds.sideLocked.left ? '#10B981' : '#06B6D4'}
                            strokeWidth="0.9"
                            strokeDasharray={liveBounds.sideLocked.left ? undefined : '2 1.5'}
                          />
                          {liveBounds.corners.map((c, idx) => (
                            <circle
                              key={idx}
                              cx={c.x * 100}
                              cy={c.y * 100}
                              r="1.9"
                              fill={lockedSidesCount >= 3 ? '#10B981' : '#06B6D4'}
                              stroke="#FFFFFF"
                              strokeWidth="0.6"
                            />
                          ))}
                        </>
                      ) : (
                        <rect
                          x="6"
                          y="6"
                          width="88"
                          height="88"
                          rx="3"
                          fill="none"
                          stroke="rgba(6, 182, 212, 0.7)"
                          strokeWidth="0.7"
                          strokeDasharray="2 2"
                        />
                      )}
                    </svg>
                  </div>

                  {captureFlash && (
                    <div className="pointer-events-none absolute inset-0 bg-white/60 transition-opacity" />
                  )}

                  {/* Top Live Sensor Status + Scan Mode Guidance */}
                  <div className="pointer-events-none absolute top-3 inset-x-3 flex items-center justify-between gap-2">
                    <div className="px-2.5 py-1 rounded-xl bg-black/75 backdrop-blur-md border border-white/10 text-[11px] font-semibold flex items-center gap-1.5">
                      <ScanLine
                        className={`w-3.5 h-3.5 ${
                          lockedSidesCount >= 3 ? 'text-emerald-400' : 'text-cyan-400'
                        }`}
                      />
                      <span>
                        {scanMode === 'idCard'
                          ? idFrontCanvas
                            ? t.scanner.idBackPrompt
                            : t.scanner.idFrontPrompt
                          : lockedSidesCount >= 3
                          ? language === 'bn'
                            ? '৪ প্রান্ত ও কোণা শনাক্ত'
                            : '4 Corners Locked'
                          : language === 'bn'
                          ? 'কাগজের প্রান্ত খুঁজছে...'
                          : 'Detecting edges...'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 px-2 py-1 rounded-xl bg-black/70 backdrop-blur-md border border-white/10 text-[10px] font-mono tabular-nums font-bold">
                      {(
                        [
                          ['L', liveBounds?.sideLocked.left],
                          ['T', liveBounds?.sideLocked.top],
                          ['R', liveBounds?.sideLocked.right],
                          ['B', liveBounds?.sideLocked.bottom],
                        ] as Array<[string, boolean | undefined]>
                      ).map(([lbl, ok]) => (
                        <span
                          key={lbl}
                          className={`px-1 rounded ${
                            ok ? 'bg-emerald-500/30 text-emerald-300' : 'text-slate-400'
                          }`}
                        >
                          {lbl}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Scan Mode Switcher Pills on Live Camera */}
                  <div className="absolute top-12 left-1/2 -translate-x-1/2 flex items-center gap-1 px-1 py-0.5 rounded-xl bg-black/70 backdrop-blur-md border border-white/10">
                    {(
                      [
                        { id: 'doc', label: t.scanner.modeDoc, Icon: FileText },
                        { id: 'idCard', label: t.scanner.modeIdCard, Icon: CreditCard },
                        { id: 'book', label: t.scanner.modeBook, Icon: BookOpen },
                      ] as const
                    ).map(({ id, label, Icon }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setScanMode(id);
                          setIdFrontState(null);
                        }}
                        className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold flex items-center gap-1 whitespace-nowrap transition-colors ${
                          scanMode === id
                            ? 'bg-[#2563EB] text-white'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>

                  {/* ID Card Front Thumbnail Preview Pill */}
                  {scanMode === 'idCard' && idFrontCanvas && (
                    <div className="absolute bottom-20 left-3 flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-black/80 border border-cyan-500/50 backdrop-blur-md">
                      <img
                        src={idFrontCanvas.thumbUrl}
                        alt="ID Front"
                        className="w-11 h-7 rounded object-cover border border-white/20"
                      />
                      <div className="text-[10.5px] leading-tight">
                        <p className="font-bold text-cyan-300">
                          {language === 'bn' ? 'সামনের দিক সংরক্ষিত' : 'Front Side Ready'}
                        </p>
                        <button
                          type="button"
                          onClick={() => setIdFrontState(null)}
                          className="text-slate-300 underline hover:text-white"
                        >
                          {language === 'bn' ? 'বাতিল / পুনরায়' : 'Reset'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Bottom Capture Bar */}
                  <div className="absolute bottom-3 inset-x-3 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={pages.length === 0}
                      onClick={() => {
                        stopCamera();
                        setStep('review');
                      }}
                      className="min-w-[72px] h-12 px-2 rounded-2xl bg-black/75 border border-white/15 backdrop-blur-md flex items-center gap-2 disabled:opacity-40"
                    >
                      {pages.length > 0 ? (
                        <>
                          <img
                            src={pages[pages.length - 1].processedUrl}
                            alt="Last scan"
                            className="w-8 h-9 rounded-lg object-cover"
                          />
                          <span className="text-xs font-mono tabular-nums font-bold text-white pr-1">
                            {pages.length}
                          </span>
                        </>
                      ) : (
                        <span className="text-[11px] text-slate-400 mx-auto">0</span>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={capturing}
                      onClick={() => void captureFromVideo()}
                      aria-label={t.scanner.capturePhoto}
                      className="w-16 h-16 rounded-full bg-white border-4 border-[#2563EB] shadow-xl active:scale-95 transition-transform flex items-center justify-center disabled:opacity-70"
                    >
                      <span className="w-11 h-11 rounded-full border border-slate-300" />
                    </button>

                    {pages.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          stopCamera();
                          setStep('review');
                        }}
                        className="min-w-[76px] h-12 px-3 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold text-xs flex items-center justify-center gap-1 shadow-lg whitespace-nowrap"
                      >
                        <Check className="w-4 h-4" />
                        <span>
                          {language === 'bn' ? `শেষ (${pages.length})` : `Done (${pages.length})`}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="min-w-[76px] h-12 px-3 rounded-2xl bg-black/75 border border-white/15 text-xs font-semibold text-slate-200 whitespace-nowrap"
                      >
                        {language === 'bn' ? 'বাতিল' : 'Cancel'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-3xl border border-slate-800 bg-slate-900/90 p-5 sm:p-6 text-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-[#2563EB]/20 text-[#38BDF8] flex items-center justify-center mx-auto">
                  <Camera className="w-8 h-8" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold">
                    {language === 'bn'
                      ? 'হাই-রেজুলেশন ডকুমেন্ট স্ক্যান করুন'
                      : 'High-Resolution Document Scanner'}
                  </h2>
                  <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                    {language === 'bn'
                      ? '৩০০ DPI আল্ট্রা-শার্প আউটপুট, ছায়া ও আলো সমন্বয়, স্বয়ংক্রিয় প্রান্ত শনাক্ত ও সরাসরি পরিপূর্ণ A4 ডকুমেন্ট তৈরি।'
                      : '300 DPI ultra-sharp capture, automatic shadow removal, 4-corner edge detection, and complete A4 document framing.'}
                  </p>
                </div>

                {/* Scan Capture Mode Selector */}
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-800/80 border border-slate-700/80">
                  {(
                    [
                      { id: 'doc', label: t.scanner.modeDoc, Icon: FileText },
                      { id: 'idCard', label: t.scanner.modeIdCard, Icon: CreditCard },
                      { id: 'book', label: t.scanner.modeBook, Icon: BookOpen },
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setScanMode(id);
                        setIdFrontState(null);
                      }}
                      className={`min-h-[38px] px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                        scanMode === id
                          ? 'bg-[#2563EB] text-white shadow'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  ))}
                </div>

                {scanMode === 'idCard' && (
                  <p className="text-[11px] text-cyan-300 bg-cyan-950/40 border border-cyan-500/30 rounded-xl px-3 py-2">
                    {idFrontCanvas ? t.scanner.idBackPrompt : t.scanner.idFrontPrompt}
                  </p>
                )}

                {/* Output Resolution Selector */}
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-slate-800/70 border border-slate-700/70 text-xs">
                  <span className="text-slate-300 font-medium whitespace-nowrap">
                    {t.scanner.resolutionLabel}:
                  </span>
                  <div className="flex items-center gap-1">
                    {resOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleResolutionTierChange(opt.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                          resolutionTier === opt.id
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-slate-900 text-slate-300 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Edge Sensor Sensitivity Selector */}
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-slate-800/70 border border-slate-700/70 text-xs">
                  <span className="text-slate-300 font-medium whitespace-nowrap">
                    {language === 'bn' ? 'এজ সেন্সর:' : 'Edge Sensor:'}
                  </span>
                  <div className="flex items-center gap-1">
                    {sensOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setEdgeSensitivity(opt.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                          edgeSensitivity === opt.id
                            ? 'bg-[#06B6D4] text-slate-950'
                            : 'bg-slate-900 text-slate-300 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {cameraError && (
                  <p className="text-xs text-amber-300 bg-amber-950/50 border border-amber-800/60 rounded-xl p-2.5">
                    {cameraError}
                  </p>
                )}

                <div className="grid grid-cols-1 gap-2.5">
                  <button
                    onClick={() => void startCamera()}
                    className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-blue-600 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    {t.scanner.openCamera}
                  </button>
                  <label className="w-full min-h-[48px] rounded-xl bg-slate-800 hover:bg-slate-700 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors">
                    <ImagePlus className="w-4 h-4 text-[#06B6D4]" />
                    <span>{t.scanner.uploadPhoto}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                  {pages.length > 0 && (
                    <button
                      onClick={() => setStep('review')}
                      className="w-full min-h-[46px] rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-semibold text-sm flex items-center justify-center gap-2"
                    >
                      <Check className="w-4 h-4" />
                      <span>
                        {language === 'bn'
                          ? `${pages.length}টি স্ক্যান করা পৃষ্ঠা দেখুন`
                          : `Review ${pages.length} Scanned Page${pages.length > 1 ? 's' : ''}`}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {step === 'crop' && activePage && (
          <div className="w-full max-w-xl my-auto flex flex-col items-center space-y-3">
            <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
              <span>
                {language === 'bn'
                  ? '৪ কোণা বা প্রান্ত টেনে কাগজ ঠিক করুন'
                  : 'Drag 4 corners or edges to straighten page'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCropZoomed((v) => !v)}
                  className={`px-2 py-1 rounded-lg border text-[10.5px] font-semibold flex items-center gap-1 ${
                    cropZoomed
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-slate-900 text-slate-300 border-slate-800'
                  }`}
                >
                  {cropZoomed ? <ZoomOut className="w-3 h-3" /> : <ZoomIn className="w-3 h-3" />}
                  <span>{cropZoomed ? '100%' : '150%'}</span>
                </button>
                <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-0.5">
                  {sensOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setEdgeSensitivity(opt.id);
                        runAutoDetectOnActive(opt.id);
                      }}
                      className={`px-2 py-1 rounded text-[10.5px] font-semibold whitespace-nowrap ${
                        edgeSensitivity === opt.id
                          ? 'bg-[#06B6D4] text-slate-950'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="w-full overflow-auto max-h-[60vh] flex justify-center rounded-xl">
              <div
                ref={cropBoxRef}
                onPointerMove={handleCropPointerMove}
                onPointerUp={() => {
                  setDragTarget(null);
                  setLoupeFocus(null);
                }}
                onPointerCancel={() => {
                  setDragTarget(null);
                  setLoupeFocus(null);
                }}
                className="relative touch-none select-none rounded-xl overflow-hidden border border-slate-700 bg-black shrink-0"
                style={{
                  width: Math.min(
                    cropZoomed ? 690 : 460,
                    (typeof window !== 'undefined' ? window.innerWidth - 32 : 460) *
                      (cropZoomed ? 1.45 : 1)
                  ),
                  aspectRatio: `${activePage.rawCanvas.width} / ${activePage.rawCanvas.height}`,
                }}
              >
              <img
                src={activePage.rawPreviewUrl}
                alt="Raw scan"
                className="w-full h-full object-contain block pointer-events-none"
              />
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
              >
                <polygon
                  points={activePage.corners.map((c) => `${c.x * 100},${c.y * 100}`).join(' ')}
                  fill="rgba(6, 182, 212, 0.14)"
                />
                <line
                  x1={activePage.corners[0].x * 100}
                  y1={activePage.corners[0].y * 100}
                  x2={activePage.corners[1].x * 100}
                  y2={activePage.corners[1].y * 100}
                  stroke={activePage.sideLocked?.top ? '#10B981' : '#06B6D4'}
                  strokeWidth="0.9"
                />
                <line
                  x1={activePage.corners[1].x * 100}
                  y1={activePage.corners[1].y * 100}
                  x2={activePage.corners[2].x * 100}
                  y2={activePage.corners[2].y * 100}
                  stroke={activePage.sideLocked?.right ? '#10B981' : '#06B6D4'}
                  strokeWidth="0.9"
                />
                <line
                  x1={activePage.corners[2].x * 100}
                  y1={activePage.corners[2].y * 100}
                  x2={activePage.corners[3].x * 100}
                  y2={activePage.corners[3].y * 100}
                  stroke={activePage.sideLocked?.bottom ? '#10B981' : '#06B6D4'}
                  strokeWidth="0.9"
                />
                <line
                  x1={activePage.corners[3].x * 100}
                  y1={activePage.corners[3].y * 100}
                  x2={activePage.corners[0].x * 100}
                  y2={activePage.corners[0].y * 100}
                  stroke={activePage.sideLocked?.left ? '#10B981' : '#06B6D4'}
                  strokeWidth="0.9"
                />
              </svg>

              {/* Touch Precision Magnifier Loupe */}
              {loupeFocus && (
                <div
                  className={`pointer-events-none absolute top-2.5 ${
                    loupeFocus.x < 0.45 ? 'right-2.5' : 'left-2.5'
                  } w-[104px] h-[104px] rounded-full border-2 border-[#06B6D4] shadow-2xl overflow-hidden bg-slate-950 z-20`}
                >
                  <canvas ref={loupeCanvasRef} className="w-full h-full block" />
                </div>
              )}

              {/* 4 Corner Handles */}
              {activePage.corners.map((c, idx) => (
                <button
                  key={`c-${idx}`}
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    cropBoxRef.current?.setPointerCapture?.(e.pointerId);
                    setLoupeFocus(c);
                    setDragTarget({ type: 'corner', index: idx });
                  }}
                  style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
                  aria-label={`Corner ${idx + 1}`}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#2563EB] border-2 border-white shadow-lg cursor-grab active:scale-110"
                />
              ))}

              {/* 4 Side Midpoint Edge Handles */}
              {(
                [
                  { edge: 'top', a: 0, b: 1, horiz: true },
                  { edge: 'right', a: 1, b: 2, horiz: false },
                  { edge: 'bottom', a: 2, b: 3, horiz: true },
                  { edge: 'left', a: 3, b: 0, horiz: false },
                ] as const
              ).map(({ edge, a, b, horiz }) => {
                const mx = ((activePage.corners[a].x + activePage.corners[b].x) / 2) * 100;
                const my = ((activePage.corners[a].y + activePage.corners[b].y) / 2) * 100;
                return (
                  <button
                    key={`e-${edge}`}
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      if (!cropBoxRef.current) return;
                      cropBoxRef.current.setPointerCapture?.(e.pointerId);
                      const rect = cropBoxRef.current.getBoundingClientRect();
                      const sx = (e.clientX - rect.left) / rect.width;
                      const sy = (e.clientY - rect.top) / rect.height;
                      setLoupeFocus({ x: mx / 100, y: my / 100 });
                      setDragTarget({
                        type: 'edge',
                        edge,
                        startX: sx,
                        startY: sy,
                        origCorners: activePage.corners.map((p) => ({ ...p })) as [
                          Point2D,
                          Point2D,
                          Point2D,
                          Point2D
                        ],
                      });
                    }}
                    style={{ left: `${mx}%`, top: `${my}%` }}
                    aria-label={`${edge} edge handle`}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#06B6D4] border-2 border-white shadow-md cursor-grab active:scale-110 ${
                      horiz ? 'w-9 h-4' : 'w-4 h-9'
                    }`}
                  />
                );
              })}
            </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full max-w-lg">
              <button
                type="button"
                onClick={() => runAutoDetectOnActive(edgeSensitivity)}
                className="min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 text-[#06B6D4]" />
                {t.scanner.autoDetect}
              </button>
              <button
                type="button"
                onClick={resetFullFrameOnActive}
                className="min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Maximize2 className="w-4 h-4 text-slate-300" />
                {t.scanner.fullFrame}
              </button>
              <button
                type="button"
                onClick={() =>
                  reprocessActivePage({ rotation: (activePage.rotation + 90) % 360 })
                }
                className="min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <RotateCw className="w-4 h-4 text-slate-300" />
                {t.scanner.rotate}
              </button>
              <button
                type="button"
                onClick={applyCropAndProceed}
                className="min-h-[44px] px-3 rounded-xl bg-[#2563EB] hover:bg-blue-600 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                {t.scanner.applyWarp}
              </button>
            </div>
          </div>
        )}

        {step === 'review' && activePage && (
          <div className="w-full max-w-6xl space-y-4">
            {/* Multi-page draggable horizontal strip */}
            {pages.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar w-full pb-1">
                {pages.map((p, idx) => (
                  <div
                    key={p.id}
                    draggable
                    onDragStart={(e) => {
                      setDragPageIdx(idx);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(idx));
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverPageIdx !== idx) setDragOverPageIdx(idx);
                    }}
                    onDragLeave={() => {
                      if (dragOverPageIdx === idx) setDragOverPageIdx(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const from =
                        dragPageIdx !== null
                          ? dragPageIdx
                          : Number(e.dataTransfer.getData('text/plain'));
                      setDragPageIdx(null);
                      setDragOverPageIdx(null);
                      if (!Number.isFinite(from) || from === idx || from < 0 || from >= pages.length) {
                        return;
                      }
                      const activeId = activePage?.id;
                      const reordered = [...pages];
                      const [moved] = reordered.splice(from, 1);
                      reordered.splice(idx, 0, moved);
                      setPages(reordered);
                      if (activeId) {
                        const nextActive = reordered.findIndex((item) => item.id === activeId);
                        if (nextActive >= 0) setActiveIdx(nextActive);
                      }
                    }}
                    onDragEnd={() => {
                      setDragPageIdx(null);
                      setDragOverPageIdx(null);
                    }}
                    className={`relative group shrink-0 w-16 h-20 rounded-xl overflow-hidden border-2 transition-all cursor-grab active:cursor-grabbing ${
                      dragOverPageIdx === idx && dragPageIdx !== idx
                        ? 'border-amber-400 scale-105'
                        : idx === activeIdx
                          ? 'border-[#06B6D4]'
                          : 'border-slate-700 opacity-80 hover:opacity-100'
                    }`}
                    title={
                      language === 'bn'
                        ? 'ক্রম পরিবর্তনের জন্য টেনে আনুন'
                        : 'Drag to reorder page'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setCompareOriginal(false);
                        setActiveIdx(idx);
                      }}
                      className="w-full h-full block"
                    >
                      <img
                        src={p.processedUrl}
                        alt={`Page ${idx + 1}`}
                        className="w-full h-full object-cover pointer-events-none"
                      />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete page ${idx + 1}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = pages.filter((_, i) => i !== idx);
                        setPages(next);
                        if (next.length === 0) setStep('capture');
                        else if (activeIdx >= next.length) setActiveIdx(next.length - 1);
                        else if (idx < activeIdx) setActiveIdx(activeIdx - 1);
                      }}
                      className="absolute top-1 right-1 w-4 h-4 rounded-full bg-slate-950/80 hover:bg-rose-600 text-white flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                    <span className="pointer-events-none absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono tabular-nums">
                      {idx + 1}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(340px,1fr)] gap-4 items-start">
              {/* Left Column: Pinch-Zoomable Preview Stage & Page Actions */}
              <div className="space-y-3">
                <div
                  ref={reviewRootRef}
                  className="relative bg-slate-950 rounded-2xl p-3 border border-slate-800 flex flex-col items-center justify-center"
                >
                  {processingBusy && (
                    <div className="pointer-events-none absolute top-4 right-4 z-30 px-3 py-1.5 rounded-xl bg-slate-900/95 border border-cyan-500/40 text-cyan-200 text-xs font-medium flex items-center gap-2 shadow-lg">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#06B6D4]" />
                      <span>{processingBusy}</span>
                    </div>
                  )}
                  {reviewZoomHud.active && (
                    <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-xl bg-slate-900/90 border border-slate-700 text-white text-xs font-mono tabular-nums font-bold shadow-lg">
                      {reviewZoomHud.pct}%
                    </div>
                  )}

                  {/* Smooth Pinch & Pan Preview Scroller */}
                  <div
                    ref={reviewScrollRef}
                    style={{ touchAction: 'pan-x pan-y', overscrollBehavior: 'contain' }}
                    className="w-full overflow-auto max-h-[54vh] lg:max-h-[60vh] rounded-lg"
                  >
                    <div
                      ref={reviewContentRef}
                      style={{
                        width: `${Math.round(reviewScale * 100)}%`,
                        minWidth: '100%',
                      }}
                      className="min-h-full flex items-center justify-center mx-auto shrink-0"
                    >
                      {/* Live Framed Document Sheet Preview */}
                      <div
                        className={`relative flex items-center justify-center overflow-hidden rounded-lg transition-all ${
                          paperSize !== 'fit' && marginSize !== 'none'
                            ? `bg-white shadow-xl ${
                                marginSize === 'standard' ? 'p-4 sm:p-5' : 'p-2 sm:p-2.5'
                              }`
                            : ''
                        }`}
                      >
                        <img
                          src={
                            compareOriginal
                              ? activePage.warpedOriginalUrl
                              : activePage.processedUrl
                          }
                          alt="Enhanced document preview"
                          className={`${
                            reviewScale > 1.01
                              ? 'w-full h-auto'
                              : 'max-h-[48vh] lg:max-h-[56vh] w-auto'
                          } object-contain rounded select-none`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Preview Controls, Smooth Zoom Bar & Clean Metadata */}
                  <div className="w-full flex flex-wrap items-center justify-between gap-2 pt-3 mt-2 border-t border-slate-800/80 text-xs">
                    <div className="flex items-center gap-2 text-slate-400 font-mono tabular-nums">
                      <span>
                        {activeDims.w} × {activeDims.h} px
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeResolutionLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{paperSize.toUpperCase()}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="flex items-center gap-0.5 bg-slate-900 border border-slate-800 rounded-lg p-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            setReviewScale((s) => Math.max(1.0, Number((s - 0.35).toFixed(2))))
                          }
                          aria-label="Zoom out preview"
                          className="w-7 h-7 rounded flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800"
                        >
                          <ZoomOut className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-mono tabular-nums text-[11px] px-1.5 text-slate-300 min-w-[40px] text-center">
                          {Math.round(reviewScale * 100)}%
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setReviewScale((s) => Math.min(3.5, Number((s + 0.35).toFixed(2))))
                          }
                          aria-label="Zoom in preview"
                          className="w-7 h-7 rounded flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                        {reviewScale > 1.02 && (
                          <button
                            type="button"
                            onClick={() => setReviewScale(1.0)}
                            aria-label="Reset preview zoom"
                            className="w-7 h-7 rounded flex items-center justify-center text-cyan-300 hover:bg-slate-800"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setCompareOriginal((v) => {
                            const next = !v;
                            if (next && activePage && !activePage.warpedOriginalUrl) {
                              const origUrl = renderRotatedPreviewUrl(
                                activePage.previewCanvas,
                                activePage.rotation
                              );
                              setPages((prev) =>
                                prev.map((p) =>
                                  p.id === activePage.id ? { ...p, warpedOriginalUrl: origUrl } : p
                                )
                              );
                            }
                            return next;
                          });
                        }}
                        className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                          compareOriginal
                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                            : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-slate-500'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{t.scanner.compareOriginal}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Page Toolbar */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  <button
                    type="button"
                    onClick={() =>
                      reprocessActivePage({ rotation: (activePage.rotation + 90) % 360 })
                    }
                    className="min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> {t.scanner.rotate}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('crop')}
                    className="min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    <Crop className="w-3.5 h-3.5" /> {t.scanner.adjustCrop}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDewarpActiveBook()}
                    disabled={Boolean(processingBusy)}
                    className="min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap disabled:opacity-50"
                  >
                    <Spline className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{language === 'bn' ? 'বই সোজা' : 'Dewarp Curve'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSplitActiveSpread}
                    className="min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    <Columns2 className="w-3.5 h-3.5 text-[#06B6D4]" /> {t.scanner.splitSpread}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRetakeTargetIdx(activeIdx);
                      setStep('capture');
                      void startCamera();
                    }}
                    className="min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-amber-400" /> {t.scanner.retakePage}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const clone: ScannedPageItem = {
                        ...activePage,
                        id: `scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                      };
                      setPages((prev) => {
                        const next = [
                          ...prev.slice(0, activeIdx + 1),
                          clone,
                          ...prev.slice(activeIdx + 1),
                        ];
                        setActiveIdx(activeIdx + 1);
                        return next;
                      });
                    }}
                    className="min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" /> {t.scanner.duplicatePage}
                  </button>
                  {pages.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeIdx === 0) return;
                          const copy = [...pages];
                          [copy[activeIdx - 1], copy[activeIdx]] = [
                            copy[activeIdx],
                            copy[activeIdx - 1],
                          ];
                          setPages(copy);
                          setActiveIdx(activeIdx - 1);
                        }}
                        className="min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 shrink-0"
                        aria-label="Move page earlier"
                      >
                        <ArrowUp className="w-4 h-4 -rotate-90" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeIdx === pages.length - 1) return;
                          const copy = [...pages];
                          [copy[activeIdx + 1], copy[activeIdx]] = [
                            copy[activeIdx],
                            copy[activeIdx + 1],
                          ];
                          setPages(copy);
                          setActiveIdx(activeIdx + 1);
                        }}
                        className="min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 shrink-0"
                        aria-label="Move page later"
                      >
                        <ArrowDown className="w-4 h-4 -rotate-90" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const next = pages.filter((_, i) => i !== activeIdx);
                      setPages(next);
                      if (next.length === 0) setStep('capture');
                      else setActiveIdx(Math.max(0, activeIdx - 1));
                    }}
                    className="min-h-[42px] px-3 rounded-xl bg-rose-950/70 hover:bg-rose-900/80 text-rose-300 text-xs font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> {t.scanner.deletePage}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRetakeTargetIdx(null);
                      setStep('capture');
                      void startCamera();
                    }}
                    className="min-h-[42px] px-3 rounded-xl bg-[#2563EB] hover:bg-blue-600 text-white text-xs font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{language === 'bn' ? '+ পরের পেজ' : '+ Scan Next'}</span>
                  </button>
                  <label className="min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap">
                    <ImagePlus className="w-3.5 h-3.5 text-[#06B6D4]" />
                    <span>{language === 'bn' ? '+ ছবি যোগ' : '+ Photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Right Column: Image Studio Enhancement + Complete Document Options */}
              <div className="space-y-3">
                {/* Filter & Quality Studio */}
                <div className="w-full rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3.5">
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      ['docPro', 'cleanNotes', 'magic', 'color', 'grayscale', 'bw'] as ScanFilter[]
                    ).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => reprocessActivePage({ filter: f })}
                        className={`min-h-[38px] px-1.5 rounded-xl text-[11px] font-semibold whitespace-nowrap truncate transition-colors ${
                          activePage.filter === f
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-slate-800 text-slate-300 hover:text-white'
                        }`}
                      >
                        {t.scanner.filters[f]}
                      </button>
                    ))}
                  </div>

                  {/* Resolution Switcher inside Review */}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-400 font-medium whitespace-nowrap">
                      {t.scanner.resolutionLabel}
                    </span>
                    <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-xl p-0.5">
                      {resOptions.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleResolutionTierChange(opt.id)}
                          className={`px-2 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                            resolutionTier === opt.id
                              ? 'bg-[#2563EB] text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Shadow Clean + Fine Deskew Straighten + Brightness/Contrast */}
                  <div className="space-y-2.5 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="flex items-center justify-between text-slate-300">
                          <span className="flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-[#06B6D4]" />
                            {t.scanner.shadowClean}
                          </span>
                          <span className="font-mono tabular-nums">{activePage.shadowClean}%</span>
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={activePage.shadowClean}
                          onChange={(e) =>
                            reprocessActivePage({ shadowClean: Number(e.target.value) }, undefined, true)
                          }
                          className="w-full accent-[#06B6D4]"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="flex items-center justify-between text-slate-300">
                          <span>{t.scanner.straighten}</span>
                          <span className="flex items-center gap-1 font-mono tabular-nums">
                            {activePage.skewDeg > 0 ? `+${activePage.skewDeg}°` : `${activePage.skewDeg}°`}
                            {activePage.skewDeg !== 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  reprocessActivePage({ skewDeg: 0 });
                                }}
                                className="text-[10px] text-cyan-400 underline ml-1"
                              >
                                0°
                              </button>
                            )}
                          </span>
                        </span>
                        <input
                          type="range"
                          min={-15}
                          max={15}
                          step={0.5}
                          value={activePage.skewDeg}
                          onChange={(e) =>
                            reprocessActivePage({ skewDeg: Number(e.target.value) }, undefined, true)
                          }
                          className="w-full accent-[#2563EB]"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <label className="space-y-1">
                        <span className="flex items-center justify-between text-slate-400">
                          <span className="flex items-center gap-1">
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            {t.scanner.brightness}
                          </span>
                          <span className="font-mono tabular-nums">{activePage.brightness}</span>
                        </span>
                        <input
                          type="range"
                          min={-40}
                          max={40}
                          value={activePage.brightness}
                          onChange={(e) =>
                            reprocessActivePage({ brightness: Number(e.target.value) }, undefined, true)
                          }
                          className="w-full accent-[#2563EB]"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="flex items-center justify-between text-slate-400">
                          <span>{t.scanner.contrast}</span>
                          <span className="font-mono tabular-nums">{activePage.contrast}</span>
                        </span>
                        <input
                          type="range"
                          min={-30}
                          max={50}
                          value={activePage.contrast}
                          onChange={(e) =>
                            reprocessActivePage({ contrast: Number(e.target.value) }, undefined, true)
                          }
                          className="w-full accent-[#2563EB]"
                        />
                      </label>
                    </div>
                  </div>

                  {/* 3-Level Text Crispness + Apply Batch */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-xl p-0.5">
                      <span className="px-2 text-[11px] text-slate-400">{t.scanner.sharpen}:</span>
                      {(
                        [
                          { id: 'off', label: t.scanner.crispOff },
                          { id: 'normal', label: t.scanner.crispNormal },
                          { id: 'ultra', label: t.scanner.crispUltra },
                        ] as Array<{ id: SharpenLevel; label: string }>
                      ).map((lvl) => (
                        <button
                          key={lvl.id}
                          type="button"
                          onClick={() => reprocessActivePage({ sharpenLevel: lvl.id })}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold whitespace-nowrap transition-colors ${
                            activePage.sharpenLevel === lvl.id
                              ? 'bg-[#06B6D4] text-slate-950'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {lvl.label}
                        </button>
                      ))}
                    </div>

                    {pages.length > 1 && (
                      <button
                        type="button"
                        onClick={applyEnhancementsToAll}
                        className="min-h-[36px] px-3 rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>{t.scanner.applyToAll}</span>
                      </button>
                    )}
                  </div>
                  {applyBatchNotice && (
                    <p className="text-[11px] font-semibold text-emerald-400">
                      {applyBatchNotice}
                    </p>
                  )}
                </div>

                {/* Complete Document Builder & Multi-Format Export */}
                <div className="w-full rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-sm font-bold text-white">
                      {t.scanner.docSetupTitle}
                    </h2>
                    <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                      {pages.length} {language === 'bn' ? 'পৃষ্ঠা' : pages.length > 1 ? 'pages' : 'page'}
                    </span>
                  </div>

                  {/* Document Title */}
                  <label className="block space-y-1">
                    <span className="text-slate-400 font-medium">{t.scanner.docTitleLabel}</span>
                    <input
                      type="text"
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="Document_2026"
                      className="w-full min-h-[40px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs focus:outline-none focus:border-[#2563EB]"
                    />
                  </label>

                  {/* Paper Size Framing */}
                  <div className="space-y-1.5">
                    <span className="text-slate-400 font-medium block">
                      {t.scanner.paperSizeLabel}
                    </span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          { id: 'a4', label: t.scanner.paperA4 },
                          { id: 'letter', label: t.scanner.paperLetter },
                          { id: 'legal', label: t.scanner.paperLegal },
                          { id: 'fit', label: t.scanner.paperFit },
                        ] as Array<{ id: ScanPaperSize; label: string }>
                      ).map((ps) => (
                        <button
                          key={ps.id}
                          type="button"
                          onClick={() => setPaperSize(ps.id)}
                          className={`min-h-[36px] rounded-xl font-semibold whitespace-nowrap transition-colors ${
                            paperSize === ps.id
                              ? 'bg-[#2563EB] text-white'
                              : 'bg-slate-800 text-slate-300 hover:text-white'
                          }`}
                        >
                          {ps.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {paperSize !== 'fit' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <span className="text-slate-400 font-medium block">
                          {t.scanner.marginsLabel}
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'none', label: t.scanner.marginNone },
                              { id: 'narrow', label: t.scanner.marginNarrow },
                              { id: 'standard', label: t.scanner.marginStandard },
                            ] as Array<{ id: ScanMarginSize; label: string }>
                          ).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => setMarginSize(m.id)}
                              className={`min-h-[34px] px-1 rounded-lg text-[11px] font-semibold whitespace-nowrap truncate ${
                                marginSize === m.id
                                  ? 'bg-[#06B6D4] text-slate-950'
                                  : 'bg-slate-800 text-slate-300'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-slate-400 font-medium block">
                          {t.scanner.orientationLabel}
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'auto', label: t.scanner.orientAuto },
                              { id: 'portrait', label: t.scanner.orientPortrait },
                              { id: 'landscape', label: t.scanner.orientLandscape },
                            ] as Array<{ id: ScanOrientation; label: string }>
                          ).map((o) => (
                            <button
                              key={o.id}
                              type="button"
                              onClick={() => setOrientation(o.id)}
                              className={`min-h-[34px] px-1 rounded-lg text-[11px] font-semibold whitespace-nowrap truncate ${
                                orientation === o.id
                                  ? 'bg-[#06B6D4] text-slate-950'
                                  : 'bg-slate-800 text-slate-300'
                              }`}
                            >
                              {o.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* PDF Quality / Compression Tier */}
                  <div className="space-y-1.5">
                    <span className="text-slate-400 font-medium block">
                      {t.scanner.compressionLabel}
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'max', label: t.scanner.compMax },
                          { id: 'balanced', label: t.scanner.compBalanced },
                          { id: 'compact', label: t.scanner.compCompact },
                        ] as Array<{ id: ScanPdfCompression; label: string }>
                      ).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setPdfCompression(c.id)}
                          className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold whitespace-nowrap truncate ${
                            pdfCompression === c.id
                              ? 'bg-[#2563EB] text-white'
                              : 'bg-slate-800 text-slate-300 hover:text-white'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Optional Diagonal Watermark Stamp */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400 font-medium">{t.scanner.watermarkLabel}</span>
                      <div className="flex items-center gap-1">
                        {['CONFIDENTIAL', 'COPY', 'VERIFIED'].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() =>
                              setWatermarkText((cur) => (cur === preset ? '' : preset))
                            }
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              watermarkText === preset
                                ? 'bg-[#06B6D4] text-slate-950'
                                : 'bg-slate-800 text-slate-400 hover:text-white'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={watermarkText}
                      onChange={(e) => setWatermarkText(e.target.value)}
                      placeholder={t.scanner.watermarkPlaceholder}
                      className="w-full min-h-[36px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>

                  {/* Footer Page Numbers + OCR Language */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    {paperSize !== 'fit' && (
                      <label className="flex items-center gap-2 cursor-pointer text-slate-300 font-medium">
                        <input
                          type="checkbox"
                          checked={addPageNumbers}
                          onChange={(e) => setAddPageNumbers(e.target.checked)}
                          className="w-4 h-4 accent-[#2563EB]"
                        />
                        <span>{t.scanner.pageNumbersLabel}</span>
                      </label>
                    )}

                    <div className="flex items-center gap-1 ml-auto">
                      {(
                        [
                          { id: 'eng', label: 'EN' },
                          { id: 'ben', label: 'বাংলা' },
                          { id: 'eng+ben', label: 'EN+বাং' },
                        ] as Array<{ id: OcrLanguage; label: string }>
                      ).map((ol) => (
                        <button
                          key={ol.id}
                          type="button"
                          onClick={() => setOcrLang(ol.id)}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold whitespace-nowrap ${
                            ocrLang === ol.id
                              ? 'bg-slate-700 text-cyan-300 border border-cyan-500/40'
                              : 'bg-slate-800/80 text-slate-400'
                          }`}
                        >
                          {ol.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Complete Document Output Action Buttons */}
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        stopCamera();
                        void handleSaveStandardPdf('viewer');
                      }}
                      className="w-full min-h-[46px] rounded-xl bg-[#2563EB] hover:bg-blue-600 text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      {saving && !ocrProgress ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      <span>{t.scanner.saveAsPdf}</span>
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          stopCamera();
                          void handleSaveSearchablePdf();
                        }}
                        className="min-h-[42px] px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                      >
                        <ScanText className="w-4 h-4 text-[#06B6D4] shrink-0" />
                        <span className="truncate">{t.scanner.exportSearchablePdf}</span>
                      </button>

                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          stopCamera();
                          void handleSaveStandardPdf('editor');
                        }}
                        className="min-h-[42px] px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                      >
                        <Pencil className="w-4 h-4 text-[#38BDF8] shrink-0" />
                        <span className="truncate">{t.scanner.editInPdfEditor}</span>
                      </button>

                      {onOpenInWordCreator && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleConvertToWord()}
                          className="min-h-[42px] px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                        >
                          <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span className="truncate">{t.scanner.exportWordDoc}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleDownloadActiveHdImage()}
                        className="min-h-[42px] px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                      >
                        <Download className="w-4 h-4 text-amber-400 shrink-0" />
                        <span className="truncate">{t.scanner.downloadImage}</span>
                      </button>

                      {pages.length > 1 && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleDownloadAllHdImages()}
                          className="col-span-2 min-h-[40px] px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                        >
                          <Images className="w-4 h-4 text-amber-300 shrink-0" />
                          <span>
                            {t.scanner.downloadAllImages} ({pages.length})
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
