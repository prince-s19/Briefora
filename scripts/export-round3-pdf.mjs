import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/**
 * Museum-grade Swiss editorial monochrome PDF exporter for Briefora reports.
 * Governed by `docs/report-design-philosophy.md` ("Verifiable Precision")
 * and the `canvas-design` skill workflow.
 *
 * Uses bundled OFL-1.1 TTF fonts from `scripts/fonts/`:
 *   - Instrument Sans (Regular, Bold, Italic)
 *   - IBM Plex Mono (Regular, Bold)
 * Zero bytes added to the web app bundle (`public/` / `dist/`).
 *
 * Rules:
 *   - Strictly monochrome archival palette (white paper, carbon black, graphite, ash, fog).
 *   - Architectural cover page + uniform running header/footer on interior pages.
 *   - Zero dates, timestamps, or deadlines injected.
 *
 * Usage:
 *   node scripts/export-round3-pdf.mjs [inputMd] [outputPdf]
 */

const DEFAULT_INPUT = 'reports/Briefora_Round3_Final_Report.md';
const DEFAULT_OUTPUT = 'reports/Briefora_Round3_Final_Report.pdf';

const PAGE_WIDTH = 595.28; // A4 portrait (pt)
const PAGE_HEIGHT = 841.89;
const MARGIN_LEFT = 48;
const MARGIN_RIGHT = 48;
const MARGIN_TOP = 64;
const MARGIN_BOTTOM = 54;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;

// Monochrome archival palette ("Verifiable Precision")
const INK_BLACK = rgb(0.03, 0.03, 0.03);
const INK_BODY = rgb(0.16, 0.16, 0.16);
const INK_MUTED = rgb(0.42, 0.42, 0.42);
const RULE_STRONG = rgb(0.08, 0.08, 0.08);
const RULE_LIGHT = rgb(0.8, 0.8, 0.8);
const RULE_HAIR = rgb(0.88, 0.88, 0.88);
const WASH_HEADER = rgb(0.945, 0.945, 0.945);
const WASH_ALT = rgb(0.978, 0.978, 0.978);
const WASH_CODE = rgb(0.962, 0.962, 0.962);

const FONT_DIR = path.resolve('scripts/fonts');
const LOGO_COMBO_PATH = path.resolve('public/assets/brand/briefora_combination_transparent.png');
const LOGO_SYMBOL_PATH = path.resolve('public/assets/brand/briefora_symbol_transparent.png');

const SAFE_CHAR_MAP = new Map([
  ['\u2014', '—'],
  ['\u2013', '–'],
  ['\u2012', '-'],
  ['\u2010', '-'],
  ['\u2018', "'"],
  ['\u2019', "'"],
  ['\u201C', '"'],
  ['\u201D', '"'],
  ['\u2026', '...'],
  ['\u2022', '·'],
  ['\u00A0', ' '],
  ['\u2192', '->'],
  ['\u2190', '<-'],
  ['\u2194', '<->'],
  ['\u2265', '>='],
  ['\u2264', '<='],
  ['\u2260', '!='],
  ['\u00D7', 'x'],
  ['\u20B9', 'INR '],
  ['\u2713', 'PASS'],
  ['\u2714', 'PASS'],
  ['\u2717', 'FAIL'],
  ['\u2718', 'FAIL'],
  ['\u26A0', 'WARN'],
]);

function normalizeText(input) {
  let out = '';
  for (const ch of String(input)) {
    const mapped = SAFE_CHAR_MAP.get(ch);
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    if (ch === '\t') {
      out += '  ';
    } else if (code >= 0x20 && code <= 0x7e) {
      out += ch;
    } else if (code >= 0xa0 && code <= 0xff) {
      out += ch;
    } else if (ch === '—' || ch === '–' || ch === '·') {
      out += ch;
    } else if (code >= 0x20) {
      out += '';
    }
  }
  return out;
}

function stripInlineMarkdown(text) {
  return normalizeText(
    text
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/_([^_]+)_/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim(),
  );
}

function parseTableRow(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => stripInlineMarkdown(cell));
}

function isTableSeparator(line) {
  return /^\|?[\s:-]+\|[\s|:-]*$/.test(line.trim());
}

function parseMarkdownBlocks(markdown) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (trimmed.length === 0) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(normalizeText(lines[i]));
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', lines: codeLines });
      continue;
    }

    if (/^([-*_]){3,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: stripInlineMarkdown(headingMatch[2]),
      });
      i += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(stripInlineMarkdown(lines[i].trim().replace(/^>\s?/, '')));
        i += 1;
      }
      blocks.push({ type: 'blockquote', text: quoteLines.join(' ') });
      continue;
    }

    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(trimmed);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim().length > 0) {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    const listMatch = trimmed.match(/^([-*+]|\d+\.)\s+(.*)$/);
    if (listMatch) {
      const items = [];
      while (i < lines.length) {
        const lt = lines[i].trim();
        const lm = lt.match(/^([-*+]|\d+\.)\s+(.*)$/);
        if (!lm) break;
        items.push({
          marker: /^\d+\./.test(lm[1]) ? lm[1] : '–',
          text: stripInlineMarkdown(lm[2]),
        });
        i += 1;
      }
      blocks.push({ type: 'list', items });
      continue;
    }

    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim().length > 0 &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('>') &&
      !/^([-*_]){3,}$/.test(lines[i].trim()) &&
      !/^([-*+]|\d+\.)\s+/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(stripInlineMarkdown(lines[i].trim()));
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
    } else {
      i += 1;
    }
  }

  return blocks;
}

function wrapText(text, font, fontSize, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines = [];
  let current = '';

  const breakLongToken = (token) => {
    const parts = [];
    let chunk = '';
    for (const ch of token) {
      const candidate = chunk + ch;
      if (chunk.length > 0 && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
        parts.push(chunk);
        chunk = ch;
      } else {
        chunk = candidate;
      }
    }
    if (chunk.length > 0) parts.push(chunk);
    return parts;
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      current = '';
    }
    if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
      current = word;
    } else {
      const parts = breakLongToken(word);
      for (let p = 0; p < parts.length - 1; p += 1) {
        lines.push(parts[p]);
      }
      current = parts[parts.length - 1] ?? '';
    }
  }
  if (current) lines.push(current);
  return lines;
}

function computeColumnWidths(headers, rows, totalWidth) {
  const count = headers.length;
  if (count === 0) return [];
  const minW = Math.min(48, totalWidth / count);
  const weights = headers.map((h, idx) => {
    let maxLen = Math.max(h.length, 6);
    for (const r of rows) {
      maxLen = Math.max(maxLen, (r[idx] ?? '').length);
    }
    return Math.min(54, maxLen);
  });
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const raw = weights.map((w) => Math.max(minW, (w / sum) * totalWidth));
  const rawSum = raw.reduce((a, b) => a + b, 0) || 1;
  return raw.map((w) => (w / rawSum) * totalWidth);
}

function drawDraftingCrosshair(page, cx, cy, size = 5) {
  page.drawLine({
    start: { x: cx - size, y: cy },
    end: { x: cx + size, y: cy },
    thickness: 0.45,
    color: RULE_LIGHT,
  });
  page.drawLine({
    start: { x: cx, y: cy - size },
    end: { x: cx, y: cy + size },
    thickness: 0.45,
    color: RULE_LIGHT,
  });
}

function extractTitleAndSubtitle(blocks) {
  const h1 = blocks.find((b) => b.type === 'heading' && b.level === 1);
  const title = h1 ? h1.text : 'Briefora Technical Report';
  const remaining = h1 ? blocks.filter((b) => b !== h1) : blocks;
  return { title, remaining };
}

export async function renderMarkdownToPdfBytes(markdown, options = {}) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);

  const loadFontOrFallback = async (fileName, fallback) => {
    const full = path.join(FONT_DIR, fileName);
    if (existsSync(full)) {
      const f = await doc.embedFont(readFileSync(full), { subset: false });
      // Prevent pdf-lib + fontkit 3.x OpenType fi/fl ligature advance-width gap ("fi rst" / "fl ow").
      const rawFont = f.embedder?.font;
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
      return f;
    }
    return doc.embedFont(fallback);
  };

  const fontSans = await loadFontOrFallback('InstrumentSans-Regular.ttf', StandardFonts.Helvetica);
  const fontBold = await loadFontOrFallback('InstrumentSans-Bold.ttf', StandardFonts.HelveticaBold);
  const fontItalic = await loadFontOrFallback(
    'InstrumentSans-Italic.ttf',
    StandardFonts.HelveticaOblique,
  );
  const fontMono = await loadFontOrFallback('IBMPlexMono-Regular.ttf', StandardFonts.Courier);
  const fontMonoBold = await loadFontOrFallback('IBMPlexMono-Bold.ttf', StandardFonts.CourierBold);

  let comboLogo = null;
  let symbolLogo = null;
  if (existsSync(LOGO_COMBO_PATH)) {
    try {
      comboLogo = await doc.embedPng(readFileSync(LOGO_COMBO_PATH));
    } catch {
      comboLogo = null;
    }
  }
  if (existsSync(LOGO_SYMBOL_PATH)) {
    try {
      symbolLogo = await doc.embedPng(readFileSync(LOGO_SYMBOL_PATH));
    } catch {
      symbolLogo = null;
    }
  }

  const allBlocks = parseMarkdownBlocks(markdown);
  const { title, remaining } = extractTitleAndSubtitle(allBlocks);

  // -------------------------------------------------------------------------
  // PAGE 1 — ARCHITECTURAL COVER FOLIO ("Verifiable Precision")
  // -------------------------------------------------------------------------
  const cover = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);

  // Subtle perimeter drafting crosshairs
  const tickInset = 28;
  drawDraftingCrosshair(cover, tickInset, PAGE_HEIGHT - tickInset, 6);
  drawDraftingCrosshair(cover, PAGE_WIDTH - tickInset, PAGE_HEIGHT - tickInset, 6);
  drawDraftingCrosshair(cover, tickInset, tickInset, 6);
  drawDraftingCrosshair(cover, PAGE_WIDTH - tickInset, tickInset, 6);

  // Top folio eyebrow bar
  cover.drawText('TEAM ZEROBUG  /  ROUND 3  /  ARCHIVAL REPORT', {
    x: MARGIN_LEFT,
    y: PAGE_HEIGHT - 64,
    size: 7.5,
    font: fontMonoBold,
    color: INK_MUTED,
  });
  cover.drawText('FOLIO 00', {
    x: PAGE_WIDTH - MARGIN_RIGHT - fontMono.widthOfTextAtSize('FOLIO 00', 7.5),
    y: PAGE_HEIGHT - 64,
    size: 7.5,
    font: fontMono,
    color: INK_MUTED,
  });
  cover.drawLine({
    start: { x: MARGIN_LEFT, y: PAGE_HEIGHT - 74 },
    end: { x: PAGE_WIDTH - MARGIN_RIGHT, y: PAGE_HEIGHT - 74 },
    thickness: 0.5,
    color: RULE_LIGHT,
  });

  // Official Briefora combination logo anchored cleanly
  if (comboLogo) {
    const h = 30;
    const w = h * (4968 / 1044);
    cover.drawImage(comboLogo, {
      x: MARGIN_LEFT,
      y: PAGE_HEIGHT - 150,
      width: w,
      height: h,
    });
  }

  // Subtle geometric index dots echoing verification & provenance rhythm
  const gridY = PAGE_HEIGHT - 252;
  for (let gx = 0; gx < 24; gx += 1) {
    cover.drawCircle({
      x: MARGIN_LEFT + gx * 12,
      y: gridY,
      size: gx % 6 === 0 ? 1.3 : 0.7,
      color: gx % 6 === 0 ? INK_BLACK : RULE_LIGHT,
    });
  }

  // Monumental title
  const titleLines = wrapText(title, fontBold, 34, CONTENT_WIDTH);
  let coverY = PAGE_HEIGHT - 306;
  for (const tl of titleLines) {
    cover.drawText(tl, {
      x: MARGIN_LEFT,
      y: coverY,
      size: 34,
      font: fontBold,
      color: INK_BLACK,
    });
    coverY -= 40;
  }

  // Subtitle
  const subtitle =
    options.subtitle ??
    'Local-first client brief and scope verifier. Every Confirmed requirement backed by an exact quote.';
  const subLines = wrapText(subtitle, fontSans, 12.5, CONTENT_WIDTH * 0.86);
  coverY -= 8;
  for (const sl of subLines) {
    cover.drawText(sl, {
      x: MARGIN_LEFT,
      y: coverY,
      size: 12.5,
      font: fontSans,
      color: INK_MUTED,
    });
    coverY -= 19;
  }

  // Equator hairline rule
  const eqY = 278;
  cover.drawLine({
    start: { x: MARGIN_LEFT, y: eqY },
    end: { x: PAGE_WIDTH - MARGIN_RIGHT, y: eqY },
    thickness: 1.0,
    color: RULE_STRONG,
  });

  // Compact archival metadata registry (zero dates/deadlines)
  const metaRows = [
    ['LIVE PRODUCT', 'https://usebriefora.vercel.app/ (no sign-in required)'],
    ['REPOSITORY', 'https://github.com/prince-s19/Briefora'],
    ['ARCHITECTURE', 'Browser-only core · AES-256-GCM per project · Stateless edge proxy'],
    ['COMMITMENTS', 'I-1 Governed Change Orders · I-2 Scope Agent · I-3 Intake & Ticket Pack'],
    ['DESIGN SYSTEM', 'Verifiable Precision · Instrument Sans + IBM Plex Mono · Monochrome'],
  ];
  let metaY = eqY - 28;
  for (const [k, v] of metaRows) {
    cover.drawText(k, {
      x: MARGIN_LEFT,
      y: metaY,
      size: 7.2,
      font: fontMonoBold,
      color: INK_MUTED,
    });
    cover.drawText(v, {
      x: MARGIN_LEFT + 112,
      y: metaY,
      size: 9.2,
      font: fontSans,
      color: INK_BODY,
    });
    metaY -= 20;
    cover.drawLine({
      start: { x: MARGIN_LEFT, y: metaY + 11 },
      end: { x: PAGE_WIDTH - MARGIN_RIGHT, y: metaY + 11 },
      thickness: 0.35,
      color: RULE_HAIR,
    });
  }

  // Cover bottom colophon
  cover.drawText(
    'Every unexecuted human, physical-device, or external check is reported plainly as NOT VERIFIED.',
    {
      x: MARGIN_LEFT,
      y: 62,
      size: 7.8,
      font: fontItalic,
      color: INK_MUTED,
    },
  );
  cover.drawText('NO DATES · NO FABRICATED METRICS · LOCAL-FIRST', {
    x: MARGIN_LEFT,
    y: 46,
    size: 7.0,
    font: fontMono,
    color: INK_MUTED,
  });

  // -------------------------------------------------------------------------
  // INTERIOR PAGES — UNIFORM SWISS EDITORIAL LAYOUT
  // -------------------------------------------------------------------------
  let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN_TOP;

  const ensureSpace = (needed) => {
    if (y - needed < MARGIN_BOTTOM) {
      page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = PAGE_HEIGHT - MARGIN_TOP;
      return true;
    }
    return false;
  };

  for (const block of remaining) {
    if (block.type === 'heading') {
      const sizes = { 1: 18, 2: 13.5, 3: 10.8, 4: 9.8, 5: 9.2, 6: 8.8 };
      const topGaps = { 1: 16, 2: 16, 3: 11, 4: 8, 5: 7, 6: 6 };
      const size = sizes[block.level] ?? 9.2;
      const lineHeight = size * 1.32;
      const lines = wrapText(block.text, fontBold, size, CONTENT_WIDTH);
      const totalH = lines.length * lineHeight + (block.level <= 2 ? 10 : 5);

      if (y < PAGE_HEIGHT - MARGIN_TOP - 2) {
        y -= topGaps[block.level] ?? 8;
      }
      ensureSpace(totalH + 28);

      // Subtle section index hairline above H2
      if (block.level === 2) {
        page.drawLine({
          start: { x: MARGIN_LEFT, y: y + 4 },
          end: { x: PAGE_WIDTH - MARGIN_RIGHT, y: y + 4 },
          thickness: 0.65,
          color: RULE_STRONG,
        });
        y -= 6;
      }

      for (const ln of lines) {
        page.drawText(ln, {
          x: MARGIN_LEFT,
          y: y - size,
          size,
          font: fontBold,
          color: INK_BLACK,
        });
        y -= lineHeight;
      }

      if (block.level === 1) {
        page.drawLine({
          start: { x: MARGIN_LEFT, y: y - 3 },
          end: { x: PAGE_WIDTH - MARGIN_RIGHT, y: y - 3 },
          thickness: 1.0,
          color: RULE_STRONG,
        });
        y -= 10;
      } else if (block.level === 2) {
        y -= 5;
      } else {
        y -= 3;
      }
      continue;
    }

    if (block.type === 'hr') {
      ensureSpace(14);
      y -= 6;
      page.drawLine({
        start: { x: MARGIN_LEFT, y },
        end: { x: PAGE_WIDTH - MARGIN_RIGHT, y },
        thickness: 0.45,
        color: RULE_LIGHT,
      });
      y -= 8;
      continue;
    }

    if (block.type === 'paragraph') {
      const size = 9.1;
      const lineHeight = 13.6;
      const lines = wrapText(block.text, fontSans, size, CONTENT_WIDTH);
      for (const ln of lines) {
        ensureSpace(lineHeight);
        page.drawText(ln, {
          x: MARGIN_LEFT,
          y: y - size,
          size,
          font: fontSans,
          color: INK_BODY,
        });
        y -= lineHeight;
      }
      y -= 5.5;
      continue;
    }

    if (block.type === 'blockquote') {
      const size = 9.0;
      const lineHeight = 13.2;
      const lines = wrapText(block.text, fontItalic, size, CONTENT_WIDTH - 16);
      const blockH = lines.length * lineHeight + 8;
      ensureSpace(blockH);
      const startY = y;
      y -= 4;
      for (const ln of lines) {
        page.drawText(ln, {
          x: MARGIN_LEFT + 12,
          y: y - size,
          size,
          font: fontItalic,
          color: INK_BODY,
        });
        y -= lineHeight;
      }
      y -= 4;
      page.drawLine({
        start: { x: MARGIN_LEFT + 2, y: startY },
        end: { x: MARGIN_LEFT + 2, y },
        thickness: 1.8,
        color: RULE_STRONG,
      });
      y -= 6;
      continue;
    }

    if (block.type === 'list') {
      const size = 8.9;
      const lineHeight = 13.0;
      for (const item of block.items) {
        const markerW = Math.max(12, fontMonoBold.widthOfTextAtSize(item.marker, size - 0.8) + 5);
        const lines = wrapText(item.text, fontSans, size, CONTENT_WIDTH - markerW - 2);
        ensureSpace(lineHeight);
        page.drawText(item.marker, {
          x: MARGIN_LEFT + 2,
          y: y - size,
          size: size - 0.5,
          font: item.marker === '–' ? fontSans : fontMonoBold,
          color: INK_MUTED,
        });
        for (const ln of lines) {
          ensureSpace(lineHeight);
          page.drawText(ln, {
            x: MARGIN_LEFT + markerW + 2,
            y: y - size,
            size,
            font: fontSans,
            color: INK_BODY,
          });
          y -= lineHeight;
        }
        y -= 1.5;
      }
      y -= 5;
      continue;
    }

    if (block.type === 'code') {
      const size = 7.4;
      const lineHeight = 10.6;
      const wrapped = [];
      for (const cl of block.lines) {
        if (cl.length === 0) {
          wrapped.push('');
        } else {
          wrapped.push(...wrapText(cl, fontMono, size, CONTENT_WIDTH - 16));
        }
      }
      y -= 3;
      let idx = 0;
      while (idx < wrapped.length) {
        ensureSpace(lineHeight + 10);
        const available = Math.floor((y - MARGIN_BOTTOM - 8) / lineHeight);
        const take = Math.max(1, Math.min(available, wrapped.length - idx));
        const slice = wrapped.slice(idx, idx + take);
        const boxH = slice.length * lineHeight + 10;
        page.drawRectangle({
          x: MARGIN_LEFT,
          y: y - boxH,
          width: CONTENT_WIDTH,
          height: boxH,
          color: WASH_CODE,
          borderColor: RULE_LIGHT,
          borderWidth: 0.45,
        });
        let cy = y - 5;
        for (const line of slice) {
          if (line.length > 0) {
            page.drawText(line, {
              x: MARGIN_LEFT + 8,
              y: cy - size,
              size,
              font: fontMono,
              color: INK_BODY,
            });
          }
          cy -= lineHeight;
        }
        y -= boxH + 6;
        idx += take;
      }
      continue;
    }

    if (block.type === 'table') {
      const colCount = block.headers.length;
      if (colCount === 0) continue;
      const colWidths = computeColumnWidths(block.headers, block.rows, CONTENT_WIDTH);
      const headerFontSize = 7.4;
      const cellFontSize = 7.8;
      const padX = 5.5;
      const padY = 4.5;
      const lineH = 10.6;

      const drawRow = (cells, isHeader, rowIndex) => {
        const font = isHeader ? fontMonoBold : fontSans;
        const size = isHeader ? headerFontSize : cellFontSize;
        const wrappedCols = cells.map((cell, cIdx) => {
          const text = isHeader ? String(cell).toUpperCase() : String(cell ?? '');
          return wrapText(text, font, size, Math.max(20, colWidths[cIdx] - padX * 2));
        });
        const maxLines = Math.max(1, ...wrappedCols.map((c) => c.length));
        const rowH = maxLines * lineH + padY * 2;

        if (y - rowH < MARGIN_BOTTOM) {
          page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
          y = PAGE_HEIGHT - MARGIN_TOP;
          if (!isHeader) {
            drawRow(block.headers, true, -1);
          }
        }

        const topY = y;
        const bottomY = y - rowH;

        if (isHeader) {
          page.drawRectangle({
            x: MARGIN_LEFT,
            y: bottomY,
            width: CONTENT_WIDTH,
            height: rowH,
            color: WASH_HEADER,
          });
          page.drawLine({
            start: { x: MARGIN_LEFT, y: topY },
            end: { x: PAGE_WIDTH - MARGIN_RIGHT, y: topY },
            thickness: 0.75,
            color: RULE_STRONG,
          });
        } else if (rowIndex % 2 === 1) {
          page.drawRectangle({
            x: MARGIN_LEFT,
            y: bottomY,
            width: CONTENT_WIDTH,
            height: rowH,
            color: WASH_ALT,
          });
        }

        let x = MARGIN_LEFT;
        for (let cIdx = 0; cIdx < colCount; cIdx += 1) {
          const lines = wrappedCols[cIdx] ?? [''];
          let ty = topY - padY;
          for (const ln of lines) {
            page.drawText(ln, {
              x: x + padX,
              y: ty - size,
              size,
              font,
              color: isHeader ? INK_BLACK : INK_BODY,
            });
            ty -= lineH;
          }
          x += colWidths[cIdx];
        }

        page.drawLine({
          start: { x: MARGIN_LEFT, y: bottomY },
          end: { x: PAGE_WIDTH - MARGIN_RIGHT, y: bottomY },
          thickness: isHeader ? 0.65 : 0.35,
          color: isHeader ? RULE_STRONG : RULE_HAIR,
        });

        y = bottomY;
      };

      y -= 4;
      drawRow(block.headers, true, -1);
      for (let rIdx = 0; rIdx < block.rows.length; rIdx += 1) {
        drawRow(block.rows[rIdx], false, rIdx);
      }
      y -= 8;
    }
  }

  // -------------------------------------------------------------------------
  // UNIFORM RUNNING CHROME (Pages 2+)
  // -------------------------------------------------------------------------
  const pages = doc.getPages();
  const totalPages = pages.length;

  for (let idx = 1; idx < totalPages; idx += 1) {
    const p = pages[idx];

    // Running header
    if (symbolLogo) {
      const sh = 11;
      const sw = sh * (1008 / 1044);
      p.drawImage(symbolLogo, {
        x: MARGIN_LEFT,
        y: PAGE_HEIGHT - 36,
        width: sw,
        height: sh,
      });
    }
    p.drawText('BRIEFORA  /  ROUND 3 FINAL REPORT', {
      x: MARGIN_LEFT + (symbolLogo ? 16 : 0),
      y: PAGE_HEIGHT - 34,
      size: 6.8,
      font: fontMonoBold,
      color: INK_MUTED,
    });
    const folioLabel = `FOLIO ${String(idx).padStart(2, '0')}`;
    p.drawText(folioLabel, {
      x: PAGE_WIDTH - MARGIN_RIGHT - fontMono.widthOfTextAtSize(folioLabel, 6.8),
      y: PAGE_HEIGHT - 34,
      size: 6.8,
      font: fontMono,
      color: INK_MUTED,
    });
    p.drawLine({
      start: { x: MARGIN_LEFT, y: PAGE_HEIGHT - 42 },
      end: { x: PAGE_WIDTH - MARGIN_RIGHT, y: PAGE_HEIGHT - 42 },
      thickness: 0.45,
      color: RULE_LIGHT,
    });

    // Running footer
    p.drawLine({
      start: { x: MARGIN_LEFT, y: 38 },
      end: { x: PAGE_WIDTH - MARGIN_RIGHT, y: 38 },
      thickness: 0.45,
      color: RULE_LIGHT,
    });
    p.drawText('VERIFIABLE PRECISION  ·  TEAM ZEROBUG', {
      x: MARGIN_LEFT,
      y: 25,
      size: 6.8,
      font: fontMono,
      color: INK_MUTED,
    });
    const pageLabel = `Page ${String(idx + 1)} of ${String(totalPages)}`;
    p.drawText(pageLabel, {
      x: (PAGE_WIDTH - fontMono.widthOfTextAtSize(pageLabel, 7.2)) / 2,
      y: 25,
      size: 7.2,
      font: fontMono,
      color: INK_BLACK,
    });
    const rLabel = 'LOCAL-FIRST · NO LOGIN';
    p.drawText(rLabel, {
      x: PAGE_WIDTH - MARGIN_RIGHT - fontMono.widthOfTextAtSize(rLabel, 6.8),
      y: 25,
      size: 6.8,
      font: fontMono,
      color: INK_MUTED,
    });
  }

  return doc.save();
}

async function main() {
  const inputPath = path.resolve(process.argv[2] ?? DEFAULT_INPUT);
  const outputPath = path.resolve(process.argv[3] ?? DEFAULT_OUTPUT);

  if (!existsSync(inputPath)) {
    console.error(`Input markdown file not found: ${inputPath}`);
    process.exit(1);
  }

  const markdown = readFileSync(inputPath, 'utf8');
  const pdfBytes = await renderMarkdownToPdfBytes(markdown);
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, pdfBytes);

  const checkDoc = await PDFDocument.load(pdfBytes);
  console.log(
    `Exported ${path.relative(process.cwd(), inputPath)} -> ${path.relative(process.cwd(), outputPath)} (${String(pdfBytes.byteLength)} bytes, ${String(checkDoc.getPageCount())} pages).`,
  );
}

const isCli =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
