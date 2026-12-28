import { useEffect, useState } from 'react';

// The spine of a book without its own spine photo takes its colour from the cover, so a shelf of
// books looks like the covers do, not like a set of eight fixed dyes. Anything that cannot be
// read (a cover host that blocks pixel access, a failed load) keeps the fixed colour.

/** Average of the pixels that carry colour (grey and near-white backgrounds count for little), as a deep spine tone. */
export function spineColorFromPixels(data: ArrayLike<number>): string | null {
  let r = 0;
  let g = 0;
  let b = 0;
  let weight = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if ((data[i + 3] ?? 0) < 200) continue;
    const [pr, pg, pb] = [data[i]!, data[i + 1]!, data[i + 2]!];
    const max = Math.max(pr, pg, pb);
    const min = Math.min(pr, pg, pb);
    const saturation = max === 0 ? 0 : (max - min) / max;
    // Colourful pixels lead; a flat grey page still counts a little.
    const w = 0.15 + saturation * saturation * 3;
    r += pr * w;
    g += pg * w;
    b += pb * w;
    weight += w;
  }
  if (weight === 0) return null;
  return deepen(r / weight, g / weight, b / weight);
}

/** Keeps the hue and drops the lightness into a band where cream lettering stays readable. */
export function deepen(r: number, g: number, b: number): string {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  const d = max - min;
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const l0 = (max + min) / 2;
  const s0 = d === 0 ? 0 : d / (1 - Math.abs(2 * l0 - 1));
  const l = Math.min(0.32, Math.max(0.17, l0 * 0.55));
  const s = Math.min(0.6, Math.max(0.2, s0 * 0.85));
  return `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;
}

const cache = new Map<string, string | null>();

/** The colour read from a cover, once loaded; null while loading or when it cannot be read. */
export function useCoverColor(url: string | null | undefined): string | null {
  const [color, setColor] = useState<string | null>(() => (url ? cache.get(url) ?? null : null));
  useEffect(() => {
    if (!url) {
      setColor(null);
      return;
    }
    if (cache.has(url)) {
      setColor(cache.get(url) ?? null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      let found: string | null = null;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 12;
        canvas.height = 16;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(img, 0, 0, 12, 16);
          found = spineColorFromPixels(ctx.getImageData(0, 0, 12, 16).data);
        }
      } catch {
        found = null; // a tainted canvas: the host does not allow reading the pixels
      }
      cache.set(url, found);
      if (!cancelled) setColor(found);
    };
    img.onerror = () => {
      cache.set(url, null);
    };
    img.src = url;
    return () => {
      cancelled = true;
    };
  }, [url]);
  return color;
}
