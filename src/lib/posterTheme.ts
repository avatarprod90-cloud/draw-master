import { useEffect, useState } from 'react';

export interface PosterTheme {
  hue: number;
  accentHue: number;
  canvasBg: string;
  canvasGradient: string;
  headerBg: string;
  headerBorder: string;
  sidebarBg: string;
  cardBg: string;
  innerCardBg: string;
  joinPanelBg: string;
  dockBg: string;
  dockActiveBg: string;
  dockIndicator: string;
  border: string;
  borderStrong: string;
  divider: string;
  primary: string;
  primarySoft: string;
  ringStroke: string;
  ringTrack: string;
  accentText: string;
  pillBg: string;
  pillBorder: string;
  pillShadow: string;
  activeChipBg: string;
  activeChipBorder: string;
  activeChipShadow: string;
  controlBg: string;
  controlHoverBg: string;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;

  if (d === 0) return [0, 0, l * 100];

  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  } else if (max === gn) {
    h = ((bn - rn) / d + 2) * 60;
  } else {
    h = ((rn - gn) / d + 4) * 60;
  }
  return [h, s * 100, l * 100];
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export function buildPosterTheme(hueInput: number, satInput = 72, accentHueInput = 45): PosterTheme {
  const h = Math.round(((hueInput % 360) + 360) % 360);
  const a = Math.round(((accentHueInput % 360) + 360) % 360);
  // Keep surface saturation controlled so dark cards stay rich without looking muddy or neon
  const surfSat = Math.round(clamp(satInput * 0.65, 36, 56));
  const brightSat = Math.round(clamp(satInput, 68, 92));

  return {
    hue: h,
    accentHue: a,
    canvasBg: `hsl(${h}, ${Math.min(60, surfSat + 8)}%, 5%)`,
    canvasGradient: [
      `radial-gradient(70% 45% at 62% -5%, hsla(${h}, ${brightSat}%, 46%, 0.34) 0%, hsla(${a}, 90%, 52%, 0.08) 46%, transparent 72%)`,
      `radial-gradient(50% 40% at 10% 95%, hsla(${h}, ${brightSat}%, 36%, 0.24) 0%, transparent 65%)`,
    ].join(', '),
    headerBg: `hsla(${h}, ${Math.min(62, surfSat + 10)}%, 6%, 0.9)`,
    headerBorder: `hsla(${h}, ${brightSat}%, 58%, 0.22)`,
    sidebarBg: `hsl(${h}, ${Math.min(62, surfSat + 8)}%, 6%)`,
    cardBg: `hsl(${h}, ${surfSat}%, 11%)`,
    innerCardBg: `hsl(${h}, ${Math.min(60, surfSat + 4)}%, 8%)`,
    joinPanelBg: `linear-gradient(to bottom, hsl(${h}, ${Math.min(64, surfSat + 8)}%, 14%), hsl(${h}, ${Math.min(62, surfSat + 6)}%, 9%), hsl(${h}, ${Math.min(64, surfSat + 8)}%, 6%))`,
    dockBg: `hsl(${h}, ${Math.min(60, surfSat + 6)}%, 7%)`,
    dockActiveBg: `hsl(${h}, ${surfSat}%, 15%)`,
    dockIndicator: `hsl(${h}, ${brightSat}%, 62%)`,
    border: `hsla(${h}, ${brightSat}%, 64%, 0.22)`,
    borderStrong: `hsla(${h}, ${brightSat}%, 66%, 0.45)`,
    divider: `hsla(${h}, ${brightSat}%, 68%, 0.14)`,
    primary: `hsl(${h}, ${brightSat}%, 60%)`,
    primarySoft: `hsl(${h}, ${Math.min(95, brightSat + 6)}%, 72%)`,
    ringStroke: `hsl(${h}, ${brightSat}%, 58%)`,
    ringTrack: `hsla(${h}, ${brightSat}%, 58%, 0.22)`,
    accentText: `hsl(${a}, 94%, 64%)`,
    pillBg: `linear-gradient(to bottom, hsl(${h}, ${Math.min(68, surfSat + 12)}%, 16%), hsl(${h}, ${Math.min(68, surfSat + 12)}%, 10%), hsl(${h}, ${Math.min(68, surfSat + 12)}%, 13%))`,
    pillBorder: `hsla(${h}, ${brightSat}%, 64%, 0.55)`,
    pillShadow: `inset 0 1px 0 hsla(${h}, ${brightSat}%, 78%, 0.35), 0 0 16px hsla(${h}, ${brightSat}%, 55%, 0.22)`,
    activeChipBg: `linear-gradient(to bottom, hsl(${h}, ${brightSat}%, 58%), hsl(${h}, ${brightSat}%, 44%))`,
    activeChipBorder: `hsl(${h}, 92%, 78%)`,
    activeChipShadow: `0 0 12px hsla(${h}, ${brightSat}%, 54%, 0.48)`,
    controlBg: `hsl(${h}, ${surfSat}%, 16%)`,
    controlHoverBg: `hsl(${h}, ${surfSat}%, 22%)`,
  };
}

export const DEFAULT_POSTER_THEME: PosterTheme = buildPosterTheme(220, 76, 45);

const themeCache = new Map<string, PosterTheme>();

export async function extractPosterTheme(posterUrl?: string | null): Promise<PosterTheme> {
  const src = posterUrl?.trim();
  if (!src) return DEFAULT_POSTER_THEME;

  const cached = themeCache.get(src);
  if (cached) return cached;

  return new Promise<PosterTheme>((resolve) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src) && !src.startsWith(window.location.origin)) {
      img.crossOrigin = 'anonymous';
    }

    img.onload = () => {
      try {
        const size = 48;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(DEFAULT_POSTER_THEME);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // 24 hue buckets (15 degrees each)
        const BUCKETS = 24;
        const bucketWeight = new Float64Array(BUCKETS);
        const bucketHueSum = new Float64Array(BUCKETS);
        const bucketSatSum = new Float64Array(BUCKETS);
        const perimeterWeight = new Float64Array(BUCKETS);

        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const idx = (y * size + x) * 4;
            const alpha = data[idx + 3];
            if (alpha < 128) continue;

            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const [h, s, l] = rgbToHsl(r, g, b);

            // Ignore near-black, near-white, and desaturated grays
            if (s < 24 || l < 8 || l > 82) continue;

            const isPerimeter = x < 10 || x >= size - 10 || y < 10 || y >= size - 10;
            // Weight saturated mid-dark backdrop pixels heavily; perimeter reflects poster backdrop
            const chromaBoost = (s / 100) * (1 - Math.abs(l - 42) / 55);
            const w = Math.max(0.1, chromaBoost) * (isPerimeter ? 2.6 : 1.0);

            const bucket = Math.floor(((h % 360) + 360) % 360 / 15) % BUCKETS;
            bucketWeight[bucket] += w;
            bucketHueSum[bucket] += h * w;
            bucketSatSum[bucket] += s * w;
            if (isPerimeter) {
              perimeterWeight[bucket] += w;
            }
          }
        }

        // Merge adjacent buckets subtly to stabilize hue selection
        let bestBucket = -1;
        let bestScore = -1;
        for (let i = 0; i < BUCKETS; i++) {
          const prev = (i - 1 + BUCKETS) % BUCKETS;
          const next = (i + 1) % BUCKETS;
          const localScore = bucketWeight[i] + 0.35 * (bucketWeight[prev] + bucketWeight[next]);
          if (localScore > bestScore) {
            bestScore = localScore;
            bestBucket = i;
          }
        }

        if (bestBucket < 0 || bestScore <= 0) {
          resolve(DEFAULT_POSTER_THEME);
          return;
        }

        let primaryBucket = bestBucket;
        const primaryHueApprox = primaryBucket * 15 + 7.5;

        // Betlink posters typically have gold/yellow title lettering (38–62 deg).
        // If gold/yellow edges out the stadium backdrop color, prefer the strongest non-gold
        // backdrop hue when it has strong perimeter presence.
        if (primaryHueApprox >= 36 && primaryHueApprox <= 64) {
          let altBucket = -1;
          let altScore = -1;
          for (let i = 0; i < BUCKETS; i++) {
            const hApprox = i * 15 + 7.5;
            if (hApprox >= 34 && hApprox <= 66) continue;
            const score = perimeterWeight[i] * 1.4 + bucketWeight[i] * 0.6;
            if (score > altScore) {
              altScore = score;
              altBucket = i;
            }
          }
          if (altBucket >= 0 && perimeterWeight[altBucket] > perimeterWeight[primaryBucket] * 0.55) {
            primaryBucket = altBucket;
          }
        }

        const primaryHue =
          bucketWeight[primaryBucket] > 0
            ? bucketHueSum[primaryBucket] / bucketWeight[primaryBucket]
            : primaryBucket * 15 + 7.5;
        const primarySat =
          bucketWeight[primaryBucket] > 0
            ? bucketSatSum[primaryBucket] / bucketWeight[primaryBucket]
            : 75;

        // Find secondary/accent hue at least 35 degrees away (defaults to gold 45°)
        let accentHue = 45;
        let bestAccentScore = 0;
        for (let i = 0; i < BUCKETS; i++) {
          const hApprox = i * 15 + 7.5;
          if (hueDistance(hApprox, primaryHue) < 35) continue;
          if (bucketWeight[i] > bestAccentScore) {
            bestAccentScore = bucketWeight[i];
            accentHue = bucketHueSum[i] / bucketWeight[i];
          }
        }
        // Keep gold/yellow accent when poster has warm gold highlights, or shift away if primary is already warm amber
        if (hueDistance(primaryHue, 45) < 28 && hueDistance(accentHue, primaryHue) < 35) {
          accentHue = 195;
        }

        const theme = buildPosterTheme(primaryHue, primarySat, accentHue);
        themeCache.set(src, theme);
        resolve(theme);
      } catch {
        resolve(DEFAULT_POSTER_THEME);
      }
    };

    img.onerror = () => {
      resolve(DEFAULT_POSTER_THEME);
    };

    img.src = src;
  });
}

export function usePosterTheme(posterUrl?: string | null): PosterTheme {
  const normalized = posterUrl?.trim() || '';
  const [theme, setTheme] = useState<PosterTheme>(() => {
    if (normalized && themeCache.has(normalized)) {
      return themeCache.get(normalized)!;
    }
    return DEFAULT_POSTER_THEME;
  });

  useEffect(() => {
    let cancelled = false;
    if (!normalized) {
      setTheme(DEFAULT_POSTER_THEME);
      return;
    }
    const cached = themeCache.get(normalized);
    if (cached) {
      setTheme(cached);
      return;
    }
    void extractPosterTheme(normalized).then((extracted) => {
      if (!cancelled) {
        setTheme(extracted);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [normalized]);

  return theme;
}
