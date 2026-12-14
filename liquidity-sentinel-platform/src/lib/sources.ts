/**
 * Raw data fetchers for public, key-less endpoints.
 * FRED (CSV), Yahoo Finance, DefiLlama (TVL / Stablecoins / Yields / Fees / Perps),
 * CoinGecko, OKX, Hyperliquid, Binance/Bybit (optional), Kraken, Coinbase, Cboe,
 * US Treasury FiscalData, NY Fed, central-bank RSS feeds.
 *
 * Timeouts are tuned for Vercel Serverless (60s total budget).
 */

export type Pt = [number, number]; // [epoch ms (UTC day), value]

const UA = "Mozilla/5.0 (compatible; LiquiditySentinel/3.0; +https://github.com)";

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 12000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      ...init,
      headers: { "user-agent": UA, accept: "*/*", ...(init.headers ?? {}) },
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${url.slice(0, 80)}`);
    return res;
  } finally {
    clearTimeout(t);
  }
}

export async function getJson<T>(url: string, init: RequestInit = {}, ms = 12000): Promise<T> {
  if (url.includes("api.coingecko.com") && process.env.COINGECKO_API_KEY) {
    init = { ...init, headers: { ...(init.headers ?? {}), "x-cg-demo-api-key": process.env.COINGECKO_API_KEY } };
  }
  const res = await fetchWithTimeout(url, init, ms);
  return (await res.json()) as T;
}
export async function getText(url: string, init: RequestInit = {}, ms = 12000): Promise<string> {
  const res = await fetchWithTimeout(url, init, ms);
  return await res.text();
}

const DAY = 86400000;
const dayStart = (ms: number) => Math.floor(ms / DAY) * DAY;

/* ------------------------------ FRED ------------------------------ */
export async function fred(id: string, cosd = "2013-06-01"): Promise<Pt[]> {
  const csv = await getText(
    `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${cosd}`,
    {},
    14000,
  );
  const out: Pt[] = [];
  const lines = csv.trim().split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const [d, v] = lines[i].split(",");
    if (!v || v === ".") continue;
    const val = Number(v);
    const ts = Date.parse(d + "T00:00:00Z");
    if (Number.isFinite(val) && Number.isFinite(ts)) out.push([ts, val]);
  }
  if (!out.length) throw new Error(`FRED ${id}: empty`);
  return out;
}

/* ------------------------------ Yahoo ------------------------------ */
export interface YahooSeries {
  close: Pt[];
  volume: Pt[];
  last: number | null;
}
export async function yahoo(sym: string, range = "5y"): Promise<YahooSeries> {
  const j = await getJson<{
    chart: {
      result?: {
        meta: { regularMarketPrice?: number };
        timestamp?: number[];
        indicators: { quote: { close: (number | null)[]; volume: (number | null)[] }[] };
      }[];
    };
  }>(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=1d`,
    {},
    12000,
  );
  const r = j.chart.result?.[0];
  if (!r?.timestamp) throw new Error(`Yahoo ${sym}: no data`);
  const q = r.indicators.quote[0];
  const close: Pt[] = [];
  const volume: Pt[] = [];
  r.timestamp.forEach((t, i) => {
    const ts = dayStart(t * 1000);
    const c = q.close[i];
    if (c != null && Number.isFinite(c)) {
      if (close.length && close[close.length - 1][0] === ts) close[close.length - 1][1] = c;
      else close.push([ts, c]);
    }
    const v = q.volume?.[i];
    if (v != null && v > 0) volume.push([ts, v]);
  });
  return { close, volume, last: r.meta.regularMarketPrice ?? null };
}

/* ---------------------------- DefiLlama ---------------------------- */
export interface LlamaProtocol {
  name: string;
  slug: string;
  symbol: string;
  category: string;
  chains: string[];
  chain?: string;
  tvl: number | null;
  change_1h?: number | null;
  change_1d?: number | null;
  change_7d?: number | null;
  change_1m?: number | null;
  gecko_id?: string | null;
  mcap?: number | null;
  logo?: string;
  listedAt?: number;
  audits?: string | null;
}
export async function llamaProtocols(): Promise<LlamaProtocol[]> {
  const raw = await getJson<LlamaProtocol[]>("https://api.llama.fi/protocols", {}, 18000);
  return raw
    .filter((p) => typeof p.tvl === "number")
    .map((p) => ({
      name: p.name,
      slug: p.slug,
      symbol: p.symbol,
      category: p.category,
      chains: p.chains?.slice(0, 6) ?? [],
      chain: p.chain,
      tvl: p.tvl,
      change_1h: p.change_1h ?? null,
      change_1d: p.change_1d ?? null,
      change_7d: p.change_7d ?? null,
      change_1m: p.change_1m ?? null,
      gecko_id: p.gecko_id ?? null,
      mcap: p.mcap ?? null,
      listedAt: p.listedAt,
      audits: p.audits ?? null,
    }))
    .filter((p) => (p.tvl ?? 0) > 1_000_000 || p.category === "CEX");
}

export interface LlamaPoolAgg {
  tvl: number;
  maxApy: number;
  wApy: number;
  rewardShare: number;
  pools: number;
}
export async function llamaYieldsByProject(): Promise<Record<string, LlamaPoolAgg>> {
  const j = await getJson<{
    data: { project: string; tvlUsd: number; apy: number | null; apyReward: number | null }[];
  }>("https://yields.llama.fi/pools", {}, 20000);
  const agg: Record<string, LlamaPoolAgg & { _w: number; _r: number }> = {};
  for (const p of j.data) {
    if (!p.tvlUsd || p.tvlUsd < 250_000) continue;
    const apy = p.apy ?? 0;
    if (apy < 0 || apy > 1000) continue;
    const a = (agg[p.project] ??= { tvl: 0, maxApy: 0, wApy: 0, rewardShare: 0, pools: 0, _w: 0, _r: 0 });
    a.tvl += p.tvlUsd;
    a.pools += 1;
    a._w += apy * p.tvlUsd;
    a._r += (p.apyReward ?? 0) * p.tvlUsd;
    if (p.tvlUsd > 1_000_000 && apy > a.maxApy) a.maxApy = apy;
  }
  const out: Record<string, LlamaPoolAgg> = {};
  for (const [k, a] of Object.entries(agg)) {
    out[k] = {
      tvl: a.tvl,
      maxApy: a.maxApy,
      wApy: a._w / a.tvl,
      rewardShare: a._w > 0 ? a._r / a._w : 0,
      pools: a.pools,
    };
  }
  return out;
}

export interface LlamaFeeItem {
  slug: string;
  name: string;
  category: string;
  total24h: number | null;
  total7d: number | null;
  change_7dover7d: number | null;
}
export async function llamaFeesOverview(): Promise<{
  total24h: number | null;
  total7d: number | null;
  change_7d: number | null;
  bySlug: Record<string, LlamaFeeItem>;
}> {
  const j = await getJson<{
    total24h?: number;
    total7d?: number;
    change_7dover7d?: number;
    protocols?: {
      slug?: string;
      name?: string;
      category?: string;
      total24h?: number | null;
      total7d?: number | null;
      change_7dover7d?: number | null;
    }[];
  }>(
    "https://api.llama.fi/overview/fees?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true",
    {},
    16000,
  );
  const bySlug: Record<string, LlamaFeeItem> = {};
  for (const p of j.protocols ?? []) {
    if (!p.slug) continue;
    if ((p.total24h ?? 0) <= 0 && (p.total7d ?? 0) <= 0) continue;
    bySlug[p.slug] = {
      slug: p.slug,
      name: p.name ?? p.slug,
      category: p.category ?? "",
      total24h: typeof p.total24h === "number" && Number.isFinite(p.total24h) ? p.total24h : null,
      total7d: typeof p.total7d === "number" && Number.isFinite(p.total7d) ? p.total7d : null,
      change_7dover7d:
        typeof p.change_7dover7d === "number" && Number.isFinite(p.change_7dover7d) ? p.change_7dover7d : null,
    };
  }
  return {
    total24h: typeof j.total24h === "number" ? j.total24h : null,
    total7d: typeof j.total7d === "number" ? j.total7d : null,
    change_7d: typeof j.change_7dover7d === "number" ? j.change_7dover7d : null,
    bySlug,
  };
}

export async function llamaPerpsOverview(): Promise<{
  total24h: number | null;
  total7d: number | null;
  change_1d: number | null;
  change_7d: number | null;
}> {
  const j = await getJson<{
    total24h?: number;
    total7d?: number;
    change_1d?: number;
    change_7d?: number;
  }>(
    "https://api.llama.fi/overview/derivatives?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true",
    {},
    15000,
  );
  return {
    total24h: typeof j.total24h === "number" ? j.total24h : null,
    total7d: typeof j.total7d === "number" ? j.total7d : null,
    change_1d: typeof j.change_1d === "number" ? j.change_1d : null,
    change_7d: typeof j.change_7d === "number" ? j.change_7d : null,
  };
}

export async function llamaStablecoinTotal(): Promise<Pt[]> {
  const j = await getJson<{ date: string; totalCirculatingUSD: { peggedUSD: number } }[]>(
    "https://stablecoins.llama.fi/stablecoincharts/all",
    {},
    15000,
  );
  return j
    .map((x) => [Number(x.date) * 1000, x.totalCirculatingUSD?.peggedUSD] as Pt)
    .filter((p) => p[1] > 0);
}
export interface StableRow {
  symbol: string;
  name: string;
  circ: number;
  prevWeek: number;
  prevMonth: number;
}
export async function llamaStablecoinList(): Promise<StableRow[]> {
  const j = await getJson<{
    peggedAssets: {
      symbol: string;
      name: string;
      pegType: string;
      circulating: { peggedUSD?: number };
      circulatingPrevWeek: { peggedUSD?: number };
      circulatingPrevMonth: { peggedUSD?: number };
    }[];
  }>("https://stablecoins.llama.fi/stablecoins?includePrices=false", {}, 15000);
  return j.peggedAssets
    .filter((p) => p.pegType === "peggedUSD" && (p.circulating.peggedUSD ?? 0) > 5e8)
    .map((p) => ({
      symbol: p.symbol,
      name: p.name,
      circ: p.circulating.peggedUSD ?? 0,
      prevWeek: p.circulatingPrevWeek?.peggedUSD ?? 0,
      prevMonth: p.circulatingPrevMonth?.peggedUSD ?? 0,
    }))
    .sort((a, b) => b.circ - a.circ)
    .slice(0, 8);
}
export async function llamaChainTvl(chain?: string): Promise<Pt[]> {
  const url = chain
    ? `https://api.llama.fi/v2/historicalChainTvl/${encodeURIComponent(chain)}`
    : "https://api.llama.fi/v2/historicalChainTvl";
  const j = await getJson<{ date: number; tvl: number }[]>(url, {}, 15000);
  return j.filter((x) => x.tvl > 0).map((x) => [x.date * 1000, x.tvl] as Pt);
}
export async function llamaDexOverview(chain?: string) {
  const url = `https://api.llama.fi/overview/dexs${chain ? "/" + encodeURIComponent(chain) : ""}?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true`;
  const j = await getJson<{
    total24h?: number;
    total7d?: number;
    change_1d?: number;
    change_7d?: number;
  }>(url, {}, 15000);
  return {
    total24h: j.total24h ?? null,
    total7d: j.total7d ?? null,
    change_1d: j.change_1d ?? null,
    change_7d: j.change_7d ?? null,
  };
}

/* ----------------------------- CoinGecko ----------------------------- */
export interface CgMarket {
  id: string;
  symbol: string;
  name: string;
  current_price: number;
  market_cap: number | null;
  fully_diluted_valuation: number | null;
  total_volume: number | null;
  circulating_supply: number | null;
  total_supply: number | null;
  max_supply: number | null;
  price_change_percentage_24h_in_currency?: number | null;
  price_change_percentage_7d_in_currency?: number | null;
}
const CG_QS = "vs_currency=usd&order=market_cap_desc&price_change_percentage=24h,7d&sparkline=false";
export const cgMarketsByIds = (ids: string[]) =>
  getJson<CgMarket[]>(
    `https://api.coingecko.com/api/v3/coins/markets?${CG_QS}&per_page=250&ids=${ids.join(",")}`,
    {},
    12000,
  );
export const cgMarketsBySymbols = (symbols: string[]) =>
  getJson<CgMarket[]>(
    `https://api.coingecko.com/api/v3/coins/markets?${CG_QS}&per_page=250&symbols=${symbols.join(",")}`,
    {},
    12000,
  );
export const cgMarketsByCategory = (cat: string, n = 15) =>
  getJson<CgMarket[]>(
    `https://api.coingecko.com/api/v3/coins/markets?${CG_QS}&per_page=${n}&category=${cat}`,
    {},
    12000,
  );
export interface CgCategory {
  id: string;
  name: string;
  market_cap: number | null;
  market_cap_change_24h: number | null;
  volume_24h: number | null;
}
export const cgCategories = () =>
  getJson<CgCategory[]>("https://api.coingecko.com/api/v3/coins/categories", {}, 12000);
export const cgGlobal = () =>
  getJson<{
    data: {
      total_market_cap: { usd: number };
      total_volume: { usd: number };
      market_cap_percentage: { btc: number; eth: number };
      market_cap_change_percentage_24h_usd: number;
    };
  }>("https://api.coingecko.com/api/v3/global", {}, 12000);

/* ---------------------- Derivatives / order books ---------------------- */
export async function okxFunding(inst: string): Promise<number> {
  const j = await getJson<{ data: { fundingRate: string }[] }>(
    `https://www.okx.com/api/v5/public/funding-rate?instId=${inst}`,
    {},
    10000,
  );
  return Number(j.data[0].fundingRate); // per 8h
}
export async function okxFundingHistory(inst: string, limit = 100): Promise<Pt[]> {
  const j = await getJson<{ data: { fundingTime: string; realizedRate: string }[] }>(
    `https://www.okx.com/api/v5/public/funding-rate-history?instId=${inst}&limit=${limit}`,
    {},
    10000,
  );
  return j.data.map((x) => [Number(x.fundingTime), Number(x.realizedRate)] as Pt).reverse();
}
export async function okxOpenInterestUsd(inst: string): Promise<number> {
  const j = await getJson<{ data: { oiUsd: string }[] }>(
    `https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=${inst}`,
    {},
    10000,
  );
  return Number(j.data[0].oiUsd);
}
export async function okxOiHistory(ccy: string): Promise<Pt[]> {
  const j = await getJson<{ data: string[][] }>(
    `https://www.okx.com/api/v5/rubik/stat/contracts/open-interest-volume?ccy=${ccy}&period=1D`,
    {},
    10000,
  );
  return j.data.map((x) => [dayStart(Number(x[0])), Number(x[1])] as Pt).reverse();
}
export interface Depth {
  mid: number;
  bid05: number;
  ask05: number;
  bid1: number;
  ask1: number;
  covered: boolean;
}
function depthFrom(bids: [number, number][], asks: [number, number][]): Depth {
  const mid = (bids[0][0] + asks[0][0]) / 2;
  const sum = (lv: [number, number][], lim: number, side: 1 | -1) =>
    lv.reduce((s, [p, q]) => (side * (p - mid) / mid <= lim && side * (p - mid) / mid >= -lim ? s + p * q : s), 0);
  const lastBid = bids[bids.length - 1][0];
  const lastAsk = asks[asks.length - 1][0];
  return {
    mid,
    bid05: sum(bids, 0.005, 1),
    ask05: sum(asks, 0.005, 1),
    bid1: sum(bids, 0.01, 1),
    ask1: sum(asks, 0.01, 1),
    covered: (mid - lastBid) / mid >= 0.01 && (lastAsk - mid) / mid >= 0.01,
  };
}
export async function krakenDepth(pair = "XBTUSD"): Promise<Depth> {
  const j = await getJson<{ result: Record<string, { bids: string[][]; asks: string[][] }> }>(
    `https://api.kraken.com/0/public/Depth?pair=${pair}&count=500`,
    {},
    10000,
  );
  const b = Object.values(j.result)[0];
  return depthFrom(
    b.bids.map((x) => [Number(x[0]), Number(x[1])]),
    b.asks.map((x) => [Number(x[0]), Number(x[1])]),
  );
}
export async function okxDepth(inst = "BTC-USDT"): Promise<Depth> {
  const j = await getJson<{ data: { bids: string[][]; asks: string[][] }[] }>(
    `https://www.okx.com/api/v5/market/books-full?instId=${inst}&sz=1000`,
    {},
    10000,
  ).catch(() =>
    getJson<{ data: { bids: string[][]; asks: string[][] }[] }>(
      `https://www.okx.com/api/v5/market/books?instId=${inst}&sz=400`,
      {},
      10000,
    ),
  );
  const b = j.data[0];
  return depthFrom(
    b.bids.map((x) => [Number(x[0]), Number(x[1])]),
    b.asks.map((x) => [Number(x[0]), Number(x[1])]),
  );
}
export async function coinbaseSpot(): Promise<number> {
  const j = await getJson<{ data: { amount: string } }>("https://api.coinbase.com/v2/prices/BTC-USD/spot", {}, 8000);
  return Number(j.data.amount);
}
export async function krakenSpot(): Promise<number> {
  const j = await getJson<{ result: Record<string, { c: string[] }> }>(
    "https://api.kraken.com/0/public/Ticker?pair=XBTUSD",
    {},
    8000,
  );
  return Number(Object.values(j.result)[0].c[0]);
}
export async function binanceFunding(symbol = "BTCUSDT"): Promise<number> {
  const j = await getJson<{ lastFundingRate: string }>(
    `https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${symbol}`,
    {},
    6000,
  );
  return Number(j.lastFundingRate);
}
export async function bybitFunding(symbol = "BTCUSDT"): Promise<number> {
  const j = await getJson<{ result: { list: { fundingRate: string }[] } }>(
    `https://api.bybit.com/v5/market/tickers?category=linear&symbol=${symbol}`,
    {},
    6000,
  );
  return Number(j.result.list[0].fundingRate);
}
export interface HlAsset {
  name: string;
  funding: number; // per hour
  oiUsd: number;
  volUsd: number;
  mark: number;
}
export async function hyperliquidAssets(): Promise<HlAsset[]> {
  const j = await getJson<
    [
      { universe: { name: string; isDelisted?: boolean }[] },
      { funding: string; openInterest: string; markPx: string; dayNtlVlm: string }[],
    ]
  >(
    "https://api.hyperliquid.xyz/info",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "metaAndAssetCtxs" }) },
    12000,
  );
  return j[0].universe
    .map((u, i) => {
      const c = j[1][i];
      const mark = Number(c.markPx);
      return {
        name: u.name,
        funding: Number(c.funding),
        oiUsd: Number(c.openInterest) * mark,
        volUsd: Number(c.dayNtlVlm),
        mark,
        d: u.isDelisted,
      };
    })
    .filter((a) => !(a as { d?: boolean }).d && Number.isFinite(a.oiUsd))
    .map(({ name, funding, oiUsd, volUsd, mark }) => ({ name, funding, oiUsd, volUsd, mark }));
}

/* ------------------------------- Cboe ------------------------------- */
export async function cboeRatios(dateIso: string): Promise<{ total: number; equity: number } | null> {
  try {
    const j = await getJson<{ ratios: { name: string; value: string }[] }>(
      `https://cdn.cboe.com/data/us/options/market_statistics/daily/${dateIso}_daily_options`,
      {},
      8000,
    );
    const f = (n: string) => Number(j.ratios.find((r) => r.name === n)?.value);
    const total = f("TOTAL PUT/CALL RATIO");
    const equity = f("EQUITY PUT/CALL RATIO");
    if (!Number.isFinite(total) || !Number.isFinite(equity)) return null;
    return { total, equity };
  } catch {
    return null;
  }
}

/* --------------------------- Treasury / NYFed --------------------------- */
export interface Auction {
  date: string;
  type: string;
  term: string;
  btc: number;
  indirectPct: number | null;
  highYield: number | null;
  total: number | null;
}
export async function treasuryAuctions(): Promise<Auction[]> {
  const j = await getJson<{
    data: Record<string, string>[];
  }>(
    "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/auctions_query?sort=-auction_date&page%5Bsize%5D=400&fields=auction_date,security_type,security_term,bid_to_cover_ratio,indirect_bidder_accepted,total_accepted,high_yield",
    {},
    12000,
  );
  const num = (s: string | undefined) => {
    const n = Number(s);
    return s && s !== "null" && Number.isFinite(n) ? n : null;
  };
  return j.data
    .filter((r) => r.security_type !== "Bill" && num(r.bid_to_cover_ratio) !== null)
    .map((r) => {
      const ind = num(r.indirect_bidder_accepted);
      const tot = num(r.total_accepted);
      return {
        date: r.auction_date,
        type: r.security_type,
        term: r.security_term,
        btc: num(r.bid_to_cover_ratio) as number,
        indirectPct: ind !== null && tot ? (ind / tot) * 100 : null,
        highYield: num(r.high_yield),
        total: tot,
      };
    })
    .slice(0, 40);
}
export async function nyfedPrimaryDealerTreasuries(): Promise<Pt[]> {
  const j = await getJson<{ pd: { timeseries: { asofdate: string; value: string }[] } }>(
    "https://markets.newyorkfed.org/api/pd/get/PDPOSGST-TOT.json",
    {},
    15000,
  );
  return j.pd.timeseries
    .filter((x) => x.value && x.value !== "*" && Number.isFinite(Number(x.value)))
    .map((x) => [Date.parse(x.asofdate + "T00:00:00Z"), Number(x.value) / 1000] as Pt) // $bn
    .filter((p) => p[0] > Date.parse("2014-01-01"));
}

/* ------------------------- Central-bank RSS feeds ------------------------- */
export interface NewsItem {
  bank: string;
  title: string;
  link: string;
  date: string; // ISO
}
function unwrap(s: string) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/<[^>]+>/g, "")
    .trim();
}
export async function rssFeed(bank: string, url: string, limit = 12): Promise<NewsItem[]> {
  const xml = await getText(url, {}, 10000);
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/g) ?? [];
  const out: NewsItem[] = [];
  for (const it of items.slice(0, limit)) {
    const tag = (t: string) => unwrap(it.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] ?? "");
    const date = new Date(tag("pubDate") || tag("dc:date"));
    if (isNaN(date.getTime())) continue;
    out.push({ bank, title: tag("title"), link: tag("link"), date: date.toISOString() });
  }
  return out;
}
