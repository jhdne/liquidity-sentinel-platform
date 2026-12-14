import type { Pt } from "./sources";
import { DAY, asOf, change, clamp, lastPt, lastVal, mean, quantile, std, wilson } from "./analytics";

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
  move?: Pt[]; // ICE BofA MOVE Bond Volatility (collateral multiplier)
  g3?: Pt[]; // G3 Central Bank USD Liquidity ($T)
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
export interface RegimePoint {
  ts: number;
  date: string;
  level: number; // 0-100 liquidity state index
  momentum: number; // 4-week change of index (points)
  quadrant: "expansion" | "rebound" | "turbulence" | "contraction";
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
  regimeTrail?: RegimePoint[];
}

export interface PulseSignal {
  key: string;
  name: string;
  value: string;
  delta: string;
  score: number; // -2 to +2 (positive = supportive, negative = stress)
  status: "pos" | "neg" | "neu";
  note: string;
}

export interface FastPulseOut {
  asOf: number;
  index: number; // 0-100 high-frequency liquidity pulse
  label: string;
  divergence: number; // fastPulse.index - slowRegime.index
  divergenceState: "early_warning" | "early_rebound" | "aligned";
  divergenceText: string;
  signals: PulseSignal[];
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
      name: "美元净流动性 4周变化",
      weight: 0.22,
      unit: "%",
      note: "WALCL − TGA − ON RRP 的4周变动，直接衡量美联储体系注入/抽走",
      f: (t) => {
        const a = netliq(t);
        const b = netliq(t - 28 * DAY);
        return a !== null && b ? (a / b - 1) * 100 : null;
      },
    },
    {
      key: "g3_4w",
      name: "G3 全球央行美元流动性 4周",
      weight: 0.08,
      unit: "%",
      note: "Fed + ECB(USD) + BOJ(USD) 合成全球央行水位（借鉴 CrossBorder GLI）",
      f: (t) => (inp.g3 && inp.g3.length > 10 ? pct(inp.g3, t, 28) : null),
    },
    {
      key: "reserves4w",
      name: "银行准备金 4周变化",
      weight: 0.09,
      unit: "%",
      note: "准备金是银行体系真实可用流动性",
      f: (t) => pct(inp.reserves, t, 28),
    },
    {
      key: "tga2w",
      name: "TGA 2周变化（反向）",
      weight: 0.13,
      unit: "%",
      note: "财政部账户回补抽水、释放放水，领先净流动性",
      f: (t) => neg(pct(inp.tga, t, 14)),
    },
    {
      key: "move4w",
      name: "美债波动率 MOVE 4周（反向）",
      weight: 0.08,
      unit: "%",
      note: "抵押品乘数核心阀门：MOVE 上行扩大质押折扣率(haircut)，压缩全球信用乘数",
      f: (t) => (inp.move && inp.move.length > 20 ? neg(pct(inp.move, t, 28)) : null),
    },
    {
      key: "hy4w",
      name: "高收益利差 4周变化（反向）",
      weight: 0.12,
      unit: "pp",
      note: "信用利差走阔=风险偏好与融资条件恶化",
      f: (t) => neg(diff(inp.hy, t, 28)),
    },
    {
      key: "nfci4w",
      name: "金融状况指数 4周变化（反向）",
      weight: 0.08,
      unit: "",
      note: "芝加哥联储 NFCI 上升=金融状况收紧",
      f: (t) => neg(diff(inp.nfci, t, 28)),
    },
    {
      key: "dxy4w",
      name: "美元指数 4周变化（反向）",
      weight: 0.08,
      unit: "%",
      note: "美元走强=全球离岸美元流动性收紧",
      f: (t) => neg(pct(inp.dxy, t, 28)),
    },
    {
      key: "vix4w",
      name: "VIX 4周变化（反向）",
      weight: 0.04,
      unit: "pt",
      note: "波动率上升抑制风险承担与杠杆",
      f: (t) => neg(diff(inp.vix, t, 28)),
    },
    {
      key: "sofrSpread",
      name: "SOFR−联邦基金（反向）",
      weight: 0.04,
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
      weight: 0.04,
      unit: "%",
      note: "广义货币趋势（慢变量，月度）",
      f: (t) => A(inp.m2yoy, t),
    },
  ];

  const totalW = specs.reduce((s, x) => s + x.weight, 0);
  const rows = grid.map((t) => ({ t, v: specs.map((s) => s.f(t)), nl: netliq(t) }));
  const availW = (v: (number | null)[]) => specs.reduce((s, sp, i) => (v[i] !== null ? s + sp.weight : s), 0);
  const valid = rows.filter((r) => r.nl !== null && r.v[0] !== null && availW(r.v) / totalW >= 0.55);
  const mu = specs.map((_, i) => {
    const vs = valid.filter((r) => r.v[i] !== null).map((r) => r.v[i] as number);
    return vs.length ? mean(vs) : 0;
  });
  const sd = specs.map((_, i) => {
    const vs = valid.filter((r) => r.v[i] !== null).map((r) => r.v[i] as number);
    return vs.length > 1 ? std(vs) : 1;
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
  const compSd = std(comp);
  const compMu = mean(comp);
  const compN = comp.map((c) => (c - compMu) / compSd);
  const nlZ = valid.map((r) => zRow(r)[0] as number);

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
  const curRow = valid[cur];
  const curZ = zRow(curRow);
  const curComp = compN[cur];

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
    const neff =
      (w * w) /
      nn.reduce((s, c) => {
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

  const scoreHistory: Pt[] = valid.map(
    (r, i) => [r.t, Math.round(clamp(50 + 22 * compN[i], 0, 100) * 10) / 10] as Pt,
  );

  // Build 16-week Regime Quadrant Trail (CrossBorder Capital GLI Clock style)
  const regimeTrail: RegimePoint[] = [];
  const startIdx = Math.max(4, scoreHistory.length - 16);
  for (let i = startIdx; i < scoreHistory.length; i++) {
    const [ts, lvl] = scoreHistory[i];
    const prevLvl = scoreHistory[i - 4][1];
    const mom = Math.round((lvl - prevLvl) * 10) / 10;
    const quadrant: RegimePoint["quadrant"] =
      lvl >= 50 && mom >= 0
        ? "expansion"
        : lvl < 50 && mom >= 0
          ? "rebound"
          : lvl >= 50 && mom < 0
            ? "turbulence"
            : "contraction";
    regimeTrail.push({
      ts,
      date: new Date(ts).toISOString().slice(0, 10),
      level: lvl,
      momentum: mom,
      quadrant,
    });
  }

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
    asOf: curRow.t,
    composite: curComp,
    index,
    label,
    horizons,
    factors,
    backtest,
    scoreHistory,
    netliq: rows
      .filter((r) => r.nl !== null)
      .map((r) => [r.t, Math.round((r.nl as number) * 10) / 10] as Pt),
    thresholds,
    regimeTrail,
  };
}

/* --------------------- High-Frequency Fast Liquidity Pulse --------------------- */
export interface FastPulseInput {
  macroIndex: number;
  move: Pt[];
  vixRatio: Pt[];
  hy: Pt[];
  sofrSpread: Pt[];
  usdjpy: Pt[];
  dxy: Pt[];
  stableTotal: Pt[];
  btcFundingAnn: number | null;
}

export function runFastPulse(inp: FastPulseInput): FastPulseOut {
  const signals: PulseSignal[] = [];
  const timestamps: number[] = [];
  const pushTs = (s: Pt[]) => {
    const lp = lastPt(s);
    if (lp) timestamps.push(lp[0]);
  };

  // 1. MOVE Bond Volatility (Collateral Multiplier)
  pushTs(inp.move);
  const moveLast = lastVal(inp.move);
  const move5d = change(inp.move, 5);
  if (moveLast !== null) {
    let sc = 0;
    if (moveLast >= 120) sc -= 1.5;
    else if (moveLast >= 105) sc -= 0.7;
    else if (moveLast <= 85) sc += 0.9;
    if (move5d?.pct !== null && move5d?.pct !== undefined) {
      if (move5d.pct >= 12) sc -= 1.0;
      else if (move5d.pct >= 6) sc -= 0.4;
      else if (move5d.pct <= -8) sc += 0.8;
    }
    sc = clamp(sc, -2, 2);
    signals.push({
      key: "move",
      name: "美债波动 MOVE",
      value: moveLast.toFixed(1),
      delta: move5d?.pct != null ? `${move5d.pct >= 0 ? "+" : ""}${move5d.pct.toFixed(1)}% /5d` : "–",
      score: sc,
      status: sc >= 0.4 ? "pos" : sc <= -0.4 ? "neg" : "neu",
      note: "抵押品乘数核心：MOVE 飙升提高回购质押折扣率，立刻压缩杠杆空间",
    });
  }

  // 2. VIX / VIX3M Term Structure
  pushTs(inp.vixRatio);
  const vr = lastVal(inp.vixRatio);
  if (vr !== null) {
    const sc = clamp(vr > 1.05 ? -2 : vr > 0.98 ? -1.2 : vr > 0.92 ? -0.3 : vr < 0.84 ? 1.2 : 0.5, -2, 2);
    signals.push({
      key: "vixTerm",
      name: "VIX 期限结构",
      value: vr.toFixed(3),
      delta: vr >= 1 ? "倒挂(恐慌)" : vr >= 0.93 ? "趋平" : "正常升水",
      score: sc,
      status: sc >= 0.4 ? "pos" : sc <= -0.4 ? "neg" : "neu",
      note: "高于 1.0 为现货倒挂，是短期去杠杆最快警报",
    });
  }

  // 3. HY Credit OAS 5d Slope
  pushTs(inp.hy);
  const hyLast = lastVal(inp.hy);
  const hy5d = change(inp.hy, 5);
  if (hyLast !== null && hy5d) {
    let sc = 0;
    if (hy5d.abs >= 0.35) sc = -1.8;
    else if (hy5d.abs >= 0.15) sc = -0.9;
    else if (hy5d.abs <= -0.15) sc = 1.1;
    else if (hy5d.abs < 0) sc = 0.4;
    if (hyLast >= 5) sc -= 0.5;
    sc = clamp(sc, -2, 2);
    signals.push({
      key: "hy5d",
      name: "高收益利差 5d斜率",
      value: `${hyLast.toFixed(2)}%`,
      delta: `${hy5d.abs >= 0 ? "+" : ""}${(hy5d.abs * 100).toFixed(0)}bp /5d`,
      score: sc,
      status: sc >= 0.4 ? "pos" : sc <= -0.4 ? "neg" : "neu",
      note: "信用利差短期急扩往往领先股市与加密回撤数日",
    });
  }

  // 4. SOFR - FFR Repo Stress
  pushTs(inp.sofrSpread);
  const ss = lastVal(inp.sofrSpread);
  if (ss !== null) {
    const sc = clamp(ss >= 20 ? -2 : ss >= 10 ? -1.2 : ss >= 5 ? -0.4 : ss <= 0 ? 0.8 : 0.2, -2, 2);
    signals.push({
      key: "sofr",
      name: "回购利差 SOFR−FFR",
      value: `${ss.toFixed(0)}bp`,
      delta: ss >= 10 ? "紧张" : ss <= 2 ? "充裕" : "平稳",
      score: sc,
      status: sc >= 0.4 ? "pos" : sc <= -0.4 ? "neg" : "neu",
      note: "银行间美元回购资金温度计，>10bp 说明准备金边际吃紧",
    });
  }

  // 5. USD/JPY 5d Carry-Trade Shock
  pushTs(inp.usdjpy);
  const jpyLast = lastVal(inp.usdjpy);
  const jpy5d = change(inp.usdjpy, 5);
  if (jpyLast !== null && jpy5d?.pct != null) {
    let sc = 0;
    if (jpy5d.pct <= -3.0) sc = -2.0;
    else if (jpy5d.pct <= -1.8) sc = -1.1;
    else if (jpy5d.pct >= 1.2) sc = 0.6;
    else sc = 0.1;
    signals.push({
      key: "usdjpy",
      name: "日元套息 USD/JPY",
      value: jpyLast.toFixed(2),
      delta: `${jpy5d.pct >= 0 ? "+" : ""}${jpy5d.pct.toFixed(2)}% /5d`,
      score: sc,
      status: sc >= 0.4 ? "pos" : sc <= -0.4 ? "neg" : "neu",
      note: "5日急跌 > 2% 代表日元套息交易(Carry Trade)集中平仓，触发全球去杠杆",
    });
  }

  // 6. DXY 5d Squeeze
  pushTs(inp.dxy);
  const dxyLast = lastVal(inp.dxy);
  const dxy5d = change(inp.dxy, 5);
  if (dxyLast !== null && dxy5d?.pct != null) {
    const sc = clamp(-dxy5d.pct * 0.9, -2, 2);
    signals.push({
      key: "dxy5d",
      name: "美元 5日脉冲",
      value: dxyLast.toFixed(2),
      delta: `${dxy5d.pct >= 0 ? "+" : ""}${dxy5d.pct.toFixed(2)}% /5d`,
      score: sc,
      status: sc >= 0.4 ? "pos" : sc <= -0.4 ? "neg" : "neu",
      note: "美元短期急升抽干全球离岸美元流动性",
    });
  }

  // 7. Crypto Native Pulse (Stablecoin 7d + Funding)
  pushTs(inp.stableTotal);
  const st7 = change(inp.stableTotal, 7);
  if (st7?.pct != null) {
    let sc = clamp(st7.pct * 1.4, -1.6, 1.6);
    if (inp.btcFundingAnn !== null && inp.btcFundingAnn > 35) sc -= 0.5;
    sc = clamp(sc, -2, 2);
    signals.push({
      key: "cryptoPulse",
      name: "稳定币 7日脉冲",
      value: `${st7.pct >= 0 ? "+" : ""}${st7.pct.toFixed(2)}%`,
      delta: inp.btcFundingAnn !== null ? `费率 ${inp.btcFundingAnn.toFixed(0)}%` : "链上弹药",
      score: sc,
      status: sc >= 0.4 ? "pos" : sc <= -0.4 ? "neg" : "neu",
      note: "稳定币 7日净铸造代表加密场内高频新增弹药；叠加资金费率防拥挤",
    });
  }

  const avgScore = signals.length ? mean(signals.map((s) => s.score)) : 0;
  const index = clamp(50 + avgScore * 24, 0, 100);
  const label =
    index >= 66 ? "高频强扩张" : index >= 55 ? "高频偏松" : index > 45 ? "高频中性" : index > 34 ? "高频承压" : "高频警报";

  const divergence = Math.round((index - inp.macroIndex) * 10) / 10;
  let divergenceState: FastPulseOut["divergenceState"] = "aligned";
  let divergenceText = "高频快脉冲与周度宏观水位基本一致，趋势延续性强";
  if (divergence <= -14) {
    divergenceState = "early_warning";
    divergenceText = `快信号领先慢变量转弱（剪刀差 ${divergence.toFixed(0)} 分）：高频市场已出现压力，警惕宏观水位随后下拐`;
  } else if (divergence >= 14) {
    divergenceState = "early_rebound";
    divergenceText = `快信号领先慢变量回暖（剪刀差 +${divergence.toFixed(0)} 分）：高频压力率先缓解，关注底部抢跑窗口`;
  }

  return {
    asOf: timestamps.length ? Math.max(...timestamps) : Date.now(),
    index: Math.round(index * 10) / 10,
    label,
    divergence,
    divergenceState,
    divergenceText,
    signals,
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
