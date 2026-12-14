import type { Raw } from "./ingest";
import { L2_CHAINS } from "./ingest";
import { DAY, asOf, clamp } from "./analytics";
import type { CgMarket, LlamaProtocol } from "./sources";
import type { L2Row, ProjectRow, SectorRow } from "./types";

const prev = (tvl: number, chg: number | null | undefined) =>
  chg == null || chg <= -99.9 ? null : tvl / (1 + chg / 100);

const TRACKS: { id: string; name: string; cats: string[]; cg?: string }[] = [
  {
    id: "defi",
    name: "DeFi 综合",
    cats: [
      "Lending", "Dexs", "Yield", "Liquid Staking", "CDP", "Derivatives", "Yield Aggregator", "Restaking",
      "Liquid Restaking", "Options", "Leveraged Farming", "Basis Trading", "Staking Pool", "Synthetics",
      "Stablecoin Issuer", "Collateral Markets", "Onchain Capital Allocator", "Risk Curators",
    ],
    cg: "decentralized-finance-defi",
  },
  { id: "l2", name: "Layer2", cats: [], cg: "layer-2" },
  { id: "perps", name: "Perps 衍生品", cats: ["Derivatives", "Options", "Basis Trading"], cg: "perpetuals" },
  { id: "lending", name: "Lending 借贷", cats: ["Lending", "CDP", "Collateral Markets"], cg: "lending-borrowing" },
  { id: "lst", name: "质押 / 再质押", cats: ["Liquid Staking", "Restaking", "Liquid Restaking", "Staking Pool"], cg: "liquid-staking-tokens" },
  { id: "rwa", name: "RWA", cats: ["RWA", "Private Investment Platform"], cg: "real-world-assets-rwa" },
  { id: "ai", name: "AI", cats: ["Decentralized AI", "AI Agents"], cg: "artificial-intelligence" },
  { id: "meme", name: "Meme", cats: ["Meme", "Launchpad"], cg: "meme-token" },
];

const EXCLUDE_PROJECT_CATS = new Set([
  "CEX", "Chain", "Bridge", "Canonical Bridge", "Cross Chain Bridge", "Bridge Aggregator", "Bridge Aggregators",
]);

function pctRankFn(values: (number | null)[]) {
  const sorted = values.filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
  return (v: number | null, dflt = 0.4) => {
    if (v === null || !Number.isFinite(v) || !sorted.length) return dflt;
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (sorted[m] < v) lo = m + 1;
      else hi = m;
    }
    return lo / sorted.length;
  };
}

export function buildCryptoLayers(raw: Raw) {
  const protos = raw.protocols ?? [];
  const feesBySlug = raw.fees?.bySlug ?? {};
  const totalHist = raw.chainTvl["Total"];
  const totalCh7 = totalHist ? pctOf(totalHist, 7) : null;

  /* ---------------- L2 ---------------- */
  const l2: L2Row[] = [];
  for (const c of L2_CHAINS) {
    const h = raw.chainTvl[c];
    if (!h || h.length < 40) continue;
    l2.push({
      chain: c,
      tvl: h[h.length - 1][1],
      ch1d: pctOf(h, 1),
      ch7d: pctOf(h, 7),
      ch30d: pctOf(h, 30),
      dex24h: raw.dex[c]?.total24h ?? null,
      dexCh7d: raw.dex[c]?.change_7d ?? null,
    });
  }
  l2.sort((a, b) => b.tvl - a.tvl);

  const l2Sum = (ts: number) => {
    let s = 0;
    let n = 0;
    for (const r of l2) {
      const v = asOf(raw.chainTvl[r.chain], ts);
      if (v !== null) {
        s += v;
        n++;
      }
    }
    return n ? s : null;
  };
  const refChain = l2[0] ? raw.chainTvl[l2[0].chain] : undefined;
  const l2Series = refChain
    ? refChain
        .filter((p) => p[0] >= Date.now() - 1100 * DAY)
        .map((p) => [p[0], l2Sum(p[0]) ?? 0] as [number, number])
    : [];

  /* ---------------- Sectors ---------------- */
  const cgCats = raw.cg.categories ?? [];
  const sectors: SectorRow[] = TRACKS.map((tr) => {
    let tvl: number | null = null;
    let ch1d: number | null = null;
    let ch7d: number | null = null;
    let ch30d: number | null = null;
    let flow7d: number | null = null;
    let fees24h: number | null = null;
    let fees7d: number | null = null;
    let feesCh7d: number | null = null;
    let count = 0;
    let top: SectorRow["top"] = [];

    if (tr.id === "l2") {
      const aggL2 = (d: number) => {
        let cur = 0;
        let pv = 0;
        for (const r of l2) {
          const h = raw.chainTvl[r.chain];
          if (!h || h.length < 2) continue;
          const t = h[h.length - 1][0];
          const p = asOf(h, t - d * DAY);
          if (p && p > 0) {
            cur += r.tvl;
            pv += p;
          }
        }
        return pv > 0 ? { pct: (cur / pv - 1) * 100, usd: cur - pv } : null;
      };
      tvl = l2.reduce((s, r) => s + r.tvl, 0);
      const a1 = aggL2(1);
      const a7 = aggL2(7);
      const a30 = aggL2(30);
      ch1d = a1?.pct ?? null;
      ch7d = a7?.pct ?? null;
      ch30d = a30?.pct ?? null;
      flow7d = a7?.usd ?? null;
      count = l2.length;
      top = l2.slice(0, 5).map((r) => ({ name: r.chain, tvl: r.tvl, ch7d: r.ch7d }));
    } else {
      const ps = protos.filter((p) => tr.cats.includes(p.category) && (p.tvl ?? 0) > 0);
      count = ps.length;
      const agg = (key: "change_1d" | "change_7d" | "change_1m") => {
        let cur = 0;
        let pv = 0;
        for (const p of ps) {
          const chg = p[key];
          if (chg == null || !Number.isFinite(chg) || Math.abs(chg) > 5000) continue;
          const t = p.tvl ?? 0;
          const pr = prev(t, chg);
          if (pr !== null && pr > 0) {
            cur += t;
            pv += pr;
          }
        }
        return pv > 0 ? { pct: (cur / pv - 1) * 100, usd: cur - pv } : null;
      };
      if (tr.id === "defi" && totalHist && totalHist.length > 35) {
        const latest = totalHist[totalHist.length - 1][1];
        const prev7 = asOf(totalHist, totalHist[totalHist.length - 1][0] - 7 * DAY);
        tvl = latest;
        ch1d = pctOf(totalHist, 1);
        ch7d = pctOf(totalHist, 7);
        ch30d = pctOf(totalHist, 30);
        flow7d = prev7 ? latest - prev7 : null;
        fees24h = raw.fees?.total24h ?? null;
        fees7d = raw.fees?.total7d ?? null;
        feesCh7d = raw.fees?.change_7d ?? null;
      } else {
        tvl = ps.reduce((s, p) => s + (p.tvl ?? 0), 0);
        const a1 = agg("change_1d");
        const a7 = agg("change_7d");
        const a30 = agg("change_1m");
        ch1d = a1?.pct ?? null;
        ch7d = a7?.pct ?? null;
        ch30d = a30?.pct ?? null;
        flow7d = a7?.usd ?? null;

        // Aggregate real protocol fees for the sector
        let f24 = 0;
        let f7 = 0;
        let f7Prev = 0;
        for (const p of ps) {
          const fi = feesBySlug[p.slug];
          if (!fi) continue;
          if (fi.total24h) f24 += fi.total24h;
          if (fi.total7d) {
            f7 += fi.total7d;
            if (fi.change_7dover7d != null && fi.change_7dover7d > -99) {
              f7Prev += fi.total7d / (1 + fi.change_7dover7d / 100);
            }
          }
        }
        fees24h = f24 > 0 ? f24 : null;
        fees7d = f7 > 0 ? f7 : null;
        feesCh7d = f7 > 0 && f7Prev > 0 ? (f7 / f7Prev - 1) * 100 : null;
      }
      top = [...ps]
        .sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0))
        .slice(0, 5)
        .map((p) => ({ name: p.name, tvl: p.tvl ?? 0, ch7d: p.change_7d ?? null }));
    }
    const cg = cgCats.find((c) => c.id === tr.cg);
    let signal: SectorRow["signal"] = "flat";
    let note = "TVL 变化平稳，暂无明确方向";
    if (ch7d !== null) {
      const pace = ch1d !== null ? ch1d * 7 : 0;
      const feeBoost = feesCh7d !== null && feesCh7d > 10;
      if (ch7d >= 6 && pace > ch7d) {
        signal = "accelerating";
        note = feeBoost
          ? "7日显著流入 + 近1日加速 + 协议费用同步大增：真金白银加速注入"
          : "7日显著流入且近1日节奏快于7日均值：流动性加速注入";
      } else if (ch7d >= 2.5) {
        signal = "inflow";
        note = feeBoost
          ? "资金净流入且协议费用扩张，基本面与流动性共振"
          : "资金净流入，关注是否由价格上涨推动（需与费用/市值同步确认）";
      } else if (ch7d <= -3) {
        signal = "outflow";
        note = "TVL 净流出，赛道流动性收缩，警惕踩踏";
      }
    }
    return {
      id: tr.id,
      name: tr.name,
      tvl,
      ch1d,
      ch7d,
      ch30d,
      flow7d,
      fees24h,
      fees7d,
      feesCh7d,
      mcap: cg?.market_cap ?? null,
      mcapCh24h: cg?.market_cap_change_24h ?? null,
      volume24h: cg?.volume_24h ?? null,
      protocols: count,
      top,
      signal,
      note,
    };
  });

  /* ---------------- CEX reserves ---------------- */
  const cexList = protos.filter((p) => p.category === "CEX");
  let cex: { total: number; flow1d: number; flow7d: number; top: { name: string; tvl: number; ch7d: number | null }[] } | null = null;
  if (cexList.length) {
    const total = cexList.reduce((s, p) => s + (p.tvl ?? 0), 0);
    const f = (k: "change_1d" | "change_7d") =>
      cexList.reduce((s, p) => s + ((p.tvl ?? 0) - (prev(p.tvl ?? 0, p[k]) ?? p.tvl ?? 0)), 0);
    cex = {
      total,
      flow1d: f("change_1d"),
      flow7d: f("change_7d"),
      top: [...cexList]
        .sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0))
        .slice(0, 6)
        .map((p) => ({ name: p.name, tvl: p.tvl ?? 0, ch7d: p.change_7d ?? null })),
    };
  }

  /* ---------------- Projects (TVL >= $10M for earlier detection) ---------------- */
  const cgById = new Map<string, CgMarket>();
  (raw.cg.byIds ?? []).forEach((m) => cgById.set(m.id, m));
  const cgBySym = new Map<string, CgMarket>();
  (raw.cg.bySym ?? []).forEach((m) => {
    if (!cgBySym.has(m.symbol.toLowerCase())) cgBySym.set(m.symbol.toLowerCase(), m);
  });
  const tokenOf = (p: LlamaProtocol): CgMarket | null => {
    if (p.gecko_id && cgById.has(p.gecko_id)) return cgById.get(p.gecko_id)!;
    const m = p.symbol ? cgBySym.get(p.symbol.toLowerCase()) : undefined;
    if (!m) return null;
    if (p.mcap && m.market_cap) {
      const r = m.market_cap / p.mcap;
      return r >= 0.25 && r <= 4 ? m : null;
    }
    return m.name.toLowerCase() === p.name.toLowerCase() ? m : null;
  };

  const base = protos.filter(
    (p) =>
      !EXCLUDE_PROJECT_CATS.has(p.category) &&
      (p.tvl ?? 0) >= 10e6 &&
      p.change_7d != null &&
      p.change_1d != null &&
      Math.abs(p.change_7d) <= 5000 &&
      Math.abs(p.change_1d) <= 2000,
  );
  type Draft = Omit<ProjectRow, "opp" | "risk" | "flagged" | "reasons" | "whale"> & { _logFlow: number | null };
  const drafts: Draft[] = base.map((p) => {
    const tvl = p.tvl ?? 0;
    const p1 = prev(tvl, p.change_1d);
    const p7 = prev(tvl, p.change_7d);
    const tok = tokenOf(p);
    const y = raw.yields?.[p.slug];
    const fi = feesBySlug[p.slug];
    const supply = tok ? (tok.max_supply ?? tok.total_supply) : null;
    const flow7d = p7 !== null ? tvl - p7 : null;
    const ch1d = p.change_1d ?? null;
    const ch7d = p.change_7d ?? null;
    const fees24h = fi?.total24h ?? null;
    const fees7d = fi?.total7d ?? null;
    const feesCh7d = fi?.change_7dover7d ?? null;
    const feeYield = fees7d !== null && tvl > 0 ? ((fees7d * 52) / tvl) * 100 : null;
    const realFlowConfirmed = (ch7d ?? 0) >= 5 && (feesCh7d ?? -999) >= 10 && (fees7d ?? 0) >= 50_000;

    return {
      slug: p.slug,
      name: p.name,
      symbol: p.symbol && p.symbol !== "-" ? p.symbol : "",
      category: p.category,
      chains: p.chains,
      tvl,
      ch1d,
      ch7d,
      flow1d: p1 !== null ? tvl - p1 : null,
      flow7d,
      excess7d: ch7d !== null && totalCh7 !== null ? ch7d - totalCh7 : ch7d,
      accel: ch1d !== null && ch7d !== null ? ch1d * 7 - ch7d : null,
      price7d: tok?.price_change_percentage_7d_in_currency ?? null,
      price24h: tok?.price_change_percentage_24h_in_currency ?? null,
      volTvl: tok?.total_volume ? tok.total_volume / tvl : null,
      mcapTvl: tok?.market_cap ? tok.market_cap / tvl : null,
      fees24h,
      fees7d,
      feesCh7d,
      feeYield,
      realFlowConfirmed,
      apy: y ? y.wApy : null,
      maxApy: y ? y.maxApy : null,
      rewardShare: y ? y.rewardShare : null,
      unlockLocked: tok && supply && tok.circulating_supply ? clamp((1 - tok.circulating_supply / supply) * 100, 0, 100) : null,
      fdvMcap: tok?.fully_diluted_valuation && tok.market_cap ? tok.fully_diluted_valuation / tok.market_cap : null,
      ageDays: p.listedAt ? Math.round((Date.now() / 1000 - p.listedAt) / 86400) : null,
      _logFlow: flow7d !== null && flow7d > 0 ? Math.log10(flow7d) : flow7d !== null ? 0 : null,
    };
  });

  const rEx = pctRankFn(drafts.map((d) => d.excess7d));
  const rAc = pctRankFn(drafts.map((d) => d.accel));
  const rFl = pctRankFn(drafts.map((d) => d._logFlow));
  const rFee = pctRankFn(drafts.map((d) => (d.feeYield !== null ? Math.min(d.feeYield, 100) : null)));
  const rYi = pctRankFn(drafts.map((d) => (d.apy !== null ? Math.min(d.apy, 60) : null)));
  const rVo = pctRankFn(drafts.map((d) => d.volTvl));
  const rPump = pctRankFn(drafts.map((d) => d.price7d));
  const rSize = pctRankFn(drafts.map((d) => Math.log10(d.tvl)));

  const projects: ProjectRow[] = drafts.map((d) => {
    const opp =
      100 *
      (0.30 * rEx(d.excess7d) +
        0.18 * rAc(d.accel) +
        0.17 * rFl(d._logFlow) +
        0.15 * rFee(d.feeYield !== null ? Math.min(d.feeYield, 100) : null) +
        0.10 * rVo(d.volTvl) +
        0.10 * rYi(d.apy !== null ? Math.min(d.apy, 60) : null));
    const unlock = d.unlockLocked !== null ? clamp(d.unlockLocked / 60, 0, 1) : 0.4;
    const mercenary = d.rewardShare !== null ? clamp(d.rewardShare, 0, 1) : 0.3;
    const young = d.ageDays !== null ? clamp(1 - d.ageDays / 365, 0, 1) : 0.2;
    const risk =
      100 *
      (0.25 * rPump(d.price7d) +
        0.30 * unlock +
        0.15 * (1 - rSize(Math.log10(d.tvl), 0.5)) +
        0.20 * mercenary +
        0.10 * young);
    const flagged =
      (d.ch7d ?? 0) >= 6 &&
      (d.ch1d ?? 0) > 0.4 &&
      (d.accel ?? 0) > 0 &&
      (d.flow7d ?? 0) >= 2e6 &&
      (d.excess7d ?? 0) > 2.5;
    const whale = (d.flow1d ?? 0) >= 25e6 || (d.flow7d ?? 0) >= 80e6;
    const reasons: string[] = [];
    if ((d.ch7d ?? 0) >= 5) reasons.push(`7日 TVL ${fmtPct(d.ch7d)}（超额 ${fmtPct(d.excess7d)}pp）`);
    if ((d.accel ?? 0) > 2) reasons.push("近1日节奏快于7日均值（加速）");
    if ((d.flow7d ?? 0) >= 5e6) reasons.push(`7日净流入 ≈ $${((d.flow7d ?? 0) / 1e6).toFixed(1)}M`);
    if (d.realFlowConfirmed) reasons.push(`真实费用7d ${fmtPct(d.feesCh7d)}（真流确认）`);
    if (whale) reasons.push("大额资金流入");
    if ((d.feeYield ?? 0) >= 5) reasons.push(`年化费率/TVL ${d.feeYield!.toFixed(1)}%`);
    if ((d.apy ?? 0) >= 8) reasons.push(`池均 APY ${d.apy!.toFixed(1)}%`);
    if ((d.volTvl ?? 0) >= 0.3) reasons.push(`成交量/TVL ${d.volTvl!.toFixed(2)}（交易深度活跃）`);
    const { _logFlow, ...rest } = d;
    void _logFlow;
    return { ...rest, opp: Math.round(opp), risk: Math.round(risk), flagged, reasons, whale };
  });

  projects.sort((a, b) => Number(b.flagged) - Number(a.flagged) || Number(!!b.realFlowConfirmed) - Number(!!a.realFlowConfirmed) || b.opp - a.opp);
  const out = projects.slice(0, 260);

  return { sectors, l2, l2Series, projects: out, cex, totalCh7 };
}

function pctOf(s: [number, number][], days: number): number | null {
  if (s.length < 2) return null;
  const [t, v] = s[s.length - 1];
  const p = asOf(s, t - days * DAY);
  return p ? (v / p - 1) * 100 : null;
}
const fmtPct = (x: number | null | undefined) => (x == null ? "–" : `${x >= 0 ? "+" : ""}${x.toFixed(1)}%`);
