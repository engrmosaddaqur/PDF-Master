import type { AppLanguage, RibbonTabId } from '../types';

export interface RibbonTabMeta {
  id: RibbonTabId;
  labelEn: string;
  labelBn: string;
}

export const RIBBON_TABS: RibbonTabMeta[] = [
  { id: 'file', labelEn: 'File', labelBn: 'ফাইল' },
  { id: 'home', labelEn: 'Home', labelBn: 'হোম' },
  { id: 'view', labelEn: 'View', labelBn: 'ভিউ' },
  { id: 'comment', labelEn: 'Comment', labelBn: 'মন্তব্য' },
  { id: 'edit', labelEn: 'Edit', labelBn: 'এডিট' },
  { id: 'page', labelEn: 'Page', labelBn: 'পৃষ্ঠা' },
  { id: 'form', labelEn: 'Form', labelBn: 'ফর্ম' },
  { id: 'project', labelEn: 'Project', labelBn: 'প্রজেক্ট' },
  { id: 'setting', labelEn: 'Setting', labelBn: 'সেটিং' },
  { id: 'help', labelEn: 'Help', labelBn: 'সহায়তা' },
];

export type RibbonActionIconKey =
  | 'home'
  | 'files'
  | 'tools'
  | 'word'
  | 'open'
  | 'save'
  | 'saveAs'
  | 'print'
  | 'hand'
  | 'selectText'
  | 'snapshot'
  | 'loupe'
  | 'editText'
  | 'addText'
  | 'objects'
  | 'image'
  | 'createPdf'
  | 'exportPdf'
  | 'ocr'
  | 'find'
  | 'searchAll'
  | 'findReplace'
  | 'pagesPanel'
  | 'docInfo'
  | 'bookmark'
  | 'layers'
  | 'marks'
  | 'continuous'
  | 'singlePage'
  | 'doublePage'
  | 'splitView'
  | 'themeRead'
  | 'reflow'
  | 'zoomOut'
  | 'zoomIn'
  | 'fitPage'
  | 'fitWidth'
  | 'fullscreen'
  | 'ruler'
  | 'grid'
  | 'ortho'
  | 'customize'
  | 'highlight'
  | 'underline'
  | 'strike'
  | 'note'
  | 'pen'
  | 'eraser'
  | 'whiteout'
  | 'textBox'
  | 'rect'
  | 'circle'
  | 'line'
  | 'arrow'
  | 'stamp'
  | 'flatten'
  | 'cursorSelect'
  | 'multiSelect'
  | 'selectAll'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight'
  | 'alignTop'
  | 'alignMiddle'
  | 'alignBottom'
  | 'bringFront'
  | 'sendBack'
  | 'group'
  | 'ungroup'
  | 'crop'
  | 'organizer'
  | 'insertBlank'
  | 'insertPdf'
  | 'deletePage'
  | 'rotateLeft'
  | 'rotateRight'
  | 'pageSetup'
  | 'merge'
  | 'split'
  | 'splitSize'
  | 'compress'
  | 'watermark'
  | 'headerFooter'
  | 'pageNumber'
  | 'bates'
  | 'nUp'
  | 'formFill'
  | 'formList'
  | 'formText'
  | 'formCheck'
  | 'formDropdown'
  | 'signature'
  | 'seal'
  | 'lock'
  | 'unlock'
  | 'redactArea'
  | 'redactPerm'
  | 'sanitize'
  | 'repair'
  | 'compare'
  | 'pdfA'
  | 'metadata'
  | 'batch'
  | 'excel'
  | 'ppt'
  | 'backup'
  | 'moon'
  | 'sun'
  | 'autoTheme'
  | 'globe'
  | 'desktop'
  | 'tablet'
  | 'mobile'
  | 'dockLeft'
  | 'dockRight'
  | 'density'
  | 'palm'
  | 'settings'
  | 'measureDist'
  | 'measureArea'
  | 'calibrate'
  | 'preset'
  | 'keyboard'
  | 'info'
  | 'help'
  | 'scan';

export interface RibbonItemDef {
  id: string;
  labelEn: string;
  labelBn: string;
  icon: RibbonActionIconKey;
  badgeText?: string;
  compact?: boolean;
  tone?: 'default' | 'primary' | 'danger' | 'success';
}

export interface RibbonGroupDef {
  id: string;
  labelEn: string;
  labelBn: string;
  layout?: 'large' | 'compact2x2' | 'compact3x2' | 'mixed';
  items: RibbonItemDef[];
}

export function getRibbonTabLabel(tabId: RibbonTabId, language: AppLanguage): string {
  const found = RIBBON_TABS.find((t) => t.id === tabId);
  if (!found) return tabId;
  return language === 'bn' ? found.labelBn : found.labelEn;
}

export const RIBBON_TAB_GROUPS: Record<Exclude<RibbonTabId, 'file'>, RibbonGroupDef[]> = {
  home: [
    {
      id: 'home-workspace',
      labelEn: 'Workspace',
      labelBn: 'ওয়ার্কস্পেস',
      items: [
        { id: 'nav_home', labelEn: 'Vault\nHome', labelBn: 'ভল্ট\nহোম', icon: 'home' },
        { id: 'nav_files', labelEn: 'My\nFiles', labelBn: 'আমার\nফাইল', icon: 'files' },
        { id: 'nav_tools', labelEn: 'All\nTools', labelBn: 'সকল\nটুলস', icon: 'tools' },
        { id: 'open_word_creator', labelEn: 'Word\nStudio', labelBn: 'ওয়ার্ড\nস্টুডিও', icon: 'word' },
      ],
    },
    {
      id: 'home-file',
      labelEn: 'File',
      labelBn: 'ফাইল',
      items: [
        { id: 'open_pdf', labelEn: 'Open', labelBn: 'খুলুন', icon: 'open' },
        { id: 'save_active', labelEn: 'Save', labelBn: 'সেভ', icon: 'save' },
        { id: 'print_active', labelEn: 'Print', labelBn: 'প্রিন্ট', icon: 'print' },
      ],
    },
    {
      id: 'home-tools',
      labelEn: 'Tools',
      labelBn: 'টুলস',
      items: [
        { id: 'viewer_hand', labelEn: 'Hand\nTool', labelBn: 'হ্যান্ড\nটুল', icon: 'hand' },
        { id: 'viewer_select_text', labelEn: 'Select\nText', labelBn: 'টেক্সট\nসিলেক্ট', icon: 'selectText' },
        { id: 'copy_page_text', labelEn: 'Snapshot\nText', labelBn: 'টেক্সট\nকপি', icon: 'snapshot' },
        { id: 'viewer_loupe', labelEn: 'Loupe\n2.5x', labelBn: 'লুপ\n২.৫x', icon: 'loupe' },
      ],
    },
    {
      id: 'home-edit',
      labelEn: 'Edit',
      labelBn: 'এডিট',
      items: [
        { id: 'enter_edit_text', labelEn: 'Edit\nText', labelBn: 'টেক্সট\nএডিট', icon: 'editText' },
        { id: 'enter_edit_objects', labelEn: 'Edit\nObjects', labelBn: 'অবজেক্ট\nএডিট', icon: 'objects' },
        { id: 'enter_insert_image', labelEn: 'Insert\nImage', labelBn: 'ছবি\nযুক্ত', icon: 'image' },
      ],
    },
    {
      id: 'home-convert',
      labelEn: 'Convert',
      labelBn: 'রূপান্তর',
      items: [
        { id: 'create_blank_pdf', labelEn: 'Create\nPDF', labelBn: 'নতুন\nPDF', icon: 'createPdf' },
        { id: 'tool_pdfToDocx', labelEn: 'Export\nWord', labelBn: 'ওয়ার্ড\nএক্সপোর্ট', icon: 'exportPdf' },
        { id: 'open_ocr', labelEn: 'OCR', labelBn: 'OCR', icon: 'ocr' },
      ],
    },
    {
      id: 'home-find',
      labelEn: 'Find',
      labelBn: 'খুঁজুন',
      items: [
        { id: 'find_text', labelEn: 'Find', labelBn: 'খুঁজুন', icon: 'find' },
        { id: 'command_palette', labelEn: 'Advanced\nSearch', labelBn: 'সার্চ\nসব', icon: 'searchAll' },
      ],
    },
  ],

  view: [
    {
      id: 'view-panels',
      labelEn: 'Panels',
      labelBn: 'প্যানেল',
      items: [
        { id: 'toggle_pages_panel', labelEn: 'Pages\nPanel', labelBn: 'পেজ\nপ্যানেল', icon: 'pagesPanel' },
        { id: 'open_info_panel', labelEn: 'Doc\nInfo', labelBn: 'ডক\nতথ্য', icon: 'docInfo' },
        { id: 'open_outline_panel', labelEn: 'Book-\nmarks', labelBn: 'বুকমার্ক', icon: 'bookmark' },
        { id: 'open_layers_panel', labelEn: 'Layers', labelBn: 'লেয়ার', icon: 'layers' },
        { id: 'open_marks_panel', labelEn: 'Marks', labelBn: 'মার্কস', icon: 'marks' },
      ],
    },
    {
      id: 'view-display',
      labelEn: 'Display',
      labelBn: 'ডিসপ্লে',
      items: [
        { id: 'view_continuous', labelEn: 'Scroll\nView', labelBn: 'স্ক্রল\nভিউ', icon: 'continuous' },
        { id: 'view_single', labelEn: 'Single\nPage', labelBn: 'একক\nপৃষ্ঠা', icon: 'singlePage' },
        { id: 'view_double', labelEn: '2-Page\nSpread', labelBn: '২-পৃষ্ঠা\nস্প্রেড', icon: 'doublePage' },
        { id: 'toggle_split_view', labelEn: 'Split\nView', labelBn: 'স্প্লিট\nভিউ', icon: 'splitView' },
        { id: 'cycle_reading_mode', labelEn: 'Paper\nTheme', labelBn: 'পেপার\nথিম', icon: 'themeRead' },
        { id: 'open_reflow', labelEn: 'Reflow &\nVoice', labelBn: 'রিফ্লো\nও ভয়েস', icon: 'reflow' },
      ],
    },
    {
      id: 'view-zoom',
      labelEn: 'Zoom',
      labelBn: 'জুম',
      items: [
        { id: 'zoom_out', labelEn: 'Zoom\nOut', labelBn: 'জুম\nআউট', icon: 'zoomOut' },
        { id: 'zoom_in', labelEn: 'Zoom\nIn', labelBn: 'জুম\nইন', icon: 'zoomIn' },
        { id: 'fit_page', labelEn: 'Fit\nPage', labelBn: 'পৃষ্ঠা\nফিট', icon: 'fitPage' },
        { id: 'fit_width', labelEn: 'Fit\nWidth', labelBn: 'প্রস্থ\nফিট', icon: 'fitWidth' },
        { id: 'toggle_fullscreen', labelEn: 'Full\nScreen', labelBn: 'ফুল\nস্ক্রিন', icon: 'fullscreen' },
      ],
    },
    {
      id: 'view-precision',
      labelEn: 'Precision',
      labelBn: 'প্রিসিশন',
      items: [
        { id: 'toggle_rulers', labelEn: 'Rulers', labelBn: 'রুলার', icon: 'ruler' },
        { id: 'toggle_grid', labelEn: 'Grid', labelBn: 'গ্রিড', icon: 'grid' },
        { id: 'toggle_ortho', labelEn: 'Ortho\n45°', labelBn: 'অর্থো\n৪৫°', icon: 'ortho' },
        { id: 'customize_ribbon', labelEn: 'Pins', labelBn: 'কাস্টম', icon: 'customize' },
      ],
    },
  ],

  comment: [
    {
      id: 'comment-markup',
      labelEn: 'Markup',
      labelBn: 'মার্কআপ',
      items: [
        { id: 'comment_highlight', labelEn: 'High-\nlight', labelBn: 'হাই-\nলাইট', icon: 'highlight' },
        { id: 'comment_underline', labelEn: 'Under-\nline', labelBn: 'আন্ডার-\nলাইন', icon: 'underline' },
        { id: 'comment_strikeout', labelEn: 'Strike-\nout', labelBn: 'স্ট্রাইক-\nআউট', icon: 'strike' },
        { id: 'comment_note', labelEn: 'Sticky\nNote', labelBn: 'নোট', icon: 'note' },
      ],
    },
    {
      id: 'comment-draw',
      labelEn: 'Draw',
      labelBn: 'অঙ্কন',
      items: [
        { id: 'comment_pen', labelEn: 'Ink\nPen', labelBn: 'কলম', icon: 'pen' },
        { id: 'comment_eraser', labelEn: 'Eraser', labelBn: 'ইরেজার', icon: 'eraser' },
        { id: 'comment_whiteout', labelEn: 'White-\nout', labelBn: 'হোয়াইট-\nআউট', icon: 'whiteout' },
        { id: 'comment_text', labelEn: 'Text\nBox', labelBn: 'টেক্সট\nবক্স', icon: 'textBox' },
      ],
    },
    {
      id: 'comment-shapes',
      labelEn: 'Shapes',
      labelBn: 'আকৃতি',
      items: [
        { id: 'comment_rect', labelEn: 'Rect-\nangle', labelBn: 'আয়ত', icon: 'rect' },
        { id: 'comment_circle', labelEn: 'Circle', labelBn: 'বৃত্ত', icon: 'circle' },
        { id: 'comment_arrow', labelEn: 'Arrow', labelBn: 'তীর', icon: 'arrow' },
      ],
    },
    {
      id: 'comment-review',
      labelEn: 'Review',
      labelBn: 'রিভিউ',
      items: [
        { id: 'comment_stamp', labelEn: 'Stamp', labelBn: 'স্ট্যাম্প', icon: 'stamp' },
        { id: 'open_review_panel', labelEn: 'Review\nList', labelBn: 'রিভিউ\nতালিকা', icon: 'marks' },
        { id: 'tool_flattenPdf', labelEn: 'Flatten\nNotes', labelBn: 'ফ্ল্যাটেন', icon: 'flatten' },
      ],
    },
  ],

  edit: [
    {
      id: 'edit-selection',
      labelEn: 'Selection',
      labelBn: 'সিলেকশন',
      items: [
        { id: 'edit_select', labelEn: 'Select', labelBn: 'সিলেক্ট', icon: 'cursorSelect' },
        { id: 'edit_multi_select', labelEn: 'Multi\nSelect', labelBn: 'একাধিক', icon: 'multiSelect' },
      ],
    },
    {
      id: 'edit-text',
      labelEn: 'Text',
      labelBn: 'টেক্সট',
      items: [
        { id: 'edit_text_mode', labelEn: 'Edit\nText', labelBn: 'টেক্সট\nএডিট', icon: 'editText' },
        { id: 'edit_add_text', labelEn: 'Add\nText', labelBn: 'টেক্সট\nযুক্ত', icon: 'addText' },
      ],
    },
    {
      id: 'edit-objects',
      labelEn: 'Objects',
      labelBn: 'অবজেক্ট',
      items: [
        { id: 'edit_objects_mode', labelEn: 'Edit\nObjects', labelBn: 'অবজেক্ট\nএডিট', icon: 'objects' },
        { id: 'edit_insert_image', labelEn: 'Insert\nImage', labelBn: 'ছবি\nযুক্ত', icon: 'image' },
      ],
    },
    {
      id: 'edit-shapes',
      labelEn: 'Shapes',
      labelBn: 'আকৃতি',
      layout: 'compact2x2',
      items: [
        { id: 'edit_shape_rect', labelEn: 'Rect', labelBn: 'আয়ত', icon: 'rect', compact: true },
        { id: 'edit_shape_circle', labelEn: 'Circle', labelBn: 'বৃত্ত', icon: 'circle', compact: true },
        { id: 'edit_shape_line', labelEn: 'Line', labelBn: 'রেখা', icon: 'line', compact: true },
        { id: 'edit_shape_arrow', labelEn: 'Arrow', labelBn: 'তীর', icon: 'arrow', compact: true },
      ],
    },
    {
      id: 'edit-align',
      labelEn: 'Align',
      labelBn: 'অ্যালাইন',
      layout: 'compact3x2',
      items: [
        { id: 'align_left', labelEn: 'Left', labelBn: 'বাম', icon: 'alignLeft', compact: true },
        { id: 'align_center', labelEn: 'Center', labelBn: 'মাঝ', icon: 'alignCenter', compact: true },
        { id: 'align_right', labelEn: 'Right', labelBn: 'ডান', icon: 'alignRight', compact: true },
        { id: 'align_top', labelEn: 'Top', labelBn: 'উপর', icon: 'alignTop', compact: true },
        { id: 'align_middle', labelEn: 'Middle', labelBn: 'মধ্য', icon: 'alignMiddle', compact: true },
        { id: 'align_bottom', labelEn: 'Bottom', labelBn: 'নিচ', icon: 'alignBottom', compact: true },
      ],
    },
    {
      id: 'edit-arrange',
      labelEn: 'Arrange',
      labelBn: 'সাজান',
      items: [
        { id: 'arrange_front', labelEn: 'Bring to\nFront', labelBn: 'সামনে\nআনুন', icon: 'bringFront' },
        { id: 'arrange_back', labelEn: 'Send to\nBack', labelBn: 'পেছনে\nপাঠান', icon: 'sendBack' },
        { id: 'arrange_group', labelEn: 'Group', labelBn: 'গ্রুপ', icon: 'group' },
        { id: 'arrange_ungroup', labelEn: 'Ungroup', labelBn: 'আনগ্রুপ', icon: 'ungroup' },
      ],
    },
    {
      id: 'edit-crop',
      labelEn: 'Crop & OCR',
      labelBn: 'ক্রপ ও OCR',
      items: [
        { id: 'tool_cropPdf', labelEn: 'Crop', labelBn: 'ক্রপ', icon: 'crop' },
        { id: 'edit_find_replace', labelEn: 'Find &\nReplace', labelBn: 'খুঁজুন ও\nবদলান', icon: 'findReplace' },
        { id: 'edit_ocr_page', labelEn: 'OCR\nPage', labelBn: 'পৃষ্ঠা\nOCR', icon: 'ocr' },
      ],
    },
  ],

  page: [
    {
      id: 'page-organize',
      labelEn: 'Organize',
      labelBn: 'বিন্যাস',
      items: [
        { id: 'open_organizer', labelEn: 'Organize\nPages', labelBn: 'পেজ\nবিন্যাস', icon: 'organizer' },
        { id: 'page_insert_blank', labelEn: 'Insert\nBlank', labelBn: 'ফাঁকা\nপৃষ্ঠা', icon: 'insertBlank' },
        { id: 'page_insert_pdf', labelEn: 'Insert\nPDF', labelBn: 'PDF\nযুক্ত', icon: 'insertPdf' },
        { id: 'page_insert_image', labelEn: 'Insert\nImage', labelBn: 'ছবি\nপৃষ্ঠা', icon: 'image' },
        { id: 'page_delete', labelEn: 'Delete\nPage', labelBn: 'পৃষ্ঠা\nমুছুন', icon: 'deletePage', tone: 'danger' },
      ],
    },
    {
      id: 'page-transform',
      labelEn: 'Transform',
      labelBn: 'পরিবর্তন',
      items: [
        { id: 'page_rotate_left', labelEn: 'Rotate\n-90°', labelBn: 'ঘোরান\n-৯০°', icon: 'rotateLeft' },
        { id: 'page_rotate_right', labelEn: 'Rotate\n+90°', labelBn: 'ঘোরান\n+৯০°', icon: 'rotateRight' },
        { id: 'tool_cropPdf', labelEn: 'Crop\nMargins', labelBn: 'মার্জিন\nক্রপ', icon: 'crop' },
        { id: 'tool_pageSetup', labelEn: 'Page\nSetup', labelBn: 'পেজ\nসেটআপ', icon: 'pageSetup' },
      ],
    },
    {
      id: 'page-combine',
      labelEn: 'Combine & Split',
      labelBn: 'একত্র ও বিভাজন',
      items: [
        { id: 'tool_merge', labelEn: 'Merge\nPDFs', labelBn: 'PDF\nএকত্র', icon: 'merge' },
        { id: 'tool_split', labelEn: 'Split &\nExtract', labelBn: 'ভাগ ও\nআলাদা', icon: 'split' },
        { id: 'tool_splitBySize', labelEn: 'Split\nby MB', labelBn: 'সাইজ\nবিভাজন', icon: 'splitSize' },
        { id: 'tool_compress', labelEn: 'Com-\npress', labelBn: 'কমপ্রেস', icon: 'compress' },
      ],
    },
    {
      id: 'page-marks',
      labelEn: 'Stamps & Print',
      labelBn: 'স্ট্যাম্প ও প্রিন্ট',
      items: [
        { id: 'tool_watermark', labelEn: 'Water-\nmark', labelBn: 'ওয়াটার-\nমার্ক', icon: 'watermark' },
        { id: 'tool_headerFooter', labelEn: 'Header\nFooter', labelBn: 'হেডার\nফুটার', icon: 'headerFooter' },
        { id: 'tool_pageNumbers', labelEn: 'Page\nNo.', labelBn: 'পৃষ্ঠা\nনম্বর', icon: 'pageNumber' },
        { id: 'tool_batesNumbering', labelEn: 'Bates\nNo.', labelBn: 'বেটস\nনম্বর', icon: 'bates' },
        { id: 'tool_nUpPrint', labelEn: 'N-Up\nBooklet', labelBn: 'বুকলেট\nপ্রিন্ট', icon: 'nUp' },
      ],
    },
  ],

  form: [
    {
      id: 'form-fill',
      labelEn: 'Fill Forms',
      labelBn: 'ফর্ম পূরণ',
      items: [
        { id: 'form_toggle_fill', labelEn: 'Fill\nForms', labelBn: 'ফর্ম\nপূরণ', icon: 'formFill' },
        { id: 'form_open_list', labelEn: 'Field\nList', labelBn: 'ফিল্ড\nতালিকা', icon: 'formList' },
        { id: 'form_save_filled', labelEn: 'Save\nForm', labelBn: 'ফর্ম\nসেভ', icon: 'save', tone: 'success' },
      ],
    },
    {
      id: 'form-fields',
      labelEn: 'Create Fields',
      labelBn: 'ফিল্ড তৈরি',
      items: [
        { id: 'form_add_text', labelEn: 'Text\nField', labelBn: 'টেক্সট\nফিল্ড', icon: 'formText' },
        { id: 'form_add_check', labelEn: 'Check\nBox', labelBn: 'চেক\nবক্স', icon: 'formCheck' },
        { id: 'form_add_dropdown', labelEn: 'Drop-\ndown', labelBn: 'ড্রপ-\nডাউন', icon: 'formDropdown' },
      ],
    },
    {
      id: 'form-signature',
      labelEn: 'Signature',
      labelBn: 'স্বাক্ষর',
      items: [
        { id: 'add_signature', labelEn: 'Add\nSign', labelBn: 'স্বাক্ষর\nযুক্ত', icon: 'signature' },
        { id: 'tool_digitalSign', labelEn: 'Crypto\nSeal', labelBn: 'ক্রিপ্টো\nসিল', icon: 'seal' },
      ],
    },
    {
      id: 'form-finalize',
      labelEn: 'Finalize',
      labelBn: 'চূড়ান্ত',
      items: [
        { id: 'tool_flattenPdf', labelEn: 'Flatten\nForm', labelBn: 'ফর্ম\nফ্ল্যাটেন', icon: 'flatten' },
      ],
    },
  ],

  project: [
    {
      id: 'project-security',
      labelEn: 'Security',
      labelBn: 'নিরাপত্তা',
      items: [
        { id: 'tool_protectVault', labelEn: 'Protect\nPDF', labelBn: 'পাসওয়ার্ড\nদিন', icon: 'lock' },
        { id: 'tool_unlockPdf', labelEn: 'Unlock\nPDF', labelBn: 'পাসওয়ার্ড\nখুলুন', icon: 'unlock' },
        { id: 'tool_digitalSign', labelEn: 'Digital\nSign', labelBn: 'ডিজিটাল\nস্বাক্ষর', icon: 'seal' },
      ],
    },
    {
      id: 'project-redact',
      labelEn: 'Redact & Clean',
      labelBn: 'গোপনীয়তা ও পরিষ্কার',
      items: [
        { id: 'viewer_redact_area', labelEn: 'Redact\nArea', labelBn: 'অংশ\nঢাকুন', icon: 'redactArea', tone: 'danger' },
        { id: 'tool_trueRedact', labelEn: 'True\nRedact', labelBn: 'স্থায়ী\nরিড্যাক্ট', icon: 'redactPerm', tone: 'danger' },
        { id: 'tool_sanitizePdf', labelEn: 'Sanitize\nPDF', labelBn: 'তথ্য\nপরিষ্কার', icon: 'sanitize' },
        { id: 'tool_repairPdf', labelEn: 'Repair\nPDF', labelBn: 'মেরামত', icon: 'repair' },
      ],
    },
    {
      id: 'project-archive',
      labelEn: 'Compare & Archive',
      labelBn: 'তুলনা ও সংরক্ষণ',
      items: [
        { id: 'open_compare', labelEn: 'Compare\nPDFs', labelBn: 'PDF\nতুলনা', icon: 'compare' },
        { id: 'tool_pdfAExport', labelEn: 'PDF/A\nArchive', labelBn: 'PDF/A\nআর্কাইভ', icon: 'pdfA' },
        { id: 'tool_editMetadata', labelEn: 'Meta-\ndata', labelBn: 'মেটা-\nডেটা', icon: 'metadata' },
      ],
    },
    {
      id: 'project-convert',
      labelEn: 'Batch & Office',
      labelBn: 'ব্যাচ ও অফিস',
      items: [
        { id: 'open_batch', labelEn: 'Batch\nStudio', labelBn: 'ব্যাচ\nস্টুডিও', icon: 'batch' },
        { id: 'open_scanner', labelEn: 'Scan\nDoc', labelBn: 'স্ক্যান', icon: 'scan' },
        { id: 'tool_pdfToXlsx', labelEn: 'PDF to\nExcel', labelBn: 'এক্সেল', icon: 'excel' },
        { id: 'tool_pdfToPptx', labelEn: 'PDF to\nPPT', labelBn: 'স্লাইড', icon: 'ppt' },
        { id: 'tool_imagesToPdf', labelEn: 'Img to\nPDF', labelBn: 'ছবি→PDF', icon: 'image' },
        { id: 'export_backup_zip', labelEn: 'Backup\nVault', labelBn: 'ব্যাকআপ\nZIP', icon: 'backup' },
      ],
    },
  ],

  setting: [
    {
      id: 'setting-theme',
      labelEn: 'Theme & Language',
      labelBn: 'থিম ও ভাষা',
      items: [
        { id: 'theme_dark', labelEn: 'Dark\nMode', labelBn: 'ডার্ক\nমোড', icon: 'moon' },
        { id: 'theme_light', labelEn: 'Light\nMode', labelBn: 'লাইট\nমোড', icon: 'sun' },
        { id: 'theme_auto', labelEn: 'Auto\nTheme', labelBn: 'অটো\nথিম', icon: 'autoTheme' },
        { id: 'toggle_language', labelEn: 'EN /\nবাংলা', labelBn: 'EN /\nবাংলা', icon: 'globe' },
      ],
    },
    {
      id: 'setting-platform',
      labelEn: 'Platform Layout',
      labelBn: 'প্ল্যাটফর্ম মোড',
      items: [
        { id: 'ui_auto', labelEn: 'Auto\nDetect', labelBn: 'অটো\nমোড', icon: 'autoTheme' },
        { id: 'ui_desktop', labelEn: 'Windows\nDesktop', labelBn: 'উইন্ডোজ\nডেস্কটপ', icon: 'desktop' },
        { id: 'ui_tablet', labelEn: 'Tablet\nStudio', labelBn: 'ট্যাবলেট', icon: 'tablet' },
        { id: 'ui_mobile', labelEn: 'Android\nMobile', labelBn: 'অ্যান্ড্রয়েড\nমোবাইল', icon: 'mobile' },
      ],
    },
    {
      id: 'setting-ergo',
      labelEn: 'Ergonomics',
      labelBn: 'সুবিধা',
      items: [
        { id: 'dock_left', labelEn: 'Dock\nLeft', labelBn: 'বাম\nপ্যানেল', icon: 'dockLeft' },
        { id: 'dock_right', labelEn: 'Dock\nRight', labelBn: 'ডান\nপ্যানেল', icon: 'dockRight' },
        { id: 'toggle_density', labelEn: 'Touch /\nCompact', labelBn: 'টাচ /\nকম্প্যাক্ট', icon: 'density' },
        { id: 'toggle_palm', labelEn: 'Palm\nReject', labelBn: 'পাম\nপ্রতিরোধ', icon: 'palm' },
        { id: 'toggle_rulers', labelEn: 'Rulers', labelBn: 'রুলার', icon: 'ruler' },
        { id: 'toggle_grid', labelEn: 'Grid', labelBn: 'গ্রিড', icon: 'grid' },
      ],
    },
    {
      id: 'setting-all',
      labelEn: 'Preferences',
      labelBn: 'সেটিংস',
      items: [
        { id: 'nav_settings', labelEn: 'All\nSettings', labelBn: 'সকল\nসেটিংস', icon: 'settings' },
      ],
    },
  ],

  help: [
    {
      id: 'help-presets',
      labelEn: 'Workflow Presets',
      labelBn: 'প্রিসেট মোড',
      items: [
        { id: 'preset_reader', labelEn: 'Reader\nPreset', labelBn: 'রিডার\nমোড', icon: 'preset' },
        { id: 'preset_reviewer', labelEn: 'Reviewer\nPreset', labelBn: 'রিভিউয়ার\nমোড', icon: 'highlight' },
        { id: 'preset_engineer', labelEn: 'CAD /\nEngineer', labelBn: 'CAD /\nপ্রকৌশলী', icon: 'calibrate' },
        { id: 'preset_forms', labelEn: 'Forms &\nSign', labelBn: 'ফর্ম ও\nস্বাক্ষর', icon: 'formFill' },
      ],
    },
    {
      id: 'help-cad',
      labelEn: 'CAD Measure',
      labelBn: 'পরিমাপ',
      items: [
        { id: 'measure_distance', labelEn: 'Measure\nLength', labelBn: 'দৈর্ঘ্য\nমাপুন', icon: 'measureDist' },
        { id: 'measure_area', labelEn: 'Measure\nArea', labelBn: 'ক্ষেত্রফল\nমাপুন', icon: 'measureArea' },
        { id: 'measure_calibrate', labelEn: 'Set\nScale', labelBn: 'স্কেল\nসেট', icon: 'calibrate' },
      ],
    },
    {
      id: 'help-support',
      labelEn: 'Support & Info',
      labelBn: 'সহায়তা ও তথ্য',
      items: [
        { id: 'open_shortcuts', labelEn: 'Key\nShortcuts', labelBn: 'শর্টকাট', icon: 'keyboard' },
        { id: 'open_properties', labelEn: 'Doc\nProperties', labelBn: 'ফাইল\nবৈশিষ্ট্য', icon: 'info' },
        { id: 'command_palette', labelEn: 'Command\nPalette', labelBn: 'কমান্ড\nসার্চ', icon: 'searchAll' },
        { id: 'open_about', labelEn: 'About\nPDF Master', labelBn: 'অ্যাপ\nসম্পর্কে', icon: 'help' },
      ],
    },
  ],
};
