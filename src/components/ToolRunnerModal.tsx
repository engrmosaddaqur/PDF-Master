import React, { useEffect, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crop,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Info,
  Layers,
  Loader2,
  Lock,
  Play,
  Plus,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  Unlock,
  X,
} from 'lucide-react';
import type { AppLanguage, DocumentRecord, PaperSizeKey } from '../types';
import {
  PAPER_DIMENSIONS,
  type NUpLayoutMode,
  type PageNumberPosition,
  addHeaderFooterToPdf,
  addPageNumbersToPdf,
  addWatermarkToPdf,
  applyBatesNumberingToPdf,
  cloneBuffer,
  compressPdfWithReport,
  cropPdfPages,
  encryptPdfWithPassword,
  encryptVaultBytes,
  extractDocumentPagesText,
  flattenPdfBytes,
  getPdfDocumentInfo,
  imposePdfNUp,
  mergePdfs,
  renderPageThumbnail,
  renderPageToDataUrl,
  repairPdfBytes,
  resizePdfPages,
  rotateAllPages,
  sanitizePdfBytes,
  splitPdfByMaxSize,
  splitPdfByRanges,
  unlockPasswordProtectedPdf,
  updatePdfMetadata,
} from '../services/pdfEngine';
import {
  type ImageToPdfFitMode,
  docxFileToPdf,
  htmlDocumentToPdf,
  imagesToPdf,
  pdfToDocxBytes,
  pdfToImagesZip,
  pdfToPptxBytes,
  pdfToXlsxBytes,
  pptxFileToPdf,
  splitPdfPagesAsZip,
  xlsxFileToPdf,
} from '../services/conversionService';
import { formatBytes, formatRelativeTime } from '../services/storageService';
import { saveBufferToDeviceStorage, shareBufferNativeOrWeb } from '../services/deviceFileActions';
import type { PdfEncryptionCipher, PdfPermissionsOptions } from '../services/pdfSecurity';
import type { OcrLanguage } from '../services/ocrService';
import {
  checkPdfACompliance,
  convertToPdfA2b,
  signDocumentBytesCryptographic,
  trueRedactPdfBytes,
  verifyDigitalSignature,
  type PdfAComplianceReport,
  type SignatureVerificationResult,
  type TrueRedactionBox,
} from '../services/universalSecurityAndCompliance';
import { PdfSourcePicker } from './PdfSourcePicker';

interface ToolRunnerModalProps {
  toolId: string;
  language: AppLanguage;
  docs: DocumentRecord[];
  preselectedDocId?: string;
  onClose: () => void;
  onSaveResultDoc: (newDoc: DocumentRecord) => Promise<void>;
  onUpdateExistingDoc: (updated: DocumentRecord) => Promise<void>;
  onOpenResultDoc?: (doc: DocumentRecord, target: 'viewer' | 'editor') => void;
}

const TOOL_ID_ALIASES: Record<string, string> = {
  pdfToWord: 'pdfToDocx',
  pdfToExcel: 'pdfToXlsx',
  pdfToImages: 'extractImages',
  protect: 'protectVault',
  unlock: 'unlockPdf',
};

const TOOL_TITLES: Record<string, { en: string; bn: string }> = {
  merge: { en: 'Merge PDFs', bn: 'পিডিএফ মার্জ' },
  split: { en: 'Split PDF', bn: 'পিডিএফ স্প্লিট' },
  splitBySize: { en: 'Split by File Size (MB)', bn: 'সাইজ অনুযায়ী ভাগ (MB)' },
  nUpPrint: { en: 'N-Up & Booklet Print', bn: 'এন-আপ ও বুকলেট লেআউট' },
  compress: { en: 'Compress PDF', bn: 'পিডিএফ কমপ্রেস' },
  rotate: { en: 'Rotate PDF', bn: 'পিডিএফ ঘোরান' },
  cropPdf: { en: 'Crop PDF Pages', bn: 'পেজ ক্রপ করুন' },
  pageSetup: { en: 'Page Size & Orientation', bn: 'পেজ সাইজ ও দিক' },
  watermark: { en: 'Add Watermark', bn: 'ওয়াটারমার্ক যোগ' },
  pageNumbers: { en: 'Add Page Numbers', bn: 'পেজ নম্বর যোগ' },
  batesNumbering: { en: 'Bates Numbering', bn: 'বেটস নম্বর (লিগ্যাল)' },
  headerFooter: { en: 'Add Header & Footer', bn: 'হেডার ও ফুটার যোগ' },
  flattenPdf: { en: 'Flatten PDF Forms & Markups', bn: 'ফ্ল্যাটেন পিডিএফ' },
  sanitizePdf: { en: 'Sanitize & Strip Metadata', bn: 'স্যানিটাইজ ও গোপন তথ্য মুছুন' },
  protectVault: { en: 'Protect PDF with Password', bn: 'পাসওয়ার্ড সুরক্ষা' },
  unlockPdf: { en: 'Remove PDF Password', bn: 'পাসওয়ার্ড সরান' },
  extractImages: { en: 'PDF to Images', bn: 'পিডিএফ থেকে ছবি' },
  extractText: { en: 'Extract PDF Text (.TXT)', bn: 'টেক্সট এক্সট্র্যাক্ট (.TXT)' },
  editMetadata: { en: 'Edit PDF Metadata', bn: 'মেটাডাটা সম্পাদনা' },
  repairPdf: { en: 'Repair Damaged PDF', bn: 'ক্ষতিগ্রস্ত পিডিএফ মেরামত' },
  imagesToPdf: { en: 'Images to PDF', bn: 'ছবি থেকে পিডিএফ' },
  pdfToDocx: { en: 'PDF to Word (.DOCX)', bn: 'পিডিএফ থেকে ওয়ার্ড (.DOCX)' },
  pdfToXlsx: { en: 'PDF to Excel (.XLSX)', bn: 'পিডিএফ থেকে এক্সেল (.XLSX)' },
  pdfToPptx: { en: 'PDF to PowerPoint (.PPTX)', bn: 'পিডিএফ থেকে পাওয়ারপয়েন্ট (.PPTX)' },
  wordToPdf: { en: 'Word (.DOCX) to PDF', bn: 'ওয়ার্ড থেকে পিডিএফ' },
  excelToPdf: { en: 'Excel (.XLSX) to PDF', bn: 'এক্সেল থেকে পিডিএফ' },
  pptToPdf: { en: 'PowerPoint (.PPTX) to PDF', bn: 'পাওয়ারপয়েন্ট থেকে পিডিএফ' },
  digitalSign: { en: 'Cryptographic Seal & Verify (ECDSA)', bn: 'ডিজিটাল সিল ও যাচাই (ECDSA)' },
  trueRedact: { en: 'True Permanent Redaction', bn: 'স্থায়ী রিড্যাকশন (গোপন তথ্য)' },
  pdfAExport: { en: 'PDF/A-2b Archival & Preflight', bn: 'PDF/A-2b আর্কাইভ ও প্রিফ্লাইট' },
};

function getToolTitle(toolId: string, lang: AppLanguage): string {
  const canonical = TOOL_ID_ALIASES[toolId] || toolId;
  const entry = TOOL_TITLES[canonical];
  if (!entry) return lang === 'bn' ? 'পিডিএফ টুল' : 'PDF Tool';
  return entry[lang];
}

interface MergeSourceItem {
  id: string;
  name: string;
  pageCount: number;
  sizeBytes: number;
  pdfBytes: ArrayBuffer;
  source: 'recent' | 'device';
}

function parsePageRanges(input: string, maxPages: number): number[] {
  const pages: number[] = [];
  const seen = new Set<number>();
  input.split(',').forEach((part) => {
    const trimmed = part.trim();
    if (!trimmed) return;
    if (trimmed.includes('-')) {
      const [s, e] = trimmed.split('-').map((n) => parseInt(n, 10));
      if (Number.isFinite(s) && Number.isFinite(e)) {
        const step = s <= e ? 1 : -1;
        for (let p = s; step > 0 ? p <= e : p >= e; p += step) {
          if (p >= 1 && p <= maxPages && !seen.has(p)) {
            seen.add(p);
            pages.push(p);
          }
        }
      }
    } else {
      const n = parseInt(trimmed, 10);
      if (Number.isFinite(n) && n >= 1 && n <= maxPages && !seen.has(n)) {
        seen.add(n);
        pages.push(n);
      }
    }
  });
  return pages;
}

function formatPagesListAsRange(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  if (sorted.length === 0) return '';
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(', ');
}

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function sanitizeOutputFilename(raw: string, fallback: string, ext: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim();
  const base = cleaned || fallback;
  const suffix = ext.startsWith('.') ? ext : `.${ext}`;
  const lower = base.toLowerCase();
  return lower.endsWith(suffix.toLowerCase()) ? base : `${base}${suffix}`;
}

const BATCH_SUPPORTED_TOOLS = new Set([
  'compress',
  'rotate',
  'watermark',
  'protectVault',
  'flattenPdf',
  'sanitizePdf',
]);

export const ToolRunnerModal: React.FC<ToolRunnerModalProps> = ({
  toolId: rawToolId,
  language,
  docs,
  preselectedDocId,
  onClose,
  onSaveResultDoc,
  onUpdateExistingDoc,
  onOpenResultDoc,
}) => {
  const toolId = TOOL_ID_ALIASES[rawToolId] || rawToolId;
  const available = docs.filter((d) => !d.isTrashed && !d.isVaultLocked);
  const recentSorted = [...available].sort(
    (a, b) => (b.lastOpenedAt || b.updatedAt) - (a.lastOpenedAt || a.updatedAt)
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(
    preselectedDocId ? [preselectedDocId] : available[0] ? [available[0].id] : []
  );
  const [mergeQueue, setMergeQueue] = useState<MergeSourceItem[]>(() => {
    if (toolId === 'merge' && preselectedDocId) {
      const found = available.find((d) => d.id === preselectedDocId);
      if (found) {
        return [
          {
            id: found.id,
            name: found.name,
            pageCount: found.pageCount,
            sizeBytes: found.sizeBytes,
            pdfBytes: found.pdfBytes,
            source: 'recent',
          },
        ];
      }
    }
    return [];
  });
  const [mergeSearch, setMergeSearch] = useState('');
  const [resultDoc, setResultDoc] = useState<DocumentRecord | null>(null);
  const [resultZip, setResultZip] = useState<{ bytes: ArrayBuffer; name: string } | null>(null);
  const [resultOfficeFile, setResultOfficeFile] = useState<{
    bytes: ArrayBuffer;
    name: string;
    mime: string;
  } | null>(null);
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([]);
  const [running, setRunning] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [progressDetail, setProgressDetail] = useState<string>('');
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Tool parameters
  const [splitRange, setSplitRange] = useState('1');
  const [splitMode, setSplitMode] = useState<'custom' | 'odd' | 'even' | 'each-zip'>('custom');
  const [compressMode, setCompressMode] = useState<'smart-images' | 'object-streams' | 'raster-medium' | 'raster-compact' | 'target-size'>('smart-images');
  const [compressReport, setCompressReport] = useState<{
    origBytes: number;
    outBytes: number;
    vectorPreserved: boolean;
    imagesOptimized: number;
    achievedTarget: boolean;
  } | null>(null);
  const [protectMode, setProtectMode] = useState<'pdf-standard' | 'vault-aes'>('pdf-standard');
  const [protectCipher, setProtectCipher] = useState<PdfEncryptionCipher>('aes-256');
  const [ownerPasswordInput, setOwnerPasswordInput] = useState('');
  const [showOwnerPassword, setShowOwnerPassword] = useState(false);
  const [protectPermissions, setProtectPermissions] = useState<Required<PdfPermissionsOptions>>({
    allowPrint: true,
    allowCopy: true,
    allowModify: true,
    allowAnnotate: true,
  });
  const [targetKb, setTargetKb] = useState(500);
  const [exportImgFormat, setExportImgFormat] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png');
  const [exportDpi, setExportDpi] = useState<72 | 150 | 300 | 600>(150);
  const [exportImgQuality, setExportImgQuality] = useState(0.92);
  const [exportPageRangeInput, setExportPageRangeInput] = useState('');
  const [resultSingleImage, setResultSingleImage] = useState<{
    bytes: ArrayBuffer;
    name: string;
    mime: string;
  } | null>(null);
  const [rotateAngle, setRotateAngle] = useState(90);
  const [rotateScope, setRotateScope] = useState<'all' | 'specific'>('all');
  const [rotatePagesInput, setRotatePagesInput] = useState('1');
  const [cropTopPct, setCropTopPct] = useState(5);
  const [cropRightPct, setCropRightPct] = useState(5);
  const [cropBottomPct, setCropBottomPct] = useState(5);
  const [cropLeftPct, setCropLeftPct] = useState(5);
  const [cropScope, setCropScope] = useState<'all' | 'specific'>('all');
  const [cropPagesInput, setCropPagesInput] = useState('1');
  const [cropPreviewPage, setCropPreviewPage] = useState(1);
  const [cropPreviewUrl, setCropPreviewUrl] = useState<string | null>(null);
  const [cropPreviewLoading, setCropPreviewLoading] = useState(false);
  const [customOutputName, setCustomOutputName] = useState('');
  const [outputNameTouched, setOutputNameTouched] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [batchDocIds, setBatchDocIds] = useState<string[]>(
    preselectedDocId ? [preselectedDocId] : available[0] ? [available[0].id] : []
  );
  const [batchSearch, setBatchSearch] = useState('');
  const [targetPaperSize, setTargetPaperSize] = useState<PaperSizeKey>('A4');
  const [targetOrientation, setTargetOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [customWidthMm, setCustomWidthMm] = useState(210);
  const [customHeightMm, setCustomHeightMm] = useState(297);
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.25);
  const [watermarkColor, setWatermarkColor] = useState('#2563EB');
  const [watermarkFontSize, setWatermarkFontSize] = useState(46);
  const [watermarkAngle, setWatermarkAngle] = useState(45);
  const [pageNumPos, setPageNumPos] = useState<PageNumberPosition>('bottom-center');
  const [pageNumFormat, setPageNumFormat] = useState<'pageOfTotal' | 'slash' | 'number'>('pageOfTotal');
  const [pageNumStart, setPageNumStart] = useState(1);
  const [pageNumFontSize, setPageNumFontSize] = useState(10);
  const [pageNumSkipFirst, setPageNumSkipFirst] = useState(false);
  const [headerTxt, setHeaderTxt] = useState('');
  const [footerTxt, setFooterTxt] = useState('PDF MASTER Document');
  const [headerFooterAlign, setHeaderFooterAlign] = useState<'left' | 'center' | 'right'>('left');
  const [headerFooterFontSize, setHeaderFooterFontSize] = useState(9.5);
  const [headerFooterColor, setHeaderFooterColor] = useState('#475569');
  const [imageFitMode, setImageFitMode] = useState<ImageToPdfFitMode>('a4-fit');
  const [imageMarginPt, setImageMarginPt] = useState<0 | 16 | 24>(24);
  const [docxUseOcr, setDocxUseOcr] = useState(false);
  const [docxOcrLang, setDocxOcrLang] = useState<OcrLanguage>('eng+ben');
  const [docxLayoutMode, setDocxLayoutMode] = useState<'flowing' | 'exact'>('flowing');
  const [docxIncludeVisual, setDocxIncludeVisual] = useState(true);
  const [docxPageBreaks, setDocxPageBreaks] = useState(true);
  const [xlsxMergeSheets, setXlsxMergeSheets] = useState(false);
  const [xlsxTablesOnly, setXlsxTablesOnly] = useState(false);
  const [xlsxUseOcr, setXlsxUseOcr] = useState(false);
  const [xlsxOcrLang, setXlsxOcrLang] = useState<OcrLanguage>('eng+ben');
  const [pptxMode, setPptxMode] = useState<'editable' | 'visual'>('editable');
  const [pptxUseOcr, setPptxUseOcr] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [metaTitle, setMetaTitle] = useState('');
  const [metaAuthor, setMetaAuthor] = useState('');
  const [metaSubject, setMetaSubject] = useState('');
  const [metaKeywords, setMetaKeywords] = useState('');
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  // New pro tool parameters
  const [flattenStripLinks, setFlattenStripLinks] = useState(false);
  const [sanitizeMetadata, setSanitizeMetadata] = useState(true);
  const [sanitizeForms, setSanitizeForms] = useState(true);
  const [sanitizeOutline, setSanitizeOutline] = useState(true);
  const [sanitizeLinks, setSanitizeLinks] = useState(false);
  const [batesPrefix, setBatesPrefix] = useState('DOC-');
  const [batesSuffix, setBatesSuffix] = useState('');
  const [batesStart, setBatesStart] = useState(1);
  const [batesDigits, setBatesDigits] = useState(6);
  const [batesPosition, setBatesPosition] = useState<PageNumberPosition>('bottom-right');
  const [batesFontSize, setBatesFontSize] = useState(10);
  const [batesColor, setBatesColor] = useState('#1E3A5F');
  const [splitMaxMb, setSplitMaxMb] = useState(2);
  const [nUpLayout, setNUpLayout] = useState<NUpLayoutMode>('2-up');
  const [nUpPaperSize, setNUpPaperSize] = useState<PaperSizeKey>('A4');
  const [nUpOrientation, setNUpOrientation] = useState<'portrait' | 'landscape'>('landscape');
  const [nUpMarginPt, setNUpMarginPt] = useState(18);
  const [nUpDrawBorders, setNUpDrawBorders] = useState(true);
  // Enterprise security & archival state
  const [sigSignerName, setSigSignerName] = useState('Authorized Signer');
  const [sigSignerOrg, setSigSignerOrg] = useState('');
  const [sigReason, setSigReason] = useState('Document Approval & Integrity Seal');
  const [sigStampPage, setSigStampPage] = useState<'page1' | 'none'>('page1');
  const [sigVerifyResult, setSigVerifyResult] = useState<SignatureVerificationResult | null>(null);

  const [redactPage, setRedactPage] = useState(1);
  const [redactPreviewUrl, setRedactPreviewUrl] = useState<string | null>(null);
  const [redactPreviewLoading, setRedactPreviewLoading] = useState(false);
  const [redactBoxes, setRedactBoxes] = useState<TrueRedactionBox[]>([]);
  const [redactDragStart, setRedactDragStart] = useState<{ x: number; y: number } | null>(null);
  const [redactDraftBox, setRedactDraftBox] = useState<TrueRedactionBox | null>(null);

  const [pdfAReport, setPdfAReport] = useState<PdfAComplianceReport | null>(null);
  const [pdfAChecking, setPdfAChecking] = useState(false);
  const [pdfATitle, setPdfATitle] = useState('');
  const [pdfAAuthor, setPdfAAuthor] = useState('');

  const primaryDoc = available.find((d) => d.id === selectedIds[0]);
  const isBatchSupported =
    BATCH_SUPPORTED_TOOLS.has(toolId) &&
    !(toolId === 'protectVault' && protectMode === 'vault-aes');
  const batchDocs = available.filter((d) => batchDocIds.includes(d.id));

  useEffect(() => {
    setResultMsg(null);
    setErrorMsg(null);
    setResultDoc(null);
    setResultZip(null);
    setResultOfficeFile(null);
    setResultSingleImage(null);
    setCompressReport(null);
    setPreviewUrls([]);
    setCropPreviewPage(1);
    setBatchMode(false);
    setOutputNameTouched(false);
    setUploadedFiles([]);
    setRecentExternalDocId('');
    setProgressPct(null);
    setProgressDetail('');
    setRunning(false);
    const nextPrimaryId = preselectedDocId
      ? [preselectedDocId]
      : available[0]
      ? [available[0].id]
      : [];
    setSelectedIds(nextPrimaryId);
    setBatchDocIds(nextPrimaryId);
    if (toolId === 'merge' && preselectedDocId) {
      const found = available.find((d) => d.id === preselectedDocId);
      setMergeQueue(
        found
          ? [
              {
                id: found.id,
                name: found.name,
                pageCount: found.pageCount,
                sizeBytes: found.sizeBytes,
                pdfBytes: found.pdfBytes,
                source: 'recent',
              },
            ]
          : []
      );
    } else if (toolId !== 'merge') {
      setMergeQueue([]);
    }
  }, [toolId, preselectedDocId]);

  useEffect(() => {
    setCropPreviewPage(1);
    setRedactPage(1);
    setRedactBoxes([]);
    setRedactDraftBox(null);
    setOutputNameTouched(false);
  }, [primaryDoc?.id]);

  const safeCropPage = primaryDoc
    ? Math.max(1, Math.min(primaryDoc.pageCount || 1, cropPreviewPage))
    : 1;
  const safeRedactPage = primaryDoc
    ? Math.max(1, Math.min(primaryDoc.pageCount || 1, redactPage))
    : 1;

  useEffect(() => {
    if (toolId !== 'cropPdf' || !primaryDoc) {
      setCropPreviewUrl(null);
      return;
    }
    let active = true;
    setCropPreviewLoading(true);
    renderPageToDataUrl(primaryDoc.pdfBytes, safeCropPage, 1.1, 'image/jpeg')
      .then((url) => {
        if (active) setCropPreviewUrl(url);
      })
      .catch(() => {
        if (active) setCropPreviewUrl(null);
      })
      .finally(() => {
        if (active) setCropPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [toolId, primaryDoc?.id, primaryDoc?.pdfBytes, safeCropPage]);

  useEffect(() => {
    if (toolId !== 'trueRedact' || !primaryDoc) {
      setRedactPreviewUrl(null);
      return;
    }
    let active = true;
    setRedactPreviewLoading(true);
    renderPageToDataUrl(primaryDoc.pdfBytes, safeRedactPage, 1.25, 'image/jpeg')
      .then((url) => {
        if (active) setRedactPreviewUrl(url);
      })
      .catch(() => {
        if (active) setRedactPreviewUrl(null);
      })
      .finally(() => {
        if (active) setRedactPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [toolId, primaryDoc?.id, primaryDoc?.pdfBytes, safeRedactPage]);

  useEffect(() => {
    if (toolId === 'digitalSign' && primaryDoc) {
      verifyDigitalSignature(primaryDoc.pdfBytes, primaryDoc.digitalSignature)
        .then((res) => setSigVerifyResult(res))
        .catch(() => setSigVerifyResult(null));
    } else {
      setSigVerifyResult(null);
    }
  }, [toolId, primaryDoc?.id, primaryDoc?.pdfBytes, primaryDoc?.digitalSignature]);

  useEffect(() => {
    if (toolId === 'pdfAExport' && primaryDoc) {
      setPdfATitle(primaryDoc.name.replace(/\.pdf$/i, ''));
      setPdfAChecking(true);
      checkPdfACompliance(primaryDoc.pdfBytes)
        .then((rep) => setPdfAReport(rep))
        .catch(() => setPdfAReport(null))
        .finally(() => setPdfAChecking(false));
    } else {
      setPdfAReport(null);
    }
  }, [toolId, primaryDoc?.id, primaryDoc?.pdfBytes]);

  useEffect(() => {
    if (toolId === 'editMetadata' && primaryDoc) {
      getPdfDocumentInfo(primaryDoc.pdfBytes)
        .then((info) => {
          setMetaTitle(info.title || primaryDoc.name.replace(/\.pdf$/i, ''));
          setMetaAuthor(info.author || '');
          setMetaSubject(info.subject || '');
          setMetaKeywords(info.keywords || '');
        })
        .catch(() => {});
    }
  }, [toolId, primaryDoc?.id]);

  const needsExternalFile = [
    'imagesToPdf',
    'wordToPdf',
    'excelToPdf',
    'pptToPdf',
  ].includes(toolId);

  const [recentExternalDocId, setRecentExternalDocId] = useState<string>('');
  const [uploadedImageUrls, setUploadedImageUrls] = useState<string[]>([]);

  const parsedExportImagePages =
    toolId === 'extractImages' && primaryDoc && exportPageRangeInput.trim()
      ? parsePageRanges(exportPageRangeInput, primaryDoc.pageCount)
      : undefined;
  const isSingleImageExport = Boolean(
    toolId === 'extractImages' &&
      primaryDoc &&
      ((parsedExportImagePages && parsedExportImagePages.length === 1) ||
        (!exportPageRangeInput.trim() && primaryDoc.pageCount === 1))
  );
  const singleImgExt =
    exportImgFormat === 'image/jpeg' ? '.jpg' : exportImgFormat === 'image/webp' ? '.webp' : '.png';

  const expectedExt = (() => {
    if (toolId === 'extractImages') return isSingleImageExport ? singleImgExt : '.zip';
    if (toolId === 'split' && splitMode === 'each-zip') return '.zip';
    if (toolId === 'splitBySize') return '.zip';
    if (toolId === 'extractText') return '.txt';
    if (toolId === 'pdfToDocx') return '.docx';
    if (toolId === 'pdfToXlsx') return '.xlsx';
    if (toolId === 'pdfToPptx') return '.pptx';
    return '.pdf';
  })();

  const defaultOutputFilename = (() => {
    const baseDocName = primaryDoc?.name || 'Document.pdf';
    if (toolId === 'merge') return 'Merged_Document.pdf';
    if (toolId === 'split') {
      if (splitMode === 'each-zip') return baseDocName.replace(/\.pdf$/i, '_split_pages.zip');
      if (splitMode === 'odd') return baseDocName.replace(/\.pdf$/i, '_odd_pages.pdf');
      if (splitMode === 'even') return baseDocName.replace(/\.pdf$/i, '_even_pages.pdf');
      return baseDocName.replace(/\.pdf$/i, `_pages_${(splitRange || '1').replace(/\s+/g, '')}.pdf`);
    }
    if (toolId === 'splitBySize') return baseDocName.replace(/\.pdf$/i, `_split_${splitMaxMb}MB.zip`);
    if (toolId === 'nUpPrint') return baseDocName.replace(/\.pdf$/i, `_${nUpLayout}.pdf`);
    if (toolId === 'compress') return baseDocName.replace(/\.pdf$/i, '_compressed.pdf');
    if (toolId === 'rotate') return baseDocName.replace(/\.pdf$/i, `_rot${rotateAngle}.pdf`);
    if (toolId === 'cropPdf') return baseDocName.replace(/\.pdf$/i, '_cropped.pdf');
    if (toolId === 'pageSetup') return baseDocName.replace(/\.pdf$/i, `_${targetPaperSize}_${targetOrientation}.pdf`);
    if (toolId === 'watermark') return baseDocName.replace(/\.pdf$/i, '_watermarked.pdf');
    if (toolId === 'pageNumbers') return baseDocName.replace(/\.pdf$/i, '_numbered.pdf');
    if (toolId === 'batesNumbering') return baseDocName.replace(/\.pdf$/i, '_bates.pdf');
    if (toolId === 'headerFooter') return baseDocName.replace(/\.pdf$/i, '_headers.pdf');
    if (toolId === 'flattenPdf') return baseDocName.replace(/\.pdf$/i, '_flattened.pdf');
    if (toolId === 'sanitizePdf') return baseDocName.replace(/\.pdf$/i, '_sanitized.pdf');
    if (toolId === 'protectVault') return baseDocName.replace(/\.pdf$/i, '_protected.pdf');
    if (toolId === 'unlockPdf') {
      const src = uploadedFiles[0]?.name || baseDocName;
      return src.replace(/\.pdf$/i, '_unlocked.pdf');
    }
    if (toolId === 'extractImages') {
      if (isSingleImageExport) {
        const pNum = parsedExportImagePages?.[0] ?? 1;
        return baseDocName.replace(/\.pdf$/i, `_page_${pNum}${singleImgExt}`);
      }
      return baseDocName.replace(/\.pdf$/i, '_pages.zip');
    }
    if (toolId === 'extractText') return baseDocName.replace(/\.pdf$/i, '.txt');
    if (toolId === 'repairPdf') return baseDocName.replace(/\.pdf$/i, '_repaired.pdf');
    if (toolId === 'imagesToPdf') {
      const rDoc = available.find((d) => d.id === recentExternalDocId);
      return uploadedFiles.length > 0
        ? 'Images_Document.pdf'
        : rDoc
        ? rDoc.name.replace(/\.pdf$/i, '_images.pdf')
        : 'Images_Document.pdf';
    }
    if (toolId === 'pdfToDocx') return baseDocName.replace(/\.pdf$/i, '.docx');
    if (toolId === 'pdfToXlsx') return baseDocName.replace(/\.pdf$/i, '.xlsx');
    if (toolId === 'pdfToPptx') return baseDocName.replace(/\.pdf$/i, '.pptx');
    if (toolId === 'wordToPdf' || toolId === 'excelToPdf' || toolId === 'pptToPdf') {
      const f = uploadedFiles[0];
      if (f) return f.name.replace(/\.(docx?|xlsx?|csv|pptx?)$/i, '.pdf');
      const rDoc = available.find((d) => d.id === recentExternalDocId);
      return rDoc ? rDoc.name.replace(/\.pdf$/i, '_converted.pdf') : 'Converted_Document.pdf';
    }
    if (toolId === 'digitalSign') return baseDocName.replace(/\.pdf$/i, '_signed.pdf');
    if (toolId === 'trueRedact') return baseDocName.replace(/\.pdf$/i, '_redacted.pdf');
    if (toolId === 'pdfAExport') return baseDocName.replace(/\.pdf$/i, '_pdfa2b.pdf');
    return baseDocName;
  })();

  useEffect(() => {
    if (!outputNameTouched) {
      setCustomOutputName(defaultOutputFilename);
    }
  }, [defaultOutputFilename, outputNameTouched]);

  const resolveOutputFilename = (fallback: string, ext = expectedExt) =>
    sanitizeOutputFilename(customOutputName, fallback, ext);

  useEffect(() => {
    if (toolId !== 'imagesToPdf' || uploadedFiles.length === 0) {
      setUploadedImageUrls([]);
      return;
    }
    const urls = uploadedFiles.slice(0, 24).map((f) => URL.createObjectURL(f));
    setUploadedImageUrls(urls);
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [toolId, uploadedFiles]);

  const handleImportMergePdfs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setErrorMsg(null);
    const added: MergeSourceItem[] = [];
    for (const file of files) {
      try {
        const buf = await file.arrayBuffer();
        const info = await getPdfDocumentInfo(buf).catch(() => ({ pageCount: 1 }));
        added.push({
          id: `dev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          pageCount: info.pageCount,
          sizeBytes: buf.byteLength,
          pdfBytes: cloneBuffer(buf),
          source: 'device',
        });
      } catch {
        setErrorMsg(
          language === 'bn'
            ? `${file.name} ফাইলটি PDF হিসেবে পড়া যায়নি।`
            : `Could not read ${file.name} as a PDF.`
        );
      }
    }
    if (added.length > 0) {
      setMergeQueue((prev) => [...prev, ...added]);
    }
    e.target.value = '';
  };

  const toggleRecentInMerge = (d: DocumentRecord) => {
    setMergeQueue((prev) => {
      const exists = prev.some((item) => item.id === d.id);
      if (exists) {
        return prev.filter((item) => item.id !== d.id);
      }
      return [
        ...prev,
        {
          id: d.id,
          name: d.name,
          pageCount: d.pageCount,
          sizeBytes: d.sizeBytes,
          pdfBytes: d.pdfBytes,
          source: 'recent',
        },
      ];
    });
  };

  const moveMergeItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= mergeQueue.length) return;
    setMergeQueue((prev) => {
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const moveUploadedFile = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= uploadedFiles.length) return;
    setUploadedFiles((prev) => {
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const saveNewPdf = async (
    bytes: ArrayBuffer,
    name: string,
    origin: DocumentRecord['origin'],
    note: string,
    pageCountOverride?: number
  ): Promise<DocumentRecord> => {
    const info = pageCountOverride
      ? { pageCount: pageCountOverride }
      : await getPdfDocumentInfo(bytes).catch(() => ({ pageCount: 1 }));
    const thumb = await renderPageThumbnail(bytes, 1, 200).catch(() => undefined);
    const now = Date.now();
    const record: DocumentRecord = {
      id: `doc_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      origin,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
      sizeBytes: bytes.byteLength,
      pageCount: info.pageCount,
      isStarred: false,
      isShared: false,
      isTrashed: false,
      folderId: null,
      thumbnailDataUrl: thumb,
      pdfBytes: cloneBuffer(bytes),
      versions: [
        {
          id: `ver_${now}`,
          timestamp: now,
          note,
          sizeBytes: bytes.byteLength,
          pdfBytes: cloneBuffer(bytes),
        },
      ],
    };
    await onSaveResultDoc(record);
    setResultDoc(record);
    return record;
  };

  const handleRun = async () => {
    setRunning(true);
    setProgressPct(null);
    setProgressDetail('');
    setErrorMsg(null);
    setResultMsg(null);
    setResultDoc(null);
    setResultZip(null);
    setResultOfficeFile(null);
    setResultSingleImage(null);
    setCompressReport(null);
    setPreviewUrls([]);

    const reportProgress = (pct: number, detail?: string) => {
      setProgressPct(Math.max(0, Math.min(100, Math.round(pct))));
      if (detail !== undefined) setProgressDetail(detail);
    };

    try {
      if (isBatchSupported && batchMode) {
        if (batchDocs.length === 0) {
          throw new Error(
            language === 'bn'
              ? 'ব্যাচ প্রসেসিংয়ের জন্য কমপক্ষে ১টি পিডিএফ নির্বাচন করুন।'
              : 'Select at least 1 PDF for Batch processing.'
          );
        }
        if (toolId === 'watermark' && !watermarkText.trim()) {
          throw new Error(
            language === 'bn' ? 'ওয়াটারমার্ক টেক্সট লিখুন।' : 'Enter watermark text before applying.'
          );
        }
        if (toolId === 'protectVault' && passwordInput.length < 4) {
          throw new Error(
            language === 'bn'
              ? 'কমপক্ষে ৪ অক্ষরের পাসওয়ার্ড দিন।'
              : 'Enter a password (min 4 characters).'
          );
        }

        const batchZip = new JSZip();
        const usedZipNames = new Set<string>();
        let totalOrigBytes = 0;
        let totalOutBytes = 0;
        let batchImagesOptimized = 0;
        let batchVectorPreserved = true;
        let batchAchievedTarget = true;
        let lastCreatedDoc: DocumentRecord | null = null;

        for (let bIdx = 0; bIdx < batchDocs.length; bIdx++) {
          const docItem = batchDocs[bIdx];
          reportProgress(
            Math.round((bIdx / Math.max(1, batchDocs.length)) * 90),
            `${bIdx + 1} / ${batchDocs.length} · ${docItem.name}`
          );
          totalOrigBytes += docItem.sizeBytes;
          let outBytes: ArrayBuffer;
          let outName: string;
          let note: string;

          if (toolId === 'compress') {
            const safeTargetKb = Math.max(40, Math.min(25000, Number(targetKb) || 500));
            const res = await compressPdfWithReport(
              docItem.pdfBytes,
              compressMode,
              compressMode === 'target-size' ? safeTargetKb * 1024 : undefined
            );
            outBytes = res.bytes;
            batchImagesOptimized += res.imagesOptimized;
            if (!res.vectorPreserved) batchVectorPreserved = false;
            if (!res.achievedTarget) batchAchievedTarget = false;
            outName = docItem.name.replace(/\.pdf$/i, '_compressed.pdf');
            note = compressMode === 'target-size' ? `Target <= ${safeTargetKb} KB` : `Compressed (${compressMode})`;
          } else if (toolId === 'rotate') {
            const targetPages =
              rotateScope === 'specific'
                ? parsePageRanges(rotatePagesInput, docItem.pageCount)
                : undefined;
            const effectivePages =
              rotateScope === 'specific' && (!targetPages || targetPages.length === 0)
                ? [1]
                : targetPages;
            outBytes = await rotateAllPages(docItem.pdfBytes, rotateAngle, effectivePages);
            outName = docItem.name.replace(/\.pdf$/i, `_rot${rotateAngle}.pdf`);
            note = effectivePages
              ? `Rotated ${effectivePages.length} page(s) by ${rotateAngle}°`
              : `Rotated all pages ${rotateAngle}°`;
          } else if (toolId === 'watermark') {
            outBytes = await addWatermarkToPdf(docItem.pdfBytes, {
              text: watermarkText.trim(),
              opacity: watermarkOpacity,
              fontSize: watermarkFontSize,
              color: watermarkColor,
              angle: watermarkAngle,
            });
            outName = docItem.name.replace(/\.pdf$/i, '_watermarked.pdf');
            note = 'Added watermark';
          } else if (toolId === 'flattenPdf') {
            outBytes = await flattenPdfBytes(docItem.pdfBytes, {
              stripLinks: flattenStripLinks,
            });
            outName = docItem.name.replace(/\.pdf$/i, '_flattened.pdf');
            note = 'Flattened interactive forms & annotations';
          } else if (toolId === 'sanitizePdf') {
            outBytes = await sanitizePdfBytes(docItem.pdfBytes, {
              stripMetadata: sanitizeMetadata,
              flattenForms: sanitizeForms,
              stripOutline: sanitizeOutline,
              stripLinks: sanitizeLinks,
            });
            outName = docItem.name.replace(/\.pdf$/i, '_sanitized.pdf');
            note = 'Sanitized hidden metadata & scripts';
          } else {
            outBytes = await encryptPdfWithPassword(
              docItem.pdfBytes,
              passwordInput,
              ownerPasswordInput.trim() || undefined,
              {
                cipher: protectCipher,
                permissions: protectPermissions,
              }
            );
            outName = docItem.name.replace(/\.pdf$/i, '_protected.pdf');
            note = `Password-protected PDF (${protectCipher.toUpperCase()})`;
          }

          totalOutBytes += outBytes.byteLength;
          lastCreatedDoc = await saveNewPdf(
            outBytes,
            outName,
            'edited',
            note,
            toolId === 'protectVault' ? docItem.pageCount : undefined
          );

          let zipEntryName = outName;
          let dupIndex = 2;
          while (usedZipNames.has(zipEntryName.toLowerCase())) {
            zipEntryName = outName.replace(/\.pdf$/i, `_${dupIndex}.pdf`);
            dupIndex += 1;
          }
          usedZipNames.add(zipEntryName.toLowerCase());
          batchZip.file(zipEntryName, cloneBuffer(outBytes));
        }

        reportProgress(95, 'Creating ZIP archive...');

        if (toolId === 'protectVault') {
          setPasswordInput('');
          setOwnerPasswordInput('');
        }
        if (batchDocs.length === 1 && lastCreatedDoc) {
          setResultDoc(lastCreatedDoc);
        } else {
          setResultDoc(null);
        }
        const zipBuf = await batchZip.generateAsync({ type: 'arraybuffer' });
        const zipName = `Batch_${toolId}_${new Date().toISOString().slice(0, 10)}.zip`;
        setResultZip({ bytes: zipBuf, name: zipName });
        await saveBufferToDeviceStorage(zipBuf, zipName, 'application/zip');

        if (toolId === 'compress') {
          setCompressReport({
            origBytes: totalOrigBytes,
            outBytes: totalOutBytes,
            vectorPreserved: batchVectorPreserved,
            imagesOptimized: batchImagesOptimized,
            achievedTarget: batchAchievedTarget,
          });
          const pct = Math.max(
            0,
            Math.round(((totalOrigBytes - totalOutBytes) / Math.max(1, totalOrigBytes)) * 100)
          );
          setResultMsg(
            language === 'bn'
              ? `ব্যাচ কমপ্রেস সম্পন্ন: ${batchDocs.length}টি ফাইল ${formatBytes(totalOrigBytes)} থেকে ${formatBytes(totalOutBytes)} (${pct}% কমেছে), ভল্ট ও ZIP-এ সেভ হয়েছে।`
              : `Batch complete: ${batchDocs.length} PDF(s) compressed from ${formatBytes(totalOrigBytes)} to ${formatBytes(totalOutBytes)} (${pct}% smaller), saved to Vault & ZIP.`
          );
        } else {
          setResultMsg(
            language === 'bn'
              ? `ব্যাচ প্রসেস সম্পন্ন: ${batchDocs.length}টি পিডিএফ ভল্টে সেভ এবং ${zipName} তৈরি হয়েছে।`
              : `Batch complete: ${batchDocs.length} PDF(s) processed, saved to Vault, and bundled into ${zipName}.`
          );
        }
        return;
      }

      if (toolId === 'merge') {
        if (mergeQueue.length < 2) {
          throw new Error(
            language === 'bn'
              ? 'মার্জ করতে কমপক্ষে ২টি পিডিএফ (ডিভাইস বা রিসেন্ট ফাইল থেকে) নির্বাচন করুন।'
              : 'Add at least 2 PDFs from Device Storage or Recent Files to merge.'
          );
        }
        const buffers = mergeQueue.map((item) => item.pdfBytes);
        const merged = await mergePdfs(buffers);
        const outName = resolveOutputFilename(`Merged_${Date.now().toString().slice(-4)}.pdf`, '.pdf');
        await saveNewPdf(merged, outName, 'edited', `Merged ${buffers.length} PDFs`);
        const totalPages = mergeQueue.reduce((acc, m) => acc + m.pageCount, 0);
        setResultMsg(
          language === 'bn'
            ? `${buffers.length}টি পিডিএফ (${totalPages} পৃষ্ঠা) সফলভাবে মার্জ ও সেভ হয়েছে (${formatBytes(merged.byteLength)})।`
            : `Merged ${buffers.length} PDFs (${totalPages} pages) successfully (${formatBytes(merged.byteLength)}).`
        );
      } else if (toolId === 'split') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'স্প্লিট করতে একটি পিডিএফ বাছুন।' : 'Select a PDF to split.');
        }
        if (splitMode === 'each-zip') {
          const allPages = Array.from({ length: primaryDoc.pageCount }, (_, i) => i + 1);
          const zipBytes = await splitPdfPagesAsZip(
            primaryDoc.pdfBytes,
            allPages,
            primaryDoc.name,
            reportProgress
          );
          const zipName = resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_split_pages.zip'), '.zip');
          await saveBufferToDeviceStorage(zipBytes, zipName, 'application/zip');
          setResultZip({ bytes: zipBytes, name: zipName });
          setResultMsg(
            language === 'bn'
              ? `${primaryDoc.pageCount}টি আলাদা পিডিএফ পৃষ্ঠা ZIP হিসেবে তৈরি ও সেভ হয়েছে।`
              : `Split all ${primaryDoc.pageCount} page(s) into individual PDFs inside ${zipName}.`
          );
        } else {
          const pagesToKeep =
            splitMode === 'odd'
              ? Array.from({ length: primaryDoc.pageCount }, (_, i) => i + 1).filter((p) => p % 2 === 1)
              : splitMode === 'even'
              ? Array.from({ length: primaryDoc.pageCount }, (_, i) => i + 1).filter((p) => p % 2 === 0)
              : parsePageRanges(splitRange, primaryDoc.pageCount);
          if (!pagesToKeep.length) {
            throw new Error(
              language === 'bn'
                ? `1 থেকে ${primaryDoc.pageCount} এর মধ্যে সঠিক পৃষ্ঠা নম্বর লিখুন।`
                : `Enter valid page numbers between 1 and ${primaryDoc.pageCount}.`
            );
          }
          const splitBytes = await splitPdfByRanges(primaryDoc.pdfBytes, pagesToKeep);
          const suffix =
            splitMode === 'odd'
              ? '_odd_pages.pdf'
              : splitMode === 'even'
              ? '_even_pages.pdf'
              : `_pages_${splitRange.replace(/\s+/g, '')}.pdf`;
          await saveNewPdf(
            splitBytes,
            resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, suffix), '.pdf'),
            'edited',
            `Split ${pagesToKeep.length} page(s)`
          );
          setResultMsg(
            language === 'bn'
              ? `${pagesToKeep.length}টি পৃষ্ঠা আলাদা করে নতুন পিডিএফ সেভ হয়েছে।`
              : `Created split PDF with ${pagesToKeep.length} page(s).`
          );
        }
      } else if (toolId === 'splitBySize') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'ভাগ করতে একটি পিডিএফ বাছুন।' : 'Select a PDF to split.');
        }
        const safeMb = Math.max(0.1, Math.min(100, Number(splitMaxMb) || 2));
        reportProgress(25, language === 'bn' ? 'সাইজ হিসাব করা হচ্ছে...' : 'Partitioning PDF by size...');
        const parts = await splitPdfByMaxSize(primaryDoc.pdfBytes, Math.round(safeMb * 1024 * 1024));
        const cleanBase = primaryDoc.name.replace(/\.pdf$/i, '');
        if (parts.length <= 1) {
          const out = parts[0] || cloneBuffer(primaryDoc.pdfBytes);
          await saveNewPdf(out, `${cleanBase}_part1.pdf`, 'edited', `Within ${safeMb} MB limit`);
          setResultMsg(
            language === 'bn'
              ? `ফাইলটি ইতোমধ্যে ${safeMb} MB-এর কম (${formatBytes(out.byteLength)}) — ১টি অংশ হিসেবে সেভ হয়েছে।`
              : `PDF fits within ${safeMb} MB (${formatBytes(out.byteLength)}) — saved as 1 file.`
          );
        } else {
          const zip = new JSZip();
          parts.forEach((pBuf, idx) => {
            reportProgress(
              45 + Math.round(((idx + 1) / parts.length) * 45),
              `Part ${idx + 1} / ${parts.length}`
            );
            zip.file(`${cleanBase}_part${idx + 1}.pdf`, cloneBuffer(pBuf));
          });
          reportProgress(94, 'Archiving ZIP...');
          const zipBuf = await zip.generateAsync({ type: 'arraybuffer' });
          const zipName = resolveOutputFilename(`${cleanBase}_split_${safeMb}MB.zip`, '.zip');
          setResultZip({ bytes: zipBuf, name: zipName });
          await saveBufferToDeviceStorage(zipBuf, zipName, 'application/zip');
          setResultMsg(
            language === 'bn'
              ? `${parts.length}টি অংশে ভাগ হয়ে ${zipName} তৈরি ও সেভ হয়েছে।`
              : `Split into ${parts.length} parts under ${safeMb} MB each inside ${zipName}.`
          );
        }
      } else if (toolId === 'nUpPrint') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'একটি পিডিএফ বাছুন।' : 'Select a PDF.');
        }
        reportProgress(35, language === 'bn' ? 'শিট সাজানো হচ্ছে...' : 'Imposing vector sheets...');
        const out = await imposePdfNUp(primaryDoc.pdfBytes, {
          layout: nUpLayout,
          paperSize: nUpPaperSize,
          orientation: nUpOrientation,
          marginPt: nUpMarginPt,
          drawBorders: nUpDrawBorders,
        });
        const outInfo = await getPdfDocumentInfo(out).catch(() => ({ pageCount: 1 }));
        await saveNewPdf(
          out,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, `_${nUpLayout}.pdf`), '.pdf'),
          'edited',
          `Imposed (${nUpLayout} · ${nUpPaperSize})`,
          outInfo.pageCount
        );
        setResultMsg(
          language === 'bn'
            ? `${nUpLayout.toUpperCase()} লেআউটে ${outInfo.pageCount}টি প্রিন্ট শিট তৈরি ও ভল্টে সেভ হয়েছে।`
            : `Created ${outInfo.pageCount} ${nUpLayout} print sheet(s) (${nUpPaperSize} ${nUpOrientation}).`
        );
      } else if (toolId === 'compress') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'কমপ্রেস করতে একটি পিডিএফ বাছুন।' : 'Select a PDF to compress.');
        }
        const safeTargetKb = Math.max(40, Math.min(25000, Number(targetKb) || 500));
        const {
          bytes: compressed,
          achievedTarget,
          vectorPreserved,
          imagesOptimized,
        } = await compressPdfWithReport(
          primaryDoc.pdfBytes,
          compressMode,
          compressMode === 'target-size' ? safeTargetKb * 1024 : undefined
        );
        setCompressReport({
          origBytes: primaryDoc.sizeBytes,
          outBytes: compressed.byteLength,
          vectorPreserved,
          imagesOptimized,
          achievedTarget,
        });
        await saveNewPdf(
          compressed,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_compressed.pdf'), '.pdf'),
          'edited',
          compressMode === 'target-size' ? `Target <= ${safeTargetKb} KB` : `Compressed (${compressMode})`
        );
        const pct = Math.max(
          0,
          Math.round(((primaryDoc.sizeBytes - compressed.byteLength) / primaryDoc.sizeBytes) * 100)
        );
        if (compressMode === 'target-size' && !achievedTarget) {
          setResultMsg(
            language === 'bn'
              ? `সর্বোচ্চ কমপ্রেস করে ${formatBytes(primaryDoc.sizeBytes)} থেকে ${formatBytes(compressed.byteLength)} করা হয়েছে (টার্গেট ${safeTargetKb} KB-এর চেয়ে কিছু বড়)।`
              : `Compressed from ${formatBytes(primaryDoc.sizeBytes)} to ${formatBytes(compressed.byteLength)} (closest achievable above ${safeTargetKb} KB target).`
          );
        } else {
          setResultMsg(
            language === 'bn'
              ? `${formatBytes(primaryDoc.sizeBytes)} থেকে ${formatBytes(compressed.byteLength)} হয়েছে (${pct}% কমেছে)।`
              : `Compressed from ${formatBytes(primaryDoc.sizeBytes)} to ${formatBytes(compressed.byteLength)} (${pct}% smaller).`
          );
        }
      } else if (toolId === 'rotate') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'ঘোরাতে একটি পিডিএফ বাছুন।' : 'Select a PDF to rotate.');
        }
        const targetPages =
          rotateScope === 'specific'
            ? parsePageRanges(rotatePagesInput, primaryDoc.pageCount)
            : undefined;
        if (rotateScope === 'specific' && (!targetPages || targetPages.length === 0)) {
          throw new Error(
            language === 'bn'
              ? `1 থেকে ${primaryDoc.pageCount} এর মধ্যে সঠিক পৃষ্ঠা নম্বর লিখুন।`
              : `Enter valid page numbers between 1 and ${primaryDoc.pageCount}.`
          );
        }
        const out = await rotateAllPages(primaryDoc.pdfBytes, rotateAngle, targetPages);
        await saveNewPdf(
          out,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, `_rot${rotateAngle}.pdf`), '.pdf'),
          'edited',
          targetPages
            ? `Rotated ${targetPages.length} page(s) by ${rotateAngle}°`
            : `Rotated all pages ${rotateAngle}°`
        );
        setResultMsg(
          language === 'bn'
            ? `${targetPages ? `${targetPages.length}টি পৃষ্ঠা` : 'সব পৃষ্ঠা'} ${rotateAngle}° ঘোরানো ও সেভ হয়েছে।`
            : `Saved rotated PDF (${rotateAngle}°${targetPages ? `, ${targetPages.length} page(s)` : ''}).`
        );
      } else if (toolId === 'cropPdf') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'ক্রপ করতে একটি পিডিএফ বাছুন।' : 'Select a PDF to crop.');
        }
        if (cropLeftPct + cropRightPct >= 90 || cropTopPct + cropBottomPct >= 90) {
          throw new Error(
            language === 'bn'
              ? 'ক্রপ মার্জিন খুব বেশি বড় — অন্তত ১০% জায়গা খোলা রাখুন।'
              : 'Crop margins are too large — keep at least 10% of the page area.'
          );
        }
        const targetPages =
          cropScope === 'specific'
            ? parsePageRanges(cropPagesInput, primaryDoc.pageCount)
            : undefined;
        if (cropScope === 'specific' && (!targetPages || targetPages.length === 0)) {
          throw new Error(
            language === 'bn'
              ? `1 থেকে ${primaryDoc.pageCount} এর মধ্যে সঠিক পৃষ্ঠা নম্বর লিখুন।`
              : `Enter valid page numbers between 1 and ${primaryDoc.pageCount}.`
          );
        }
        const out = await cropPdfPages(
          primaryDoc.pdfBytes,
          {
            topPct: cropTopPct / 100,
            rightPct: cropRightPct / 100,
            bottomPct: cropBottomPct / 100,
            leftPct: cropLeftPct / 100,
          },
          targetPages
        );
        await saveNewPdf(
          out,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_cropped.pdf'), '.pdf'),
          'edited',
          targetPages ? `Cropped ${targetPages.length} page(s)` : 'Cropped all pages'
        );
        setResultMsg(
          language === 'bn'
            ? `${targetPages ? `${targetPages.length}টি পৃষ্ঠা` : 'সব পৃষ্ঠা'} সফলভাবে ক্রপ ও সেভ হয়েছে।`
            : `Cropped ${targetPages ? `${targetPages.length} page(s)` : 'all pages'} and saved as new PDF.`
        );
      } else if (toolId === 'pageSetup') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'রিসাইজ করতে একটি পিডিএফ বাছুন।' : 'Select a PDF to resize.');
        }
        const out = await resizePdfPages(
          primaryDoc.pdfBytes,
          targetPaperSize,
          targetOrientation,
          customWidthMm,
          customHeightMm
        );
        await saveNewPdf(
          out,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, `_${targetPaperSize}_${targetOrientation}.pdf`), '.pdf'),
          'edited',
          `Changed page size to ${targetPaperSize} (${targetOrientation})`
        );
        setResultMsg(
          language === 'bn'
            ? `পেজ সাইজ ${targetPaperSize} (${targetOrientation}) হিসেবে সেভ হয়েছে।`
            : `Saved resized PDF (${targetPaperSize} · ${targetOrientation}).`
        );
      } else if (toolId === 'watermark') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'একটি পিডিএফ নির্বাচন করুন।' : 'Select a PDF.');
        }
        if (!watermarkText.trim()) {
          throw new Error(
            language === 'bn' ? 'ওয়াটারমার্ক টেক্সট লিখুন।' : 'Enter watermark text before applying.'
          );
        }
        const out = await addWatermarkToPdf(primaryDoc.pdfBytes, {
          text: watermarkText.trim(),
          opacity: watermarkOpacity,
          fontSize: watermarkFontSize,
          color: watermarkColor,
          angle: watermarkAngle,
        });
        await saveNewPdf(
          out,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_watermarked.pdf'), '.pdf'),
          'edited',
          'Added watermark'
        );
        setResultMsg(
          language === 'bn'
            ? 'ওয়াটারমার্ক যোগ করে নতুন পিডিএফ সেভ হয়েছে।'
            : 'Watermark applied and saved as new PDF.'
        );
      } else if (toolId === 'pageNumbers') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'একটি পিডিএফ নির্বাচন করুন।' : 'Select a PDF.');
        }
        const out = await addPageNumbersToPdf(primaryDoc.pdfBytes, pageNumPos, pageNumFormat, {
          startNumber: pageNumStart,
          skipFirstPage: pageNumSkipFirst,
          fontSize: pageNumFontSize,
        });
        await saveNewPdf(
          out,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_numbered.pdf'), '.pdf'),
          'edited',
          'Added page numbers'
        );
        setResultMsg(
          language === 'bn'
            ? 'পৃষ্ঠা নম্বর সফলভাবে যোগ ও সেভ হয়েছে।'
            : 'Page numbers added and saved.'
        );
      } else if (toolId === 'headerFooter') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'একটি পিডিএফ নির্বাচন করুন।' : 'Select a PDF.');
        }
        if (!headerTxt.trim() && !footerTxt.trim()) {
          throw new Error(
            language === 'bn'
              ? 'কমপক্ষে হেডার অথবা ফুটারের লেখা দিন।'
              : 'Enter header text, footer text, or both.'
          );
        }
        const out = await addHeaderFooterToPdf(primaryDoc.pdfBytes, headerTxt, footerTxt, {
          align: headerFooterAlign,
          fontSize: headerFooterFontSize,
          color: headerFooterColor,
        });
        await saveNewPdf(
          out,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_headers.pdf'), '.pdf'),
          'edited',
          'Added header/footer'
        );
        setResultMsg(
          language === 'bn'
            ? 'হেডার ও ফুটার সফলভাবে যোগ ও সেভ হয়েছে।'
            : 'Header and footer applied and saved.'
        );
      } else if (toolId === 'batesNumbering') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'একটি পিডিএফ নির্বাচন করুন।' : 'Select a PDF.');
        }
        const out = await applyBatesNumberingToPdf(primaryDoc.pdfBytes, {
          prefix: batesPrefix,
          suffix: batesSuffix,
          startNumber: batesStart,
          digits: batesDigits,
          position: batesPosition,
          fontSize: batesFontSize,
          color: batesColor,
        });
        await saveNewPdf(
          out,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_bates.pdf'), '.pdf'),
          'edited',
          `Bates stamped (${batesPrefix}${String(batesStart).padStart(batesDigits, '0')}${batesSuffix})`
        );
        setResultMsg(
          language === 'bn'
            ? 'সব পৃষ্ঠায় ধারাবাহিক বেটস নম্বর সফলভাবে যোগ হয়েছে।'
            : 'Sequential Bates stamps applied across all pages.'
        );
      } else if (toolId === 'flattenPdf') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'একটি পিডিএফ নির্বাচন করুন।' : 'Select a PDF.');
        }
        const out = await flattenPdfBytes(primaryDoc.pdfBytes, {
          stripLinks: flattenStripLinks,
        });
        await saveNewPdf(
          out,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_flattened.pdf'), '.pdf'),
          'edited',
          'Flattened interactive forms & markups'
        );
        setResultMsg(
          language === 'bn'
            ? 'সব ফর্ম ফিল্ড, স্বাক্ষর ও টীকা স্থায়ী ভেক্টর কন্টেন্টে ফ্ল্যাটেন হয়েছে।'
            : 'All interactive form fields and markups are now permanently flattened.'
        );
      } else if (toolId === 'sanitizePdf') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'একটি পিডিএফ নির্বাচন করুন।' : 'Select a PDF.');
        }
        const out = await sanitizePdfBytes(primaryDoc.pdfBytes, {
          stripMetadata: sanitizeMetadata,
          flattenForms: sanitizeForms,
          stripOutline: sanitizeOutline,
          stripLinks: sanitizeLinks,
        });
        await saveNewPdf(
          out,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_sanitized.pdf'), '.pdf'),
          'edited',
          'Sanitized metadata, forms & scripts'
        );
        setResultMsg(
          language === 'bn'
            ? 'ডকুমেন্টের গোপন মেটাডাটা, ফর্ম ও অ্যাকশন স্ক্রিপ্ট পরিষ্কার করা হয়েছে।'
            : 'Sensitive metadata, hidden streams, and interactive scripts purged cleanly.'
        );
      } else if (toolId === 'protectVault') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'একটি পিডিএফ নির্বাচন করুন।' : 'Select a PDF.');
        }
        if (passwordInput.length < 4) {
          throw new Error(
            language === 'bn'
              ? 'কমপক্ষে ৪ অক্ষরের পাসওয়ার্ড দিন।'
              : 'Enter a password (min 4 characters).'
          );
        }
        if (protectMode === 'pdf-standard') {
          const protectedBytes = await encryptPdfWithPassword(
            primaryDoc.pdfBytes,
            passwordInput,
            ownerPasswordInput.trim() || undefined,
            {
              cipher: protectCipher,
              permissions: protectPermissions,
            }
          );
          const outName = resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_protected.pdf'), '.pdf');
          const cipherLabel = protectCipher.toUpperCase();
          await saveNewPdf(
            protectedBytes,
            outName,
            'edited',
            `Password-protected PDF (${cipherLabel})`,
            primaryDoc.pageCount
          );
          setPasswordInput('');
          setOwnerPasswordInput('');
          setResultMsg(
            language === 'bn'
              ? `${cipherLabel} স্ট্যান্ডার্ড পাসওয়ার্ডসহ সুরক্ষিত পিডিএফ (${outName}) তৈরি হয়েছে — Chrome, Adobe, Android ও Windows-এ পাসওয়ার্ড চাইবে।`
              : `Created ${cipherLabel} password-protected PDF (${outName}) — works in Chrome, Adobe, Android & Windows.`
          );
        } else {
          const { encrypted, saltB64, ivB64 } = await encryptVaultBytes(
            primaryDoc.pdfBytes,
            passwordInput
          );
          await onUpdateExistingDoc({
            ...primaryDoc,
            isVaultLocked: true,
            vaultSalt: saltB64,
            vaultIv: ivB64,
            pdfBytes: encrypted,
            basePdfBytes: undefined,
            editorState: undefined,
            updatedAt: Date.now(),
          });
          setPasswordInput('');
          setOwnerPasswordInput('');
          const nextUnlocked = available.find((d) => d.id !== primaryDoc.id);
          setSelectedIds(nextUnlocked ? [nextUnlocked.id] : []);
          setResultMsg(
            language === 'bn'
              ? 'ডকুমেন্টটি AES-256-GCM দিয়ে লোকাল ভল্টে লক করা হয়েছে।'
              : 'Document encrypted with AES-256-GCM inside your local Vault.'
          );
        }
      } else if (toolId === 'unlockPdf') {
        const file = uploadedFiles[0];
        const sourceBytes = file ? await file.arrayBuffer() : primaryDoc?.pdfBytes;
        const sourceName = file ? file.name : primaryDoc?.name;
        if (!sourceBytes || !sourceName) {
          throw new Error(
            language === 'bn'
              ? 'আনলক করতে ডিভাইস বা রিসেন্ট ফাইল থেকে একটি পিডিএফ বাছুন।'
              : 'Select a password-protected PDF from Device Storage or Recent Files.'
          );
        }
        const unlocked = await unlockPasswordProtectedPdf(sourceBytes, passwordInput);
        await saveNewPdf(
          unlocked,
          resolveOutputFilename(sourceName.replace(/\.pdf$/i, '_unlocked.pdf'), '.pdf'),
          'edited',
          'Unlocked password PDF'
        );
        setPasswordInput('');
        setResultMsg(
          language === 'bn'
            ? 'পাসওয়ার্ড মুক্ত পিডিএফ ডকুমেন্ট ভল্টে সেভ হয়েছে।'
            : 'Unlocked PDF saved to your Document Vault.'
        );
      } else if (toolId === 'extractImages') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'একটি পিডিএফ নির্বাচন করুন।' : 'Select a PDF.');
        }
        const requestedPages = exportPageRangeInput.trim()
          ? parsePageRanges(exportPageRangeInput, primaryDoc.pageCount)
          : undefined;
        if (exportPageRangeInput.trim() && (!requestedPages || requestedPages.length === 0)) {
          throw new Error(
            language === 'bn'
              ? `1 থেকে ${primaryDoc.pageCount} এর মধ্যে সঠিক পৃষ্ঠা নম্বর লিখুন।`
              : `Enter valid page numbers between 1 and ${primaryDoc.pageCount}.`
          );
        }
        const renderScale =
          exportDpi === 600 ? 4.5 : exportDpi === 300 ? 3.2 : exportDpi === 150 ? 2 : 1;
        const { zipBuffer, previewImages, renderedPages } = await pdfToImagesZip(
          primaryDoc.pdfBytes,
          exportImgFormat,
          renderScale,
          {
            quality: exportImgQuality,
            pageNumbers: requestedPages,
            onProgress: reportProgress,
          }
        );
        setPreviewUrls(previewImages);
        const fmtLabel =
          exportImgFormat === 'image/jpeg'
            ? 'JPG'
            : exportImgFormat === 'image/webp'
            ? 'WebP'
            : 'PNG';
        if (previewImages.length === 1) {
          const singleBytes = dataUrlToArrayBuffer(previewImages[0]);
          const pNum = renderedPages[0] ?? 1;
          const singleName = resolveOutputFilename(
            primaryDoc.name.replace(/\.pdf$/i, `_page_${pNum}${singleImgExt}`),
            singleImgExt
          );
          setResultSingleImage({
            bytes: singleBytes,
            name: singleName,
            mime: exportImgFormat,
          });
          await saveBufferToDeviceStorage(singleBytes, singleName, exportImgFormat);
          setResultMsg(
            language === 'bn'
              ? `পৃষ্ঠা ${pNum} সরাসরি ${fmtLabel} ছবি (${exportDpi} DPI) হিসেবে সেভ হয়েছে।`
              : `Exported Page ${pNum} directly as ${fmtLabel} image (${exportDpi} DPI).`
          );
        } else {
          const zipName = resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_pages.zip'), '.zip');
          setResultZip({ bytes: zipBuffer, name: zipName });
          await saveBufferToDeviceStorage(
            zipBuffer,
            zipName,
            'application/zip'
          );
          setResultMsg(
            language === 'bn'
              ? `${previewImages.length}টি ${fmtLabel} ছবি (${exportDpi} DPI) ZIP হিসেবে এক্সপোর্ট হয়েছে।`
              : `Exported ${previewImages.length} ${fmtLabel} page image(s) at ${exportDpi} DPI as ZIP.`
          );
        }
      } else if (toolId === 'extractText') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'একটি পিডিএফ নির্বাচন করুন।' : 'Select a PDF.');
        }
        const pages = await extractDocumentPagesText(primaryDoc.pdfBytes);
        const totalChars = pages.reduce((sum, p) => sum + p.text.trim().length, 0);
        const fullText = pages
          .map((p) => `--- Page ${p.pageNumber} ---\n${p.text}`)
          .join('\n\n');
        const buf = new TextEncoder().encode(fullText).buffer;
        await saveBufferToDeviceStorage(
          buf,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '.txt'), '.txt'),
          'text/plain;charset=utf-8'
        );
        setResultMsg(
          totalChars === 0
            ? language === 'bn'
              ? `.TXT ফাইল সেভ হয়েছে (${pages.length} পৃষ্ঠা), তবে স্ক্যান ছবি হওয়ায় লেখা পাওয়া যায়নি। OCR টুল ব্যবহার করুন।`
              : `Exported .TXT (${pages.length} page(s)), but no selectable text was found. Use the OCR Text tool for scanned pages.`
            : language === 'bn'
            ? `${pages.length}টি পৃষ্ঠা থেকে টেক্সট .TXT ফাইলে সংরক্ষিত হয়েছে।`
            : `Extracted text from ${pages.length} page(s) to .TXT.`
        );
      } else if (toolId === 'editMetadata') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'একটি পিডিএফ নির্বাচন করুন।' : 'Select a PDF.');
        }
        const out = await updatePdfMetadata(primaryDoc.pdfBytes, {
          title: metaTitle,
          author: metaAuthor,
          subject: metaSubject,
          keywords: metaKeywords,
        });
        await onUpdateExistingDoc({
          ...primaryDoc,
          pdfBytes: cloneBuffer(out),
          basePdfBytes: undefined,
          editorState: undefined,
          sizeBytes: out.byteLength,
          updatedAt: Date.now(),
        });
        setResultMsg(
          language === 'bn' ? 'পিডিএফ মেটাডাটা সফলভাবে আপডেট হয়েছে।' : 'PDF metadata updated cleanly.'
        );
      } else if (toolId === 'repairPdf') {
        if (!primaryDoc) {
          throw new Error(language === 'bn' ? 'একটি পিডিএফ নির্বাচন করুন।' : 'Select a PDF.');
        }
        const out = await repairPdfBytes(primaryDoc.pdfBytes);
        await saveNewPdf(
          out,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_repaired.pdf'), '.pdf'),
          'edited',
          'Rebuilt PDF structure'
        );
        setResultMsg(
          language === 'bn'
            ? 'ক্ষতিগ্রস্ত পিডিএফ কাঠামো মেরামত করে নতুন ফাইল সেভ হয়েছে।'
            : 'PDF structure & cross-reference table rebuilt cleanly.'
        );
      } else if (toolId === 'imagesToPdf') {
        if (uploadedFiles.length > 0) {
          const pdfBytes = await imagesToPdf(uploadedFiles, {
            fitMode: imageFitMode,
            marginPt: imageMarginPt,
            preserveOriginalEncoding: true,
            onProgress: reportProgress,
          });
          await saveNewPdf(
            pdfBytes,
            resolveOutputFilename(`Images_${Date.now().toString().slice(-4)}.pdf`, '.pdf'),
            'converted',
            'Converted from images'
          );
          setResultMsg(
            language === 'bn'
              ? `${uploadedFiles.length}টি ছবি দিয়ে পিডিএফ তৈরি ও সেভ হয়েছে।`
              : `Converted ${uploadedFiles.length} image(s) into a PDF.`
          );
        } else if (recentExternalDocId) {
          const rDoc = available.find((d) => d.id === recentExternalDocId);
          if (!rDoc) {
            throw new Error(
              language === 'bn'
                ? 'ডিভাইস স্টোরেজ থেকে ছবি বা রিসেন্ট ফাইল বাছুন।'
                : 'Select images from Device Storage or a Recent file.'
            );
          }
          const maxP = Math.min(rDoc.pageCount, 20);
          const imgFiles: File[] = [];
          for (let p = 1; p <= maxP; p++) {
            reportProgress(Math.round((p / maxP) * 50), `Page ${p} / ${maxP}`);
            const url = await renderPageToDataUrl(rDoc.pdfBytes, p, 1.5, 'image/jpeg');
            const blob = await fetch(url).then((r) => r.blob());
            imgFiles.push(new File([blob], `page_${p}.jpg`, { type: 'image/jpeg' }));
          }
          const pdfBytes = await imagesToPdf(imgFiles, {
            fitMode: imageFitMode,
            marginPt: imageMarginPt,
            preserveOriginalEncoding: true,
            onProgress: (p, d) => reportProgress(50 + Math.round(p * 0.5), d),
          });
          await saveNewPdf(
            pdfBytes,
            resolveOutputFilename(rDoc.name.replace(/\.pdf$/i, '_images.pdf'), '.pdf'),
            'converted',
            `Converted ${imgFiles.length} pages to image PDF`
          );
          setResultMsg(
            language === 'bn'
              ? `${rDoc.name}-এর ${imgFiles.length}টি পৃষ্ঠা থেকে ছবির পিডিএফ তৈরি হয়েছে।`
              : `Created PDF from ${imgFiles.length} page image(s) of ${rDoc.name}.`
          );
        } else {
          throw new Error(
            language === 'bn'
              ? 'পিডিএফ বানাতে ডিভাইস স্টোরেজ থেকে ছবি অথবা রিসেন্ট ফাইল বাছুন।'
              : 'Select image(s) from Device Storage or choose a Recent file.'
          );
        }
      } else if (toolId === 'pdfToDocx') {
        if (!primaryDoc) throw new Error(language === 'bn' ? 'একটি পিডিএফ বাছুন।' : 'Select a PDF.');
        const { buffer: docxBuf, extractedChars, ocrUsed } = await pdfToDocxBytes(
          primaryDoc.pdfBytes,
          primaryDoc.name,
          {
            includeVisualOnScanned: docxIncludeVisual,
            useOcr: docxUseOcr,
            ocrLang: docxOcrLang,
            layoutMode: docxLayoutMode,
            preservePageBreaks: docxPageBreaks,
            onProgress: reportProgress,
          }
        );
        const outName = resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '.docx'), '.docx');
        const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        setResultOfficeFile({ bytes: docxBuf, name: outName, mime });
        await saveBufferToDeviceStorage(docxBuf, outName, mime);
        setResultMsg(
          extractedChars === 0
            ? language === 'bn'
              ? docxIncludeVisual
                ? 'Word (.DOCX) তৈরি হয়েছে (স্ক্যান পৃষ্ঠাগুলো ছবি হিসেবে যুক্ত হয়েছে — এডিটেবল টেক্সটের জন্য OCR চালু করুন)।'
                : 'Word (.DOCX) তৈরি হয়েছে, তবে টেক্সট পাওয়া যায়নি (OCR চালু করুন)।'
              : docxIncludeVisual
              ? 'Converted Word (.DOCX) with scanned page visuals embedded (enable OCR for editable text).'
              : 'Converted Word (.DOCX), but no embedded text was found (enable OCR for scanned PDFs).'
            : language === 'bn'
            ? `Word (.DOCX) ফাইল সফলভাবে তৈরি ও ডাউনলোড হয়েছে${ocrUsed ? ' (OCR সহ)' : ''} (${formatBytes(docxBuf.byteLength)})।`
            : `Converted & saved Word (.DOCX) with formatted text & tables${ocrUsed ? ' (+ OCR)' : ''} (${formatBytes(docxBuf.byteLength)}).`
        );
      } else if (toolId === 'pdfToXlsx') {
        if (!primaryDoc) throw new Error(language === 'bn' ? 'একটি পিডিএফ বাছুন।' : 'Select a PDF.');
        const { buffer: xlsxBuf, extractedChars, ocrUsed } = await pdfToXlsxBytes(primaryDoc.pdfBytes, {
          mergeSheets: xlsxMergeSheets,
          tablesOnly: xlsxTablesOnly,
          useOcr: xlsxUseOcr,
          ocrLang: xlsxOcrLang,
          onProgress: reportProgress,
        });
        const outName = resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '.xlsx'), '.xlsx');
        const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        setResultOfficeFile({ bytes: xlsxBuf, name: outName, mime });
        await saveBufferToDeviceStorage(xlsxBuf, outName, mime);
        setResultMsg(
          extractedChars === 0
            ? language === 'bn'
              ? 'Excel (.XLSX) তৈরি হয়েছে, তবে স্ক্যান পেজের জন্য "স্ক্যান OCR" অপশন চালু করুন।'
              : 'Excel (.XLSX) saved, but no embedded text was found (enable OCR for scanned PDFs).'
            : language === 'bn'
            ? `Excel (.XLSX) সফলভাবে তৈরি ও ডাউনলোড হয়েছে${ocrUsed ? ' (OCR সহ)' : ''} (${formatBytes(xlsxBuf.byteLength)})।`
            : `Extracted structured tables & numbers into Excel (.XLSX)${ocrUsed ? ' (+ OCR)' : ''} (${formatBytes(xlsxBuf.byteLength)}).`
        );
      } else if (toolId === 'pdfToPptx') {
        if (!primaryDoc) throw new Error(language === 'bn' ? 'একটি পিডিএফ বাছুন।' : 'Select a PDF.');
        const { buffer: pptxBuf, slideCount, editableBlocks } = await pdfToPptxBytes(primaryDoc.pdfBytes, {
          mode: pptxMode,
          useOcr: pptxUseOcr,
          onProgress: reportProgress,
        });
        const outName = resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '.pptx'), '.pptx');
        const mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
        setResultOfficeFile({ bytes: pptxBuf, name: outName, mime });
        await saveBufferToDeviceStorage(pptxBuf, outName, mime);
        setResultMsg(
          language === 'bn'
            ? `${slideCount}টি স্লাইডের PowerPoint (.PPTX) তৈরি হয়েছে (${
                pptxMode === 'editable'
                  ? `${editableBlocks}টি এডিটেবল টেক্সট/টেবিল বক্স`
                  : 'হাই-রেজ ভিজ্যুয়াল স্লাইড'
              })।`
            : `Converted ${slideCount} slide(s) to PowerPoint (.PPTX) (${
                pptxMode === 'editable'
                  ? `${editableBlocks} editable shapes/tables`
                  : 'exact visual layout'
              }).`
        );
      } else if (toolId === 'wordToPdf') {
        const file = uploadedFiles[0];
        if (!file && recentExternalDocId) {
          const rDoc = available.find((d) => d.id === recentExternalDocId);
          if (!rDoc) {
            throw new Error(
              language === 'bn'
                ? 'একটি .DOCX, .XLSX, বা .PPTX ফাইল নির্বাচন করুন।'
                : 'Select a .DOCX, .XLSX, or .PPTX file.'
            );
          }
          const escapeHtml = (s: string) =>
            s
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;');
          let htmlToRender = rDoc.editableHtml;
          if (!htmlToRender) {
            const pages = await extractDocumentPagesText(rDoc.pdfBytes);
            const blocks = pages
              .map((pg) =>
                pg.text
                  .split(/\r?\n/)
                  .map((l) => l.trim())
                  .filter(Boolean)
                  .map((l) => `<p>${escapeHtml(l)}</p>`)
                  .join('')
              )
              .filter(Boolean)
              .join('<hr class="pdf-page-break"/>');
            if (!blocks) {
              throw new Error(
                language === 'bn'
                  ? 'নির্বাচিত ফাইলে কোনো এডিটেবল টেক্সট পাওয়া যায়নি। আগে OCR চালান অথবা ডিভাইস থেকে .DOCX ফাইল নিন।'
                  : 'Selected file has no editable Word HTML or selectable text layer. Use OCR Text first or pick a .DOCX file.'
              );
            }
            htmlToRender = blocks;
          }
          const outBytes = await htmlDocumentToPdf(
            htmlToRender,
            rDoc.wordSettings || {
              paperSize: 'A4',
              orientation: 'portrait',
              customWidthMm: 210,
              customHeightMm: 297,
              marginTopMm: 20,
              marginBottomMm: 20,
              marginLeftMm: 20,
              marginRightMm: 20,
              backgroundColor: '#FFFFFF',
              borderEnabled: false,
              borderColor: '#CBD5E1',
              headerText: '',
              footerText: '',
              pageNumbering: true,
            }
          );
          await saveNewPdf(
            outBytes,
            resolveOutputFilename(rDoc.name.replace(/\.pdf$/i, '_converted.pdf'), '.pdf'),
            'converted',
            'Converted from Recent Document'
          );
          setResultMsg(
            language === 'bn'
              ? `${rDoc.name} সফলভাবে পিডিএফে রূপান্তর ও ভল্টে সেভ হয়েছে।`
              : `Converted ${rDoc.name} to PDF and saved to Vault.`
          );
        } else {
          if (!file) {
            throw new Error(
              language === 'bn'
                ? 'ডিভাইস থেকে একটি .DOCX, .XLSX, বা .PPTX ফাইল নির্বাচন করুন।'
                : 'Select a .DOCX, .XLSX, or .PPTX file from Device Storage.'
            );
          }
          if (/\.(xlsx?|csv)$/i.test(file.name)) {
            const pdfBytes = await xlsxFileToPdf(file);
            await saveNewPdf(
              pdfBytes,
              resolveOutputFilename(file.name.replace(/\.(xlsx?|csv)$/i, '.pdf'), '.pdf'),
              'converted',
              'Converted from Excel'
            );
            setResultMsg(
              language === 'bn'
                ? 'এক্সেল স্প্রেডশিট সফলভাবে পিডিএফে রূপান্তর ও সেভ হয়েছে।'
                : 'Converted Excel spreadsheet to PDF and saved to Vault.'
            );
          } else if (/\.pptx?$/i.test(file.name)) {
            const pdfBytes = await pptxFileToPdf(file);
            await saveNewPdf(
              pdfBytes,
              resolveOutputFilename(file.name.replace(/\.pptx?$/i, '.pdf'), '.pdf'),
              'converted',
              'Converted from PowerPoint'
            );
            setResultMsg(
              language === 'bn'
                ? 'পাওয়ারপয়েন্ট প্রেজেন্টেশন সফলভাবে পিডিএফে রূপান্তর ও সেভ হয়েছে।'
                : 'Converted PowerPoint presentation to PDF and saved to Vault.'
            );
          } else {
            const { pdfBytes, html } = await docxFileToPdf(file);
            const thumb = await renderPageThumbnail(pdfBytes, 1, 200).catch(() => undefined);
            const info = await getPdfDocumentInfo(pdfBytes).catch(() => ({ pageCount: 1 }));
            const now = Date.now();
            const record: DocumentRecord = {
              id: `doc_${now}_${Math.random().toString(36).slice(2, 6)}`,
              name: resolveOutputFilename(file.name.replace(/\.docx?$/i, '.pdf'), '.pdf'),
              origin: 'converted',
              createdAt: now,
              updatedAt: now,
              lastOpenedAt: now,
              sizeBytes: pdfBytes.byteLength,
              pageCount: info.pageCount,
              isStarred: false,
              isShared: false,
              isTrashed: false,
              folderId: null,
              thumbnailDataUrl: thumb,
              pdfBytes: cloneBuffer(pdfBytes),
              editableHtml: html,
              versions: [
                {
                  id: `ver_${now}`,
                  timestamp: now,
                  note: 'Converted from Word (.docx)',
                  sizeBytes: pdfBytes.byteLength,
                  pdfBytes: cloneBuffer(pdfBytes),
                },
              ],
            };
            await onSaveResultDoc(record);
            setResultDoc(record);
            setResultMsg(
              language === 'bn'
                ? 'ওয়ার্ড ডকুমেন্ট (.DOCX) সফলভাবে পিডিএফে রূপান্তর ও সেভ হয়েছে।'
                : 'Converted Word document to PDF and saved to Vault.'
            );
          }
        }
      } else if (toolId === 'excelToPdf') {
        const file = uploadedFiles[0];
        if (!file) {
          throw new Error(language === 'bn' ? 'একটি .XLSX বা .CSV ফাইল বাছুন।' : 'Select an .XLSX or .CSV file.');
        }
        const pdfBytes = await xlsxFileToPdf(file);
        await saveNewPdf(
          pdfBytes,
          resolveOutputFilename(file.name.replace(/\.(xlsx?|csv)$/i, '.pdf'), '.pdf'),
          'converted',
          'Converted from Excel'
        );
        setResultMsg(
          language === 'bn'
            ? 'এক্সেল স্প্রেডশিট সফলভাবে পিডিএফে রূপান্তর হয়েছে।'
            : 'Converted Excel spreadsheet to PDF.'
        );
      } else if (toolId === 'pptToPdf') {
        const file = uploadedFiles[0];
        if (!file) {
          throw new Error(language === 'bn' ? 'একটি .PPTX ফাইল বাছুন।' : 'Select a .PPTX file.');
        }
        const pdfBytes = await pptxFileToPdf(file);
        await saveNewPdf(
          pdfBytes,
          resolveOutputFilename(file.name.replace(/\.pptx?$/i, '.pdf'), '.pdf'),
          'converted',
          'Converted from PowerPoint'
        );
        setResultMsg(
          language === 'bn'
            ? 'পাওয়ারপয়েন্ট প্রেজেন্টেশন সফলভাবে পিডিএফে রূপান্তর হয়েছে।'
            : 'Converted PowerPoint presentation to PDF.'
        );
      } else if (toolId === 'digitalSign') {
        if (!primaryDoc) throw new Error(language === 'bn' ? 'একটি পিডিএফ বাছুন।' : 'Select a PDF.');
        if (!sigSignerName.trim()) {
          throw new Error(language === 'bn' ? 'স্বাক্ষরকারীর নাম লিখুন।' : 'Enter signer name.');
        }
        reportProgress(40, language === 'bn' ? 'ECDSA P-256 সিল তৈরি হচ্ছে...' : 'Signing with ECDSA P-256...');
        const { signedBytes, digitalSignature } = await signDocumentBytesCryptographic(
          primaryDoc.pdfBytes,
          {
            signerName: sigSignerName.trim(),
            signerOrg: sigSignerOrg.trim() || undefined,
            reason: sigReason.trim() || undefined,
            stampPageNumber: sigStampPage === 'page1' ? 1 : undefined,
          }
        );
        const now = Date.now();
        const thumb = await renderPageThumbnail(signedBytes, 1, 200).catch(() => undefined);
        const info = await getPdfDocumentInfo(signedBytes).catch(() => ({ pageCount: primaryDoc.pageCount }));
        const signedRecord: DocumentRecord = {
          id: `doc_${now}_${Math.random().toString(36).slice(2, 6)}`,
          name: resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_signed.pdf'), '.pdf'),
          origin: 'edited',
          createdAt: now,
          updatedAt: now,
          lastOpenedAt: now,
          sizeBytes: signedBytes.byteLength,
          pageCount: info.pageCount,
          isStarred: false,
          isShared: false,
          isTrashed: false,
          folderId: null,
          thumbnailDataUrl: thumb,
          pdfBytes: cloneBuffer(signedBytes),
          sha256Seal: digitalSignature.contentSha256Hex,
          digitalSignature,
          versions: [
            {
              id: `ver_${now}`,
              timestamp: now,
              note: `ECDSA P-256 Signed by ${digitalSignature.signerName}`,
              sizeBytes: signedBytes.byteLength,
              pdfBytes: cloneBuffer(signedBytes),
            },
          ],
        };
        await onSaveResultDoc(signedRecord);
        setResultDoc(signedRecord);
        setSigVerifyResult({
          status: 'valid',
          reason: 'Cryptographic integrity verified (ECDSA P-256 / SHA-256).',
          signerName: digitalSignature.signerName,
          signerOrg: digitalSignature.signerOrg,
          signedAt: digitalSignature.signedAt,
          keyFingerprint: digitalSignature.keyFingerprint,
        });
        setResultMsg(
          language === 'bn'
            ? `ECDSA P-256 সিল (${digitalSignature.keyFingerprint.slice(0, 14)}) সফলভাবে যুক্ত ও ভল্টে সেভ হয়েছে।`
            : `Cryptographically sealed with ECDSA P-256 (${digitalSignature.keyFingerprint.slice(0, 14)}) and saved to Vault.`
        );
      } else if (toolId === 'trueRedact') {
        if (!primaryDoc) throw new Error(language === 'bn' ? 'একটি পিডিএফ বাছুন।' : 'Select a PDF.');
        if (redactBoxes.length === 0) {
          throw new Error(
            language === 'bn'
              ? 'উপরের পৃষ্ঠায় কমপক্ষে একটি রিড্যাকশন বক্স আঁকুন।'
              : 'Draw at least one redaction box on the page preview above.'
          );
        }
        reportProgress(45, language === 'bn' ? 'মূল টেক্সট মুছে স্থায়ী রিড্যাকশন চলছে...' : 'Burning permanent redactions...');
        const { bytes: redactedBytes, redactedPages, redactionCount } = await trueRedactPdfBytes(
          primaryDoc.pdfBytes,
          redactBoxes
        );
        await saveNewPdf(
          redactedBytes,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_redacted.pdf'), '.pdf'),
          'edited',
          `Permanently redacted ${redactionCount} area(s)`
        );
        setResultMsg(
          language === 'bn'
            ? `${redactedPages.length}টি পৃষ্ঠায় ${redactionCount}টি অংশ স্থায়ীভাবে কালো ব্লক করে টেক্সট মুছে সেভ হয়েছে।`
            : `Permanently burned ${redactionCount} redaction(s) across ${redactedPages.length} page(s) and purged underlying text.`
        );
      } else if (toolId === 'pdfAExport') {
        if (!primaryDoc) throw new Error(language === 'bn' ? 'একটি পিডিএফ বাছুন।' : 'Select a PDF.');
        reportProgress(45, language === 'bn' ? 'PDF/A-2b আর্কাইভে রূপান্তর চলছে...' : 'Converting to ISO 19005-2 PDF/A-2b...');
        const { bytes: pdfABytes, report } = await convertToPdfA2b(primaryDoc.pdfBytes, {
          title: pdfATitle.trim() || primaryDoc.name.replace(/\.pdf$/i, ''),
          author: pdfAAuthor.trim() || 'PDF MASTER Archiver',
        });
        setPdfAReport(report);
        await saveNewPdf(
          pdfABytes,
          resolveOutputFilename(primaryDoc.name.replace(/\.pdf$/i, '_pdfa2b.pdf'), '.pdf'),
          'converted',
          'Converted to ISO 19005-2 PDF/A-2b'
        );
        setResultMsg(
          language === 'bn'
            ? 'ফর্ম ফ্ল্যাটেন ও ISO 19005-2 XMP যুক্ত করে PDF/A-2b ফাইল সেভ হয়েছে।'
            : 'Converted to ISO 19005-2 PDF/A-2b archival format with verified XMP stream.'
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : language === 'bn'
          ? 'কাজটি সম্পন্ন করা যায়নি।'
          : 'Operation failed.'
      );
    } finally {
      setRunning(false);
      setProgressPct(null);
      setProgressDetail('');
    }
  };

  return (
    <div className="fixed inset-x-0 bottom-[var(--pm-desktop-bottom,0px)] top-[var(--pm-desktop-top,0px)] z-40 flex flex-col bg-[#F8FAFC] dark:bg-[#0B1120]">
      <header className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-[#171B24] border-b border-slate-200 dark:border-[#272F3D] shrink-0">
        <button
          onClick={onClose}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="font-display text-sm font-bold text-[#142B4A] dark:text-white">
          {getToolTitle(toolId, language)}
        </h1>
      </header>

      <div className="flex-1 overflow-y-auto p-4 max-w-2xl w-full mx-auto space-y-4">
        {/* Input Selection */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          {needsExternalFile ? (
            <div className="space-y-3">
              <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl border-2 border-dashed border-[#2563EB]/45 bg-[#2563EB]/5 hover:bg-[#2563EB]/10 cursor-pointer transition-colors">
                <FolderOpen className="w-6 h-6 text-[#2563EB]" />
                <span className="text-sm font-bold text-[#142B4A] dark:text-white">
                  {uploadedFiles.length > 0
                    ? language === 'bn'
                      ? `ডিভাইস থেকে ${uploadedFiles.length}টি ফাইল নির্বাচিত`
                      : `${uploadedFiles.length} file(s) selected from Device`
                    : language === 'bn'
                    ? 'ডিভাইস স্টোরেজ থেকে ফাইল ইমপোর্ট করুন'
                    : 'Import from Device Storage'}
                </span>
                <span className="text-xs text-slate-500">
                  {toolId === 'imagesToPdf'
                    ? 'PNG, JPG, WEBP'
                    : toolId === 'wordToPdf'
                    ? '.DOCX, .XLSX, .XLS, .CSV, .PPTX'
                    : toolId === 'excelToPdf'
                    ? '.XLSX, .XLS, .CSV'
                    : '.PPTX'}
                </span>
                <input
                  type="file"
                  multiple={toolId === 'imagesToPdf'}
                  accept={
                    toolId === 'imagesToPdf'
                      ? 'image/*'
                      : toolId === 'wordToPdf'
                      ? '.docx,.xlsx,.xls,.csv,.pptx'
                      : toolId === 'excelToPdf'
                      ? '.xlsx,.xls,.csv'
                      : '.pptx'
                  }
                  onChange={(e) => {
                    const picked = Array.from(e.target.files || []);
                    if (picked.length > 0) {
                      setUploadedFiles((prev) =>
                        toolId === 'imagesToPdf' ? [...prev, ...picked] : picked
                      );
                      setRecentExternalDocId('');
                    }
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>

              {uploadedFiles.length > 0 && (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {uploadedFiles.map((f, idx) => (
                    <div
                      key={`${f.name}_${idx}`}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {toolId === 'imagesToPdf' && uploadedImageUrls[idx] && (
                          <img
                            src={uploadedImageUrls[idx]}
                            alt={f.name}
                            className="w-8 h-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                          />
                        )}
                        <span className="truncate font-medium">
                          {idx + 1}. {f.name} ({formatBytes(f.size)})
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {toolId === 'imagesToPdf' && uploadedFiles.length > 1 && (
                          <>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveUploadedFile(idx, -1)}
                              aria-label="Move image up"
                              className="p-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === uploadedFiles.length - 1}
                              onClick={() => moveUploadedFile(idx, 1)}
                              aria-label="Move image down"
                              className="p-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setUploadedFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Remove file"
                          className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {toolId === 'imagesToPdf' && (
                <div className="space-y-2.5 pt-1">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      {language === 'bn' ? 'পেজ ফিট ও লেআউট' : 'Page Fit & Layout'}
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-xs">
                      {(
                        [
                          { id: 'a4-fit', label: language === 'bn' ? 'A4 মার্জিন' : 'A4 Fit' },
                          { id: 'a4-fill', label: language === 'bn' ? 'A4 ফুল পেজ' : 'A4 Fill' },
                          { id: 'letter-fit', label: language === 'bn' ? 'US Letter' : 'Letter Fit' },
                          { id: 'auto', label: language === 'bn' ? 'ছবির মাপ' : 'Match Image' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setImageFitMode(opt.id)}
                          className={`min-h-[38px] px-2 rounded-xl font-semibold border ${
                            imageFitMode === opt.id
                              ? 'bg-[#2563EB] text-white border-[#2563EB]'
                              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {imageFitMode !== 'auto' && (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        {language === 'bn' ? 'পেজ মার্জিন' : 'Page Margin'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {([0, 16, 24] as const).map((pt) => (
                          <button
                            key={pt}
                            type="button"
                            onClick={() => setImageMarginPt(pt)}
                            className={`min-h-[32px] px-2.5 rounded-lg font-mono-nums font-semibold border ${
                              imageMarginPt === pt
                                ? 'bg-[#2563EB] text-white border-[#2563EB]'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {pt === 0 ? (language === 'bn' ? '০ (ফাঁকা নেই)' : '0 pt') : `${pt} pt`}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Recent Files option for external tools */}
              {recentSorted.length > 0 && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#06B6D4]" />
                    {language === 'bn'
                      ? 'অথবা রিসেন্ট ফাইল থেকে বাছুন'
                      : 'Or pick from Recent Files'}
                  </span>
                  <div className="max-h-36 overflow-y-auto space-y-1.5">
                    {recentSorted.slice(0, 8).map((d) => {
                        const active = recentExternalDocId === d.id && uploadedFiles.length === 0;
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => {
                              setUploadedFiles([]);
                              setRecentExternalDocId(active ? '' : d.id);
                            }}
                            className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                              active
                                ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#142B4A] dark:text-white'
                                : 'border-slate-200 dark:border-slate-700 hover:border-[#2563EB]/40'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="font-semibold truncate">{d.name}</p>
                              <p className="text-[10.5px] font-mono-nums text-slate-500">
                                {d.pageCount}p · {formatBytes(d.sizeBytes)} ·{' '}
                                {formatRelativeTime(d.lastOpenedAt || d.updatedAt, language)}
                              </p>
                            </div>
                            {active && <Check className="w-4 h-4 text-[#2563EB] shrink-0" />}
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
          ) : toolId === 'merge' ? (
            <div className="space-y-4">
              {/* 1. Import from Device Storage */}
              <label className="flex items-center justify-center gap-2.5 p-4 rounded-2xl border-2 border-dashed border-[#2563EB]/50 bg-[#2563EB]/5 hover:bg-[#2563EB]/10 cursor-pointer transition-colors">
                <FolderOpen className="w-5 h-5 text-[#2563EB] shrink-0" />
                <div className="text-left">
                  <p className="text-sm font-bold text-[#142B4A] dark:text-white">
                    {language === 'bn'
                      ? 'ডিভাইস স্টোরেজ থেকে পিডিএফ ইমপোর্ট করুন'
                      : 'Import PDFs from Device Storage'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {language === 'bn'
                      ? 'ফোন বা কম্পিউটার থেকে এক বা একাধিক .PDF ফাইল যোগ করুন'
                      : 'Pick one or multiple .PDF files from your phone or computer'}
                  </p>
                </div>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  onChange={handleImportMergePdfs}
                  className="hidden"
                />
              </label>

              {/* 2. Ordered Merge Queue */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#142B4A] dark:text-slate-200">
                    {language === 'bn'
                      ? `মার্জ কিউ (${mergeQueue.length}টি ফাইল নির্বাচিত)`
                      : `Merge Order (${mergeQueue.length} selected)`}
                  </span>
                  {mergeQueue.length > 0 && (
                    <div className="flex items-center gap-3">
                      {mergeQueue.length >= 2 && (
                        <button
                          type="button"
                          onClick={() => setMergeQueue((prev) => [...prev].reverse())}
                          className="text-[11px] font-semibold text-[#2563EB] hover:underline flex items-center gap-1"
                        >
                          <ArrowUpDown className="w-3 h-3" />
                          <span>{language === 'bn' ? 'ক্রম উল্টান' : 'Reverse'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setMergeQueue([])}
                        className="text-[11px] font-semibold text-rose-500 hover:underline"
                      >
                        {language === 'bn' ? 'সব মুছুন' : 'Clear all'}
                      </button>
                    </div>
                  )}
                </div>

                {mergeQueue.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3 px-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-center">
                    {language === 'bn'
                      ? 'উপরে ডিভাইস স্টোরেজ বা নিচের রিসেন্ট ফাইল থেকে ২ বা তার বেশি পিডিএফ যোগ করুন।'
                      : 'Add 2 or more PDFs from Device Storage above or Recent Files below.'}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {mergeQueue.map((item, idx) => (
                      <div
                        key={item.id}
                        className="min-h-[46px] px-3 py-1.5 rounded-xl border border-[#2563EB]/40 bg-[#2563EB]/5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-full bg-[#2563EB] text-white text-[10px] font-mono-nums font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-[#142B4A] dark:text-white truncate">
                              {item.name}
                            </p>
                            <p className="text-[10.5px] font-mono-nums text-slate-500">
                              {item.pageCount}p · {formatBytes(item.sizeBytes)} ·{' '}
                              {item.source === 'device'
                                ? language === 'bn'
                                  ? 'ডিভাইস'
                                  : 'Device'
                                : language === 'bn'
                                ? 'রিসেন্ট'
                                : 'Recent'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveMergeItem(idx, -1)}
                            aria-label="Move up"
                            className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === mergeQueue.length - 1}
                            onClick={() => moveMergeItem(idx, 1)}
                            aria-label="Move down"
                            className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setMergeQueue((prev) => prev.filter((x) => x.id !== item.id))
                            }
                            aria-label="Remove from merge"
                            className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. Recent Files Section */}
              <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#06B6D4]" />
                      {language === 'bn' ? 'রিসেন্ট ফাইলস' : 'Recent Files'}
                    </span>
                    {(() => {
                      const filteredRecent = recentSorted.filter((d) =>
                        mergeSearch.trim()
                          ? d.name.toLowerCase().includes(mergeSearch.toLowerCase())
                          : true
                      );
                      const allRecentAdded =
                        filteredRecent.length > 0 &&
                        filteredRecent.every((d) => mergeQueue.some((item) => item.id === d.id));
                      return filteredRecent.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (allRecentAdded) {
                              const ids = new Set(filteredRecent.map((d) => d.id));
                              setMergeQueue((prev) => prev.filter((item) => !ids.has(item.id)));
                            } else {
                              setMergeQueue((prev) => {
                                const existingIds = new Set(prev.map((x) => x.id));
                                const toAdd = filteredRecent
                                  .filter((d) => !existingIds.has(d.id))
                                  .map((d) => ({
                                    id: d.id,
                                    name: d.name,
                                    pageCount: d.pageCount,
                                    sizeBytes: d.sizeBytes,
                                    pdfBytes: d.pdfBytes,
                                    source: 'recent' as const,
                                  }));
                                return [...prev, ...toAdd];
                              });
                            }
                          }}
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                            allRecentAdded
                              ? 'bg-emerald-600 text-white'
                              : 'bg-[#2563EB]/10 text-[#2563EB] hover:bg-[#2563EB]/20'
                          }`}
                        >
                          {allRecentAdded
                            ? language === 'bn'
                              ? 'সব বাদ দিন'
                              : 'Deselect All'
                            : language === 'bn'
                            ? 'সব নির্বাচন'
                            : 'Select All'}
                        </button>
                      ) : null;
                    })()}
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 flex-1 max-w-[190px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={mergeSearch}
                      onChange={(e) => setMergeSearch(e.target.value)}
                      placeholder={language === 'bn' ? 'খুঁজুন...' : 'Filter recent...'}
                      className="w-full bg-transparent text-xs focus:outline-none"
                    />
                    {mergeSearch && (
                      <button
                        type="button"
                        onClick={() => setMergeSearch('')}
                        aria-label={language === 'bn' ? 'সার্চ মুছুন' : 'Clear filter'}
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="max-h-52 overflow-y-auto space-y-1.5">
                  {recentSorted
                    .filter((d) =>
                      mergeSearch.trim()
                        ? d.name.toLowerCase().includes(mergeSearch.toLowerCase())
                        : true
                    )
                    .map((d) => {
                      const inQueue = mergeQueue.some((item) => item.id === d.id);
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => toggleRecentInMerge(d)}
                          className={`w-full min-h-[46px] px-3 py-1.5 rounded-xl border text-left flex items-center justify-between gap-2 text-xs font-medium transition-colors ${
                            inQueue
                              ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#142B4A] dark:text-white'
                              : 'border-slate-200 dark:border-slate-700 hover:border-[#2563EB]/40'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold">{d.name}</p>
                            <p className="text-[10.5px] font-mono-nums text-slate-500">
                              {d.pageCount}p · {formatBytes(d.sizeBytes)} ·{' '}
                              {formatRelativeTime(d.lastOpenedAt || d.updatedAt, language)}
                            </p>
                          </div>
                          <span
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 shrink-0 ${
                              inQueue
                                ? 'bg-[#2563EB] text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {inQueue ? (
                              <>
                                <Check className="w-3 h-3" /> {language === 'bn' ? 'যোগ হয়েছে' : 'Added'}
                              </>
                            ) : (
                              <>
                                <Plus className="w-3 h-3" /> {language === 'bn' ? 'যোগ' : 'Add'}
                              </>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  {recentSorted.length === 0 && (
                    <p className="text-xs text-slate-400 text-center py-3">
                      {language === 'bn'
                        ? 'কোনো রিসেন্ট ফাইল নেই। ডিভাইস স্টোরেজ থেকে ইমপোর্ট করুন।'
                        : 'No recent files found. Import PDFs from device storage above.'}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : toolId === 'unlockPdf' ? (
            <div className="space-y-2.5">
              {uploadedFiles[0] && (
                <div className="px-3 py-2 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/40 text-xs flex items-center justify-between gap-2">
                  <span className="font-semibold truncate">
                    {uploadedFiles[0].name} ({formatBytes(uploadedFiles[0].size)})
                  </span>
                  <button
                    type="button"
                    onClick={() => setUploadedFiles([])}
                    className="p-1 text-rose-500"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <PdfSourcePicker
                language={language}
                docs={docs}
                selectedDocId={uploadedFiles[0] ? '' : selectedIds[0]}
                rawFileLabel={
                  language === 'bn'
                    ? 'ডিভাইস স্টোরেজ থেকে পাসওয়ার্ডযুক্ত পিডিএফ বাছুন'
                    : 'Import Password-Protected PDF from Device Storage'
                }
                onRawPdfFile={(file) => {
                  setUploadedFiles([file]);
                  setSelectedIds([]);
                }}
                onSelectDoc={(d) => {
                  setUploadedFiles([]);
                  setSelectedIds([d.id]);
                }}
              />
            </div>
          ) : (
            <div className="space-y-3">
              {BATCH_SUPPORTED_TOOLS.has(toolId) &&
                !(toolId === 'protectVault' && protectMode === 'vault-aes') && (
                  <div className="flex items-center justify-between gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
                    <button
                      type="button"
                      onClick={() => setBatchMode(false)}
                      className={`flex-1 min-h-[36px] px-2.5 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                        !batchMode
                          ? 'bg-white dark:bg-slate-900 text-[#142B4A] dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{language === 'bn' ? 'একক ফাইল' : 'Single File'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBatchMode(true);
                        if (batchDocIds.length === 0 && primaryDoc) {
                          setBatchDocIds([primaryDoc.id]);
                        }
                      }}
                      className={`flex-1 min-h-[36px] px-2.5 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                        batchMode
                          ? 'bg-[#2563EB] text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>{language === 'bn' ? 'ব্যাচ (একাধিক)' : 'Batch (Multiple)'}</span>
                    </button>
                  </div>
                )}

              {isBatchSupported && batchMode ? (
                <div className="space-y-2.5">
                  <label className="flex items-center justify-center gap-2 p-3 rounded-2xl border-2 border-dashed border-[#2563EB]/45 bg-[#2563EB]/5 hover:bg-[#2563EB]/10 cursor-pointer transition-colors text-xs">
                    <FolderOpen className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span className="font-bold text-[#142B4A] dark:text-white">
                      {language === 'bn'
                        ? 'ডিভাইস থেকে একাধিক পিডিএফ যোগ করুন'
                        : 'Import Multiple PDFs from Device'}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      multiple
                      onChange={async (e) => {
                        const files = Array.from(e.target.files || []);
                        e.target.value = '';
                        if (!files.length) return;
                        const importedIds: string[] = [];
                        for (const f of files) {
                          try {
                            const buf = await f.arrayBuffer();
                            const info = await getPdfDocumentInfo(buf).catch(() => ({ pageCount: 1 }));
                            const thumb = await renderPageThumbnail(buf, 1, 200).catch(() => undefined);
                            const now = Date.now();
                            const rec: DocumentRecord = {
                              id: `doc_batch_${now}_${Math.random().toString(36).slice(2, 6)}`,
                              name: f.name,
                              origin: 'imported',
                              createdAt: now,
                              updatedAt: now,
                              lastOpenedAt: now,
                              sizeBytes: buf.byteLength,
                              pageCount: info.pageCount,
                              isStarred: false,
                              isShared: false,
                              isTrashed: false,
                              folderId: null,
                              thumbnailDataUrl: thumb,
                              pdfBytes: cloneBuffer(buf),
                              versions: [
                                {
                                  id: `ver_${now}`,
                                  timestamp: now,
                                  note: 'Imported for batch processing',
                                  sizeBytes: buf.byteLength,
                                  pdfBytes: cloneBuffer(buf),
                                },
                              ],
                            };
                            await onSaveResultDoc(rec);
                            importedIds.push(rec.id);
                          } catch {
                            setErrorMsg(
                              language === 'bn'
                                ? `${f.name} ফাইলটি PDF হিসেবে পড়া যায়নি।`
                                : `Could not read ${f.name} as PDF.`
                            );
                          }
                        }
                        if (importedIds.length > 0) {
                          setBatchDocIds((prev) => Array.from(new Set([...prev, ...importedIds])));
                        }
                      }}
                      className="hidden"
                    />
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#142B4A] dark:text-slate-200">
                        {language === 'bn'
                          ? `${batchDocs.length}টি ফাইল নির্বাচিত`
                          : `${batchDocs.length} selected`}
                      </span>
                      {available.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setBatchDocIds(
                              batchDocs.length === available.length ? [] : available.map((d) => d.id)
                            )
                          }
                          className="px-2 py-1 rounded-lg bg-[#2563EB]/10 text-[#2563EB] text-[11px] font-bold"
                        >
                          {batchDocs.length === available.length
                            ? language === 'bn'
                              ? 'সব বাদ'
                              : 'Clear'
                            : language === 'bn'
                            ? 'সব নির্বাচন'
                            : 'Select All'}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 flex-1 max-w-[170px]">
                      <Search className="w-3 h-3 text-slate-400 shrink-0" />
                      <input
                        type="text"
                        value={batchSearch}
                        onChange={(e) => setBatchSearch(e.target.value)}
                        placeholder={language === 'bn' ? 'খুঁজুন...' : 'Filter...'}
                        className="w-full bg-transparent text-[11px] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="max-h-48 overflow-y-auto space-y-1.5">
                    {recentSorted
                      .filter((d) =>
                        batchSearch.trim()
                          ? d.name.toLowerCase().includes(batchSearch.toLowerCase())
                          : true
                      )
                      .map((d) => {
                        const picked = batchDocIds.includes(d.id);
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() =>
                              setBatchDocIds((prev) =>
                                prev.includes(d.id)
                                  ? prev.filter((id) => id !== d.id)
                                  : [...prev, d.id]
                              )
                            }
                            className={`w-full min-h-[44px] px-3 py-1.5 rounded-xl border text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                              picked
                                ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#142B4A] dark:text-white'
                                : 'border-slate-200 dark:border-slate-700 hover:border-[#2563EB]/40'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="font-semibold truncate">{d.name}</p>
                              <p className="text-[10.5px] font-mono-nums text-slate-500">
                                {d.pageCount}p · {formatBytes(d.sizeBytes)}
                              </p>
                            </div>
                            <span
                              className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                                picked
                                  ? 'bg-[#2563EB] border-[#2563EB] text-white'
                                  : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {picked && <Check className="w-3.5 h-3.5" />}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              ) : (
                <PdfSourcePicker
                  language={language}
                  docs={docs}
                  selectedDocId={selectedIds[0]}
                  label={language === 'bn' ? 'ডকুমেন্ট নির্বাচন করুন' : 'Select Document'}
                  onImportDoc={onSaveResultDoc}
                  onSelectDoc={(d) => setSelectedIds([d.id])}
                />
              )}
            </div>
          )}

          {/* Tool-specific controls */}
          {toolId === 'split' && (
            <div className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'custom', label: language === 'bn' ? 'কাস্টম রেঞ্জ' : 'Custom Range' },
                    { id: 'odd', label: language === 'bn' ? 'বিজোড় পৃষ্ঠা' : 'Odd Pages' },
                    { id: 'even', label: language === 'bn' ? 'জোড় পৃষ্ঠা' : 'Even Pages' },
                    { id: 'each-zip', label: language === 'bn' ? 'প্রতি পৃষ্ঠা ZIP' : 'Each Page ZIP' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSplitMode(m.id)}
                    className={`min-h-[38px] px-2 rounded-xl font-semibold border ${
                      splitMode === m.id
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {splitMode === 'custom' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block font-semibold text-slate-500">
                      {language === 'bn'
                        ? `পৃষ্ঠা নম্বর (যেমন 1-2, 4${primaryDoc ? ` · সর্বোচ্চ ${primaryDoc.pageCount}` : ''})`
                        : `Pages to Extract (e.g. 1-2, 4${primaryDoc ? ` · max ${primaryDoc.pageCount}` : ''})`}
                    </label>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {primaryDoc && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-mono-nums font-bold text-slate-600 dark:text-slate-300">
                          {parsePageRanges(splitRange, primaryDoc.pageCount).length}/{primaryDoc.pageCount}
                        </span>
                      )}
                      {primaryDoc && (
                        <button
                          type="button"
                          onClick={() => setSplitRange(`1-${primaryDoc.pageCount}`)}
                          className="px-2 py-0.5 rounded-md bg-[#2563EB]/10 text-[#2563EB] text-[11px] font-bold"
                        >
                          {language === 'bn' ? 'সব' : 'All'}
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={splitRange}
                    onChange={(e) => setSplitRange(e.target.value)}
                    placeholder="1-3, 5"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono-nums"
                  />
                  {primaryDoc && primaryDoc.pageCount <= 36 && (
                    <div className="flex flex-wrap gap-1 pt-0.5 max-h-28 overflow-y-auto">
                      {Array.from({ length: primaryDoc.pageCount }, (_, i) => i + 1).map((pNum) => {
                        const selected = parsePageRanges(splitRange, primaryDoc.pageCount);
                        const isSel = selected.includes(pNum);
                        return (
                          <button
                            key={pNum}
                            type="button"
                            onClick={() => {
                              const next = isSel
                                ? selected.filter((x) => x !== pNum)
                                : [...selected, pNum];
                              setSplitRange(formatPagesListAsRange(next));
                            }}
                            className={`min-w-[32px] h-7 px-1.5 rounded-lg text-[11px] font-mono-nums font-bold border transition-colors ${
                              isSel
                                ? 'bg-[#2563EB] text-white border-[#2563EB]'
                                : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {pNum}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              {splitMode !== 'custom' && primaryDoc && (
                <p className="text-[11px] text-slate-500">
                  {splitMode === 'each-zip'
                    ? language === 'bn'
                      ? `মোট ${primaryDoc.pageCount}টি পৃষ্ঠা আলাদা PDF হয়ে একটি ZIP ফাইলে সংরক্ষিত হবে।`
                      : `Exports all ${primaryDoc.pageCount} page(s) as separate PDFs inside a single ZIP file.`
                    : language === 'bn'
                    ? `${splitMode === 'odd' ? 'বিজোড়' : 'জোড়'} পৃষ্ঠাগুলো নিয়ে নতুন পিডিএফ তৈরি হবে।`
                    : `Extracts all ${splitMode} page numbers from 1 to ${primaryDoc.pageCount}.`}
                </p>
              )}
            </div>
          )}

          {toolId === 'compress' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                {(
                  [
                    { id: 'smart-images', label: language === 'bn' ? 'স্মার্ট (টেক্সট স্পষ্ট)' : 'Smart' },
                    { id: 'object-streams', label: language === 'bn' ? 'লসলেস' : 'Lossless' },
                    { id: 'raster-medium', label: language === 'bn' ? 'ব্যালান্সড' : 'Balanced' },
                    { id: 'raster-compact', label: language === 'bn' ? 'সর্বোচ্চ' : 'Maximum' },
                    { id: 'target-size', label: language === 'bn' ? 'টার্গেট সাইজ' : 'Target KB' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setCompressMode(m.id)}
                    className={`min-h-[42px] px-2 rounded-xl text-xs font-semibold border ${
                      compressMode === m.id
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">
                {compressMode === 'smart-images'
                  ? language === 'bn'
                    ? 'ভেক্টর লেখা, ফন্ট ও লিংক ১০০% স্পষ্ট রেখে শুধুমাত্র বড় ছবিগুলো কমপ্রেস করে।'
                    : 'Downsamples heavy embedded photos while keeping all vector text, fonts & links 100% sharp.'
                  : compressMode === 'object-streams'
                  ? language === 'bn'
                    ? 'টেক্সট ও ভেক্টর কোয়ালিটি ১০০% ঠিক রেখে ফাইল হালকা করে।'
                    : 'Keeps crisp vector text & lossless structure while trimming overhead.'
                  : compressMode === 'raster-medium'
                  ? language === 'bn'
                    ? 'ছবিযুক্ত ও স্ক্যান পিডিএফের জন্য ভারসাম্যপূর্ণ সাইজ ও স্পষ্টতা।'
                    : 'Balances clarity and strong size reduction; never bloats clean vector PDFs.'
                  : compressMode === 'raster-compact'
                  ? language === 'bn'
                    ? 'সর্বোচ্চ মেমোরি সাশ্রয়ের জন্য ছোট ফাইল সাইজ।'
                    : 'Aggressive size reduction ideal for email or portal uploads.'
                  : language === 'bn'
                  ? 'নির্দিষ্ট কিলোবাইট সীমার কাছাকাছি আনতে স্বয়ংক্রিয়ভাবে প্রিসেট চেষ্টা করে।'
                  : 'Automatically searches quality presets to fit under your KB limit.'}
              </p>

              {compressMode === 'target-size' && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[100, 200, 500, 1024].map((kb) => (
                      <button
                        key={kb}
                        type="button"
                        onClick={() => setTargetKb(kb)}
                        className={`px-2.5 py-1.5 rounded-lg font-mono-nums font-semibold border ${
                          targetKb === kb
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {kb >= 1024 ? '1 MB' : `${kb} KB`}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">
                      {language === 'bn' ? 'টার্গেট সাইজ (KB):' : 'Target Max Size (KB):'}
                    </span>
                    <input
                      type="number"
                      min={40}
                      max={25000}
                      value={targetKb}
                      onChange={(e) => setTargetKb(Number(e.target.value) || 200)}
                      className="w-28 min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-nums text-right"
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {toolId === 'extractImages' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">
                    {language === 'bn' ? 'ছবির ফরম্যাট' : 'Image Format'}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'image/png', label: 'PNG' },
                        { id: 'image/jpeg', label: 'JPG' },
                        { id: 'image/webp', label: 'WebP' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setExportImgFormat(f.id)}
                        className={`min-h-[38px] rounded-xl font-bold border ${
                          exportImgFormat === f.id
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">
                    {language === 'bn' ? 'রেজোলিউশন (DPI)' : 'Resolution (DPI)'}
                  </label>
                  <div className="grid grid-cols-4 gap-1">
                    {([72, 150, 300, 600] as const).map((dpi) => (
                      <button
                        key={dpi}
                        type="button"
                        onClick={() => setExportDpi(dpi)}
                        className={`min-h-[38px] rounded-xl font-mono-nums font-bold border ${
                          exportDpi === dpi
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {dpi}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {exportImgFormat !== 'image/png' && (
                <label className="block">
                  <div className="flex items-center justify-between font-semibold text-slate-500 mb-1">
                    <span>{language === 'bn' ? 'ছবির মান (Quality)' : 'Image Quality'}</span>
                    <span className="font-mono-nums text-[#2563EB]">
                      {Math.round(exportImgQuality * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1}
                    step={0.02}
                    value={exportImgQuality}
                    onChange={(e) => setExportImgQuality(Number(e.target.value))}
                    className="w-full accent-[#2563EB]"
                  />
                </label>
              )}

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="font-semibold text-slate-500">
                    {language === 'bn' ? 'পৃষ্ঠা নির্বাচন (খালি রাখলে সব)' : 'Page Range (leave blank for all)'}
                  </label>
                  {primaryDoc && (
                    <span className="text-[10.5px] font-mono-nums text-slate-400">
                      1-{primaryDoc.pageCount}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={exportPageRangeInput}
                  onChange={(e) => setExportPageRangeInput(e.target.value)}
                  placeholder={
                    primaryDoc ? `e.g. 1, 3-${primaryDoc.pageCount}` : 'e.g. 1, 3-5'
                  }
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono-nums"
                />
              </div>
            </div>
          )}

          {toolId === 'rotate' && (
            <div className="space-y-2.5 text-xs">
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { deg: 90, label: language === 'bn' ? '৯০° ডান ↻' : '90° Right ↻' },
                  { deg: 180, label: language === 'bn' ? '১৮০° উল্টো ⇅' : '180° Flip ⇅' },
                  { deg: 270, label: language === 'bn' ? '২৭০° বাম ↺' : '270° Left ↺' },
                ].map((opt) => (
                  <button
                    key={opt.deg}
                    type="button"
                    onClick={() => setRotateAngle(opt.deg)}
                    className={`min-h-[42px] rounded-xl font-semibold border ${
                      rotateAngle === opt.deg
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setRotateScope('all')}
                  className={`min-h-[38px] rounded-xl font-semibold border ${
                    rotateScope === 'all'
                      ? 'bg-[#2563EB]/10 text-[#2563EB] border-[#2563EB]'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'bn' ? 'সব পৃষ্ঠা' : 'All Pages'}
                </button>
                <button
                  type="button"
                  onClick={() => setRotateScope('specific')}
                  className={`min-h-[38px] rounded-xl font-semibold border ${
                    rotateScope === 'specific'
                      ? 'bg-[#2563EB]/10 text-[#2563EB] border-[#2563EB]'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'bn' ? 'নির্দিষ্ট পৃষ্ঠা' : 'Specific Pages'}
                </button>
              </div>
              {rotateScope === 'specific' && (
                <input
                  type="text"
                  value={rotatePagesInput}
                  onChange={(e) => setRotatePagesInput(e.target.value)}
                  placeholder={
                    primaryDoc
                      ? `e.g. 1, 3-5 (max ${primaryDoc.pageCount})`
                      : 'e.g. 1, 3-5'
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono-nums"
                />
              )}
            </div>
          )}

          {toolId === 'cropPdf' && (
            <div className="space-y-3 text-xs">
              {primaryDoc && (
                <div className="rounded-2xl bg-slate-950 p-3 flex flex-col items-center justify-center min-h-[180px] gap-2.5">
                  {primaryDoc.pageCount > 1 && (
                    <div className="flex items-center justify-between w-full max-w-xs px-2 py-1 rounded-xl bg-slate-900/90 border border-slate-800 text-slate-200">
                      <button
                        type="button"
                        disabled={safeCropPage <= 1}
                        onClick={() => setCropPreviewPage((p) => Math.max(1, p - 1))}
                        aria-label="Previous crop preview page"
                        className="p-1 rounded-lg hover:bg-slate-800 disabled:opacity-35"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="font-mono-nums text-[11px] font-bold">
                        {language === 'bn'
                          ? `প্রিভিউ পৃষ্ঠা ${safeCropPage} / ${primaryDoc.pageCount}`
                          : `Preview Page ${safeCropPage} / ${primaryDoc.pageCount}`}
                      </span>
                      <button
                        type="button"
                        disabled={safeCropPage >= primaryDoc.pageCount}
                        onClick={() =>
                          setCropPreviewPage((p) => Math.min(primaryDoc.pageCount, p + 1))
                        }
                        aria-label="Next crop preview page"
                        className="p-1 rounded-lg hover:bg-slate-800 disabled:opacity-35"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                  {cropPreviewLoading ? (
                    <div className="flex flex-col items-center gap-1.5 text-slate-400">
                      <Loader2 className="w-5 h-5 animate-spin text-[#06B6D4]" />
                      <span>{language === 'bn' ? 'প্রিভিউ লোড হচ্ছে...' : 'Loading preview...'}</span>
                    </div>
                  ) : cropPreviewUrl ? (
                    <div className="relative inline-block overflow-hidden rounded border border-slate-700 shadow-lg">
                      <img
                        src={cropPreviewUrl}
                        alt={`Crop preview page ${safeCropPage}`}
                        className="block max-h-[210px] w-auto object-contain"
                      />
                      <div
                        className="pointer-events-none absolute inset-x-0 top-0 bg-black/60"
                        style={{ height: `${cropTopPct}%` }}
                      />
                      <div
                        className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/60"
                        style={{ height: `${cropBottomPct}%` }}
                      />
                      <div
                        className="pointer-events-none absolute left-0 bg-black/60"
                        style={{
                          top: `${cropTopPct}%`,
                          bottom: `${cropBottomPct}%`,
                          width: `${cropLeftPct}%`,
                        }}
                      />
                      <div
                        className="pointer-events-none absolute right-0 bg-black/60"
                        style={{
                          top: `${cropTopPct}%`,
                          bottom: `${cropBottomPct}%`,
                          width: `${cropRightPct}%`,
                        }}
                      />
                      <div
                        className="pointer-events-none absolute border-2 border-[#06B6D4]"
                        style={{
                          top: `${cropTopPct}%`,
                          bottom: `${cropBottomPct}%`,
                          left: `${cropLeftPct}%`,
                          right: `${cropRightPct}%`,
                        }}
                      />
                    </div>
                  ) : (
                    <span className="text-slate-400 flex items-center gap-1.5">
                      <Crop className="w-4 h-4" />
                      {language === 'bn' ? 'প্রিভিউ অনুপলব্ধ' : 'Preview unavailable'}
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCropTopPct(5);
                    setCropRightPct(5);
                    setCropBottomPct(5);
                    setCropLeftPct(5);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold"
                >
                  {language === 'bn' ? '৫% মার্জিন' : 'Trim 5%'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCropTopPct(10);
                    setCropRightPct(10);
                    setCropBottomPct(10);
                    setCropLeftPct(10);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold"
                >
                  {language === 'bn' ? '১০% মার্জিন' : 'Trim 10%'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCropTopPct(4);
                    setCropRightPct(12);
                    setCropBottomPct(4);
                    setCropLeftPct(12);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold"
                >
                  {language === 'bn' ? 'সাইড মার্জিন (১২%)' : 'Narrow Sides (12%)'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCropTopPct(0);
                    setCropRightPct(0);
                    setCropBottomPct(0);
                    setCropLeftPct(0);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{language === 'bn' ? 'রিসেট' : 'Reset'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    {language === 'bn' ? 'উপরে' : 'Top'} ({cropTopPct}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={cropTopPct}
                    onChange={(e) => setCropTopPct(Number(e.target.value))}
                    className="w-full accent-[#2563EB]"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    {language === 'bn' ? 'নিচে' : 'Bottom'} ({cropBottomPct}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={cropBottomPct}
                    onChange={(e) => setCropBottomPct(Number(e.target.value))}
                    className="w-full accent-[#2563EB]"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    {language === 'bn' ? 'বামে' : 'Left'} ({cropLeftPct}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={cropLeftPct}
                    onChange={(e) => setCropLeftPct(Number(e.target.value))}
                    className="w-full accent-[#2563EB]"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    {language === 'bn' ? 'ডানে' : 'Right'} ({cropRightPct}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={cropRightPct}
                    onChange={(e) => setCropRightPct(Number(e.target.value))}
                    className="w-full accent-[#2563EB]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setCropScope('all')}
                  className={`min-h-[38px] rounded-xl font-semibold border ${
                    cropScope === 'all'
                      ? 'bg-[#2563EB]/10 text-[#2563EB] border-[#2563EB]'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'bn' ? 'সব পৃষ্ঠা' : 'All Pages'}
                </button>
                <button
                  type="button"
                  onClick={() => setCropScope('specific')}
                  className={`min-h-[38px] rounded-xl font-semibold border ${
                    cropScope === 'specific'
                      ? 'bg-[#2563EB]/10 text-[#2563EB] border-[#2563EB]'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'bn' ? 'নির্দিষ্ট পৃষ্ঠা' : 'Specific Pages'}
                </button>
              </div>

              {cropScope === 'specific' && (
                <input
                  type="text"
                  value={cropPagesInput}
                  onChange={(e) => setCropPagesInput(e.target.value)}
                  placeholder={
                    primaryDoc
                      ? `e.g. 1, 3-5 (max ${primaryDoc.pageCount})`
                      : 'e.g. 1, 3-5'
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono-nums"
                />
              )}
            </div>
          )}

          {toolId === 'pageSetup' && (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-500 mb-1">
                  {language === 'bn' ? 'পেজের মাপ' : 'Paper Size'}
                </label>
                <select
                  value={targetPaperSize}
                  onChange={(e) => setTargetPaperSize(e.target.value as PaperSizeKey)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                >
                  {Object.values(PAPER_DIMENSIONS).map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              {targetPaperSize === 'Custom' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-500 mb-1">Width (mm)</label>
                    <input
                      type="number"
                      min={40}
                      value={customWidthMm}
                      onChange={(e) => setCustomWidthMm(Number(e.target.value) || 210)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-500 mb-1">Height (mm)</label>
                    <input
                      type="number"
                      min={40}
                      value={customHeightMm}
                      onChange={(e) => setCustomHeightMm(Number(e.target.value) || 297)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-500 mb-1">
                  {language === 'bn' ? 'দিক (ওরিয়েন্টেশন)' : 'Orientation'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['portrait', 'landscape'] as const).map((ori) => (
                    <button
                      key={ori}
                      type="button"
                      onClick={() => setTargetOrientation(ori)}
                      className={`min-h-[42px] rounded-xl font-semibold capitalize border ${
                        targetOrientation === ori
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {ori}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {toolId === 'watermark' && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {['CONFIDENTIAL', 'DRAFT', 'COPY', 'URGENT'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setWatermarkText(preset)}
                    className={`px-2.5 py-1 rounded-lg font-bold border ${
                      watermarkText === preset
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                placeholder={language === 'bn' ? 'ওয়াটারমার্ক টেক্সট (English বা বাংলা)' : 'Watermark text (English or বাংলা)'}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  {language === 'bn' ? 'স্বচ্ছতা' : 'Opacity'} ({Math.round(watermarkOpacity * 100)}%)
                  <input
                    type="range"
                    min={0.1}
                    max={0.7}
                    step={0.05}
                    value={watermarkOpacity}
                    onChange={(e) => setWatermarkOpacity(Number(e.target.value))}
                    className="w-full accent-[#2563EB]"
                  />
                </label>
                <label className="block">
                  {language === 'bn' ? 'ফন্ট সাইজ' : 'Font Size'} ({watermarkFontSize}pt)
                  <input
                    type="range"
                    min={20}
                    max={84}
                    step={2}
                    value={watermarkFontSize}
                    onChange={(e) => setWatermarkFontSize(Number(e.target.value))}
                    className="w-full accent-[#2563EB]"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {[-45, 0, 30, 45, 90].map((ang) => (
                    <button
                      key={ang}
                      type="button"
                      onClick={() => setWatermarkAngle(ang)}
                      className={`px-2 py-1 rounded-lg font-mono-nums font-semibold border ${
                        watermarkAngle === ang
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {ang}°
                    </button>
                  ))}
                </div>
                <input
                  type="color"
                  value={watermarkColor}
                  onChange={(e) => setWatermarkColor(e.target.value)}
                  className="w-10 h-9 rounded-xl shrink-0"
                />
              </div>
              {/* Compact Live Watermark Preview */}
              <div className="h-24 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-center overflow-hidden relative">
                <span
                  style={{
                    color: watermarkColor,
                    opacity: watermarkOpacity,
                    fontSize: Math.max(12, Math.min(28, watermarkFontSize * 0.45)),
                    transform: `rotate(${-watermarkAngle}deg)`,
                  }}
                  className="font-bold tracking-wider select-none pointer-events-none whitespace-nowrap"
                >
                  {watermarkText.trim() || 'CONFIDENTIAL'}
                </span>
              </div>
            </div>
          )}

          {toolId === 'pageNumbers' && (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-500 mb-1.5">
                  {language === 'bn' ? 'অবস্থান (Position)' : 'Position'}
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'top-left', label: language === 'bn' ? 'উপরে বাম' : 'Top Left' },
                      { id: 'top-center', label: language === 'bn' ? 'উপরে মাঝ' : 'Top Center' },
                      { id: 'top-right', label: language === 'bn' ? 'উপরে ডান' : 'Top Right' },
                      { id: 'bottom-left', label: language === 'bn' ? 'নিচে বাম' : 'Bottom Left' },
                      { id: 'bottom-center', label: language === 'bn' ? 'নিচে মাঝ' : 'Bottom Center' },
                      { id: 'bottom-right', label: language === 'bn' ? 'নিচে ডান' : 'Bottom Right' },
                    ] as const
                  ).map((pos) => (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() => setPageNumPos(pos.id)}
                      className={`min-h-[38px] px-2 rounded-xl font-semibold border ${
                        pageNumPos === pos.id
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-500 mb-1.5">
                  {language === 'bn' ? 'নম্বর ফরম্যাট' : 'Number Format'}
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'pageOfTotal', label: 'Page 1 of N' },
                      { id: 'slash', label: '1 / N' },
                      { id: 'number', label: '1, 2, 3' },
                    ] as const
                  ).map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => setPageNumFormat(fmt.id)}
                      className={`min-h-[38px] px-2 rounded-xl font-mono-nums font-semibold border ${
                        pageNumFormat === fmt.id
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="block font-semibold text-slate-500 mb-1">
                    {language === 'bn' ? 'শুরুর নম্বর' : 'Start Number'}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    value={pageNumStart}
                    onChange={(e) => setPageNumStart(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-nums"
                  />
                </label>
                <label className="block">
                  <span className="block font-semibold text-slate-500 mb-1">
                    {language === 'bn' ? 'ফন্ট সাইজ (pt)' : 'Font Size (pt)'}
                  </span>
                  <input
                    type="number"
                    min={7}
                    max={20}
                    value={pageNumFontSize}
                    onChange={(e) =>
                      setPageNumFontSize(Math.max(7, Math.min(20, Number(e.target.value) || 10)))
                    }
                    className="w-full min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-nums"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={pageNumSkipFirst}
                  onChange={(e) => setPageNumSkipFirst(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB] rounded"
                />
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {language === 'bn'
                    ? 'প্রথম পৃষ্ঠায় (কভার পেজ) নম্বর বাদ দিন'
                    : 'Skip first page (Cover page)'}
                </span>
              </label>
            </div>
          )}

          {toolId === 'headerFooter' && (
            <div className="space-y-2.5 text-xs">
              <input
                type="text"
                value={headerTxt}
                onChange={(e) => setHeaderTxt(e.target.value)}
                placeholder={language === 'bn' ? 'হেডার টেক্সট (English বা বাংলা)' : 'Header text (English or বাংলা)'}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
              <input
                type="text"
                value={footerTxt}
                onChange={(e) => setFooterTxt(e.target.value)}
                placeholder={language === 'bn' ? 'ফুটার টেক্সট (English বা বাংলা)' : 'Footer text (English or বাংলা)'}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
              <div className="flex items-center gap-2">
                <div className="grid grid-cols-3 gap-1 flex-1">
                  {(['left', 'center', 'right'] as const).map((al) => (
                    <button
                      key={al}
                      type="button"
                      onClick={() => setHeaderFooterAlign(al)}
                      className={`min-h-[38px] rounded-xl font-semibold capitalize border ${
                        headerFooterAlign === al
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {al}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={7}
                  max={18}
                  step={0.5}
                  value={headerFooterFontSize}
                  onChange={(e) =>
                    setHeaderFooterFontSize(Math.max(7, Math.min(18, Number(e.target.value) || 9.5)))
                  }
                  aria-label="Header Footer Font Size"
                  className="w-16 min-h-[38px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-nums text-center"
                />
                <input
                  type="color"
                  value={headerFooterColor}
                  onChange={(e) => setHeaderFooterColor(e.target.value)}
                  className="w-10 h-9 rounded-xl shrink-0"
                />
              </div>
              <p className="text-[11px] text-slate-500">
                {language === 'bn'
                  ? 'ইংরেজি ও বাংলা ইউনিকোড টেক্সট সঠিকভাবে যুক্ত হয়।'
                  : 'Supports both English and Unicode (Bengali/other scripts).'}
              </p>
            </div>
          )}

          {toolId === 'pdfToDocx' && (
            <div className="space-y-2.5 text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="font-bold text-[#142B4A] dark:text-slate-200">
                {language === 'bn' ? 'ওয়ার্ড কনভার্সন অপশন' : 'Word Conversion Options'}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setDocxLayoutMode('flowing')}
                  className={`min-h-[38px] px-2 rounded-xl font-semibold border ${
                    docxLayoutMode === 'flowing'
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'bn' ? 'ফ্লোয়িং এডিটেবল' : 'Flowing Editable'}
                </button>
                <button
                  type="button"
                  onClick={() => setDocxLayoutMode('exact')}
                  className={`min-h-[38px] px-2 rounded-xl font-semibold border ${
                    docxLayoutMode === 'exact'
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'bn' ? 'হুবহু লেআউট (Exact)' : 'Exact Layout'}
                </button>
              </div>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={docxPageBreaks}
                  onChange={(e) => setDocxPageBreaks(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB] rounded"
                />
                <span className="font-medium">
                  {language === 'bn'
                    ? 'মূল পিডিএফ অনুযায়ী পেজ ব্রেক রাখুন'
                    : 'Preserve page breaks between PDF pages'}
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={docxIncludeVisual}
                  onChange={(e) => setDocxIncludeVisual(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB] rounded"
                />
                <span className="font-medium">
                  {language === 'bn'
                    ? 'স্ক্যান পেজে ছবি যুক্ত করুন (ফাঁকা দেখাবে না)'
                    : 'Embed visual image on scanned/image-only pages'}
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={docxUseOcr}
                  onChange={(e) => setDocxUseOcr(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB] rounded"
                />
                <span className="font-medium">
                  {language === 'bn'
                    ? 'স্ক্যান করা পেজে OCR চালিয়ে এডিটেবল টেক্সট নিন'
                    : 'Run OCR on scanned pages to extract editable text'}
                </span>
              </label>
              {docxUseOcr && (
                <div className="flex items-center justify-between gap-2 pt-1 pl-6">
                  <span className="text-[11px] font-semibold text-slate-500">
                    {language === 'bn' ? 'OCR ভাষা:' : 'OCR Language:'}
                  </span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'eng+ben', label: 'EN + বাংলা' },
                        { id: 'eng', label: 'English' },
                        { id: 'ben', label: 'বাংলা' },
                      ] as const
                    ).map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => setDocxOcrLang(l.id)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold border ${
                          docxOcrLang === l.id
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {toolId === 'pdfToXlsx' && (
            <div className="space-y-2.5 text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="font-bold text-[#142B4A] dark:text-slate-200">
                {language === 'bn' ? 'এক্সেল শিট ও টেবিল অপশন' : 'Excel Sheet & Table Options'}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setXlsxMergeSheets(false)}
                  className={`min-h-[38px] px-2 rounded-xl font-semibold border ${
                    !xlsxMergeSheets
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'bn' ? 'প্রতি পেজে আলাদা শিট' : 'Sheet per Page'}
                </button>
                <button
                  type="button"
                  onClick={() => setXlsxMergeSheets(true)}
                  className={`min-h-[38px] px-2 rounded-xl font-semibold border ${
                    xlsxMergeSheets
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'bn' ? 'সব পেজ এক শিটে' : 'Merge Into 1 Sheet'}
                </button>
              </div>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={xlsxTablesOnly}
                  onChange={(e) => setXlsxTablesOnly(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB] rounded"
                />
                <span className="font-medium">
                  {language === 'bn'
                    ? 'শুধুমাত্র শনাক্তকৃত টেবিলগুলো এক্সট্র্যাক্ট করুন'
                    : 'Only extract detected tables'}
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={xlsxUseOcr}
                  onChange={(e) => setXlsxUseOcr(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB] rounded"
                />
                <span className="font-medium">
                  {language === 'bn'
                    ? 'স্ক্যান পেজের টেবিলে OCR ব্যবহার করুন'
                    : 'Use OCR for scanned PDF tables'}
                </span>
              </label>
              {xlsxUseOcr && (
                <div className="flex items-center justify-between gap-2 pt-1 pl-6">
                  <span className="text-[11px] font-semibold text-slate-500">
                    {language === 'bn' ? 'OCR ভাষা:' : 'OCR Language:'}
                  </span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'eng+ben', label: 'EN + বাংলা' },
                        { id: 'eng', label: 'English' },
                        { id: 'ben', label: 'বাংলা' },
                      ] as const
                    ).map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => setXlsxOcrLang(l.id)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold border ${
                          xlsxOcrLang === l.id
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {toolId === 'pdfToPptx' && (
            <div className="space-y-2.5 text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="font-bold text-[#142B4A] dark:text-slate-200">
                {language === 'bn' ? 'পাওয়ারপয়েন্ট কনভার্সন মোড' : 'PowerPoint Slide Mode'}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPptxMode('editable')}
                  className={`min-h-[40px] px-2 rounded-xl font-semibold border ${
                    pptxMode === 'editable'
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'bn' ? 'এডিটেবল টেক্সট ও টেবিল' : 'Editable Text & Tables'}
                </button>
                <button
                  type="button"
                  onClick={() => setPptxMode('visual')}
                  className={`min-h-[40px] px-2 rounded-xl font-semibold border ${
                    pptxMode === 'visual'
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'bn' ? 'হুবহু ভিজ্যুয়াল স্লাইড' : 'Exact Visual Slides'}
                </button>
              </div>
              {pptxMode === 'editable' && (
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pptxUseOcr}
                    onChange={(e) => setPptxUseOcr(e.target.checked)}
                    className="w-4 h-4 accent-[#2563EB] rounded"
                  />
                  <span className="font-medium">
                    {language === 'bn'
                      ? 'স্ক্যান পেজে OCR এডিটেবল টেক্সট বক্স যোগ করুন'
                      : 'Add OCR editable text box on scanned slides'}
                  </span>
                </label>
              )}
            </div>
          )}

          {(toolId === 'protectVault' || toolId === 'unlockPdf') && (
            <div className="space-y-2.5">
              {toolId === 'protectVault' && (
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setProtectMode('pdf-standard')}
                    className={`min-h-[42px] px-2.5 rounded-xl font-semibold border transition-colors ${
                      protectMode === 'pdf-standard'
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {language === 'bn' ? 'স্ট্যান্ডার্ড PDF পাসওয়ার্ড' : 'Shareable PDF Password'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProtectMode('vault-aes');
                      setBatchMode(false);
                    }}
                    className={`min-h-[42px] px-2.5 rounded-xl font-semibold border transition-colors ${
                      protectMode === 'vault-aes'
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {language === 'bn' ? 'অ্যাপ ভল্ট (AES-256)' : 'App Vault (AES-256)'}
                  </button>
                </div>
              )}

              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !running) {
                      void handleRun();
                    }
                  }}
                  placeholder={
                    toolId === 'protectVault'
                      ? protectMode === 'pdf-standard'
                        ? language === 'bn'
                          ? 'ওপেন পাসওয়ার্ড দিন (সর্বনিম্ন ৪ অক্ষর)...'
                          : 'Enter Document Open password (min 4 chars)...'
                        : language === 'bn'
                        ? 'ভল্ট এনক্রিপশন পাসওয়ার্ড দিন (সর্বনিম্ন ৪ অক্ষর)...'
                        : 'Enter Vault encryption password (min 4 chars)...'
                      : language === 'bn'
                      ? 'বর্তমান পিডিএফ পাসওয়ার্ড দিন...'
                      : 'Enter current PDF password...'
                  }
                  className="w-full min-h-[44px] pl-3 pr-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {toolId === 'protectVault' && protectMode === 'pdf-standard' && (
                <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-500 mb-1">
                      {language === 'bn' ? 'এনক্রিপশন সাইফার' : 'Encryption Cipher'}
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'aes-256', label: 'AES-256' },
                          { id: 'aes-128', label: 'AES-128' },
                          { id: 'rc4-128', label: 'RC4-128' },
                        ] as const
                      ).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setProtectCipher(c.id)}
                          className={`min-h-[34px] rounded-lg font-mono-nums font-bold border ${
                            protectCipher === c.id
                              ? 'bg-[#2563EB] text-white border-[#2563EB]'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="relative">
                    <input
                      type={showOwnerPassword ? 'text' : 'password'}
                      value={ownerPasswordInput}
                      onChange={(e) => setOwnerPasswordInput(e.target.value)}
                      placeholder={
                        language === 'bn'
                          ? 'ওনার / পারমিশন পাসওয়ার্ড (ঐচ্ছিক)'
                          : 'Owner / Permissions password (optional)'
                      }
                      className="w-full min-h-[38px] pl-3 pr-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOwnerPassword((v) => !v)}
                      aria-label={showOwnerPassword ? 'Hide owner password' : 'Show owner password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white"
                    >
                      {showOwnerPassword ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <div>
                    <p className="font-semibold text-slate-500 mb-1.5">
                      {language === 'bn' ? 'ডকুমেন্ট অনুমতি (Permissions)' : 'Document Permissions'}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          {
                            key: 'allowPrint',
                            label: language === 'bn' ? 'প্রিন্ট অনুমতি' : 'Allow Print',
                          },
                          {
                            key: 'allowCopy',
                            label: language === 'bn' ? 'কপি ও এক্সট্র্যাক্ট' : 'Allow Copy',
                          },
                          {
                            key: 'allowModify',
                            label: language === 'bn' ? 'এডিট ও পরিবর্তন' : 'Allow Modify',
                          },
                          {
                            key: 'allowAnnotate',
                            label: language === 'bn' ? 'টীকা ও স্বাক্ষর' : 'Allow Annotate',
                          },
                        ] as const
                      ).map((perm) => (
                        <label
                          key={perm.key}
                          className="flex items-center gap-2 cursor-pointer select-none"
                        >
                          <input
                            type="checkbox"
                            checked={protectPermissions[perm.key]}
                            onChange={(e) =>
                              setProtectPermissions((prev) => ({
                                ...prev,
                                [perm.key]: e.target.checked,
                              }))
                            }
                            className="w-3.5 h-3.5 accent-[#2563EB] rounded"
                          />
                          <span className="font-medium">{perm.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {toolId === 'protectVault' && (
                <p className="text-[11px] text-slate-500 flex items-start gap-1.5 leading-relaxed">
                  <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#2563EB]" />
                  <span>
                    {protectMode === 'pdf-standard'
                      ? language === 'bn'
                        ? `এটি স্ট্যান্ডার্ড পাসওয়ার্ডযুক্ত PDF তৈরি করে (${protectCipher.toUpperCase()}) — Chrome, Adobe, Android বা Windows-এ খোলার আগে পাসওয়ার্ড চাইবে এবং অনুমতি নিয়ন্ত্রণ কার্যকর থাকবে।`
                        : `Creates a standard password-encrypted PDF (${protectCipher.toUpperCase()}) with permission controls — compatible with Chrome, Adobe Acrobat, Android & Windows.`
                      : language === 'bn'
                      ? 'এটি PDF MASTER-এর নিজস্ব লোকাল AES-256-GCM ভল্ট এনক্রিপশন (PBKDF2)। বাইরের রিডারে শেয়ার বা খোলার আগে ফাইলস ট্যাব থেকে ডিক্রিপ্ট করুন।'
                      : 'Locks the document inside PDF MASTER local Vault using Web Crypto AES-256-GCM (PBKDF2). Unlock it from Files before sharing to external PDF readers.'}
                  </span>
                </p>
              )}
              {toolId === 'unlockPdf' && (
                <p className="text-[11px] text-slate-500 flex items-start gap-1.5">
                  <Unlock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#2563EB]" />
                  <span>
                    {language === 'bn'
                      ? 'শুধুমাত্র আপনার বৈধ অ্যাক্সেস থাকা ডকুমেন্টই আনলক করুন।'
                      : 'Only unlock documents you are legally authorized to access.'}
                  </span>
                </p>
              )}
            </div>
          )}

          {toolId === 'splitBySize' && (
            <div className="space-y-2.5 text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="font-bold text-[#142B4A] dark:text-slate-200">
                {language === 'bn' ? 'প্রতি অংশের সর্বোচ্চ সাইজ (MB)' : 'Max Size Per Part (MB)'}
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {[1, 2, 5, 10].map((mb) => (
                  <button
                    key={mb}
                    type="button"
                    onClick={() => setSplitMaxMb(mb)}
                    className={`min-h-[36px] rounded-xl font-mono-nums font-bold border ${
                      splitMaxMb === mb
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {mb} MB
                  </button>
                ))}
              </div>
              <label className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {language === 'bn' ? 'কাস্টম সীমা (MB):' : 'Custom Limit (MB):'}
                </span>
                <input
                  type="number"
                  min={0.2}
                  max={100}
                  step={0.5}
                  value={splitMaxMb}
                  onChange={(e) => setSplitMaxMb(Math.max(0.2, Number(e.target.value) || 2))}
                  className="w-24 min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-nums text-right"
                />
              </label>
            </div>
          )}

          {toolId === 'nUpPrint' && (
            <div className="space-y-3 text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div>
                <p className="font-bold text-[#142B4A] dark:text-slate-200 mb-1.5">
                  {language === 'bn' ? 'প্রিন্ট লেআউট (N-Up / বুকলেট)' : 'Sheet Imposition Layout'}
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: '2-up', label: language === 'bn' ? '২-আপ (2/শিট)' : '2-Up Sheet' },
                      { id: '4-up', label: language === 'bn' ? '৪-আপ (4/শিট)' : '4-Up Grid' },
                      { id: 'booklet', label: language === 'bn' ? 'বুকলেট ভাঁজ' : 'Booklet' },
                    ] as const
                  ).map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        setNUpLayout(l.id);
                        setNUpOrientation(l.id === '4-up' ? 'portrait' : 'landscape');
                      }}
                      className={`min-h-[38px] px-2 rounded-xl font-semibold border ${
                        nUpLayout === l.id
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="block font-semibold text-slate-500 mb-1">
                    {language === 'bn' ? 'কাগজের মাপ' : 'Sheet Paper'}
                  </span>
                  <select
                    value={nUpPaperSize}
                    onChange={(e) => setNUpPaperSize(e.target.value as PaperSizeKey)}
                    className="w-full min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  >
                    {(['A4', 'Letter', 'Legal', 'A3'] as PaperSizeKey[]).map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </label>
                <div>
                  <span className="block font-semibold text-slate-500 mb-1">
                    {language === 'bn' ? 'দিক' : 'Orientation'}
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    {(['landscape', 'portrait'] as const).map((ori) => (
                      <button
                        key={ori}
                        type="button"
                        onClick={() => setNUpOrientation(ori)}
                        className={`min-h-[38px] rounded-xl font-semibold capitalize border ${
                          nUpOrientation === ori
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {ori === 'landscape'
                          ? language === 'bn'
                            ? 'আড়াআড়ি'
                            : 'Land'
                          : language === 'bn'
                          ? 'লম্বা'
                          : 'Port'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={nUpDrawBorders}
                    onChange={(e) => setNUpDrawBorders(e.target.checked)}
                    className="w-4 h-4 accent-[#2563EB] rounded"
                  />
                  <span className="font-medium">
                    {language === 'bn' ? 'পৃষ্ঠার চারপাশে বর্ডার আঁকুন' : 'Draw subtle page cell borders'}
                  </span>
                </label>
                <span className="font-mono-nums text-[11px] text-slate-500">
                  {language === 'bn' ? 'মার্জিন:' : 'Margin:'} {nUpMarginPt}pt
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={36}
                step={2}
                value={nUpMarginPt}
                onChange={(e) => setNUpMarginPt(Number(e.target.value))}
                className="w-full accent-[#2563EB]"
              />
            </div>
          )}

          {toolId === 'batesNumbering' && (
            <div className="space-y-3 text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#142B4A] dark:text-slate-200">
                  {language === 'bn' ? 'বেটস কোড প্রিভিউ' : 'Bates Stamp Format'}
                </span>
                <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono-nums font-bold text-[#2563EB]">
                  {batesPrefix}
                  {String(batesStart).padStart(batesDigits, '0')}
                  {batesSuffix}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={batesPrefix}
                  onChange={(e) => setBatesPrefix(e.target.value)}
                  placeholder={language === 'bn' ? 'প্রিফিক্স (যেমন CASE-)' : 'Prefix (e.g. CASE-)'}
                  className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-nums"
                />
                <input
                  type="text"
                  value={batesSuffix}
                  onChange={(e) => setBatesSuffix(e.target.value)}
                  placeholder={language === 'bn' ? 'সাফিক্স (ঐচ্ছিক)' : 'Suffix (optional)'}
                  className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-nums"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {language === 'bn' ? 'শুরু' : 'Start #'}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={999999}
                    value={batesStart}
                    onChange={(e) => setBatesStart(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full min-h-[36px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-nums"
                  />
                </label>
                <label className="block">
                  <span className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {language === 'bn' ? 'ডিজিট' : 'Digits'}
                  </span>
                  <input
                    type="number"
                    min={2}
                    max={10}
                    value={batesDigits}
                    onChange={(e) => setBatesDigits(Math.max(2, Math.min(10, Number(e.target.value) || 6)))}
                    className="w-full min-h-[36px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-nums"
                  />
                </label>
                <label className="block">
                  <span className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {language === 'bn' ? 'রঙ ও সাইজ' : 'Color'}
                  </span>
                  <div className="flex items-center gap-1">
                    <input
                      type="color"
                      value={batesColor}
                      onChange={(e) => setBatesColor(e.target.value)}
                      className="w-10 h-9 rounded-xl shrink-0"
                    />
                    <input
                      type="number"
                      min={7}
                      max={18}
                      value={batesFontSize}
                      onChange={(e) => setBatesFontSize(Math.max(7, Math.min(18, Number(e.target.value) || 10)))}
                      className="w-full min-h-[36px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-nums"
                    />
                  </div>
                </label>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'top-left', label: language === 'bn' ? 'উপরে বাম' : 'Top Left' },
                    { id: 'top-center', label: language === 'bn' ? 'উপরে মাঝ' : 'Top Center' },
                    { id: 'top-right', label: language === 'bn' ? 'উপরে ডান' : 'Top Right' },
                    { id: 'bottom-left', label: language === 'bn' ? 'নিচে বাম' : 'Bottom Left' },
                    { id: 'bottom-center', label: language === 'bn' ? 'নিচে মাঝ' : 'Bottom Center' },
                    { id: 'bottom-right', label: language === 'bn' ? 'নিচে ডান' : 'Bottom Right' },
                  ] as const
                ).map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => setBatesPosition(pos.id)}
                    className={`min-h-[34px] px-2 rounded-xl font-semibold border ${
                      batesPosition === pos.id
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {toolId === 'flattenPdf' && (
            <div className="space-y-2.5 text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                {language === 'bn'
                  ? 'সব ইন্টারেক্টিভ ফর্ম ফিল্ড, চেকবক্স, ড্রপডাউন এবং পপ-আপ টীকাকে স্থায়ী ভেক্টর কনটেন্টে রূপান্তর করে যাতে প্রাপক পরিবর্তন করতে না পারে।'
                  : 'Burns interactive form fields, checkboxes, dropdowns, and widget annotations directly into static page content so recipients cannot alter values.'}
              </p>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={flattenStripLinks}
                  onChange={(e) => setFlattenStripLinks(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB] rounded"
                />
                <span className="font-medium">
                  {language === 'bn'
                    ? 'ক্লিকেবল ওয়েব লিংকগুলোও সরিয়ে ফেলুন'
                    : 'Also remove clickable hyperlinks'}
                </span>
              </label>
            </div>
          )}

          {toolId === 'sanitizePdf' && (
            <div className="space-y-2 text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="font-bold text-[#142B4A] dark:text-slate-200">
                {language === 'bn' ? 'শেয়ারের আগে যা পরিষ্কার করা হবে' : 'Items to Purge Before Sharing'}
              </p>
              {(
                [
                  {
                    checked: sanitizeMetadata,
                    onChange: setSanitizeMetadata,
                    label:
                      language === 'bn'
                        ? 'লেখক, শিরোনাম, প্রোডিউসার, তারিখ ও XMP মেটাডাটা মুছুন'
                        : 'Strip Author, Title, Creator, Dates & XMP Metadata',
                  },
                  {
                    checked: sanitizeForms,
                    onChange: setSanitizeForms,
                    label:
                      language === 'bn'
                        ? 'ইন্টারেক্টিভ ফর্ম ফিল্ড ও টীকা ফ্ল্যাটেন করুন'
                        : 'Flatten interactive form fields & non-link annotations',
                  },
                  {
                    checked: sanitizeOutline,
                    onChange: setSanitizeOutline,
                    label:
                      language === 'bn'
                        ? 'বুকমার্ক, এমবেডেড ফাইল ও JavaScript/OpenAction স্ক্রিপ্ট মুছুন'
                        : 'Remove Outlines, Embedded Files & JavaScript/OpenActions',
                  },
                  {
                    checked: sanitizeLinks,
                    onChange: setSanitizeLinks,
                    label:
                      language === 'bn'
                        ? 'বাহ্যিক হাইপারলিংক (/Link) মুছুন'
                        : 'Strip all external hyperlinks',
                  },
                ] as const
              ).map((opt, idx) => (
                <label key={idx} className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={opt.checked}
                    onChange={(e) => opt.onChange(e.target.checked)}
                    className="w-4 h-4 accent-[#2563EB] rounded"
                  />
                  <span className="font-medium">{opt.label}</span>
                </label>
              ))}
            </div>
          )}

          {toolId === 'editMetadata' && (
            <div className="space-y-2">
              <input
                type="text"
                value={metaTitle}
                onChange={(e) => setMetaTitle(e.target.value)}
                placeholder={language === 'bn' ? 'ডকুমেন্ট শিরোনাম' : 'Document Title'}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
              <input
                type="text"
                value={metaAuthor}
                onChange={(e) => setMetaAuthor(e.target.value)}
                placeholder={language === 'bn' ? 'লেখক' : 'Author'}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
              <input
                type="text"
                value={metaSubject}
                onChange={(e) => setMetaSubject(e.target.value)}
                placeholder={language === 'bn' ? 'বিষয়' : 'Subject'}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
              <input
                type="text"
                value={metaKeywords}
                onChange={(e) => setMetaKeywords(e.target.value)}
                placeholder={language === 'bn' ? 'কীওয়ার্ড (কমা দিয়ে)' : 'Keywords (comma separated)'}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
            </div>
          )}

          {toolId === 'digitalSign' && (
            <div className="space-y-3 text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              {sigVerifyResult && (
                <div
                  className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                    sigVerifyResult.status === 'valid'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : sigVerifyResult.status === 'tampered'
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-bold truncate">
                      {sigVerifyResult.status === 'valid'
                        ? language === 'bn'
                          ? `যাচাইকৃত সিল · ${sigVerifyResult.signerName || ''}`
                          : `Verified Seal · ${sigVerifyResult.signerName || ''}`
                        : sigVerifyResult.status === 'tampered'
                        ? language === 'bn'
                          ? 'স্বাক্ষরের পর ফাইল পরিবর্তিত হয়েছে'
                          : 'Tamper Detected — Signature Mismatch'
                        : language === 'bn'
                        ? 'কোনো ক্রিপ্টোগ্রাফিক সিল নেই'
                        : 'Unsigned Document'}
                    </p>
                    <p className="text-[10.5px] opacity-80 truncate">
                      {sigVerifyResult.keyFingerprint || sigVerifyResult.reason}
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={sigSignerName}
                  onChange={(e) => setSigSignerName(e.target.value)}
                  placeholder={language === 'bn' ? 'স্বাক্ষরকারীর নাম' : 'Signer Full Name'}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <input
                  type="text"
                  value={sigSignerOrg}
                  onChange={(e) => setSigSignerOrg(e.target.value)}
                  placeholder={language === 'bn' ? 'প্রতিষ্ঠান (ঐচ্ছিক)' : 'Organization (optional)'}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <input
                type="text"
                value={sigReason}
                onChange={(e) => setSigReason(e.target.value)}
                placeholder={language === 'bn' ? 'স্বাক্ষরের কারণ' : 'Signing Reason'}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSigStampPage('page1')}
                  className={`min-h-[36px] rounded-xl font-semibold border ${
                    sigStampPage === 'page1'
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'bn' ? '১ম পৃষ্ঠায় দৃশ্যমান সিল' : 'Stamp Seal on Page 1'}
                </button>
                <button
                  type="button"
                  onClick={() => setSigStampPage('none')}
                  className={`min-h-[36px] rounded-xl font-semibold border ${
                    sigStampPage === 'none'
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'bn' ? 'শুধু অদৃশ্য হ্যাশ সিল' : 'Invisible Cryptographic Seal'}
                </button>
              </div>
            </div>
          )}

          {toolId === 'trueRedact' && primaryDoc && (
            <div className="space-y-3 text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#142B4A] dark:text-slate-200">
                  {language === 'bn'
                    ? 'ছবির উপর ড্র্যাগ করে রিড্যাক্ট অংশ বাছুন'
                    : 'Drag on Page Preview to Mark Redaction Areas'}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeRedactPage <= 1}
                    onClick={() => setRedactPage((p) => Math.max(1, p - 1))}
                    className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono-nums text-[11px] font-bold">
                    {safeRedactPage}/{primaryDoc.pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={safeRedactPage >= primaryDoc.pageCount}
                    onClick={() => setRedactPage((p) => Math.min(primaryDoc.pageCount, p + 1))}
                    className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-slate-950 p-2 flex flex-col items-center justify-center min-h-[210px]">
                {redactPreviewLoading ? (
                  <Loader2 className="w-5 h-5 animate-spin text-[#06B6D4]" />
                ) : redactPreviewUrl ? (
                  <div
                    className="relative inline-block select-none touch-none cursor-crosshair overflow-hidden rounded border border-slate-700"
                    onPointerDown={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
                      setRedactDragStart({ x, y });
                      setRedactDraftBox({
                        pageNumber: safeRedactPage,
                        xPct: x,
                        yPct: y,
                        wPct: 0,
                        hPct: 0,
                      });
                    }}
                    onPointerMove={(e) => {
                      if (!redactDragStart) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
                      setRedactDraftBox({
                        pageNumber: safeRedactPage,
                        xPct: Math.min(redactDragStart.x, x),
                        yPct: Math.min(redactDragStart.y, y),
                        wPct: Math.abs(x - redactDragStart.x),
                        hPct: Math.abs(y - redactDragStart.y),
                      });
                    }}
                    onPointerUp={() => {
                      if (
                        redactDraftBox &&
                        redactDraftBox.wPct > 0.015 &&
                        redactDraftBox.hPct > 0.01
                      ) {
                        setRedactBoxes((prev) => [...prev, redactDraftBox]);
                      }
                      setRedactDragStart(null);
                      setRedactDraftBox(null);
                    }}
                  >
                    <img
                      src={redactPreviewUrl}
                      alt={`Redact preview page ${safeRedactPage}`}
                      draggable={false}
                      className="block max-h-[260px] w-auto object-contain pointer-events-none"
                    />
                    {redactBoxes
                      .filter((b) => b.pageNumber === safeRedactPage)
                      .map((b, i) => (
                        <div
                          key={i}
                          className="absolute bg-black/80 border border-rose-500 pointer-events-none"
                          style={{
                            left: `${b.xPct * 100}%`,
                            top: `${b.yPct * 100}%`,
                            width: `${b.wPct * 100}%`,
                            height: `${b.hPct * 100}%`,
                          }}
                        />
                      ))}
                    {redactDraftBox && (
                      <div
                        className="absolute bg-rose-500/35 border-2 border-dashed border-rose-400 pointer-events-none"
                        style={{
                          left: `${redactDraftBox.xPct * 100}%`,
                          top: `${redactDraftBox.yPct * 100}%`,
                          width: `${redactDraftBox.wPct * 100}%`,
                          height: `${redactDraftBox.hPct * 100}%`,
                        }}
                      />
                    )}
                  </div>
                ) : (
                  <span className="text-slate-400">Preview unavailable</span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-nums text-slate-600 dark:text-slate-300">
                  {language === 'bn'
                    ? `মোট নির্বাচিত বক্স: ${redactBoxes.length}`
                    : `Marked Redactions: ${redactBoxes.length}`}
                </span>
                {redactBoxes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setRedactBoxes([])}
                    className="text-rose-500 font-semibold hover:underline"
                  >
                    {language === 'bn' ? 'সব মুছুন' : 'Clear All'}
                  </button>
                )}
              </div>
            </div>
          )}

          {toolId === 'pdfAExport' && (
            <div className="space-y-3 text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#142B4A] dark:text-slate-200">
                  {language === 'bn' ? 'ISO 19005-2 (PDF/A-2b) প্রিফ্লাইট' : 'ISO 19005-2 Preflight Audit'}
                </span>
                {pdfAChecking ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
                ) : pdfAReport ? (
                  <span
                    className={`font-bold ${
                      pdfAReport.isCompliant ? 'text-emerald-600' : 'text-amber-600'
                    }`}
                  >
                    {pdfAReport.isCompliant
                      ? language === 'bn'
                        ? 'PDF/A-2b অনুমোদিত'
                        : 'PDF/A-2b Compliant'
                      : language === 'bn'
                      ? 'রূপান্তর প্রয়োজন'
                      : 'Needs Conversion'}
                  </span>
                ) : null}
              </div>

              {pdfAReport && (
                <div className="divide-y divide-slate-200 dark:divide-slate-700 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                  {pdfAReport.checks.map((c) => (
                    <div key={c.id} className="px-2.5 py-2 flex items-start gap-2">
                      {c.passed ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      ) : (
                        <X className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 dark:text-slate-100">{c.label}</p>
                        <p className="text-[10.5px] text-slate-500">{c.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={pdfATitle}
                  onChange={(e) => setPdfATitle(e.target.value)}
                  placeholder={language === 'bn' ? 'আর্কাইভ শিরোনাম' : 'Archival Document Title'}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <input
                  type="text"
                  value={pdfAAuthor}
                  onChange={(e) => setPdfAAuthor(e.target.value)}
                  placeholder={language === 'bn' ? 'লেখক / প্রতিষ্ঠান' : 'Author / Organization'}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
            </div>
          )}

          {!(isBatchSupported && batchMode) &&
            toolId !== 'editMetadata' &&
            !(toolId === 'protectVault' && protectMode === 'vault-aes') && (
              <div className="space-y-1 text-xs">
                <label className="block font-semibold text-slate-500">
                  {language === 'bn' ? 'আউটপুট ফাইলের নাম' : 'Output Filename'}
                </label>
                <input
                  type="text"
                  value={customOutputName}
                  onChange={(e) => {
                    setCustomOutputName(e.target.value);
                    setOutputNameTouched(true);
                  }}
                  placeholder={defaultOutputFilename}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
                />
              </div>
            )}

          {(() => {
            const missingHint =
              toolId === 'merge' && mergeQueue.length < 2
                ? language === 'bn'
                  ? `মার্জ শুরু করতে কমপক্ষে ২টি পিডিএফ যোগ করুন (বর্তমানে ${mergeQueue.length}টি)।`
                  : `Add at least 2 PDFs above to enable Merge (${mergeQueue.length}/2 added).`
                : isBatchSupported && batchMode && batchDocs.length === 0
                ? language === 'bn'
                  ? 'ব্যাচ শুরু করতে কমপক্ষে ১টি পিডিএফ নির্বাচন করুন।'
                  : 'Select at least 1 PDF above for Batch processing.'
                : needsExternalFile && uploadedFiles.length === 0 && !recentExternalDocId
                ? language === 'bn'
                  ? 'শুরু করতে ডিভাইস স্টোরেজ থেকে ফাইল বা নিচ থেকে রিসেন্ট ডকুমেন্ট বাছুন।'
                  : 'Pick a file from Device Storage or choose a Recent File above to continue.'
                : !needsExternalFile && toolId !== 'merge' && !(isBatchSupported && batchMode) && !primaryDoc && !(toolId === 'unlockPdf' && uploadedFiles[0])
                ? language === 'bn'
                  ? 'উপরে থেকে একটি পিডিএফ ফাইল নির্বাচন বা ইমপোর্ট করুন।'
                  : 'Import or select a PDF document above to get started.'
                : null;
            return missingHint ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 px-1">
                <Info className="w-3.5 h-3.5 text-[#06B6D4] shrink-0" />
                <span>{missingHint}</span>
              </p>
            ) : null;
          })()}

          {running && progressPct !== null && (
            <div className="space-y-1.5 px-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300">
                <span className="truncate">{progressDetail || (language === 'bn' ? 'প্রসেস চলছে...' : 'Processing...')}</span>
                <span className="font-mono-nums tabular-nums font-bold text-[#2563EB]">
                  {progressPct}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#2563EB] transition-all duration-200 rounded-full"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          <button
            onClick={handleRun}
            disabled={running}
            className="w-full min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-blue-600 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            <span>
              {running
                ? progressPct !== null
                  ? `${language === 'bn' ? 'প্রসেস চলছে...' : 'Processing...'} ${progressPct}%`
                  : language === 'bn'
                  ? 'কাজ চলছে...'
                  : 'Processing...'
                : isBatchSupported && batchMode
                ? `${language === 'bn' ? 'ব্যাচ চালান:' : 'Batch Run:'} ${batchDocs.length} ${
                    language === 'bn' ? 'ফাইল' : batchDocs.length === 1 ? 'PDF' : 'PDFs'
                  }`
                : toolId === 'merge' && mergeQueue.length >= 2
                ? `${language === 'bn' ? 'মার্জ করুন:' : 'Merge'} ${mergeQueue.length} ${
                    language === 'bn' ? 'ফাইল' : 'PDFs'
                  } (${mergeQueue.reduce((s, m) => s + m.pageCount, 0)}p · ${formatBytes(
                    mergeQueue.reduce((s, m) => s + m.sizeBytes, 0)
                  )})`
                : `${language === 'bn' ? 'চালান:' : 'Run'} ${getToolTitle(toolId, language)}`}
            </span>
          </button>

          {resultMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 space-y-2.5">
              <div className="flex items-center gap-2 font-semibold">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{resultMsg}</span>
              </div>
              {compressReport && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 font-semibold">
                    {compressReport.vectorPreserved
                      ? language === 'bn'
                        ? 'ভেক্টর টেক্সট ১০০% অক্ষুণ্ণ'
                        : 'Vector Text 100% Preserved'
                      : language === 'bn'
                      ? 'সাইজ কমাতে রাস্টারাইজড'
                      : 'Rasterized for Size'}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 font-mono-nums font-semibold">
                    {language === 'bn'
                      ? `${compressReport.imagesOptimized}টি ছবি অপ্টিমাইজড`
                      : `${compressReport.imagesOptimized} images optimized`}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-mono-nums font-bold">
                    {Math.max(
                      0,
                      Math.round(
                        ((compressReport.origBytes - compressReport.outBytes) /
                          Math.max(1, compressReport.origBytes)) *
                          100
                      )
                    )}
                    % {language === 'bn' ? 'সাশ্রয়' : 'saved'}
                  </span>
                </div>
              )}
              {resultDoc && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {onOpenResultDoc && (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenResultDoc(resultDoc, 'viewer')}
                        className="min-h-[38px] px-2 rounded-xl bg-[#2563EB] text-white font-semibold flex items-center justify-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{language === 'bn' ? 'ভিউ' : 'View'}</span>
                      </button>
                      {toolId !== 'protectVault' && (
                        <button
                          type="button"
                          onClick={() => onOpenResultDoc(resultDoc, 'editor')}
                          className="min-h-[38px] px-2 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[#142B4A] dark:text-white font-semibold flex items-center justify-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[#2563EB]" />
                          <span>{language === 'bn' ? 'এডিট' : 'Edit'}</span>
                        </button>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void saveBufferToDeviceStorage(
                        resultDoc.pdfBytes,
                        resultDoc.name,
                        'application/pdf'
                      )
                    }
                    className="min-h-[38px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center justify-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{language === 'bn' ? 'ডাউনলোড' : 'Download'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void shareBufferNativeOrWeb(
                        resultDoc.pdfBytes,
                        resultDoc.name,
                        'application/pdf'
                      )
                    }
                    className="min-h-[38px] px-2 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[#142B4A] dark:text-white font-semibold flex items-center justify-center gap-1"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#06B6D4]" />
                    <span>{language === 'bn' ? 'শেয়ার' : 'Share'}</span>
                  </button>
                </div>
              )}
              {resultSingleImage && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void saveBufferToDeviceStorage(
                        resultSingleImage.bytes,
                        resultSingleImage.name,
                        resultSingleImage.mime
                      )
                    }
                    className="min-h-[38px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center justify-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{language === 'bn' ? 'ছবি ডাউনলোড' : 'Download Image'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void shareBufferNativeOrWeb(
                        resultSingleImage.bytes,
                        resultSingleImage.name,
                        resultSingleImage.mime
                      )
                    }
                    className="min-h-[38px] px-2 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[#142B4A] dark:text-white font-semibold flex items-center justify-center gap-1"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#06B6D4]" />
                    <span>{language === 'bn' ? 'ছবি শেয়ার' : 'Share Image'}</span>
                  </button>
                </div>
              )}
              {resultZip && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void saveBufferToDeviceStorage(
                        resultZip.bytes,
                        resultZip.name,
                        'application/zip'
                      )
                    }
                    className="min-h-[38px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center justify-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{language === 'bn' ? 'ZIP ডাউনলোড' : 'Download ZIP'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void shareBufferNativeOrWeb(
                        resultZip.bytes,
                        resultZip.name,
                        'application/zip'
                      )
                    }
                    className="min-h-[38px] px-2 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[#142B4A] dark:text-white font-semibold flex items-center justify-center gap-1"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#06B6D4]" />
                    <span>{language === 'bn' ? 'শেয়ার ZIP' : 'Share ZIP'}</span>
                  </button>
                </div>
              )}
              {resultOfficeFile && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void saveBufferToDeviceStorage(
                        resultOfficeFile.bytes,
                        resultOfficeFile.name,
                        resultOfficeFile.mime
                      )
                    }
                    className="min-h-[38px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center justify-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{language === 'bn' ? 'পুনরায় ডাউনলোড' : 'Download File'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void shareBufferNativeOrWeb(
                        resultOfficeFile.bytes,
                        resultOfficeFile.name,
                        resultOfficeFile.mime
                      )
                    }
                    className="min-h-[38px] px-2 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[#142B4A] dark:text-white font-semibold flex items-center justify-center gap-1"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#06B6D4]" />
                    <span>{language === 'bn' ? 'শেয়ার করুন' : 'Share File'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
              {errorMsg}
            </div>
          )}
        </div>

        {previewUrls.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {previewUrls.map((url, idx) => {
              const ext =
                exportImgFormat === 'image/jpeg'
                  ? 'jpg'
                  : exportImgFormat === 'image/webp'
                  ? 'webp'
                  : 'png';
              const pageNum = parsedExportImagePages?.[idx] ?? idx + 1;
              const base = primaryDoc?.name.replace(/\.pdf$/i, '') || 'page';
              return (
                <div
                  key={idx}
                  className="rounded-xl bg-white dark:bg-slate-900 p-2 border border-slate-200 dark:border-slate-800 space-y-1.5"
                >
                  <img src={url} alt={`Page ${pageNum}`} className="w-full rounded-lg" />
                  <button
                    type="button"
                    onClick={() =>
                      void saveBufferToDeviceStorage(
                        dataUrlToArrayBuffer(url),
                        `${base}_page_${pageNum}.${ext}`,
                        exportImgFormat
                      )
                    }
                    className="w-full min-h-[34px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-[#2563EB] hover:text-white text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    <span>
                      {language === 'bn'
                        ? `পৃষ্ঠা ${pageNum} ডাউনলোড`
                        : `Save Page ${pageNum}`}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
