import type { Pt } from "./sources";
import type { ForecastOut, FactorOut, MarketForecast } from "./model";
import type { AlertRow } from "./store";

export type { Pt, ForecastOut, FactorOut, MarketForecast, AlertRow };

export type Tone = "pos" | "neg" | "neu";

export interface Metric {
  id: string;
  name: string;
  value: string;
  delta?: string; // e.g. "+1.2% /4周"
  tone: Tone; // is the move supportive (pos) / hostile (neg) for liquidity
  asOf?: string;
  source: string;
  how: string;
  impact: string;
  spark?: number[];
  stale?: boolean;
}

export interface SourceStatus {
  key: string;
  label: string;
  provider: string;
  ok: boolean;
  stale: boolean;
  ms: number;
  latest?: string;
  error?: string;
}

export interface Validation {
  name: string;
  unit: string;
  values: { source: string; value: number }[];
  spreadPct: number;
  tolerancePct: number;
  status: "ok" | "warn" | "single";
  note: string;
}

export interface PolicyEvent {
  bank: string;
  name: string;
  date: string; // ISO
  daysTo: number;
}
export interface RateRow {
  bank: string;
  policyRate: string;
  rateNote: string;
  assets: string;
  assetsChg13w: string;
  assetsChg52w: string;
  stance: string;
}
export interface NewsOut {
  bank: string;
  title: string;
  link: string;
  date: string;
  tag: string;
  stance: "dovish" | "hawkish" | "neutral";
}

export interface SectorRow {
  id: string;
  name: string;
  tvl: number | null;
  ch1d: number | null;
  ch7d: number | null;
  ch30d: number | null;
  flow7d: number | null; // USD
  mcap: number | null;
  mcapCh24h: number | null;
  volume24h: number | null;
  protocols: number;
  top: { name: string; tvl: number; ch7d: number | null }[];
  signal: "accelerating" | "inflow" | "flat" | "outflow";
  note: string;
}
export interface L2Row {
  chain: string;
  tvl: number;
  ch1d: number | null;
  ch7d: number | null;
  ch30d: number | null;
  dex24h: number | null;
  dexCh7d: number | null;
}

export interface ProjectRow {
  slug: string;
  name: string;
  symbol: string;
  category: string;
  chains: string[];
  tvl: number;
  ch1d: number | null;
  ch7d: number | null;
  flow1d: number | null;
  flow7d: number | null;
  excess7d: number | null;
  accel: number | null;
  price7d: number | null;
  price24h: number | null;
  volTvl: number | null; // 24h trading volume / TVL
  mcapTvl: number | null;
  apy: number | null;
  maxApy: number | null;
  rewardShare: number | null;
  unlockLocked: number | null; // % of supply still locked
  fdvMcap: number | null;
  opp: number;
  risk: number;
  flagged: boolean;
  reasons: string[];
  whale: boolean;
  ageDays: number | null;
}

export interface FundingRow {
  asset: string;
  okx8h: number | null;
  hlAnnual: number | null;
  oiUsd: number | null;
  volUsd: number | null;
}

export interface Dashboard {
  version: 2;
  generatedAt: string;
  forecast: ForecastOut;
  marketForecasts?: MarketForecast[];
  alerts: AlertRow[];
  series: Record<string, Pt[]>;
  signals: { ts: number; type: "inject" | "drain"; label: string }[];
  metrics: {
    macro: Metric[];
    equity: Metric[];
    bond: Metric[];
    metals: Metric[];
    crypto: Metric[];
  };
  policy: {
    events: PolicyEvent[];
    rates: RateRow[];
    news: NewsOut[];
    gap: { value: number | null; text: string };
    qt: { status: string; detail: string };
  };
  sectors: SectorRow[];
  l2: L2Row[];
  projects: ProjectRow[];
  crypto: {
    funding: FundingRow[];
    stables: { symbol: string; circ: number; ch7d: number | null; ch30d: number | null }[];
    depth: { okxBid05: number | null; okxAsk05: number | null; krakenBid05: number | null; krakenAsk05: number | null; covered: boolean } | null;
    cex: { total: number; flow1d: number; flow7d: number; top: { name: string; tvl: number; ch7d: number | null }[] } | null;
    global: { mcap: number; vol: number; btcDom: number; ch24h: number } | null;
  };
  auctions: { date: string; type: string; term: string; btc: number; indirectPct: number | null; highYield: number | null }[];
  validation: Validation[];
  sources: SourceStatus[];
  gaps: string[];
}
