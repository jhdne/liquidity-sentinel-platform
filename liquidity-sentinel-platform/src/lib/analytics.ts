import type { Pt } from "./sources";

export const DAY = 86400000;

export const lastPt = (s?: Pt[]): Pt | null => (s && s.length ? s[s.length - 1] : null);
export const lastVal = (s?: Pt[]): number | null => lastPt(s)?.[1] ?? null;

/** value at or before ts (binary search) */
export function asOf(s: Pt[], ts: number): number | null {
  let lo = 0;
  let hi = s.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid][0] <= ts) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans >= 0 ? s[ans][1] : null;
}

/** change of the latest value vs `days` earlier */
export function change(s: Pt[] | undefined, days: number): { abs: number; pct: number | null } | null {
  if (!s || s.length < 2) return null;
  const [t, v] = s[s.length - 1];
  const prev = asOf(s, t - days * DAY);
  if (prev === null) return null;
  return { abs: v - prev, pct: prev !== 0 ? ((v - prev) / Math.abs(prev)) * 100 : null };
}

export function mean(a: number[]) {
  return a.reduce((s, x) => s + x, 0) / (a.length || 1);
}
export function std(a: number[]) {
  const m = mean(a);
  return Math.sqrt(mean(a.map((x) => (x - m) ** 2))) || 1e-9;
}
export function quantile(sorted: number[], q: number) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
export function zOfLast(s: Pt[], lookbackDays: number): number | null {
  if (s.length < 20) return null;
  const cutoff = s[s.length - 1][0] - lookbackDays * DAY;
  const vals = s.filter((p) => p[0] >= cutoff).map((p) => p[1]);
  if (vals.length < 20) return null;
  return (vals[vals.length - 1] - mean(vals)) / std(vals);
}

export function sliceFrom(s: Pt[], fromMs: number): Pt[] {
  return s.filter((p) => p[0] >= fromMs);
}

/** keep at most one point per bucket (last in bucket) */
export function resample(s: Pt[], bucketDays: number): Pt[] {
  const out: Pt[] = [];
  let lastB = -1;
  for (const p of s) {
    const b = Math.floor(p[0] / (bucketDays * DAY));
    if (b === lastB) out[out.length - 1] = p;
    else {
      out.push(p);
      lastB = b;
    }
  }
  return out;
}

export function map(s: Pt[], f: (v: number, t: number) => number): Pt[] {
  return s.map((p) => [p[0], f(p[1], p[0])] as Pt);
}

/** combine two series by timestamp of `a`, using as-of values of `b` */
export function combine(a: Pt[], b: Pt[], f: (x: number, y: number) => number): Pt[] {
  const out: Pt[] = [];
  for (const [t, x] of a) {
    const y = asOf(b, t);
    if (y !== null) out.push([t, f(x, y)]);
  }
  return out;
}

/** year-over-year % of a monthly series */
export function yoy(s: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const [t, v] of s) {
    const prev = asOf(s, t - 365 * DAY + 10 * DAY);
    const first = s[0][0];
    if (prev && t - 365 * DAY >= first - 20 * DAY) out.push([t, (v / prev - 1) * 100]);
  }
  return out;
}

/** Rolling-median outlier filter for market price data */
export function filterOutliers(s: Pt[], maxDev = 0.3, win = 5): { data: Pt[]; removed: number } {
  if (s.length < win * 2 + 1) return { data: s, removed: 0 };
  const out: Pt[] = [];
  let removed = 0;
  for (let i = 0; i < s.length; i++) {
    const neigh: number[] = [];
    for (let j = Math.max(0, i - win); j <= Math.min(s.length - 1, i + win); j++) if (j !== i) neigh.push(s[j][1]);
    neigh.sort((a, b) => a - b);
    const med = neigh[neigh.length >> 1];
    if (med !== 0 && Math.abs(s[i][1] / med - 1) > maxDev) {
      removed++;
      continue;
    }
    out.push(s[i]);
  }
  return { data: out, removed };
}

export function round(s: Pt[], d = 2): Pt[] {
  const k = 10 ** d;
  return s.map(([t, v]) => [t, Math.round(v * k) / k] as Pt);
}

export function wilson(p: number, n: number, z = 1.28): [number, number] {
  if (n <= 0) return [0, 1];
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const pctStr = (x: number | null | undefined, d = 1) =>
  x === null || x === undefined || !Number.isFinite(x) ? "–" : `${x >= 0 ? "+" : ""}${x.toFixed(d)}%`;
