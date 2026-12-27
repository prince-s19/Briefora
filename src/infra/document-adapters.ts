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

const BRAND_LOGO_URL = '/assets/brand/briefora_combination_transparent.png';
const BRAND_SYMBOL_URL = '/assets/brand/briefora_symbol_transparent.png';
const BRAND_LOGO_ASPECT_RATIO = 4968 / 1044;
const BRAND_SYMBOL_ASPECT_RATIO = 1008 / 1044;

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

  const [comboBytes, symbolBytes] = await Promise.all([
    resolveAssetBytes(BRAND_LOGO_URL, fontHooks?.loadBrandLogo),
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

  const palette: PdfPalette = {
    black: rgb(0.05, 0.05, 0.05),
    body: rgb(0.14, 0.14, 0.14),
    slate: rgb(0.32, 0.32, 0.32),
    ash: rgb(0.48, 0.48, 0.48),
    ruleDark: rgb(0.12, 0.12, 0.12),
    ruleHair: rgb(0.8, 0.8, 0.8),
    washFog: rgb(0.945, 0.945, 0.945),
    washAlt: rgb(0.98, 0.98, 0.98),
    white: rgb(1, 1, 1),
  };

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const margin = 46;
  const contentWidth = pageWidth - margin * 2;
  const snapshotSuffix =
    options.snapshotVersion !== undefined ? ` · Snapshot v${String(options.snapshotVersion)}` : '';
  const safeRunningTitle = `${runningTitle}${snapshotSuffix}`;
  const footerBrandText = coBrandStudio
    ? `${coBrandStudio} · Verified with Briefora`
    : 'Verified with Briefora · Local-first';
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
      symbolLogo,
      studioLogo,
      studioLogoAspect,
      signatureImage,
      signatureImageAspect,
    },
    pageWidth,
    pageHeight,
    margin,
    topMarginPage1: 42,
    topMarginRunning: 64,
    bottomMargin: 56,
    contentWidth,
    page: undefined as unknown as PDFPage,
    cursorY: pageHeight - 42,
    docTypeTag,
    runningTitle: safeRunningTitle,
    generatedLabel,
    footerBrandText,
    ...(watermarkLabel ? { watermarkLabel } : {}),
    sectionCounter: 0,
  };

  addPageToContext(ctx, true);
  return ctx;
}

/**
 * Draws the crisp Swiss editorial masthead on Page 1:
 * logo/co-branding bar, structural rule, monospace eyebrow + pill badge, bold title,
 * and 2-column metadata grid (Prepared For, Prepared By, Generated, Snapshot/Status).
 */
function drawEditorialMasthead(
  ctx: PdfRenderContext,
  options: ExportDocumentOptions,
  spec: {
    eyebrow: string;
    title: string;
    subtitle?: string;
    preparedFor: string;
    preparedBy: string;
    pillText?: string;
    rightMetaLabel: string;
    rightMetaValue: string;
  },
): void {
  const { palette, fonts, assets } = ctx;
  const coBrandStudio =
    options.coBranding?.enabled && options.coBranding.studioName.trim().length > 0
      ? options.coBranding.studioName.trim()
      : undefined;

  const topY = ctx.cursorY;
  let brandBarH = 0;

  if (coBrandStudio) {
    let leftX = ctx.margin;
    if (assets.studioLogo) {
      const maxH = 22;
      const drawW = Math.min(108, maxH * assets.studioLogoAspect);
      const drawH = drawW / assets.studioLogoAspect;
      ctx.page.drawImage(assets.studioLogo, {
        x: leftX,
        y: topY - drawH,
        width: drawW,
        height: drawH,
      });
      leftX += drawW + 8;
      brandBarH = Math.max(brandBarH, drawH);
    }
    drawMixedText(ctx.page, coBrandStudio, leftX, topY - 4, 12.5, 'sansBold', fonts, palette.black);
    brandBarH = Math.max(brandBarH, 22);

    const credit = 'Verified with Briefora';
    const creditW = measureMixedWidth(credit, 7, 'mono', fonts);
    drawMixedText(
      ctx.page,
      credit,
      ctx.pageWidth - ctx.margin - creditW,
      topY - 1,
      7,
      'mono',
      fonts,
      palette.ash,
    );
    if (assets.combinationLogo) {
      const logoH = 12;
      const logoW = logoH * BRAND_LOGO_ASPECT_RATIO;
      ctx.page.drawImage(assets.combinationLogo, {
        x: ctx.pageWidth - ctx.margin - logoW,
        y: topY - 11 - logoH,
        width: logoW,
        height: logoH,
      });
      brandBarH = Math.max(brandBarH, 24);
    }
  } else if (assets.combinationLogo) {
    const logoH = 18;
    const logoW = logoH * BRAND_LOGO_ASPECT_RATIO;
    ctx.page.drawImage(assets.combinationLogo, {
      x: ctx.margin,
      y: topY - logoH,
      width: logoW,
      height: logoH,
    });
    brandBarH = Math.max(brandBarH, logoH);

    if (spec.pillText) {
      const pillLabel = sanitizeLatinForWinAnsi(spec.pillText.toUpperCase());
      const pillW = fonts.monoBold.widthOfTextAtSize(pillLabel, 7.2) + 16;
      const pillH = 18;
      const pillX = ctx.pageWidth - ctx.margin - pillW;
      const pillY = topY - pillH;
      ctx.page.drawRectangle({
        x: pillX,
        y: pillY,
        width: pillW,
        height: pillH,
        color: palette.washFog,
        borderColor: palette.ruleDark,
        borderWidth: 0.85,
      });
      ctx.page.drawText(pillLabel, {
        x: pillX + 8,
        y: pillY + 6,
        size: 7.2,
        font: fonts.monoBold,
        color: palette.black,
      });
      brandBarH = Math.max(brandBarH, pillH);
    }
  }

  ctx.cursorY -= Math.max(brandBarH, 16) + 10;

  // Primary structural equator rule
  ctx.page.drawLine({
    start: { x: ctx.margin, y: ctx.cursorY },
    end: { x: ctx.pageWidth - ctx.margin, y: ctx.cursorY },
    thickness: 1.0,
    color: palette.ruleDark,
  });
  ctx.cursorY -= 14;

  // Eyebrow tag (left) + right-aligned secondary pill when co-branded
  drawMixedText(
    ctx.page,
    spec.eyebrow,
    ctx.margin,
    ctx.cursorY,
    7.6,
    'monoBold',
    fonts,
    palette.ash,
  );
  if (spec.pillText && coBrandStudio) {
    const pillLabel = sanitizeLatinForWinAnsi(spec.pillText.toUpperCase());
    const pillW = fonts.monoBold.widthOfTextAtSize(pillLabel, 7) + 12;
    const pillX = ctx.pageWidth - ctx.margin - pillW;
    ctx.page.drawRectangle({
      x: pillX,
      y: ctx.cursorY - 12,
      width: pillW,
      height: 15,
      color: palette.washFog,
      borderColor: palette.ruleDark,
      borderWidth: 0.7,
    });
    ctx.page.drawText(pillLabel, {
      x: pillX + 6,
      y: ctx.cursorY - 7.5,
      size: 7,
      font: fonts.monoBold,
      color: palette.black,
    });
  }
  ctx.cursorY -= 15;

  // Monumental title
  const titleLines = wrapTextMeasured(spec.title, ctx.contentWidth, 20, 'sansBold', fonts);
  for (const line of titleLines) {
    drawMixedText(ctx.page, line, ctx.margin, ctx.cursorY, 20, 'sansBold', fonts, palette.black);
    ctx.cursorY -= 24;
  }

  if (spec.subtitle) {
    ctx.cursorY -= 1;
    const subLines = wrapTextMeasured(spec.subtitle, ctx.contentWidth, 10.5, 'sans', fonts);
    for (const line of subLines) {
      drawMixedText(ctx.page, line, ctx.margin, ctx.cursorY, 10.5, 'sans', fonts, palette.slate);
      ctx.cursorY -= 14;
    }
  }

  ctx.cursorY -= 8;

  // 2-column archival metadata grid
  const gridH = 52;
  const halfW = ctx.contentWidth / 2;
  ctx.page.drawLine({
    start: { x: ctx.margin, y: ctx.cursorY },
    end: { x: ctx.pageWidth - ctx.margin, y: ctx.cursorY },
    thickness: 0.6,
    color: palette.ruleHair,
  });

  const drawMetaCell = (col: 0 | 1, row: 0 | 1, label: string, value: string) => {
    const x = ctx.margin + (col === 1 ? halfW + 12 : 0);
    const y = ctx.cursorY - 7 - row * 24;
    const maxW = halfW - 14;
    drawMixedText(ctx.page, label.toUpperCase(), x, y, 6.6, 'monoBold', fonts, palette.ash);
    const trimmed = wrapTextMeasured(value, maxW, 8.8, 'sansBold', fonts)[0] ?? value;
    drawMixedText(ctx.page, trimmed, x, y - 9.5, 8.8, 'sansBold', fonts, palette.body);
  };

  drawMetaCell(0, 0, 'Prepared For', spec.preparedFor);
  drawMetaCell(1, 0, 'Prepared By', spec.preparedBy);
  drawMetaCell(0, 1, 'Generated', ctx.generatedLabel);
  drawMetaCell(1, 1, spec.rightMetaLabel, spec.rightMetaValue);

  ctx.cursorY -= gridH;
  ctx.page.drawLine({
    start: { x: ctx.margin, y: ctx.cursorY },
    end: { x: ctx.pageWidth - ctx.margin, y: ctx.cursorY },
    thickness: 0.6,
    color: palette.ruleHair,
  });
  ctx.cursorY -= 14;
}

function drawRunningChromeOnAllPages(ctx: PdfRenderContext): void {
  const pages = ctx.pdfDoc.getPages();
  const totalPages = pages.length;
  const { palette, fonts, assets } = ctx;

  pages.forEach((p, idx) => {
    const pageNum = idx + 1;

    // Pages 2+: uniform running header with miniature official Briefora symbol + title + date
    if (pageNum >= 2) {
      let headerX = ctx.margin;
      const headerTop = ctx.pageHeight - 23;
      if (assets.symbolLogo) {
        const symH = 12;
        const symW = symH * BRAND_SYMBOL_ASPECT_RATIO;
        p.drawImage(assets.symbolLogo, {
          x: headerX,
          y: headerTop - symH,
          width: symW,
          height: symH,
        });
        headerX += symW + 7;
      }
      drawMixedText(
        p,
        ctx.runningTitle,
        headerX,
        headerTop - 2,
        7.6,
        'monoBold',
        fonts,
        palette.slate,
      );

      const rightText = ctx.watermarkLabel
        ? `${ctx.watermarkLabel}  ·  ${ctx.generatedLabel}`
        : ctx.generatedLabel;
      const rightW = measureMixedWidth(rightText, 6.8, 'mono', fonts);
      drawMixedText(
        p,
        rightText,
        ctx.pageWidth - ctx.margin - rightW,
        headerTop - 2.5,
        6.8,
        'mono',
        fonts,
        palette.ash,
      );

      p.drawLine({
        start: { x: ctx.margin, y: ctx.pageHeight - 44 },
        end: { x: ctx.pageWidth - ctx.margin, y: ctx.pageHeight - 44 },
        thickness: 0.5,
        color: palette.ruleHair,
      });
    }

    // Every page footer: hairline, brand left, centered Page X of Y, doc type right
    p.drawLine({
      start: { x: ctx.margin, y: 40 },
      end: { x: ctx.pageWidth - ctx.margin, y: 40 },
      thickness: 0.5,
      color: palette.ruleHair,
    });
    drawMixedText(p, ctx.footerBrandText, ctx.margin, 31, 7, 'mono', fonts, palette.ash);

    const pageLabel = `Page ${String(pageNum)} of ${String(totalPages)}`;
    const pageLabelW = fonts.mono.widthOfTextAtSize(pageLabel, 7.2);
    p.drawText(pageLabel, {
      x: (ctx.pageWidth - pageLabelW) / 2,
      y: 24,
      size: 7.2,
      font: fonts.mono,
      color: palette.slate,
    });

    const tagW = fonts.mono.widthOfTextAtSize(ctx.docTypeTag, 6.8);
    p.drawText(ctx.docTypeTag, {
      x: ctx.pageWidth - ctx.margin - tagW,
      y: 24,
      size: 6.8,
      font: fonts.mono,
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
  spaceBefore = 12,
  numbered = true,
): void {
  ctx.cursorY -= spaceBefore;
  ensureSpace(ctx, 30);
  const { palette, fonts } = ctx;

  let prefixX = ctx.margin;
  if (numbered) {
    ctx.sectionCounter += 1;
    const indexStr = String(ctx.sectionCounter).padStart(2, '0');
    drawMixedText(
      ctx.page,
      indexStr,
      prefixX,
      ctx.cursorY - 1.5,
      7.8,
      'monoBold',
      fonts,
      palette.ash,
    );
    prefixX += 20;
  }

  if (label.secondary) {
    const leftW = ctx.contentWidth * 0.48 - (prefixX - ctx.margin);
    const rightX = ctx.margin + ctx.contentWidth * 0.52;
    const rightW = ctx.contentWidth * 0.48;
    const leftLines = wrapTextMeasured(label.en, leftW, 10.5, 'sansBold', fonts);
    const rightLines = wrapTextMeasured(label.secondary, rightW, 9.5, 'sans', fonts);
    let ly = ctx.cursorY;
    for (const line of leftLines) {
      drawMixedText(ctx.page, line, prefixX, ly, 10.5, 'sansBold', fonts, palette.black);
      ly -= 13.5;
    }
    let ry = ctx.cursorY;
    for (const line of rightLines) {
      drawMixedText(ctx.page, line, rightX, ry, 9.5, 'sans', fonts, palette.slate);
      ry -= 13.5;
    }
    ctx.cursorY = Math.min(ly, ry) - 2;
  } else {
    drawMixedText(ctx.page, label.en, prefixX, ctx.cursorY, 10.5, 'sansBold', fonts, palette.black);
    ctx.cursorY -= 14.5;
  }

  ctx.page.drawLine({
    start: { x: ctx.margin, y: ctx.cursorY },
    end: { x: ctx.pageWidth - ctx.margin, y: ctx.cursorY },
    thickness: 0.75,
    color: palette.ruleDark,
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
 * Crisp Swiss table renderer: fog-wash header, alternating rows, horizontal hairlines only.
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
  const padX = 8;
  const padY = 6;

  const drawHeaderRow = () => {
    const headerH = 21;
    ensureSpace(ctx, headerH);
    const bottom = ctx.cursorY - headerH;
    ctx.page.drawRectangle({
      x: ctx.margin,
      y: bottom,
      width: ctx.contentWidth,
      height: headerH,
      color: palette.washFog,
    });
    ctx.page.drawLine({
      start: { x: ctx.margin, y: bottom },
      end: { x: ctx.pageWidth - ctx.margin, y: bottom },
      thickness: 0.75,
      color: palette.ruleDark,
    });
    let cx = ctx.margin;
    headers.forEach((h, i) => {
      const cw = colWidths[i] ?? 100;
      drawMixedText(
        ctx.page,
        h.toUpperCase(),
        cx + padX,
        ctx.cursorY - 6.5,
        7,
        'monoBold',
        fonts,
        palette.slate,
      );
      cx += cw;
    });
    ctx.cursorY = bottom;
  };

  drawHeaderRow();

  rows.forEach((cells, rowIdx) => {
    const wrappedCells = cells.map((cell, i) => {
      const cw = (colWidths[i] ?? 100) - padX * 2;
      const mainLines = wrapTextMeasured(cell.text, cw, 8.3, cell.style ?? 'sans', fonts);
      const subLines = cell.subtext ? wrapTextMeasured(cell.subtext, cw, 7.3, 'sans', fonts) : [];
      return { cell, mainLines, subLines };
    });
    const maxHeight = Math.max(
      18,
      ...wrappedCells.map(
        (wc) =>
          wc.mainLines.length * 11 + (wc.subLines.length > 0 ? wc.subLines.length * 9.8 + 2 : 0),
      ),
    );
    const rowH = maxHeight + padY * 2;

    if (ctx.cursorY - rowH < ctx.bottomMargin) {
      addPageToContext(ctx, false);
      drawHeaderRow();
    }

    const bottom = ctx.cursorY - rowH;
    if (rowIdx % 2 === 1) {
      ctx.page.drawRectangle({
        x: ctx.margin,
        y: bottom,
        width: ctx.contentWidth,
        height: rowH,
        color: palette.washAlt,
      });
    }

    let cx = ctx.margin;
    wrappedCells.forEach((wc, i) => {
      const cw = colWidths[i] ?? 100;
      let ty = ctx.cursorY - padY;
      for (const line of wc.mainLines) {
        const w = measureMixedWidth(line, 8.3, wc.cell.style ?? 'sans', fonts);
        const tx = wc.cell.align === 'right' ? cx + cw - padX - w : cx + padX;
        drawMixedText(ctx.page, line, tx, ty, 8.3, wc.cell.style ?? 'sans', fonts, palette.body);
        ty -= 11;
      }
      if (wc.subLines.length > 0) {
        ty -= 1.5;
        for (const sub of wc.subLines) {
          drawMixedText(ctx.page, sub, cx + padX, ty, 7.3, 'sans', fonts, palette.ash);
          ty -= 9.8;
        }
      }
      cx += cw;
    });

    ctx.page.drawLine({
      start: { x: ctx.margin, y: bottom },
      end: { x: ctx.pageWidth - ctx.margin, y: bottom },
      thickness: 0.45,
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
 * Tabular Pricing Summary Card for Proposal and Change Order PDFs.
 */
function drawPricingSummaryCard(
  ctx: PdfRenderContext,
  items: ReadonlyArray<{ label: string; value: string; muted?: boolean }>,
  totalLabel: string,
  totalValue: string,
  note?: string,
): void {
  const lineCount = items.length;
  const noteLines = note
    ? wrapTextMeasured(note, ctx.contentWidth - 28, 7.6, 'sans', ctx.fonts)
    : [];
  const cardH = 24 + lineCount * 15 + 32 + (noteLines.length > 0 ? noteLines.length * 10 + 6 : 0);
  ensureSpace(ctx, cardH + 10);

  const { palette, fonts } = ctx;
  const bottom = ctx.cursorY - cardH;

  ctx.page.drawRectangle({
    x: ctx.margin,
    y: bottom,
    width: ctx.contentWidth,
    height: cardH,
    color: palette.washFog,
    borderColor: palette.ruleDark,
    borderWidth: 0.8,
  });

  let ty = ctx.cursorY - 12;
  for (const row of items) {
    const style: LatinStyle = row.muted ? 'sans' : 'sansBold';
    const col = row.muted ? palette.slate : palette.body;
    drawMixedText(ctx.page, row.label, ctx.margin + 14, ty, 8.6, style, fonts, col);
    const valW = measureMixedWidth(row.value, 8.6, 'mono', fonts);
    drawMixedText(
      ctx.page,
      row.value,
      ctx.pageWidth - ctx.margin - 14 - valW,
      ty,
      8.6,
      'mono',
      fonts,
      col,
    );
    ty -= 15;
  }

  ctx.page.drawLine({
    start: { x: ctx.margin + 14, y: ty - 2 },
    end: { x: ctx.pageWidth - ctx.margin - 14, y: ty - 2 },
    thickness: 0.85,
    color: palette.ruleDark,
  });
  ty -= 12;

  drawMixedText(
    ctx.page,
    totalLabel.toUpperCase(),
    ctx.margin + 14,
    ty - 2,
    8.2,
    'monoBold',
    fonts,
    palette.slate,
  );
  const totW = measureMixedWidth(totalValue, 15.5, 'sansBold', fonts);
  drawMixedText(
    ctx.page,
    totalValue,
    ctx.pageWidth - ctx.margin - 14 - totW,
    ty + 2,
    15.5,
    'sansBold',
    fonts,
    palette.black,
  );
  ty -= 22;

  for (const line of noteLines) {
    drawMixedText(ctx.page, line, ctx.margin + 14, ty, 7.6, 'sans', fonts, palette.ash);
    ty -= 10;
  }

  ctx.cursorY = bottom - 12;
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

  // Center: Native Vector StampSeal (rotated dashed-ring Verified Seal)
  if (showSeal) {
    const sealCx = ctx.margin + partyColW + sealColW / 2;
    const sealCy = bottomY + sigAreaH / 2 + 8;
    drawVerifiedSeal(ctx, sealCx, sealCy, 28.5, {
      text: 'VERIFIED',
      subtext: 'QUOTE',
      footer: 'LOCAL RECORD',
      rotateDeg: -8,
    });
    const cap1 = 'Quote-backed local record;';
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
  const docTypeTag = options.proposalMode ? 'PROPOSAL' : 'PROJECT BRIEF';

  const ctx = await createPdfContext(
    collectBriefCorpus(brief, options, labels, provenance),
    options,
    docTypeTag,
    brief.projectTitle,
    watermarkLabel,
    options.generatedAtIso,
    fontHooks,
  );

  const coBrandStudio =
    options.coBranding?.enabled && options.coBranding.studioName.trim().length > 0
      ? options.coBranding.studioName.trim()
      : undefined;
  const titleLabel = options.proposalMode ? labels.proposalTitle : labels.briefTitle;
  const preparedFor = options.clientOrCompanyName?.trim() || brief.clientLabel;
  const preparedBy = options.freelancerName?.trim() || coBrandStudio || 'Independent Freelancer';
  const audienceLabel =
    options.audienceMode === 'internal_audit' ? 'Internal Audit' : 'Client-Safe';
  const snapshotText =
    options.snapshotVersion !== undefined
      ? `Snapshot v${String(options.snapshotVersion)} · ${audienceLabel}`
      : `Draft · ${audienceLabel}`;

  drawEditorialMasthead(ctx, options, {
    eyebrow: options.proposalMode ? 'PROPOSAL & QUOTATION SUMMARY' : 'VERIFIED PROJECT BRIEF',
    title: `${titleLabel.en}: ${brief.projectTitle}`,
    ...(titleLabel.secondary ? { subtitle: titleLabel.secondary } : {}),
    preparedFor,
    preparedBy,
    pillText: watermarkLabel ?? humanizeReadiness(brief.readiness),
    rightMetaLabel: 'Version & Audience',
    rightMetaValue: snapshotText,
  });

  drawScopeHealthCard(ctx, brief);

  if (options.proposalMode) {
    const risks = extractUnresolvedRisks(brief.checklist);
    const proposal = deriveProposalSummary({
      scopeConfirmed: brief.scopeConfirmed,
      unresolvedItems: risks.map((r) => r.label),
      paymentConfirmed: brief.paymentConfirmed,
      ...(options.quoteAmount !== undefined ? { totalConfirmedAmount: options.quoteAmount } : {}),
      ...(options.currency !== undefined ? { currency: options.currency } : {}),
      ...(options.validityNote !== undefined ? { validityNote: options.validityNote } : {}),
    });

    drawSectionHeading(ctx, labels.confirmedScope, 6);
    drawBulletList(ctx, proposal.fixedScope, labels.toBeConfirmed.combined);

    drawSectionHeading(
      ctx,
      { en: 'Optional Add-Ons (Unconfirmed)', combined: 'Optional Add-Ons (Unconfirmed)' },
      8,
    );
    drawBulletList(ctx, proposal.optionalAddOns, 'None');

    drawSectionHeading(ctx, labels.payment, 8);
    const milestoneItems: Array<{ label: string; value: string; muted?: boolean }> = [];
    if (options.paymentMilestones && options.paymentMilestones.length > 0) {
      for (const m of options.paymentMilestones) {
        const cur = m.currency ?? options.currency ?? '';
        milestoneItems.push({
          label: m.trigger ? `${m.label} (${m.trigger})` : m.label,
          value:
            m.amount !== undefined
              ? cur
                ? `${cur} ${String(m.amount)}`
                : String(m.amount)
              : 'TBD',
          muted: true,
        });
      }
    } else if (proposal.paymentTerms.length > 0) {
      for (const term of proposal.paymentTerms) {
        milestoneItems.push({ label: term, value: 'Confirmed', muted: true });
      }
    } else {
      milestoneItems.push({
        label: 'Payment schedule',
        value: labels.toBeConfirmed.en,
        muted: true,
      });
    }

    drawPricingSummaryCard(
      ctx,
      milestoneItems,
      'Quoted Total',
      proposal.totalLabel,
      `Validity: ${proposal.validityNote}`,
    );
  } else {
    drawSectionHeading(ctx, labels.confirmedScope, 6);
    drawBulletList(ctx, brief.scopeConfirmed, labels.toBeConfirmed.combined);

    drawSectionHeading(ctx, labels.payment, 8);
    drawBulletList(ctx, brief.paymentConfirmed, labels.toBeConfirmed.combined);

    drawSectionHeading(ctx, labels.timeline, 8);
    drawParagraph(ctx, brief.timeline || labels.toBeConfirmed.combined, { spaceAfter: 2 });

    drawSectionHeading(ctx, labels.clientResponsibilities, 8);
    drawBulletList(ctx, brief.clientResponsibilities, labels.toBeConfirmed.combined);

    drawSectionHeading(ctx, labels.styleNotes, 8);
    drawParagraph(ctx, brief.styleNotes || labels.toBeConfirmed.combined, { spaceAfter: 2 });

    drawSectionHeading(ctx, labels.otherTerms, 8);
    drawBulletList(ctx, brief.otherNotes, labels.toBeConfirmed.combined);
  }

  drawSectionHeading(ctx, labels.questions, 10);
  if (brief.questions.length === 0) {
    drawParagraph(ctx, 'No open questions remaining.', {
      style: 'sansItalic',
      color: ctx.palette.ash,
    });
  } else {
    brief.questions.forEach((q, idx) => {
      const suffix = q.impactsPriceOrDate ? '  [affects price or schedule]' : '';
      drawParagraph(ctx, `${String(idx + 1)}. ${q.question}${suffix}`, { spaceAfter: 2.5 });
    });
  }

  if (options.includeRisksBox) {
    drawUnresolvedRisksBox(ctx, brief, labels);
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

  const corpus = [
    pack.projectName,
    pack.clientLabel,
    ...pack.events.map((ev) => `${humanizeEventType(ev.type)} ${ev.summary} ${ev.quote ?? ''}`),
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
  );

  const coBrandStudio =
    options.coBranding?.enabled && options.coBranding.studioName.trim().length > 0
      ? options.coBranding.studioName.trim()
      : undefined;
  const preparedFor = options.clientOrCompanyName?.trim() || pack.clientLabel;
  const preparedBy = options.freelancerName?.trim() || coBrandStudio || 'Independent Freelancer';
  const audienceLabel = isInternalAudit ? 'Internal Audit' : 'Client-Safe';

  drawEditorialMasthead(ctx, options, {
    eyebrow: 'ARCHIVAL EVIDENCE PACK',
    title: `Evidence Pack: ${pack.projectName}`,
    preparedFor,
    preparedBy,
    pillText: watermarkLabel ?? `${String(pack.events.length)} Events`,
    rightMetaLabel: 'Audience & Scope',
    rightMetaValue: `${options.snapshotVersion !== undefined ? `Snapshot v${String(options.snapshotVersion)} · ` : ''}${audienceLabel}`,
  });

  drawSectionHeading(ctx, { en: 'Summary Totals', combined: 'Summary Totals' }, 4);
  const summaryRows: Array<{ label: string; value: string; muted?: boolean }> = [
    {
      label: 'Unpaid unplanned hours',
      value: `${String(pack.totals.unpaidUnplannedHours)} hr(s)`,
      muted: true,
    },
    {
      label: 'Paid unplanned hours',
      value: `${String(pack.totals.paidUnplannedHours)} hr(s)`,
      muted: true,
    },
    {
      label: 'Total unplanned hours',
      value: `${String(pack.totals.totalUnplannedHours)} hr(s)`,
      muted: true,
    },
  ];
  if (isInternalAudit) {
    summaryRows.unshift({
      label: 'Hourly rate',
      value: `${pack.currency} ${String(pack.hourlyRate)}/hr`,
      muted: true,
    });
  }
  drawPricingSummaryCard(
    ctx,
    summaryRows,
    'Accepted Change Orders',
    `${pack.currency} ${String(pack.totals.acceptedChangeOrderAmount)}`,
    pack.dateRange.fromIso || pack.dateRange.toIso
      ? `Period: ${pack.dateRange.fromIso ? formatReportDateTime(pack.dateRange.fromIso) : 'Project start'} to ${pack.dateRange.toIso ? formatReportDateTime(pack.dateRange.toIso) : 'Now'}`
      : 'Covers full recorded project timeline.',
  );

  drawSectionHeading(ctx, { en: 'Scope & Change Events', combined: 'Scope & Change Events' }, 6);
  if (pack.events.length === 0) {
    drawParagraph(ctx, 'No events recorded in this date range.', {
      style: 'sansItalic',
      color: ctx.palette.ash,
    });
  } else {
    const colDate = ctx.contentWidth * 0.22;
    const colEvent = ctx.contentWidth * 0.24;
    const colSummary = ctx.contentWidth * (isInternalAudit ? 0.38 : 0.41);
    const colAmount = ctx.contentWidth - colDate - colEvent - colSummary;

    drawEditorialTable(
      ctx,
      ['Date & Time', 'Event', 'Details & Source Quote', 'Amount'],
      [colDate, colEvent, colSummary, colAmount],
      pack.events.map((ev) => {
        const subParts: string[] = [];
        if (ev.quote) subParts.push(`Quote: "${ev.quote}"`);
        if (isInternalAudit && ev.rateUsed !== undefined) {
          subParts.push(`Rate: ${pack.currency} ${String(ev.rateUsed)}/hr`);
        }
        return [
          { text: formatReportDateTime(ev.timestampIso), style: 'mono' },
          { text: humanizeEventType(ev.type), style: 'sansBold' },
          {
            text: ev.summary,
            ...(subParts.length > 0 ? { subtext: subParts.join(' · ') } : {}),
          },
          {
            text: ev.amount !== undefined ? `${pack.currency} ${String(ev.amount)}` : '—',
            style: 'mono',
            align: 'right',
          },
        ];
      }),
    );
  }

  drawInternalAuditSection(ctx, options);

  if (options.auditChainHead && rawOptions?.includeQr !== false) {
    await drawQrVerificationStrip(ctx, {
      audit: {
        projectLabel: pack.projectName,
        chainHead: options.auditChainHead,
        amount: pack.totals.acceptedChangeOrderAmount,
      },
    });
  }

  if (options.includeSignOff) {
    const effectiveLang = resolveEffectiveBilingualLang(options.bilingualLang, [
      pack.projectName,
      pack.clientLabel,
      ...pack.events.map((ev) => `${ev.summary} ${ev.quote ?? ''}`),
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
  );

  const coBrandStudio =
    options.coBranding?.enabled && options.coBranding.studioName.trim().length > 0
      ? options.coBranding.studioName.trim()
      : undefined;
  const preparedFor = options.clientOrCompanyName?.trim() || order.clientLabel || 'Client';
  const preparedBy =
    options.freelancerName?.trim() || coBrandStudio || order.submitter || 'Freelancer';

  drawEditorialMasthead(ctx, mergedOptions, {
    eyebrow: `CHANGE ORDER  ·  ${order.id}`,
    title: `Change Order: ${order.id}`,
    subtitle: `Project: ${projectLabel}`,
    preparedFor,
    preparedBy,
    pillText: watermarkLabel,
    rightMetaLabel: 'Status & Audience',
    rightMetaValue: `${statusHuman} · ${isInternalAudit ? 'Internal Audit' : 'Client-Safe'}`,
  });

  drawSectionHeading(ctx, { en: 'Change Description', combined: 'Change Description' }, 4);
  drawParagraph(ctx, order.text, { size: 9.8, spaceAfter: 6 });

  drawSectionHeading(ctx, { en: 'Pricing Summary', combined: 'Pricing Summary' }, 6);
  const priceItems: Array<{ label: string; value: string; muted?: boolean }> = isInternalAudit
    ? [
        {
          label: `Estimated effort (${String(order.hours)} hr x ${order.currency} ${String(order.hourlyRate)}/hr)`,
          value: `${order.currency} ${String(order.hours * order.hourlyRate)}`,
          muted: true,
        },
        {
          label: 'Extra revision round fee',
          value: `${order.currency} ${String(order.extraRoundFee)}`,
          muted: true,
        },
        {
          label: 'Approval threshold limit',
          value: `${order.currency} ${String(order.approvalLimit)}`,
          muted: true,
        },
      ]
    : [
        {
          label: `Change order reference (${order.id})`,
          value: statusHuman,
          muted: true,
        },
      ];
  drawPricingSummaryCard(
    ctx,
    priceItems,
    'Total Change Order Amount',
    `${order.currency} ${String(order.amount)}`,
    'All totals are computed deterministically from your configured project rates.',
  );

  if (order.clientReplyEvidence) {
    drawSectionHeading(ctx, { en: 'Client Reply Evidence', combined: 'Client Reply Evidence' }, 6);
    drawParagraph(ctx, order.clientReplyEvidence, {
      style: 'sansItalic',
      size: 9.1,
      spaceAfter: 4,
    });
  }

  if (isInternalAudit) {
    drawSectionHeading(
      ctx,
      { en: 'Governance & Approval Audit', combined: 'Governance & Approval Audit' },
      6,
    );
    const govRows: Array<Array<{ text: string; style?: LatinStyle }>> = [
      [
        { text: 'Lifecycle State', style: 'sansBold' },
        { text: statusHuman, style: 'mono' },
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
          text: `${shortHashFingerprint(order.approvedTextHash)}  (${order.approvedTextHash})`,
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
      ['Record Field', 'Value'],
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

  if (chainHead && rawOptions?.includeQr !== false) {
    await drawQrVerificationStrip(ctx, {
      audit: {
        projectLabel,
        chainHead,
        state: watermarkLabel,
        amount: order.amount,
      },
    });
  }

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
      order.clientLabel ?? 'Client',
      getBilingualSectionLabels(effectiveLang),
    );
  }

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

        const logoBytes = await resolveAssetBytes(BRAND_LOGO_URL, fontHooks?.loadBrandLogo);
        const symbolBytes = await resolveAssetBytes(BRAND_SYMBOL_URL, fontHooks?.loadBrandSymbol);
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
          top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        };

        const thinBorders = {
          top: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
          left: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
          right: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
          insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
        };

        const makeHeading = (label: BilingualLabelPair) => {
          if (!label.secondary) {
            return new Paragraph({
              text: label.en,
              heading: HeadingLevel.HEADING_2,
              spacing: { before: 220, after: 80 },
            });
          }
          return new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: noBorders,
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    width: { size: 50, type: WidthType.PERCENTAGE },
                    children: [
                      new Paragraph({
                        spacing: { before: 160, after: 60 },
                        children: [new TextRun({ text: label.en, bold: true, size: 24 })],
                      }),
                    ],
                  }),
                  new TableCell({
                    width: { size: 50, type: WidthType.PERCENTAGE },
                    children: [
                      new Paragraph({
                        alignment: AlignmentType.RIGHT,
                        spacing: { before: 160, after: 60 },
                        children: [
                          new TextRun({ text: label.secondary, color: '444444', size: 21 }),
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
        ) => [
          makeHeading(label),
          ...(items.length > 0
            ? items.map((item) => new Paragraph({ text: item, bullet: { level: 0 } }))
            : [new Paragraph({ text: fallback })]),
        ];

        const headerBrandChildren: Array<
          InstanceType<typeof Paragraph> | InstanceType<typeof Table>
        > = [];
        if (coBrandStudio) {
          const leftRuns: Array<InstanceType<typeof ImageRun> | InstanceType<typeof TextRun>> = [];
          if (studioLogoBytes && studioDims) {
            const targetH = 28;
            const targetW = Math.min(120, Math.round(dimsRatio(studioDims) * targetH));
            leftRuns.push(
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
          leftRuns.push(new TextRun({ text: coBrandStudio, bold: true, size: 26 }));

          const rightRuns: Array<InstanceType<typeof ImageRun> | InstanceType<typeof TextRun>> = [
            new TextRun({ text: 'Verified with Briefora', size: 16, color: '525252' }),
          ];
          if (logoBytes) {
            rightRuns.push(
              new TextRun({ text: '  ' }),
              new ImageRun({
                data: logoBytes,
                type: 'png',
                transformation: {
                  width: 96,
                  height: Math.round(96 / BRAND_LOGO_ASPECT_RATIO),
                },
              }),
            );
          }

          headerBrandChildren.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              borders: noBorders,
              rows: [
                new TableRow({
                  children: [
                    new TableCell({
                      width: { size: 55, type: WidthType.PERCENTAGE },
                      children: [new Paragraph({ children: leftRuns })],
                    }),
                    new TableCell({
                      width: { size: 45, type: WidthType.PERCENTAGE },
                      children: [
                        new Paragraph({ alignment: AlignmentType.RIGHT, children: rightRuns }),
                      ],
                    }),
                  ],
                }),
              ],
            }),
          );
        } else if (logoBytes) {
          headerBrandChildren.push(
            new Paragraph({
              spacing: { after: 140 },
              children: [
                new ImageRun({
                  data: logoBytes,
                  type: 'png',
                  transformation: {
                    width: 152,
                    height: Math.round(152 / BRAND_LOGO_ASPECT_RATIO),
                  },
                }),
              ],
            }),
          );
        }

        const titleLabel = options.proposalMode ? labels.proposalTitle : labels.briefTitle;
        const preparedFor = options.clientOrCompanyName?.trim() || brief.clientLabel;
        const preparedBy = options.freelancerName?.trim() || coBrandStudio || 'Freelancer';

        const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [
          ...headerBrandChildren,
          new Paragraph({
            text: `${titleLabel.combined}: ${brief.projectTitle}`,
            heading: HeadingLevel.HEADING_1,
            spacing: { after: 100 },
          }),
          new Paragraph({
            children: [
              new TextRun({ text: 'Prepared For: ', bold: true }),
              new TextRun({ text: preparedFor }),
              new TextRun({ text: '  ·  Prepared By: ', bold: true }),
              new TextRun({ text: preparedBy }),
              new TextRun({ text: '  ·  Generated: ', bold: true }),
              new TextRun({ text: formatReportDateTime(options.generatedAtIso) }),
              ...(options.snapshotVersion !== undefined
                ? [
                    new TextRun({
                      text: `  ·  Snapshot v${String(options.snapshotVersion)}`,
                      color: '525252',
                    }),
                  ]
                : []),
            ],
            spacing: { after: 100 },
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: thinBorders,
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    shading: { type: ShadingType.CLEAR, fill: 'F2F2F2', color: 'auto' },
                    children: [
                      new Paragraph({
                        spacing: { before: 80, after: 80 },
                        children: [
                          new TextRun({
                            text: `Confirmed: ${String(health.confirmed)}  |  Unclear: ${String(health.unclear)}  |  Missing: ${String(health.missing)}  |  ${humanizeReadiness(health.readiness)}`,
                            bold: true,
                            size: 18,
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
            ...makeSection(
              labels.confirmedScope,
              proposal.fixedScope,
              labels.toBeConfirmed.combined,
            ),
            ...makeSection(
              { en: 'Optional Add-Ons (Unconfirmed)', combined: 'Optional Add-Ons (Unconfirmed)' },
              proposal.optionalAddOns,
              'None',
            ),
            ...makeSection(
              labels.payment,
              options.paymentMilestones && options.paymentMilestones.length > 0
                ? options.paymentMilestones.map((m) => {
                    const parts: string[] = [m.label];
                    if (m.trigger) parts.push(`Trigger: ${m.trigger}`);
                    if (m.amount !== undefined) {
                      const cur = m.currency ?? options.currency ?? '';
                      parts.push(cur ? `${cur} ${String(m.amount)}` : String(m.amount));
                    }
                    return parts.join(' | ');
                  })
                : proposal.paymentTerms,
              labels.toBeConfirmed.combined,
            ),
            new Paragraph({
              spacing: { before: 120, after: 40 },
              children: [
                new TextRun({ text: 'Quoted Total: ', bold: true }),
                new TextRun({ text: proposal.totalLabel }),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: 'Validity: ', bold: true, color: '525252' }),
                new TextRun({ text: proposal.validityNote, color: '525252' }),
              ],
            }),
          );
        } else {
          children.push(
            ...makeSection(
              labels.confirmedScope,
              brief.scopeConfirmed,
              labels.toBeConfirmed.combined,
            ),
            ...makeSection(labels.payment, brief.paymentConfirmed, labels.toBeConfirmed.combined),
            ...makeSection(
              labels.timeline,
              brief.timeline ? [brief.timeline] : [],
              labels.toBeConfirmed.combined,
            ),
            ...makeSection(
              labels.clientResponsibilities,
              brief.clientResponsibilities,
              labels.toBeConfirmed.combined,
            ),
            ...makeSection(
              labels.styleNotes,
              brief.styleNotes ? [brief.styleNotes] : [],
              labels.toBeConfirmed.combined,
            ),
            ...makeSection(labels.otherTerms, brief.otherNotes, labels.toBeConfirmed.combined),
          );
        }

        children.push(
          ...makeSection(
            labels.questions,
            brief.questions.map(
              (q, idx) =>
                `${String(idx + 1)}. ${q.question}${q.impactsPriceOrDate ? ' (affects price/date)' : ''}`,
            ),
            'None',
          ),
        );

        if (options.includeRisksBox) {
          children.push(makeHeading(labels.unresolvedRisks));
          if (risks.length === 0) {
            children.push(new Paragraph({ text: 'No unresolved Missing or Unclear items.' }));
          } else {
            children.push(
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                borders: thinBorders,
                rows: [
                  new TableRow({
                    children: ['Item', 'Status', 'Disposition'].map(
                      (col) =>
                        new TableCell({
                          shading: { type: ShadingType.CLEAR, fill: 'EAEAEA', color: 'auto' },
                          children: [
                            new Paragraph({ children: [new TextRun({ text: col, bold: true })] }),
                          ],
                        }),
                    ),
                  }),
                  ...risks.map(
                    (risk) =>
                      new TableRow({
                        children: [
                          new TableCell({
                            children: [
                              new Paragraph({
                                children: [new TextRun({ text: risk.label, bold: true })],
                              }),
                              ...(risk.quote
                                ? [
                                    new Paragraph({
                                      children: [
                                        new TextRun({
                                          text: `"${risk.quote}"`,
                                          color: '525252',
                                          size: 18,
                                        }),
                                      ],
                                    }),
                                  ]
                                : []),
                            ],
                          }),
                          new TableCell({
                            children: [
                              new Paragraph({
                                text:
                                  risk.status === 'unclear'
                                    ? labels.statusUnclear.combined
                                    : labels.statusMissing.combined,
                              }),
                            ],
                          }),
                          new TableCell({
                            children: [
                              new Paragraph({ text: labels.outOfScopeDisposition.combined }),
                            ],
                          }),
                        ],
                      }),
                  ),
                ],
              }),
            );
          }
        }

        if (options.audienceMode === 'internal_audit') {
          const dropped = options.droppedClaims ?? [];
          const conf = options.confidenceEntries ?? [];
          if (dropped.length > 0 || conf.length > 0) {
            children.push(
              new Paragraph({
                text: 'Internal Audit Details',
                heading: HeadingLevel.HEADING_2,
                spacing: { before: 220, after: 80 },
              }),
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
          children.push(makeHeading(labels.signOff));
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
                new TextRun({ text: options.revisionLimit ?? 'As confirmed above' }),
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
            new Paragraph({ text: `Date: ${formatReportDateTime(options.generatedAtIso)}` }),
          ];

          if (clientLinkQr) {
            children.push(
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                borders: thinBorders,
                rows: [
                  new TableRow({
                    children: [
                      new TableCell({
                        width: { size: 75, type: WidthType.PERCENTAGE },
                        children: sigParagraphs,
                      }),
                      new TableCell({
                        width: { size: 25, type: WidthType.PERCENTAGE },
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
                                color: '525252',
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
                rows: [new TableRow({ children: [new TableCell({ children: sigParagraphs })] })],
              }),
            );
          }
        }

        if (options.includeProvenance) {
          children.push(new Paragraph({ children: [new PageBreak()] }));
          children.push(makeHeading(labels.provenance));
          if (provenance.length === 0) {
            children.push(
              new Paragraph({ text: 'No confirmed quote-provenance entries recorded.' }),
            );
          } else {
            children.push(
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                borders: thinBorders,
                rows: [
                  new TableRow({
                    children: ['Claim', 'Verbatim Quote', 'Metadata'].map(
                      (col) =>
                        new TableCell({
                          shading: { type: ShadingType.CLEAR, fill: 'EAEAEA', color: 'auto' },
                          children: [
                            new Paragraph({ children: [new TextRun({ text: col, bold: true })] }),
                          ],
                        }),
                    ),
                  }),
                  ...provenance.map((entry) => {
                    const meta: string[] = [];
                    if (entry.spanStart != null && entry.spanEnd != null) {
                      meta.push(`Chars ${String(entry.spanStart)}-${String(entry.spanEnd)}`);
                    }
                    if (entry.channel) meta.push(`Channel: ${entry.channel}`);
                    if (entry.sender) meta.push(`Sender: ${entry.sender}`);
                    if (entry.timestamp) meta.push(`At: ${formatReportDateTime(entry.timestamp)}`);
                    return new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph({ text: entry.point })] }),
                        new TableCell({ children: [new Paragraph({ text: `"${entry.quote}"` })] }),
                        new TableCell({
                          children: [new Paragraph({ text: meta.join(' | ') || 'Verified' })],
                        }),
                      ],
                    });
                  }),
                ],
              }),
            );
          }
        }

        const runningHeaderRuns: Array<
          InstanceType<typeof ImageRun> | InstanceType<typeof TextRun>
        > = [];
        if (symbolBytes) {
          runningHeaderRuns.push(
            new ImageRun({
              data: symbolBytes,
              type: 'png',
              transformation: {
                width: 14,
                height: Math.round(14 / BRAND_SYMBOL_ASPECT_RATIO),
              },
            }),
            new TextRun({ text: '  ' }),
          );
        }
        runningHeaderRuns.push(
          new TextRun({
            text: `${brief.projectTitle}${options.snapshotVersion !== undefined ? ` · Snapshot v${String(options.snapshotVersion)}` : ''} · ${formatReportDateTime(options.generatedAtIso)}`,
            size: 16,
            color: '525252',
          }),
        );

        const doc = new Document({
          sections: [
            {
              properties: { titlePage: true },
              headers: {
                first: new Header({ children: [new Paragraph({ text: '' })] }),
                default: new Header({ children: [new Paragraph({ children: runningHeaderRuns })] }),
              },
              footers: {
                first: new Footer({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun({
                          text: `${coBrandStudio ? `${coBrandStudio} · ` : ''}Verified with Briefora  ·  Page `,
                          size: 16,
                          color: '666666',
                        }),
                        new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '666666' }),
                        new TextRun({ text: ' of ', size: 16, color: '666666' }),
                        new TextRun({
                          children: [PageNumber.TOTAL_PAGES],
                          size: 16,
                          color: '666666',
                        }),
                      ],
                    }),
                  ],
                }),
                default: new Footer({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun({
                          text: `${coBrandStudio ? `${coBrandStudio} · ` : ''}Verified with Briefora  ·  Page `,
                          size: 16,
                          color: '666666',
                        }),
                        new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '666666' }),
                        new TextRun({ text: ' of ', size: 16, color: '666666' }),
                        new TextRun({
                          children: [PageNumber.TOTAL_PAGES],
                          size: 16,
                          color: '666666',
                        }),
                      ],
                    }),
                  ],
                }),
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
