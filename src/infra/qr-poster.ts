/**
 * Lazy QR code, share link, and white-themed minimalist QR poster generator.
 * Uses dynamic `import('qrcode')` so zero bytes are added to the initial bundle.
 * Governing spec: BP §7 (F19), §13.2; Fig 7.
 */

export const DEFAULT_BRIEFORA_LOGO_URL = '/assets/brand/briefora_combination_transparent.png';
export const DEFAULT_BRIEFORA_SEAL_URL = '/assets/brand/briefora_holographic_seal.png';
export const QR_POSTER_WIDTH = 1080;
export const QR_POSTER_HEIGHT = 1440;

export interface QrPosterInput {
  url: string;
  projectName: string;
  clientName: string;
  freelancerName?: string;
  createdAtLabel?: string;
  logoUrl?: string;
  sealUrl?: string;
}

export interface QrPosterResult {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
}

export interface SharePosterOrLinkInput {
  blob: Blob;
  filename: string;
  title: string;
  text: string;
  url?: string;
}

export type SharePosterOutcome = 'shared' | 'downloaded' | 'cancelled';

export interface SharePosterChannelInput {
  url: string;
  projectName: string;
  clientName?: string;
  freelancerName?: string;
  createdAtLabel?: string;
  logoUrl?: string;
  filename?: string;
}

export interface SharePosterChannelResult {
  method: 'native_share' | 'download_and_open' | 'cancelled';
  posterCopied: boolean;
  posterFilename: string;
  shareUrl: string;
}

type QrCodeToDataUrlFn = (
  text: string,
  options?: {
    width?: number;
    margin?: number;
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
    color?: { dark?: string; light?: string };
  },
) => Promise<string>;

async function loadQrToDataUrl(): Promise<QrCodeToDataUrlFn> {
  const mod = (await import('qrcode')) as unknown as {
    toDataURL?: QrCodeToDataUrlFn;
    default?: { toDataURL?: QrCodeToDataUrlFn };
  };
  const fn = mod.toDataURL ?? mod.default?.toDataURL;
  if (typeof fn !== 'function') {
    throw new Error('QR code generator module failed to load.');
  }
  return fn;
}

/**
 * Generates a crisp PNG data URL for any client form URL (lazy loads `qrcode`).
 */
export async function generateQrDataUrl(url: string, size = 320): Promise<string> {
  const toDataURL = await loadQrToDataUrl();
  return toDataURL(url, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#111827',
      light: '#FFFFFF',
    },
  });
}

/**
 * Builds a concise pre-filled WhatsApp share URL (`https://wa.me/?text=...`).
 */
export function buildWhatsAppShareUrl(
  url: string,
  projectName: string,
  clientName?: string,
  freelancerName?: string,
): string {
  const cleanProject = projectName.trim() || 'your project';
  const greeting = clientName?.trim() ? `Hi ${clientName.trim()}, ` : '';
  const signOff = freelancerName?.trim() ? `\n— ${freelancerName.trim()}` : '';
  const message = `${greeting}please answer a few quick questions for "${cleanProject}":\n${url}${signOff}`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

/**
 * Builds a concise pre-filled `mailto:` URL for sending the clarification form link.
 */
export function buildEmailShareUrl(
  url: string,
  projectName: string,
  clientName?: string,
  freelancerName?: string,
): string {
  const cleanProject = projectName.trim() || 'Project Brief';
  const greeting = clientName?.trim() ? `Hi ${clientName.trim()},\n\n` : 'Hi,\n\n';
  const signOff = freelancerName?.trim() ? `\n\n— ${freelancerName.trim()}` : '';
  const subject = `Quick questions: ${cleanProject}`;
  const body = `${greeting}Please answer a few quick questions for "${cleanProject}" (no login needed):\n\n${url}${signOff}`;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error(`Failed to load image: ${src}`));
    };
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];

  const lines: string[] = [];
  let current = words[0] ?? '';

  for (let i = 1; i < words.length; i += 1) {
    const word = words[i] ?? '';
    const candidate = `${current} ${word}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length === maxLines) {
        const last = lines[maxLines - 1] ?? '';
        lines[maxLines - 1] = `${last.replace(/[.…]+$/, '')}…`;
        return lines;
      }
      current = word;
    }
  }

  lines.push(current);
  return lines;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Could not export QR poster PNG.'));
        }
      },
      'image/png',
      1,
    );
  });
}

/**
 * Renders a white-themed minimalist UPI-QR-poster style PNG (`1080×1440`) using
 * HTML `<canvas>` with the unmodified Briefora combination logo, crisp centered QR code,
 * project/client/freelancer labels, and verification footer.
 */
export async function renderQrPosterPng(input: QrPosterInput): Promise<QrPosterResult> {
  if (typeof document === 'undefined') {
    throw new Error('QR poster rendering requires a browser canvas.');
  }

  const width = QR_POSTER_WIDTH;
  const height = QR_POSTER_HEIGHT;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  const fontStack = '"Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  // Crisp pure white background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Outer minimalist hairline frame
  drawRoundedRect(ctx, 48, 48, width - 96, height - 96, 36);
  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Official unmodified combination logo preserving exact aspect ratio
  const logoSrc = input.logoUrl ?? DEFAULT_BRIEFORA_LOGO_URL;
  try {
    const logoImg = await loadImage(logoSrc);
    const natW = logoImg.naturalWidth || 1;
    const natH = logoImg.naturalHeight || 1;
    const scale = Math.min(440 / natW, 96 / natH);
    const drawW = Math.round(natW * scale);
    const drawH = Math.round(natH * scale);
    const logoX = Math.round((width - drawW) / 2);
    const logoY = Math.round(108 + (96 - drawH) / 2);
    ctx.drawImage(logoImg, logoX, logoY, drawW, drawH);
  } catch {
    ctx.fillStyle = '#111827';
    ctx.font = `700 44px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Briefora', width / 2, 156);
  }

  // Subtle top divider
  ctx.strokeStyle = '#ECEEF2';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(120, 238);
  ctx.lineTo(width - 120, 238);
  ctx.stroke();

  // Project Name (bold centered, up to 2 lines)
  ctx.fillStyle = '#111827';
  ctx.font = `700 48px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const titleLines = wrapCanvasText(
    ctx,
    input.projectName.trim() || 'Project Brief',
    width - 192,
    2,
  );
  let cursorY = 286;
  for (const line of titleLines) {
    ctx.fillText(line, width / 2, cursorY);
    cursorY += 60;
  }

  // Client Name & Freelancer Name
  const clientClean = input.clientName.trim();
  if (clientClean.length > 0) {
    ctx.fillStyle = '#374151';
    ctx.font = `500 30px ${fontStack}`;
    ctx.fillText(`For ${clientClean}`, width / 2, cursorY + 10);
    cursorY += 46;
  }

  const freelancerClean = input.freelancerName?.trim() ?? '';
  if (freelancerClean.length > 0) {
    ctx.fillStyle = '#6B7280';
    ctx.font = `400 24px ${fontStack}`;
    ctx.fillText(`Prepared by ${freelancerClean}`, width / 2, cursorY + 10);
    cursorY += 38;
  }

  const dateClean = input.createdAtLabel?.trim() ?? '';
  if (dateClean.length > 0) {
    ctx.fillStyle = '#9CA3AF';
    ctx.font = `400 20px ${fontStack}`;
    ctx.fillText(dateClean, width / 2, cursorY + 8);
  }

  // Centered crisp QR code inside clean hairline card frame
  const qrFrameSize = 620;
  const qrFrameX = Math.round((width - qrFrameSize) / 2);
  const qrFrameY = 508;

  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, qrFrameX, qrFrameY, qrFrameSize, qrFrameSize, 28);
  ctx.fill();
  ctx.strokeStyle = '#D1D5DB';
  ctx.lineWidth = 2;
  ctx.stroke();

  const qrSize = 548;
  const qrDataUrl = await generateQrDataUrl(input.url, qrSize);
  const qrImg = await loadImage(qrDataUrl);
  const qrX = Math.round((width - qrSize) / 2);
  const qrY = Math.round(qrFrameY + (qrFrameSize - qrSize) / 2);
  ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

  // Tilted official holographic seal stamped cleanly on the bottom-right corner of the QR frame
  const sealSrc = input.sealUrl ?? DEFAULT_BRIEFORA_SEAL_URL;
  try {
    const sealImg = await loadImage(sealSrc);
    const natW = sealImg.naturalWidth || 1;
    const natH = sealImg.naturalHeight || 1;
    const maxSealDim = 152;
    const scale = Math.min(maxSealDim / natW, maxSealDim / natH);
    const sealW = Math.round(natW * scale);
    const sealH = Math.round(natH * scale);
    const sealCenterX = qrFrameX + qrFrameSize - 18;
    const sealCenterY = qrFrameY + qrFrameSize - 8;

    ctx.save();
    ctx.translate(sealCenterX, sealCenterY);
    ctx.rotate((-12 * Math.PI) / 180);
    ctx.shadowColor = 'rgba(17, 24, 39, 0.16)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 4;
    ctx.drawImage(sealImg, -sealW / 2, -sealH / 2, sealW, sealH);
    ctx.restore();
  } catch {
    // Skip seal gracefully if image fails to load in offline/headless contexts.
  }

  // Primary instruction caption
  ctx.fillStyle = '#111827';
  ctx.font = `600 30px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('Scan to answer & confirm project brief', width / 2, 1172);

  // Subtle footer hairline divider
  ctx.strokeStyle = '#ECEEF2';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(160, 1264);
  ctx.lineTo(width - 160, 1264);
  ctx.stroke();

  // Trust footer
  ctx.fillStyle = '#6B7280';
  ctx.font = `500 22px ${fontStack}`;
  ctx.fillText('Verified locally with Briefora · No login required', width / 2, 1296);

  const blob = await canvasToPngBlob(canvas);
  const dataUrl = canvas.toDataURL('image/png');

  return {
    blob,
    dataUrl,
    width,
    height,
  };
}

/**
 * Triggers a clean browser file download for any Blob (e.g. QR poster PNG).
 */
export function downloadBlobAsFile(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new Error('File download requires a browser environment.');
  }
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1_000);
}

/**
 * Shares the QR poster PNG using the Web Share API when supported, falling back
 * to a direct PNG download on desktop / unsupported browsers.
 */
export async function sharePosterOrLink(
  input: SharePosterOrLinkInput,
): Promise<SharePosterOutcome> {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  if (nav && typeof nav.share === 'function') {
    try {
      const file =
        typeof File === 'function'
          ? new File([input.blob], input.filename, { type: 'image/png' })
          : null;

      if (file && typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
        await nav.share({
          title: input.title,
          text: input.text,
          ...(input.url ? { url: input.url } : {}),
          files: [file],
        });
        return 'shared';
      }

      await nav.share({
        title: input.title,
        text: input.text,
        ...(input.url ? { url: input.url } : {}),
      });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to clean download fallback.
    }
  }

  downloadBlobAsFile(input.blob, input.filename);
  return 'downloaded';
}

function buildPosterFilename(projectName: string): string {
  const slug = projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'briefora'}-client-form-qr.png`;
}

/**
 * Best-effort copies a PNG poster Blob to the system clipboard using `ClipboardItem`.
 * Returns `false` cleanly when unsupported or blocked by browser permissions.
 */
export async function tryCopyPosterImageToClipboard(blob: Blob): Promise<boolean> {
  try {
    const clip =
      typeof navigator !== 'undefined' ? (navigator.clipboard as Clipboard | undefined) : undefined;
    if (!clip || typeof clip.write !== 'function' || typeof ClipboardItem === 'undefined') {
      return false;
    }
    const item = new ClipboardItem({ 'image/png': blob });
    await clip.write([item]);
    return true;
  } catch {
    return false;
  }
}

async function sharePosterThroughChannel(
  input: SharePosterChannelInput,
  channel: 'whatsapp' | 'email',
): Promise<SharePosterChannelResult> {
  const cleanProject = input.projectName.trim() || 'Project Brief';
  const posterFilename = input.filename?.trim() || buildPosterFilename(cleanProject);
  const shareUrl =
    channel === 'whatsapp'
      ? buildWhatsAppShareUrl(input.url, cleanProject, input.clientName, input.freelancerName)
      : buildEmailShareUrl(input.url, cleanProject, input.clientName, input.freelancerName);

  const greeting = input.clientName?.trim() ? `Hi ${input.clientName.trim()}, ` : '';
  const signOff = input.freelancerName?.trim() ? `\n— ${input.freelancerName.trim()}` : '';
  const shareText = `${greeting}please answer a few quick questions for "${cleanProject}":\n${input.url}${signOff}`;

  const poster = await renderQrPosterPng({
    url: input.url,
    projectName: cleanProject,
    clientName: input.clientName ?? '',
    ...(input.freelancerName !== undefined ? { freelancerName: input.freelancerName } : {}),
    ...(input.createdAtLabel !== undefined ? { createdAtLabel: input.createdAtLabel } : {}),
    ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
  });

  const nav = typeof navigator !== 'undefined' ? navigator : null;
  if (nav && typeof nav.share === 'function' && typeof File === 'function') {
    const file = new File([poster.blob], posterFilename, { type: 'image/png' });
    if (typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
      try {
        await nav.share({
          title: `Quick questions: ${cleanProject}`,
          text: shareText,
          files: [file],
        });
        return {
          method: 'native_share',
          posterCopied: false,
          posterFilename,
          shareUrl,
        };
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return {
            method: 'cancelled',
            posterCopied: false,
            posterFilename,
            shareUrl,
          };
        }
        // Fall through to honest desktop download + open fallback.
      }
    }
  }

  downloadBlobAsFile(poster.blob, posterFilename);
  const posterCopied = await tryCopyPosterImageToClipboard(poster.blob);

  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(shareUrl, '_blank', 'noopener,noreferrer');
  }

  return {
    method: 'download_and_open',
    posterCopied,
    posterFilename,
    shareUrl,
  };
}

/**
 * Shares the white QR Poster PNG + concise WhatsApp message & compact `#q=` link.
 * Uses native Web Share with files when supported; otherwise downloads (and copies)
 * the poster PNG and opens `wa.me` in a new tab.
 */
export function shareViaWhatsAppWithPoster(
  input: SharePosterChannelInput,
): Promise<SharePosterChannelResult> {
  return sharePosterThroughChannel(input, 'whatsapp');
}

/**
 * Shares the white QR Poster PNG + concise email message & compact `#q=` link.
 * Uses native Web Share with files when supported; otherwise downloads (and copies)
 * the poster PNG and opens `mailto:`.
 */
export function shareViaEmailWithPoster(
  input: SharePosterChannelInput,
): Promise<SharePosterChannelResult> {
  return sharePosterThroughChannel(input, 'email');
}
