// The Trend piece: how a value has changed since some time ago, as text.
// ("▲ 1.19% vs yesterday", "+0.6° in the last hour".)
//
// Pure module: no React, no '@/' imports, unit-tested directly.

export type TrendPeriod = '1h' | '6h' | '24h' | '7d' | '30d' | '1y';
export type TrendShow = 'percent' | 'change' | 'both';
export type TrendGood = 'up' | 'down' | 'neutral';
export type TrendDirection = 'up' | 'down' | 'flat';

export const TREND_PERIOD_MS: Record<TrendPeriod, number> = {
  '1h': 3_600_000, '6h': 6 * 3_600_000, '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000, '1y': 365 * 86_400_000,
};

export const TREND_PERIODS: Array<{ value: TrendPeriod; label: string; wording: string }> = [
  { value: '1h', label: 'An hour ago', wording: 'in the last hour' },
  { value: '6h', label: '6 hours ago', wording: 'in the last 6 hours' },
  { value: '24h', label: 'Yesterday, same time', wording: 'vs yesterday' },
  { value: '7d', label: 'A week ago', wording: 'vs last week' },
  { value: '30d', label: 'A month ago', wording: 'vs last month' },
  { value: '1y', label: 'A year ago', wording: 'vs last year' },
];

export const trendWording = (period: TrendPeriod): string => TREND_PERIODS.find(p => p.value === period)?.wording || '';

export interface TrendOptions {
  show?: TrendShow;
  good?: TrendGood;
  /** Decimals for the percentage (default 1) and for the change (default: as many as its size needs). */
  percentDecimals?: number;
  changeDecimals?: number;
  /** Unit after the change ("°", " kW"). */
  unitSuffix?: string;
  /** With an arrow drawn beside it, the number needs no sign of its own. */
  arrow?: boolean;
}

export interface Trend {
  direction: TrendDirection;
  /** Whether this direction is the good one, the bad one, or neither. */
  tone: 'good' | 'bad' | 'neutral';
  change: number;
  /** null when the earlier value was zero (a percentage of nothing). */
  percent: number | null;
  /** The coloured part: "1.19%", "+0.6°", "+0.6° (+2.9%)". */
  text: string;
}

const fixed = (v: number, decimals: number) => v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
const autoDecimals = (v: number) => { const a = Math.abs(v); return a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 1 : 2; };

/** What happened between `then` and `now`, worded per the options. null when either is missing. */
export function computeTrend(now: number | null, then: number | null, o: TrendOptions = {}): Trend | null {
  if (now === null || then === null || isNaN(now) || isNaN(then)) return null;
  const show = o.show || 'percent';
  const change = now - then;
  const percent = then !== 0 ? (change / Math.abs(then)) * 100 : null;
  const pDec = o.percentDecimals ?? 1;
  const cDec = o.changeDecimals ?? autoDecimals(change);
  // "Flat" is judged on what is shown: a change that rounds to zero is no change.
  const shownPercent = percent === null ? null : Number(percent.toFixed(pDec));
  const shownChange = Number(change.toFixed(cDec));
  const basis = show === 'percent' && shownPercent !== null ? shownPercent : shownChange;
  const direction: TrendDirection = basis > 0 ? 'up' : basis < 0 ? 'down' : 'flat';
  const good = o.good || 'up';
  const tone: Trend['tone'] = direction === 'flat' || good === 'neutral' ? 'neutral' : (direction === good ? 'good' : 'bad');

  const sign = (v: number) => (o.arrow ? '' : v > 0 ? '+' : v < 0 ? '−' : '');
  const percentText = shownPercent === null ? null : `${sign(shownPercent)}${fixed(Math.abs(shownPercent), pDec)}%`;
  const changeText = `${sign(shownChange)}${fixed(Math.abs(shownChange), cDec)}${o.unitSuffix || ''}`;
  // Inside brackets the arrow no longer speaks for the number, so it keeps its sign.
  const signed = (v: number, text: string) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${text}`;
  let text: string;
  if (show === 'change' || percentText === null) text = changeText;
  else if (show === 'both') text = `${changeText} (${signed(shownPercent as number, `${fixed(Math.abs(shownPercent as number), pDec)}%`)})`;
  else text = percentText;
  return { direction, tone, change, percent, text };
}
