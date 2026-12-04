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
      ? 'w-16 h-16 p-3.5 border-[2.5px]'
      : size === 'sm'
        ? 'w-9 h-9 p-2 border-[1.5px]'
        : 'w-12 h-12 p-2.5 border-2';

  const titleClass =
    size === 'lg'
      ? 'text-2xl sm:text-[30px]'
      : size === 'sm'
        ? 'text-base'
        : 'text-xl sm:text-[22px]';

  const subtitleClass =
    size === 'lg'
      ? 'text-[10px] sm:text-[11px] tracking-[0.26em]'
      : size === 'sm'
        ? 'text-[8px] tracking-[0.2em]'
        : 'text-[9px] sm:text-[10px] tracking-[0.24em]';

  const blueStroke = tone === 'light' ? 'border-[#0035D5]' : 'border-[#1A68FF]';
  const blueBg = tone === 'light' ? 'bg-[#0035D5]' : 'bg-[#1A68FF]';
  const blueText = tone === 'light' ? 'text-[#0035D5]' : 'text-[#1A68FF]';
  const yellowText = tone === 'light' ? 'text-[#EAB308]' : 'text-[#FACB0F]';

  return (
    <div
      className={`select-none inline-flex items-center gap-3 ${
        centered ? 'flex-col text-center gap-2.5' : ''
      }`}
    >
      <div
        className={`${ringDims} ${blueStroke} rounded-full shrink-0 flex items-center justify-center bg-transparent`}
      >
        <img
          src="/assets/drawmaster-mark-transparent.png"
          alt="DRAWMASTER logo"
          className={`w-full h-full object-contain ${tone === 'dark' ? 'brightness-110' : ''}`}
        />
      </div>

      {!centered && (
        <div
          aria-hidden="true"
          className={`${size === 'lg' ? 'w-[2px]' : 'w-[1.5px]'} self-stretch my-1.5 ${blueBg}`}
        />
      )}

      <div className={centered ? 'text-center' : 'text-left'}>
        <span
          className={`font-display font-extrabold tracking-tight leading-none block ${titleClass}`}
        >
          <span className={blueText}>DRAW</span>
          <span className={yellowText}>MASTER</span>
        </span>
        {subtitle && (
          <span
            className={`block font-display font-bold uppercase mt-1.5 leading-none ${subtitleClass} ${
              tone === 'light' ? 'text-[#1E293B]' : 'text-slate-100/90'
            }`}
          >
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );
}
