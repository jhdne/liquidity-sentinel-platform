import type { Raw } from "./ingest";
import { buildCryptoLayers } from "./crypto-layers";
import { runFastPulse, runMarketModels, runModel } from "./model";
import type { AlertInput } from "./store";
import type { Pt } from "./sources";
import {
  DAY, asOf, change, combine, filterOutliers, lastPt, lastVal, map, pctStr, resample, round, yoy, zOfLast,
} from "./analytics";
import type {
  Dashboard, FundingRow, Metric, NewsOut, PolicyEvent, RateRow, Tone, Validation,
} from "./types";

type Computed = Omit<Dashboard, "alerts"> & { alertInputs: AlertInput[] };

const fmtUsd = (v: number | null | undefined, d = 1) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  if (a >= 1e12) return `$${(v / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `$${(v / 1e9).toFixed(d)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(d)}M`;
  return `$${v.toFixed(0)}`;
};

function compact(s: Pt[], fromMs: number, maxPts = 1100, d = 2): Pt[] {
  let x = s.filter((p) => p[0] >= fromMs);
  if (x.length > maxPts) x = resample(x, Math.ceil((x.length / maxPts) * (x.length > 3000 ? 1 : 1)));
  return round(x, d);
}

interface MkOpts {
  id: string;
  name: string;
  s?: Pt[];
  v?: number | null;
  fmt: (v: number) => string;
  win?: number;
  winLabel?: string;
  mode?: "pct" | "abs";
  absFmt?: (d: number) => string;
  good?: "up" | "down" | "none";
  source: string;
  how: string;
  impact: string;
  stale?: boolean;
  tone?: Tone;
  text?: string;
}
function mk(o: MkOpts): Metric {
  const lp = o.s ? lastPt(o.s) : null;
  const v = o.v ?? lp?.[1] ?? null;
  const win = o.win ?? 7;
  const ch = o.s ? change(o.s, win) : null;
  let delta: string | undefined;
  let sign = 0;
  if (ch) {
    if (o.mode === "abs") {
      delta = `${ch.abs >= 0 ? "+" : ""}${o.absFmt ? o.absFmt(ch.abs) : ch.abs.toFixed(2)} / ${o.winLabel ?? win + "天"}`;
      sign = Math.sign(ch.abs);
    } else if (ch.pct !== null) {
      delta = `${pctStr(ch.pct)} / ${o.winLabel ?? win + "天"}`;
      sign = Math.sign(ch.pct);
    }
  }
  let tone: Tone = o.tone ?? "neu";
  if (!o.tone && sign !== 0 && o.good && o.good !== "none") {
    tone = (o.good === "up") === (sign > 0) ? "pos" : "neg";
  }
  const spark = o.s
    ? resample(o.s.slice(-400), Math.max(1, Math.ceil(Math.min(400, o.s.length) / 40))).map((p) => Math.round(p[1] * 1000) / 1000).slice(-40)
    : undefined;
  return {
    id: o.id,
    name: o.name,
    value: o.text ?? (v === null ? "–" : o.fmt(v)),
    delta,
    tone,
    asOf: lp ? new Date(lp[0]).toISOString().slice(0, 10) : undefined,
    source: o.source,
    how: o.how,
    impact: o.impact,
    spark,
    stale: o.stale,
  };
}

const FOMC = ["2026-01-28", "2026-03-18", "2026-04-29", "2026-06-17", "2026-07-29", "2026-09-16", "2026-10-28", "2026-12-09", "2027-01-27", "2027-03-17"];
const ECB = ["2026-02-05", "2026-03-19", "2026-04-30", "2026-06-11", "2026-07-23", "2026-09-10", "2026-10-29", "2026-12-17", "2027-02-04"];
const BOJ = ["2026-01-23", "2026-03-19", "2026-04-28", "2026-06-16", "2026-07-31", "2026-09-18", "2026-10-30", "2026-12-18", "2027-01-22"];
const BOE = ["2026-02-05", "2026-03-19", "2026-04-30", "2026-06-18", "2026-07-30", "2026-09-17", "2026-11-05", "2026-12-17", "2027-02-04"];

function policyEvents(): PolicyEvent[] {
  const now = Date.now();
  const evs: PolicyEvent[] = [];
  const add = (bank: string, name: string, list: string[]) =>
    list.forEach((d) => {
      const t = Date.parse(d + "T12:00:00Z");
      if (t >= now - DAY) evs.push({ bank, name, date: d, daysTo: Math.ceil((t - now) / DAY) });
    });
  add("Fed", "FOMC 利率决议 + 点阵图/SEP(季度)", FOMC);
  add("ECB", "ECB 货币政策决议", ECB);
  add("BOJ", "BOJ 金融政策会议", BOJ);
  add("BoE", "BoE MPC 决议", BOE);
  for (let m = 0; m < 4; m++) {
    const base = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + m, 20, 12));
    while (base.getUTCDay() === 0 || base.getUTCDay() === 6) base.setUTCDate(base.getUTCDate() + 1);
    if (base.getTime() >= now - DAY)
      evs.push({ bank: "PBOC", name: "LPR 报价（每月20日）", date: base.toISOString().slice(0, 10), daysTo: Math.ceil((base.getTime() - now) / DAY) });
  }
  return evs.sort((a, b) => a.daysTo - b.daysTo).slice(0, 10);
}

function classify(title: string): { tag: string; stance: "dovish" | "hawkish" | "neutral" } {
  const s = title.toLowerCase();
  let stance: "dovish" | "hawkish" | "neutral" = "neutral";
  if (/\b(cut|cuts|lower|lowers|lowering|ease|easing|eases|purchases?|reduce[sd]? the (target|rate))\b/.test(s)) stance = "dovish";
  if (/\b(raise|raises|raised|hike|hikes|tighten|tightening|increase[sd]? the (target|rate))\b/.test(s)) stance = "hawkish";
  let tag = "其他";
  if (/minutes/.test(s)) tag = "会议纪要";
  else if (/balance sheet|securities holdings|asset purchase|runoff|reserve management|repo|standing|swap line|liquidity/.test(s)) tag = "资产负债表/流动性工具";
  else if (/monetary policy|fomc|policy rate|interest rate|rates|decision|statement/.test(s)) tag = "利率/政策声明";
  else if (/speech|remarks|testimony|interview|press conference/.test(s)) tag = "讲话/发布会";
  else if (/stress test|supervis|regulat|capital/.test(s)) tag = "监管";
  return { tag, stance };
}

function pctChange(s: Pt[] | undefined, days: number) {
  const c = change(s, days);
  return c?.pct ?? null;
}

export async function compute(raw: Raw): Promise<Computed> {
  const F = raw.fred;
  const Y = raw.yahoo;
  const missing = ["WALCL", "WTREGEN", "RRPONTSYD", "WRESBAL", "BAMLH0A0HYM2", "NFCI", "DTWEXBGS", "VIXCLS", "SOFR", "DFF", "M2SL"].filter((k) => !F[k]);
  if (missing.length) throw new Error(`关键宏观数据缺失: ${missing.join(", ")}`);

  const staleKeys = new Set(raw.statuses.filter((s) => s.stale).map((s) => s.key));
  const isStale = (k: string) => staleKeys.has(k);

  let removedPts = 0;
  const clean = (s: Pt[] | undefined, dev = 0.35): Pt[] => {
    if (!s) return [];
    const r = filterOutliers(s, dev);
    removedPts += r.removed;
    return r.data;
  };
  const yc = (sym: string, dev?: number) => clean(Y[sym]?.close, dev);

  const spx = yc("^GSPC");
  const btc = yc("BTC-USD", 0.6);
  const eth = yc("ETH-USD", 0.6);
  const gold = yc("GC=F");
  const silver = yc("SI=F", 0.45);
  const copper = yc("HG=F", 0.4);
  const spy = yc("SPY");
  const rsp = yc("RSP");
  const iwm = yc("IWM");
  const tlt = yc("TLT");
  const vix3m = yc("^VIX3M", 0.6);
  const move = yc("^MOVE", 0.5);
  const usdjpy = yc("JPY=X", 0.25);
  const eurusd = yc("EURUSD=X", 0.25);
  const usdcny = yc("CNY=X", 0.25);

  // Build G3 Global Central Bank USD Liquidity ($T) = Fed ($T) + ECB(€M * EURUSD / 1e6) + BOJ(¥100M / USDJPY / 1e4)
  const g3Usd: Pt[] = [];
  if (F.WALCL && F.ECBASSETSW && F.JPNASSETS && eurusd.length && usdjpy.length) {
    const startG3 = Math.max(eurusd[0][0], usdjpy[0][0], Date.parse("2020-01-01"));
    for (const [t, w] of F.WALCL) {
      if (t < startG3) continue;
      const ecb = asOf(F.ECBASSETSW, t);
      const boj = asOf(F.JPNASSETS, t);
      const eu = asOf(eurusd, t);
      const jp = asOf(usdjpy, t);
      if (ecb && boj && eu && jp && jp > 0) {
        const totalTrillions = w / 1e6 + (ecb * eu) / 1e6 + boj / (jp * 1e4);
        if (Number.isFinite(totalTrillions) && totalTrillions > 5) {
          g3Usd.push([t, Math.round(totalTrillions * 100) / 100]);
        }
      }
    }
  }

  const m2yoy = yoy(F.M2SL);
  const forecast = runModel({
    walcl: F.WALCL,
    tga: F.WTREGEN,
    rrp: F.RRPONTSYD,
    reserves: F.WRESBAL,
    hy: F.BAMLH0A0HYM2,
    nfci: F.NFCI,
    dxy: F.DTWEXBGS,
    vix: F.VIXCLS,
    sofr: F.SOFR,
    dff: F.DFF,
    m2yoy,
    move,
    g3: g3Usd,
  });
  const netliq = forecast.netliq;

  const rspSpy = combine(rsp, spy, (a, b) => (a / b) * 100);
  const iwmSpy = combine(iwm, spy, (a, b) => (a / b) * 100);
  const gsr = combine(gold, silver, (a, b) => a / b);
  const cuAu = combine(copper, gold, (a, b) => (a / b) * 1000);
  const vixRatio = combine(F.VIXCLS, vix3m, (a, b) => a / b);
  const sofrSpread = combine(F.SOFR, F.DFF, (a, b) => (a - b) * 100);
  const gap2y = combine(F.DGS2, F.DFF, (a, b) => a - b);
  const gap3m = combine(F.DGS3MO, F.DFF, (a, b) => a - b);
  const pcrEq: Pt[] = raw.cboe.map((c) => [Date.parse(c.date + "T00:00:00Z"), c.equity] as Pt);
  const pcrTot: Pt[] = raw.cboe.map((c) => [Date.parse(c.date + "T00:00:00Z"), c.total] as Pt);

  const rebase = (s: Pt[] | undefined): Pt[] => {
    if (!s) return [];
    const b = asOf(s, Date.parse("2020-01-01"));
    return b ? map(s.filter((p) => p[0] >= Date.parse("2020-01-01")), (v) => (v / b) * 100) : [];
  };

  const stableTotal = (raw.stableTotal ?? []).map((p) => [p[0], p[1] / 1e9] as Pt);
  const crypto = buildCryptoLayers(raw);
  const totalTvl = (raw.chainTvl["Total"] ?? []).map((p) => [p[0], p[1] / 1e9] as Pt);
  const l2tvl = crypto.l2Series.map((p) => [p[0], p[1] / 1e9] as Pt);

  const okxBtcAnn = raw.okxFunding["BTC"] !== undefined ? raw.okxFunding["BTC"] * 3 * 365 * 100 : null;

  const fastPulse = runFastPulse({
    macroIndex: forecast.index,
    move,
    vixRatio,
    hy: F.BAMLH0A0HYM2,
    sofrSpread,
    usdjpy,
    dxy: F.DTWEXBGS,
    stableTotal,
    btcFundingAnn: okxBtcAnn,
  });

  const marketForecasts = runMarketModels({
    macroScoreHistory: forecast.scoreHistory,
    netliq,
    spx,
    rspSpy,
    iwmSpy,
    vix: F.VIXCLS,
    vixRatio,
    gold,
    silver,
    gsr,
    dfii10: F.DFII10 ?? [],
    dxy: F.DTWEXBGS,
    btc,
    eth,
    stableTotal,
    totalTvl,
  });

  const t2020 = Date.parse("2020-01-01");
  const t2015 = Date.parse("2015-01-01");
  const series: Record<string, Pt[]> = {
    netliq: round(netliq, 1),
    scoreIdx: forecast.scoreHistory,
    g3Usd: compact(g3Usd, t2020, 600, 2),
    move: compact(move, t2020, 1200, 1),
    usdjpy: compact(usdjpy, t2020, 1200, 2),
    usdcny: compact(usdcny, t2020, 1200, 3),
    t10yie: compact(F.T10YIE ?? [], t2020, 1000, 2),
    walcl: compact(map(F.WALCL, (v) => v / 1000), t2015, 900, 0),
    tga: compact(map(F.WTREGEN, (v) => v / 1000), t2015, 900, 0),
    rrp: compact(F.RRPONTSYD, t2015, 900, 1),
    reserves: compact(map(F.WRESBAL, (v) => v / 1000), t2015, 900, 0),
    m2yoy: compact(m2yoy, t2015, 400, 2),
    sofr: compact(F.SOFR, t2020, 1000, 2),
    dff: compact(F.DFF, t2020, 1000, 2),
    sofrSpread: compact(sofrSpread, t2020, 1000, 1),
    fedIdx: compact(rebase(F.WALCL), t2020, 400, 1),
    ecbIdx: compact(rebase(F.ECBASSETSW), t2020, 400, 1),
    bojIdx: compact(rebase(F.JPNASSETS), t2020, 100, 1),
    gap2y: compact(gap2y, t2020, 1000, 2),
    gap3m: compact(gap3m, t2020, 1000, 2),
    spx: compact(spx, t2020, 1300, 1),
    rspSpy: compact(rspSpy, t2020, 1300, 2),
    iwmSpy: compact(iwmSpy, t2020, 1300, 2),
    vix: compact(F.VIXCLS, t2020, 1300, 2),
    vixRatio: compact(vixRatio, t2020, 1300, 3),
    pcrEq: round(pcrEq, 2),
    pcrTot: round(pcrTot, 2),
    t10y2y: compact(F.T10Y2Y ?? [], t2020, 1300, 2),
    t10y3m: compact(F.T10Y3M ?? [], t2020, 1300, 2),
    dgs10: compact(F.DGS10 ?? [], t2020, 1300, 2),
    dgs2: compact(F.DGS2 ?? [], t2020, 1300, 2),
    hy: compact(F.BAMLH0A0HYM2, t2020, 1300, 2),
    ig: compact(F.BAMLC0A0CM ?? [], t2020, 1300, 2),
    dfii10: compact(F.DFII10 ?? [], t2020, 1300, 2),
    nfci: compact(F.NFCI, t2015, 700, 3),
    dxy: compact(F.DTWEXBGS, t2020, 1300, 2),
    pd: compact(raw.pd ?? [], t2015, 700, 0),
    gold: compact(gold, t2020, 1300, 1),
    silver: compact(silver, t2020, 1300, 2),
    copper: compact(copper, t2020, 1300, 3),
    gsr: compact(gsr, t2020, 1300, 2),
    cuAu: compact(cuAu, t2020, 1300, 3),
    btc: compact(btc, t2020, 1900, 0),
    eth: compact(eth, t2020, 1900, 1),
    stable: compact(resample(stableTotal, 3), Date.parse("2018-01-01"), 700, 1),
    tvlTotal: compact(resample(totalTvl, 3), Date.parse("2018-01-01"), 700, 1),
    l2tvl: compact(resample(l2tvl, 2), t2020, 700, 2),
    fundBtc: round((raw.okxFundHist["BTC"] ?? []).map((p) => [p[0], p[1] * 100] as Pt), 4),
    fundEth: round((raw.okxFundHist["ETH"] ?? []).map((p) => [p[0], p[1] * 100] as Pt), 4),
    oiBtc: round((raw.okxOiHist ?? []).map((p) => [p[0], p[1] / 1e9] as Pt), 2),
    depthOkx: round(raw.hist.depth.filter((h) => h.v > 0).map((h) => [h.ts, h.v / 1e6] as Pt), 2),
    depthKraken: round(raw.hist.depth.filter((h) => h.v2).map((h) => [h.ts, (h.v2 as number) / 1e6] as Pt), 2),
    cex: round(raw.hist.cex.map((h) => [h.ts, h.v / 1e9] as Pt), 2),
  };

  /* -------- chart annotations: net-liquidity injection / drain episodes -------- */
  const signals: Dashboard["signals"] = [];
  {
    const ch: { t: number; c: number }[] = [];
    for (let i = 4; i < netliq.length; i++) ch.push({ t: netliq[i][0], c: (netliq[i][1] / netliq[i - 4][1] - 1) * 100 });
    const vals = ch.map((x) => x.c);
    const m = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / vals.length);
    let lastT = 0;
    for (const x of ch) {
      if (x.t < Date.parse("2020-06-01")) continue;
      if (x.t - lastT < 8 * 7 * DAY) continue;
      if (x.c < m - 1.6 * sd) {
        signals.push({ ts: x.t, type: "drain", label: `净流动性4周 ${x.c.toFixed(1)}%` });
        lastT = x.t;
      } else if (x.c > m + 1.6 * sd) {
        signals.push({ ts: x.t, type: "inject", label: `净流动性4周 +${x.c.toFixed(1)}%` });
        lastT = x.t;
      }
    }
  }

  /* ----------------------------- Metrics ----------------------------- */
  const walclLast = lastVal(F.WALCL) as number;
  const peak = Math.max(...F.WALCL.map((p) => p[1]));
  const walcl13 = pctChange(F.WALCL, 91);
  const walcl52 = pctChange(F.WALCL, 364);
  const qtStatus =
    walcl13 === null ? "未知" : walcl13 < -0.4 ? "QT 缩表中" : walcl13 > 0.4 ? "扩表 / QE 式购买" : "平台期（准备金管理）";
  const treas13 = pctChange(F.TREAST, 91);
  const mbs13 = pctChange(F.WSHOMCB, 91);
  const qtDetail = `总资产 ${fmtUsd(walclLast * 1e6)}，较峰值 ${(((walclLast / peak) - 1) * 100).toFixed(1)}%；13周 ${pctStr(walcl13)}，52周 ${pctStr(walcl52)}；国债 13周 ${pctStr(treas13)}，MBS 13周 ${pctStr(mbs13)}`;

  const netB = (v: number) => `$${(v / 1000).toFixed(2)}T`;
  const macro: Metric[] = [
    mk({
      id: "netliq", name: "美元净流动性", s: series.netliq, fmt: netB, win: 28, winLabel: "4周", good: "up",
      source: "FRED: WALCL − WTREGEN − RRPONTSYD（自算）",
      how: "净流动性 = Fed 总资产 − 财政部TGA − 隔夜逆回购。观察4周变化方向，并与风险资产（S&P/BTC）叠加比较。",
      impact: "上升=体系内可流向风险资产的美元增多，历史上对 BTC、纳指有数周级领先；下降常伴随风险资产承压。",
    }),
    mk({
      id: "g3Usd", name: "G3 全球央行美元流动性", s: series.g3Usd, fmt: (v) => `$${v.toFixed(2)}T`, win: 28, winLabel: "4周", good: "up",
      source: "Fed + ECB(USD) + BOJ(USD)（自算）",
      how: "将 Fed、ECB、BOJ 资产负债表按实时汇率统一折算为美元加总（借鉴 CrossBorder GLI），避免单看美联储盲区。",
      impact: "全球央行合力扩张才是全球风险资产（黄金/美股/BTC）的真正总水龙头；汇率贬值也会压缩美元计价全球流动性。",
    }),
    mk({
      id: "move", name: "MOVE 美债波动率（抵押品乘数）", s: series.move, fmt: (v) => v.toFixed(1), win: 5, winLabel: "5日", good: "down",
      source: "Yahoo Finance: ^MOVE",
      how: "全球流动性最核心的“抵押品乘数”阀门：低于 90 为低波动宽松期；> 110 警戒；> 130 触发全球去杠杆。",
      impact: "美债是全球回购市场的底层抵押品。MOVE 上行迫使做市商提高质押折扣率(haircut)，直接收缩全市场信用乘数。",
    }),
    mk({
      id: "usdjpy", name: "USD/JPY 日元套息阀门", s: series.usdjpy, fmt: (v) => v.toFixed(2), win: 5, winLabel: "5日", good: "up",
      source: "Yahoo Finance: JPY=X",
      how: "监测全球最大廉价融资货币（日元）的套息平仓冲击。5日急跌 > 2% 代表 Carry Trade 集中平仓。",
      impact: "日元急速升值会迫使跨市场套息资金抛售美股科技股与加密资产以偿还日元负债（如 2024 年 8 月冲击）。",
    }),
    mk({
      id: "walcl", name: "Fed 总资产", s: series.walcl, fmt: (v) => `$${(v / 1000).toFixed(2)}T`, win: 91, winLabel: "13周", good: "up",
      source: "FRED: WALCL", stale: isStale("fred:WALCL"),
      how: "跟踪 QT/QE 进度：13周变化 < -0.4% 视为缩表，> +0.4% 视为扩表。",
      impact: "资产负债表扩张直接创造准备金；缩表减缓则边际利好。",
    }),
    mk({
      id: "reserves", name: "银行准备金", s: series.reserves, fmt: (v) => `$${(v / 1000).toFixed(2)}T`, win: 28, winLabel: "4周", good: "up",
      source: "FRED: WRESBAL",
      how: "准备金接近“充足下限”时，回购市场（SOFR）会先出现压力。配合 SOFR−FFR 利差使用。",
      impact: "准备金快速下降 + SOFR 上行=美元融资紧张，历史上先于信用与风险资产波动。",
    }),
    mk({
      id: "tga", name: "财政部 TGA", s: series.tga, fmt: (v) => `$${v.toFixed(0)}B`, win: 14, winLabel: "2周", good: "down",
      source: "FRED: WTREGEN",
      how: "TGA 上升=财政部从体系抽走现金（发债/税收），下降=向市场放水。留意债务上限与季度缴税日。",
      impact: "TGA 回补期通常压制风险资产，释放期则构成“隐形QE”。",
    }),
    mk({
      id: "rrp", name: "隔夜逆回购 ON RRP", s: series.rrp, fmt: (v) => (v < 10 ? `$${v.toFixed(2)}B` : `$${v.toFixed(0)}B`), win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => `${d.toFixed(Math.abs(d) < 10 ? 2 : 0)}B`, good: "none",
      source: "FRED: RRPONTSYD",
      how: "RRP 是货基的“蓄水池”。余额降至接近 0 后，TGA 回补将直接冲击准备金而非 RRP。",
      impact: "RRP 缓冲耗尽后，流动性对 TGA/缩表更敏感；RRP 回升则体系内资金闲置。",
    }),
    mk({
      id: "sofrSpread", name: "SOFR − 联邦基金（bp）", s: series.sofrSpread, fmt: (v) => `${v.toFixed(0)}bp`, win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => `${d.toFixed(0)}bp`, good: "down",
      source: "FRED（自算）",
      how: "正且扩大 = 回购市场紧张。> +10bp 预警，> +25bp 视为资金压力事件。",
      impact: "资金市场压力会迫使杠杆资金去杠杆，先影响基差/美债，再外溢到股票与加密。",
    }),
    mk({
      id: "dxy", name: "美元广义指数", s: series.dxy, fmt: (v) => v.toFixed(2), win: 28, winLabel: "4周", good: "down",
      source: "FRED: DTWEXBGS",
      how: "美元走强=全球美元流动性收紧（离岸美元更稀缺）。",
      impact: "美元指数快速上行通常对应新兴市场、黄金与加密的压力。",
    }),
    mk({
      id: "nfci", name: "金融状况指数 NFCI", s: series.nfci, fmt: (v) => v.toFixed(3), win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => d.toFixed(3), good: "down",
      source: "FRED: NFCI",
      how: "0 为历史平均，负值=宽松，正值=收紧；看方向与是否上穿 0。",
      impact: "综合 105 项风险/信用/杠杆指标，是流动性“结果”的综合体检。",
    }),
    mk({
      id: "m2", name: "M2 同比", s: series.m2yoy, fmt: (v) => `${v.toFixed(2)}%`, win: 90, winLabel: "3月", mode: "abs", absFmt: (d) => `${d.toFixed(2)}pp`, good: "up",
      source: "FRED: M2SL（自算同比）",
      how: "月度慢变量，看同比拐点与方向；与资产价格存在数月滞后。",
      impact: "M2 同比由负转正/加速是中期流动性环境改善的确认信号。",
    }),
    mk({
      id: "t10yie", name: "10Y 通胀预期（Breakeven）", s: series.t10yie, fmt: (v) => `${v.toFixed(2)}%`, win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => `${d.toFixed(2)}pp`, good: "none",
      source: "FRED: T10YIE",
      how: "名义利率与实际利率之差，衡量市场定价的长期通胀预期。",
      impact: "通胀预期飙升会束缚央行放水空间；温和稳定则利于宽松预期延续。",
    }),
    {
      id: "qt", name: "QT / QE 进度", value: qtStatus, delta: qtDetail, tone: walcl13 !== null && walcl13 < -0.4 ? "neg" : walcl13 !== null && walcl13 > 0.4 ? "pos" : "neu",
      source: "FRED: WALCL/TREAST/WSHOMCB（自算）",
      how: "比较总资产13周/52周变化、国债与 MBS 持仓，判断缩表速度及结构。",
      impact: "缩表放缓/结束是边际流动性利好；重启购债则是明确扩张信号。",
    },
  ];

  const spxLastVix = lastVal(F.VIXCLS);
  const vixRatioLast = lastVal(vixRatio);
  const dollarVol = (sym: string) => {
    const c = Y[sym]?.close;
    const v = Y[sym]?.volume;
    if (!c || !v) return null;
    const vm = new Map(v.map((p) => [p[0], p[1]]));
    const dv = c.filter((p) => vm.has(p[0])).map((p) => [p[0], p[1] * (vm.get(p[0]) as number)] as Pt);
    const avg = (n: number) => dv.slice(-n).reduce((s, p) => s + p[1], 0) / Math.min(n, dv.length);
    return dv.length > 60 ? (avg(20) / avg(60) - 1) * 100 : null;
  };
  const spyVolChg = dollarVol("SPY");
  const gldVolChg = dollarVol("GLD");
  const slvVolChg = dollarVol("SLV");
  const tltVolChg = dollarVol("TLT");
  const margin = F.BOGZ1FL663067003Q ? yoy(F.BOGZ1FL663067003Q.map((p) => [p[0], p[1]] as Pt)) : [];
  const pcrLast = lastVal(pcrEq);

  const equity: Metric[] = [
    mk({ id: "spx", name: "S&P 500", s: series.spx, fmt: (v) => v.toFixed(0), win: 28, winLabel: "4周", good: "up", source: "Yahoo Finance: ^GSPC",
      how: "与净流动性叠加，观察价格是否跟随/背离流动性。", impact: "价格创新高但净流动性下降=脆弱上涨；反之为潜在补涨机会。" }),
    mk({ id: "breadth", name: "市场广度 RSP/SPY (×100)", s: series.rspSpy, fmt: (v) => v.toFixed(2), win: 28, winLabel: "4周", good: "up", source: "Yahoo: RSP、SPY（自算）",
      how: "等权 vs 市值加权比值。上升=参与度扩散，下降=集中于少数权重股。", impact: "广度恶化通常出现在流动性边际收紧阶段，指数更易突发回撤。" }),
    mk({ id: "smallcap", name: "小盘相对强度 IWM/SPY (×100)", s: series.iwmSpy, fmt: (v) => v.toFixed(2), win: 28, winLabel: "4周", good: "up", source: "Yahoo: IWM、SPY（自算）",
      how: "小盘股对融资成本与信用条件最敏感。", impact: "小盘跑赢=融资环境改善，是流动性宽松的早期确认。" }),
    mk({ id: "vix", name: "VIX", s: F.VIXCLS.slice(-400), fmt: (v) => v.toFixed(2), win: 7, winLabel: "1周", good: "down", source: "FRED: VIXCLS",
      how: "> 25 进入压力区，> 35 为恐慌。", impact: "波动率飙升迫使波动率目标/风险平价基金减仓，抽走股票与加密流动性。" }),
    mk({ id: "vixTerm", name: "VIX / VIX3M 期限结构", s: series.vixRatio, fmt: (v) => v.toFixed(3), win: 7, winLabel: "1周", mode: "abs", absFmt: (d) => d.toFixed(3), good: "down", source: "FRED VIXCLS / Yahoo ^VIX3M（自算）",
      how: "> 1 即现货倒挂（backwardation），是短期压力的快速信号。", impact: "倒挂往往伴随去杠杆，持续倒挂意味着流动性仍在收缩。" }),
    mk({ id: "pcr", name: "股票期权 Put/Call", s: series.pcrEq, fmt: (v) => v.toFixed(2), win: 14, winLabel: "2周", mode: "abs", absFmt: (d) => d.toFixed(2), good: "none", source: "Cboe 每日市场统计",
      how: "反向指标：> 1.0 极度避险（潜在反弹），< 0.55 过度乐观（回撤风险）。", impact: "极端读数标示情绪与对冲需求，对短期流动性方向有反向参考意义。" }),
    mk({ id: "spyVol", name: "SPY 成交额 20日/60日", v: spyVolChg, fmt: (v) => pctStr(v), tone: spyVolChg === null ? "neu" : spyVolChg > 0 ? "pos" : "neg", source: "Yahoo（自算，ETF 资金活跃度代理）",
      how: "ETF 成交额放大=资金参与上升；真实申赎净流需 ETF 发行方数据。", impact: "放量上涨确认流动性流入，放量下跌提示资金撤离。" }),
    mk({ id: "margin", name: "券商客户保证金借款 同比", s: margin, fmt: (v) => `${v.toFixed(1)}%`, win: 365, winLabel: "1年", mode: "abs", absFmt: (d) => `${d.toFixed(1)}pp`, good: "up", source: "FRED/Fed Z.1 季度",
      how: "杠杆资金（融资余额）的季度代理，同比高位后回落是去杠杆信号。", impact: "融资余额快速萎缩会放大股票下行，扩张则助推上行。" }),
  ];

  const aucts = raw.auctions ?? [];
  const avgBtc = (a: typeof aucts) => (a.length ? a.reduce((s, x) => s + x.btc, 0) / a.length : null);
  const btcRecent = avgBtc(aucts.slice(0, 8));
  const btcPrior = avgBtc(aucts.slice(8, 24));
  const indRecent = aucts.slice(0, 8).filter((a) => a.indirectPct !== null);
  const indAvg = indRecent.length ? indRecent.reduce((s, a) => s + (a.indirectPct as number), 0) / indRecent.length : null;
  const pdLast = lastVal(raw.pd);

  const bond: Metric[] = [
    mk({ id: "dgs10", name: "10Y 国债收益率", s: series.dgs10, fmt: (v) => `${v.toFixed(2)}%`, win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => `${d.toFixed(2)}pp`, good: "down", source: "FRED: DGS10",
      how: "名义利率上行抬升全球资产折现率。", impact: "快速上行挤压估值与杠杆资金，抑制流动性。" }),
    mk({ id: "dgs2", name: "2Y 国债收益率", s: series.dgs2, fmt: (v) => `${v.toFixed(2)}%`, win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => `${d.toFixed(2)}pp`, good: "down", source: "FRED: DGS2",
      how: "对政策预期最敏感；与联邦基金利率之差即“预期差”。", impact: "2Y 显著低于 FFR=市场押注降息（流动性宽松预期）。" }),
    mk({ id: "t10y2y", name: "10Y − 2Y 利差", s: series.t10y2y, fmt: (v) => `${v.toFixed(2)}pp`, win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => `${d.toFixed(2)}pp`, good: "up", source: "FRED: T10Y2Y",
      how: "倒挂=衰退/紧缩信号；倒挂后陡峭化（bull steepening）往往对应降息交易。", impact: "曲线陡峭化+信用稳定=流动性改善；熊陡则压制风险资产。" }),
    mk({ id: "t10y3m", name: "10Y − 3M 利差", s: series.t10y3m, fmt: (v) => `${v.toFixed(2)}pp`, win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => `${d.toFixed(2)}pp`, good: "up", source: "FRED: T10Y3M",
      how: "纽约联储衰退概率模型使用的利差。", impact: "持续为负=银行净息差受压，信贷收缩风险上升。" }),
    mk({ id: "hy", name: "高收益债 OAS", s: series.hy, fmt: (v) => `${v.toFixed(2)}%`, win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => `${d.toFixed(2)}pp`, good: "down", source: "FRED: BAMLH0A0HYM2（ICE BofA）",
      how: "信用利差走阔 > 50bp/月需警惕；绝对水平 > 5% 进入压力区。", impact: "信用流动性是风险资产的“煤矿金丝雀”，利差走阔通常领先股票回撤。" }),
    mk({ id: "ig", name: "投资级债 OAS", s: series.ig, fmt: (v) => `${v.toFixed(2)}%`, win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => `${d.toFixed(2)}pp`, good: "down", source: "FRED: BAMLC0A0CM",
      how: "与 HY 对比：IG 也走阔说明系统性而非个别板块问题。", impact: "IG 利差走阔意味着企业融资条件全面收紧。" }),
    mk({ id: "dfii10", name: "10Y 实际收益率", s: series.dfii10, fmt: (v) => `${v.toFixed(2)}%`, win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => `${d.toFixed(2)}pp`, good: "down", source: "FRED: DFII10",
      how: "黄金、长久期资产的核心定价锚。", impact: "实际利率下行利好黄金与加密；上行则增加持有非生息资产的机会成本。" }),
    mk({ id: "btcAuction", name: "国债拍卖 认购倍数（近8场均值）", v: btcRecent, fmt: (v) => v.toFixed(2), tone: btcRecent !== null && btcPrior !== null ? (btcRecent >= btcPrior ? "pos" : "neg") : "neu",
      text: btcRecent !== null ? `${btcRecent.toFixed(2)}x${btcPrior !== null ? `（前16场 ${btcPrior.toFixed(2)}x）` : ""}` : "–", source: "US Treasury FiscalData",
      how: "认购倍数下降、尾部扩大代表需求疲弱；对比前期均值。", impact: "拍卖需求疲弱→长端收益率上行→风险资产估值压力。" }),
    mk({ id: "indirect", name: "间接竞标占比（近8场）", v: indAvg, fmt: (v) => `${v.toFixed(1)}%`, tone: "neu", source: "US Treasury FiscalData",
      how: "间接竞标≈外国央行/海外资金需求代理。", impact: "占比下滑暗示海外买盘走弱，一级交易商被迫吸收。" }),
    mk({ id: "pd", name: "一级交易商国债净头寸", s: series.pd, fmt: (v) => `$${v.toFixed(0)}B`, win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => `${d.toFixed(0)}B`, good: "none", v: pdLast, source: "NY Fed Primary Dealer Statistics",
      how: "交易商库存快速堆积=承接能力吃紧（做市容量被占用）。", impact: "库存高位+SOFR 上行=债市流动性脆弱，易触发基差平仓。" }),
    mk({ id: "tlt", name: "TLT 长债 ETF", s: compact(tlt, t2020, 1300, 2), fmt: (v) => `$${v.toFixed(2)}`, win: 28, winLabel: "4周", good: "up", source: "Yahoo: TLT",
      how: "长久期国债价格代理。", impact: "TLT 上涨=长端利率下行，流动性/估值环境改善。" }),
  ];

  const metals: Metric[] = [
    mk({ id: "gold", name: "黄金（COMEX 期货）", s: series.gold, fmt: (v) => `$${v.toFixed(0)}`, win: 28, winLabel: "4周", good: "up", source: "Yahoo: GC=F",
      how: "与实际利率、美元反向比较；价格上行但实际利率也上行说明避险/央行购金驱动。", impact: "黄金是“货币贬值/流动性宽松预期”的定价资产。" }),
    mk({ id: "silver", name: "白银（COMEX 期货）", s: series.silver, fmt: (v) => `$${v.toFixed(2)}`, win: 28, winLabel: "4周", good: "up", source: "Yahoo: SI=F",
      how: "白银兼具金融与工业属性，弹性大于黄金。", impact: "白银跑赢黄金=风险偏好与流动性改善。" }),
    mk({ id: "gsr", name: "金银比", s: series.gsr, fmt: (v) => v.toFixed(1), win: 28, winLabel: "4周", mode: "abs", absFmt: (d) => d.toFixed(1), good: "down", source: "Yahoo（自算）",
      how: "金银比下行=风险偏好抬升；急升=避险。", impact: "极值（>90 / <60）常对应阶段拐点。" }),
    mk({ id: "cuAu", name: "铜/金 比（×1000）", s: series.cuAu, fmt: (v) => v.toFixed(3), win: 28, winLabel: "4周", good: "up", source: "Yahoo: HG=F / GC=F（自算）",
      how: "增长与避险的相对价格，常与美债收益率同向。", impact: "上升=增长/流动性乐观。" }),
    mk({ id: "gldVol", name: "GLD 成交额 20日/60日", v: gldVolChg, fmt: (v) => pctStr(v), tone: gldVolChg === null ? "neu" : gldVolChg > 0 ? "pos" : "neg", source: "Yahoo（自算）",
      how: "以成交额代理资金参与度。", impact: "放量上涨确认资金流入，放量下跌是资金撤离。" }),
    mk({ id: "slvVol", name: "SLV 成交额 20日/60日", v: slvVolChg, fmt: (v) => pctStr(v), tone: slvVolChg === null ? "neu" : slvVolChg > 0 ? "pos" : "neg", source: "Yahoo（自算）",
      how: "白银 ETF 活跃度。", impact: "与 GLD 同步放量=贵金属板块资金全面流入。" }),
    mk({ id: "tltVol", name: "TLT 成交额 20日/60日", v: tltVolChg, fmt: (v) => pctStr(v), tone: "neu", source: "Yahoo（自算）",
      how: "久期资金参与度。", impact: "债券 ETF 放量常伴随利率预期剧烈重定价。" }),
  ];

  /* ------------------------------ Crypto ------------------------------ */
  const hl = raw.hl ?? [];
  const hlOi = hl.reduce((s, a) => s + a.oiUsd, 0);
  const hlFundW = hlOi ? (hl.reduce((s, a) => s + a.funding * a.oiUsd, 0) / hlOi) * 24 * 365 * 100 : null;
  const stableCh30 = pctChange(series.stable, 30);
  const stableCh7 = pctChange(series.stable, 7);
  const cexRef = crypto.cex;
  const g = raw.cg.global?.data;
  const depthTot = raw.okxDepth ? raw.okxDepth.bid05 + raw.okxDepth.ask05 : null;

  const cryptoM: Metric[] = [
    mk({ id: "btc", name: "BTC", s: series.btc, fmt: (v) => `$${v.toFixed(0)}`, win: 28, winLabel: "4周", good: "up", source: "Yahoo: BTC-USD（经 Coinbase/Kraken 交叉验证）",
      how: "与净流动性、稳定币供应叠加判断驱动来源。", impact: "BTC 对全球美元流动性高度敏感，是风险偏好的高 Beta 表达。" }),
    mk({ id: "stable", name: "稳定币总供应", s: series.stable, fmt: (v) => `$${v.toFixed(1)}B`, win: 30, winLabel: "30天", good: "up", source: "DefiLlama Stablecoins",
      how: "净铸造=新增法币进入加密；净赎回=资金离场。看30天趋势与7天加速度。", impact: "稳定币供应是加密场内“弹药”，供应扩张通常领先币价上涨。" }),
    mk({ id: "stable7", name: "稳定币 7日净铸造", v: stableCh7, fmt: (v) => pctStr(v, 2), tone: stableCh7 === null ? "neu" : stableCh7 > 0 ? "pos" : "neg", text: stableCh7 === null ? "–" : `${pctStr(stableCh7, 2)}（30日 ${pctStr(stableCh30, 2)}）`, source: "DefiLlama（自算）",
      how: "7日变化 > 0.3% 视为快速注入；< -0.3% 视为资金撤出。", impact: "短期净铸造骤增常出现在行情启动前后。" }),
    mk({ id: "protocolFees", name: "全链协议 24h 真实费用", v: raw.fees?.total24h ?? null, fmt: (v) => fmtUsd(v), tone: raw.fees?.change_7d != null ? (raw.fees.change_7d >= 0 ? "pos" : "neg") : "neu", text: raw.fees?.total24h ? `${fmtUsd(raw.fees.total24h)}（7d ${pctStr(raw.fees.change_7d)}）` : "–", source: "DefiLlama Fees",
      how: "衡量链上真实经济活动与现金流（Token Terminal 核心指标），不受币价虚胖干扰。", impact: "费用与 TVL 同步扩张代表真实活跃需求，而非单纯激励刷量。" }),
    mk({ id: "perpsVol", name: "链上永续 24h 成交量", v: raw.perps?.total24h ?? null, fmt: (v) => fmtUsd(v), tone: raw.perps?.change_7d != null ? (raw.perps.change_7d >= 0 ? "pos" : "neg") : "neu", text: raw.perps?.total24h ? `${fmtUsd(raw.perps.total24h)}（7d ${pctStr(raw.perps.change_7d)}）` : "–", source: "DefiLlama Perps",
      how: "去中心化永续合约成交量，反映链上杠杆风险偏好与投机热度。", impact: "永续放量叠加低资金费率往往是健康趋势启动。" }),
    mk({ id: "fundOkx", name: "BTC 永续资金费率（年化，OKX）", v: okxBtcAnn, fmt: (v) => `${v.toFixed(1)}%`, tone: okxBtcAnn === null ? "neu" : okxBtcAnn > 30 ? "neg" : okxBtcAnn < 0 ? "pos" : "neu", source: "OKX 公开 API",
      how: "年化 > 30% 多头拥挤；< 0 空头拥挤。极端读数反向参考。", impact: "高费率意味着杠杆多头过度，易发生多杀多；负费率往往是逼空/底部区域。" }),
    mk({ id: "fundHl", name: "全市场 OI 加权资金费率（Hyperliquid）", v: hlFundW, fmt: (v) => `${v.toFixed(1)}%`, tone: hlFundW === null ? "neu" : hlFundW > 25 ? "neg" : hlFundW < 0 ? "pos" : "neu", source: "Hyperliquid",
      how: "覆盖数百个永续合约的 OI 加权平均，比单一币种更能反映全市场杠杆情绪。", impact: "全市场费率与 OI 同步飙升=杠杆泡沫；OI 下降+费率回落=去杠杆完成。" }),
    mk({ id: "oi", name: "BTC 永续未平仓（OKX）", s: series.oiBtc, fmt: (v) => `$${v.toFixed(2)}B`, win: 14, winLabel: "2周", good: "none", source: "OKX rubik 统计",
      how: "OI 与价格背离：价格涨 OI 涨=新资金入场；价格涨 OI 降=空头回补。", impact: "OI 快速膨胀会放大波动，常成为清算级联的燃料。" }),
    mk({ id: "hlOi", name: "永续合约总 OI（Hyperliquid）", v: hlOi || null, fmt: (v) => fmtUsd(v), tone: "neu", source: "Hyperliquid",
      how: "链上永续总敞口。", impact: "敞口增长=杠杆需求上升。" }),
    mk({ id: "depth", name: "BTC 订单簿深度 ±0.5%（OKX）", v: depthTot, fmt: (v) => fmtUsd(v), s: series.depthOkx.length > 1 ? series.depthOkx : undefined, tone: "neu", source: "OKX / Kraken 公开订单簿",
      how: "买卖盘合计深度。深度变薄+波动上升是流动性撤退前兆。", impact: "深度下降使同等资金冲击造成更大价格滑点。" }),
    mk({ id: "cex", name: "CEX 储备 7日变化", v: cexRef?.flow7d ?? null, fmt: (v) => `${v >= 0 ? "+" : ""}${fmtUsd(v)}`, tone: cexRef ? (cexRef.flow7d >= 0 ? "neg" : "pos") : "neu", text: cexRef ? `${cexRef.flow7d >= 0 ? "+" : ""}${fmtUsd(cexRef.flow7d)}（总储备 ${fmtUsd(cexRef.total)}）` : "–", source: "DefiLlama CEX 储备",
      how: "交易所储备上升=潜在抛压/入场资金；下降=提币自托管。", impact: "需结合价格与稳定币同步解读。" }),
    mk({ id: "tvl", name: "DeFi 总 TVL", s: series.tvlTotal, fmt: (v) => `$${v.toFixed(1)}B`, win: 7, winLabel: "7天", good: "up", source: "DefiLlama",
      how: "链上资金存量；受价格影响，需结合净流入与协议费用。", impact: "TVL 上行=链上流动性扩张，对 DeFi 代币有支撑。" }),
    mk({ id: "cgMcap", name: "加密总市值", v: g?.total_market_cap.usd ?? null, fmt: (v) => fmtUsd(v), tone: g ? (g.market_cap_change_percentage_24h_usd >= 0 ? "pos" : "neg") : "neu", text: g ? `${fmtUsd(g.total_market_cap.usd)}（24h ${pctStr(g.market_cap_change_percentage_24h_usd)}，BTC 占比 ${g.market_cap_percentage.btc.toFixed(1)}%）` : "–", source: "CoinGecko",
      how: "BTC 占比下降 + 总市值上升=资金外溢到山寨（流动性扩散）。", impact: "占比上升通常是避险回流 BTC。" }),
  ];

  const hlTop = [...hl].sort((a, b) => b.oiUsd - a.oiUsd);
  const wanted = ["BTC", "ETH", "SOL"];
  const fundingRows: FundingRow[] = [
    ...wanted.map((a) => hl.find((x) => x.name === a)).filter(Boolean),
    ...hlTop.filter((x) => !wanted.includes(x.name)).slice(0, 7),
  ].map((x) => ({
    asset: x!.name,
    okx8h: raw.okxFunding[x!.name] !== undefined ? raw.okxFunding[x!.name] * 100 : null,
    hlAnnual: x!.funding * 24 * 365 * 100,
    oiUsd: x!.oiUsd,
    volUsd: x!.volUsd,
  }));

  /* ----------------------------- Validation ----------------------------- */
  const validation: Validation[] = [];
  const addVal = (name: string, unit: string, values: { source: string; value: number }[], tol: number, mode: "rel" | "abs", note: string) => {
    const vs = values.filter((v) => Number.isFinite(v.value));
    if (vs.length < 2) {
      validation.push({ name, unit, values: vs, spreadPct: 0, tolerancePct: tol, status: "single", note: note + "（仅单一来源可用）" });
      return;
    }
    const mx = Math.max(...vs.map((v) => v.value));
    const mn = Math.min(...vs.map((v) => v.value));
    const spread = mode === "rel" ? ((mx - mn) / ((mx + mn) / 2)) * 100 : mx - mn;
    validation.push({ name, unit, values: vs, spreadPct: spread, tolerancePct: tol, status: spread <= tol ? "ok" : "warn", note });
  };
  const btcY = lastVal(btc);
  addVal("BTC 现价", "USD", [
    ...(btcY ? [{ source: "Yahoo", value: btcY }] : []),
    ...(raw.spot.coinbase ? [{ source: "Coinbase", value: raw.spot.coinbase }] : []),
    ...(raw.spot.kraken ? [{ source: "Kraken", value: raw.spot.kraken }] : []),
  ], 0.6, "rel", "价差(%)，容忍 0.6%");
  addVal("BTC 资金费率 (8h)", "%", [
    ...(raw.okxFunding["BTC"] !== undefined ? [{ source: "OKX", value: raw.okxFunding["BTC"] * 100 }] : []),
    ...(hl.find((x) => x.name === "BTC") ? [{ source: "Hyperliquid(×8)", value: (hl.find((x) => x.name === "BTC") as { funding: number }).funding * 8 * 100 }] : []),
    ...(raw.altFunding.binance !== undefined ? [{ source: "Binance", value: raw.altFunding.binance * 100 }] : []),
    ...(raw.altFunding.bybit !== undefined ? [{ source: "Bybit", value: raw.altFunding.bybit * 100 }] : []),
  ], 0.02, "abs", "绝对差(百分点/8h)，容忍 0.02pp");
  {
    const a = lastPt(spx);
    const b = lastPt(F.SP500 ?? []);
    if (a && b) {
      const aa = asOf(spx, b[0]);
      if (aa) addVal(`S&P 500 (${new Date(b[0]).toISOString().slice(0, 10)})`, "pts", [{ source: "Yahoo", value: aa }, { source: "FRED", value: b[1] }], 0.3, "rel", "同日收盘价差(%)，容忍 0.3%");
    }
  }
  {
    const a = lastVal(F.SOFR);
    const b = lastVal(F.DFF);
    if (a !== null && b !== null) addVal("SOFR vs 联邦基金有效利率", "%", [{ source: "SOFR", value: a }, { source: "DFF", value: b }], 0.4, "abs", "资金市场内在一致性检验(pp)，容忍 0.4pp");
  }
  {
    const a = lastVal(F.T10Y2Y);
    const x = lastVal(F.DGS10);
    const y = lastVal(F.DGS2);
    if (a !== null && x !== null && y !== null) addVal("10Y−2Y 利差 自洽", "pp", [{ source: "FRED T10Y2Y", value: a }, { source: "DGS10−DGS2", value: x - y }], 0.1, "abs", "官方利差 vs 分项相减(pp)");
  }
  validation.push({
    name: "异常值过滤", unit: "点", values: [{ source: "滚动中位数偏离>阈值被剔除", value: removedPts }],
    spreadPct: 0, tolerancePct: 0, status: "single", note: "Yahoo 价格序列使用 ±5 点滚动中位数过滤（股票 35% / BTC 60%）",
  });

  /* --------------------------- Policy section --------------------------- */
  const news: NewsOut[] = raw.news
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 36)
    .map((n) => ({ ...n, ...classify(n.title) }));

  const idxChg = (s: Pt[] | undefined, d: number) => pctStr(pctChange(s, d));
  const rates: RateRow[] = [
    { bank: "Fed", policyRate: `${(lastVal(F.DFF) ?? NaN).toFixed(2)}%`, rateNote: "联邦基金有效利率", assets: `$${(walclLast / 1e6).toFixed(2)}T`, assetsChg13w: pctStr(walcl13), assetsChg52w: pctStr(walcl52), stance: qtStatus },
    { bank: "ECB", policyRate: F.ECBDFR ? `${lastVal(F.ECBDFR)!.toFixed(2)}%` : "–", rateNote: "存款便利利率", assets: F.ECBASSETSW ? `€${(lastVal(F.ECBASSETSW)! / 1e6).toFixed(2)}T` : "–", assetsChg13w: idxChg(F.ECBASSETSW, 91), assetsChg52w: idxChg(F.ECBASSETSW, 364), stance: (pctChange(F.ECBASSETSW, 364) ?? 0) < -2 ? "缩表（APP/PEPP 到期不再投）" : "平台期" },
    { bank: "BOJ", policyRate: "见官方公告", rateNote: "FRED 无实时序列", assets: F.JPNASSETS ? `¥${(lastVal(F.JPNASSETS)! / 1e4).toFixed(0)}万亿` : "–", assetsChg13w: idxChg(F.JPNASSETS, 91), assetsChg52w: idxChg(F.JPNASSETS, 364), stance: "缩减购债/加息路径（以官方为准）" },
    { bank: "BoE", policyRate: F.IUDSOIA ? `${lastVal(F.IUDSOIA)!.toFixed(2)}%` : "–", rateNote: "SONIA（Bank Rate 代理）", assets: "–", assetsChg13w: "–", assetsChg52w: "–", stance: "积极缩表（QT）" },
    { bank: "PBOC", policyRate: "见 LPR 公告", rateNote: "无免费公开 API", assets: "–", assetsChg13w: "–", assetsChg52w: "–", stance: "依赖官方公告 / 需手动或付费数据源" },
  ];
  const gapNow = lastVal(gap2y);
  const gapText =
    gapNow === null
      ? "–"
      : gapNow < -0.5
        ? `2Y 比联邦基金低 ${Math.abs(gapNow).toFixed(2)}pp：市场定价明显降息 → 若 FOMC 不及预期（偏鹰）将收紧流动性；符合预期则已被定价`
        : gapNow > 0.3
          ? `2Y 比联邦基金高 ${gapNow.toFixed(2)}pp：市场定价加息/维持高位更久 → 偏鹰定价，若央行偏鸽将构成流动性利好的预期差`
          : `2Y 与联邦基金接近（${gapNow.toFixed(2)}pp）：市场定价基本持平，预期差有限`;

  /* ------------------------------- Alerts ------------------------------- */
  const alertInputs: AlertInput[] = [];
  const wk = Math.floor(Date.now() / (7 * DAY));
  const dayk = Math.floor(Date.now() / DAY);
  const add = (level: AlertInput["level"], layer: AlertInput["layer"], id: string, title: string, detail: string, daily = false) =>
    alertInputs.push({ dedupeKey: `${id}:${daily ? dayk : wk}`, level, layer, title, detail });

  // High-sensitivity Fast Pulse alerts (daily)
  if (fastPulse.divergenceState === "early_warning") {
    add("critical", "macro", "pulse-div-warn", `高频快脉冲领先转弱（${fastPulse.index.toFixed(0)} vs 宏观 ${forecast.index.toFixed(0)}）`, fastPulse.divergenceText, true);
  } else if (fastPulse.divergenceState === "early_rebound") {
    add("opportunity", "macro", "pulse-div-rebound", `高频快脉冲率先回暖（${fastPulse.index.toFixed(0)} vs 宏观 ${forecast.index.toFixed(0)}）`, fastPulse.divergenceText, true);
  }
  const moveLast = lastVal(move);
  const move5d = pctChange(move, 5);
  if (moveLast !== null && (moveLast >= 115 || (move5d !== null && move5d >= 15))) {
    add(moveLast >= 130 ? "critical" : "warning", "macro", "move-spike", `MOVE 债市波动率飙升至 ${moveLast.toFixed(1)}${move5d !== null ? `（5日 ${pctStr(move5d)}）` : ""}`, "美债波动扩大将提高回购抵押品折扣率(haircut)，迅速压缩全球信用乘数", true);
  }
  const jpy5d = pctChange(usdjpy, 5);
  if (jpy5d !== null && jpy5d <= -2.0) {
    add(jpy5d <= -3.5 ? "critical" : "warning", "macro", "jpy-carry", `USD/JPY 5日急跌 ${jpy5d.toFixed(2)}%（日元套息平仓冲击）`, "日元快速升值触发全球 Carry Trade 去杠杆，警惕科技股与加密联动回撤", true);
  }
  const g3Ch4 = pctChange(series.g3Usd, 28);
  if (g3Ch4 !== null && g3Ch4 <= -2.0) {
    add("warning", "macro", "g3-drain", `G3 全球央行美元流动性 4周收缩 ${g3Ch4.toFixed(1)}%`, "Fed/ECB/BOJ 美元计价合力收缩，全球风险资产承压");
  } else if (g3Ch4 !== null && g3Ch4 >= 2.0) {
    add("opportunity", "macro", "g3-inject", `G3 全球央行美元流动性 4周扩张 +${g3Ch4.toFixed(1)}%`, "全球主要央行美元计价水位同步抬升，利好全球风险资产");
  }

  const nl4 = pctChange(series.netliq, 28);
  if (nl4 !== null) {
    if (nl4 <= -4) add("critical", "macro", "netliq-drain", `净流动性4周骤降 ${nl4.toFixed(1)}%`, "TGA 回补/缩表/RRP 变化合力抽走流动性，风险资产承压概率上升");
    else if (nl4 <= -1.5) add("warning", "macro", "netliq-drain", `净流动性4周收缩 ${nl4.toFixed(1)}%`, "关注 TGA 与准备金，必要时降低杠杆");
    else if (nl4 >= 2) add("opportunity", "macro", "netliq-inject", `净流动性4周注入 +${nl4.toFixed(1)}%`, "美元流动性扩张，历史上利好风险资产（滞后数周）");
  }
  const tga2 = pctChange(series.tga, 14);
  if (tga2 !== null && tga2 >= 15) add("warning", "macro", "tga-up", `TGA 2周飙升 ${tga2.toFixed(0)}%`, "财政部账户回补，直接抽走银行准备金");
  const ss = lastVal(sofrSpread);
  if (ss !== null && ss >= 10) add(ss >= 25 ? "critical" : "warning", "macro", "sofr-stress", `SOFR 高于政策利率 ${ss.toFixed(0)}bp`, "回购市场出现压力，准备金可能接近充足下限", true);
  const res4 = pctChange(series.reserves, 28);
  if (res4 !== null && res4 <= -3) add("warning", "macro", "reserves-down", `准备金4周下降 ${res4.toFixed(1)}%`, "银行体系可用流动性快速下降");
  const hlast = lastVal(F.BAMLH0A0HYM2);
  const h4 = change(series.hy, 28);
  if (hlast !== null && ((h4 && h4.abs >= 0.5) || hlast >= 5)) add("warning", "market", "hy-widen", `高收益利差 ${hlast.toFixed(2)}%（4周 ${h4 ? (h4.abs >= 0 ? "+" : "") + h4.abs.toFixed(2) : "–"}pp）`, "信用流动性收紧，通常领先股票回撤");
  const nf = lastVal(F.NFCI);
  if (nf !== null && nf > 0) add("warning", "macro", "nfci-tight", `金融状况指数转正 ${nf.toFixed(2)}`, "金融状况较历史平均偏紧");
  if (spxLastVix !== null && spxLastVix >= 25) add(spxLastVix >= 35 ? "critical" : "warning", "market", "vix-high", `VIX ${spxLastVix.toFixed(1)}`, "波动率处于压力区，波动率目标型资金被动减仓", true);
  if (vixRatioLast !== null && vixRatioLast > 1) add("critical", "market", "vix-backwardation", `VIX 期限结构倒挂 (${vixRatioLast.toFixed(2)})`, "短期恐慌定价高于中期，去杠杆信号", true);
  const d4 = pctChange(series.dxy, 28);
  if (d4 !== null && d4 >= 2) add("warning", "macro", "usd-up", `美元指数4周上涨 ${d4.toFixed(1)}%`, "全球美元流动性收紧");
  const tm = lastVal(F.T10Y3M);
  if (tm !== null && tm < 0) add("info", "market", "curve-inv", `10Y−3M 倒挂 ${tm.toFixed(2)}pp`, "收益率曲线倒挂，信贷收缩与衰退风险监测");
  if (pcrLast !== null && pcrLast >= 1.0) add("opportunity", "market", "pcr-fear", `股票 Put/Call ${pcrLast.toFixed(2)}（极度避险）`, "反向指标：恐慌极端后常见短期反弹", true);
  if (pcrLast !== null && pcrLast <= 0.55) add("warning", "market", "pcr-greed", `股票 Put/Call ${pcrLast.toFixed(2)}（过度乐观）`, "对冲需求极低，回撤风险上升", true);
  if (btcRecent !== null && btcPrior !== null && btcRecent < btcPrior - 0.2) add("warning", "market", "auction-weak", `国债拍卖认购倍数走弱 (${btcRecent.toFixed(2)}x vs ${btcPrior.toFixed(2)}x)`, "需求疲弱，长端利率上行风险");
  if (stableCh30 !== null && stableCh30 <= -1) add("warning", "market", "stable-out", `稳定币30日净赎回 ${stableCh30.toFixed(2)}%`, "加密场内弹药减少");
  if (stableCh30 !== null && stableCh30 >= 2) add("opportunity", "market", "stable-in", `稳定币30日净铸造 +${stableCh30.toFixed(2)}%`, "新增法币流入加密，领先币价");
  if (okxBtcAnn !== null && okxBtcAnn >= 30) add("warning", "market", "funding-hot", `BTC 资金费率年化 ${okxBtcAnn.toFixed(0)}%`, "多头拥挤，注意清算级联", true);
  if (okxBtcAnn !== null && okxBtcAnn < -5) add("opportunity", "market", "funding-neg", `BTC 资金费率年化 ${okxBtcAnn.toFixed(0)}%（空头拥挤）`, "负费率常对应逼空/底部区域", true);
  for (const s of crypto.sectors) {
    if (s.signal === "accelerating") add("opportunity", "sector", `sector-${s.id}`, `${s.name} 赛道流动性加速流入（7日 ${pctStr(s.ch7d)}）`, s.note);
    else if (s.signal === "outflow" && (s.ch7d ?? 0) <= -8) add("warning", "sector", `sector-out-${s.id}`, `${s.name} 赛道资金流出（7日 ${pctStr(s.ch7d)}）`, s.note);
  }
  crypto.projects
    .filter((p) => p.flagged)
    .slice(0, 6)
    .forEach((p) =>
      add("opportunity", "project", `proj-${p.slug}`, `${p.name}${p.realFlowConfirmed ? " [真流确认]" : ""} 加速流入（机会 ${p.opp} / 风险 ${p.risk}）`, p.reasons.slice(0, 3).join("；") || "TVL 加速增长", true),
    );
  const h2 = forecast.horizons[1];
  if (h2.con >= 0.5) add("warning", "macro", "model-con", `模型：未来2周流动性收缩概率 ${(h2.con * 100).toFixed(0)}%`, `置信区间 ${(h2.ci.con[0] * 100).toFixed(0)}–${(h2.ci.con[1] * 100).toFixed(0)}%`);
  if (h2.exp >= 0.5) add("opportunity", "macro", "model-exp", `模型：未来2周流动性扩张概率 ${(h2.exp * 100).toFixed(0)}%`, `置信区间 ${(h2.ci.exp[0] * 100).toFixed(0)}–${(h2.ci.exp[1] * 100).toFixed(0)}%`);
  const events = policyEvents();
  const nextFomc = events.find((e) => e.bank === "Fed");
  if (nextFomc && nextFomc.daysTo <= 7) add("info", "policy", "fomc-soon", `${nextFomc.daysTo} 天后 FOMC（${nextFomc.date}）`, gapText);

  const z = (k: string) => zOfLast(series[k] ?? [], 365);
  void z;

  const gaps = [
    "PBOC 央行资产负债表与 M2 实时序列：无免费稳定公开 API（当前通过 G3 央行美元合成 + USD/CNY 汇率波动间接监测）",
    "COMEX 金银库存与实物溢价：CME/LBMA 数据为文件下载或付费，未接入",
    "ETF 真实申赎净流入（含 BTC/ETH Spot ETF）：需发行方每日文件或付费 API（当前以成交额变化与稳定币铸造代理）",
    "融资余额（FINRA 月度）：以 Fed Z.1 季度券商保证金借款代理",
    "交易所分币种净流入：需 CryptoQuant/Glassnode 付费 API（当前以 DefiLlama CEX 总储备代理）",
    "代币解锁精确日程：Token Unlocks 为付费 API（当前用未解锁占比 + FDV/MC 代理）",
  ];

  return {
    version: 3,
    generatedAt: new Date().toISOString(),
    forecast,
    fastPulse,
    regimeTrail: forecast.regimeTrail,
    marketForecasts,
    series,
    signals,
    metrics: { macro, equity, bond, metals, crypto: cryptoM },
    policy: { events, rates, news, gap: { value: gapNow, text: gapText }, qt: { status: qtStatus, detail: qtDetail } },
    sectors: crypto.sectors,
    l2: crypto.l2,
    projects: crypto.projects,
    crypto: {
      funding: fundingRows,
      stables: (raw.stableList ?? []).map((s) => ({
        symbol: s.symbol,
        circ: s.circ,
        ch7d: s.prevWeek ? (s.circ / s.prevWeek - 1) * 100 : null,
        ch30d: s.prevMonth ? (s.circ / s.prevMonth - 1) * 100 : null,
      })),
      depth: raw.okxDepth || raw.krakenDepth
        ? {
            okxBid05: raw.okxDepth?.bid05 ?? null,
            okxAsk05: raw.okxDepth?.ask05 ?? null,
            krakenBid05: raw.krakenDepth?.bid05 ?? null,
            krakenAsk05: raw.krakenDepth?.ask05 ?? null,
            covered: (raw.okxDepth?.covered ?? true) && (raw.krakenDepth?.covered ?? true),
          }
        : null,
      cex: crypto.cex,
      global: g
        ? { mcap: g.total_market_cap.usd, vol: g.total_volume.usd, btcDom: g.market_cap_percentage.btc, ch24h: g.market_cap_change_percentage_24h_usd }
        : null,
      perps: raw.perps
        ? { total24h: raw.perps.total24h, total7d: raw.perps.total7d, change1d: raw.perps.change_1d, change7d: raw.perps.change_7d }
        : null,
      fees: raw.fees
        ? { total24h: raw.fees.total24h, total7d: raw.fees.total7d, change7d: raw.fees.change_7d }
        : null,
    },
    auctions: aucts.slice(0, 12).map((a) => ({ date: a.date, type: a.type, term: a.term, btc: a.btc, indirectPct: a.indirectPct, highYield: a.highYield })),
    validation,
    sources: raw.statuses,
    gaps,
    alertInputs,
  };
}
