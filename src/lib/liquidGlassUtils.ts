'use client';

// Cache the generated data URLs so we don't regenerate every render
let cachedDisplacementMap: string | null = null;
let cachedSpecularMap: string | null = null;

const MAP_SIZE = 150;

/**
 * Generates a displacement map for a rectangular glass panel.
 * Uses a smooth edge-to-center gradient that covers the full rectangle,
 * rather than a spherical lens shape (which creates a visible circle).
 * 
 * R channel = X displacement, G channel = Y displacement.
 * 128 = no displacement, >128 = positive, <128 = negative.
 * 
 * The displacement pushes pixels outward from center near the edges,
 * creating a subtle convex-glass magnification effect across the panel.
 */
export function getDisplacementMapDataUrl(): string {
  if (cachedDisplacementMap) return cachedDisplacementMap;

  const canvas = document.createElement('canvas');
  canvas.width = MAP_SIZE;
  canvas.height = MAP_SIZE;
  const ctx = canvas.getContext('2d')!;
  const imageData = ctx.createImageData(MAP_SIZE, MAP_SIZE);
  const data = imageData.data;

  const cx = MAP_SIZE / 2;
  const cy = MAP_SIZE / 2;

  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const idx = (y * MAP_SIZE + x) * 4;
      
      // Normalized coordinates from -1 to 1 across the full rectangle
      const nx = (x - cx) / cx;
      const ny = (y - cy) / cy;
      
      // Edge proximity: how close is this pixel to the nearest edge?
      // Uses max of abs(x) and abs(y) — this creates RECTANGULAR iso-lines
      // instead of the circular iso-lines from sqrt(x²+y²) which caused the oval.
      const edgeX = Math.abs(nx); // 0 at center, 1 at left/right edge
      const edgeY = Math.abs(ny); // 0 at center, 1 at top/bottom edge
      const edgeDist = Math.max(edgeX, edgeY); // rectangular distance
      
      // Very gentle displacement: slight outward push that increases toward edges
      // Using a soft quadratic curve — no sharp transitions
      const strength = edgeDist * edgeDist;
      
      // Displacement direction: push outward from center
      // Very subtle — the feDisplacementMap `scale` attribute amplifies this
      const scale = 0.1;
      const dx = nx * strength * scale;
      const dy = ny * strength * scale;
      
      data[idx]     = Math.max(0, Math.min(255, 128 + dx * 128)); // R = X displacement
      data[idx + 1] = Math.max(0, Math.min(255, 128 + dy * 128)); // G = Y displacement
      data[idx + 2] = 128; // B unused
      data[idx + 3] = 255; // A
    }
  }

  ctx.putImageData(imageData, 0, 0);
  cachedDisplacementMap = canvas.toDataURL('image/png');
  return cachedDisplacementMap;
}

/**
 * Generates a specular highlight map for the glass surface.
 * Creates a subtle top-edge shine (like light hitting curved glass from above)
 * rather than a concentrated spot. The effect is spread across the full
 * rectangle to avoid a visible circular artifact.
 */
export function getSpecularMapDataUrl(): string {
  if (cachedSpecularMap) return cachedSpecularMap;

  const canvas = document.createElement('canvas');
  canvas.width = MAP_SIZE;
  canvas.height = MAP_SIZE;
  const ctx = canvas.getContext('2d')!;

  // Transparent base
  ctx.clearRect(0, 0, MAP_SIZE, MAP_SIZE);

  // Top-edge highlight: linear gradient from top (bright) to bottom (transparent)
  // Simulates overhead light reflecting off the top curve of the glass
  const grad1 = ctx.createLinearGradient(0, 0, 0, MAP_SIZE);
  grad1.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
  grad1.addColorStop(0.15, 'rgba(255, 255, 255, 0.08)');
  grad1.addColorStop(0.4, 'rgba(255, 255, 255, 0)');
  grad1.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad1;
  ctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);

  // Subtle edge vignette: very faint brightness at all edges
  // Creates the "rim light" of curved glass
  const cx = MAP_SIZE / 2;
  const cy = MAP_SIZE / 2;
  const grad2 = ctx.createRadialGradient(
    cx, cy, MAP_SIZE * 0.35,
    cx, cy, MAP_SIZE * 0.5
  );
  grad2.addColorStop(0, 'rgba(255, 255, 255, 0)');
  grad2.addColorStop(0.8, 'rgba(255, 255, 255, 0.03)');
  grad2.addColorStop(1, 'rgba(255, 255, 255, 0.08)');
  ctx.fillStyle = grad2;
  ctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);

  cachedSpecularMap = canvas.toDataURL('image/png');
  return cachedSpecularMap;
}
