import React from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Archive,
  ArrowRight,
  Bookmark,
  BookOpen,
  BringToFront,
  Camera,
  CheckSquare,
  ChevronDownSquare,
  Circle,
  Columns2,
  Compass,
  Copy,
  Crop,
  Edit3,
  Eraser,
  EyeOff,
  FileArchive,
  FileBadge2,
  FileCheck2,
  FileCode2,
  FileDown,
  FileInput,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileType2,
  Folder,
  FolderOpen,
  GitCompare,
  Globe,
  Grid3x3,
  Group,
  Hand,
  Hash,
  HelpCircle,
  Highlighter,
  Home,
  Image as ImageIcon,
  Info,
  Keyboard,
  Layers,
  LayoutGrid,
  Lock,
  Maximize2,
  Minus,
  Monitor,
  Moon,
  MousePointer2,
  MousePointerClick,
  PanelLeft,
  PanelRight,
  PenTool,
  Presentation,
  Printer,
  Replace,
  RotateCcw,
  RotateCw,
  Ruler,
  Save,
  Scale,
  ScanText,
  Scissors,
  Search,
  SendToBack,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  SquareCheckBig,
  SquareDashedMousePointer,
  Stamp,
  StickyNote,
  Strikethrough,
  Sun,
  Tablet,
  Tag,
  TextCursorInput,
  Trash2,
  Type,
  Underline,
  Ungroup,
  Unlock,
  Volume2,
  Wrench,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { RibbonActionIconKey } from './RibbonConfig';

interface RibbonIconProps {
  name: RibbonActionIconKey;
  className?: string;
}

export const RibbonIcon: React.FC<RibbonIconProps> = ({ name, className = 'w-[18px] h-[18px]' }) => {
  switch (name) {
    case 'home':
      return <Home className={className} />;
    case 'files':
      return <Folder className={className} />;
    case 'tools':
      return <LayoutGrid className={className} />;
    case 'word':
      return <FileType2 className={className} />;
    case 'open':
      return <FolderOpen className={className} />;
    case 'save':
      return <Save className={className} />;
    case 'saveAs':
      return <FileDown className={className} />;
    case 'print':
      return <Printer className={className} />;
    case 'hand':
      return <Hand className={className} />;
    case 'selectText':
      return <TextCursorInput className={className} />;
    case 'snapshot':
      return <Copy className={className} />;
    case 'loupe':
      return <Search className={className} />;
    case 'editText':
      return <Edit3 className={className} />;
    case 'addText':
      return <Type className={className} />;
    case 'objects':
      return <Layers className={className} />;
    case 'image':
      return <ImageIcon className={className} />;
    case 'createPdf':
      return <FilePlus2 className={className} />;
    case 'exportPdf':
      return <FileInput className={className} />;
    case 'ocr':
      return <ScanText className={className} />;
    case 'find':
      return <Search className={className} />;
    case 'searchAll':
      return <Sparkles className={className} />;
    case 'findReplace':
      return <Replace className={className} />;
    case 'pagesPanel':
      return <PanelLeft className={className} />;
    case 'docInfo':
      return <Info className={className} />;
    case 'bookmark':
      return <Bookmark className={className} />;
    case 'layers':
      return <Layers className={className} />;
    case 'marks':
      return <StickyNote className={className} />;
    case 'continuous':
      return <FileText className={className} />;
    case 'singlePage':
      return <Square className={className} />;
    case 'doublePage':
      return <Columns2 className={className} />;
    case 'splitView':
      return <Columns2 className={className} />;
    case 'themeRead':
      return <BookOpen className={className} />;
    case 'reflow':
      return <Volume2 className={className} />;
    case 'zoomOut':
      return <ZoomOut className={className} />;
    case 'zoomIn':
      return <ZoomIn className={className} />;
    case 'fitPage':
      return <Maximize2 className={className} />;
    case 'fitWidth':
      return <SlidersHorizontal className={className} />;
    case 'fullscreen':
      return <Maximize2 className={className} />;
    case 'ruler':
      return <Ruler className={className} />;
    case 'grid':
      return <Grid3x3 className={className} />;
    case 'ortho':
      return <Compass className={className} />;
    case 'customize':
      return <SlidersHorizontal className={className} />;
    case 'highlight':
      return <Highlighter className={className} />;
    case 'underline':
      return <Underline className={className} />;
    case 'strike':
      return <Strikethrough className={className} />;
    case 'note':
      return <StickyNote className={className} />;
    case 'pen':
      return <PenTool className={className} />;
    case 'eraser':
      return <Eraser className={className} />;
    case 'whiteout':
      return <SquareCheckBig className={className} />;
    case 'textBox':
      return <Type className={className} />;
    case 'rect':
      return <Square className={className} />;
    case 'circle':
      return <Circle className={className} />;
    case 'line':
      return <Minus className={className} />;
    case 'arrow':
      return <ArrowRight className={className} />;
    case 'stamp':
      return <Stamp className={className} />;
    case 'flatten':
      return <Layers className={className} />;
    case 'cursorSelect':
      return <MousePointer2 className={className} />;
    case 'multiSelect':
      return <SquareDashedMousePointer className={className} />;
    case 'selectAll':
      return <MousePointerClick className={className} />;
    case 'alignLeft':
      return <AlignStartVertical className={className} />;
    case 'alignCenter':
      return <AlignCenterVertical className={className} />;
    case 'alignRight':
      return <AlignEndVertical className={className} />;
    case 'alignTop':
      return <AlignStartHorizontal className={className} />;
    case 'alignMiddle':
      return <AlignCenterHorizontal className={className} />;
    case 'alignBottom':
      return <AlignEndHorizontal className={className} />;
    case 'bringFront':
      return <BringToFront className={className} />;
    case 'sendBack':
      return <SendToBack className={className} />;
    case 'group':
      return <Group className={className} />;
    case 'ungroup':
      return <Ungroup className={className} />;
    case 'crop':
      return <Crop className={className} />;
    case 'organizer':
      return <LayoutGrid className={className} />;
    case 'insertBlank':
      return <FilePlus2 className={className} />;
    case 'insertPdf':
      return <FileInput className={className} />;
    case 'deletePage':
      return <Trash2 className={className} />;
    case 'rotateLeft':
      return <RotateCcw className={className} />;
    case 'rotateRight':
      return <RotateCw className={className} />;
    case 'pageSetup':
      return <SlidersHorizontal className={className} />;
    case 'merge':
      return <Layers className={className} />;
    case 'split':
      return <Scissors className={className} />;
    case 'splitSize':
      return <FileArchive className={className} />;
    case 'compress':
      return <FileDown className={className} />;
    case 'watermark':
      return <Stamp className={className} />;
    case 'headerFooter':
      return <FileCode2 className={className} />;
    case 'pageNumber':
      return <Hash className={className} />;
    case 'bates':
      return <Hash className={className} />;
    case 'nUp':
      return <LayoutGrid className={className} />;
    case 'formFill':
      return <CheckSquare className={className} />;
    case 'formList':
      return <FileText className={className} />;
    case 'formText':
      return <TextCursorInput className={className} />;
    case 'formCheck':
      return <SquareCheckBig className={className} />;
    case 'formDropdown':
      return <ChevronDownSquare className={className} />;
    case 'signature':
      return <PenTool className={className} />;
    case 'seal':
      return <ShieldCheck className={className} />;
    case 'lock':
      return <Lock className={className} />;
    case 'unlock':
      return <Unlock className={className} />;
    case 'redactArea':
      return <EyeOff className={className} />;
    case 'redactPerm':
      return <ShieldCheck className={className} />;
    case 'sanitize':
      return <Sparkles className={className} />;
    case 'repair':
      return <Wrench className={className} />;
    case 'compare':
      return <GitCompare className={className} />;
    case 'pdfA':
      return <FileCheck2 className={className} />;
    case 'metadata':
      return <Tag className={className} />;
    case 'batch':
      return <FileBadge2 className={className} />;
    case 'excel':
      return <FileSpreadsheet className={className} />;
    case 'ppt':
      return <Presentation className={className} />;
    case 'backup':
      return <Archive className={className} />;
    case 'moon':
      return <Moon className={className} />;
    case 'sun':
      return <Sun className={className} />;
    case 'autoTheme':
      return <Sparkles className={className} />;
    case 'globe':
      return <Globe className={className} />;
    case 'desktop':
      return <Monitor className={className} />;
    case 'tablet':
      return <Tablet className={className} />;
    case 'mobile':
      return <Smartphone className={className} />;
    case 'dockLeft':
      return <PanelLeft className={className} />;
    case 'dockRight':
      return <PanelRight className={className} />;
    case 'density':
      return <SlidersHorizontal className={className} />;
    case 'palm':
      return <Hand className={className} />;
    case 'settings':
      return <Settings className={className} />;
    case 'measureDist':
      return <Ruler className={className} />;
    case 'measureArea':
      return <Square className={className} />;
    case 'calibrate':
      return <Scale className={className} />;
    case 'preset':
      return <Sparkles className={className} />;
    case 'keyboard':
      return <Keyboard className={className} />;
    case 'info':
      return <Info className={className} />;
    case 'help':
      return <HelpCircle className={className} />;
    case 'scan':
      return <Camera className={className} />;
    default:
      return <FileText className={className} />;
  }
};
