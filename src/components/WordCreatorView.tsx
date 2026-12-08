import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  Bold,
  Download,
  FileDown,
  ImagePlus,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListOrdered,
  ListTree,
  Loader2,
  Outdent,
  Redo2,
  Save,
  Settings2,
  ScissorsLineDashed,
  Subscript,
  Superscript,
  Table2,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type {
  AppLanguage,
  DocumentRecord,
  PaperSizeKey,
  WordPageSettings,
} from '../types';
import { getT } from '../i18n/translations';
import { htmlDocumentToPdf } from '../services/conversionService';
import {
  cloneBuffer,
  getPdfDocumentInfo,
  PAPER_DIMENSIONS,
  renderPageThumbnail,
} from '../services/pdfEngine';
import { saveBufferToDeviceStorage } from '../services/deviceFileActions';

interface WordCreatorViewProps {
  language: AppLanguage;
  defaultPageSize: PaperSizeKey;
  existingDoc?: DocumentRecord;
  initialHtml?: string;
  onClose: () => void;
  onSaveDocument: (doc: DocumentRecord) => Promise<void>;
}

const DEFAULT_HTML = `<h1>Project Brief &amp; Executive Notes</h1><p>Start writing in English or বাংলা. Format headings, tables, lists, images, headers, footers, and export to standard A-series or Letter PDF.</p><p>বাংলা এবং ইংরেজি উভয় ভাষাতেই ডকুমেন্ট তৈরি ও পিডিএফ এক্সপোর্ট করতে পারবেন।</p>`;

export const WordCreatorView: React.FC<WordCreatorViewProps> = ({
  language,
  defaultPageSize,
  existingDoc,
  initialHtml,
  onClose,
  onSaveDocument,
}) => {
  const t = getT(language);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const [docTitle, setDocTitle] = useState(
    existingDoc ? existingDoc.name.replace(/\.pdf$/i, '') : 'Untitled Document'
  );
  const [settings, setSettings] = useState<WordPageSettings>(
    existingDoc?.wordSettings || {
      paperSize: defaultPageSize || 'A4',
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
  const [savedDoc, setSavedDoc] = useState<DocumentRecord | undefined>(existingDoc);
  const [fontFamily, setFontFamily] = useState("'DM Sans', 'Noto Sans Bengali', sans-serif");
  const [fontSize, setFontSize] = useState('3');
  const [lineSpacing, setLineSpacing] = useState('1.6');
  const [showPageSettings, setShowPageSettings] = useState(false);
  const [showOutline, setShowOutline] = useState(false);
  const [headings, setHeadings] = useState<string[]>([]);
  const [estimatedPages, setEstimatedPages] = useState(1);
  const [pageGuideStepPx, setPageGuideStepPx] = useState(760);
  const [isDirty, setIsDirty] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkUrl, setLinkUrl] = useState('https://');
  const savedRangeRef = useRef<Range | null>(null);
  const pageSheetRef = useRef<HTMLDivElement | null>(null);

  const updateMetrics = () => {
    const ed = editorRef.current;
    if (!ed) return;
    const h = Array.from(ed.querySelectorAll('h1,h2,h3')).map((el) =>
      (el.textContent || '').trim()
    );
    setHeadings(h.filter(Boolean));

    const manualBreaks = ed.querySelectorAll('hr.pdf-page-break').length;
    const sheetWidth = pageSheetRef.current?.clientWidth || 595;
    const paper = PAPER_DIMENSIONS[settings.paperSize];
    const rw = settings.paperSize === 'Custom' ? Math.max(40, settings.customWidthMm || 210) : paper.widthMm;
    const rh = settings.paperSize === 'Custom' ? Math.max(40, settings.customHeightMm || 297) : paper.heightMm;
    const pw = settings.orientation === 'portrait' ? Math.min(rw, rh) : Math.max(rw, rh);
    const ph = settings.orientation === 'portrait' ? Math.max(rw, rh) : Math.min(rw, rh);
    const singlePageHeightPx = Math.max(240, (sheetWidth * ph) / Math.max(1, pw));
    const marginV = ((settings.marginTopMm + settings.marginBottomMm) / Math.max(1, pw)) * sheetWidth;
    const usablePagePx = Math.max(160, singlePageHeightPx - marginV - 40);
    setPageGuideStepPx(usablePagePx);
    const heightPages = Math.max(1, Math.ceil(ed.scrollHeight / usablePagePx));
    setEstimatedPages(Math.max(1, heightPages, manualBreaks + 1));
  };

  useEffect(() => {
    setSavedDoc(existingDoc);
    setIsDirty(false);
    if (editorRef.current) {
      editorRef.current.innerHTML = existingDoc?.editableHtml || initialHtml || DEFAULT_HTML;
      updateMetrics();
    }
  }, [existingDoc?.id, initialHtml]);

  useEffect(() => {
    updateMetrics();
  }, [settings.paperSize, settings.orientation, settings.customWidthMm, settings.customHeightMm, settings.marginTopMm, settings.marginBottomMm, lineSpacing]);

  const refreshOutline = () => {
    updateMetrics();
    setIsDirty(true);
  };

  const exec = (cmd: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, value);
    refreshOutline();
  };

  const insertTable = () => {
    const c1 = language === 'bn' ? 'কলাম ১' : 'Column 1';
    const c2 = language === 'bn' ? 'কলাম ২' : 'Column 2';
    const c3 = language === 'bn' ? 'কলাম ৩' : 'Column 3';
    const html = `<table style="width:100%;border-collapse:collapse;margin:12px 0;">
      <tr><th style="border:1px solid #cbd5e1;padding:6px;background:#eff6ff;">${c1}</th><th style="border:1px solid #cbd5e1;padding:6px;background:#eff6ff;">${c2}</th><th style="border:1px solid #cbd5e1;padding:6px;background:#eff6ff;">${c3}</th></tr>
      <tr><td style="border:1px solid #cbd5e1;padding:6px;">—</td><td style="border:1px solid #cbd5e1;padding:6px;">—</td><td style="border:1px solid #cbd5e1;padding:6px;">—</td></tr>
    </table><p><br/></p>`;
    exec('insertHTML', html);
  };

  const toggleTableCellShading = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    let node: Node | null = sel.anchorNode;
    while (node && node !== editorRef.current) {
      if (node instanceof HTMLElement && (node.tagName === 'TD' || node.tagName === 'TH')) {
        const curBg = (node.style.backgroundColor || '').toLowerCase();
        node.style.backgroundColor =
          curBg && curBg !== 'transparent' && curBg !== 'rgb(255, 255, 255)' ? '' : '#EFF6FF';
        refreshOutline();
        return;
      }
      node = node.parentNode;
    }
  };

  const insertPageBreak = () => {
    exec(
      'insertHTML',
      '<hr class="pdf-page-break" style="border:none;border-top:2px dashed #94a3b8;margin:18px 0;" /><p><br/></p>'
    );
  };

  const handleInsertImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      exec(
        'insertHTML',
        `<img src="${reader.result as string}" style="max-width:100%;border-radius:8px;margin:8px 0;" /><p><br/></p>`
      );
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCloseAttempt = () => {
    if (isDirty) {
      setShowExitConfirm(true);
    } else {
      onClose();
    }
  };

  const handleSaveAndExport = async (action: 'saveVault' | 'downloadPdf' | 'downloadDocx') => {
    const html = editorRef.current?.innerHTML || '';
    setSaving(true);
    setErrorMsg(null);
    try {
      const rawTitle = docTitle.trim() || 'Untitled Document';
      if (action === 'downloadDocx') {
        const cssColorToHex = (raw: string | null | undefined): string | undefined => {
          if (!raw) return undefined;
          const s = raw.trim();
          const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
          if (hexMatch) {
            const h = hexMatch[1];
            return (h.length === 3 ? h.split('').map((c) => c + c).join('') : h).toUpperCase();
          }
          const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
          if (rgbMatch) {
            return [rgbMatch[1], rgbMatch[2], rgbMatch[3]]
              .map((v) => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, '0'))
              .join('')
              .toUpperCase();
          }
          return undefined;
        };

        interface RunStyle {
          bold?: boolean;
          italics?: boolean;
          underline?: boolean;
          color?: string;
        }

        const imageRunFromElement = async (imgEl: HTMLImageElement): Promise<ImageRun | null> => {
          const src = imgEl.getAttribute('src') || '';
          if (!src) return null;
          try {
            let bytes: Uint8Array;
            let imgType: 'png' | 'jpg' | 'gif' | 'bmp' = 'png';
            if (src.startsWith('data:')) {
              const mimeMatch = /^data:image\/([a-z0-9+.-]+);base64,/i.exec(src);
              const rawFmt = (mimeMatch?.[1] || 'png').toLowerCase();
              if (rawFmt === 'jpeg' || rawFmt === 'jpg') imgType = 'jpg';
              else if (rawFmt === 'gif') imgType = 'gif';
              else if (rawFmt === 'bmp') imgType = 'bmp';
              const b64 = src.split(',')[1] || '';
              const bin = atob(b64);
              bytes = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            } else {
              const resp = await fetch(src);
              if (!resp.ok) return null;
              const ab = await resp.arrayBuffer();
              bytes = new Uint8Array(ab);
              if (/\.jpe?g(\?|$)/i.test(src)) imgType = 'jpg';
            }
            const natW = imgEl.naturalWidth || imgEl.width || 480;
            const natH = imgEl.naturalHeight || imgEl.height || 320;
            const maxW = 540;
            const scale = natW > maxW ? maxW / natW : 1;
            return new ImageRun({
              type: imgType,
              data: bytes,
              transformation: {
                width: Math.max(32, Math.round(natW * scale)),
                height: Math.max(32, Math.round(natH * scale)),
              },
            });
          } catch {
            return null;
          }
        };

        const collectRuns = async (
          node: Node,
          style: RunStyle
        ): Promise<Array<TextRun | ImageRun>> => {
          if (node.nodeType === Node.TEXT_NODE) {
            const text = node.textContent || '';
            if (!text) return [];
            return [
              new TextRun({
                text,
                bold: style.bold,
                italics: style.italics,
                underline: style.underline ? {} : undefined,
                color: style.color,
              }),
            ];
          }
          if (node.nodeType !== Node.ELEMENT_NODE) return [];
          const el = node as HTMLElement;
          const tag = el.tagName.toUpperCase();
          if (tag === 'BR') return [new TextRun({ break: 1 })];
          if (tag === 'IMG') {
            const ir = await imageRunFromElement(el as HTMLImageElement);
            return ir ? [ir] : [];
          }
          const nextStyle: RunStyle = { ...style };
          if (tag === 'B' || tag === 'STRONG' || tag === 'TH') nextStyle.bold = true;
          if (tag === 'I' || tag === 'EM') nextStyle.italics = true;
          if (tag === 'U') nextStyle.underline = true;
          if (tag === 'FONT' && el.getAttribute('color')) {
            nextStyle.color = cssColorToHex(el.getAttribute('color')) || nextStyle.color;
          }
          if (el.style) {
            const fw = el.style.fontWeight;
            if (fw === 'bold' || Number(fw) >= 600) nextStyle.bold = true;
            if (el.style.fontStyle === 'italic') nextStyle.italics = true;
            if (el.style.textDecoration.includes('underline')) nextStyle.underline = true;
            const c = cssColorToHex(el.style.color);
            if (c) nextStyle.color = c;
          }
          const out: Array<TextRun | ImageRun> = [];
          for (const child of Array.from(el.childNodes)) {
            out.push(...(await collectRuns(child, nextStyle)));
          }
          return out;
        };

        const resolveAlign = (el: HTMLElement) => {
          const align = (el.style?.textAlign || el.getAttribute('align') || '').toLowerCase();
          if (align === 'center') return AlignmentType.CENTER;
          if (align === 'right') return AlignmentType.RIGHT;
          if (align === 'justify') return AlignmentType.JUSTIFIED;
          return AlignmentType.LEFT;
        };

        const docChildren: Array<Paragraph | Table> = [];
        const pushNode = async (node: Node): Promise<void> => {
          if (node.nodeType === Node.TEXT_NODE) {
            const txt = (node.textContent || '').trim();
            if (txt) {
              docChildren.push(new Paragraph({ children: [new TextRun(txt)] }));
            }
            return;
          }
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          const el = node as HTMLElement;
          const tag = el.tagName.toUpperCase();

          if (tag === 'HR' && el.classList.contains('pdf-page-break')) {
            docChildren.push(new Paragraph({ children: [new PageBreak()] }));
            return;
          }
          if (tag === 'IMG') {
            const ir = await imageRunFromElement(el as HTMLImageElement);
            if (ir) {
              docChildren.push(
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [ir],
                })
              );
            }
            return;
          }
          if (tag === 'H1' || tag === 'H2' || tag === 'H3') {
            const runs = await collectRuns(el, { bold: true });
            docChildren.push(
              new Paragraph({
                heading:
                  tag === 'H1'
                    ? HeadingLevel.HEADING_1
                    : tag === 'H2'
                    ? HeadingLevel.HEADING_2
                    : HeadingLevel.HEADING_3,
                alignment: resolveAlign(el),
                children: runs.length ? runs : [new TextRun('')],
              })
            );
            return;
          }
          if (tag === 'UL' || tag === 'OL') {
            const items = Array.from(el.children).filter((c) => c.tagName.toUpperCase() === 'LI');
            for (let idx = 0; idx < items.length; idx++) {
              const li = items[idx];
              const runs = await collectRuns(li, {});
              if (tag === 'UL') {
                docChildren.push(
                  new Paragraph({
                    bullet: { level: 0 },
                    children: runs.length ? runs : [new TextRun('')],
                  })
                );
              } else {
                docChildren.push(
                  new Paragraph({
                    indent: { left: 360 },
                    children: [new TextRun({ text: `${idx + 1}. `, bold: true }), ...runs],
                  })
                );
              }
            }
            return;
          }
          if (tag === 'TABLE') {
            const trEls = Array.from(el.querySelectorAll('tr'));
            if (trEls.length > 0) {
              const rows: TableRow[] = [];
              for (const tr of trEls) {
                const cellEls = Array.from(tr.children).filter(
                  (c) => c.tagName === 'TD' || c.tagName === 'TH'
                );
                const cells: TableCell[] = [];
                for (const cell of cellEls) {
                  const isTh = cell.tagName === 'TH';
                  const runs = await collectRuns(cell, { bold: isTh });
                  cells.push(
                    new TableCell({
                      children: [
                        new Paragraph({
                          children: runs.length ? runs : [new TextRun('')],
                        }),
                      ],
                      borders: {
                        top: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
                        bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
                        left: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
                        right: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
                      },
                    })
                  );
                }
                rows.push(new TableRow({ children: cells }));
              }
              if (rows.length > 0) {
                docChildren.push(
                  new Table({
                    width: { size: 100, type: WidthType.PERCENTAGE },
                    rows,
                  })
                );
              }
            }
            return;
          }

          const hasNestedBlocks = Array.from(el.children).some((c) =>
            ['P', 'DIV', 'H1', 'H2', 'H3', 'UL', 'OL', 'TABLE', 'HR'].includes(
              c.tagName.toUpperCase()
            )
          );
          if (hasNestedBlocks) {
            for (const child of Array.from(el.childNodes)) {
              await pushNode(child);
            }
            return;
          }

          const runs = await collectRuns(el, {});
          docChildren.push(
            new Paragraph({
              alignment: resolveAlign(el),
              children: runs.length ? runs : [new TextRun('')],
            })
          );
        };

        for (const n of Array.from(editorRef.current?.childNodes || [])) {
          await pushNode(n);
        }
        if (docChildren.length === 0) {
          docChildren.push(new Paragraph({ children: [new TextRun(editorRef.current?.innerText || '')] }));
        }

        const docx = new Document({
          sections: [{ children: docChildren }],
        });
        const blob = await Packer.toBlob(docx);
        const buf = await blob.arrayBuffer();
        const docxBase = rawTitle.replace(/\.pdf$/i, '');
        const docxName = docxBase.toLowerCase().endsWith('.docx') ? docxBase : `${docxBase}.docx`;
        await saveBufferToDeviceStorage(
          buf,
          docxName,
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        );
        return;
      }

      const pdfBytes = await htmlDocumentToPdf(html, settings);
      const fileName = rawTitle.toLowerCase().endsWith('.pdf') ? rawTitle : `${rawTitle}.pdf`;

      const thumb = await renderPageThumbnail(pdfBytes, 1, 200).catch(() => undefined);
      const info = await getPdfDocumentInfo(pdfBytes).catch(() => ({ pageCount: 1 }));
      const now = Date.now();
      const baseDoc = savedDoc || existingDoc;

      const record: DocumentRecord = baseDoc
        ? {
            ...baseDoc,
            name: fileName,
            updatedAt: now,
            sizeBytes: pdfBytes.byteLength,
            pageCount: info.pageCount,
            thumbnailDataUrl: thumb,
            pdfBytes: cloneBuffer(pdfBytes),
            editableHtml: html,
            wordSettings: settings,
            versions: [
              {
                id: `ver_${now}`,
                timestamp: now,
                note: action === 'downloadPdf' ? 'Exported PDF' : 'Updated in Document Creator',
                sizeBytes: pdfBytes.byteLength,
                pdfBytes: cloneBuffer(pdfBytes),
              },
              ...baseDoc.versions,
            ],
          }
        : {
            id: `doc_created_${now}`,
            name: fileName,
            origin: 'created',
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
            wordSettings: settings,
            versions: [
              {
                id: `ver_${now}`,
                timestamp: now,
                note: 'Created in Document Creator',
                sizeBytes: pdfBytes.byteLength,
                pdfBytes: cloneBuffer(pdfBytes),
              },
            ],
          };

      await onSaveDocument(record);
      setSavedDoc(record);
      setIsDirty(false);

      if (action === 'downloadPdf') {
        await saveBufferToDeviceStorage(pdfBytes, fileName, 'application/pdf');
      } else {
        setSavedNotice(
          language === 'bn' ? 'ফাইলস ও ডিভাইস স্টোরেজে সেভ হয়েছে' : 'Saved to Files & Device Storage'
        );
        setTimeout(() => setSavedNotice(null), 2400);
      }
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export document.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Global keyboard shortcuts (Ctrl+S save, Esc close modals/drawer)
  const keydownRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keydownRef.current = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (!saving) void handleSaveAndExport('saveVault');
      return;
    }
    if (e.key === 'Escape') {
      if (showLinkModal) setShowLinkModal(false);
      else if (showPageSettings) setShowPageSettings(false);
      else if (showExitConfirm) setShowExitConfirm(false);
      else if (showOutline) setShowOutline(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keydownRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const basePaperDim = PAPER_DIMENSIONS[settings.paperSize];
  const rawWidthMm =
    settings.paperSize === 'Custom'
      ? Math.max(40, settings.customWidthMm || 210)
      : basePaperDim.widthMm;
  const rawHeightMm =
    settings.paperSize === 'Custom'
      ? Math.max(40, settings.customHeightMm || 297)
      : basePaperDim.heightMm;
  const pageWidthMm =
    settings.orientation === 'portrait'
      ? Math.min(rawWidthMm, rawHeightMm)
      : Math.max(rawWidthMm, rawHeightMm);
  const pageHeightMm =
    settings.orientation === 'portrait'
      ? Math.max(rawWidthMm, rawHeightMm)
      : Math.min(rawWidthMm, rawHeightMm);
  const maxPagePx = settings.orientation === 'portrait' ? 595 : 842;

  return (
    <div className="fixed inset-x-0 bottom-[var(--pm-desktop-bottom,0px)] top-[var(--pm-desktop-top,0px)] z-40 flex flex-col bg-[#E2E8F0] dark:bg-[#0B1120]">
      {/* Header */}
      <header className="flex items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-[#171B24] border-b border-slate-200 dark:border-[#272F3D] shrink-0">
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <button
            onClick={handleCloseAttempt}
            aria-label="Back"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <input
            type="text"
            value={docTitle}
            onChange={(e) => {
              setDocTitle(e.target.value);
              setIsDirty(true);
            }}
            className="min-w-0 flex-1 bg-transparent font-display text-sm font-bold text-[#142B4A] dark:text-white focus:outline-none truncate"
          />
          {isDirty && (
            <span
              title={language === 'bn' ? 'অসংরক্ষিত পরিবর্তন' : 'Unsaved changes'}
              className="w-2 h-2 rounded-full bg-amber-500 shrink-0 mr-1"
            />
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowOutline((v) => !v)}
            aria-label={language === 'bn' ? 'সূচিপত্র' : 'Document Outline'}
            className={`min-h-[40px] px-2.5 rounded-xl text-xs font-semibold flex items-center gap-1 ${
              showOutline
                ? 'bg-[#2563EB]/15 text-[#2563EB] dark:text-[#60A5FA]'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            <ListTree className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">
              {language === 'bn' ? `সূচিপত্র (${headings.length})` : `Outline (${headings.length})`}
            </span>
            <span className="sm:hidden font-mono-nums">{headings.length}</span>
          </button>
          <button
            onClick={() => setShowPageSettings(true)}
            aria-label="Page settings"
            className="min-h-[42px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold"
          >
            <Settings2 className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">
              {language === 'bn' ? 'পেজ সেটআপ' : 'Page Setup'}
            </span>
          </button>
          <button
            onClick={() => handleSaveAndExport('downloadPdf')}
            disabled={saving}
            aria-label="Export PDF"
            className="min-h-[42px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold flex items-center gap-1"
          >
            <FileDown className="w-4 h-4 text-[#2563EB]" />
            <span className="hidden sm:inline">PDF</span>
          </button>
          <button
            onClick={() => handleSaveAndExport('saveVault')}
            disabled={saving}
            className="min-h-[42px] px-3.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold flex items-center gap-1.5"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? '...' : t.editor.save}</span>
          </button>
        </div>
      </header>

      {/* Rich Text Formatting Toolbar */}
      <div className="flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar shrink-0">
        <button onClick={() => exec('undo')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Undo">
          <Undo2 className="w-4 h-4" />
        </button>
        <button onClick={() => exec('redo')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Redo">
          <Redo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => exec('selectAll')}
          className="h-9 px-2 rounded-lg text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          aria-label="Select All"
        >
          {language === 'bn' ? 'সব সিলেক্ট' : 'Select All'}
        </button>

        <select
          value={fontFamily}
          onChange={(e) => {
            setFontFamily(e.target.value);
            exec('fontName', e.target.value);
          }}
          className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs shrink-0"
        >
          <option value="Arial, Helvetica, 'Noto Sans Bengali', sans-serif">Arial</option>
          <option value="Calibri, 'Segoe UI', 'DM Sans', 'Noto Sans Bengali', sans-serif">Calibri</option>
          <option value="Cambria, Georgia, 'Times New Roman', 'Noto Sans Bengali', serif">Cambria</option>
          <option value="'Times New Roman', Times, 'Noto Sans Bengali', serif">Times New Roman</option>
          <option value="Georgia, 'Times New Roman', 'Noto Sans Bengali', serif">Georgia</option>
          <option value="Verdana, Geneva, 'Noto Sans Bengali', sans-serif">Verdana</option>
          <option value="Tahoma, Geneva, 'Noto Sans Bengali', sans-serif">Tahoma</option>
          <option value="Garamond, 'Times New Roman', 'Noto Sans Bengali', serif">Garamond</option>
          <option value="'Trebuchet MS', Helvetica, 'Noto Sans Bengali', sans-serif">Trebuchet MS</option>
          <option value="'Courier New', Courier, monospace">Courier New</option>
          <option value="'DM Sans', 'Noto Sans Bengali', sans-serif">DM Sans + বাংলা</option>
        </select>

        <select
          value={fontSize}
          onChange={(e) => {
            setFontSize(e.target.value);
            exec('fontSize', e.target.value);
          }}
          className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs shrink-0"
        >
          <option value="2">{language === 'bn' ? 'ছোট' : 'Small'}</option>
          <option value="3">{language === 'bn' ? 'সাধারণ' : 'Normal'}</option>
          <option value="4">{language === 'bn' ? 'মাঝারি' : 'Medium'}</option>
          <option value="5">{language === 'bn' ? 'বড়' : 'Large'}</option>
          <option value="6">{language === 'bn' ? 'শিরোনাম' : 'Title'}</option>
        </select>

        <button onClick={() => exec('formatBlock', '<h1>')} className="h-9 px-2 rounded-lg text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0">H1</button>
        <button onClick={() => exec('formatBlock', '<h2>')} className="h-9 px-2 rounded-lg text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0">H2</button>
        <button onClick={() => exec('bold')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Bold"><Bold className="w-4 h-4" /></button>
        <button onClick={() => exec('italic')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Italic"><Italic className="w-4 h-4" /></button>
        <button onClick={() => exec('underline')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Underline"><Underline className="w-4 h-4" /></button>
        <button onClick={() => exec('superscript')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Superscript"><Superscript className="w-4 h-4" /></button>
        <button onClick={() => exec('subscript')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Subscript"><Subscript className="w-4 h-4" /></button>

        <input
          type="color"
          title="Text color"
          onChange={(e) => exec('foreColor', e.target.value)}
          defaultValue="#1E293B"
          className="w-8 h-8 rounded cursor-pointer border-0 shrink-0"
        />
        <input
          type="color"
          title="Highlight color"
          onChange={(e) => exec('hiliteColor', e.target.value)}
          defaultValue="#FEF08A"
          className="w-8 h-8 rounded cursor-pointer border-0 shrink-0"
        />

        <button onClick={() => exec('justifyLeft')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Align left"><AlignLeft className="w-4 h-4" /></button>
        <button onClick={() => exec('justifyCenter')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Align center"><AlignCenter className="w-4 h-4" /></button>
        <button onClick={() => exec('justifyRight')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Align right"><AlignRight className="w-4 h-4" /></button>
        <button onClick={() => exec('justifyFull')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Justify"><AlignJustify className="w-4 h-4" /></button>
        <button onClick={() => exec('insertUnorderedList')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Bullets"><List className="w-4 h-4" /></button>
        <button onClick={() => exec('insertOrderedList')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Numbering"><ListOrdered className="w-4 h-4" /></button>
        <button onClick={() => exec('indent')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Indent"><IndentIncrease className="w-4 h-4" /></button>
        <button onClick={() => exec('outdent')} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Outdent"><Outdent className="w-4 h-4" /></button>
        <button onClick={insertTable} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Insert Table"><Table2 className="w-4 h-4" /></button>
        <button
          type="button"
          onClick={toggleTableCellShading}
          title={language === 'bn' ? 'টেবিল সেল শেডিং টগল করুন' : 'Toggle table cell shading'}
          className="h-9 px-2 rounded-lg text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 text-[#2563EB]"
        >
          {language === 'bn' ? 'সেল রঙ' : 'Cell Shade'}
        </button>
        <button onClick={() => imageInputRef.current?.click()} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Insert Image"><ImagePlus className="w-4 h-4" /></button>
        <button
          onClick={() => {
            const sel = window.getSelection();
            if (sel && sel.rangeCount > 0) {
              savedRangeRef.current = sel.getRangeAt(0).cloneRange();
            } else {
              savedRangeRef.current = null;
            }
            setLinkUrl('https://');
            setShowLinkModal(true);
          }}
          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          aria-label="Insert Link"
        >
          <Link2 className="w-4 h-4" />
        </button>
        <button onClick={insertPageBreak} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" aria-label="Page Break"><ScissorsLineDashed className="w-4 h-4" /></button>
      </div>

      {/* Paper Canvas & Responsive Outline (Drawer on mobile, Sidebar on desktop) */}
      <div className="flex-1 overflow-auto p-3 sm:p-6 flex justify-center items-start gap-6 relative">
        {showOutline && (
          <>
            <div
              className="md:hidden fixed inset-0 z-40 bg-black/50 backdrop-blur-xs"
              onClick={() => setShowOutline(false)}
            />
            <aside className="fixed md:static left-3 right-3 top-20 md:left-auto md:right-auto md:top-auto z-50 md:z-auto md:w-56 shrink-0 bg-white dark:bg-slate-900 rounded-2xl p-4 h-fit max-h-[65vh] overflow-y-auto border border-slate-200 dark:border-slate-800 shadow-2xl md:shadow-none">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  {language === 'bn' ? 'ডকুমেন্ট সূচিপত্র' : 'Document Outline'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowOutline(false)}
                  className="md:hidden p-1 rounded-lg text-slate-400"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {headings.length === 0 ? (
                <p className="text-xs text-slate-400">
                  {language === 'bn'
                    ? 'সূচিপত্র তৈরি করতে H1 বা H2 শিরোনাম দিন।'
                    : 'Add H1 or H2 headings to build an outline.'}
                </p>
              ) : (
                <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                  {headings.map((h, i) => (
                    <li key={i}>
                      <button
                        type="button"
                        onClick={() => {
                          const els = Array.from(
                            editorRef.current?.querySelectorAll('h1,h2,h3') || []
                          ).filter((el) => (el.textContent || '').trim().length > 0);
                          els[i]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          if (window.innerWidth < 768) setShowOutline(false);
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 truncate font-medium transition-colors"
                      >
                        {h}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          </>
        )}

        <div className="w-full flex flex-col items-center shrink-0" style={{ maxWidth: `${maxPagePx}px` }}>
          {errorMsg && (
            <div className="mb-3 px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold shadow">
              {errorMsg}
            </div>
          )}
          {savedNotice && (
            <div className="mb-3 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold shadow">
              {savedNotice}
            </div>
          )}

          <div
            ref={pageSheetRef}
            className="w-full rounded-md shadow-xl transition-colors flex flex-col justify-between box-border relative"
            style={{
              backgroundColor: settings.backgroundColor,
              minHeight: `${Math.round((maxPagePx * pageHeightMm) / Math.max(1, pageWidthMm))}px`,
              paddingTop: `${(settings.marginTopMm / pageWidthMm) * 100}%`,
              paddingBottom: `${(settings.marginBottomMm / pageWidthMm) * 100}%`,
              paddingLeft: `${(settings.marginLeftMm / pageWidthMm) * 100}%`,
              paddingRight: `${(settings.marginRightMm / pageWidthMm) * 100}%`,
              border: settings.borderEnabled ? `2px solid ${settings.borderColor}` : '1px solid #cbd5e1',
            }}
          >
            {settings.headerText && (
              <div className="text-[11px] text-slate-400 border-b border-slate-100 pb-2 mb-3">
                {settings.headerText}
              </div>
            )}

            <div className="relative flex-1 flex flex-col">
              {estimatedPages > 1 &&
                Array.from({ length: estimatedPages - 1 }, (_, idx) => (
                  <div
                    key={idx}
                    style={{ top: `${(idx + 1) * pageGuideStepPx}px` }}
                    className="pointer-events-none absolute inset-x-0 border-t border-dashed border-sky-400/70 flex justify-end"
                  >
                    <span className="-mt-2.5 bg-white/95 px-1.5 text-[9.5px] font-mono font-semibold text-sky-600 rounded">
                      {language === 'bn' ? `পৃষ্ঠা ${idx + 2}` : `Page ${idx + 2}`}
                    </span>
                  </div>
                ))}
              <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                onInput={refreshOutline}
                style={{ fontFamily, lineHeight: lineSpacing }}
                className="flex-1 text-[#1E293B] text-[15px] focus:outline-none [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:text-[#142B4A] [&_h1]:mb-3 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-[#142B4A] [&_h2]:my-2 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
              />
            </div>

            {(settings.footerText || settings.pageNumbering) && (
              <div className="text-[11px] text-slate-400 border-t border-slate-100 pt-2 mt-3 flex items-center justify-between">
                <span>{settings.footerText}</span>
                {settings.pageNumbering && (
                  <span className="font-mono-nums">
                    {language === 'bn'
                      ? `আনুমানিক ${estimatedPages} পৃষ্ঠা`
                      : `Est. ${estimatedPages} ${estimatedPages === 1 ? 'Page' : 'Pages'}`}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Export Dock */}
      <footer className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-3 py-2 pb-safe flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            aria-label={t.creator.paperSize}
            value={settings.paperSize}
            onChange={(e) => {
              const val = e.target.value as PaperSizeKey;
              setSettings((s) => ({ ...s, paperSize: val }));
              if (val === 'Custom') setShowPageSettings(true);
            }}
            className="h-9 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-[#142B4A] dark:text-white"
          >
            {Object.values(PAPER_DIMENSIONS).map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
          <div className="flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {(['portrait', 'landscape'] as const).map((ori) => (
              <button
                key={ori}
                type="button"
                onClick={() => setSettings((s) => ({ ...s, orientation: ori }))}
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  settings.orientation === ori
                    ? 'bg-[#2563EB] text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {ori === 'portrait' ? t.creator.portrait : t.creator.landscape}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => handleSaveAndExport('downloadDocx')}
            disabled={saving}
            className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-50 text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            DOCX
          </button>
          <button
            onClick={() => handleSaveAndExport('downloadPdf')}
            disabled={saving}
            className="min-h-[40px] px-3 rounded-xl bg-[#142B4A] dark:bg-[#2563EB] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <FileDown className="w-3.5 h-3.5" />
            {saving ? '...' : t.creator.exportPdf}
          </button>
        </div>
      </footer>

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        onChange={handleInsertImage}
        className="hidden"
      />

      {/* Page Settings Sheet */}
      {showPageSettings && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 shadow-2xl max-h-[85vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white">
                {language === 'bn' ? 'পেজ সেটআপ (A0–A6, Letter, Legal)' : 'Page Setup (A0–A6, Letter, Legal)'}
              </h3>
              <button onClick={() => setShowPageSettings(false)} className="min-h-[40px] min-w-[40px]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">{t.creator.paperSize}</label>
                <select
                  value={settings.paperSize}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, paperSize: e.target.value as PaperSizeKey }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {Object.values(PAPER_DIMENSIONS).map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              {settings.paperSize === 'Custom' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold mb-1">{language === 'bn' ? 'প্রস্থ (mm)' : 'Width (mm)'}</label>
                    <input
                      type="number"
                      value={settings.customWidthMm}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, customWidthMm: Number(e.target.value) || 210 }))
                      }
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">{language === 'bn' ? 'উচ্চতা (mm)' : 'Height (mm)'}</label>
                    <input
                      type="number"
                      value={settings.customHeightMm}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, customHeightMm: Number(e.target.value) || 297 }))
                      }
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold mb-1">{t.creator.orientation}</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['portrait', 'landscape'] as const).map((ori) => (
                    <button
                      key={ori}
                      onClick={() => setSettings((s) => ({ ...s, orientation: ori }))}
                      className={`min-h-[40px] rounded-xl font-semibold capitalize border ${
                        settings.orientation === ori
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {ori === 'portrait' ? t.creator.portrait : t.creator.landscape}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">
                    {language === 'bn' ? 'লাইনের দূরত্ব' : 'Line Spacing'}
                  </label>
                  <select
                    value={lineSpacing}
                    onChange={(e) => setLineSpacing(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="1.2">1.2</option>
                    <option value="1.6">1.6</option>
                    <option value="2.0">2.0</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">{t.creator.margins}</label>
                  <input
                    type="number"
                    min={5}
                    max={50}
                    value={settings.marginLeftMm}
                    onChange={(e) => {
                      const v = Number(e.target.value) || 20;
                      setSettings((s) => ({
                        ...s,
                        marginTopMm: v,
                        marginBottomMm: v,
                        marginLeftMm: v,
                        marginRightMm: v,
                      }));
                    }}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-2">
                  <span>{language === 'bn' ? 'পৃষ্ঠার রঙ:' : 'Page Bg:'}</span>
                  <input
                    type="color"
                    value={settings.backgroundColor}
                    onChange={(e) => setSettings((s) => ({ ...s, backgroundColor: e.target.value }))}
                  />
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.borderEnabled}
                    onChange={(e) => setSettings((s) => ({ ...s, borderEnabled: e.target.checked }))}
                    className="accent-[#2563EB]"
                  />
                  <span>{language === 'bn' ? 'পৃষ্ঠার বর্ডার' : 'Page Border'}</span>
                </label>
              </div>

              <input
                type="text"
                placeholder={language === 'bn' ? 'হেডার টেক্সট...' : 'Header text...'}
                value={settings.headerText}
                onChange={(e) => setSettings((s) => ({ ...s, headerText: e.target.value }))}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <input
                type="text"
                placeholder={language === 'bn' ? 'ফুটার টেক্সট...' : 'Footer text...'}
                value={settings.footerText}
                onChange={(e) => setSettings((s) => ({ ...s, footerText: e.target.value }))}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.pageNumbering}
                  onChange={(e) => setSettings((s) => ({ ...s, pageNumbering: e.target.checked }))}
                  className="accent-[#2563EB]"
                />
                <span>{language === 'bn' ? 'স্বয়ংক্রিয় পৃষ্ঠা নম্বর' : 'Automatic Page Numbering'}</span>
              </label>
            </div>

            <button
              onClick={() => setShowPageSettings(false)}
              className="w-full min-h-[46px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold"
            >
              {language === 'bn' ? 'সেটিংস প্রয়োগ করুন' : 'Apply Page Settings'}
            </button>
          </div>
        </div>
      )}

      {/* Insert Hyperlink Modal */}
      {showLinkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-3">
            <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white">
              {language === 'bn' ? 'লিংক যোগ করুন' : 'Insert Hyperlink'}
            </h3>
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://example.com"
              autoFocus
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setShowLinkModal(false)}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
              >
                {t.files.cancel}
              </button>
              <button
                onClick={() => {
                  if (linkUrl.trim()) {
                    const normalizedUrl = /^(https?:|mailto:)/i.test(linkUrl.trim())
                      ? linkUrl.trim()
                      : `https://${linkUrl.trim()}`;
                    editorRef.current?.focus();
                    const sel = window.getSelection();
                    if (sel && savedRangeRef.current) {
                      sel.removeAllRanges();
                      sel.addRange(savedRangeRef.current);
                    }
                    document.execCommand('createLink', false, normalizedUrl);
                    refreshOutline();
                  }
                  setShowLinkModal(false);
                }}
                disabled={!linkUrl.trim()}
                className="min-h-[44px] rounded-xl bg-[#2563EB] disabled:opacity-40 text-white text-xs font-semibold"
              >
                {language === 'bn' ? 'লিংক যোগ করুন' : 'Insert Link'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Changes Exit Guard Modal */}
      {showExitConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-[#142B4A] dark:text-white">
              {t.editor.unsavedTitle}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {language === 'bn'
                ? 'এই ডকুমেন্টে অসংরক্ষিত পরিবর্তন রয়েছে। বের হওয়ার আগে সেভ করবেন?'
                : 'You have unsaved edits in this document. Save before closing?'}
            </p>
            <div className="space-y-2">
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setShowExitConfirm(false);
                  const ok = await handleSaveAndExport('saveVault');
                  if (ok) onClose();
                }}
                className="w-full min-h-[44px] rounded-xl bg-[#2563EB] text-white text-xs font-semibold"
              >
                {saving ? t.editor.saving : t.editor.saveAndExit}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowExitConfirm(false);
                    onClose();
                  }}
                  className="min-h-[44px] rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 text-xs font-semibold"
                >
                  {t.editor.discardExit}
                </button>
                <button
                  type="button"
                  onClick={() => setShowExitConfirm(false)}
                  className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
                >
                  {t.editor.keepEditing}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
