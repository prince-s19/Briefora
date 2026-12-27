export type BrieforaBrandSurface = 'light' | 'dark' | 'auto';

export interface BrieforaBrandAssetMeta {
  readonly lightSrc: string;
  readonly lightFallbackSrc: string;
  readonly darkSrc: string;
  readonly darkFallbackSrc: string;
  readonly width: number;
  readonly height: number;
  readonly aspectRatio: number;
}

/**
 * Official Briefora Brand Kit assets copied unmodified from the approved light & dark brand kits.
 * Intrinsic dimensions match the shipped raster files exactly (no recoloring or inversion).
 */
export const BRIEFORA_BRAND_ASSETS = {
  combination: {
    lightSrc: '/assets/brand/briefora_combination_transparent.webp',
    lightFallbackSrc: '/assets/brand/briefora_combination_transparent.png',
    darkSrc: '/assets/brand/briefora_combination_white_transparent.webp',
    darkFallbackSrc: '/assets/brand/briefora_combination_white_transparent.png',
    width: 4968,
    height: 1044,
    aspectRatio: 4968 / 1044,
  },
  symbol: {
    lightSrc: '/assets/brand/briefora_symbol_transparent.webp',
    lightFallbackSrc: '/assets/brand/briefora_symbol_transparent.png',
    darkSrc: '/assets/brand/briefora_symbol_white_transparent.webp',
    darkFallbackSrc: '/assets/brand/briefora_symbol_white_transparent.png',
    width: 1008,
    height: 1044,
    aspectRatio: 1008 / 1044,
  },
  wordmark: {
    lightSrc: '/assets/brand/briefora_wordmark_transparent.webp',
    lightFallbackSrc: '/assets/brand/briefora_wordmark_transparent.png',
    darkSrc: '/assets/brand/briefora_wordmark_white_transparent.webp',
    darkFallbackSrc: '/assets/brand/briefora_wordmark_white_transparent.png',
    width: 3733,
    height: 1050,
    aspectRatio: 3733 / 1050,
  },
} as const satisfies Record<'combination' | 'symbol' | 'wordmark', BrieforaBrandAssetMeta>;

export interface BrieforaCombinationLogoProps {
  /** Rendered artwork height in CSS pixels (width scales proportionally). */
  height?: number;
  /** Surface mode: `'auto'` switches via CSS on `html[data-color-scheme]` / `html[data-theme]`. */
  surface?: BrieforaBrandSurface;
  className?: string;
  alt?: string;
}

export interface BrieforaSymbolProps {
  /** Rendered artwork height in CSS pixels (width scales proportionally). */
  size?: number;
  /** Surface mode: `'auto'` switches via CSS on `html[data-color-scheme]` / `html[data-theme]`. */
  surface?: BrieforaBrandSurface;
  className?: string;
  alt?: string;
}

export interface BrieforaWordmarkProps {
  /** Rendered artwork height in CSS pixels (width scales proportionally). */
  height?: number;
  /** Surface mode: `'auto'` switches via CSS on `html[data-color-scheme]` / `html[data-theme]`. */
  surface?: BrieforaBrandSurface;
  className?: string;
  alt?: string;
}

interface BrandArtworkProps {
  asset: BrieforaBrandAssetMeta;
  heightPx: number;
  surface: BrieforaBrandSurface;
  className?: string;
  alt: string;
}

function joinClasses(...parts: ReadonlyArray<string | undefined | false>): string {
  return parts.filter(Boolean).join(' ');
}

function BrandArtwork({ asset, heightPx, surface, className, alt }: BrandArtworkProps) {
  const isDecorative = alt === '';
  const sizeStyle = { height: heightPx, width: 'auto' } as const;

  if (surface === 'light') {
    return (
      <span className={joinClasses('briefora-brand', className)}>
        <img
          src={asset.lightSrc}
          width={asset.width}
          height={asset.height}
          alt={alt}
          aria-hidden={isDecorative || undefined}
          decoding="sync"
          loading="eager"
          draggable={false}
          className="briefora-brand-img"
          style={sizeStyle}
        />
      </span>
    );
  }

  if (surface === 'dark') {
    return (
      <span className={joinClasses('briefora-brand', className)}>
        <img
          src={asset.darkSrc}
          width={asset.width}
          height={asset.height}
          alt={alt}
          aria-hidden={isDecorative || undefined}
          decoding="sync"
          loading="eager"
          draggable={false}
          className="briefora-brand-img"
          style={sizeStyle}
        />
      </span>
    );
  }

  return (
    <span className={joinClasses('briefora-brand', 'briefora-brand-auto', className)}>
      <img
        src={asset.lightSrc}
        width={asset.width}
        height={asset.height}
        alt={alt}
        aria-hidden={isDecorative || undefined}
        decoding="sync"
        loading="eager"
        draggable={false}
        className="briefora-brand-img briefora-brand-light"
        style={sizeStyle}
      />
      <img
        src={asset.darkSrc}
        width={asset.width}
        height={asset.height}
        alt={alt}
        aria-hidden={isDecorative || undefined}
        decoding="sync"
        loading="eager"
        draggable={false}
        className="briefora-brand-img briefora-brand-dark"
        style={sizeStyle}
      />
    </span>
  );
}

/**
 * Official Briefora combination logo (emblem + wordmark).
 * Preserves the exact 4968x1044 aspect ratio (~4.76:1) without distortion or recoloring.
 */
export function BrieforaCombinationLogo({
  height = 28,
  surface = 'auto',
  className,
  alt = 'Briefora',
}: BrieforaCombinationLogoProps) {
  return (
    <BrandArtwork
      asset={BRIEFORA_BRAND_ASSETS.combination}
      heightPx={height}
      surface={surface}
      className={className}
      alt={alt}
    />
  );
}

/**
 * Official Briefora emblem symbol.
 * Preserves the exact 1008x1044 aspect ratio (~0.97:1) without distortion or recoloring.
 */
export function BrieforaSymbol({
  size = 28,
  surface = 'auto',
  className,
  alt = 'Briefora',
}: BrieforaSymbolProps) {
  return (
    <BrandArtwork
      asset={BRIEFORA_BRAND_ASSETS.symbol}
      heightPx={size}
      surface={surface}
      className={className}
      alt={alt}
    />
  );
}

/**
 * Official Briefora wordmark (text artwork only).
 * Preserves the exact 3733x1050 aspect ratio (~3.56:1) without distortion or recoloring.
 */
export function BrieforaWordmark({
  height = 36,
  surface = 'auto',
  className,
  alt = 'Briefora',
}: BrieforaWordmarkProps) {
  return (
    <BrandArtwork
      asset={BRIEFORA_BRAND_ASSETS.wordmark}
      heightPx={height}
      surface={surface}
      className={className}
      alt={alt}
    />
  );
}
