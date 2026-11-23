import type { Pt } from "./sources";
import { DAY, asOf, clamp, mean, quantile, std, wilson } from "./analytics";

export interface ModelInput {
  walcl: Pt[]; // $M weekly (Wed)
  tga: Pt[]; // $M weekly
  rrp: Pt[]; // $B daily
  reserves: Pt[]; // $M weekly
  hy: Pt[];
  nfci: Pt[];
  dxy: Pt[];
  vix: Pt[];
  sofr: Pt[];
  dff: Pt[];
  m2yoy: Pt[];
}

export interface FactorOut {
  key: string;
  name: string;
  weight: number;
  z: number;
  raw: number;
  unit: string;
  note: string;
}
export interface HorizonOut {
  weeks: number;
  exp: number;
  neu: number;
  con: number;
  ci: { exp: [number, number]; neu: [number, number]; con: [number, number] };
  change: { p10: number; median: number; p90: number };
  n: number;
}
export interface ForecastOut {
  asOf: number;
  composite: number; // z-units
  index: number; // 0-100
  label: string;
  horizons: HorizonOut[];
  factors: FactorOut[];
  backtest: { weeks: number; accuracy: number; baseRate: number; n: number } | null;
  scoreHistory: Pt[]; // 0-100 index
  netliq: Pt[]; // $B weekly
  thresholds: Record<number, number>;
}

type Spec = {
  key: string;
  name: string;
  weight: number;
  unit: string;
  note: string;
  f: (t: number) => number | null;
};

export function runModel(inp: ModelInput): ForecastOut {
  const grid = inp.walcl.map((p) => p[0]).filter((t) => t >= Date.parse("2014-01-01"));
  const A = (s: Pt[], t: number) => asOf(s, t);

  const netliq = (t: number): number | null => {
    const w = A(inp.walcl, t);
    const g = A(inp.tga, t);
    const r = A(inp.rrp, t);
    if (w === null || g === null || r === null) return null;
    return w / 1000 - g / 1000 - r;
  };
  const pct = (s: Pt[], t: number, days: number) => {
    const a = A(s, t);
    const b = A(s, t - days * DAY);
    return a !== null && b !== null && b !== 0 ? (a / b - 1) * 100 : null;
  };
  const diff = (s: Pt[], t: number, days: number) => {
    const a = A(s, t);
    const b = A(s, t - days * DAY);
    return a !== null && b !== null ? a - b : null;
  };
  const neg = (x: number | null) => (x === null ? null : -x);

  const specs: Spec[] = [
    {
      key: "netliq4w",
      name: "净流动性 4周变化",
      weight: 0.25,
      unit: "%",
      note: "WALCL − TGA − ON RRP 的4周变动，直接衡量注入/抽走",
      f: (t) => {
        const a = netliq(t);
        const b = netliq(t - 28 * DAY);
        return a !== null && b ? (a / b - 1) * 100 : null;
      },
    },
    {
      key: "reserves4w",
      name: "银行准备金 4周变化",
      weight: 0.1,
      unit: "%",
      note: "准备金是银行体系真实可用流动性",
      f: (t) => pct(inp.reserves, t, 28),
    },
    {
      key: "tga2w",
      name: "TGA 2周变化（反向）",
      weight: 0.15,
      unit: "%",
      note: "财政部账户回补抽水、释放放水，领先净流动性",
      f: (t) => neg(pct(inp.tga, t, 14)),
    },
    {
      key: "hy4w",
      name: "高收益利差 4周变化（反向）",
      weight: 0.15,
      unit: "pp",
      note: "信用利差走阔=风险偏好与融资条件恶化",
      f: (t) => neg(diff(inp.hy, t, 28)),
    },
    {
      key: "nfci4w",
      name: "金融状况指数 4周变化（反向）",
      weight: 0.1,
      unit: "",
      note: "芝加哥联储 NFCI 上升=金融状况收紧",
      f: (t) => neg(diff(inp.nfci, t, 28)),
    },
    {
      key: "dxy4w",
      name: "美元指数 4周变化（反向）",
      weight: 0.1,
      unit: "%",
      note: "美元走强=全球美元流动性收紧",
      f: (t) => neg(pct(inp.dxy, t, 28)),
    },
    {
      key: "vix4w",
      name: "VIX 4周变化（反向）",
      weight: 0.05,
      unit: "pt",
      note: "波动率上升抑制风险承担与杠杆",
      f: (t) => neg(diff(inp.vix, t, 28)),
    },
    {
      key: "sofrSpread",
      name: "SOFR−联邦基金（反向）",
      weight: 0.05,
      unit: "pp",
      note: "回购利率高于政策利率=资金市场紧张",
      f: (t) => {
        const a = A(inp.sofr, t);
        const b = A(inp.dff, t);
        return a !== null && b !== null ? -(a - b) : null;
      },
    },
    {
      key: "m2yoy",
      name: "M2 同比",
      weight: 0.05,
      unit: "%",
      note: "广义货币趋势（慢变量，月度）",
      f: (t) => A(inp.m2yoy, t),
    },
  ];

  // raw factor matrix over the weekly grid (factors with short history, e.g. ICE BofA 3y / SOFR 2018+,
  // are allowed to be missing; the composite is then weight-renormalised over available factors)
  const totalW = specs.reduce((s, x) => s + x.weight, 0);
  const rows = grid.map((t) => ({ t, v: specs.map((s) => s.f(t)), nl: netliq(t) }));
  const availW = (v: (number | null)[]) => specs.reduce((s, sp, i) => (v[i] !== null ? s + sp.weight : s), 0);
  const valid = rows.filter((r) => r.nl !== null && r.v[0] !== null && availW(r.v) / totalW >= 0.6);
  const mu = specs.map((_, i) => mean(valid.filter((r) => r.v[i] !== null).map((r) => r.v[i] as number)));
  const sd = specs.map((_, i) => std(valid.filter((r) => r.v[i] !== null).map((r) => r.v[i] as number)));
  const zRow = (r: { v: (number | null)[] }) =>
    specs.map((_, i) => (r.v[i] === null ? null : clamp(((r.v[i] as number) - mu[i]) / sd[i], -3, 3)));
  const compOf = (r: { v: (number | null)[] }) => {
    const z = zRow(r);
    let sw = 0;
    let sz = 0;
    specs.forEach((sp, i) => {
      if (z[i] !== null) {
        sw += sp.weight;
        sz += sp.weight * (z[i] as number);
      }
    });
    return sz / sw;
  };

  const comp = valid.map(compOf);
  const compSd = std(comp);
  const compMu = mean(comp);
  const compN = comp.map((c) => (c - compMu) / compSd); // standardised composite
  const nlZ = valid.map((r) => zRow(r)[0] as number);

  // Targets: forward k-week % change of net liquidity
  const idxByT = new Map(valid.map((r, i) => [r.t, i]));
  const targets: Record<number, (number | null)[]> = {};
  const thresholds: Record<number, number> = {};
  for (const k of [1, 2, 3, 4]) {
    const y = valid.map((r) => {
      const j = idxByT.get(r.t + k * 7 * DAY);
      return j !== undefined && r.nl ? (((valid[j].nl as number) / r.nl) - 1) * 100 : null;
    });
    targets[k] = y;
    const ys = y.filter((v): v is number => v !== null);
    thresholds[k] = 0.3 * std(ys);
  }

  const cur = valid.length - 1;
  const last = rows[rows.length - 1];
  // use the freshest row even if some factor missing -> fall back to last valid
  const curRow = valid[cur];
  const curZ = zRow(curRow);
  const curComp = compN[cur];

  // features: standardised composite + net-liquidity momentum z
  const feat = (i: number) => [compN[i], nlZ[i]];
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const kernelProbs = (
    center: number[],
    k: number,
    exclude: (j: number) => boolean,
    K: number,
  ) => {
    const cand: { d: number; y: number }[] = [];
    for (let j = 0; j < valid.length; j++) {
      const y = targets[k][j];
      if (y === null || exclude(j)) continue;
      cand.push({ d: dist(center, feat(j)), y });
    }
    cand.sort((a, b) => a.d - b.d);
    const nn = cand.slice(0, Math.min(K, cand.length));
    if (!nn.length) return null;
    const h = Math.max(nn[nn.length - 1].d, 1e-6);
    let w = 0;
    let we = 0;
    let wn = 0;
    let wc = 0;
    for (const c of nn) {
      const wt = 1 - (c.d / (h * 1.0001)) ** 3 > 0 ? (1 - (c.d / (h * 1.0001)) ** 3) ** 3 : 0.01;
      w += wt;
      if (c.y > thresholds[k]) we += wt;
      else if (c.y < -thresholds[k]) wc += wt;
      else wn += wt;
    }
    const ys = nn.map((c) => c.y).sort((a, b) => a - b);
    const neff = (w * w) / nn.reduce((s, c) => {
      const wt = 1 - (c.d / (h * 1.0001)) ** 3 > 0 ? (1 - (c.d / (h * 1.0001)) ** 3) ** 3 : 0.01;
      return s + wt * wt;
    }, 0);
    return { exp: we / w, neu: wn / w, con: wc / w, ys, neff, n: nn.length };
  };

  const nTotal = valid.length;
  const K = Math.max(45, Math.round(nTotal * 0.12));
  const center = feat(cur);
  const horizons: HorizonOut[] = [1, 2, 3, 4].map((k) => {
    const r = kernelProbs(center, k, (j) => j > cur - k, K)!;
    // light shrinkage to base rate (stability)
    const ysAll = targets[k].filter((v): v is number => v !== null);
    const base = {
      exp: ysAll.filter((y) => y > thresholds[k]).length / ysAll.length,
      con: ysAll.filter((y) => y < -thresholds[k]).length / ysAll.length,
      neu: 0,
    };
    base.neu = 1 - base.exp - base.con;
    const lam = 0.8;
    const exp = lam * r.exp + (1 - lam) * base.exp;
    const con = lam * r.con + (1 - lam) * base.con;
    const neu = lam * r.neu + (1 - lam) * base.neu;
    return {
      weeks: k,
      exp,
      neu,
      con,
      ci: {
        exp: wilson(exp, r.neff),
        neu: wilson(neu, r.neff),
        con: wilson(con, r.neff),
      },
      change: { p10: quantile(r.ys, 0.1), median: quantile(r.ys, 0.5), p90: quantile(r.ys, 0.9) },
      n: r.n,
    };
  });

  // Walk-forward-ish backtest at 4 weeks (exclude +/- 8 weeks of the evaluation point)
  let backtest: ForecastOut["backtest"] = null;
  {
    const k = 4;
    let hit = 0;
    let tot = 0;
    const cls = (y: number) => (y > thresholds[k] ? 0 : y < -thresholds[k] ? 2 : 1);
    const counts = [0, 0, 0];
    for (let i = 0; i < nTotal - k; i += 2) {
      const y = targets[k][i];
      if (y === null) continue;
      const r = kernelProbs(feat(i), k, (j) => Math.abs(j - i) < 9, K);
      if (!r) continue;
      const pred = r.exp >= r.neu && r.exp >= r.con ? 0 : r.con >= r.neu ? 2 : 1;
      const truth = cls(y);
      counts[truth]++;
      if (pred === truth) hit++;
      tot++;
    }
    if (tot > 30) {
      backtest = {
        weeks: k,
        accuracy: hit / tot,
        baseRate: Math.max(...counts) / tot,
        n: tot,
      };
    }
  }

  const index = clamp(50 + 22 * curComp, 0, 100);
  const label =
    index >= 66 ? "扩张" : index >= 55 ? "温和扩张" : index > 45 ? "中性" : index > 34 ? "温和收缩" : "收缩";

  const factors: FactorOut[] = specs.map((sp, i) => ({
    key: sp.key,
    name: sp.name,
    weight: sp.weight,
    z: curZ[i] ?? 0,
    raw: curRow.v[i] ?? NaN,
    unit: sp.unit,
    note: sp.note,
  }));

  // unused var guard
  void last;

  return {
    asOf: curRow.t,
    composite: curComp,
    index,
    label,
    horizons,
    factors,
    backtest,
    scoreHistory: valid.map((r, i) => [r.t, Math.round(clamp(50 + 22 * compN[i], 0, 100) * 10) / 10] as Pt),
    netliq: rows
      .filter((r) => r.nl !== null)
      .map((r) => [r.t, Math.round((r.nl as number) * 10) / 10] as Pt),
    thresholds,
  };
}

export interface MarketForecast {
  id: "equity" | "metals" | "crypto";
  name: string;
  targetName: string;
  asOf: number;
  index: number; // 0-100
  label: string;
  horizons: HorizonOut[];
  factors: FactorOut[];
  backtest: { weeks: number; accuracy: number; baseRate: number; n: number } | null;
}

export interface MarketModelInput {
  macroScoreHistory: Pt[];
  netliq: Pt[];
  spx: Pt[];
  rspSpy: Pt[];
  iwmSpy: Pt[];
  vix: Pt[];
  vixRatio: Pt[];
  gold: Pt[];
  silver: Pt[];
  gsr: Pt[];
  dfii10: Pt[];
  dxy: Pt[];
  btc: Pt[];
  eth: Pt[];
  stableTotal: Pt[];
  totalTvl: Pt[];
}

function buildSingleMarketForecast(opts: {
  id: MarketForecast["id"];
  name: string;
  targetName: string;
  targetSeries: Pt[];
  macroScoreHistory: Pt[];
  specs: Spec[];
}): MarketForecast | null {
  const { id, name, targetName, targetSeries, macroScoreHistory, specs } = opts;
  if (targetSeries.length < 60) return null;

  const A = (s: Pt[], t: number) => asOf(s, t);
  const firstT = Math.max(targetSeries[0][0], Date.now() - 5 * 365 * DAY);
  const lastT = targetSeries[targetSeries.length - 1][0];
  const grid: number[] = [];
  for (let t = firstT; t <= lastT; t += 7 * DAY) grid.push(t);
  if (grid.length < 40) return null;

  const totalW = specs.reduce((s, x) => s + x.weight, 0);
  const rows = grid.map((t) => ({
    t,
    v: specs.map((sp) => sp.f(t)),
    tgt: A(targetSeries, t),
    macro: A(macroScoreHistory, t),
  }));
  const availW = (v: (number | null)[]) =>
    specs.reduce((s, sp, i) => (v[i] !== null ? s + sp.weight : s), 0);
  const valid = rows.filter((r) => r.tgt !== null && r.tgt > 0 && availW(r.v) / totalW >= 0.6);
  if (valid.length < 35) return null;

  const mu = specs.map((_, i) => {
    const vals = valid.filter((r) => r.v[i] !== null).map((r) => r.v[i] as number);
    return vals.length ? mean(vals) : 0;
  });
  const sd = specs.map((_, i) => {
    const vals = valid.filter((r) => r.v[i] !== null).map((r) => r.v[i] as number);
    return vals.length > 1 ? std(vals) : 1;
  });

  const zRow = (r: { v: (number | null)[] }) =>
    specs.map((_, i) => (r.v[i] === null ? null : clamp(((r.v[i] as number) - mu[i]) / sd[i], -3, 3)));

  const compOf = (r: { v: (number | null)[] }) => {
    const z = zRow(r);
    let sw = 0;
    let sz = 0;
    specs.forEach((sp, i) => {
      if (z[i] !== null) {
        sw += sp.weight;
        sz += sp.weight * (z[i] as number);
      }
    });
    return sw > 0 ? sz / sw : 0;
  };

  const comp = valid.map(compOf);
  const compMu = mean(comp);
  const compSd = std(comp);
  const compN = comp.map((c) => (c - compMu) / compSd);
  const macroZ = valid.map((r) => (r.macro !== null ? clamp((r.macro - 50) / 22, -3, 3) : 0));

  const idxByT = new Map(valid.map((r, i) => [r.t, i]));
  const targets: Record<number, (number | null)[]> = {};
  const thresholds: Record<number, number> = {};
  for (const k of [1, 2, 3, 4]) {
    const y = valid.map((r) => {
      const j = idxByT.get(r.t + k * 7 * DAY);
      return j !== undefined && r.tgt ? (((valid[j].tgt as number) / r.tgt) - 1) * 100 : null;
    });
    targets[k] = y;
    const ys = y.filter((v): v is number => v !== null);
    thresholds[k] = ys.length > 5 ? 0.3 * std(ys) : 1;
  }

  const cur = valid.length - 1;
  const curRow = valid[cur];
  const curZ = zRow(curRow);
  const curComp = compN[cur];

  const feat = (i: number) => [compN[i], macroZ[i]];
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], 0.6 * (a[1] - b[1]));
  const kernelProbs = (
    center: number[],
    k: number,
    exclude: (j: number) => boolean,
    K: number,
  ) => {
    const cand: { d: number; y: number }[] = [];
    for (let j = 0; j < valid.length; j++) {
      const y = targets[k][j];
      if (y === null || exclude(j)) continue;
      cand.push({ d: dist(center, feat(j)), y });
    }
    cand.sort((a, b) => a.d - b.d);
    const nn = cand.slice(0, Math.min(K, cand.length));
    if (!nn.length) return null;
    const h = Math.max(nn[nn.length - 1].d, 1e-6);
    let w = 0;
    let we = 0;
    let wn = 0;
    let wc = 0;
    for (const c of nn) {
      const wt = 1 - (c.d / (h * 1.0001)) ** 3 > 0 ? (1 - (c.d / (h * 1.0001)) ** 3) ** 3 : 0.01;
      w += wt;
      if (c.y > thresholds[k]) we += wt;
      else if (c.y < -thresholds[k]) wc += wt;
      else wn += wt;
    }
    const ys = nn.map((c) => c.y).sort((a, b) => a - b);
    const neff =
      (w * w) /
      nn.reduce((s, c) => {
        const wt = 1 - (c.d / (h * 1.0001)) ** 3 > 0 ? (1 - (c.d / (h * 1.0001)) ** 3) ** 3 : 0.01;
        return s + wt * wt;
      }, 0);
    return { exp: we / w, neu: wn / w, con: wc / w, ys, neff, n: nn.length };
  };

  const nTotal = valid.length;
  const K = Math.max(25, Math.round(nTotal * 0.16));
  const center = feat(cur);
  const horizons: HorizonOut[] = [1, 2, 3, 4].map((k) => {
    const r = kernelProbs(center, k, (j) => j > cur - k, K);
    const ysAll = targets[k].filter((v): v is number => v !== null);
    const base = {
      exp: ysAll.length ? ysAll.filter((y) => y > thresholds[k]).length / ysAll.length : 0.33,
      con: ysAll.length ? ysAll.filter((y) => y < -thresholds[k]).length / ysAll.length : 0.33,
      neu: 0,
    };
    base.neu = Math.max(0, 1 - base.exp - base.con);
    if (!r) {
      return {
        weeks: k,
        exp: base.exp,
        neu: base.neu,
        con: base.con,
        ci: { exp: [0, 1], neu: [0, 1], con: [0, 1] },
        change: { p10: 0, median: 0, p90: 0 },
        n: 0,
      };
    }
    const lam = 0.8;
    const exp = lam * r.exp + (1 - lam) * base.exp;
    const con = lam * r.con + (1 - lam) * base.con;
    const neu = lam * r.neu + (1 - lam) * base.neu;
    return {
      weeks: k,
      exp,
      neu,
      con,
      ci: {
        exp: wilson(exp, r.neff),
        neu: wilson(neu, r.neff),
        con: wilson(con, r.neff),
      },
      change: { p10: quantile(r.ys, 0.1), median: quantile(r.ys, 0.5), p90: quantile(r.ys, 0.9) },
      n: r.n,
    };
  });

  let backtest: MarketForecast["backtest"] = null;
  {
    const k = 4;
    let hit = 0;
    let tot = 0;
    const cls = (y: number) => (y > thresholds[k] ? 0 : y < -thresholds[k] ? 2 : 1);
    const counts = [0, 0, 0];
    for (let i = 0; i < nTotal - k; i += 2) {
      const y = targets[k][i];
      if (y === null) continue;
      const r = kernelProbs(feat(i), k, (j) => Math.abs(j - i) < 9, K);
      if (!r) continue;
      const pred = r.exp >= r.neu && r.exp >= r.con ? 0 : r.con >= r.neu ? 2 : 1;
      const truth = cls(y);
      counts[truth]++;
      if (pred === truth) hit++;
      tot++;
    }
    if (tot > 20) {
      backtest = {
        weeks: k,
        accuracy: hit / tot,
        baseRate: Math.max(...counts) / tot,
        n: tot,
      };
    }
  }

  const index = clamp(50 + 22 * curComp, 0, 100);
  const label =
    index >= 66 ? "扩张" : index >= 55 ? "温和扩张" : index > 45 ? "中性" : index > 34 ? "温和收缩" : "收缩";

  const factors: FactorOut[] = specs.map((sp, i) => ({
    key: sp.key,
    name: sp.name,
    weight: sp.weight,
    z: curZ[i] ?? 0,
    raw: curRow.v[i] ?? NaN,
    unit: sp.unit,
    note: sp.note,
  }));

  return {
    id,
    name,
    targetName,
    asOf: curRow.t,
    index,
    label,
    horizons,
    factors,
    backtest,
  };
}

export function runMarketModels(inp: MarketModelInput): MarketForecast[] {
  const A = (s: Pt[], t: number) => asOf(s, t);
  const pct = (s: Pt[], t: number, days: number) => {
    const a = A(s, t);
    const b = A(s, t - days * DAY);
    return a !== null && b !== null && b !== 0 ? (a / b - 1) * 100 : null;
  };
  const diff = (s: Pt[], t: number, days: number) => {
    const a = A(s, t);
    const b = A(s, t - days * DAY);
    return a !== null && b !== null ? a - b : null;
  };
  const neg = (x: number | null) => (x === null ? null : -x);

  const eq = buildSingleMarketForecast({
    id: "equity",
    name: "美股流动性指数",
    targetName: "S&P 500",
    targetSeries: inp.spx,
    macroScoreHistory: inp.macroScoreHistory,
    specs: [
      { key: "breadth", name: "市场广度 RSP/SPY 4周", weight: 0.25, unit: "%", note: "等权相对市值加权走强=资金扩散", f: (t) => pct(inp.rspSpy, t, 28) },
      { key: "smallcap", name: "小盘强度 IWM/SPY 4周", weight: 0.25, unit: "%", note: "小盘股对融资与信用最敏感", f: (t) => pct(inp.iwmSpy, t, 28) },
      { key: "vix4w", name: "VIX 4周变化（反向）", weight: 0.2, unit: "pt", note: "波动率回落释放杠杆资金", f: (t) => neg(diff(inp.vix, t, 28)) },
      { key: "vixTerm", name: "VIX/VIX3M 期限（反向）", weight: 0.15, unit: "", note: "低于1为正常升水结构", f: (t) => neg(A(inp.vixRatio, t)) },
      { key: "spx4w", name: "S&P 500 4周动量", weight: 0.15, unit: "%", note: "指数价格动量确认", f: (t) => pct(inp.spx, t, 28) },
    ],
  });

  const metals = buildSingleMarketForecast({
    id: "metals",
    name: "贵金属流动性指数",
    targetName: "COMEX 黄金",
    targetSeries: inp.gold,
    macroScoreHistory: inp.macroScoreHistory,
    specs: [
      { key: "gold4w", name: "黄金 4周动量", weight: 0.25, unit: "%", note: "主流动量与买盘持续性", f: (t) => pct(inp.gold, t, 28) },
      { key: "silver4w", name: "白银 4周动量", weight: 0.2, unit: "%", note: "高弹性贵金属确认资金流入", f: (t) => pct(inp.silver, t, 28) },
      { key: "real4w", name: "10Y 实际利率 4周（反向）", weight: 0.25, unit: "pp", note: "实际利率下行降低持有黄金机会成本", f: (t) => neg(diff(inp.dfii10, t, 28)) },
      { key: "dxy4w", name: "美元指数 4周（反向）", weight: 0.15, unit: "%", note: "美元走弱利好贵金属定价", f: (t) => neg(pct(inp.dxy, t, 28)) },
      { key: "gsr4w", name: "金银比 4周（反向）", weight: 0.15, unit: "%", note: "金银比下行代表板块风险偏好抬升", f: (t) => neg(pct(inp.gsr, t, 28)) },
    ],
  });

  const crypto = buildSingleMarketForecast({
    id: "crypto",
    name: "加密货币流动性指数",
    targetName: "BTC",
    targetSeries: inp.btc,
    macroScoreHistory: inp.macroScoreHistory,
    specs: [
      { key: "stable4w", name: "稳定币总供应 4周", weight: 0.3, unit: "%", note: "稳定币净铸造是加密场内核心弹药", f: (t) => pct(inp.stableTotal, t, 28) },
      { key: "tvl4w", name: "DeFi 总 TVL 4周", weight: 0.25, unit: "%", note: "链上资金存量扩张", f: (t) => pct(inp.totalTvl, t, 28) },
      { key: "btc4w", name: "BTC 4周动量", weight: 0.2, unit: "%", note: "龙头资产流动性动量", f: (t) => pct(inp.btc, t, 28) },
      { key: "eth4w", name: "ETH 4周动量", weight: 0.1, unit: "%", note: "风险偏好外溢确认", f: (t) => pct(inp.eth, t, 28) },
      { key: "netliq4w", name: "美元净流动性 4周", weight: 0.15, unit: "%", note: "宏观美元水位外溢至加密", f: (t) => pct(inp.netliq, t, 28) },
    ],
  });

  return [eq, metals, crypto].filter((x): x is MarketForecast => x !== null);
}
