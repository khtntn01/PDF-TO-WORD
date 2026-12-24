export type ProviderMode = 'offline' | 'offline_doc' | 'gemini';

export type GeminiModelPreset =
  | 'gemini-3.5-flash-lite'
  | 'gemini-flash-latest'
  | 'gemini-3.8-flash'
  | 'gemini-pro-latest'
  | 'custom';

export type FormulaFormat =
  | 'mathtype'
  | 'equation'
  | 'latex'
  | 'both'
  | 'inline_code';

export type ImageSharpness = 'medium' | 'high' | 'ultra';

export type PageStatus = 'pending' | 'processing' | 'done' | 'error';

export type RibbonTab = 'home' | 'edit_pdf' | 'organize' | 'api_key';

export type PdfEditorTool =
  | 'select'
  | 'text'
  | 'highlight'
  | 'underline'
  | 'strike'
  | 'pen'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'whiteout'
  | 'note'
  | 'image'
  | 'watermark'
  | 'crop_page'
  | 'crop_figure';

export interface PdfAnnotation {
  id: string;
  type: Exclude<PdfEditorTool, 'select' | 'crop_page' | 'crop_figure'>;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  w: number; // normalized 0..1
  h: number; // normalized 0..1
  points?: Array<{ x: number; y: number }>;
  color: string;
  strokeWidth: number;
  opacity: number;
  text?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  imageDataUrl?: string;
}

export interface FigureCrop {
  id: string;
  label: string; // e.g. HINH_1
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  w: number; // normalized 0..1
  h: number; // normalized 0..1
  dataUrl: string;
  pageNumber: number;
  source: 'auto' | 'manual';
  pixelWidth?: number;
  pixelHeight?: number;
  displayScalePercent?: number;
}

export interface PageCropBox {
  x: number; // normalized 0..1
  y: number;
  w: number;
  h: number;
}

export interface PageItem {
  id: string;
  pageNumber: number;
  name: string;
  width: number;
  height: number;
  previewDataUrl: string;
  originalDataUrl?: string;
  isBlank: boolean;
  selected: boolean;
  status: PageStatus;
  errorMessage?: string;
  hasTextLayer: boolean;
  rawPdfText?: string;
  figures: FigureCrop[];
  extractedText: string;
  sourceType: 'pdf' | 'image' | 'demo' | 'blank';
  shadowRemoved?: boolean;
  watermarkCleaned?: boolean;
  rotation: 0 | 90 | 180 | 270;
  cropBox?: PageCropBox | null;
  annotations: PdfAnnotation[];
  sourceDocId?: string;
  sourcePageIndex?: number; // 0-based index in sourceDocId PDF bytes
}

export interface RecognitionOptions {
  crossCheckPdfText: boolean;
  keepSolutions: boolean;
  parallelKeys: boolean;
  underlineCorrect: boolean;
  autoCropOptimize: boolean;
  sharpness: ImageSharpness;
  removeWatermark: boolean;
  removeHeader: boolean;
  removeFooter: boolean;
  headerCutPercent: number;
  footerCutPercent: number;
  watermarkKeywords: string;
}

export interface WordExportOptions {
  fontFamily: 'Times New Roman' | 'Cambria' | 'Arial' | 'Calibri';
  fontSize: 11 | 12 | 13 | 14;
  pageSize: 'A4' | 'Letter';
  marginPreset: 'narrow' | 'normal' | 'wide';
  lineSpacing: 1.0 | 1.15 | 1.5;
  layoutMode: 'preserve_layout' | 'exam_standard' | 'exact_page_image';
  imageScalePercent: number;
  preserveOriginalStyles: boolean;
  colorizeLabels: boolean;
  autoTabOptions: boolean;
  trueFalseTable: boolean;
  examHeaderBox: boolean;
  pageNumberFooter: boolean;
  pageBreakPerPdfPage: boolean;
}

export type QuestionType = 'mcq' | 'true_false' | 'short_answer' | 'essay';

export interface QuestionIssue {
  severity: 'error' | 'warning';
  message: string;
}

export interface AuditedQuestion {
  id: string;
  indexLabel: string;
  numericIndex: number | null;
  pageNumber: number;
  type: QuestionType;
  confidence: number;
  issues: QuestionIssue[];
  rawText: string;
  reviewed: boolean;
}

export interface ApiKeyEntry {
  id: string;
  key: string;
  status: 'untested' | 'valid' | 'invalid' | 'quota';
  message?: string;
}

export type SlideTheme = 'deep_sea' | 'emerald' | 'plum';

export interface SavedProjectMeta {
  id: string;
  title: string;
  updatedAt: number;
  pagesCount: number;
  recognizedCount: number;
}

export interface SavedProject extends SavedProjectMeta {
  pages: PageItem[];
  formulaFormat: FormulaFormat;
  wordOptions: WordExportOptions;
}

export interface LicenseActivation {
  key: string;
  status: 'active' | 'expired' | 'revoked' | 'invalid';
  tier: string;
  ownerName?: string;
  expiresAt?: string;
  maxDevices?: number;
  activatedAt: string;
  lastCheckedAt: string;
  deviceId: string;
  source: 'apps_script' | 'sheet_csv';
  message?: string;
}

export interface GoogleSheetKeyRecord {
  key: string;
  status: string;
  tier: string;
  expiresAt: string;
  maxDevices: number;
  usedDevices: string[];
  note: string;
  activatedAt: string;
}

export interface GoogleSheetLicenseConfig {
  sheetUrl: string;
  updateUrl: string;
  adminSecret: string;
}

export interface TrialStatus {
  deviceId: string;
  firstRunAt: number;
  lastSeenAt: number;
  daysUsed: number;
  daysRemaining: number;
  totalDays: number;
  isExpired: boolean;
  tampered: boolean;
  persistedInDesktop: boolean;
}

export interface AppUpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  downloadUrl?: string;
  releaseNotes?: string;
  checkedAt: string;
  message: string;
}
