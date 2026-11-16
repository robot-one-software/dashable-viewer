
import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function debounce<F extends (...args: any[]) => any>(func: F, waitFor: number) {
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let savedArgs: Parameters<F> | undefined;
  let savedThis: any;

  const debounced = function (this: any, ...args: Parameters<F>) {
    savedArgs = args;
    savedThis = this;
    if (timeout !== null) {
      clearTimeout(timeout);
    }
    timeout = setTimeout(() => {
      if (savedArgs) {
        func.apply(savedThis, savedArgs);
        savedArgs = undefined;
        savedThis = undefined;
      }
    }, waitFor);
  };

  (debounced as any).flush = () => {
    if (timeout !== null) {
      clearTimeout(timeout);
      timeout = null;
    }
    if (savedArgs) {
      func.apply(savedThis, savedArgs);
      savedArgs = undefined;
      savedThis = undefined;
    }
  };

  return debounced as ((...args: Parameters<F>) => void) & { flush: () => void };
}


export function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  if (isNaN(r) || isNaN(g) || isNaN(b)) {
    // Fallback for invalid hex
    return `rgba(0,0,0,${alpha})`;
  }

  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const rgbToHex = (r: number, g: number, b: number): string => {
  return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase();
};

export const hexToRgb = (hex: string): [number, number, number] | null => {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? [parseInt(result[1], 16), parseInt(result[2], 16), parseInt(result[3], 16)]
    : null;
};

export function hsToRgb(h: number, s: number): [number, number, number] {
  s /= 100;
  const k = (n: number) => (n + h / 60) % 6;
  const f = (n: number) => 255 * (1 - s * Math.max(Math.min(k(n), 4 - k(n), 1), 0));
  return [Math.round(f(5)), Math.round(f(3)), Math.round(f(1))];
}

// Simple approximation for XY to RGB (full CIE implementation is heavy)
export function xyToRgb(x: number, y: number, brightness: number = 255): [number, number, number] {
  const z = 1.0 - x - y;
  const Y = brightness / 255.0; // using brightness as Y
  const X = (Y / y) * x;
  const Z = (Y / y) * z;

  let r = X * 1.656492 - Y * 0.354851 - Z * 0.255038;
  let g = -X * 0.707196 + Y * 1.655397 + Z * 0.036152;
  let b = X * 0.051713 - Y * 0.121364 + Z * 1.011530;

  r = r <= 0.0031308 ? 12.92 * r : 1.055 * Math.pow(r, 1.0 / 2.4) - 0.055;
  g = g <= 0.0031308 ? 12.92 * g : 1.055 * Math.pow(g, 1.0 / 2.4) - 0.055;
  b = b <= 0.0031308 ? 12.92 * b : 1.055 * Math.pow(b, 1.0 / 2.4) - 0.055;

  return [
    Math.max(0, Math.min(255, Math.round(r * 255))),
    Math.max(0, Math.min(255, Math.round(g * 255))),
    Math.max(0, Math.min(255, Math.round(b * 255)))
  ];
}
