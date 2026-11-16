// Canvas image processing for the image widget: edge cropping and chroma-key
// background removal.
//
// Pure canvas arithmetic — no model, no service, no cost. Crop runs first (the
// draw copies only the kept region), then keying makes pixels within a
// tolerance of the key colour transparent, with a softness band that feathers
// the edge. Each (image, settings) pair is processed ONCE per session and
// cached as an object URL, so kiosks never re-pay the work.
//
// Canvas rules: exporting pixels requires the image to be same-origin or
// CORS-clean. In the HA panel, cached images (/dashable_files/images/…) are
// same-origin. In the web app, cross-origin images fall back to the
// /api/image-proxy route (same-origin stream). If every source taints the
// canvas, we return null and the caller shows the original image unprocessed.

'use client';

import { useEffect, useMemo, useState } from 'react';

export interface ChromaKeySettings {
  color: string;      // hex key colour, e.g. '#00ff00'
  tolerance: number;  // 0–100: how far from the key colour still counts
  softness: number;   // 0–100: feather band beyond the tolerance edge
}

export interface CropSettings {
  top: number;    // 0–49: percent trimmed from each edge
  right: number;
  bottom: number;
  left: number;
}

export interface ImageProcessSettings {
  crop?: CropSettings | null;
  key?: ChromaKeySettings | null;
}

const resultCache = new Map<string, Promise<string | null>>();

const hexToRgb = (hex: string): [number, number, number] => {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim());
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 255, 0];
};

const loadImage = (src: string, anonymous: boolean): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    if (anonymous) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load failed'));
    img.src = src;
  });

const isCrossOrigin = (src: string): boolean => {
  try {
    return new URL(src, window.location.href).origin !== window.location.origin;
  } catch {
    return false;
  }
};

const clampPct = (v: number | undefined, max = 49): number =>
  Math.min(max, Math.max(0, v ?? 0));

const processPixels = (img: HTMLImageElement, settings: ImageProcessSettings): Promise<string | null> =>
  new Promise((resolve) => {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w < 1 || h < 1) { resolve(null); return; }

    // Crop first: copy only the kept region so the output image IS the crop —
    // fit/scale/gradient then operate on the cropped image naturally.
    const crop = settings.crop;
    const sx = Math.round((clampPct(crop?.left) / 100) * w);
    const sy = Math.round((clampPct(crop?.top) / 100) * h);
    const sw = Math.max(1, w - sx - Math.round((clampPct(crop?.right) / 100) * w));
    const sh = Math.max(1, h - sy - Math.round((clampPct(crop?.bottom) / 100) * h));

    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d', { willReadFrequently: !!settings.key });
    if (!ctx) { resolve(null); return; }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

    if (settings.key) {
      let imageData: ImageData;
      try {
        imageData = ctx.getImageData(0, 0, sw, sh);
      } catch {
        resolve(null); // tainted canvas — caller tries the next source or gives up
        return;
      }

      const [kr, kg, kb] = hexToRgb(settings.key.color);
      // Distances live on the RGB euclidean scale (0..441). Tolerance covers
      // 0..~255 of it so 100% keys anything remotely close; softness feathers
      // up to ~128 beyond that.
      const tol = (Math.min(100, Math.max(0, settings.key.tolerance)) / 100) * 255;
      const soft = (Math.min(100, Math.max(0, settings.key.softness)) / 100) * 128;

      const data = imageData.data;
      for (let i = 0; i < data.length; i += 4) {
        const dr = data[i] - kr;
        const dg = data[i + 1] - kg;
        const db = data[i + 2] - kb;
        const dist = Math.sqrt(dr * dr + dg * dg + db * db);
        if (dist <= tol) {
          data[i + 3] = 0;
        } else if (soft > 0 && dist <= tol + soft) {
          data[i + 3] = Math.round(data[i + 3] * ((dist - tol) / soft));
        }
      }
      ctx.putImageData(imageData, 0, 0);
    }

    // toBlob also throws on a tainted canvas (crop-only case) — same fallback.
    try {
      canvas.toBlob(
        (blob) => resolve(blob ? URL.createObjectURL(blob) : null),
        'image/png',
      );
    } catch {
      resolve(null);
    }
  });

const settingsSignature = (s: ImageProcessSettings): string => {
  const c = s.crop;
  const k = s.key;
  return `${c ? `${c.top},${c.right},${c.bottom},${c.left}` : ''}|${k ? `${k.color},${k.tolerance},${k.softness}` : ''}`;
};

/**
 * Process `src` with the given crop/key settings. Resolves to an object URL of
 * the resulting PNG, or null if the image couldn't be read (load failure or
 * CORS taint on every candidate source). Results are cached per session.
 */
export const processImage = (src: string, settings: ImageProcessSettings): Promise<string | null> => {
  const cacheKey = `${src}|${settingsSignature(settings)}`;
  const hit = resultCache.get(cacheKey);
  if (hit) return hit;

  const promise = (async () => {
    // Candidate sources in order: direct (anonymous CORS when cross-origin),
    // then the web app's same-origin proxy (404s harmlessly in the panel).
    const candidates: Array<{ url: string; anonymous: boolean }> = [
      { url: src, anonymous: isCrossOrigin(src) },
    ];
    if (isCrossOrigin(src) && /^https?:\/\//i.test(src)) {
      candidates.push({ url: `/api/image-proxy?url=${encodeURIComponent(src)}`, anonymous: false });
    }
    for (const candidate of candidates) {
      try {
        const img = await loadImage(candidate.url, candidate.anonymous);
        const out = await processPixels(img, settings);
        if (out) return out;
      } catch {
        // try next candidate
      }
    }
    return null;
  })();

  resultCache.set(cacheKey, promise);
  return promise;
};

/**
 * React hook: returns the processed object URL for `src`, `src` itself when
 * processing is disabled or fails, null when there is no image, or `undefined`
 * while processing (callers should hold the previous frame rather than
 * flashing the unprocessed original).
 */
export const useProcessedImage = (
  src: string | null,
  settings: ImageProcessSettings | null,
): string | null | undefined => {
  const settingsKey = settings ? settingsSignature(settings) : '';
  const stable = useMemo(() => settings, [settingsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [out, setOut] = useState<string | null | undefined>(src);

  useEffect(() => {
    // Videos can't go through the canvas pipeline — pass through untouched.
    if (!src || !stable || /\.(mp4|webm|mov)(\?|$)/i.test(src)) { setOut(src); return; }
    let live = true;
    setOut(undefined); // processing — hold the previous frame
    processImage(src, stable).then((res) => { if (live) setOut(res || src); });
    return () => { live = false; };
  }, [src, stable]);

  return out;
};
