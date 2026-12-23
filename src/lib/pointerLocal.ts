// Where a pointer is inside an element, in the element's own unrotated,
// unscaled pixels. A control on a rotated or scaled widget (its own rotation,
// a rotated group above it, a zoomed canvas) is dragged where the finger is.

/** Total rotation (degrees) applied to `el` by itself and its ancestors. */
function rotationOf(el: HTMLElement): number {
  let total = 0;
  for (let node: HTMLElement | null = el; node && node !== document.body; node = node.parentElement) {
    const transform = getComputedStyle(node).transform;
    if (!transform || transform === 'none') continue;
    try {
      const m = new DOMMatrix(transform);
      total += (Math.atan2(m.b, m.a) * 180) / Math.PI;
    } catch { /* an unreadable transform is treated as none */ }
  }
  return total;
}

/** The pointer's position in `el`'s local pixels (0,0 is its top-left corner). */
export function localPoint(el: HTMLElement, clientX: number, clientY: number): { x: number; y: number } {
  const rect = el.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  const rad = (rotationOf(el) * Math.PI) / 180;
  // The bounding box's centre is the element's centre under rotation and even scale.
  const dx = clientX - (rect.left + rect.width / 2);
  const dy = clientY - (rect.top + rect.height / 2);
  const cos = Math.cos(-rad), sin = Math.sin(-rad);
  const boxWidth = Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad));
  const scale = boxWidth > 0 && rect.width > 0 ? rect.width / boxWidth : 1;
  return { x: w / 2 + (dx * cos - dy * sin) / scale, y: h / 2 + (dx * sin + dy * cos) / scale };
}
