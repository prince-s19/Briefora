import type { PDFDocument as PdfDocType, PDFFont, PDFImage, PDFPage, RGB } from 'pdf-lib';
import { SINGLE_DEVICE_LIMITATION_NOTE, type ChangeOrderState } from '@/core/change-order-fsm';
import {
  buildOfflineAuditQrPayload,
  computeScopeHealthCounts,
  deriveProposalSummary,
  extractUnresolvedRisks,
  formatReportDateTime,
  getBilingualSectionLabels,
  humanizeApprovalStatus,
  humanizeEventType,
  humanizeReadiness,
  isValidSignatureDataUrl,
  resolveEffectiveBilingualLang,
  shortHashFingerprint,
  type BilingualLabelPair,
  type ExportDocumentOptions,
  type ProvenanceEntry,
} from '@/core/export-enhancements';
import {
  applyPreFlightMaskToBrief,
  applyPreFlightMaskToChangeOrder,
  applyPreFlightMaskToEvidencePack,
  applyPreFlightMaskToOptions,
  normalizeExportOptions,
  resolveProvenanceEntries,
  type ChangeOrderDocument,
  type ComposedBriefDocument,
  type DocumentExporterHooks,
  type EvidencePackDocument,
} from './exporters';
import type { DocumentParserHooks } from './parsers';

/**
 * Lazy-loaded document parsers (`pdfjs-dist`, `mammoth`) and museum-grade Swiss editorial
 * monochrome exporters (`pdf-lib`, `docx`, `fontkit`, `qrcode`).
 *
 * Design system: "Verifiable Precision" (`docs/report-design-philosophy.md`).
 * Governing spec: BP §7 (F03, F14, F21), §13.1, §18.1 (CSP worker-src 'self'), §19 (lazy-loading);
 * Round 3 Stage 2 (F28); Fig 10.
 *
 * Every heavy library and editorial TTF font is loaded via dynamic `import()` or lazy `fetch()`
 * only when the user actually imports or exports a document (zero initial bundle impact).
 */

const BRAND_LOGO_URL = '/assets/brand/briefora_report_logo_v2.png';
const BRAND_HOLO_SEAL_URL = '/assets/brand/briefora_holographic_seal.png';
const BRAND_SYMBOL_URL = '/assets/brand/briefora_symbol_transparent.png';
const BRAND_LOGO_ASPECT_RATIO = 4968 / 1044;
const BRAND_HOLO_SEAL_ASPECT_RATIO = 1267 / 1136;

const MM_TO_PT = 72 / 25.4;
const V2_MARGIN_LEFT_PT = 17 * MM_TO_PT;
const V2_MARGIN_RIGHT_PT = 17 * MM_TO_PT;
const V2_MARGIN_TOP_PT = 18 * MM_TO_PT;
const V2_MARGIN_BOTTOM_PT = 19 * MM_TO_PT;

const V2_HEX = {
  ink: '15191D',
  slate: '52616B',
  muted: '6B747B',
  line: 'D9DEDF',
  surface: 'F4F6F5',
  tableHeader: 'EEF3F5',
  white: 'FFFFFF',
} as const;

const EDITORIAL_FONT_URLS = {
  sans: '/assets/fonts/InstrumentSans-Regular.ttf',
  sansBold: '/assets/fonts/InstrumentSans-Bold.ttf',
  sansItalic: '/assets/fonts/InstrumentSans-Italic.ttf',
  mono: '/assets/fonts/IBMPlexMono-Regular.ttf',
  monoBold: '/assets/fonts/IBMPlexMono-Bold.ttf',
  signature: '/assets/fonts/NothingYouCouldDo-Regular.ttf',
} as const;

type EditorialFontKey = keyof typeof EDITORIAL_FONT_URLS;

const EDITORIAL_FONT_FILES: Record<EditorialFontKey, string> = {
  sans: 'InstrumentSans-Regular.ttf',
  sansBold: 'InstrumentSans-Bold.ttf',
  sansItalic: 'InstrumentSans-Italic.ttf',
  mono: 'IBMPlexMono-Regular.ttf',
  monoBold: 'IBMPlexMono-Bold.ttf',
  signature: 'NothingYouCouldDo-Regular.ttf',
};

const PNG_DATA_URL_PREFIX = 'data:image/png;base64,';

const APPROVAL_WATERMARK_MAP: Record<ChangeOrderState, string> = {
  draft: 'DRAFT',
  pending_approval: 'PENDING APPROVAL',
  approved: 'APPROVED',
  sent_to_client: 'SENT TO CLIENT',
  accepted: 'ACCEPTED',
  rejected: 'REJECTED',
  withdrawn: 'WITHDRAWN',
};

function formatApprovalWatermark(raw: string): string {
  const key = raw.trim().toLowerCase() as ChangeOrderState;
  if (key in APPROVAL_WATERMARK_MAP) {
    return APPROVAL_WATERMARK_MAP[key];
  }
  return humanizeApprovalStatus(raw).toUpperCase();
}

function sanitizeLatinForWinAnsi(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

type ScriptKind = 'latin' | 'tamil' | 'devanagari';

interface ScriptRun {
  script: ScriptKind;
  text: string;
}

const TAMIL_CHAR_RE = /[\u0B80-\u0BFF]/;
const DEVANAGARI_CHAR_RE = /[\u0900-\u097F]/;

function detectCharScript(ch: string): ScriptKind {
  if (TAMIL_CHAR_RE.test(ch)) return 'tamil';
  if (DEVANAGARI_CHAR_RE.test(ch)) return 'devanagari';
  return 'latin';
}

/**
 * Adds subtle visual breathing room around `/` when adjacent to Tamil or Devanagari
 * codepoints so pdf-lib/fontkit glyph advance widths never cause slash overlap.
 */
function normalizeIndicSlashSpacing(text: string): string {
  if (!TAMIL_CHAR_RE.test(text) && !DEVANAGARI_CHAR_RE.test(text)) {
    return text;
  }
  return text.replace(/\s*\/\s*/g, '  /  ');
}

function splitScriptRuns(text: string): ScriptRun[] {
  const normalized = normalizeIndicSlashSpacing(text);
  const runs: ScriptRun[] = [];
  for (const ch of normalized) {
    const script = detectCharScript(ch);
    const prev = runs[runs.length - 1];
    if (prev && prev.script === script) {
      prev.text += ch;
    } else if (prev && ch === ' ') {
      prev.text += ch;
    } else {
      runs.push({ script, text: ch });
    }
  }
  return runs;
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodePngDataUrl(dataUrl: string | undefined): Uint8Array | null {
  if (!dataUrl || !dataUrl.startsWith(PNG_DATA_URL_PREFIX)) {
    return null;
  }
  try {
    const bytes = decodeBase64ToBytes(dataUrl.slice(PNG_DATA_URL_PREFIX.length));
    // Verify PNG magic signature: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes.byteLength < 24 ||
      bytes[0] !== 0x89 ||
      bytes[1] !== 0x50 ||
      bytes[2] !== 0x4e ||
      bytes[3] !== 0x47
    ) {
      return null;
    }
    return bytes;
  } catch {
    return null;
  }
}

function readPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.byteLength < 24) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}

async function generateQrPngBytes(payload: string, pixelSize = 200): Promise<Uint8Array | null> {
  if (payload.trim().length === 0) return null;
  try {
    const qrModule = await import('qrcode');
    const qrOptions = {
      errorCorrectionLevel: 'M' as const,
      margin: 1,
      width: pixelSize,
      color: {
        dark: '#0d0d0d',
        light: '#ffffff',
      },
    };
    const dataUrl =
      typeof qrModule.toDataURL === 'function'
        ? await qrModule.toDataURL(payload, qrOptions)
        : await qrModule.default.toDataURL(payload, qrOptions);
    return decodePngDataUrl(dataUrl);
  } catch {
    return null;
  }
}

async function loadFontBytes(url: string): Promise<ArrayBuffer> {
  if (url.startsWith('data:')) {
    return decodeBase64ToBytes(url.split(',')[1] ?? '').buffer as ArrayBuffer;
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Unable to load PDF Unicode font asset (${String(response.status)}).`);
  }
  return response.arrayBuffer();
}

export interface PdfFontLoaderHooks {
  loadTamilFont?: () => Promise<ArrayBuffer | Uint8Array>;
  loadDevanagariFont?: () => Promise<ArrayBuffer | Uint8Array>;
  loadBrandLogo?: () => Promise<ArrayBuffer | Uint8Array | null>;
  loadHolographicSeal?: () => Promise<ArrayBuffer | Uint8Array | null>;
  loadBrandSymbol?: () => Promise<ArrayBuffer | Uint8Array | null>;
  loadEditorialFont?: (fileName: string) => Promise<ArrayBuffer | Uint8Array | null>;
}

async function resolveAssetBytes(
  url: string,
  override?: () => Promise<ArrayBuffer | Uint8Array | null>,
): Promise<Uint8Array | null> {
  try {
    if (override) {
      const provided = await override();
      if (!provided) return null;
      return provided instanceof Uint8Array ? provided : new Uint8Array(provided);
    }
    if (typeof window === 'undefined' || typeof fetch !== 'function') {
      return null;
    }
    const response = await fetch(url);
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Prevent pdf-lib + fontkit 3.x OpenType fi/fl ligature advance-width gap ("fi rst" / "fl ow").
 * Applied strictly to Latin editorial fonts; Indic shaping fonts remain untouched.
 */
function disableLatinLigatures(font: PDFFont): void {
  const embedderContainer = font as unknown as {
    embedder?: {
      font?: {
        layout?: (
          text: string,
          features?: Record<string, unknown>,
          script?: unknown,
          language?: unknown,
          direction?: unknown,
        ) => unknown;
      };
    };
  };
  const rawFont = embedderContainer.embedder?.font;
  if (rawFont && typeof rawFont.layout === 'function') {
    const origLayout = rawFont.layout.bind(rawFont);
    rawFont.layout = (text, features, script, language, direction) =>
      origLayout(
        text,
        { ...(features ?? {}), liga: false, clig: false, dlig: false },
        script,
        language,
        direction,
      );
  }
}

interface PdfFontSet {
  sans: PDFFont;
  sansBold: PDFFont;
  sansItalic: PDFFont;
  mono: PDFFont;
  monoBold: PDFFont;
  signature: PDFFont;
  tamil: PDFFont | null;
  devanagari: PDFFont | null;
  isCustomLatin: Record<EditorialFontKey, boolean>;
}

interface PdfImageAssets {
  combinationLogo: PDFImage | null;
  holographicSeal: PDFImage | null;
  symbolLogo: PDFImage | null;
  studioLogo: PDFImage | null;
  studioLogoAspect: number;
  signatureImage: PDFImage | null;
  signatureImageAspect: number;
}

interface PdfPalette {
  black: RGB;
  body: RGB;
  slate: RGB;
  ash: RGB;
  ruleDark: RGB;
  ruleHair: RGB;
  washFog: RGB;
  washAlt: RGB;
  tableHeader: RGB;
  white: RGB;
}

interface PdfRenderContext {
  pdfDoc: PdfDocType;
  rgb: (typeof import('pdf-lib'))['rgb'];
  degrees: (typeof import('pdf-lib'))['degrees'];
  pushGraphicsState: (typeof import('pdf-lib'))['pushGraphicsState'];
  popGraphicsState: (typeof import('pdf-lib'))['popGraphicsState'];
  concatTransformationMatrix: (typeof import('pdf-lib'))['concatTransformationMatrix'];
  palette: PdfPalette;
  fonts: PdfFontSet;
  assets: PdfImageAssets;
  pageWidth: number;
  pageHeight: number;
  margin: number;
  marginRight: number;
  topMarginPage1: number;
  topMarginRunning: number;
  bottomMargin: number;
  contentWidth: number;
  page: PDFPage;
  cursorY: number;
  docTypeTag: string;
  runningTitle: string;
  generatedLabel: string;
  footerBrandText: string;
  isProjectBrief?: boolean;
  isVerifiedRecord?: boolean;
  watermarkLabel?: string;
  sectionCounter: number;
}

type LatinStyle = 'sans' | 'sansBold' | 'sansItalic' | 'mono' | 'monoBold' | 'signature';

function pickLatinFont(style: LatinStyle, fonts: PdfFontSet): PDFFont {
  switch (style) {
    case 'sansBold':
      return fonts.sansBold;
    case 'sansItalic':
      return fonts.sansItalic;
    case 'mono':
      return fonts.mono;
    case 'monoBold':
      return fonts.monoBold;
    case 'signature':
      return fonts.signature;
    default:
      return fonts.sans;
  }
}

function measureMixedWidth(
  text: string,
  size: number,
  style: LatinStyle,
  fonts: PdfFontSet,
): number {
  const latinFont = pickLatinFont(style, fonts);
  let width = 0;
  for (const run of splitScriptRuns(text)) {
    const font =
      run.script === 'tamil' && fonts.tamil
        ? fonts.tamil
        : run.script === 'devanagari' && fonts.devanagari
          ? fonts.devanagari
          : latinFont;
    const safeText = run.script === 'latin' ? sanitizeLatinForWinAnsi(run.text) : run.text;
    if (safeText.length > 0) {
      width += font.widthOfTextAtSize(safeText, size);
    }
  }
  return width;
}

function drawMixedText(
  page: PDFPage,
  text: string,
  x: number,
  topY: number,
  size: number,
  style: LatinStyle,
  fonts: PdfFontSet,
  color: RGB,
): number {
  const latinFont = pickLatinFont(style, fonts);
  let cursorX = x;
  for (const run of splitScriptRuns(text)) {
    const font =
      run.script === 'tamil' && fonts.tamil
        ? fonts.tamil
        : run.script === 'devanagari' && fonts.devanagari
          ? fonts.devanagari
          : latinFont;
    const safeText = run.script === 'latin' ? sanitizeLatinForWinAnsi(run.text) : run.text;
    if (safeText.length === 0) continue;
    page.drawText(safeText, {
      x: cursorX,
      y: topY - size,
      size,
      font,
      color,
    });
    cursorX += font.widthOfTextAtSize(safeText, size);
  }
  return cursorX - x;
}

function wrapTextMeasured(
  text: string,
  maxWidth: number,
  size: number,
  style: LatinStyle,
  fonts: PdfFontSet,
): string[] {
  const output: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const clean = rawLine.trimEnd();
    if (clean.length === 0) {
      output.push('');
      continue;
    }
    const words = clean.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current.length === 0 ? word : `${current} ${word}`;
      if (measureMixedWidth(candidate, size, style, fonts) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current.length > 0) {
        output.push(current);
        current = '';
      }
      if (measureMixedWidth(word, size, style, fonts) <= maxWidth) {
        current = word;
      } else {
        let chunk = '';
        for (const ch of word) {
          const next = chunk + ch;
          if (chunk.length > 0 && measureMixedWidth(next, size, style, fonts) > maxWidth) {
            output.push(chunk);
            chunk = ch;
          } else {
            chunk = next;
          }
        }
        current = chunk;
      }
    }
    if (current.length > 0) {
      output.push(current);
    }
  }
  return output;
}

async function loadAllFonts(
  pdfDoc: PdfDocType,
  standardFonts: (typeof import('pdf-lib'))['StandardFonts'],
  corpusText: string,
  fontHooks?: PdfFontLoaderHooks,
): Promise<PdfFontSet> {
  const needsTamil = TAMIL_CHAR_RE.test(corpusText);
  const needsDevanagari = DEVANAGARI_CHAR_RE.test(corpusText);

  let fontkitRegistered = false;
  const ensureFontkit = async () => {
    if (fontkitRegistered) return;
    const fontkitModule = await import('fontkit');
    const fontkit = (fontkitModule as { default?: unknown }).default ?? fontkitModule;
    pdfDoc.registerFontkit(fontkit as Parameters<typeof pdfDoc.registerFontkit>[0]);
    fontkitRegistered = true;
  };

  const tryEmbedEditorial = async (
    key: EditorialFontKey,
    fallback: (typeof import('pdf-lib'))['StandardFonts'][keyof (typeof import('pdf-lib'))['StandardFonts']],
  ): Promise<{ font: PDFFont; custom: boolean }> => {
    try {
      const bytes = await resolveAssetBytes(
        EDITORIAL_FONT_URLS[key],
        fontHooks?.loadEditorialFont
          ? () => fontHooks.loadEditorialFont?.(EDITORIAL_FONT_FILES[key]) ?? Promise.resolve(null)
          : undefined,
      );
      if (bytes) {
        await ensureFontkit();
        const embedded = await pdfDoc.embedFont(bytes, { subset: false });
        disableLatinLigatures(embedded);
        return { font: embedded, custom: true };
      }
    } catch {
      // Fall back cleanly to standard PDF font when editorial TTF asset is unavailable.
    }
    return { font: await pdfDoc.embedFont(fallback), custom: false };
  };

  const [sansRes, sansBoldRes, sansItalicRes, monoRes, monoBoldRes, sigRes] = await Promise.all([
    tryEmbedEditorial('sans', standardFonts.Helvetica),
    tryEmbedEditorial('sansBold', standardFonts.HelveticaBold),
    tryEmbedEditorial('sansItalic', standardFonts.HelveticaOblique),
    tryEmbedEditorial('mono', standardFonts.Courier),
    tryEmbedEditorial('monoBold', standardFonts.CourierBold),
    tryEmbedEditorial('signature', standardFonts.TimesRomanItalic),
  ]);

  let tamil: PDFFont | null = null;
  let devanagari: PDFFont | null = null;

  if (needsTamil || needsDevanagari) {
    await ensureFontkit();
    if (needsTamil) {
      const bytes = fontHooks?.loadTamilFont
        ? await fontHooks.loadTamilFont()
        : await loadFontBytes(
            (
              await import('@expo-google-fonts/noto-sans-tamil/400Regular/NotoSansTamil_400Regular.ttf?url')
            ).default,
          );
      tamil = await pdfDoc.embedFont(bytes, { subset: false });
    }
    if (needsDevanagari) {
      const bytes = fontHooks?.loadDevanagariFont
        ? await fontHooks.loadDevanagariFont()
        : await loadFontBytes(
            (
              await import('@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf?url')
            ).default,
          );
      devanagari = await pdfDoc.embedFont(bytes, { subset: false });
    }
  }

  return {
    sans: sansRes.font,
    sansBold: sansBoldRes.font,
    sansItalic: sansItalicRes.font,
    mono: monoRes.font,
    monoBold: monoBoldRes.font,
    signature: sigRes.font,
    tamil,
    devanagari,
    isCustomLatin: {
      sans: sansRes.custom,
      sansBold: sansBoldRes.custom,
      sansItalic: sansItalicRes.custom,
      mono: monoRes.custom,
      monoBold: monoBoldRes.custom,
      signature: sigRes.custom,
    },
  };
}

/**
 * Dead-center diagonal status watermark rotated accurately around `(pageWidth/2, pageHeight/2)`.
 */
function drawWatermarkOnPage(ctx: PdfRenderContext, page: PDFPage): void {
  if (!ctx.watermarkLabel) return;
  const label = sanitizeLatinForWinAnsi(ctx.watermarkLabel);
  if (label.length === 0) return;

  const baseSize = label.length > 14 ? 38 : label.length > 10 ? 46 : 58;
  const textWidth = ctx.fonts.sansBold.widthOfTextAtSize(label, baseSize);
  const capHeight = baseSize * 0.7;
  const angleDeg = 38;
  const rad = (angleDeg * Math.PI) / 180;
  const rx = (textWidth / 2) * Math.cos(rad) - (capHeight / 2) * Math.sin(rad);
  const ry = (textWidth / 2) * Math.sin(rad) + (capHeight / 2) * Math.cos(rad);

  page.drawText(label, {
    x: ctx.pageWidth / 2 - rx,
    y: ctx.pageHeight / 2 - ry,
    size: baseSize,
    font: ctx.fonts.sansBold,
    color: ctx.palette.black,
    opacity: 0.06,
    rotate: ctx.degrees(angleDeg),
  });
}

function addPageToContext(ctx: PdfRenderContext, isFirstPage: boolean): PDFPage {
  const page = ctx.pdfDoc.addPage([ctx.pageWidth, ctx.pageHeight]);
  drawWatermarkOnPage(ctx, page);
  ctx.page = page;
  ctx.cursorY = ctx.pageHeight - (isFirstPage ? ctx.topMarginPage1 : ctx.topMarginRunning);
  return page;
}

function ensureSpace(ctx: PdfRenderContext, neededHeight: number): void {
  if (ctx.cursorY - neededHeight < ctx.bottomMargin) {
    addPageToContext(ctx, false);
  }
}

async function createPdfContext(
  corpusText: string,
  options: ExportDocumentOptions,
  docTypeTag: string,
  runningTitle: string,
  watermarkLabel: string | undefined,
  generatedAtInput: string | number | Date | undefined,
  fontHooks?: PdfFontLoaderHooks,
  meta?: { isProjectBrief?: boolean; isVerifiedRecord?: boolean },
): Promise<PdfRenderContext> {
  const {
    PDFDocument,
    StandardFonts,
    concatTransformationMatrix,
    degrees,
    popGraphicsState,
    pushGraphicsState,
    rgb,
  } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();

  const coBrandStudio =
    options.coBranding?.enabled && options.coBranding.studioName.trim().length > 0
      ? options.coBranding.studioName.trim()
      : undefined;

  const fullCorpus = `${corpusText}\n${runningTitle}\n${coBrandStudio ?? ''}\n${options.freelancerName ?? ''}\n${options.clientOrCompanyName ?? ''}\n${options.typedSignature ?? ''}`;
  const fonts = await loadAllFonts(pdfDoc, StandardFonts, fullCorpus, fontHooks);

  const [comboBytes, sealBytes, symbolBytes] = await Promise.all([
    resolveAssetBytes(BRAND_LOGO_URL, fontHooks?.loadBrandLogo),
    resolveAssetBytes(BRAND_HOLO_SEAL_URL, fontHooks?.loadHolographicSeal),
    resolveAssetBytes(BRAND_SYMBOL_URL, fontHooks?.loadBrandSymbol),
  ]);

  let combinationLogo: PDFImage | null = null;
  if (comboBytes) {
    try {
      combinationLogo = await pdfDoc.embedPng(comboBytes);
    } catch {
      combinationLogo = null;
    }
  }

  let holographicSeal: PDFImage | null = null;
  if (sealBytes) {
    try {
      holographicSeal = await pdfDoc.embedPng(sealBytes);
    } catch {
      holographicSeal = null;
    }
  }

  let symbolLogo: PDFImage | null = null;
  if (symbolBytes) {
    try {
      symbolLogo = await pdfDoc.embedPng(symbolBytes);
    } catch {
      symbolLogo = null;
    }
  }

  let studioLogo: PDFImage | null = null;
  let studioLogoAspect = 1;
  if (options.coBranding?.enabled && options.coBranding.logoDataUrl) {
    const rawStudioBytes = decodePngDataUrl(options.coBranding.logoDataUrl);
    if (rawStudioBytes) {
      const dims = readPngDimensions(rawStudioBytes);
      if (dims) studioLogoAspect = dims.width / dims.height;
      try {
        studioLogo = await pdfDoc.embedPng(rawStudioBytes);
      } catch {
        studioLogo = null;
      }
    }
  }

  let signatureImage: PDFImage | null = null;
  let signatureImageAspect = 3;
  if (options.signatureMode === 'drawn' && isValidSignatureDataUrl(options.signatureImageDataUrl)) {
    const rawSigBytes = decodePngDataUrl(options.signatureImageDataUrl);
    if (rawSigBytes) {
      const dims = readPngDimensions(rawSigBytes);
      if (dims) signatureImageAspect = dims.width / dims.height;
      try {
        signatureImage = await pdfDoc.embedPng(rawSigBytes);
      } catch {
        signatureImage = null;
      }
    }
  }

  // Exact Briefora Report Exports Brand Kit v2 palette (DESIGN_TOKENS.json)
  const palette: PdfPalette = {
    black: rgb(21 / 255, 25 / 255, 29 / 255), // #15191D ink
    body: rgb(21 / 255, 25 / 255, 29 / 255), // #15191D ink
    slate: rgb(82 / 255, 97 / 255, 107 / 255), // #52616B slate
    ash: rgb(107 / 255, 116 / 255, 123 / 255), // #6B747B muted
    ruleDark: rgb(21 / 255, 25 / 255, 29 / 255), // #15191D ink rule
    ruleHair: rgb(217 / 255, 222 / 255, 223 / 255), // #D9DEDF line
    washFog: rgb(244 / 255, 246 / 255, 245 / 255), // #F4F6F5 surface
    washAlt: rgb(250 / 255, 251 / 255, 251 / 255), // subtle alternating row
    tableHeader: rgb(238 / 255, 243 / 255, 245 / 255), // #EEF3F5 table_header
    white: rgb(1, 1, 1), // #FFFFFF
  };

  const pageWidth = 595.28; // A4 portrait
  const pageHeight = 841.89;
  const margin = V2_MARGIN_LEFT_PT;
  const marginRight = V2_MARGIN_RIGHT_PT;
  const contentWidth = pageWidth - margin - marginRight;
  const snapshotSuffix =
    options.snapshotVersion !== undefined ? ` · Snapshot v${String(options.snapshotVersion)}` : '';
  const safeRunningTitle = `${runningTitle}${snapshotSuffix}`;
  const isVerifiedRecord = Boolean(meta?.isVerifiedRecord);
  const footerBrandText = coBrandStudio
    ? `${coBrandStudio} · ${isVerifiedRecord ? 'Verified with Briefora' : 'Briefora'}`
    : isVerifiedRecord
      ? 'Verified with Briefora · Local-first'
      : 'Briefora · Local-first';
  const generatedLabel = formatReportDateTime(generatedAtInput ?? options.generatedAtIso);

  const ctx: PdfRenderContext = {
    pdfDoc,
    rgb,
    degrees,
    pushGraphicsState,
    popGraphicsState,
    concatTransformationMatrix,
    palette,
    fonts,
    assets: {
      combinationLogo,
      holographicSeal,
      symbolLogo,
      studioLogo,
      studioLogoAspect,
      signatureImage,
      signatureImageAspect,
    },
    pageWidth,
    pageHeight,
    margin,
    marginRight,
    topMarginPage1: V2_MARGIN_TOP_PT,
    topMarginRunning: V2_MARGIN_TOP_PT + 18,
    bottomMargin: V2_MARGIN_BOTTOM_PT,
    contentWidth,
    page: undefined as unknown as PDFPage,
    cursorY: pageHeight - V2_MARGIN_TOP_PT,
    docTypeTag,
    runningTitle: safeRunningTitle,
    generatedLabel,
    footerBrandText,
    isProjectBrief: Boolean(meta?.isProjectBrief),
    isVerifiedRecord,
    ...(watermarkLabel ? { watermarkLabel } : {}),
    sectionCounter: 0,
  };

  addPageToContext(ctx, true);
  return ctx;
}

/**
 * Draws the Brand Kit v2 first-page masthead:
 * - Official Briefora combination logo left (54 mm Project Brief / 43 mm other reports)
 * - Original holographic verification seal right (31 mm Project Brief / 25 mm other reports)
 *   shown strictly when `includeVerifiedSeal !== false` and underlying record is verified.
 * - Uppercase slate eyebrow, 25 pt bold title, muted 9 pt subtitle, crisp #15191D rule,
 *   and shaded #F4F6F5 2-pair × 3-row metadata grid.
 */
function drawEditorialMasthead(
  ctx: PdfRenderContext,
  options: ExportDocumentOptions,
  spec: {
    eyebrow: string;
    title: string;
    subtitle?: string;
    metaRows: readonly [{ label: string; value: string }, { label: string; value: string }][];
  },
): void {
  const { palette, fonts, assets } = ctx;
  const coBrandStudio =
    options.coBranding?.enabled && options.coBranding.studioName.trim().length > 0
      ? options.coBranding.studioName.trim()
      : undefined;

  const isBrief = Boolean(ctx.isProjectBrief);
  const logoTargetW = (isBrief ? 54 : 43) * MM_TO_PT;
  const sealTargetW = (isBrief ? 31 : 25) * MM_TO_PT;
  const sealDrawH = sealTargetW / BRAND_HOLO_SEAL_ASPECT_RATIO;
  const logoDrawH = logoTargetW / BRAND_LOGO_ASPECT_RATIO;
  const showHolographicSeal =
    options.includeVerifiedSeal !== false &&
    ctx.isVerifiedRecord &&
    Boolean(assets.holographicSeal);

  const bandH = showHolographicSeal ? Math.max(logoDrawH, sealDrawH) : Math.max(logoDrawH, 28);
  const topY = ctx.cursorY;
  const rightEdge = ctx.pageWidth - ctx.marginRight;

  if (coBrandStudio) {
    let leftX = ctx.margin;
    const centerY = topY - bandH / 2;
    if (assets.studioLogo) {
      const maxH = 26;
      const drawW = Math.min(112, maxH * assets.studioLogoAspect);
      const drawH = drawW / assets.studioLogoAspect;
      ctx.page.drawImage(assets.studioLogo, {
        x: leftX,
        y: centerY - drawH / 2,
        width: drawW,
        height: drawH,
      });
      leftX += drawW + 10;
    }
    drawMixedText(
      ctx.page,
      coBrandStudio,
      leftX,
      centerY + 8,
      13,
      'sansBold',
      fonts,
      palette.black,
    );
    if (assets.combinationLogo) {
      const smallLogoW = Math.min(logoTargetW * 0.72, 110);
      const smallLogoH = smallLogoW / BRAND_LOGO_ASPECT_RATIO;
      ctx.page.drawImage(assets.combinationLogo, {
        x: leftX,
        y: centerY - 6 - smallLogoH,
        width: smallLogoW,
        height: smallLogoH,
      });
    }
  } else if (assets.combinationLogo) {
    ctx.page.drawImage(assets.combinationLogo, {
      x: ctx.margin,
      y: topY - bandH / 2 - logoDrawH / 2,
      width: logoTargetW,
      height: logoDrawH,
    });
  }

  if (showHolographicSeal && assets.holographicSeal) {
    ctx.page.drawImage(assets.holographicSeal, {
      x: rightEdge - sealTargetW,
      y: topY - bandH / 2 - sealDrawH / 2,
      width: sealTargetW,
      height: sealDrawH,
    });
  }

  ctx.cursorY -= bandH + 14;

  // Eyebrow kicker (7 pt uppercase slate)
  drawMixedText(
    ctx.page,
    spec.eyebrow.toUpperCase(),
    ctx.margin,
    ctx.cursorY,
    7,
    'sansBold',
    fonts,
    palette.slate,
  );
  ctx.cursorY -= 12;

  // Monumental v2 title (25 pt bold)
  const titleLines = wrapTextMeasured(spec.title, ctx.contentWidth, 25, 'sansBold', fonts);
  for (const line of titleLines) {
    drawMixedText(ctx.page, line, ctx.margin, ctx.cursorY, 25, 'sansBold', fonts, palette.black);
    ctx.cursorY -= 29;
  }

  if (spec.subtitle) {
    ctx.cursorY -= 1;
    const subLines = wrapTextMeasured(spec.subtitle, ctx.contentWidth, 9, 'sans', fonts);
    for (const line of subLines) {
      drawMixedText(ctx.page, line, ctx.margin, ctx.cursorY, 9, 'sans', fonts, palette.ash);
      ctx.cursorY -= 13;
    }
  }

  ctx.cursorY -= 9;

  // Primary horizontal rule (#15191D)
  ctx.page.drawLine({
    start: { x: ctx.margin, y: ctx.cursorY },
    end: { x: rightEdge, y: ctx.cursorY },
    thickness: 1.2,
    color: palette.ruleDark,
  });
  ctx.cursorY -= 12;

  // Shaded #F4F6F5 2-pair × N-row metadata grid matching Brand Kit v2 templates
  const labelColW = ctx.contentWidth * 0.145;
  const valColW = ctx.contentWidth * 0.355;
  const colXs = [
    ctx.margin,
    ctx.margin + labelColW,
    ctx.margin + labelColW + valColW,
    ctx.margin + labelColW * 2 + valColW,
  ] as const;
  const padX = 7;
  const padY = 6;

  const measuredRows = spec.metaRows.map(([left, right]) => {
    const lLabelLines = wrapTextMeasured(
      left.label.toUpperCase(),
      labelColW - padX * 2,
      7,
      'sansBold',
      fonts,
    );
    const lValLines = wrapTextMeasured(left.value, valColW - padX * 2, 8.6, 'sans', fonts);
    const rLabelLines = wrapTextMeasured(
      right.label.toUpperCase(),
      labelColW - padX * 2,
      7,
      'sansBold',
      fonts,
    );
    const rValLines = wrapTextMeasured(right.value, valColW - padX * 2, 8.6, 'sans', fonts);
    const rowH = Math.max(
      24,
      lLabelLines.length * 9.5 + padY * 2,
      lValLines.length * 11.2 + padY * 2,
      rLabelLines.length * 9.5 + padY * 2,
      rValLines.length * 11.2 + padY * 2,
    );
    return { lLabelLines, lValLines, rLabelLines, rValLines, rowH };
  });

  const totalGridH = measuredRows.reduce((sum, r) => sum + r.rowH, 0);
  const gridBottom = ctx.cursorY - totalGridH;
  ctx.page.drawRectangle({
    x: ctx.margin,
    y: gridBottom,
    width: ctx.contentWidth,
    height: totalGridH,
    color: palette.washFog,
    borderColor: palette.ruleHair,
    borderWidth: 0.6,
  });

  let rowTop = ctx.cursorY;
  measuredRows.forEach((mr, idx) => {
    const rowBottom = rowTop - mr.rowH;
    const drawLinesCentered = (
      lines: string[],
      x: number,
      size: number,
      style: LatinStyle,
      color: RGB,
      lineH: number,
    ) => {
      const blockH = lines.length * lineH;
      let ty = rowTop - (mr.rowH - blockH) / 2 - 1;
      for (const line of lines) {
        drawMixedText(ctx.page, line, x + padX, ty, size, style, fonts, color);
        ty -= lineH;
      }
    };

    drawLinesCentered(mr.lLabelLines, colXs[0], 7, 'sansBold', palette.slate, 9.5);
    drawLinesCentered(mr.lValLines, colXs[1], 8.6, 'sans', palette.black, 11.2);
    drawLinesCentered(mr.rLabelLines, colXs[2], 7, 'sansBold', palette.slate, 9.5);
    drawLinesCentered(mr.rValLines, colXs[3], 8.6, 'sans', palette.black, 11.2);

    if (idx < measuredRows.length - 1) {
      ctx.page.drawLine({
        start: { x: ctx.margin, y: rowBottom },
        end: { x: rightEdge, y: rowBottom },
        thickness: 0.5,
        color: palette.ruleHair,
      });
    }
    rowTop = rowBottom;
  });

  // Subtle vertical divider between left and right metadata pairs
  ctx.page.drawLine({
    start: { x: colXs[2], y: ctx.cursorY },
    end: { x: colXs[2], y: gridBottom },
    thickness: 0.5,
    color: palette.ruleHair,
  });

  ctx.cursorY = gridBottom - 12;
}

function drawRunningChromeOnAllPages(ctx: PdfRenderContext): void {
  const pages = ctx.pdfDoc.getPages();
  const totalPages = pages.length;
  const { palette, fonts } = ctx;
  const rightEdge = ctx.pageWidth - ctx.marginRight;

  pages.forEach((p, idx) => {
    const pageNum = idx + 1;

    // Pages 2+: Brand Kit v2 running header (BRIEFORA left, <DOC TYPE> right, thin #D9DEDF rule)
    if (pageNum >= 2) {
      const headerTop = ctx.pageHeight - 28;
      drawMixedText(p, 'BRIEFORA', ctx.margin, headerTop, 7, 'sansBold', fonts, palette.slate);

      const docLabel = sanitizeLatinForWinAnsi(ctx.docTypeTag.toUpperCase());
      const docLabelW = fonts.sansBold.widthOfTextAtSize(docLabel, 7);
      p.drawText(docLabel, {
        x: rightEdge - docLabelW,
        y: headerTop - 7,
        size: 7,
        font: fonts.sansBold,
        color: palette.slate,
      });

      p.drawLine({
        start: { x: ctx.margin, y: headerTop - 13 },
        end: { x: rightEdge, y: headerTop - 13 },
        thickness: 0.6,
        color: palette.ruleHair,
      });
    }

    // Every page footer: #D9DEDF rule above, brand left, centered Page X of Y, doc type right
    const footerLineY = 39;
    const footerTextY = 27;
    p.drawLine({
      start: { x: ctx.margin, y: footerLineY },
      end: { x: rightEdge, y: footerLineY },
      thickness: 0.6,
      color: palette.ruleHair,
    });
    drawMixedText(
      p,
      ctx.footerBrandText,
      ctx.margin,
      footerTextY + 6,
      7,
      'sans',
      fonts,
      palette.ash,
    );

    const pageLabel = `Page ${String(pageNum)} of ${String(totalPages)}`;
    const pageLabelW = fonts.sans.widthOfTextAtSize(pageLabel, 7);
    p.drawText(pageLabel, {
      x: (ctx.pageWidth - pageLabelW) / 2,
      y: footerTextY,
      size: 7,
      font: fonts.sans,
      color: palette.ash,
    });

    const tagText = sanitizeLatinForWinAnsi(ctx.docTypeTag.toUpperCase());
    const tagW = fonts.sans.widthOfTextAtSize(tagText, 7);
    p.drawText(tagText, {
      x: rightEdge - tagW,
      y: footerTextY,
      size: 7,
      font: fonts.sans,
      color: palette.ash,
    });
  });
}

function drawParagraph(
  ctx: PdfRenderContext,
  text: string,
  opts?: {
    size?: number;
    style?: LatinStyle;
    color?: RGB;
    x?: number;
    maxWidth?: number;
    spaceAfter?: number;
    lineHeightRatio?: number;
  },
): void {
  const size = opts?.size ?? 9.2;
  const style = opts?.style ?? 'sans';
  const color = opts?.color ?? ctx.palette.body;
  const x = opts?.x ?? ctx.margin;
  const maxWidth = opts?.maxWidth ?? ctx.contentWidth;
  const lineHeight = size * (opts?.lineHeightRatio ?? 1.44);
  const wrapped = wrapTextMeasured(text, maxWidth, size, style, ctx.fonts);

  for (const part of wrapped) {
    ensureSpace(ctx, lineHeight);
    if (part.length > 0) {
      drawMixedText(ctx.page, part, x, ctx.cursorY, size, style, ctx.fonts, color);
    }
    ctx.cursorY -= lineHeight;
  }

  if (opts?.spaceAfter) {
    ctx.cursorY -= opts.spaceAfter;
  }
}

function drawSectionHeading(
  ctx: PdfRenderContext,
  label: BilingualLabelPair,
  spaceBefore = 11,
  numbered = true,
  kicker?: string,
): void {
  ctx.cursorY -= spaceBefore;
  // Prevent headings from being stranded at the bottom of a page (heading + rule + header/first row).
  ensureSpace(ctx, 86);
  const { palette, fonts } = ctx;
  const rightEdge = ctx.pageWidth - ctx.marginRight;

  const headingTitle = numbered
    ? `${String(++ctx.sectionCounter).padStart(2, '0')} ${label.en}`
    : label.en;

  if (kicker) {
    const kText = sanitizeLatinForWinAnsi(kicker.toUpperCase());
    const kw = fonts.sansBold.widthOfTextAtSize(kText, 7);
    ctx.page.drawText(kText, {
      x: rightEdge - kw,
      y: ctx.cursorY - 10,
      size: 7,
      font: fonts.sansBold,
      color: palette.slate,
    });
  }

  if (label.secondary) {
    const kickerReserve = kicker ? 120 : 0;
    const availW = ctx.contentWidth - kickerReserve;
    const leftW = availW * 0.5;
    const rightX = ctx.margin + leftW + 8;
    const rightW = availW - leftW - 8;
    const leftLines = wrapTextMeasured(headingTitle, leftW, 12, 'sansBold', fonts);
    const rightLines = wrapTextMeasured(label.secondary, rightW, 9.5, 'sans', fonts);
    let ly = ctx.cursorY;
    for (const line of leftLines) {
      drawMixedText(ctx.page, line, ctx.margin, ly, 12, 'sansBold', fonts, palette.black);
      ly -= 15;
    }
    let ry = ctx.cursorY - 1;
    for (const line of rightLines) {
      drawMixedText(ctx.page, line, rightX, ry, 9.5, 'sans', fonts, palette.slate);
      ry -= 13.5;
    }
    ctx.cursorY = Math.min(ly, ry) - 2;
  } else {
    drawMixedText(
      ctx.page,
      headingTitle,
      ctx.margin,
      ctx.cursorY,
      12,
      'sansBold',
      fonts,
      palette.black,
    );
    ctx.cursorY -= 16;
  }

  ctx.page.drawLine({
    start: { x: ctx.margin, y: ctx.cursorY },
    end: { x: rightEdge, y: ctx.cursorY },
    thickness: 0.65,
    color: palette.ruleHair,
  });
  ctx.cursorY -= 8;
}

function drawBulletList(ctx: PdfRenderContext, items: readonly string[], fallback: string): void {
  if (items.length === 0) {
    drawParagraph(ctx, fallback, {
      style: 'sansItalic',
      color: ctx.palette.ash,
      x: ctx.margin + 4,
      maxWidth: ctx.contentWidth - 4,
      spaceAfter: 3,
    });
    return;
  }
  for (const item of items) {
    ensureSpace(ctx, 14);
    ctx.page.drawRectangle({
      x: ctx.margin + 4,
      y: ctx.cursorY - 6.4,
      width: 2.8,
      height: 2.8,
      color: ctx.palette.black,
    });
    drawParagraph(ctx, item, {
      x: ctx.margin + 13,
      maxWidth: ctx.contentWidth - 13,
      size: 9.1,
      spaceAfter: 2.5,
    });
  }
}

/**
 * Human-friendly monochrome Scope-Health Card with oversized tabular numerals,
 * thin stacked bar, and plain-English readiness pill.
 */
function drawScopeHealthCard(ctx: PdfRenderContext, brief: ComposedBriefDocument): void {
  const counts = computeScopeHealthCounts(brief.checklist, brief.readiness);
  const total = Math.max(1, counts.confirmed + counts.unclear + counts.missing);
  const cardH = 64;
  ensureSpace(ctx, cardH + 12);

  const { palette, fonts } = ctx;
  const bottom = ctx.cursorY - cardH;

  ctx.page.drawRectangle({
    x: ctx.margin,
    y: bottom,
    width: ctx.contentWidth,
    height: cardH,
    color: palette.washFog,
    borderColor: palette.ruleHair,
    borderWidth: 0.65,
  });
  // Left architectural rail
  ctx.page.drawRectangle({
    x: ctx.margin,
    y: bottom,
    width: 2.5,
    height: cardH,
    color: palette.black,
  });

  const metricX0 = ctx.margin + 14;
  const colW = 104;
  const drawMetric = (idx: number, count: number, label: string, sublabel: string) => {
    const x = metricX0 + idx * colW;
    const numStr = String(count).padStart(2, '0');
    drawMixedText(ctx.page, numStr, x, ctx.cursorY - 10, 17, 'sansBold', fonts, palette.black);
    drawMixedText(ctx.page, label, x + 28, ctx.cursorY - 12, 7.6, 'sansBold', fonts, palette.body);
    drawMixedText(ctx.page, sublabel, x + 28, ctx.cursorY - 22, 6.2, 'mono', fonts, palette.ash);
  };

  drawMetric(0, counts.confirmed, 'Confirmed', `Confirmed: ${String(counts.confirmed)}`);
  drawMetric(1, counts.unclear, 'Unclear', `Unclear: ${String(counts.unclear)}`);
  drawMetric(2, counts.missing, 'Missing', `Missing: ${String(counts.missing)}`);

  // Plain-English Readiness Pill (right-aligned)
  const readinessText = humanizeReadiness(counts.readiness);
  const pillW = Math.min(168, measureMixedWidth(readinessText, 7.4, 'monoBold', fonts) + 18);
  const pillH = 20;
  const pillX = ctx.pageWidth - ctx.margin - pillW - 12;
  const pillY = ctx.cursorY - 30;
  ctx.page.drawRectangle({
    x: pillX,
    y: pillY,
    width: pillW,
    height: pillH,
    color: palette.white,
    borderColor: palette.ruleDark,
    borderWidth: 0.8,
  });
  const textW = measureMixedWidth(readinessText, 7.4, 'monoBold', fonts);
  drawMixedText(
    ctx.page,
    readinessText,
    pillX + (pillW - textW) / 2,
    pillY + 13.5,
    7.4,
    'monoBold',
    fonts,
    palette.black,
  );

  // Subtle summary legend + proportional monochrome bar
  const barX = metricX0;
  const barW = ctx.contentWidth - 26;
  const barY = bottom + 10;
  const barH = 5.5;
  const confirmedW = (counts.confirmed / total) * barW;
  const unclearW = (counts.unclear / total) * barW;
  const missingW = Math.max(0, barW - confirmedW - unclearW);

  ctx.page.drawRectangle({
    x: barX,
    y: barY,
    width: barW,
    height: barH,
    color: ctx.rgb(0.88, 0.88, 0.88),
  });
  if (confirmedW > 0) {
    ctx.page.drawRectangle({
      x: barX,
      y: barY,
      width: confirmedW,
      height: barH,
      color: palette.black,
    });
  }
  if (unclearW > 0) {
    ctx.page.drawRectangle({
      x: barX + confirmedW,
      y: barY,
      width: unclearW,
      height: barH,
      color: ctx.rgb(0.55, 0.55, 0.55),
    });
  }
  if (missingW > 0) {
    ctx.page.drawRectangle({
      x: barX + confirmedW + unclearW,
      y: barY,
      width: missingW,
      height: barH,
      color: ctx.rgb(0.86, 0.86, 0.86),
      borderColor: palette.ruleHair,
      borderWidth: 0.4,
    });
  }

  ctx.cursorY = bottom - 8;
}

/**
 * Brand Kit v2 bordered table renderer: #EEF3F5 header fill, crisp #D9DEDF outer + inner
 * grid borders, repeating header rows across page breaks, and right-alignment support.
 */
function drawEditorialTable(
  ctx: PdfRenderContext,
  headers: readonly string[],
  colWidths: readonly number[],
  rows: ReadonlyArray<
    ReadonlyArray<{ text: string; subtext?: string; style?: LatinStyle; align?: 'left' | 'right' }>
  >,
): void {
  const { palette, fonts } = ctx;
  const padX = 7;
  const padY = 6;
  const rightEdge = ctx.pageWidth - ctx.marginRight;

  const drawVerticalGridLines = (topY: number, bottomY: number) => {
    let vx = ctx.margin;
    for (let i = 0; i < colWidths.length - 1; i += 1) {
      vx += colWidths[i] ?? 0;
      ctx.page.drawLine({
        start: { x: vx, y: topY },
        end: { x: vx, y: bottomY },
        thickness: 0.5,
        color: palette.ruleHair,
      });
    }
  };

  const drawHeaderRow = () => {
    const headerH = 22;
    ensureSpace(ctx, headerH + 22);
    const topY = ctx.cursorY;
    const bottom = topY - headerH;
    ctx.page.drawRectangle({
      x: ctx.margin,
      y: bottom,
      width: ctx.contentWidth,
      height: headerH,
      color: palette.tableHeader,
      borderColor: palette.ruleHair,
      borderWidth: 0.6,
    });
    drawVerticalGridLines(topY, bottom);
    let cx = ctx.margin;
    headers.forEach((h, i) => {
      const cw = colWidths[i] ?? 100;
      drawMixedText(
        ctx.page,
        h.toUpperCase(),
        cx + padX,
        topY - 7.5,
        7,
        'sansBold',
        fonts,
        palette.slate,
      );
      cx += cw;
    });
    ctx.cursorY = bottom;
  };

  drawHeaderRow();

  rows.forEach((cells) => {
    const wrappedCells = cells.map((cell, i) => {
      const cw = (colWidths[i] ?? 100) - padX * 2;
      const mainLines = wrapTextMeasured(cell.text, cw, 8.6, cell.style ?? 'sans', fonts);
      const subLines = cell.subtext ? wrapTextMeasured(cell.subtext, cw, 7.6, 'sans', fonts) : [];
      return { cell, mainLines, subLines };
    });
    const maxHeight = Math.max(
      14,
      ...wrappedCells.map(
        (wc) =>
          wc.mainLines.length * 11.4 + (wc.subLines.length > 0 ? wc.subLines.length * 10 + 2 : 0),
      ),
    );
    const rowH = maxHeight + padY * 2;

    if (ctx.cursorY - rowH < ctx.bottomMargin) {
      addPageToContext(ctx, false);
      drawHeaderRow();
    }

    const topY = ctx.cursorY;
    const bottom = topY - rowH;
    ctx.page.drawRectangle({
      x: ctx.margin,
      y: bottom,
      width: ctx.contentWidth,
      height: rowH,
      color: palette.white,
      borderColor: palette.ruleHair,
      borderWidth: 0.5,
    });
    drawVerticalGridLines(topY, bottom);

    let cx = ctx.margin;
    wrappedCells.forEach((wc, i) => {
      const cw = colWidths[i] ?? 100;
      let ty = topY - padY;
      for (const line of wc.mainLines) {
        const w = measureMixedWidth(line, 8.6, wc.cell.style ?? 'sans', fonts);
        const tx = wc.cell.align === 'right' ? cx + cw - padX - w : cx + padX;
        drawMixedText(ctx.page, line, tx, ty, 8.6, wc.cell.style ?? 'sans', fonts, palette.body);
        ty -= 11.4;
      }
      if (wc.subLines.length > 0) {
        ty -= 1.5;
        for (const sub of wc.subLines) {
          drawMixedText(ctx.page, sub, cx + padX, ty, 7.6, 'sans', fonts, palette.ash);
          ty -= 10;
        }
      }
      cx += cw;
    });

    ctx.page.drawLine({
      start: { x: ctx.margin, y: bottom },
      end: { x: rightEdge, y: bottom },
      thickness: 0.5,
      color: palette.ruleHair,
    });
    ctx.cursorY = bottom;
  });

  ctx.cursorY -= 8;
}

/**
 * Draw a crisp 5-point vector star centered at (cx, cy) with outer radius r.
 */
function drawVectorStar(page: PDFPage, cx: number, cy: number, outerR: number, color: RGB): void {
  const innerR = outerR * 0.42;
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 10; i += 1) {
    // SVG path Y goes downward from (cx, cy), so -Math.PI / 2 points straight up.
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push({ x: Math.cos(angle) * r, y: Math.sin(angle) * r });
  }
  const path =
    pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ') +
    ' Z';
  page.drawSvgPath(path, { x: cx, y: cy, color });
}

/**
 * Draw a monospace uppercase string with explicit letter spacing, centered at cx.
 */
function drawTrackedCenteredText(
  page: PDFPage,
  text: string,
  cx: number,
  y: number,
  size: number,
  font: PDFFont,
  tracking: number,
  color: RGB,
  opacity = 1,
): number {
  const chars = Array.from(text);
  let totalW = 0;
  const widths = chars.map((ch) => font.widthOfTextAtSize(ch, size));
  for (let i = 0; i < widths.length; i += 1) {
    totalW += widths[i] ?? 0;
    if (i < widths.length - 1) totalW += tracking;
  }
  let x = cx - totalW / 2;
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i] ?? '';
    page.drawText(ch, { x, y, size, font, color, opacity });
    x += (widths[i] ?? 0) + tracking;
  }
  return totalW;
}

/**
 * Crisp native vector StampSeal (@f0rextasy design) — rotated circular stamp with
 * solid outer border, inner dashed ring, vector stars flanking subtext, bold tracked
 * center label, and footer word. Razor sharp at any zoom level.
 */
/**
 * Draws the official Briefora holographic verification seal centered at `(cx, cy)`
 * with exact aspect ratio preserved and a slight stamp tilt (`rotateDeg`, default `-8°`).
 */
function drawTiltedHolographicSeal(
  ctx: PdfRenderContext,
  cx: number,
  cy: number,
  drawW: number,
  rotateDeg = -8,
): void {
  const { page, assets, pushGraphicsState, popGraphicsState, concatTransformationMatrix } = ctx;
  if (!assets.holographicSeal) return;
  const drawH = drawW / BRAND_HOLO_SEAL_ASPECT_RATIO;
  const rad = (rotateDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(cos, sin, -sin, cos, cx, cy));
  page.drawImage(assets.holographicSeal, {
    x: -drawW / 2,
    y: -drawH / 2,
    width: drawW,
    height: drawH,
  });
  page.pushOperators(popGraphicsState());
}

/**
 * Fallback vector stamp rendered only when the holographic seal PNG asset is unavailable.
 */
function drawVerifiedSeal(
  ctx: PdfRenderContext,
  cx: number,
  cy: number,
  radius: number,
  options?: { text?: string; subtext?: string; footer?: string; rotateDeg?: number },
): void {
  const { page, palette, fonts, pushGraphicsState, popGraphicsState, concatTransformationMatrix } =
    ctx;
  const mainText = (options?.text ?? 'VERIFIED').toUpperCase();
  const subText = (options?.subtext ?? 'QUOTE').toUpperCase();
  const footerText = (options?.footer ?? 'LOCAL RECORD').toUpperCase();
  const rotateDeg = options?.rotateDeg ?? -8;
  const rad = (rotateDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const s = radius / 30;

  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(cos, sin, -sin, cos, cx, cy));

  // Outer crisp solid circle (mirrors StampSeal border-2 rounded-full)
  page.drawCircle({
    x: 0,
    y: 0,
    size: radius,
    borderColor: palette.black,
    borderWidth: 1.55 * s,
  });

  // Inner dashed circular ring (mirrors StampSeal border border-dashed rounded-full)
  page.drawCircle({
    x: 0,
    y: 0,
    size: radius * 0.86,
    borderColor: palette.black,
    borderWidth: 0.72 * s,
    borderDashArray: [2.7 * s, 2.1 * s],
  });

  // Top subtext flanked by two 5-point vector stars: ★ QUOTE ★
  const subSize = 4.35 * s;
  const subTrack = 0.65 * s;
  const subY = 9.2 * s;
  const subW = drawTrackedCenteredText(
    page,
    subText,
    0,
    subY,
    subSize,
    fonts.mono,
    subTrack,
    palette.black,
    0.85,
  );
  drawVectorStar(page, -subW / 2 - 4.5 * s, subY + 1.55 * s, 2.0 * s, palette.black);
  drawVectorStar(page, subW / 2 + 4.5 * s, subY + 1.55 * s, 2.0 * s, palette.black);

  // Bold tracked center word: VERIFIED
  drawTrackedCenteredText(
    page,
    mainText,
    0,
    -2.5 * s,
    6.75 * s,
    fonts.monoBold,
    1.15 * s,
    palette.black,
  );

  // Bottom footer word: LOCAL RECORD
  drawTrackedCenteredText(
    page,
    footerText,
    0,
    -11.5 * s,
    3.5 * s,
    fonts.mono,
    0.45 * s,
    palette.black,
    0.8,
  );

  page.pushOperators(popGraphicsState());
}

/**
 * Unresolved Risks & "Out of Scope / Not Included Unless Confirmed" table.
 */
function drawUnresolvedRisksBox(
  ctx: PdfRenderContext,
  brief: ComposedBriefDocument,
  labels: ReturnType<typeof getBilingualSectionLabels>,
): void {
  const risks = extractUnresolvedRisks(brief.checklist);
  drawSectionHeading(ctx, labels.unresolvedRisks, 10);

  if (risks.length === 0) {
    drawParagraph(
      ctx,
      'No unresolved Missing or Unclear items. Every listed scope slot has a verified quote.',
      {
        style: 'sansItalic',
        color: ctx.palette.slate,
        spaceAfter: 4,
      },
    );
    return;
  }

  const col1 = ctx.contentWidth * 0.36;
  const col2 = ctx.contentWidth * 0.2;
  const col3 = ctx.contentWidth - col1 - col2;

  drawEditorialTable(
    ctx,
    ['Item', 'Status', 'Disposition'],
    [col1, col2, col3],
    risks.map((risk) => [
      {
        text: risk.label,
        ...(risk.quote ? { subtext: `"${risk.quote}"` } : {}),
        style: 'sansBold',
      },
      {
        text:
          risk.status === 'unclear' ? labels.statusUnclear.combined : labels.statusMissing.combined,
        style: 'mono',
      },
      { text: labels.outOfScopeDisposition.combined },
    ]),
  );
}

/**
 * Framed QR Verification Strip: Offline Record Check (zero PII) and/or Client Answer Link (#q=).
 */
async function drawQrVerificationStrip(
  ctx: PdfRenderContext,
  config: {
    audit?: { projectLabel: string; chainHead: string; state?: string; amount?: number | string };
    clientLinkUrl?: string;
  },
): Promise<void> {
  const hasAudit = Boolean(config.audit?.chainHead);
  const hasLink = Boolean(config.clientLinkUrl);
  if (!hasAudit && !hasLink) return;

  const [auditQrBytes, linkQrBytes] = await Promise.all([
    config.audit
      ? generateQrPngBytes(buildOfflineAuditQrPayload(config.audit), 200)
      : Promise.resolve(null),
    config.clientLinkUrl ? generateQrPngBytes(config.clientLinkUrl, 200) : Promise.resolve(null),
  ]);

  const cardH = 82;
  ensureSpace(ctx, cardH + 10);
  const { palette, fonts } = ctx;
  const bottom = ctx.cursorY - cardH;

  ctx.page.drawRectangle({
    x: ctx.margin,
    y: bottom,
    width: ctx.contentWidth,
    height: cardH,
    color: palette.washAlt,
    borderColor: palette.ruleDark,
    borderWidth: 0.7,
  });

  const drawSlot = async (
    x: number,
    slotW: number,
    qrBytes: Uint8Array | null,
    title: string,
    bodyLines: string[],
  ) => {
    const qrSize = 62;
    if (qrBytes) {
      try {
        const qrImg = await ctx.pdfDoc.embedPng(qrBytes);
        ctx.page.drawRectangle({
          x: x + 9,
          y: bottom + 9,
          width: qrSize + 2,
          height: qrSize + 2,
          color: palette.white,
          borderColor: palette.ruleHair,
          borderWidth: 0.5,
        });
        ctx.page.drawImage(qrImg, {
          x: x + 10,
          y: bottom + 10,
          width: qrSize,
          height: qrSize,
        });
      } catch {
        // Keep explanatory text if QR image embed fails.
      }
    }
    const textX = x + qrSize + 20;
    const textW = slotW - (qrSize + 28);
    let ty = ctx.cursorY - 14;
    drawMixedText(ctx.page, title, textX, ty, 8.2, 'monoBold', fonts, palette.black);
    ty -= 13;
    for (const raw of bodyLines) {
      const wrapped = wrapTextMeasured(raw, textW, 7.2, 'sans', fonts);
      for (const line of wrapped.slice(0, 2)) {
        drawMixedText(ctx.page, line, textX, ty, 7.2, 'sans', fonts, palette.slate);
        ty -= 10;
      }
    }
  };

  if (hasAudit && hasLink && config.audit) {
    const halfW = ctx.contentWidth / 2;
    await drawSlot(ctx.margin, halfW, auditQrBytes, 'Offline Audit-Chain Verification', [
      `Fingerprint: ${shortHashFingerprint(config.audit.chainHead)}`,
      'Scan to confirm this record offline. Contains no personal data.',
    ]);
    ctx.page.drawLine({
      start: { x: ctx.margin + halfW, y: bottom + 10 },
      end: { x: ctx.margin + halfW, y: ctx.cursorY - 10 },
      thickness: 0.5,
      color: palette.ruleHair,
    });
    await drawSlot(ctx.margin + halfW, halfW, linkQrBytes, 'Client Answer Form (#q=)', [
      'Scan on a phone to reply to open questions.',
      'No login or server storage required.',
    ]);
  } else if (hasAudit && config.audit) {
    await drawSlot(ctx.margin, ctx.contentWidth, auditQrBytes, 'Offline Audit-Chain Verification', [
      `Fingerprint: ${shortHashFingerprint(config.audit.chainHead)}  (Chain head: ${config.audit.chainHead})`,
      "Scan to confirm this record's fingerprint offline — contains no personal data.",
    ]);
  } else if (hasLink) {
    await drawSlot(ctx.margin, ctx.contentWidth, linkQrBytes, 'Client Answer Form (#q=)', [
      'Scan on a phone to review open questions and generate a reply code.',
      'Works completely offline with zero server storage or login.',
    ]);
  }

  ctx.cursorY = bottom - 12;
}

/**
 * Modern side-by-side E-Signature & Confirmation Card with optional typed handwriting
 * (`NothingYouCouldDo`), drawn PNG signature, and native vector Briefora Verified Seal.
 */
function drawSignOffAndSignatureCard(
  ctx: PdfRenderContext,
  options: ExportDocumentOptions,
  clientFallback: string,
  labels: ReturnType<typeof getBilingualSectionLabels>,
  showSealOnlyIfDisabled = false,
): void {
  const showSeal = options.includeVerifiedSeal !== false;
  if (!options.includeSignOff && !showSealOnlyIfDisabled) return;

  const { palette, fonts, assets } = ctx;
  drawSectionHeading(ctx, labels.signOff, 12);

  const versionText =
    options.snapshotVersion !== undefined ? `v${String(options.snapshotVersion)}` : 'Draft';
  const revisionText = options.revisionLimit?.trim() || 'As confirmed above';
  const exclusionsText =
    options.exclusions && options.exclusions.length > 0
      ? options.exclusions.join('; ')
      : 'All Missing / Unclear items listed above unless confirmed in writing.';

  const exclusionLines = wrapTextMeasured(
    `Exclusions: ${exclusionsText}`,
    ctx.contentWidth - 28,
    7.8,
    'sans',
    fonts,
  );
  const termsH = 26 + exclusionLines.length * 10.5;
  const sigAreaH = 104;
  const cardH = termsH + sigAreaH;

  ensureSpace(ctx, cardH + 10);

  const topY = ctx.cursorY;
  const bottomY = topY - cardH;

  ctx.page.drawRectangle({
    x: ctx.margin,
    y: bottomY,
    width: ctx.contentWidth,
    height: cardH,
    color: palette.white,
    borderColor: palette.ruleDark,
    borderWidth: 0.85,
  });

  // Terms strip at top of card
  ctx.page.drawRectangle({
    x: ctx.margin,
    y: topY - termsH,
    width: ctx.contentWidth,
    height: termsH,
    color: palette.washFog,
  });
  ctx.page.drawLine({
    start: { x: ctx.margin, y: topY - termsH },
    end: { x: ctx.pageWidth - ctx.margin, y: topY - termsH },
    thickness: 0.6,
    color: palette.ruleHair,
  });

  let ty = topY - 9;
  drawMixedText(
    ctx.page,
    `Approved Scope Version: ${versionText}   ·   Revision Limit: ${revisionText}`,
    ctx.margin + 14,
    ty,
    8.1,
    'monoBold',
    fonts,
    palette.black,
  );
  ty -= 12.5;
  for (const line of exclusionLines) {
    drawMixedText(ctx.page, line, ctx.margin + 14, ty, 7.8, 'sans', fonts, palette.slate);
    ty -= 10.5;
  }

  // Signature columns below terms strip
  const sigTop = topY - termsH;
  const sealColW = showSeal ? 124 : 0;
  const partyColW = (ctx.contentWidth - sealColW) / 2;

  const leftX = ctx.margin + 14;
  const leftW = partyColW - 22;
  const rightX = ctx.margin + partyColW + sealColW + 10;
  const rightW = partyColW - 22;
  const baselineY = bottomY + 28;

  // Left: Freelancer / Prepared By
  const freelancerLabel =
    options.freelancerName?.trim() ||
    (options.coBranding?.enabled ? options.coBranding.studioName.trim() : '') ||
    'Freelancer';
  drawMixedText(
    ctx.page,
    'FREELANCER / PREPARED BY',
    leftX,
    sigTop - 11,
    6.6,
    'monoBold',
    fonts,
    palette.ash,
  );
  drawMixedText(
    ctx.page,
    wrapTextMeasured(freelancerLabel, leftW, 9, 'sansBold', fonts)[0] ?? freelancerLabel,
    leftX,
    sigTop - 22,
    9,
    'sansBold',
    fonts,
    palette.black,
  );

  // Render typed handwriting signature OR drawn PNG signature OR clean ink line
  if (options.signatureMode === 'typed' && options.typedSignature?.trim()) {
    const sigText = options.typedSignature.trim();
    let sigSize = 18;
    while (sigSize > 11 && measureMixedWidth(sigText, sigSize, 'signature', fonts) > leftW) {
      sigSize -= 1;
    }
    drawMixedText(
      ctx.page,
      sigText,
      leftX + 2,
      baselineY + sigSize + 3,
      sigSize,
      'signature',
      fonts,
      palette.black,
    );
  } else if (options.signatureMode === 'drawn' && assets.signatureImage) {
    const maxH = 34;
    const drawW = Math.min(leftW - 8, maxH * assets.signatureImageAspect);
    const drawH = drawW / assets.signatureImageAspect;
    ctx.page.drawImage(assets.signatureImage, {
      x: leftX + 2,
      y: baselineY + 3,
      width: drawW,
      height: drawH,
    });
  }

  ctx.page.drawLine({
    start: { x: leftX, y: baselineY },
    end: { x: leftX + leftW, y: baselineY },
    thickness: 0.7,
    color: palette.ruleDark,
  });
  drawMixedText(
    ctx.page,
    `Date: ${ctx.generatedLabel}`,
    leftX,
    baselineY - 6,
    6.8,
    'mono',
    fonts,
    palette.ash,
  );

  // Center: Slightly tilted official Briefora holographic verification seal
  if (showSeal) {
    const sealCx = ctx.margin + partyColW + sealColW / 2;
    const sealCy = bottomY + 60;
    if (assets.holographicSeal) {
      drawTiltedHolographicSeal(ctx, sealCx, sealCy, 66, -8);
    } else {
      drawVerifiedSeal(ctx, sealCx, sealCy, 28.5, {
        text: 'VERIFIED',
        subtext: 'QUOTE',
        footer: 'LOCAL RECORD',
        rotateDeg: -8,
      });
    }
    const cap1 = 'VERIFIED · Quote-backed local record;';
    const cap2 = 'not a legal notarization.';
    const cap1W = fonts.sans.widthOfTextAtSize(cap1, 5.7);
    const cap2W = fonts.sans.widthOfTextAtSize(cap2, 5.7);
    ctx.page.drawText(cap1, {
      x: sealCx - cap1W / 2,
      y: bottomY + 13,
      size: 5.7,
      font: fonts.sans,
      color: palette.ash,
    });
    ctx.page.drawText(cap2, {
      x: sealCx - cap2W / 2,
      y: bottomY + 6.5,
      size: 5.7,
      font: fonts.sans,
      color: palette.ash,
    });
  }

  // Right: Client / Company
  const clientName = options.clientOrCompanyName?.trim() || clientFallback;
  drawMixedText(
    ctx.page,
    'CLIENT / COMPANY',
    rightX,
    sigTop - 11,
    6.6,
    'monoBold',
    fonts,
    palette.ash,
  );
  drawMixedText(
    ctx.page,
    wrapTextMeasured(clientName, rightW, 9, 'sansBold', fonts)[0] ?? clientName,
    rightX,
    sigTop - 22,
    9,
    'sansBold',
    fonts,
    palette.black,
  );
  ctx.page.drawLine({
    start: { x: rightX, y: baselineY },
    end: { x: rightX + rightW, y: baselineY },
    thickness: 0.7,
    color: palette.ruleDark,
  });
  drawMixedText(
    ctx.page,
    'Signature  ·  Date: ______________',
    rightX,
    baselineY - 6,
    6.8,
    'mono',
    fonts,
    palette.ash,
  );

  ctx.cursorY = bottomY - 12;
}

/**
 * Quote-Provenance Appendix rendered cleanly on its own trailing page.
 */
function drawProvenanceAppendix(
  ctx: PdfRenderContext,
  entries: readonly ProvenanceEntry[],
  labels: ReturnType<typeof getBilingualSectionLabels>,
): void {
  addPageToContext(ctx, false);
  drawSectionHeading(ctx, labels.provenance, 0, false);
  drawParagraph(
    ctx,
    'Every Confirmed claim below is paired with its exact source quote and original capture metadata.',
    { size: 8.6, color: ctx.palette.slate, spaceAfter: 8 },
  );

  if (entries.length === 0) {
    drawParagraph(ctx, 'No confirmed quote-provenance entries recorded.', {
      style: 'sansItalic',
      color: ctx.palette.ash,
    });
    return;
  }

  const col1 = ctx.contentWidth * 0.28;
  const col2 = ctx.contentWidth * 0.44;
  const col3 = ctx.contentWidth - col1 - col2;

  drawEditorialTable(
    ctx,
    ['Confirmed Claim', 'Verbatim Source Quote', 'Source Details'],
    [col1, col2, col3],
    entries.map((entry, idx) => {
      const meta: string[] = [];
      if (entry.spanStart != null && entry.spanEnd != null) {
        meta.push(`Span: ${String(entry.spanStart)}-${String(entry.spanEnd)}`);
      }
      if (entry.channel) meta.push(`Channel: ${entry.channel}`);
      if (entry.sender) meta.push(`Sender: ${entry.sender}`);
      if (entry.timestamp) meta.push(`At: ${formatReportDateTime(entry.timestamp)}`);
      return [
        { text: `${String(idx + 1)}. ${entry.point}`, style: 'sansBold' },
        { text: `"${entry.quote}"`, style: 'sansItalic' },
        { text: meta.join('\n') || 'Verified on device', style: 'mono' },
      ];
    }),
  );
}

function drawInternalAuditSection(ctx: PdfRenderContext, options: ExportDocumentOptions): void {
  if (options.audienceMode !== 'internal_audit') return;
  const dropped = options.droppedClaims ?? [];
  const confidence = options.confidenceEntries ?? [];
  if (dropped.length === 0 && confidence.length === 0) return;

  drawSectionHeading(
    ctx,
    {
      en: 'Internal Audit Details (Hidden in Client-Safe Mode)',
      combined: 'Internal Audit Details (Hidden in Client-Safe Mode)',
    },
    10,
  );

  if (dropped.length > 0) {
    drawParagraph(ctx, 'Dropped / Downgraded Claims', {
      size: 8.8,
      style: 'monoBold',
      color: ctx.palette.slate,
      spaceAfter: 3,
    });
    drawEditorialTable(
      ctx,
      ['Claim', 'Previous Label', 'Reason'],
      [ctx.contentWidth * 0.34, ctx.contentWidth * 0.2, ctx.contentWidth * 0.46],
      dropped.map((d) => [
        { text: d.point, ...(d.quote ? { subtext: `"${d.quote}"` } : {}), style: 'sansBold' },
        { text: d.originalLabel ?? '—', style: 'mono' },
        { text: d.reason },
      ]),
    );
  }

  if (confidence.length > 0) {
    drawParagraph(ctx, 'Confidence Scores (uncalibrated until WP-6)', {
      size: 8.8,
      style: 'monoBold',
      color: ctx.palette.slate,
      spaceAfter: 3,
    });
    drawEditorialTable(
      ctx,
      ['Point', 'Score', 'Calibration Note'],
      [ctx.contentWidth * 0.44, ctx.contentWidth * 0.16, ctx.contentWidth * 0.4],
      confidence.map((c) => [
        { text: c.point, style: 'sansBold' },
        { text: c.score.toFixed(2), style: 'monoBold', align: 'right' },
        { text: c.note ?? 'uncalibrated until WP-6', style: 'sans' },
      ]),
    );
  }
}

function collectBriefUserTexts(
  brief: ComposedBriefDocument,
  options: ExportDocumentOptions,
  provenance: readonly ProvenanceEntry[],
): string[] {
  return [
    brief.projectTitle,
    brief.clientLabel,
    ...brief.scopeConfirmed,
    ...brief.paymentConfirmed,
    brief.timeline,
    ...brief.clientResponsibilities,
    brief.styleNotes,
    ...brief.otherNotes,
    ...brief.checklist.map((c) => `${c.label} ${c.quote ?? ''}`),
    ...brief.questions.map((q) => q.question),
    ...provenance.map((p) => `${p.point} ${p.quote} ${p.sender ?? ''} ${p.channel ?? ''}`),
    ...(options.exclusions ?? []),
    options.revisionLimit ?? '',
    options.validityNote ?? '',
    ...(options.paymentMilestones ?? []).map((m) => `${m.label} ${m.trigger ?? ''}`),
    ...(options.droppedClaims ?? []).map((d) => `${d.point} ${d.reason} ${d.quote ?? ''}`),
    ...(options.confidenceEntries ?? []).map((c) => `${c.point} ${c.note ?? ''}`),
    options.freelancerName ?? '',
    options.clientOrCompanyName ?? '',
  ];
}

function collectBriefCorpus(
  brief: ComposedBriefDocument,
  options: ExportDocumentOptions,
  labels: ReturnType<typeof getBilingualSectionLabels>,
  provenance: readonly ProvenanceEntry[],
): string {
  const parts: string[] = [
    ...collectBriefUserTexts(brief, options, provenance),
    ...(Object.values(labels) as BilingualLabelPair[]).map((l) => l.combined),
  ];
  return parts.join('\n');
}

async function renderBriefPdf(
  rawBrief: ComposedBriefDocument,
  rawOptions?: Partial<ExportDocumentOptions>,
  fontHooks?: PdfFontLoaderHooks,
): Promise<Uint8Array> {
  const normalized = normalizeExportOptions(rawOptions);
  const brief = applyPreFlightMaskToBrief(rawBrief, Boolean(normalized.preFlightMaskPii));
  const options = applyPreFlightMaskToOptions(normalized, Boolean(normalized.preFlightMaskPii));
  const provenance = resolveProvenanceEntries(brief, options);
  const effectiveBilingualLang = resolveEffectiveBilingualLang(
    options.bilingualLang,
    collectBriefUserTexts(brief, options, provenance),
  );
  const labels = getBilingualSectionLabels(effectiveBilingualLang);
  const watermarkLabel = options.approvalStatus
    ? formatApprovalWatermark(options.approvalStatus)
    : undefined;
  const docTypeTag = options.proposalMode ? 'PROPOSAL / QUOTATION' : 'PROJECT BRIEF';
  const audienceLabel =
    options.audienceMode === 'internal_audit' ? 'Internal Audit' : 'Client-Safe';
  const isVerifiedRecord =
    brief.checklist.some((item) => item.status === 'confirmed' && Boolean(item.quote?.trim())) ||
    brief.scopeConfirmed.length > 0;

  const ctx = await createPdfContext(
    collectBriefCorpus(brief, options, labels, provenance),
    options,
    docTypeTag,
    brief.projectTitle,
    watermarkLabel,
    options.generatedAtIso,
    fontHooks,
    {
      isProjectBrief: !options.proposalMode,
      isVerifiedRecord,
    },
  );

  const coBrandStudio =
    options.coBranding?.enabled && options.coBranding.studioName.trim().length > 0
      ? options.coBranding.studioName.trim()
      : undefined;
  const titleLabel = options.proposalMode ? labels.proposalTitle : labels.briefTitle;
  const preparedFor = options.clientOrCompanyName?.trim() || brief.clientLabel || 'To be confirmed';
  const preparedBy = options.freelancerName?.trim() || coBrandStudio || 'To be confirmed';
  const snapshotText =
    options.snapshotVersion !== undefined
      ? `Snapshot v${String(options.snapshotVersion)} · ${audienceLabel}`
      : `Draft · ${audienceLabel}`;
  const health = computeScopeHealthCounts(brief.checklist, brief.readiness);

  if (options.proposalMode) {
    const proposalRef =
      options.snapshotVersion !== undefined
        ? `PROP-v${String(options.snapshotVersion)} (Snapshot v${String(options.snapshotVersion)})`
        : 'Draft (unversioned)';
    const validUntil = options.validityNote?.trim() || 'To be confirmed';

    drawEditorialMasthead(ctx, options, {
      eyebrow: `PROPOSAL / QUOTATION / ${audienceLabel.toUpperCase()} RECORD`,
      title: `${titleLabel.en}: ${brief.projectTitle}`,
      subtitle: titleLabel.secondary
        ? `${titleLabel.secondary} — A client-facing offer with a clear scope, price, schedule and acceptance record.`
        : 'A client-facing offer with a clear scope, price, schedule and acceptance record.',
      metaRows: [
        [
          { label: 'Project', value: brief.projectTitle || 'To be confirmed' },
          { label: 'Prepared For', value: preparedFor },
        ],
        [
          { label: 'Proposal Reference', value: proposalRef },
          { label: 'Prepared By', value: preparedBy },
        ],
        [
          { label: 'Issue Date', value: ctx.generatedLabel },
          { label: 'Valid Until', value: validUntil },
        ],
      ],
    });

    drawScopeHealthCard(ctx, brief);

    const risks = extractUnresolvedRisks(brief.checklist);
    const proposal = deriveProposalSummary({
      scopeConfirmed: brief.scopeConfirmed,
      unresolvedItems: risks.map((r) => r.label),
      paymentConfirmed: brief.paymentConfirmed,
      ...(options.quoteAmount !== undefined ? { totalConfirmedAmount: options.quoteAmount } : {}),
      ...(options.currency !== undefined ? { currency: options.currency } : {}),
      ...(options.validityNote !== undefined ? { validityNote: options.validityNote } : {}),
    });

    // 01 Executive summary
    drawSectionHeading(
      ctx,
      { en: 'Executive summary', combined: 'Executive summary' },
      6,
      true,
      'WHAT IS BEING PROPOSED',
    );
    drawParagraph(
      ctx,
      proposal.fixedScope.length > 0
        ? `Proposal prepared for ${preparedFor} covering ${String(proposal.fixedScope.length)} confirmed scope item(s) for ${brief.projectTitle}. Unconfirmed items remain excluded until agreed in writing.`
        : 'Scope summary pending client confirmation. To be confirmed.',
      { size: 9, spaceAfter: 4 },
    );

    // 02 Scope of work
    drawSectionHeading(
      ctx,
      { en: 'Scope of work', combined: 'Scope of work' },
      8,
      true,
      'INCLUDED SERVICES',
    );
    const scopeRows =
      proposal.fixedScope.length > 0
        ? proposal.fixedScope.map((item, idx) => [
            { text: `Item ${String(idx + 1).padStart(2, '0')}`, style: 'sansBold' as const },
            { text: item },
            { text: 'Confirmed deliverable', style: 'sans' as const },
          ])
        : [
            [
              { text: 'Scope', style: 'sansBold' as const },
              { text: 'To be confirmed' },
              { text: 'Pending verified quote' },
            ],
          ];
    drawEditorialTable(
      ctx,
      ['Phase', 'Work included', 'Acceptance / output'],
      [ctx.contentWidth * 0.18, ctx.contentWidth * 0.56, ctx.contentWidth * 0.26],
      scopeRows,
    );

    // 03 Deliverables
    drawSectionHeading(
      ctx,
      { en: 'Deliverables', combined: 'Deliverables' },
      8,
      true,
      'WHAT THE CLIENT RECEIVES',
    );
    const delivRows =
      brief.checklist.length > 0
        ? brief.checklist.map((item) => [
            { text: item.label, style: 'sansBold' as const },
            { text: item.quote ? `"${item.quote}"` : 'To be confirmed' },
            {
              text:
                item.status === 'confirmed'
                  ? 'Confirmed'
                  : item.status === 'unclear'
                    ? 'Unclear'
                    : 'Missing',
              style: 'sansBold' as const,
            },
          ])
        : [
            [
              { text: 'Deliverables', style: 'sansBold' as const },
              { text: 'To be confirmed' },
              { text: 'Missing' },
            ],
          ];
    drawEditorialTable(
      ctx,
      ['Deliverable', 'Format / evidence', 'Status'],
      [ctx.contentWidth * 0.3, ctx.contentWidth * 0.52, ctx.contentWidth * 0.18],
      delivRows,
    );

    // 04 Commercial summary
    drawSectionHeading(
      ctx,
      { en: 'Commercial summary', combined: 'Commercial summary' },
      8,
      true,
      'CONFIRMED PRICING ONLY',
    );
    const commercialRows = [
      [
        { text: 'Professional fees' },
        {
          text:
            options.quoteAmount !== undefined
              ? `${options.currency ? `${options.currency} ` : ''}${String(options.quoteAmount)}`
              : proposal.paymentTerms.length > 0
                ? proposal.paymentTerms.join('; ')
                : 'To be confirmed',
          align: 'right' as const,
        },
      ],
      [
        { text: 'Additional costs' },
        {
          text:
            proposal.optionalAddOns.length > 0
              ? `${String(proposal.optionalAddOns.length)} unconfirmed optional item(s) — excluded`
              : 'None confirmed',
          align: 'right' as const,
        },
      ],
      [{ text: 'Taxes' }, { text: 'To be confirmed', align: 'right' as const }],
      [
        { text: 'TOTAL QUOTED', style: 'sansBold' as const },
        { text: proposal.totalLabel, style: 'sansBold' as const, align: 'right' as const },
      ],
    ];
    drawEditorialTable(
      ctx,
      ['Item', 'Amount'],
      [ctx.contentWidth * 0.58, ctx.contentWidth * 0.42],
      commercialRows,
    );

    // 05 Payment schedule
    drawSectionHeading(ctx, labels.payment, 8, true, 'MILESTONES AND TRIGGERS');
    const scheduleRows =
      options.paymentMilestones && options.paymentMilestones.length > 0
        ? options.paymentMilestones.map((m) => {
            const cur = m.currency ?? options.currency ?? '';
            return [
              { text: m.label, style: 'sansBold' as const },
              { text: m.trigger || 'To be confirmed' },
              {
                text:
                  m.amount !== undefined
                    ? cur
                      ? `${cur} ${String(m.amount)}`
                      : String(m.amount)
                    : 'To be confirmed',
                align: 'right' as const,
              },
            ];
          })
        : proposal.paymentTerms.length > 0
          ? proposal.paymentTerms.map((term, idx) => [
              { text: `Term ${String(idx + 1)}`, style: 'sansBold' as const },
              { text: term },
              { text: 'Confirmed', align: 'right' as const },
            ])
          : [
              [
                { text: 'Payment schedule', style: 'sansBold' as const },
                { text: 'To be confirmed' },
                { text: 'To be confirmed', align: 'right' as const },
              ],
            ];
    drawEditorialTable(
      ctx,
      ['Milestone', 'Due / trigger', 'Amount'],
      [ctx.contentWidth * 0.3, ctx.contentWidth * 0.44, ctx.contentWidth * 0.26],
      scheduleRows,
    );

    // 06 Timeline and dependencies
    drawSectionHeading(
      ctx,
      { en: 'Timeline and dependencies', combined: 'Timeline and dependencies' },
      8,
      true,
      'DATES AND CLIENT INPUTS',
    );
    drawParagraph(ctx, brief.timeline || labels.toBeConfirmed.combined, {
      size: 9,
      spaceAfter: 3,
    });
    if (brief.clientResponsibilities.length > 0) {
      drawBulletList(ctx, brief.clientResponsibilities, labels.toBeConfirmed.combined);
    }

    // 07 Exclusions and change control
    drawSectionHeading(
      ctx,
      { en: 'Exclusions and change control', combined: 'Exclusions and change control' },
      8,
      true,
      'BOUNDARIES',
    );
    const exclusionBullets = [
      ...(options.exclusions && options.exclusions.length > 0 ? options.exclusions : []),
      ...(proposal.optionalAddOns.length > 0
        ? [
            `Optional unconfirmed items excluded unless approved: ${proposal.optionalAddOns.join(', ')}`,
          ]
        : []),
      options.revisionLimit?.trim()
        ? `Revision limit: ${options.revisionLimit.trim()}`
        : 'Revision limit: To be confirmed.',
      'Any work outside the confirmed scope above requires a written change order before work begins.',
    ];
    drawBulletList(ctx, exclusionBullets, labels.toBeConfirmed.combined);

    if (options.includeRisksBox) {
      drawUnresolvedRisksBox(ctx, brief, labels);
    }

    // 08 Open questions (if any)
    if (brief.questions.length > 0) {
      drawSectionHeading(ctx, labels.questions, 8, true, 'RANKED BY IMPACT');
      drawEditorialTable(
        ctx,
        ['Priority', 'Question', 'Impact'],
        [ctx.contentWidth * 0.16, ctx.contentWidth * 0.62, ctx.contentWidth * 0.22],
        brief.questions.map((q, idx) => [
          {
            text: `${String(idx + 1).padStart(2, '0')} · ${q.impactsPriceOrDate ? 'High' : 'Medium'}`,
            style: 'sansBold' as const,
          },
          { text: q.question },
          { text: q.impactsPriceOrDate ? 'Price / timeline' : 'Scope detail' },
        ]),
      );
    }

    // Acceptance / sign-off
    if (!options.includeSignOff) {
      drawSectionHeading(
        ctx,
        { en: 'Acceptance', combined: 'Acceptance' },
        8,
        true,
        'CLIENT DECISION',
      );
      drawEditorialTable(
        ctx,
        ['Prepared by / freelancer', 'Client / company'],
        [ctx.contentWidth * 0.5, ctx.contentWidth * 0.5],
        [
          [
            {
              text: `${preparedBy}\nSignature: _________________________\nDate: ${ctx.generatedLabel}`,
            },
            {
              text: `${preparedFor}\nSignature: _________________________\nDate: _________________________`,
            },
          ],
        ],
      );
    }
  } else {
    drawEditorialMasthead(ctx, options, {
      eyebrow: `PROJECT BRIEF / ${audienceLabel.toUpperCase()} RECORD`,
      title: `${titleLabel.en}: ${brief.projectTitle}`,
      subtitle: titleLabel.secondary
        ? `${titleLabel.secondary} — A concise record of confirmed work, commercial terms and decisions still required.`
        : 'A concise record of confirmed work, commercial terms and decisions still required.',
      metaRows: [
        [
          { label: 'Project', value: brief.projectTitle || 'To be confirmed' },
          { label: 'Prepared For', value: preparedFor },
        ],
        [
          { label: 'Prepared By', value: preparedBy },
          { label: 'Generated', value: ctx.generatedLabel },
        ],
        [
          { label: 'Document Version', value: snapshotText },
          { label: 'Quote Readiness', value: humanizeReadiness(health.readiness) },
        ],
      ],
    });

    drawScopeHealthCard(ctx, brief);

    // 01 Confirmed scope
    drawSectionHeading(ctx, labels.confirmedScope, 6, true, 'VERIFIED POINTS ONLY');
    drawBulletList(ctx, brief.scopeConfirmed, labels.toBeConfirmed.combined);

    // 02 Confirmed payment
    drawSectionHeading(ctx, labels.payment, 8, true, 'CURRENCY AND SPLIT');
    drawBulletList(ctx, brief.paymentConfirmed, labels.toBeConfirmed.combined);

    // 03 Timeline
    drawSectionHeading(ctx, labels.timeline, 8, true, 'EXPLICIT DATES ONLY');
    drawParagraph(ctx, brief.timeline || labels.toBeConfirmed.combined, {
      size: 9,
      spaceAfter: 2,
    });

    // 04 Client responsibilities
    drawSectionHeading(ctx, labels.clientResponsibilities, 8, true, 'INPUTS OWED BY CLIENT');
    drawBulletList(ctx, brief.clientResponsibilities, labels.toBeConfirmed.combined);

    // 05 Style and references
    drawSectionHeading(ctx, labels.styleNotes, 8, true, 'CONFIRMED PREFERENCES');
    drawParagraph(ctx, brief.styleNotes || labels.toBeConfirmed.combined, {
      size: 9,
      spaceAfter: 2,
    });

    // 06 Other project notes
    drawSectionHeading(ctx, labels.otherTerms, 8, true, 'BOUNDARIES AND SIGN-OFF');
    drawBulletList(ctx, brief.otherNotes, labels.toBeConfirmed.combined);

    // 07 Deliverables checklist
    drawSectionHeading(
      ctx,
      { en: 'Deliverables checklist', combined: 'Deliverables checklist' },
      8,
      true,
      'STATUS BY DELIVERABLE',
    );
    const checklistRows =
      brief.checklist.length > 0
        ? brief.checklist.map((item) => [
            { text: item.label, style: 'sansBold' as const },
            {
              text:
                item.status === 'confirmed'
                  ? 'confirmed'
                  : item.status === 'unclear'
                    ? 'unclear'
                    : 'missing',
              style: 'sans' as const,
            },
            { text: item.quote ? `"${item.quote}"` : 'To be confirmed' },
          ])
        : [
            [
              { text: 'No checklist items recorded', style: 'sansItalic' as const },
              { text: 'missing' },
              { text: 'To be confirmed' },
            ],
          ];
    drawEditorialTable(
      ctx,
      ['Deliverable', 'Status', 'Evidence / note'],
      [ctx.contentWidth * 0.28, ctx.contentWidth * 0.17, ctx.contentWidth * 0.55],
      checklistRows,
    );

    // 08 Questions for the client
    drawSectionHeading(ctx, labels.questions, 8, true, 'RANKED BY IMPACT');
    if (brief.questions.length === 0) {
      drawParagraph(ctx, 'No open questions remaining.', {
        style: 'sansItalic',
        color: ctx.palette.ash,
      });
    } else {
      drawEditorialTable(
        ctx,
        ['Priority', 'Question', 'Impact'],
        [ctx.contentWidth * 0.16, ctx.contentWidth * 0.62, ctx.contentWidth * 0.22],
        brief.questions.map((q, idx) => [
          {
            text: `${String(idx + 1).padStart(2, '0')} · ${q.impactsPriceOrDate ? 'High' : 'Medium'}`,
            style: 'sansBold' as const,
          },
          { text: q.question },
          { text: q.impactsPriceOrDate ? 'Price / timeline / scope' : 'Scope detail' },
        ]),
      );
    }

    if (options.includeRisksBox) {
      drawUnresolvedRisksBox(ctx, brief, labels);
    }
  }

  drawInternalAuditSection(ctx, options);

  // Framed QR verification strip (Offline Record Check and/or Client Answer Link)
  const auditForStrip =
    options.includeQr && options.auditChainHead
      ? {
          projectLabel: brief.projectTitle,
          chainHead: options.auditChainHead,
          ...(options.approvalStatus ? { state: options.approvalStatus } : {}),
          ...(options.quoteAmount !== undefined ? { amount: options.quoteAmount } : {}),
        }
      : undefined;
  const linkForStrip = options.includeSignOff ? options.clientLinkUrl : undefined;
  if (auditForStrip || linkForStrip) {
    await drawQrVerificationStrip(ctx, {
      ...(auditForStrip ? { audit: auditForStrip } : {}),
      ...(linkForStrip ? { clientLinkUrl: linkForStrip } : {}),
    });
  }

  if (options.includeSignOff) {
    drawSignOffAndSignatureCard(ctx, options, brief.clientLabel, labels);
  }

  if (options.includeProvenance) {
    drawProvenanceAppendix(ctx, provenance, labels);
  }

  drawRunningChromeOnAllPages(ctx);
  return ctx.pdfDoc.save();
}

function sortEvidenceEventsChronological(
  events: EvidencePackDocument['events'],
): EvidencePackDocument['events'] {
  return [...events].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.timestampIso.localeCompare(b.timestampIso);
  });
}

async function renderEvidencePackPdf(
  rawPack: EvidencePackDocument,
  rawOptions?: Partial<ExportDocumentOptions>,
  fontHooks?: PdfFontLoaderHooks,
): Promise<Uint8Array> {
  const normalized = normalizeExportOptions(rawOptions);
  const pack = applyPreFlightMaskToEvidencePack(rawPack, Boolean(normalized.preFlightMaskPii));
  const options = applyPreFlightMaskToOptions(normalized, Boolean(normalized.preFlightMaskPii));
  const isInternalAudit = rawOptions === undefined || options.audienceMode === 'internal_audit';
  const watermarkLabel = options.approvalStatus
    ? formatApprovalWatermark(options.approvalStatus)
    : undefined;
  const sortedEvents = sortEvidenceEventsChronological(pack.events);
  const isVerifiedRecord = sortedEvents.length > 0 || Boolean(options.auditChainHead);

  const corpus = [
    pack.projectName,
    pack.clientLabel,
    ...sortedEvents.map((ev) => `${humanizeEventType(ev.type)} ${ev.summary} ${ev.quote ?? ''}`),
    ...(options.droppedClaims ?? []).map((d) => `${d.point} ${d.reason} ${d.quote ?? ''}`),
    ...(options.confidenceEntries ?? []).map((c) => `${c.point} ${c.note ?? ''}`),
  ].join('\n');

  const ctx = await createPdfContext(
    corpus,
    options,
    'EVIDENCE PACK',
    pack.projectName,
    watermarkLabel,
    options.generatedAtIso ?? pack.generatedAtIso,
    fontHooks,
    {
      isProjectBrief: false,
      isVerifiedRecord,
    },
  );

  const audienceLabel = isInternalAudit ? 'Internal Audit' : 'Client-Safe';
  const dateRangeText =
    pack.dateRange.fromIso || pack.dateRange.toIso
      ? `${pack.dateRange.fromIso ? formatReportDateTime(pack.dateRange.fromIso) : 'Project start'} - ${pack.dateRange.toIso ? formatReportDateTime(pack.dateRange.toIso) : 'Now'}`
      : 'All records';
  const currencyRateLabel = isInternalAudit
    ? `${pack.currency} · ${String(pack.hourlyRate)}/hr`
    : `${pack.currency} (Client-Safe)`;

  drawEditorialMasthead(ctx, options, {
    eyebrow: `EVIDENCE PACK / ${audienceLabel.toUpperCase()} RECORD`,
    title: 'Project evidence pack',
    subtitle:
      'A chronological, auditable summary of scope changes, recorded work and financial impact.',
    metaRows: [
      [
        { label: 'Project', value: pack.projectName || 'To be confirmed' },
        {
          label: 'Client',
          value: options.clientOrCompanyName?.trim() || pack.clientLabel || 'To be confirmed',
        },
      ],
      [
        { label: 'Currency / Rate', value: currencyRateLabel },
        { label: 'Generated', value: ctx.generatedLabel },
      ],
      [
        { label: 'Date Range', value: dateRangeText },
        {
          label: 'Record Set',
          value: `${String(sortedEvents.length)} event(s)${options.snapshotVersion !== undefined ? ` · Snapshot v${String(options.snapshotVersion)}` : ''}`,
        },
      ],
    ],
  });

  // 01 Financial totals
  drawSectionHeading(
    ctx,
    { en: 'Financial totals', combined: 'Financial totals' },
    4,
    true,
    'COMPUTED FROM RECORDED EVENTS',
  );
  const acceptedCount = sortedEvents.filter((ev) => ev.type === 'change_accepted').length;
  const rejectedCount = sortedEvents.filter((ev) => ev.type === 'change_rejected').length;
  drawEditorialTable(
    ctx,
    ['Measure', 'Value', 'Calculation basis'],
    [ctx.contentWidth * 0.36, ctx.contentWidth * 0.24, ctx.contentWidth * 0.4],
    [
      [
        { text: 'Accepted change order amount' },
        {
          text: `${pack.currency} ${String(pack.totals.acceptedChangeOrderAmount)}`,
          style: 'sansBold' as const,
          align: 'right' as const,
        },
        {
          text: `${String(acceptedCount)} accepted · ${String(rejectedCount)} rejected (deterministic)`,
        },
      ],
      [
        { text: 'Unpaid unplanned hours' },
        { text: `${String(pack.totals.unpaidUnplannedHours)} hr(s)`, align: 'right' as const },
        { text: 'Recorded unpaid hours' },
      ],
      [
        { text: 'Paid unplanned hours' },
        { text: `${String(pack.totals.paidUnplannedHours)} hr(s)`, align: 'right' as const },
        { text: 'Recorded paid hours' },
      ],
      [
        { text: 'Total unplanned hours', style: 'sansBold' as const },
        {
          text: `${String(pack.totals.totalUnplannedHours)} hr(s)`,
          style: 'sansBold' as const,
          align: 'right' as const,
        },
        { text: 'Paid + unpaid hours' },
      ],
    ],
  );

  // 02 Scope and change event log (chronological — oldest first)
  drawSectionHeading(
    ctx,
    { en: 'Scope and change event log', combined: 'Scope and change event log' },
    6,
    true,
    'CHRONOLOGICAL - OLDEST FIRST',
  );
  if (sortedEvents.length === 0) {
    drawParagraph(ctx, 'No events recorded in this date range.', {
      style: 'sansItalic',
      color: ctx.palette.ash,
      spaceAfter: 4,
    });
  } else {
    drawEditorialTable(
      ctx,
      ['Timestamp', 'Event', 'Summary / source quote'],
      [ctx.contentWidth * 0.23, ctx.contentWidth * 0.24, ctx.contentWidth * 0.53],
      sortedEvents.map((ev) => [
        { text: formatReportDateTime(ev.timestampIso), style: 'mono' as const },
        { text: humanizeEventType(ev.type), style: 'sansBold' as const },
        {
          text: ev.summary,
          ...(ev.quote ? { subtext: `Quote: "${ev.quote}"` } : {}),
        },
      ]),
    );
  }

  // 03 Commercial trace
  const pricedEvents = sortedEvents.filter(
    (ev) => ev.amount !== undefined || (isInternalAudit && ev.rateUsed !== undefined),
  );
  drawSectionHeading(
    ctx,
    { en: 'Commercial trace', combined: 'Commercial trace' },
    6,
    true,
    'RATE AND AMOUNT BY EVENT',
  );
  if (pricedEvents.length === 0) {
    drawParagraph(ctx, 'No commercially priced change events recorded in this date range.', {
      style: 'sansItalic',
      color: ctx.palette.ash,
      spaceAfter: 4,
    });
  } else {
    drawEditorialTable(
      ctx,
      ['Event reference', 'Rate used', 'Amount'],
      [ctx.contentWidth * 0.42, ctx.contentWidth * 0.28, ctx.contentWidth * 0.3],
      pricedEvents.map((ev) => [
        { text: `${ev.id} · ${humanizeEventType(ev.type)}`, style: 'mono' as const },
        {
          text:
            isInternalAudit && ev.rateUsed !== undefined
              ? `${pack.currency} ${String(ev.rateUsed)}/hr`
              : 'Client-safe (hidden)',
        },
        {
          text:
            ev.amount !== undefined ? `${pack.currency} ${String(ev.amount)}` : 'To be confirmed',
          style: 'mono' as const,
          align: 'right' as const,
        },
      ]),
    );
  }

  // 04 Evidence notes
  const missingQuoteCount = sortedEvents.filter((ev) => !ev.quote?.trim()).length;
  drawSectionHeading(
    ctx,
    { en: 'Evidence notes', combined: 'Evidence notes' },
    6,
    true,
    'PROVENANCE AND LIMITATIONS',
  );
  drawParagraph(
    ctx,
    `Date filter: ${dateRangeText}. ${String(sortedEvents.length)} recorded event(s) ordered oldest-first (${String(acceptedCount)} accepted, ${String(rejectedCount)} rejected, ${String(missingQuoteCount)} without attached quote). Missing quotes are not inferred or fabricated; unrecorded offline work does not appear in this pack.`,
    { size: 9, spaceAfter: 4 },
  );

  // 05 Verification
  drawSectionHeading(
    ctx,
    { en: 'Verification', combined: 'Verification' },
    6,
    true,
    'RECORD INTEGRITY',
  );
  if (options.auditChainHead) {
    drawParagraph(
      ctx,
      `Audit-chain head (SHA-256): ${options.auditChainHead} · Fingerprint: ${shortHashFingerprint(options.auditChainHead)}. Computed deterministically on this device.`,
      { size: 8.2, style: 'mono', color: ctx.palette.slate, spaceAfter: 4 },
    );
    if (rawOptions?.includeQr !== false) {
      await drawQrVerificationStrip(ctx, {
        audit: {
          projectLabel: pack.projectName,
          chainHead: options.auditChainHead,
          amount: pack.totals.acceptedChangeOrderAmount,
        },
      });
    }
  } else {
    drawParagraph(
      ctx,
      'No SHA-256 audit-chain head is attached to this export. The visual seal does not constitute standalone cryptographic proof.',
      { size: 8.6, style: 'sansItalic', color: ctx.palette.slate, spaceAfter: 4 },
    );
  }

  drawInternalAuditSection(ctx, options);

  if (options.includeSignOff) {
    const effectiveLang = resolveEffectiveBilingualLang(options.bilingualLang, [
      pack.projectName,
      pack.clientLabel,
      ...sortedEvents.map((ev) => `${ev.summary} ${ev.quote ?? ''}`),
      options.freelancerName,
      options.clientOrCompanyName,
    ]);
    drawSignOffAndSignatureCard(
      ctx,
      options,
      pack.clientLabel,
      getBilingualSectionLabels(effectiveLang),
    );
  }

  drawRunningChromeOnAllPages(ctx);
  return ctx.pdfDoc.save();
}

async function renderChangeOrderPdf(
  rawOrder: ChangeOrderDocument,
  rawOptions?: Partial<ExportDocumentOptions>,
  fontHooks?: PdfFontLoaderHooks,
): Promise<Uint8Array> {
  const normalized = normalizeExportOptions(rawOptions);
  const order = applyPreFlightMaskToChangeOrder(rawOrder, Boolean(normalized.preFlightMaskPii));
  const options = applyPreFlightMaskToOptions(normalized, Boolean(normalized.preFlightMaskPii));
  const isInternalAudit = options.audienceMode === 'internal_audit';
  const watermarkLabel = formatApprovalWatermark(options.approvalStatus ?? order.state);
  const statusHuman = humanizeApprovalStatus(options.approvalStatus ?? order.state);
  const projectLabel = order.projectName?.trim() || order.projectId;
  const chainHead = options.auditChainHead ?? order.auditChainHead;
  const isVerifiedRecord = Boolean(order.approvedTextHash || chainHead);

  const corpus = [
    projectLabel,
    order.clientLabel ?? '',
    order.text,
    order.submitter ?? '',
    ...order.approvers.map((a) => `${a.name} ${a.role ?? ''}`),
    order.returnNote ?? '',
    order.sentChannelNote ?? '',
    order.clientReplyEvidence ?? '',
    order.withdrawReason ?? '',
    ...(options.exclusions ?? []),
  ].join('\n');

  const mergedOptions: ExportDocumentOptions = {
    ...options,
    ...(options.snapshotVersion === undefined && order.snapshotVersion !== undefined
      ? { snapshotVersion: order.snapshotVersion }
      : {}),
  };

  const ctx = await createPdfContext(
    corpus,
    mergedOptions,
    'CHANGE ORDER',
    projectLabel,
    watermarkLabel,
    options.generatedAtIso ?? order.updatedAt,
    fontHooks,
    {
      isProjectBrief: false,
      isVerifiedRecord,
    },
  );

  const coBrandStudio =
    options.coBranding?.enabled && options.coBranding.studioName.trim().length > 0
      ? options.coBranding.studioName.trim()
      : undefined;
  const preparedFor = options.clientOrCompanyName?.trim() || order.clientLabel || 'To be confirmed';
  const preparedBy =
    options.freelancerName?.trim() || coBrandStudio || order.submitter || 'To be confirmed';
  const audienceLabel = isInternalAudit ? 'Internal Audit' : 'Client-Safe';

  drawEditorialMasthead(ctx, mergedOptions, {
    eyebrow: `CHANGE ORDER / ${audienceLabel.toUpperCase()} RECORD`,
    title: 'Change order',
    subtitle: 'A controlled record of approved or proposed work outside the current agreed scope.',
    metaRows: [
      [
        { label: 'Change Order', value: order.id },
        { label: 'Project', value: projectLabel },
      ],
      [
        { label: 'Prepared For', value: preparedFor },
        { label: 'Prepared By', value: preparedBy },
      ],
      [
        { label: 'Generated', value: ctx.generatedLabel },
        {
          label: 'Status / Audience',
          value: `${statusHuman} (${watermarkLabel}) · ${audienceLabel}`,
        },
      ],
    ],
  });

  // 01 Change description
  drawSectionHeading(
    ctx,
    { en: 'Change description', combined: 'Change description' },
    4,
    true,
    'REQUESTED CHANGE',
  );
  drawParagraph(ctx, order.text || 'To be confirmed', { size: 9.2, spaceAfter: 4 });
  if (order.clientReplyEvidence) {
    drawParagraph(ctx, `Client reply evidence: "${order.clientReplyEvidence}"`, {
      style: 'sansItalic',
      size: 8.6,
      color: ctx.palette.slate,
      spaceAfter: 3,
    });
  }

  // 02 Scope impact
  drawSectionHeading(
    ctx,
    { en: 'Scope impact', combined: 'Scope impact' },
    6,
    true,
    'BEFORE / AFTER',
  );
  drawEditorialTable(
    ctx,
    ['Area', 'Current agreed scope', 'Proposed change'],
    [ctx.contentWidth * 0.22, ctx.contentWidth * 0.36, ctx.contentWidth * 0.42],
    [
      [
        { text: 'Scope item', style: 'sansBold' as const },
        {
          text:
            mergedOptions.snapshotVersion !== undefined
              ? `Snapshot v${String(mergedOptions.snapshotVersion)} baseline`
              : 'Existing confirmed scope',
        },
        { text: order.text || 'To be confirmed' },
      ],
      [
        { text: 'Approval state', style: 'sansBold' as const },
        { text: 'Previously locked baseline' },
        { text: `${statusHuman} (${watermarkLabel})` },
      ],
    ],
  );

  // 03 Pricing summary
  drawSectionHeading(
    ctx,
    { en: 'Pricing summary', combined: 'Pricing summary' },
    6,
    true,
    'DETERMINISTIC CALCULATION',
  );
  const pricingRows = isInternalAudit
    ? [
        [
          { text: 'Additional work' },
          { text: `${String(order.hours)} hr x ${order.currency} ${String(order.hourlyRate)}/hr` },
          {
            text: `${order.currency} ${String(order.hours * order.hourlyRate)}`,
            align: 'right' as const,
          },
        ],
        [
          { text: 'Extra-round fee' },
          { text: 'Configured project fee' },
          {
            text: `${order.currency} ${String(order.extraRoundFee)}`,
            align: 'right' as const,
          },
        ],
        [
          { text: 'Approval limit' },
          { text: 'Governance threshold' },
          {
            text: `${order.currency} ${String(order.approvalLimit)}`,
            align: 'right' as const,
          },
        ],
        [
          { text: 'TOTAL CHANGE ORDER', style: 'sansBold' as const },
          { text: order.currency, style: 'sansBold' as const },
          {
            text: `${order.currency} ${String(order.amount)}`,
            style: 'sansBold' as const,
            align: 'right' as const,
          },
        ],
      ]
    : [
        [
          { text: 'Additional work' },
          { text: `Reference ${order.id} (${statusHuman})` },
          {
            text: `${order.currency} ${String(order.amount)}`,
            align: 'right' as const,
          },
        ],
        [
          { text: 'TOTAL CHANGE ORDER', style: 'sansBold' as const },
          { text: order.currency, style: 'sansBold' as const },
          {
            text: `${order.currency} ${String(order.amount)}`,
            style: 'sansBold' as const,
            align: 'right' as const,
          },
        ],
      ];
  drawEditorialTable(
    ctx,
    ['Component', 'Basis', 'Amount'],
    [ctx.contentWidth * 0.28, ctx.contentWidth * 0.44, ctx.contentWidth * 0.28],
    pricingRows,
  );

  // 04 Schedule and dependencies
  drawSectionHeading(
    ctx,
    { en: 'Schedule and dependencies', combined: 'Schedule and dependencies' },
    6,
    true,
    'DELIVERY IMPACT',
  );
  drawParagraph(
    ctx,
    `Estimated additional effort: ${String(order.hours)} hr(s). Revised delivery milestone dates and client dependencies: To be confirmed unless separately agreed in writing.`,
    { size: 9, spaceAfter: 4 },
  );

  // 05 Offline audit-chain verification
  drawSectionHeading(
    ctx,
    { en: 'Offline Audit-Chain Verification', combined: 'Offline Audit-Chain Verification' },
    6,
    true,
    'INTEGRITY RECORD',
  );
  if (chainHead) {
    drawParagraph(
      ctx,
      `Fingerprint: ${shortHashFingerprint(chainHead)} · Chain head (SHA-256): ${chainHead}`,
      { size: 8.2, style: 'mono', color: ctx.palette.slate, spaceAfter: 4 },
    );
    if (rawOptions?.includeQr !== false) {
      await drawQrVerificationStrip(ctx, {
        audit: {
          projectLabel,
          chainHead,
          state: watermarkLabel,
          amount: order.amount,
        },
      });
    }
  } else {
    drawParagraph(ctx, 'No SHA-256 audit-chain head is attached to this change order record yet.', {
      size: 8.6,
      style: 'sansItalic',
      color: ctx.palette.slate,
      spaceAfter: 4,
    });
  }

  if (isInternalAudit) {
    const govRows: Array<Array<{ text: string; style?: LatinStyle }>> = [
      [
        { text: 'Lifecycle State', style: 'sansBold' },
        { text: `${statusHuman} (${watermarkLabel})`, style: 'mono' },
      ],
      [
        { text: 'Created / Updated', style: 'sansBold' },
        {
          text: `${formatReportDateTime(order.createdAt)} · ${formatReportDateTime(order.updatedAt)}`,
          style: 'mono',
        },
      ],
    ];
    if (order.submitter) {
      govRows.push([
        { text: 'Submitted By', style: 'sansBold' },
        {
          text: `${order.submitter} (${order.submittedAt ? formatReportDateTime(order.submittedAt) : 'n/a'})`,
        },
      ]);
    }
    for (const a of order.approvers) {
      govRows.push([
        { text: 'Approver', style: 'sansBold' },
        {
          text: `${a.name}${a.role ? ` (${a.role})` : ''} — ${formatReportDateTime(a.approvedAt)}`,
        },
      ]);
    }
    if (order.approvedTextHash) {
      govRows.push([
        { text: 'Frozen Text Hash (SHA-256)', style: 'sansBold' },
        {
          text: `${shortHashFingerprint(order.approvedTextHash)} (${order.approvedTextHash})`,
          style: 'mono',
        },
      ]);
    }
    if (order.returnNote) {
      govRows.push([{ text: 'Return Note', style: 'sansBold' }, { text: order.returnNote }]);
    }
    if (order.sentAt) {
      govRows.push([
        { text: 'Marked Sent', style: 'sansBold' },
        {
          text: `${formatReportDateTime(order.sentAt)}${order.sentChannelNote ? ` (${order.sentChannelNote})` : ''}`,
        },
      ]);
    }
    if (order.withdrawReason) {
      govRows.push([
        { text: 'Withdraw Reason', style: 'sansBold' },
        { text: order.withdrawReason },
      ]);
    }
    drawEditorialTable(
      ctx,
      ['Record field', 'Value'],
      [ctx.contentWidth * 0.34, ctx.contentWidth * 0.66],
      govRows,
    );
    drawParagraph(ctx, order.limitationNote ?? SINGLE_DEVICE_LIMITATION_NOTE, {
      size: 7.8,
      style: 'sansItalic',
      color: ctx.palette.ash,
      spaceAfter: 4,
    });
  }

  drawInternalAuditSection(ctx, mergedOptions);

  // 06 Client confirmation and sign-off
  if (options.includeSignOff) {
    const effectiveLang = resolveEffectiveBilingualLang(options.bilingualLang, [
      projectLabel,
      order.clientLabel,
      order.text,
      options.freelancerName,
      options.clientOrCompanyName,
    ]);
    drawSignOffAndSignatureCard(
      ctx,
      mergedOptions,
      order.clientLabel ?? 'To be confirmed',
      getBilingualSectionLabels(effectiveLang),
    );
  } else {
    drawSectionHeading(
      ctx,
      { en: 'Client confirmation and sign-off', combined: 'Client confirmation and sign-off' },
      6,
      true,
      'APPROVAL RECORD',
    );
    drawEditorialTable(
      ctx,
      ['Prepared by / freelancer', 'Client / company'],
      [ctx.contentWidth * 0.5, ctx.contentWidth * 0.5],
      [
        [
          {
            text: `${preparedBy}\nSignature: _________________________\nDate: ${ctx.generatedLabel}`,
          },
          {
            text: `${preparedFor}\nSignature: _________________________\nDate: _________________________`,
          },
        ],
      ],
    );
  }

  // 07 Governing notes
  drawSectionHeading(
    ctx,
    { en: 'Governing notes', combined: 'Governing notes' },
    6,
    true,
    'APPROVAL BOUNDARIES',
  );
  const versionText =
    mergedOptions.snapshotVersion !== undefined
      ? `v${String(mergedOptions.snapshotVersion)}`
      : 'Draft';
  const revisionText = mergedOptions.revisionLimit?.trim() || 'To be confirmed';
  const exclusionsText =
    mergedOptions.exclusions && mergedOptions.exclusions.length > 0
      ? mergedOptions.exclusions.join('; ')
      : 'Missing or unclear items remain excluded unless confirmed in writing.';
  const exclusionsClean = exclusionsText.endsWith('.') ? exclusionsText : `${exclusionsText}.`;
  drawParagraph(
    ctx,
    `Approved scope version: ${versionText}. Revision limit: ${revisionText}. Exclusions: ${exclusionsClean} All amounts are calculated deterministically by code from project rates; no unconfirmed commitments are implied.`,
    { size: 8.8, spaceAfter: 4 },
  );

  drawRunningChromeOnAllPages(ctx);
  return ctx.pdfDoc.save();
}

export function createDefaultParserHooks(): DocumentParserHooks {
  return {
    async loadPdfExtractor() {
      const [pdfjs, workerModule] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;

      return async (buffer: ArrayBuffer): Promise<string> => {
        const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
        const doc = await loadingTask.promise;
        const pageTexts: string[] = [];

        try {
          for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
            const page = await doc.getPage(pageNum);
            const content = await page.getTextContent();
            const textItems = content.items
              .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
              .filter((part) => part.length > 0);
            if (textItems.length > 0) {
              pageTexts.push(textItems.join(' '));
            }
          }
        } finally {
          await loadingTask.destroy();
        }

        return pageTexts.join('\n\n').trim();
      };
    },

    async loadDocxExtractor() {
      const mammoth = await import('mammoth');
      return async (buffer: ArrayBuffer): Promise<string> => {
        const result = await mammoth.extractRawText({ arrayBuffer: buffer });
        return result.value.trim();
      };
    },
  };
}

export function createDefaultExporterHooks(fontHooks?: PdfFontLoaderHooks): DocumentExporterHooks {
  return {
    loadPdfBriefExporter() {
      return Promise.resolve(
        async (
          brief: ComposedBriefDocument,
          options?: Partial<ExportDocumentOptions>,
        ): Promise<Uint8Array> => renderBriefPdf(brief, options, fontHooks),
      );
    },

    loadPdfEvidenceExporter() {
      return Promise.resolve(
        async (
          pack: EvidencePackDocument,
          options?: Partial<ExportDocumentOptions>,
        ): Promise<Uint8Array> => renderEvidencePackPdf(pack, options, fontHooks),
      );
    },

    loadPdfChangeOrderExporter() {
      return Promise.resolve(
        async (
          order: ChangeOrderDocument,
          options?: Partial<ExportDocumentOptions>,
        ): Promise<Uint8Array> => renderChangeOrderPdf(order, options, fontHooks),
      );
    },

    async loadDocxBriefExporter() {
      const {
        AlignmentType,
        BorderStyle,
        Document,
        Footer,
        Header,
        HeadingLevel,
        ImageRun,
        Packer,
        PageBreak,
        PageNumber,
        Paragraph,
        ShadingType,
        Table,
        TableCell,
        TableRow,
        TextRun,
        WidthType,
      } = await import('docx');

      return async (
        rawBrief: ComposedBriefDocument,
        rawOptions?: Partial<ExportDocumentOptions>,
      ): Promise<Uint8Array> => {
        const normalized = normalizeExportOptions(rawOptions);
        const brief = applyPreFlightMaskToBrief(rawBrief, Boolean(normalized.preFlightMaskPii));
        const options = applyPreFlightMaskToOptions(
          normalized,
          Boolean(normalized.preFlightMaskPii),
        );
        const provenance = resolveProvenanceEntries(brief, options);
        const effectiveBilingualLang = resolveEffectiveBilingualLang(
          options.bilingualLang,
          collectBriefUserTexts(brief, options, provenance),
        );
        const labels = getBilingualSectionLabels(effectiveBilingualLang);
        const health = computeScopeHealthCounts(brief.checklist, brief.readiness);
        const risks = extractUnresolvedRisks(brief.checklist);
        const isProjectBrief = !options.proposalMode;
        const isVerifiedRecord =
          brief.checklist.some(
            (item) => item.status === 'confirmed' && Boolean(item.quote?.trim()),
          ) || brief.scopeConfirmed.length > 0;
        const docTypeTag = isProjectBrief ? 'PROJECT BRIEF' : 'PROPOSAL / QUOTATION';

        const [logoBytes, sealBytes] = await Promise.all([
          resolveAssetBytes(BRAND_LOGO_URL, fontHooks?.loadBrandLogo),
          resolveAssetBytes(BRAND_HOLO_SEAL_URL, fontHooks?.loadHolographicSeal),
        ]);
        const coBrandStudio =
          options.coBranding?.enabled && options.coBranding.studioName.trim().length > 0
            ? options.coBranding.studioName.trim()
            : undefined;
        const studioLogoBytes =
          options.coBranding?.enabled && options.coBranding.logoDataUrl
            ? decodePngDataUrl(options.coBranding.logoDataUrl)
            : null;
        const studioDims = studioLogoBytes ? readPngDimensions(studioLogoBytes) : null;

        const noBorders = {
          top: { style: BorderStyle.NONE, size: 0, color: V2_HEX.white },
          bottom: { style: BorderStyle.NONE, size: 0, color: V2_HEX.white },
          left: { style: BorderStyle.NONE, size: 0, color: V2_HEX.white },
          right: { style: BorderStyle.NONE, size: 0, color: V2_HEX.white },
          insideHorizontal: { style: BorderStyle.NONE, size: 0, color: V2_HEX.white },
          insideVertical: { style: BorderStyle.NONE, size: 0, color: V2_HEX.white },
        };

        const thinBorders = {
          top: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
          left: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
          right: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
          insideVertical: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
        };

        const showSeal =
          options.includeVerifiedSeal !== false && isVerifiedRecord && Boolean(sealBytes);
        // Brand Kit v2 exact DOCX header widths (@ 96 dpi):
        // Project Brief: logo 2.05 in (197 px), seal 0.78 in (75 px)
        // Other reports: logo 1.65 in (158 px), seal 0.62 in (60 px)
        const logoPxW = isProjectBrief ? 197 : 158;
        const sealPxW = isProjectBrief ? 75 : 60;

        let docxSectionIdx = 0;
        const makeHeading = (label: BilingualLabelPair, kicker?: string, numbered = true) => {
          const titleText = numbered
            ? `${String(++docxSectionIdx).padStart(2, '0')} ${label.en}`
            : label.en;
          if (!label.secondary && !kicker) {
            return new Paragraph({
              keepNext: true,
              border: {
                bottom: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
              },
              spacing: { before: 220, after: 90 },
              children: [new TextRun({ text: titleText, bold: true, size: 24, color: V2_HEX.ink })],
            });
          }
          return new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: {
              ...noBorders,
              bottom: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
            },
            rows: [
              new TableRow({
                cantSplit: true,
                children: [
                  new TableCell({
                    width: { size: 65, type: WidthType.PERCENTAGE },
                    children: [
                      new Paragraph({
                        keepNext: true,
                        spacing: { before: 160, after: 50 },
                        children: [
                          new TextRun({
                            text: label.secondary
                              ? `${titleText}  —  ${label.secondary}`
                              : titleText,
                            bold: true,
                            size: 24,
                            color: V2_HEX.ink,
                          }),
                        ],
                      }),
                    ],
                  }),
                  new TableCell({
                    width: { size: 35, type: WidthType.PERCENTAGE },
                    children: [
                      new Paragraph({
                        keepNext: true,
                        alignment: AlignmentType.RIGHT,
                        spacing: { before: 180, after: 50 },
                        children: [
                          new TextRun({
                            text: (kicker ?? '').toUpperCase(),
                            bold: true,
                            size: 14,
                            color: V2_HEX.slate,
                          }),
                        ],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          });
        };

        const makeSection = (
          label: BilingualLabelPair,
          items: readonly string[],
          fallback: string,
          kicker?: string,
        ) => [
          makeHeading(label, kicker),
          ...(items.length > 0
            ? items.map(
                (item) =>
                  new Paragraph({
                    text: item,
                    bullet: { level: 0 },
                    spacing: { after: 40 },
                  }),
              )
            : [
                new Paragraph({
                  spacing: { after: 60 },
                  children: [new TextRun({ text: fallback, color: V2_HEX.muted, italics: true })],
                }),
              ]),
        ];

        const makeDataTable = (
          headers: readonly string[],
          rows: ReadonlyArray<ReadonlyArray<string>>,
        ) =>
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: thinBorders,
            rows: [
              new TableRow({
                tableHeader: true,
                cantSplit: true,
                children: headers.map(
                  (col) =>
                    new TableCell({
                      shading: { type: ShadingType.CLEAR, fill: V2_HEX.tableHeader, color: 'auto' },
                      margins: { top: 80, bottom: 80, left: 100, right: 100 },
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: col.toUpperCase(),
                              bold: true,
                              size: 14,
                              color: V2_HEX.slate,
                            }),
                          ],
                        }),
                      ],
                    }),
                ),
              }),
              ...rows.map(
                (cells) =>
                  new TableRow({
                    cantSplit: true,
                    children: cells.map(
                      (val) =>
                        new TableCell({
                          margins: { top: 75, bottom: 75, left: 100, right: 100 },
                          children: [
                            new Paragraph({
                              children: [new TextRun({ text: val, size: 18, color: V2_HEX.ink })],
                            }),
                          ],
                        }),
                    ),
                  }),
              ),
            ],
          });

        const makeMetaTable = (
          metaRows: ReadonlyArray<
            readonly [{ label: string; value: string }, { label: string; value: string }]
          >,
        ) =>
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: thinBorders,
            rows: metaRows.map(
              ([left, right]) =>
                new TableRow({
                  cantSplit: true,
                  children: [
                    new TableCell({
                      width: { size: 16, type: WidthType.PERCENTAGE },
                      shading: { type: ShadingType.CLEAR, fill: V2_HEX.surface, color: 'auto' },
                      margins: { top: 65, bottom: 65, left: 90, right: 90 },
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: left.label.toUpperCase(),
                              bold: true,
                              size: 14,
                              color: V2_HEX.slate,
                            }),
                          ],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: 34, type: WidthType.PERCENTAGE },
                      shading: { type: ShadingType.CLEAR, fill: V2_HEX.surface, color: 'auto' },
                      margins: { top: 65, bottom: 65, left: 90, right: 90 },
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({ text: left.value, size: 18, color: V2_HEX.ink }),
                          ],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: 16, type: WidthType.PERCENTAGE },
                      shading: { type: ShadingType.CLEAR, fill: V2_HEX.surface, color: 'auto' },
                      margins: { top: 65, bottom: 65, left: 90, right: 90 },
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: right.label.toUpperCase(),
                              bold: true,
                              size: 14,
                              color: V2_HEX.slate,
                            }),
                          ],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: 34, type: WidthType.PERCENTAGE },
                      shading: { type: ShadingType.CLEAR, fill: V2_HEX.surface, color: 'auto' },
                      margins: { top: 65, bottom: 65, left: 90, right: 90 },
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({ text: right.value, size: 18, color: V2_HEX.ink }),
                          ],
                        }),
                      ],
                    }),
                  ],
                }),
            ),
          });

        const headerBrandLeft: Array<InstanceType<typeof ImageRun> | InstanceType<typeof TextRun>> =
          [];
        if (coBrandStudio) {
          if (studioLogoBytes && studioDims) {
            const targetH = 26;
            const targetW = Math.min(115, Math.round(dimsRatio(studioDims) * targetH));
            headerBrandLeft.push(
              new ImageRun({
                data: studioLogoBytes,
                type: 'png',
                transformation: {
                  width: targetW,
                  height: Math.round(targetW / dimsRatio(studioDims)),
                },
              }),
              new TextRun({ text: '  ' }),
            );
          }
          headerBrandLeft.push(
            new TextRun({ text: coBrandStudio, bold: true, size: 24, color: V2_HEX.ink }),
          );
          if (isVerifiedRecord) {
            headerBrandLeft.push(
              new TextRun({
                text: '  ·  Verified with Briefora',
                size: 15,
                color: V2_HEX.slate,
              }),
            );
          }
          if (logoBytes) {
            const smallW = 110;
            headerBrandLeft.push(
              new TextRun({ text: '   ' }),
              new ImageRun({
                data: logoBytes,
                type: 'png',
                transformation: {
                  width: smallW,
                  height: Math.round(smallW / BRAND_LOGO_ASPECT_RATIO),
                },
              }),
            );
          }
        } else if (logoBytes) {
          headerBrandLeft.push(
            new ImageRun({
              data: logoBytes,
              type: 'png',
              transformation: {
                width: logoPxW,
                height: Math.round(logoPxW / BRAND_LOGO_ASPECT_RATIO),
              },
            }),
          );
        }

        const headerBrandRight: InstanceType<typeof ImageRun>[] = [];
        if (showSeal && sealBytes) {
          headerBrandRight.push(
            new ImageRun({
              data: sealBytes,
              type: 'png',
              transformation: {
                width: sealPxW,
                height: Math.round(sealPxW / BRAND_HOLO_SEAL_ASPECT_RATIO),
              },
            }),
          );
        }

        const headerBand = new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: noBorders,
          rows: [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: 70, type: WidthType.PERCENTAGE },
                  children: [new Paragraph({ children: headerBrandLeft })],
                }),
                new TableCell({
                  width: { size: 30, type: WidthType.PERCENTAGE },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      children: headerBrandRight,
                    }),
                  ],
                }),
              ],
            }),
          ],
        });

        const titleLabel = options.proposalMode ? labels.proposalTitle : labels.briefTitle;
        const preparedFor =
          options.clientOrCompanyName?.trim() || brief.clientLabel || 'To be confirmed';
        const preparedBy = options.freelancerName?.trim() || coBrandStudio || 'To be confirmed';
        const audienceLabel =
          options.audienceMode === 'internal_audit' ? 'Internal Audit' : 'Client-Safe';
        const generatedStr = formatReportDateTime(options.generatedAtIso);
        const snapshotText =
          options.snapshotVersion !== undefined
            ? `Snapshot v${String(options.snapshotVersion)} · ${audienceLabel}`
            : `Draft · ${audienceLabel}`;

        const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [
          headerBand,
          new Paragraph({
            spacing: { before: 140, after: 40 },
            children: [
              new TextRun({
                text: `${docTypeTag} / ${audienceLabel.toUpperCase()} RECORD`,
                bold: true,
                size: 14,
                color: V2_HEX.slate,
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { after: 60 },
            children: [
              new TextRun({
                text: `${titleLabel.combined}: ${brief.projectTitle}`,
                bold: true,
                size: 46,
                color: V2_HEX.ink,
              }),
            ],
          }),
          new Paragraph({
            border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: V2_HEX.ink } },
            spacing: { after: 140 },
            children: [
              new TextRun({
                text: isProjectBrief
                  ? 'A concise record of confirmed work, commercial terms and decisions still required.'
                  : 'A client-facing offer with a clear scope, price, schedule and acceptance record.',
                size: 18,
                color: V2_HEX.muted,
              }),
            ],
          }),
          makeMetaTable(
            isProjectBrief
              ? [
                  [
                    { label: 'Project', value: brief.projectTitle || 'To be confirmed' },
                    { label: 'Prepared For', value: preparedFor },
                  ],
                  [
                    { label: 'Prepared By', value: preparedBy },
                    { label: 'Generated', value: generatedStr },
                  ],
                  [
                    { label: 'Document Version', value: snapshotText },
                    { label: 'Quote Readiness', value: humanizeReadiness(health.readiness) },
                  ],
                ]
              : [
                  [
                    { label: 'Project', value: brief.projectTitle || 'To be confirmed' },
                    { label: 'Prepared For', value: preparedFor },
                  ],
                  [
                    {
                      label: 'Proposal Reference',
                      value:
                        options.snapshotVersion !== undefined
                          ? `PROP-v${String(options.snapshotVersion)} (Snapshot v${String(options.snapshotVersion)})`
                          : 'Draft (unversioned)',
                    },
                    { label: 'Prepared By', value: preparedBy },
                  ],
                  [
                    { label: 'Issue Date', value: generatedStr },
                    {
                      label: 'Valid Until',
                      value: options.validityNote?.trim() || 'To be confirmed',
                    },
                  ],
                ],
          ),
          new Paragraph({ spacing: { before: 100, after: 40 }, text: '' }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: thinBorders,
            rows: [
              new TableRow({
                cantSplit: true,
                children: [
                  new TableCell({
                    shading: { type: ShadingType.CLEAR, fill: V2_HEX.surface, color: 'auto' },
                    margins: { top: 75, bottom: 75, left: 120, right: 120 },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: `Confirmed: ${String(health.confirmed)}  ·  Unclear: ${String(health.unclear)}  ·  Missing: ${String(health.missing)}  ·  ${humanizeReadiness(health.readiness)}`,
                            bold: true,
                            size: 18,
                            color: V2_HEX.ink,
                          }),
                        ],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ];

        if (options.proposalMode) {
          const proposal = deriveProposalSummary({
            scopeConfirmed: brief.scopeConfirmed,
            unresolvedItems: risks.map((r) => r.label),
            paymentConfirmed: brief.paymentConfirmed,
            ...(options.quoteAmount !== undefined
              ? { totalConfirmedAmount: options.quoteAmount }
              : {}),
            ...(options.currency !== undefined ? { currency: options.currency } : {}),
            ...(options.validityNote !== undefined ? { validityNote: options.validityNote } : {}),
          });
          children.push(
            makeHeading(
              { en: 'Executive summary', combined: 'Executive summary' },
              'WHAT IS BEING PROPOSED',
            ),
            new Paragraph({
              spacing: { after: 60 },
              text:
                proposal.fixedScope.length > 0
                  ? `Proposal prepared for ${preparedFor} covering ${String(proposal.fixedScope.length)} confirmed scope item(s) for ${brief.projectTitle}.`
                  : 'Scope summary pending client confirmation. To be confirmed.',
            }),
            makeHeading({ en: 'Scope of work', combined: 'Scope of work' }, 'INCLUDED SERVICES'),
            makeDataTable(
              ['Phase', 'Work included', 'Acceptance / output'],
              proposal.fixedScope.length > 0
                ? proposal.fixedScope.map((item, idx) => [
                    `Item ${String(idx + 1).padStart(2, '0')}`,
                    item,
                    'Confirmed deliverable',
                  ])
                : [['Scope', 'To be confirmed', 'Pending verified quote']],
            ),
            makeHeading(
              { en: 'Deliverables', combined: 'Deliverables' },
              'WHAT THE CLIENT RECEIVES',
            ),
            makeDataTable(
              ['Deliverable', 'Format / evidence', 'Status'],
              brief.checklist.length > 0
                ? brief.checklist.map((item) => [
                    item.label,
                    item.quote ? `"${item.quote}"` : 'To be confirmed',
                    item.status,
                  ])
                : [['Deliverables', 'To be confirmed', 'missing']],
            ),
            makeHeading(
              { en: 'Commercial summary', combined: 'Commercial summary' },
              'CONFIRMED PRICING ONLY',
            ),
            makeDataTable(
              ['Item', 'Amount'],
              [
                [
                  'Professional fees',
                  options.quoteAmount !== undefined
                    ? `${options.currency ? `${options.currency} ` : ''}${String(options.quoteAmount)}`
                    : 'To be confirmed',
                ],
                [
                  'Additional costs',
                  proposal.optionalAddOns.length > 0
                    ? `${String(proposal.optionalAddOns.length)} unconfirmed optional item(s) — excluded`
                    : 'None confirmed',
                ],
                ['Taxes', 'To be confirmed'],
                ['TOTAL QUOTED', proposal.totalLabel],
              ],
            ),
            makeHeading(labels.payment, 'MILESTONES AND TRIGGERS'),
            makeDataTable(
              ['Milestone', 'Due / trigger', 'Amount'],
              options.paymentMilestones && options.paymentMilestones.length > 0
                ? options.paymentMilestones.map((m) => [
                    m.label,
                    m.trigger ?? 'To be confirmed',
                    m.amount !== undefined
                      ? `${m.currency ?? options.currency ?? ''} ${String(m.amount)}`.trim()
                      : 'To be confirmed',
                  ])
                : proposal.paymentTerms.length > 0
                  ? proposal.paymentTerms.map((term, idx) => [
                      `Term ${String(idx + 1)}`,
                      term,
                      'Confirmed',
                    ])
                  : [['Payment schedule', 'To be confirmed', 'To be confirmed']],
            ),
            ...makeSection(
              { en: 'Timeline and dependencies', combined: 'Timeline and dependencies' },
              [brief.timeline || labels.toBeConfirmed.combined, ...brief.clientResponsibilities],
              labels.toBeConfirmed.combined,
              'DATES AND CLIENT INPUTS',
            ),
            ...makeSection(
              { en: 'Exclusions and change control', combined: 'Exclusions and change control' },
              [
                ...(options.exclusions ?? []),
                ...(proposal.optionalAddOns.length > 0
                  ? [`Optional unconfirmed items excluded: ${proposal.optionalAddOns.join(', ')}`]
                  : []),
                'Work outside confirmed scope requires a written change order.',
              ],
              labels.toBeConfirmed.combined,
              'BOUNDARIES',
            ),
          );
        } else {
          children.push(
            ...makeSection(
              labels.confirmedScope,
              brief.scopeConfirmed,
              labels.toBeConfirmed.combined,
              'VERIFIED POINTS ONLY',
            ),
            ...makeSection(
              labels.payment,
              brief.paymentConfirmed,
              labels.toBeConfirmed.combined,
              'CURRENCY AND SPLIT',
            ),
            ...makeSection(
              labels.timeline,
              brief.timeline ? [brief.timeline] : [],
              labels.toBeConfirmed.combined,
              'EXPLICIT DATES ONLY',
            ),
            ...makeSection(
              labels.clientResponsibilities,
              brief.clientResponsibilities,
              labels.toBeConfirmed.combined,
              'INPUTS OWED BY CLIENT',
            ),
            ...makeSection(
              labels.styleNotes,
              brief.styleNotes ? [brief.styleNotes] : [],
              labels.toBeConfirmed.combined,
              'CONFIRMED PREFERENCES',
            ),
            ...makeSection(
              labels.otherTerms,
              brief.otherNotes,
              labels.toBeConfirmed.combined,
              'BOUNDARIES AND SIGN-OFF',
            ),
            makeHeading(
              { en: 'Deliverables checklist', combined: 'Deliverables checklist' },
              'STATUS BY DELIVERABLE',
            ),
            makeDataTable(
              ['Deliverable', 'Status', 'Evidence / note'],
              brief.checklist.length > 0
                ? brief.checklist.map((item) => [
                    item.label,
                    item.status,
                    item.quote ? `"${item.quote}"` : 'To be confirmed',
                  ])
                : [['No checklist items recorded', 'missing', 'To be confirmed']],
            ),
          );
        }

        children.push(makeHeading(labels.questions, 'RANKED BY IMPACT'));
        if (brief.questions.length === 0) {
          children.push(new Paragraph({ text: 'No open questions remaining.' }));
        } else {
          children.push(
            makeDataTable(
              ['Priority', 'Question', 'Impact'],
              brief.questions.map((q, idx) => [
                `${String(idx + 1).padStart(2, '0')} · ${q.impactsPriceOrDate ? 'High' : 'Medium'}`,
                q.question,
                q.impactsPriceOrDate ? 'Price / timeline / scope' : 'Scope detail',
              ]),
            ),
          );
        }

        if (options.includeRisksBox) {
          children.push(makeHeading(labels.unresolvedRisks, 'BOUNDARIES'));
          if (risks.length === 0) {
            children.push(new Paragraph({ text: 'No unresolved Missing or Unclear items.' }));
          } else {
            children.push(
              makeDataTable(
                ['Item', 'Status', 'Disposition'],
                risks.map((risk) => [
                  risk.quote ? `${risk.label} ("${risk.quote}")` : risk.label,
                  risk.status === 'unclear'
                    ? labels.statusUnclear.combined
                    : labels.statusMissing.combined,
                  labels.outOfScopeDisposition.combined,
                ]),
              ),
            );
          }
        }

        if (options.audienceMode === 'internal_audit') {
          const dropped = options.droppedClaims ?? [];
          const conf = options.confidenceEntries ?? [];
          if (dropped.length > 0 || conf.length > 0) {
            children.push(
              makeHeading({ en: 'Internal Audit Details', combined: 'Internal Audit Details' }),
            );
            for (const d of dropped) {
              children.push(
                new Paragraph({
                  text: `Dropped: ${d.point} — ${d.reason}${d.quote ? ` ("${d.quote}")` : ''}`,
                  bullet: { level: 0 },
                }),
              );
            }
            for (const c of conf) {
              children.push(
                new Paragraph({
                  text: `Confidence: ${c.point} = ${c.score.toFixed(2)} (${c.note ?? 'uncalibrated until WP-6'})`,
                  bullet: { level: 0 },
                }),
              );
            }
          }
        }

        if (options.includeSignOff) {
          children.push(makeHeading(labels.signOff, 'APPROVAL RECORD'));
          const clientLinkQr = options.clientLinkUrl
            ? await generateQrPngBytes(options.clientLinkUrl, 160)
            : null;
          const sigParagraphs: InstanceType<typeof Paragraph>[] = [
            new Paragraph({
              children: [
                new TextRun({ text: 'Approved Scope Version: ', bold: true }),
                new TextRun({
                  text:
                    options.snapshotVersion !== undefined
                      ? `v${String(options.snapshotVersion)}`
                      : 'Draft',
                }),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: 'Revision Limit: ', bold: true }),
                new TextRun({ text: options.revisionLimit ?? 'To be confirmed' }),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: 'Exclusions: ', bold: true }),
                new TextRun({
                  text:
                    options.exclusions && options.exclusions.length > 0
                      ? options.exclusions.join('; ')
                      : 'All Missing/Unclear items listed above unless confirmed in writing.',
                }),
              ],
              spacing: { after: 100 },
            }),
            new Paragraph({
              children: [
                new TextRun({ text: `Prepared By (${preparedBy}): `, bold: true }),
                ...(options.signatureMode === 'typed' && options.typedSignature?.trim()
                  ? [new TextRun({ text: options.typedSignature.trim(), italics: true })]
                  : [new TextRun({ text: '__________________________' })]),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: `Client (${preparedFor}): `, bold: true }),
                new TextRun({ text: '__________________________' }),
              ],
            }),
            new Paragraph({ text: `Date: ${generatedStr}` }),
          ];

          const signOffSealCell =
            showSeal && sealBytes
              ? new TableCell({
                  width: { size: 22, type: WidthType.PERCENTAGE },
                  margins: { top: 80, bottom: 80, left: 60, right: 60 },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        new ImageRun({
                          data: sealBytes,
                          type: 'png',
                          transformation: {
                            width: 72,
                            height: Math.round(72 / BRAND_HOLO_SEAL_ASPECT_RATIO),
                            rotation: -8,
                          },
                        }),
                      ],
                    }),
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun({
                          text: 'VERIFIED · Quote-backed local record; not a legal notarization.',
                          size: 11,
                          color: V2_HEX.muted,
                        }),
                      ],
                    }),
                  ],
                })
              : null;

          if (clientLinkQr) {
            children.push(
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                borders: thinBorders,
                rows: [
                  new TableRow({
                    cantSplit: true,
                    children: [
                      new TableCell({
                        width: { size: signOffSealCell ? 53 : 75, type: WidthType.PERCENTAGE },
                        margins: { top: 80, bottom: 80, left: 100, right: 100 },
                        children: sigParagraphs,
                      }),
                      ...(signOffSealCell ? [signOffSealCell] : []),
                      new TableCell({
                        width: { size: 25, type: WidthType.PERCENTAGE },
                        margins: { top: 80, bottom: 80, left: 80, right: 80 },
                        children: [
                          new Paragraph({
                            alignment: AlignmentType.CENTER,
                            children: [
                              new ImageRun({
                                data: clientLinkQr,
                                type: 'png',
                                transformation: { width: 84, height: 84 },
                              }),
                            ],
                          }),
                          new Paragraph({
                            alignment: AlignmentType.CENTER,
                            children: [
                              new TextRun({
                                text: 'Client Answer Form (#q=)',
                                size: 14,
                                color: V2_HEX.slate,
                              }),
                            ],
                          }),
                        ],
                      }),
                    ],
                  }),
                ],
              }),
            );
          } else {
            children.push(
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                borders: thinBorders,
                rows: [
                  new TableRow({
                    cantSplit: true,
                    children: [
                      new TableCell({
                        width: { size: signOffSealCell ? 78 : 100, type: WidthType.PERCENTAGE },
                        margins: { top: 80, bottom: 80, left: 100, right: 100 },
                        children: sigParagraphs,
                      }),
                      ...(signOffSealCell ? [signOffSealCell] : []),
                    ],
                  }),
                ],
              }),
            );
          }
        }

        if (options.includeProvenance) {
          children.push(new Paragraph({ children: [new PageBreak()] }));
          children.push(makeHeading(labels.provenance, 'VERBATIM QUOTES', false));
          if (provenance.length === 0) {
            children.push(
              new Paragraph({ text: 'No confirmed quote-provenance entries recorded.' }),
            );
          } else {
            children.push(
              makeDataTable(
                ['Claim', 'Verbatim Quote', 'Metadata'],
                provenance.map((entry) => {
                  const meta: string[] = [];
                  if (entry.spanStart != null && entry.spanEnd != null) {
                    meta.push(`Chars ${String(entry.spanStart)}-${String(entry.spanEnd)}`);
                  }
                  if (entry.channel) meta.push(`Channel: ${entry.channel}`);
                  if (entry.sender) meta.push(`Sender: ${entry.sender}`);
                  if (entry.timestamp) meta.push(`At: ${formatReportDateTime(entry.timestamp)}`);
                  return [entry.point, `"${entry.quote}"`, meta.join(' | ') || 'Verified'];
                }),
              ),
            );
          }
        }

        const footerPrefix = coBrandStudio
          ? `${coBrandStudio} · ${isVerifiedRecord ? 'Verified with Briefora' : 'Briefora'}`
          : isVerifiedRecord
            ? 'Verified with Briefora · Local-first'
            : 'Briefora · Local-first';

        const makeDocxFooter = () =>
          new Footer({
            children: [
              new Paragraph({
                border: { top: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line } },
                spacing: { before: 80 },
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: `${footerPrefix}  ·  Page `, size: 14, color: V2_HEX.muted }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 14, color: V2_HEX.muted }),
                  new TextRun({ text: ' of ', size: 14, color: V2_HEX.muted }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    size: 14,
                    color: V2_HEX.muted,
                  }),
                  new TextRun({ text: `  ·  ${docTypeTag}`, size: 14, color: V2_HEX.muted }),
                ],
              }),
            ],
          });

        const doc = new Document({
          sections: [
            {
              properties: {
                titlePage: true,
                page: {
                  size: { width: 11906, height: 16838 }, // A4 portrait in twips
                  margin: { top: 1020, bottom: 1077, left: 964, right: 964 }, // 18/19/17/17 mm
                },
              },
              headers: {
                first: new Header({ children: [new Paragraph({ text: '' })] }),
                default: new Header({
                  children: [
                    new Table({
                      width: { size: 100, type: WidthType.PERCENTAGE },
                      borders: {
                        ...noBorders,
                        bottom: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
                      },
                      rows: [
                        new TableRow({
                          children: [
                            new TableCell({
                              children: [
                                new Paragraph({
                                  children: [
                                    new TextRun({
                                      text: 'BRIEFORA',
                                      bold: true,
                                      size: 14,
                                      color: V2_HEX.slate,
                                    }),
                                  ],
                                }),
                              ],
                            }),
                            new TableCell({
                              children: [
                                new Paragraph({
                                  alignment: AlignmentType.RIGHT,
                                  children: [
                                    new TextRun({
                                      text: docTypeTag,
                                      bold: true,
                                      size: 14,
                                      color: V2_HEX.slate,
                                    }),
                                  ],
                                }),
                              ],
                            }),
                          ],
                        }),
                      ],
                    }),
                  ],
                }),
              },
              footers: {
                first: makeDocxFooter(),
                default: makeDocxFooter(),
              },
              children,
            },
          ],
        });

        const blob = await Packer.toBlob(doc);
        const bytes = await blob.arrayBuffer();
        return new Uint8Array(bytes);
      };
    },

    async loadDocxEvidenceExporter() {
      const {
        AlignmentType,
        BorderStyle,
        Document,
        Footer,
        Header,
        HeadingLevel,
        ImageRun,
        Packer,
        PageNumber,
        Paragraph,
        ShadingType,
        Table,
        TableCell,
        TableRow,
        TextRun,
        WidthType,
      } = await import('docx');

      return async (
        rawPack: EvidencePackDocument,
        rawOptions?: Partial<ExportDocumentOptions>,
      ): Promise<Uint8Array> => {
        const normalized = normalizeExportOptions(rawOptions);
        const pack = applyPreFlightMaskToEvidencePack(
          rawPack,
          Boolean(normalized.preFlightMaskPii),
        );
        const options = applyPreFlightMaskToOptions(
          normalized,
          Boolean(normalized.preFlightMaskPii),
        );
        const isInternalAudit =
          rawOptions === undefined || options.audienceMode === 'internal_audit';
        const sortedEvents = sortEvidenceEventsChronological(pack.events);
        const isVerifiedRecord = sortedEvents.length > 0 || Boolean(options.auditChainHead);
        const docTypeTag = 'EVIDENCE PACK';
        const audienceLabel = isInternalAudit ? 'Internal Audit' : 'Client-Safe';

        const [logoBytes, sealBytes] = await Promise.all([
          resolveAssetBytes(BRAND_LOGO_URL, fontHooks?.loadBrandLogo),
          resolveAssetBytes(BRAND_HOLO_SEAL_URL, fontHooks?.loadHolographicSeal),
        ]);

        const noBorders = {
          top: { style: BorderStyle.NONE, size: 0, color: V2_HEX.white },
          bottom: { style: BorderStyle.NONE, size: 0, color: V2_HEX.white },
          left: { style: BorderStyle.NONE, size: 0, color: V2_HEX.white },
          right: { style: BorderStyle.NONE, size: 0, color: V2_HEX.white },
          insideHorizontal: { style: BorderStyle.NONE, size: 0, color: V2_HEX.white },
          insideVertical: { style: BorderStyle.NONE, size: 0, color: V2_HEX.white },
        };
        const thinBorders = {
          top: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
          left: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
          right: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
          insideVertical: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
        };

        const showSeal =
          options.includeVerifiedSeal !== false && isVerifiedRecord && Boolean(sealBytes);
        // Brand Kit v2 quieter DOCX header for non-brief reports: logo 1.65 in (158 px), seal 0.62 in (60 px)
        const logoPxW = 158;
        const sealPxW = 60;

        const makeHeading = (num: string, title: string, kicker: string) =>
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: {
              ...noBorders,
              bottom: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
            },
            rows: [
              new TableRow({
                cantSplit: true,
                children: [
                  new TableCell({
                    width: { size: 65, type: WidthType.PERCENTAGE },
                    children: [
                      new Paragraph({
                        keepNext: true,
                        spacing: { before: 160, after: 50 },
                        children: [
                          new TextRun({
                            text: `${num} ${title}`,
                            bold: true,
                            size: 24,
                            color: V2_HEX.ink,
                          }),
                        ],
                      }),
                    ],
                  }),
                  new TableCell({
                    width: { size: 35, type: WidthType.PERCENTAGE },
                    children: [
                      new Paragraph({
                        keepNext: true,
                        alignment: AlignmentType.RIGHT,
                        spacing: { before: 180, after: 50 },
                        children: [
                          new TextRun({
                            text: kicker.toUpperCase(),
                            bold: true,
                            size: 14,
                            color: V2_HEX.slate,
                          }),
                        ],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          });

        const makeTable = (
          headers: readonly string[],
          rows: ReadonlyArray<ReadonlyArray<string>>,
        ) =>
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: thinBorders,
            rows: [
              new TableRow({
                tableHeader: true,
                cantSplit: true,
                children: headers.map(
                  (col) =>
                    new TableCell({
                      shading: { type: ShadingType.CLEAR, fill: V2_HEX.tableHeader, color: 'auto' },
                      margins: { top: 80, bottom: 80, left: 100, right: 100 },
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: col.toUpperCase(),
                              bold: true,
                              size: 14,
                              color: V2_HEX.slate,
                            }),
                          ],
                        }),
                      ],
                    }),
                ),
              }),
              ...rows.map(
                (cells) =>
                  new TableRow({
                    cantSplit: true,
                    children: cells.map(
                      (val) =>
                        new TableCell({
                          margins: { top: 75, bottom: 75, left: 100, right: 100 },
                          children: [
                            new Paragraph({
                              children: [new TextRun({ text: val, size: 18, color: V2_HEX.ink })],
                            }),
                          ],
                        }),
                    ),
                  }),
              ),
            ],
          });

        const dateRangeText =
          pack.dateRange.fromIso || pack.dateRange.toIso
            ? `${pack.dateRange.fromIso ? formatReportDateTime(pack.dateRange.fromIso) : 'Project start'} - ${pack.dateRange.toIso ? formatReportDateTime(pack.dateRange.toIso) : 'Now'}`
            : 'All records';
        const acceptedCount = sortedEvents.filter((ev) => ev.type === 'change_accepted').length;
        const rejectedCount = sortedEvents.filter((ev) => ev.type === 'change_rejected').length;
        const missingQuoteCount = sortedEvents.filter((ev) => !ev.quote?.trim()).length;
        const generatedStr = formatReportDateTime(options.generatedAtIso ?? pack.generatedAtIso);
        const currencyRateLabel = isInternalAudit
          ? `${pack.currency} · ${String(pack.hourlyRate)}/hr`
          : `${pack.currency} (Client-Safe)`;

        const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: noBorders,
            rows: [
              new TableRow({
                cantSplit: true,
                children: [
                  new TableCell({
                    width: { size: 70, type: WidthType.PERCENTAGE },
                    children: [
                      new Paragraph({
                        children: logoBytes
                          ? [
                              new ImageRun({
                                data: logoBytes,
                                type: 'png',
                                transformation: {
                                  width: logoPxW,
                                  height: Math.round(logoPxW / BRAND_LOGO_ASPECT_RATIO),
                                },
                              }),
                            ]
                          : [
                              new TextRun({
                                text: 'Briefora',
                                bold: true,
                                size: 28,
                                color: V2_HEX.ink,
                              }),
                            ],
                      }),
                    ],
                  }),
                  new TableCell({
                    width: { size: 30, type: WidthType.PERCENTAGE },
                    children: [
                      new Paragraph({
                        alignment: AlignmentType.RIGHT,
                        children:
                          showSeal && sealBytes
                            ? [
                                new ImageRun({
                                  data: sealBytes,
                                  type: 'png',
                                  transformation: {
                                    width: sealPxW,
                                    height: Math.round(sealPxW / BRAND_HOLO_SEAL_ASPECT_RATIO),
                                  },
                                }),
                              ]
                            : [],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
          new Paragraph({
            spacing: { before: 140, after: 40 },
            children: [
              new TextRun({
                text: `EVIDENCE PACK / ${audienceLabel.toUpperCase()} RECORD`,
                bold: true,
                size: 14,
                color: V2_HEX.slate,
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { after: 60 },
            children: [
              new TextRun({
                text: 'Project evidence pack',
                bold: true,
                size: 46,
                color: V2_HEX.ink,
              }),
            ],
          }),
          new Paragraph({
            border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: V2_HEX.ink } },
            spacing: { after: 140 },
            children: [
              new TextRun({
                text: 'A chronological, auditable summary of scope changes, recorded work and financial impact.',
                size: 18,
                color: V2_HEX.muted,
              }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: thinBorders,
            rows: (
              [
                [
                  ['PROJECT', pack.projectName || 'To be confirmed'],
                  [
                    'CLIENT',
                    options.clientOrCompanyName?.trim() || pack.clientLabel || 'To be confirmed',
                  ],
                ],
                [
                  ['CURRENCY / RATE', currencyRateLabel],
                  ['GENERATED', generatedStr],
                ],
                [
                  ['DATE RANGE', dateRangeText],
                  ['RECORD SET', `${String(sortedEvents.length)} event(s)`],
                ],
              ] as const
            ).map(
              ([left, right]) =>
                new TableRow({
                  cantSplit: true,
                  children: [
                    new TableCell({
                      width: { size: 16, type: WidthType.PERCENTAGE },
                      shading: { type: ShadingType.CLEAR, fill: V2_HEX.surface, color: 'auto' },
                      margins: { top: 65, bottom: 65, left: 90, right: 90 },
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: left[0],
                              bold: true,
                              size: 14,
                              color: V2_HEX.slate,
                            }),
                          ],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: 34, type: WidthType.PERCENTAGE },
                      shading: { type: ShadingType.CLEAR, fill: V2_HEX.surface, color: 'auto' },
                      margins: { top: 65, bottom: 65, left: 90, right: 90 },
                      children: [
                        new Paragraph({
                          children: [new TextRun({ text: left[1], size: 18, color: V2_HEX.ink })],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: 16, type: WidthType.PERCENTAGE },
                      shading: { type: ShadingType.CLEAR, fill: V2_HEX.surface, color: 'auto' },
                      margins: { top: 65, bottom: 65, left: 90, right: 90 },
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: right[0],
                              bold: true,
                              size: 14,
                              color: V2_HEX.slate,
                            }),
                          ],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: 34, type: WidthType.PERCENTAGE },
                      shading: { type: ShadingType.CLEAR, fill: V2_HEX.surface, color: 'auto' },
                      margins: { top: 65, bottom: 65, left: 90, right: 90 },
                      children: [
                        new Paragraph({
                          children: [new TextRun({ text: right[1], size: 18, color: V2_HEX.ink })],
                        }),
                      ],
                    }),
                  ],
                }),
            ),
          }),
          makeHeading('01', 'Financial totals', 'COMPUTED FROM RECORDED EVENTS'),
          makeTable(
            ['Measure', 'Value', 'Calculation basis'],
            [
              [
                'Accepted change order amount',
                `${pack.currency} ${String(pack.totals.acceptedChangeOrderAmount)}`,
                `${String(acceptedCount)} accepted · ${String(rejectedCount)} rejected (deterministic)`,
              ],
              [
                'Unpaid unplanned hours',
                `${String(pack.totals.unpaidUnplannedHours)} hr(s)`,
                'Recorded unpaid hours',
              ],
              [
                'Paid unplanned hours',
                `${String(pack.totals.paidUnplannedHours)} hr(s)`,
                'Recorded paid hours',
              ],
              [
                'Total unplanned hours',
                `${String(pack.totals.totalUnplannedHours)} hr(s)`,
                'Paid + unpaid hours',
              ],
            ],
          ),
          makeHeading('02', 'Scope and change event log', 'CHRONOLOGICAL - OLDEST FIRST'),
          sortedEvents.length === 0
            ? new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: 'No events recorded in this date range.',
                    italics: true,
                    color: V2_HEX.muted,
                  }),
                ],
              })
            : makeTable(
                ['Timestamp', 'Event', 'Summary / source quote'],
                sortedEvents.map((ev) => [
                  formatReportDateTime(ev.timestampIso),
                  humanizeEventType(ev.type),
                  ev.quote ? `${ev.summary} — Quote: "${ev.quote}"` : ev.summary,
                ]),
              ),
          makeHeading('03', 'Commercial trace', 'RATE AND AMOUNT BY EVENT'),
          (() => {
            const pricedEvents = sortedEvents.filter(
              (ev) => ev.amount !== undefined || (isInternalAudit && ev.rateUsed !== undefined),
            );
            if (pricedEvents.length === 0) {
              return new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: 'No commercially priced change events recorded in this date range.',
                    italics: true,
                    color: V2_HEX.muted,
                  }),
                ],
              });
            }
            return makeTable(
              ['Event reference', 'Rate used', 'Amount'],
              pricedEvents.map((ev) => [
                `${ev.id} · ${humanizeEventType(ev.type)}`,
                isInternalAudit && ev.rateUsed !== undefined
                  ? `${pack.currency} ${String(ev.rateUsed)}/hr`
                  : 'Client-safe (hidden)',
                ev.amount !== undefined
                  ? `${pack.currency} ${String(ev.amount)}`
                  : 'To be confirmed',
              ]),
            );
          })(),
          makeHeading('04', 'Evidence notes', 'PROVENANCE AND LIMITATIONS'),
          new Paragraph({
            spacing: { after: 60 },
            text: `Date filter: ${dateRangeText}. ${String(sortedEvents.length)} recorded event(s) ordered oldest-first (${String(acceptedCount)} accepted, ${String(rejectedCount)} rejected, ${String(missingQuoteCount)} without attached quote). Missing quotes are not inferred or fabricated.`,
          }),
          makeHeading('05', 'Verification', 'RECORD INTEGRITY'),
          new Paragraph({
            spacing: { after: 60 },
            text: options.auditChainHead
              ? `Audit-chain head (SHA-256): ${options.auditChainHead} · Fingerprint: ${shortHashFingerprint(options.auditChainHead)}. Computed deterministically on this device.`
              : 'No SHA-256 audit-chain head is attached to this export. The visual seal does not constitute standalone cryptographic proof.',
          }),
        ];

        const footerLabel = isVerifiedRecord
          ? 'Verified with Briefora · Local-first'
          : 'Briefora · Local-first';
        const makeFooter = () =>
          new Footer({
            children: [
              new Paragraph({
                border: { top: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line } },
                spacing: { before: 80 },
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: `${footerLabel}  ·  Page `, size: 14, color: V2_HEX.muted }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 14, color: V2_HEX.muted }),
                  new TextRun({ text: ' of ', size: 14, color: V2_HEX.muted }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    size: 14,
                    color: V2_HEX.muted,
                  }),
                  new TextRun({ text: `  ·  ${docTypeTag}`, size: 14, color: V2_HEX.muted }),
                ],
              }),
            ],
          });

        const doc = new Document({
          sections: [
            {
              properties: {
                titlePage: true,
                page: {
                  size: { width: 11906, height: 16838 },
                  margin: { top: 1020, bottom: 1077, left: 964, right: 964 },
                },
              },
              headers: {
                first: new Header({ children: [new Paragraph({ text: '' })] }),
                default: new Header({
                  children: [
                    new Table({
                      width: { size: 100, type: WidthType.PERCENTAGE },
                      borders: {
                        ...noBorders,
                        bottom: { style: BorderStyle.SINGLE, size: 4, color: V2_HEX.line },
                      },
                      rows: [
                        new TableRow({
                          children: [
                            new TableCell({
                              children: [
                                new Paragraph({
                                  children: [
                                    new TextRun({
                                      text: 'BRIEFORA',
                                      bold: true,
                                      size: 14,
                                      color: V2_HEX.slate,
                                    }),
                                  ],
                                }),
                              ],
                            }),
                            new TableCell({
                              children: [
                                new Paragraph({
                                  alignment: AlignmentType.RIGHT,
                                  children: [
                                    new TextRun({
                                      text: docTypeTag,
                                      bold: true,
                                      size: 14,
                                      color: V2_HEX.slate,
                                    }),
                                  ],
                                }),
                              ],
                            }),
                          ],
                        }),
                      ],
                    }),
                  ],
                }),
              },
              footers: {
                first: makeFooter(),
                default: makeFooter(),
              },
              children,
            },
          ],
        });

        const blob = await Packer.toBlob(doc);
        const bytes = await blob.arrayBuffer();
        return new Uint8Array(bytes);
      };
    },
  };
}

function dimsRatio(dims: { width: number; height: number }): number {
  return dims.width / dims.height;
}
