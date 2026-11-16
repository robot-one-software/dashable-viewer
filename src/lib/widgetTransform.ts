import type { WidgetConfig } from '@/types/dashboard';

/**
 * 3D transform prefix (perspective + axis rotations) for widgets that support
 * the "3D Perspective & Depth" section. Same composition order as
 * VisualBoxWidget and WidgetDepthLayer's frameStyle, so a widget's content,
 * its depth tray and its shadows all tilt together. Returns '' (not
 * undefined) so callers can prepend it to their existing transform string.
 */
export const perspectivePrefix = (
  w: Pick<WidgetConfig, 'perspective' | 'rotateX' | 'rotateY' | 'rotateZ'>,
): string => {
  const t: string[] = [];
  if (w.perspective) t.push(`perspective(${w.perspective}px)`);
  if (w.rotateX) t.push(`rotateX(${w.rotateX}deg)`);
  if (w.rotateY) t.push(`rotateY(${w.rotateY}deg)`);
  if (w.rotateZ) t.push(`rotateZ(${w.rotateZ}deg)`);
  return t.length ? t.join(' ') + ' ' : '';
};
