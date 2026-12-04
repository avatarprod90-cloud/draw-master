interface TicketPackVisualProps {
  count: number;
  compact?: boolean;
}

interface FanLayer {
  translateX: number;
  translateY: number;
  rotate: number;
  zIndex: number;
}

function getFanLayers(count: number, compact: boolean): FanLayer[] {
  const scale = compact ? 0.85 : 1;
  if (count <= 1) {
    return [{ translateX: 0, translateY: 0, rotate: 0, zIndex: 1 }];
  }
  if (count === 2) {
    return [
      { translateX: -20 * scale, translateY: 2 * scale, rotate: -10, zIndex: 1 },
      { translateX: 20 * scale, translateY: 0, rotate: 10, zIndex: 2 },
    ];
  }
  if (count === 3) {
    return [
      { translateX: -30 * scale, translateY: 6 * scale, rotate: -13, zIndex: 1 },
      { translateX: 30 * scale, translateY: 6 * scale, rotate: 13, zIndex: 1 },
      { translateX: 0, translateY: -2 * scale, rotate: 0, zIndex: 10 },
    ];
  }
  return [
    { translateX: -40 * scale, translateY: 8 * scale, rotate: -16, zIndex: 1 },
    { translateX: -14 * scale, translateY: 1 * scale, rotate: -5, zIndex: 2 },
    { translateX: 14 * scale, translateY: 1 * scale, rotate: 5, zIndex: 3 },
    { translateX: 40 * scale, translateY: 8 * scale, rotate: 16, zIndex: 2 },
  ];
}

export function TicketPackVisual({ count, compact = false }: TicketPackVisualProps) {
  const normalizedCount = Math.max(1, Math.floor(count || 1));

  if (normalizedCount >= 5) {
    return (
      <div className="py-1 flex items-center justify-center">
        <img
          src="/assets/aistudio/ticket-pack-5x.png"
          alt={`${normalizedCount}x Holographic Ticket Pack`}
          className={`${
            compact ? 'h-32' : 'h-36 sm:h-40'
          } w-auto object-contain select-none pointer-events-none drop-shadow-[0_12px_24px_rgba(0,0,0,0.65)] transition-all duration-300`}
        />
      </div>
    );
  }

  const layers = getFanLayers(normalizedCount, compact);
  const heightCls = compact ? 'h-32' : 'h-36 sm:h-40';

  return (
    <div
      className={`my-1 relative ${heightCls} w-full flex items-center justify-center overflow-hidden`}
    >
      {layers.map((layer, idx) => (
        <img
          key={`${normalizedCount}-${idx}`}
          src="/assets/aistudio/ticket-single.png"
          alt={idx === 0 ? `${normalizedCount}x Holographic Ticket` : ''}
          aria-hidden={idx > 0}
          style={{
            transform: `translate(${layer.translateX}px, ${layer.translateY}px) rotate(${layer.rotate}deg)`,
            zIndex: layer.zIndex,
          }}
          className={`absolute ${heightCls} w-auto object-contain select-none pointer-events-none drop-shadow-[0_10px_20px_rgba(0,0,0,0.65)] transition-all duration-300`}
        />
      ))}
    </div>
  );
}
