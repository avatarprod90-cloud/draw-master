import { useEffect, useState, type SyntheticEvent } from 'react';

interface MeasuredImage {
  width: number;
  height: number;
  aspectRatio: number;
  fitMode: 'wide-banner' | 'landscape-fit' | 'portrait-fit';
}

function measureDimensions(width: number, height: number): MeasuredImage {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const ratio = w / h;
  let fitMode: MeasuredImage['fitMode'] = 'landscape-fit';
  if (ratio >= 2) fitMode = 'wide-banner';
  else if (ratio < 1.2) fitMode = 'portrait-fit';
  return { width: w, height: h, aspectRatio: ratio, fitMode };
}

interface SmartPosterProps {
  src?: string | null;
  alt: string;
  title?: string;
  subtitle?: string;
  badgeText?: string;
  variant?: 'hero' | 'card' | 'showcase';
  className?: string;
  onMeasured?: (info: MeasuredImage) => void;
}

export function SmartPoster({
  src,
  alt,
  title,
  subtitle,
  badgeText,
  variant = 'hero',
  className = '',
  onMeasured,
}: SmartPosterProps) {
  const [measured, setMeasured] = useState<MeasuredImage | null>(null);

  useEffect(() => {
    setMeasured(null);
  }, [src]);

  function handleLoad(e: SyntheticEvent<HTMLImageElement>) {
    const img = e.currentTarget;
    if (!img.naturalWidth || !img.naturalHeight) return;
    const info = measureDimensions(img.naturalWidth, img.naturalHeight);
    setMeasured(info);
    onMeasured?.(info);
  }

  const normalizedSrc = src?.trim() || '';
  if (!normalizedSrc) {
    if (variant === 'showcase') {
      return (
        <div
          aria-hidden="true"
          className={`absolute inset-0 overflow-hidden pointer-events-none ${className}`}
          style={{
            background:
              'radial-gradient(circle at 80% 35%, rgba(250, 204, 21, 0.16), transparent 42%), radial-gradient(circle at 35% 20%, rgba(56, 189, 248, 0.25), transparent 55%)',
          }}
        />
      );
    }
    const heightCls = variant === 'card' ? 'h-40 sm:h-44' : 'h-44 sm:h-60';
    return (
      <div
        aria-label={alt}
        className={`relative w-full ${heightCls} overflow-hidden flex flex-col justify-end p-5 bg-[#060E21] ${className}`}
        style={{
          backgroundImage:
            'radial-gradient(circle at 82% 24%, rgba(250, 204, 21, 0.18), transparent 45%), radial-gradient(circle at 18% 75%, rgba(56, 189, 248, 0.22), transparent 55%)',
        }}
      >
        <div className="relative z-10 space-y-1">
          {(badgeText || subtitle) && (
            <p className="text-[11px] font-mono-tabular font-semibold tracking-wider text-amber-300 uppercase">
              {[badgeText, subtitle].filter(Boolean).join(' · ')}
            </p>
          )}
          <p className="font-display text-lg sm:text-2xl font-extrabold text-white truncate">
            {title || alt}
          </p>
        </div>
      </div>
    );
  }

  const fitMode = measured?.fitMode ?? 'wide-banner';

  if (variant === 'card') {
    const isWide = fitMode === 'wide-banner' || !measured || measured.aspectRatio >= 1.65;
    return (
      <div className={`relative w-full h-48 sm:h-52 bg-slate-950 overflow-hidden ${className}`}>
        {!isWide && (
          <img
            src={normalizedSrc}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-45 pointer-events-none"
          />
        )}
        <img
          src={normalizedSrc}
          alt={alt}
          onLoad={handleLoad}
          referrerPolicy="no-referrer"
          className={`relative z-10 w-full h-full transition-all duration-300 ${
            isWide ? 'object-cover object-center opacity-90' : 'object-contain p-2 drop-shadow-xl'
          }`}
        />
      </div>
    );
  }

  if (variant === 'showcase') {
    const isWide = fitMode === 'wide-banner' || !measured || measured.aspectRatio >= 1.85;
    return (
      <div className={`absolute inset-0 overflow-hidden pointer-events-none ${className}`}>
        <img
          src={normalizedSrc}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className={`absolute inset-0 w-full h-full object-cover transition-all duration-300 ${
            isWide ? 'opacity-45 object-center' : 'scale-110 blur-2xl opacity-35'
          }`}
        />
        <div
          className={`absolute inset-0 z-[1] ${
            isWide
              ? 'bg-gradient-to-r from-[#050C1D]/95 via-[#071430]/82 to-[#050C1D]/35'
              : 'bg-gradient-to-r from-[#050C1D]/95 via-[#071430]/85 sm:via-[#071430]/65 to-[#050C1D]/25'
          }`}
        />
        {!isWide && (
          <div className="hidden sm:flex absolute inset-y-0 right-0 z-[2] w-[44%] items-center justify-end p-4">
            <img
              src={normalizedSrc}
              alt={alt}
              onLoad={handleLoad}
              referrerPolicy="no-referrer"
              className="h-full max-w-full object-contain rounded-xl border border-sky-400/30 shadow-2xl"
            />
          </div>
        )}
        {isWide && (
          <img
            src={normalizedSrc}
            alt={alt}
            onLoad={handleLoad}
            referrerPolicy="no-referrer"
            className="sr-only"
          />
        )}
      </div>
    );
  }

  const heightCls =
    fitMode === 'portrait-fit'
      ? 'h-64 sm:h-80'
      : fitMode === 'landscape-fit'
        ? 'h-56 sm:h-72'
        : 'h-44 sm:h-64';
  const isBanner = !measured || (measured.aspectRatio >= 2.05 && measured.aspectRatio <= 3.6);

  return (
    <div className={`relative w-full ${heightCls} bg-slate-950 overflow-hidden transition-all duration-300 ${className}`}>
      {!isBanner && (
        <>
          <img
            src={normalizedSrc}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover scale-115 blur-2xl opacity-45 pointer-events-none"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#050C1D]/70 via-transparent to-[#050C1D]/40 pointer-events-none" />
        </>
      )}
      <img
        src={normalizedSrc}
        alt={alt}
        onLoad={handleLoad}
        referrerPolicy="no-referrer"
        className={`relative z-10 w-full h-full transition-all duration-300 ${
          isBanner ? 'object-cover object-center' : 'object-contain p-2 sm:p-3 drop-shadow-2xl'
        }`}
      />
    </div>
  );
}
