// Animated background effects library.
//
// Framework-free: each effect builds { html, css } from options, namespaced by
// a uid so several instances can coexist (dashboard background + visual
// boxes). All motion is pure CSS animation — no rAF loops, no canvas — with
// capped particle counts, so kiosks stay cheap. Randomness is SEEDED from the
// uid, making output deterministic (no SSR hydration mismatches, stable
// between renders).
//
// Original implementations of familiar effect styles (particles, starfields,
// gradient flows, waves…) using standard CSS techniques.

export interface EffectOptions {
  colors: string[];   // up to 4 palette colours
  density: number;    // 0–100 → particle count / layer richness
  speed: number;      // 0–100 → animation speed (50 = designed baseline)
  opacity: number;    // 0–100 → whole-layer opacity
  size: number;       // 0–100 → particle/feature scale (50 = baseline)
}

export interface BackgroundEffectConfig extends Partial<EffectOptions> {
  type: string; // effect id, or 'none'
}

export interface EffectDef {
  id: string;
  label: string;
  /** Suggested palette shown when the user hasn't picked colours. */
  defaultColors: string[];
  build: (o: EffectOptions, uid: string) => { html: string; css: string };
}

// --- helpers ---------------------------------------------------------------

const mulberry32 = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const hashSeed = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};

const clamp01 = (v: number) => Math.min(100, Math.max(0, v));
/** Map 0–100 with 50 as 1.0 baseline into [lo, hi] multiplier. */
const scale = (v: number, lo: number, hi: number) => {
  const t = clamp01(v) / 100;
  return lo + (hi - lo) * t;
};
/** Speed 0–100 → duration multiplier (higher speed = shorter duration). */
const speedMul = (speed: number) => 1 / scale(speed, 0.25, 2.2);
const count = (density: number, min: number, max: number) =>
  Math.round(min + (max - min) * (clamp01(density) / 100));
const pick = <T,>(rand: () => number, arr: T[]): T => arr[Math.floor(rand() * arr.length) % arr.length];
const fixed = (n: number, d = 2) => Number(n.toFixed(d));

const esc = (s: string) => String(s).replace(/[<>"]/g, '');

interface Ctx { rand: () => number; colors: string[]; sp: number; sz: number; n: (min: number, max: number) => number; cls: string; }
const makeCtx = (o: EffectOptions, uid: string, id: string): Ctx => {
  const rand = mulberry32(hashSeed(`${uid}:${id}`));
  return {
    rand,
    colors: (o.colors && o.colors.length ? o.colors : []).map(esc),
    sp: speedMul(o.speed),
    sz: scale(o.size, 0.4, 2),
    n: (min, max) => count(o.density, min, max),
    cls: `fx-${uid}`,
  };
};

const particleDivs = (
  n: number,
  cls: string,
  style: (i: number) => string,
): string => Array.from({ length: n }, (_, i) => `<div class="${cls}" style="${style(i)}"></div>`).join('');

// --- effects ---------------------------------------------------------------

const EFFECTS: EffectDef[] = [
  {
    id: 'floating-dots',
    label: 'Floating Dots',
    defaultColors: ['#22d3ee', '#a78bfa', '#f472b6', '#facc15'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(14, 60);
      const html = particleDivs(n, `${c.cls}-dot`, () => {
        const size = fixed((4 + c.rand() * 10) * c.sz);
        return `left:${fixed(c.rand() * 100)}%;top:${fixed(c.rand() * 100)}%;width:${size}px;height:${size}px;`
          + `background:${pick(c.rand, c.colors)};`
          + `--dx1:${fixed((c.rand() - 0.5) * 240)}px;--dy1:${fixed((c.rand() - 0.5) * 240)}px;`
          + `--dx2:${fixed((c.rand() - 0.5) * 240)}px;--dy2:${fixed((c.rand() - 0.5) * 240)}px;`
          + `animation-duration:${fixed((26 + c.rand() * 26) * c.sp)}s;animation-delay:-${fixed(c.rand() * 40)}s;`;
      });
      const css = `
.${c.cls}-dot{position:absolute;border-radius:50%;filter:blur(1px);opacity:.75;mix-blend-mode:screen;animation-name:${c.cls}-drift;animation-timing-function:ease-in-out;animation-iteration-count:infinite;will-change:transform;}
@keyframes ${c.cls}-drift{0%,100%{transform:translate(0,0)}33%{transform:translate(var(--dx1),var(--dy1))}66%{transform:translate(var(--dx2),var(--dy2))}}`;
      return { html, css };
    },
  },
  {
    id: 'orbs',
    label: 'Floating Orbs',
    defaultColors: ['#38bdf8', '#a78bfa', '#34d399'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(3, 7);
      const html = particleDivs(n, `${c.cls}-orb`, () => {
        const size = fixed((22 + c.rand() * 26) * c.sz);
        return `left:${fixed(c.rand() * 90)}%;top:${fixed(c.rand() * 90)}%;width:${size}cqmin;height:${size}cqmin;`
          + `background:radial-gradient(circle at 35% 35%, ${pick(c.rand, c.colors)}, transparent 70%);`
          + `--dx1:${fixed((c.rand() - 0.5) * 30)}cqmin;--dy1:${fixed((c.rand() - 0.5) * 30)}cqmin;`
          + `--dx2:${fixed((c.rand() - 0.5) * 30)}cqmin;--dy2:${fixed((c.rand() - 0.5) * 30)}cqmin;`
          + `animation-duration:${fixed((34 + c.rand() * 30) * c.sp)}s;animation-delay:-${fixed(c.rand() * 40)}s;`;
      });
      const css = `
.${c.cls}-orb{position:absolute;border-radius:50%;filter:blur(30px);opacity:.5;mix-blend-mode:screen;animation-name:${c.cls}-orbdrift;animation-timing-function:ease-in-out;animation-iteration-count:infinite;will-change:transform;}
@keyframes ${c.cls}-orbdrift{0%,100%{transform:translate(0,0) scale(1)}33%{transform:translate(var(--dx1),var(--dy1)) scale(1.15)}66%{transform:translate(var(--dx2),var(--dy2)) scale(.9)}}`;
      return { html, css };
    },
  },
  {
    id: 'bubbles',
    label: 'Morphing Bubbles',
    defaultColors: ['#f472b6', '#818cf8', '#2dd4bf'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(3, 6);
      const html = particleDivs(n, `${c.cls}-blob`, () => {
        const size = fixed((30 + c.rand() * 26) * c.sz);
        const c1 = pick(c.rand, c.colors); const c2 = pick(c.rand, c.colors);
        return `left:${fixed(c.rand() * 80)}%;top:${fixed(c.rand() * 80)}%;width:${size}cqmin;height:${size}cqmin;`
          + `background:linear-gradient(${Math.floor(c.rand() * 360)}deg, ${c1}, ${c2});`
          + `animation-duration:${fixed((18 + c.rand() * 14) * c.sp)}s,${fixed((40 + c.rand() * 26) * c.sp)}s;`
          + `animation-delay:-${fixed(c.rand() * 30)}s,-${fixed(c.rand() * 40)}s;`
          + `--dx1:${fixed((c.rand() - 0.5) * 24)}cqmin;--dy1:${fixed((c.rand() - 0.5) * 24)}cqmin;`;
      });
      const css = `
.${c.cls}-blob{position:absolute;filter:blur(24px);opacity:.55;mix-blend-mode:screen;border-radius:60% 40% 55% 45%/45% 55% 40% 60%;animation-name:${c.cls}-morph,${c.cls}-blobdrift;animation-timing-function:ease-in-out;animation-iteration-count:infinite;will-change:transform,border-radius;}
@keyframes ${c.cls}-morph{0%,100%{border-radius:60% 40% 55% 45%/45% 55% 40% 60%}33%{border-radius:40% 60% 45% 55%/55% 45% 60% 40%}66%{border-radius:55% 45% 60% 40%/40% 60% 45% 55%}}
@keyframes ${c.cls}-blobdrift{0%,100%{transform:translate(0,0) rotate(0)}50%{transform:translate(var(--dx1),var(--dy1)) rotate(24deg)}}`;
      return { html, css };
    },
  },
  {
    id: 'gradient-flow',
    label: 'Gradient Flow',
    defaultColors: ['#0ea5e9', '#8b5cf6', '#ec4899', '#f59e0b'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const cols = c.colors.length >= 2 ? c.colors : ['#0ea5e9', '#8b5cf6'];
      const html = `<div class="${c.cls}-flow"></div>`;
      const css = `
.${c.cls}-flow{position:absolute;inset:0;background:linear-gradient(-45deg, ${cols.join(', ')});background-size:380% 380%;animation:${c.cls}-flowmove ${fixed(16 * c.sp)}s ease-in-out infinite;}
@keyframes ${c.cls}-flowmove{0%,100%{background-position:0% 50%}50%{background-position:100% 50%}}`;
      return { html, css };
    },
  },
  {
    id: 'aurora',
    label: 'Aurora',
    defaultColors: ['#22d3ee', '#4ade80', '#a78bfa'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const bands = c.colors.length ? c.colors : ['#22d3ee', '#4ade80'];
      const html = bands.slice(0, 4).map((col, i) =>
        `<div class="${c.cls}-band" style="background:linear-gradient(100deg, transparent 15%, ${col} 50%, transparent 85%);top:${8 + i * 18}%;animation-duration:${fixed((22 + i * 7) * c.sp)}s;animation-delay:-${i * 6}s;"></div>`
      ).join('');
      const css = `
.${c.cls}-band{position:absolute;left:-30%;width:160%;height:34%;filter:blur(34px);opacity:.45;mix-blend-mode:screen;transform:skewY(-8deg);animation-name:${c.cls}-sway;animation-timing-function:ease-in-out;animation-iteration-count:infinite;will-change:transform;}
@keyframes ${c.cls}-sway{0%,100%{transform:skewY(-8deg) translateX(-6%)}50%{transform:skewY(-6deg) translateX(6%)}}`;
      return { html, css };
    },
  },
  {
    id: 'stars',
    label: 'Parallax Stars',
    defaultColors: ['#ffffff'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const col = c.colors[0] || '#fff';
      // Container-relative star field: positions in cqw/cqh with a wrap copy at
      // +100cqh, scrolled one field-height per loop for a seamless parallax.
      const layer = (nStars: number, size: number, dur: number, idx: number) => {
        const shadows: string[] = [];
        for (let i = 0; i < nStars; i++) {
          const x = fixed(c.rand() * 100, 1); const y = fixed(c.rand() * 100, 1);
          shadows.push(`${x}cqw ${y}cqh ${col}`, `${x}cqw ${fixed(y + 100, 1)}cqh ${col}`);
        }
        return `.${c.cls}-stars${idx}{position:absolute;top:-100cqh;left:0;width:${size}px;height:${size}px;border-radius:50%;background:transparent;box-shadow:${shadows.join(',')};animation:${c.cls}-starscroll ${fixed(dur * c.sp)}s linear infinite;will-change:transform;}`;
      };
      const base = c.n(30, 110);
      const css = `
${layer(base, Math.max(1, Math.round(1 * c.sz)), 160, 1)}
${layer(Math.round(base * 0.5), Math.max(1, Math.round(2 * c.sz)), 110, 2)}
${layer(Math.round(base * 0.25), Math.max(2, Math.round(3 * c.sz)), 70, 3)}
@keyframes ${c.cls}-starscroll{from{transform:translateY(0)}to{transform:translateY(100cqh)}}`;
      return { html: `<div class="${c.cls}-stars1"></div><div class="${c.cls}-stars2"></div><div class="${c.cls}-stars3"></div>`, css };
    },
  },
  {
    id: 'twinkle',
    label: 'Twinkling Stars',
    defaultColors: ['#ffffff', '#bfdbfe'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(24, 90);
      const html = particleDivs(n, `${c.cls}-tw`, () => {
        const size = fixed((1.5 + c.rand() * 2.5) * c.sz);
        return `left:${fixed(c.rand() * 100)}%;top:${fixed(c.rand() * 100)}%;width:${size}px;height:${size}px;`
          + `background:${pick(c.rand, c.colors)};`
          + `animation-duration:${fixed((2.5 + c.rand() * 4) * c.sp)}s;animation-delay:-${fixed(c.rand() * 6)}s;`;
      }) + `<div class="${c.cls}-cloud" style="top:12%;animation-delay:0s"></div><div class="${c.cls}-cloud" style="top:55%;animation-delay:-30s"></div>`;
      const css = `
.${c.cls}-tw{position:absolute;border-radius:50%;animation-name:${c.cls}-twinkle;animation-timing-function:ease-in-out;animation-iteration-count:infinite;}
.${c.cls}-cloud{position:absolute;left:-40%;width:80%;height:36%;border-radius:50%;background:radial-gradient(ellipse, rgba(255,255,255,.07), transparent 70%);filter:blur(10px);animation:${c.cls}-cloudmove ${fixed(70 * c.sp)}s linear infinite;}
@keyframes ${c.cls}-twinkle{0%,100%{opacity:.15;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
@keyframes ${c.cls}-cloudmove{from{transform:translateX(0)}to{transform:translateX(180cqw)}}`;
      return { html, css };
    },
  },
  {
    id: 'snow',
    label: 'Snowfall',
    defaultColors: ['#ffffff'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(20, 80);
      const html = particleDivs(n, `${c.cls}-flake`, () => {
        const size = fixed((2 + c.rand() * 4) * c.sz);
        return `left:${fixed(c.rand() * 100)}%;width:${size}px;height:${size}px;`
          + `background:${pick(c.rand, c.colors)};opacity:${fixed(0.4 + c.rand() * 0.6)};`
          + `--sway:${fixed((c.rand() - 0.5) * 90)}px;`
          + `animation-duration:${fixed((9 + c.rand() * 10) * c.sp)}s;animation-delay:-${fixed(c.rand() * 20)}s;`;
      });
      const css = `
.${c.cls}-flake{position:absolute;top:-4%;border-radius:50%;filter:blur(.5px);animation-name:${c.cls}-fall;animation-timing-function:linear;animation-iteration-count:infinite;will-change:transform;}
@keyframes ${c.cls}-fall{0%{transform:translate(0,-4cqh)}50%{transform:translate(var(--sway),52cqh)}100%{transform:translate(0,108cqh)}}`;
      return { html, css };
    },
  },
  {
    id: 'ash',
    label: 'Ash Fall',
    defaultColors: ['#9ca3af', '#6b7280'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(16, 60);
      const html = particleDivs(n, `${c.cls}-ash`, () => {
        const size = fixed((1.5 + c.rand() * 3.5) * c.sz);
        return `left:${fixed(c.rand() * 100)}%;width:${size}px;height:${size}px;`
          + `background:${pick(c.rand, c.colors)};opacity:${fixed(0.25 + c.rand() * 0.45)};`
          + `--sway:${fixed((c.rand() - 0.5) * 220)}px;--spin:${Math.floor(c.rand() * 720 - 360)}deg;`
          + `animation-duration:${fixed((16 + c.rand() * 18) * c.sp)}s;animation-delay:-${fixed(c.rand() * 34)}s;`;
      });
      const css = `
.${c.cls}-ash{position:absolute;top:-4%;border-radius:35%;animation-name:${c.cls}-ashfall;animation-timing-function:ease-in-out;animation-iteration-count:infinite;will-change:transform;}
@keyframes ${c.cls}-ashfall{0%{transform:translate(0,-4cqh) rotate(0)}50%{transform:translate(var(--sway),50cqh) rotate(var(--spin))}100%{transform:translate(0,108cqh) rotate(0)}}`;
      return { html, css };
    },
  },
  {
    id: 'rain-drops',
    label: 'Colour Drops',
    defaultColors: ['#60a5fa', '#a78bfa', '#f472b6'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(20, 70);
      const html = particleDivs(n, `${c.cls}-drop`, () => {
        const h = fixed((14 + c.rand() * 20) * c.sz);
        return `left:${fixed(c.rand() * 100)}%;height:${h}px;width:${Math.max(2, Math.round(2 * c.sz))}px;`
          + `background:linear-gradient(${pick(c.rand, c.colors)}, transparent);`
          + `animation-duration:${fixed((1.6 + c.rand() * 2.4) * c.sp)}s;animation-delay:-${fixed(c.rand() * 4)}s;`;
      });
      const css = `
.${c.cls}-drop{position:absolute;top:-8%;border-radius:999px;opacity:.7;animation-name:${c.cls}-dropfall;animation-timing-function:linear;animation-iteration-count:infinite;will-change:transform;}
@keyframes ${c.cls}-dropfall{from{transform:translateY(-8cqh)}to{transform:translateY(112cqh)}}`;
      return { html, css };
    },
  },
  // --- weather set: designed to pair with forecast conditions (conditional
  // effects can swap these in per weather state) --------------------------
  {
    id: 'rain',
    label: 'Rain (Weather)',
    defaultColors: ['#9db8d4', '#7c9cc4'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(30, 110);
      const html = particleDivs(n, `${c.cls}-rain`, () => {
        const h = fixed((10 + c.rand() * 16) * c.sz);
        return `left:${fixed(c.rand() * 110 - 5)}%;height:${h}px;width:${Math.max(1, Math.round(1.5 * c.sz))}px;`
          + `background:linear-gradient(${pick(c.rand, c.colors)}, transparent);opacity:${fixed(0.3 + c.rand() * 0.4)};`
          + `animation-duration:${fixed((0.8 + c.rand() * 0.9) * c.sp)}s;animation-delay:-${fixed(c.rand() * 3)}s;`;
      });
      const css = `
.${c.cls}-rain{position:absolute;top:-10%;border-radius:999px;transform:rotate(9deg);animation-name:${c.cls}-rainfall;animation-timing-function:linear;animation-iteration-count:infinite;will-change:transform;}
@keyframes ${c.cls}-rainfall{from{transform:translate3d(0,-10cqh,0) rotate(9deg)}to{transform:translate3d(-14cqw,115cqh,0) rotate(9deg)}}`;
      return { html, css };
    },
  },
  {
    id: 'clouds',
    label: 'Drifting Clouds',
    defaultColors: ['#e2e8f0', '#cbd5e1', '#94a3b8'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(3, 9);
      const html = particleDivs(n, `${c.cls}-cloud`, () => {
        const w = fixed((28 + c.rand() * 34) * c.sz);
        const col = pick(c.rand, c.colors);
        return `top:${fixed(c.rand() * 62)}%;left:-${w}cqi;width:${w}cqi;height:${fixed(w * 0.34)}cqi;`
          + `background:radial-gradient(closest-side at 30% 68%, ${col} 0%, transparent 74%),`
          + `radial-gradient(closest-side at 58% 42%, ${col} 0%, transparent 70%),`
          + `radial-gradient(closest-side at 80% 70%, ${col} 0%, transparent 76%);`
          + `opacity:${fixed(0.24 + c.rand() * 0.3)};`
          + `--tx:${fixed(100 + w * 1.6)}cqi;`
          + `animation-duration:${fixed((55 + c.rand() * 80) * c.sp)}s;animation-delay:-${fixed(c.rand() * 120)}s;`;
      });
      const css = `
.${c.cls}-cloud{position:absolute;filter:blur(10px);animation-name:${c.cls}-clouddrift;animation-timing-function:linear;animation-iteration-count:infinite;will-change:transform;}
@keyframes ${c.cls}-clouddrift{from{transform:translateX(0)}to{transform:translateX(var(--tx))}}`;
      return { html, css };
    },
  },
  {
    id: 'fog',
    label: 'Fog Layers',
    defaultColors: ['#cbd5e1', '#94a3b8', '#e2e8f0'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(3, 7);
      const html = particleDivs(n, `${c.cls}-fog`, () => {
        const col = pick(c.rand, c.colors);
        return `top:${fixed(c.rand() * 78)}%;height:${fixed((16 + c.rand() * 26) * c.sz)}%;`
          + `background:linear-gradient(90deg, transparent 0%, ${col} 28%, ${col} 72%, transparent 100%);`
          + `opacity:${fixed(0.16 + c.rand() * 0.24)};`
          + `--sway:${fixed(5 + c.rand() * 9)}cqw;`
          + `animation-duration:${fixed((26 + c.rand() * 42) * c.sp)}s;animation-delay:-${fixed(c.rand() * 60)}s;`;
      });
      const css = `
.${c.cls}-fog{position:absolute;left:-35%;width:170%;filter:blur(30px);animation-name:${c.cls}-fogdrift;animation-timing-function:ease-in-out;animation-iteration-count:infinite;animation-direction:alternate;will-change:transform;}
@keyframes ${c.cls}-fogdrift{from{transform:translateX(calc(var(--sway) * -1))}to{transform:translateX(var(--sway))}}`;
      return { html, css };
    },
  },
  {
    id: 'lightning',
    label: 'Lightning Storm',
    defaultColors: ['#e0f2fe', '#a5b4fc', '#f8fafc'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      // Sheet flashes lighting the whole layer from a random point along the top.
      const flashes = particleDivs(3, `${c.cls}-flash`, () => {
        const col = pick(c.rand, c.colors);
        return `background:radial-gradient(ellipse 90cqw 70cqh at ${fixed(10 + c.rand() * 80)}% -10%, ${col} 0%, transparent 60%);`
          + `animation-duration:${fixed((6 + c.rand() * 9) * c.sp)}s;animation-delay:-${fixed(c.rand() * 12)}s;`;
      });
      // Jagged bolts that spike in sync with their own cycle.
      const bolts = particleDivs(c.n(1, 3), `${c.cls}-bolt`, () => {
        const col = pick(c.rand, c.colors);
        return `left:${fixed(8 + c.rand() * 80)}%;height:${fixed((30 + c.rand() * 26) * c.sz)}cqh;width:${fixed(9 * c.sz)}cqmin;`
          + `background:linear-gradient(${col}, transparent 88%);filter:drop-shadow(0 0 8px ${col});`
          + `transform:scaleX(${c.rand() < 0.5 ? -1 : 1});`
          + `animation-duration:${fixed((7 + c.rand() * 10) * c.sp)}s;animation-delay:-${fixed(c.rand() * 14)}s;`;
      });
      // A little storm rain keeps the scene alive between strikes.
      const drops = particleDivs(c.n(12, 40), `${c.cls}-srain`, () => {
        const h = fixed((10 + c.rand() * 14) * c.sz);
        return `left:${fixed(c.rand() * 110 - 5)}%;height:${h}px;width:1px;`
          + `background:linear-gradient(${pick(c.rand, c.colors)}, transparent);opacity:${fixed(0.15 + c.rand() * 0.25)};`
          + `animation-duration:${fixed((0.9 + c.rand() * 0.9) * c.sp)}s;animation-delay:-${fixed(c.rand() * 3)}s;`;
      });
      const css = `
.${c.cls}-flash{position:absolute;inset:0;opacity:0;mix-blend-mode:screen;animation-name:${c.cls}-flashcycle;animation-timing-function:linear;animation-iteration-count:infinite;will-change:opacity;}
@keyframes ${c.cls}-flashcycle{0%,89.5%{opacity:0}90.2%{opacity:.85}91%{opacity:.1}91.9%{opacity:.6}94%,100%{opacity:0}}
.${c.cls}-bolt{position:absolute;top:-2%;opacity:0;clip-path:polygon(58% 0%, 100% 0%, 52% 38%, 78% 38%, 20% 100%, 44% 55%, 12% 55%);animation-name:${c.cls}-boltcycle;animation-timing-function:linear;animation-iteration-count:infinite;will-change:opacity;}
@keyframes ${c.cls}-boltcycle{0%,90%{opacity:0}90.5%{opacity:1}91.6%{opacity:.15}92.3%{opacity:.8}94.2%,100%{opacity:0}}
.${c.cls}-srain{position:absolute;top:-10%;border-radius:999px;animation-name:${c.cls}-srainfall;animation-timing-function:linear;animation-iteration-count:infinite;will-change:transform;}
@keyframes ${c.cls}-srainfall{from{transform:translate3d(0,-10cqh,0) rotate(7deg)}to{transform:translate3d(-10cqw,115cqh,0) rotate(7deg)}}`;
      return { html: flashes + bolts + drops, css };
    },
  },
  {
    id: 'sun-rays',
    label: 'Sun Rays',
    defaultColors: ['#fde68a', '#fbbf24', '#fff7ed'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const rays = c.n(7, 18);
      const slice = fixed(360 / rays, 3);
      const band = fixed(slice * 0.34, 3);
      const col = c.colors[0] || '#fde68a';
      const glowCol = c.colors[1] || col;
      const size = fixed(120 * c.sz);
      const html =
        `<div class="${c.cls}-raydisc" style="width:${size}cqmin;height:${size}cqmin;top:-${fixed(size * 0.55)}cqmin;left:calc(50% - ${fixed(size / 2)}cqmin);`
        + `background:repeating-conic-gradient(from 0deg, ${col} 0deg ${band}deg, transparent ${band}deg ${slice}deg);`
        + `animation-duration:${fixed(90 * c.sp)}s;"></div>`
        + `<div class="${c.cls}-sunglow" style="background:radial-gradient(ellipse 70cqw 55cqh at 50% -8%, ${glowCol} 0%, transparent 62%);`
        + `animation-duration:${fixed(9 * c.sp)}s;"></div>`;
      const css = `
.${c.cls}-raydisc{position:absolute;border-radius:50%;opacity:.3;mix-blend-mode:screen;-webkit-mask-image:radial-gradient(closest-side, #000 12%, transparent 74%);mask-image:radial-gradient(closest-side, #000 12%, transparent 74%);animation-name:${c.cls}-rayspin;animation-timing-function:linear;animation-iteration-count:infinite;will-change:transform;}
@keyframes ${c.cls}-rayspin{from{transform:rotate(0)}to{transform:rotate(360deg)}}
.${c.cls}-sunglow{position:absolute;inset:0;mix-blend-mode:screen;animation-name:${c.cls}-glowbreathe;animation-timing-function:ease-in-out;animation-iteration-count:infinite;will-change:opacity;}
@keyframes ${c.cls}-glowbreathe{0%,100%{opacity:.3}50%{opacity:.55}}`;
      return { html, css };
    },
  },
  {
    id: 'particles',
    label: 'Cyber Particles',
    defaultColors: ['#22d3ee', '#e879f9'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(18, 60);
      const html = particleDivs(n, `${c.cls}-cp`, () => {
        const size = fixed((2 + c.rand() * 4) * c.sz);
        const col = pick(c.rand, c.colors);
        return `left:${fixed(c.rand() * 100)}%;width:${size}px;height:${size}px;`
          + `background:${col};box-shadow:0 0 ${fixed(6 * c.sz)}px ${col};`
          + `--wob:${fixed((c.rand() - 0.5) * 70)}px;`
          + `animation-duration:${fixed((7 + c.rand() * 9) * c.sp)}s;animation-delay:-${fixed(c.rand() * 16)}s;`;
      });
      const css = `
.${c.cls}-cp{position:absolute;bottom:-4%;border-radius:2px;opacity:0;animation-name:${c.cls}-rise;animation-timing-function:linear;animation-iteration-count:infinite;will-change:transform,opacity;}
@keyframes ${c.cls}-rise{0%{transform:translate(0,4cqh);opacity:0}12%{opacity:.9}55%{transform:translate(var(--wob),-52cqh)}88%{opacity:.9}100%{transform:translate(0,-108cqh);opacity:0}}`;
      return { html, css };
    },
  },
  {
    id: 'fireflies',
    label: 'Fireflies',
    defaultColors: ['#fde047', '#bef264'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(8, 30);
      const html = particleDivs(n, `${c.cls}-fly`, () => {
        const size = fixed((2.5 + c.rand() * 3) * c.sz);
        const col = pick(c.rand, c.colors);
        return `left:${fixed(c.rand() * 100)}%;top:${fixed(c.rand() * 100)}%;width:${size}px;height:${size}px;`
          + `background:${col};box-shadow:0 0 ${fixed(10 * c.sz)}px ${fixed(2 * c.sz)}px ${col};`
          + `--dx1:${fixed((c.rand() - 0.5) * 180)}px;--dy1:${fixed((c.rand() - 0.5) * 180)}px;`
          + `--dx2:${fixed((c.rand() - 0.5) * 180)}px;--dy2:${fixed((c.rand() - 0.5) * 180)}px;`
          + `animation-duration:${fixed((16 + c.rand() * 16) * c.sp)}s,${fixed(2.4 + c.rand() * 3)}s;`
          + `animation-delay:-${fixed(c.rand() * 30)}s,-${fixed(c.rand() * 4)}s;`;
      });
      const css = `
.${c.cls}-fly{position:absolute;border-radius:50%;animation-name:${c.cls}-wander,${c.cls}-flicker;animation-timing-function:ease-in-out,ease-in-out;animation-iteration-count:infinite,infinite;will-change:transform,opacity;}
@keyframes ${c.cls}-wander{0%,100%{transform:translate(0,0)}33%{transform:translate(var(--dx1),var(--dy1))}66%{transform:translate(var(--dx2),var(--dy2))}}
@keyframes ${c.cls}-flicker{0%,100%{opacity:.15}50%{opacity:1}}`;
      return { html, css };
    },
  },
  {
    id: 'bokeh',
    label: 'Bokeh',
    defaultColors: ['#f9a8d4', '#93c5fd', '#fcd34d'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(6, 18);
      const html = particleDivs(n, `${c.cls}-bok`, () => {
        const size = fixed((6 + c.rand() * 14) * c.sz);
        return `left:${fixed(c.rand() * 95)}%;top:${fixed(c.rand() * 95)}%;width:${size}cqmin;height:${size}cqmin;`
          + `background:radial-gradient(circle, ${pick(c.rand, c.colors)} 0%, transparent 70%);`
          + `animation-duration:${fixed((8 + c.rand() * 10) * c.sp)}s;animation-delay:-${fixed(c.rand() * 16)}s;`;
      });
      const css = `
.${c.cls}-bok{position:absolute;border-radius:50%;filter:blur(6px);mix-blend-mode:screen;opacity:0;animation-name:${c.cls}-bokpulse;animation-timing-function:ease-in-out;animation-iteration-count:infinite;will-change:transform,opacity;}
@keyframes ${c.cls}-bokpulse{0%,100%{opacity:0;transform:scale(.6)}50%{opacity:.55;transform:scale(1.1)}}`;
      return { html, css };
    },
  },
  {
    id: 'diagonals',
    label: 'Sliding Diagonals',
    defaultColors: ['#312e81', '#1e3a8a'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const c1 = c.colors[0] || '#312e81'; const c2 = c.colors[1] || c1;
      const w = fixed(120 * c.sz);
      const css = `
.${c.cls}-diag{position:absolute;inset:-60%;background:repeating-linear-gradient(45deg, transparent 0, transparent ${w}px, ${c1} ${w}px, ${c1} ${w * 2}px);opacity:.35;animation:${c.cls}-slide ${fixed(14 * c.sp)}s linear infinite;will-change:transform;}
.${c.cls}-diag2{position:absolute;inset:-60%;background:repeating-linear-gradient(45deg, transparent 0, transparent ${w * 1.7}px, ${c2} ${w * 1.7}px, ${c2} ${w * 2.7}px);opacity:.25;animation:${c.cls}-slide ${fixed(22 * c.sp)}s linear infinite reverse;will-change:transform;}
@keyframes ${c.cls}-slide{from{transform:translate(0,0)}to{transform:translate(${fixed(w * 2 * 0.7071)}px,${fixed(w * 2 * 0.7071)}px)}}`;
      return { html: `<div class="${c.cls}-diag"></div><div class="${c.cls}-diag2"></div>`, css };
    },
  },
  {
    id: 'geometric',
    label: 'Floating Shapes',
    defaultColors: ['#94a3b8', '#38bdf8'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(8, 24);
      const html = particleDivs(n, `${c.cls}-geo`, (i) => {
        const size = fixed((16 + c.rand() * 34) * c.sz);
        const col = pick(c.rand, c.colors);
        const shape = i % 3;
        const radius = shape === 0 ? '50%' : shape === 1 ? '4px' : '0';
        const clip = shape === 2 ? 'clip-path:polygon(50% 0, 100% 100%, 0 100%);' : '';
        return `left:${fixed(c.rand() * 100)}%;width:${size}px;height:${size}px;border:2px solid ${col};border-radius:${radius};${clip}`
          + `animation-duration:${fixed((18 + c.rand() * 20) * c.sp)}s;animation-delay:-${fixed(c.rand() * 34)}s;`;
      });
      const css = `
.${c.cls}-geo{position:absolute;bottom:-12%;opacity:0;animation-name:${c.cls}-geofloat;animation-timing-function:linear;animation-iteration-count:infinite;will-change:transform,opacity;}
@keyframes ${c.cls}-geofloat{0%{transform:translateY(6cqh) rotate(0);opacity:0}10%{opacity:.5}90%{opacity:.5}100%{transform:translateY(-118cqh) rotate(540deg);opacity:0}}`;
      return { html, css };
    },
  },
  {
    id: 'ripples',
    label: 'Ripples',
    defaultColors: ['#38bdf8', '#818cf8'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const n = c.n(4, 10);
      const html = particleDivs(n, `${c.cls}-rip`, () => {
        const size = fixed((20 + c.rand() * 26) * c.sz);
        return `left:${fixed(10 + c.rand() * 80)}%;top:${fixed(10 + c.rand() * 80)}%;width:${size}cqmin;height:${size}cqmin;`
          + `border-color:${pick(c.rand, c.colors)};`
          + `animation-duration:${fixed((5 + c.rand() * 5) * c.sp)}s;animation-delay:-${fixed(c.rand() * 10)}s;`;
      });
      const css = `
.${c.cls}-rip{position:absolute;border:2px solid;border-radius:50%;transform:translate(-50%,-50%) scale(0);opacity:0;animation-name:${c.cls}-ripple;animation-timing-function:ease-out;animation-iteration-count:infinite;will-change:transform,opacity;}
@keyframes ${c.cls}-ripple{0%{transform:translate(-50%,-50%) scale(.05);opacity:.8}70%{opacity:.25}100%{transform:translate(-50%,-50%) scale(1);opacity:0}}`;
      return { html, css };
    },
  },
  {
    id: 'waves',
    label: 'Cascading Waves',
    defaultColors: ['#0ea5e9', '#6366f1', '#06b6d4'],
    build(o, uid) {
      const c = makeCtx(o, uid, this.id);
      const cols = c.colors.length ? c.colors : ['#0ea5e9'];
      const html = cols.slice(0, 3).map((col, i) =>
        `<div class="${c.cls}-wave" style="background:${col};bottom:${fixed(-118 + i * 4)}cqmin;animation-duration:${fixed((11 + i * 5) * c.sp)}s;opacity:${fixed(0.35 - i * 0.08)};"></div>`
      ).join('');
      const css = `
.${c.cls}-wave{position:absolute;left:50%;width:290cqmin;height:290cqmin;margin-left:-145cqmin;border-radius:41%;animation-name:${c.cls}-wrot;animation-timing-function:linear;animation-iteration-count:infinite;will-change:transform;}
@keyframes ${c.cls}-wrot{from{transform:rotate(0)}to{transform:rotate(360deg)}}`;
      return { html, css };
    },
  },
];

export const EFFECT_REGISTRY: Record<string, EffectDef> = Object.fromEntries(EFFECTS.map(e => [e.id, e]));
export const EFFECT_LIST = EFFECTS.map(e => ({ id: e.id, label: e.label }));

/** Build a namespaced, self-contained effect layer. Returns null for unknown/none. */
export const buildEffect = (
  config: BackgroundEffectConfig | null | undefined,
  uid: string,
): { html: string; css: string; opacity: number } | null => {
  if (!config || !config.type || config.type === 'none') return null;
  const def = EFFECT_REGISTRY[config.type];
  if (!def) return null;
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'fx';
  const options: EffectOptions = {
    colors: config.colors && config.colors.length ? config.colors : def.defaultColors,
    density: config.density ?? 50,
    speed: config.speed ?? 50,
    opacity: config.opacity ?? 100,
    size: config.size ?? 50,
  };
  const { html, css } = def.build(options, safeUid);
  return { html, css, opacity: clamp01(options.opacity) / 100 };
};
