interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  subtitle?: string;
  centered?: boolean;
  tone?: 'dark' | 'light';
}

export function BrandLogo({
  size = 'md',
  subtitle,
  centered = false,
  tone = 'dark',
}: BrandLogoProps) {
  const ringDims =
    size === 'lg'
      ? 'w-14 h-14 p-2.5 border-2'
      : size === 'sm'
        ? 'w-8 h-8 p-1.5 border-[1.5px]'
        : 'w-11 h-11 p-2 border-2';

  const titleClass =
    size === 'lg'
      ? 'text-2xl sm:text-[28px]'
      : size === 'sm'
        ? 'text-base'
        : 'text-xl';

  const subtitleClass =
    size === 'lg'
      ? 'text-[11px] tracking-[0.24em]'
      : size === 'sm'
        ? 'text-[9px] tracking-[0.18em]'
        : 'text-[10px] tracking-[0.22em]';

  return (
    <div
      className={`select-none inline-flex items-center gap-3 ${
        centered ? 'flex-col text-center gap-2.5' : ''
      }`}
    >
      <div
        className={`${ringDims} rounded-full shrink-0 flex items-center justify-center bg-transparent ${
          tone === 'light'
            ? 'border-[#0044cc]'
            : 'border-[#2563eb] shadow-[0_0_16px_-4px_rgba(37,99,235,0.55)]'
        }`}
      >
        <img
          src="/assets/drawmaster-mark-transparent.png"
          alt="DRAWMASTER logo"
          className="w-full h-full object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]"
        />
      </div>

      {!centered && (
        <div
          aria-hidden="true"
          className={`w-[1.5px] self-stretch my-1 ${
            tone === 'light' ? 'bg-[#0044cc]/70' : 'bg-[#2563eb]/80'
          }`}
        />
      )}

      <div className={centered ? 'text-center' : 'text-left'}>
        <span
          className={`font-display font-extrabold tracking-tight leading-none block ${titleClass}`}
        >
          <span className={tone === 'light' ? 'text-[#0044cc]' : 'text-[#2b74ff]'}>DRAW</span>
          <span className={tone === 'light' ? 'text-amber-600' : 'text-gold-3d'}>MASTER</span>
        </span>
        {subtitle && (
          <span
            className={`block font-display font-bold uppercase mt-1.5 leading-none ${subtitleClass} ${
              tone === 'light' ? 'text-slate-700' : 'text-slate-200/90'
            }`}
          >
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );
}
