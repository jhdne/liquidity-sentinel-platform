import { getDataset, setDataset } from "./store";
import * as S from "./sources";
import type { Pt } from "./sources";
import type { SourceStatus } from "./types";

export const FRED_IDS: Record<string, string> = {
  WALCL: "Fed 总资产",
  WTREGEN: "财政部一般账户 TGA",
  RRPONTSYD: "隔夜逆回购 ON RRP",
  WRESBAL: "银行准备金",
  M2SL: "M2 货币供应",
  SOFR: "SOFR",
  DFF: "联邦基金有效利率",
  T10Y2Y: "10Y-2Y 利差",
  T10Y3M: "10Y-3M 利差",
  T10YIE: "10Y 盈亏平衡通胀预期",
  BAMLH0A0HYM2: "高收益债 OAS",
  BAMLC0A0CM: "投资级债 OAS",
  DGS10: "10Y 国债收益率",
  DGS2: "2Y 国债收益率",
  DGS3MO: "3M 国债收益率",
  DFII10: "10Y 实际收益率",
  NFCI: "芝加哥联储金融状况指数",
  DTWEXBGS: "美元广义指数",
  VIXCLS: "VIX",
  ECBASSETSW: "ECB 总资产",
  JPNASSETS: "BOJ 总资产",
  ECBDFR: "ECB 存款便利利率",
  IUDSOIA: "SONIA (英国隔夜利率)",
  TREAST: "Fed 持有美国国债",
  WSHOMCB: "Fed 持有 MBS",
  BOGZ1FL663067003Q: "券商客户保证金借款(Z.1)",
  SP500: "S&P 500 (FRED 校验)",
};

export const YAHOO_SYMS: Record<string, string> = {
  "^GSPC": "S&P 500",
  SPY: "SPY",
  RSP: "RSP 等权 S&P",
  QQQ: "QQQ",
  IWM: "IWM 小盘",
  "^VIX3M": "VIX 3个月",
  "^MOVE": "MOVE 美债波动率(抵押品乘数)",
  "JPY=X": "USD/JPY 日元套息阀门",
  "EURUSD=X": "EUR/USD 欧元汇率",
  "CNY=X": "USD/CNY 人民币汇率",
  HYG: "HYG 高收益债 ETF",
  "GC=F": "COMEX 黄金期货",
  "SI=F": "COMEX 白银期货",
  "HG=F": "COMEX 铜期货",
  GLD: "GLD",
  SLV: "SLV",
  TLT: "TLT",
  "BTC-USD": "BTC",
  "ETH-USD": "ETH",
};

export const L2_CHAINS = [
  "Arbitrum",
  "Base",
  "Optimism",
  "Linea",
  "Scroll",
  "Starknet",
  "Mantle",
  "zkSync Era",
  "Blast",
  "Unichain",
];
export const CONTEXT_CHAINS = ["Ethereum", "Solana"];

export interface HistPoint {
  ts: number;
  v: number;
  v2?: number;
}

export interface Raw {
  fred: Record<string, Pt[]>;
  yahoo: Record<string, S.YahooSeries>;
  stableTotal?: Pt[];
  stableList?: S.StableRow[];
  chainTvl: Record<string, Pt[]>;
  dex: Record<string, Awaited<ReturnType<typeof S.llamaDexOverview>>>;
  protocols?: S.LlamaProtocol[];
  yields?: Record<string, S.LlamaPoolAgg>;
  fees?: Awaited<ReturnType<typeof S.llamaFeesOverview>>;
  perps?: Awaited<ReturnType<typeof S.llamaPerpsOverview>>;
  cg: {
    global?: Awaited<ReturnType<typeof S.cgGlobal>>;
    categories?: S.CgCategory[];
    byIds?: S.CgMarket[];
    bySym?: S.CgMarket[];
    ai?: S.CgMarket[];
    meme?: S.CgMarket[];
  };
  okxFunding: Record<string, number>;
  okxFundHist: Record<string, Pt[]>;
  okxOi: Record<string, number>;
  okxOiHist?: Pt[];
  okxDepth?: S.Depth;
  krakenDepth?: S.Depth;
  spot: { coinbase?: number; kraken?: number };
  altFunding: { binance?: number; bybit?: number };
  hl?: S.HlAsset[];
  cboe: { date: string; total: number; equity: number }[];
  auctions?: S.Auction[];
  pd?: Pt[];
  news: S.NewsItem[];
  hist: { depth: HistPoint[]; cex: HistPoint[] };
  statuses: SourceStatus[];
}

async function pool<T>(tasks: (() => Promise<T>)[], n: number) {
  let i = 0;
  const workers = Array.from({ length: n }, async () => {
    while (i < tasks.length) {
      const idx = i++;
      await tasks[idx]();
    }
  });
  await Promise.all(workers);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function ingest(): Promise<Raw> {
  const statuses: SourceStatus[] = [];
  const raw: Raw = {
    fred: {},
    yahoo: {},
    chainTvl: {},
    dex: {},
    cg: {},
    okxFunding: {},
    okxFundHist: {},
    okxOi: {},
    spot: {},
    altFunding: {},
    cboe: [],
    news: [],
    hist: { depth: [], cex: [] },
    statuses,
  };

  /** fetch -> persist raw snapshot; on failure fall back to last good snapshot (flagged stale) */
  async function load<T>(
    key: string,
    label: string,
    provider: string,
    fn: () => Promise<T>,
    latestOf?: (d: T) => string | undefined,
    optional = false,
  ): Promise<T | null> {
    const t0 = Date.now();
    try {
      const data = await fn();
      await setDataset(`raw:${key}`, data).catch(() => {});
      statuses.push({ key, label, provider, ok: true, stale: false, ms: Date.now() - t0, latest: latestOf?.(data) });
      return data;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const prev = await getDataset<T>(`raw:${key}`).catch(() => null);
      if (prev) {
        statuses.push({
          key,
          label,
          provider,
          ok: true,
          stale: true,
          ms: Date.now() - t0,
          latest: `缓存 ${prev.updatedAt.toISOString().slice(0, 16)}Z`,
          error: msg,
        });
        return prev.data;
      }
      statuses.push({ key, label, provider, ok: optional, stale: false, ms: Date.now() - t0, error: msg });
      return null;
    }
  }
  const dateOf = (s: Pt[]) => (s.length ? new Date(s[s.length - 1][0]).toISOString().slice(0, 10) : undefined);

  const tasks: (() => Promise<void>)[] = [];

  // Put slower DefiLlama aggregate endpoints first in the queue so they run in parallel with FRED/Yahoo
  tasks.push(async () => {
    raw.protocols = (await load("llama:protocols", "协议 TVL / 变化", "DefiLlama", S.llamaProtocols)) ?? undefined;
  });
  tasks.push(async () => {
    raw.yields = (await load("llama:yields", "流动性池收益率", "DefiLlama Yields", S.llamaYieldsByProject, undefined, true)) ?? undefined;
  });
  tasks.push(async () => {
    raw.fees = (await load("llama:fees", "协议真实费用(Fees)", "DefiLlama Fees", S.llamaFeesOverview, undefined, true)) ?? undefined;
  });
  tasks.push(async () => {
    raw.perps = (await load("llama:perps", "链上永续成交量", "DefiLlama Perps", S.llamaPerpsOverview, undefined, true)) ?? undefined;
  });

  for (const [id, label] of Object.entries(FRED_IDS)) {
    tasks.push(async () => {
      const cosd = id === "SP500" ? "2024-01-01" : "2013-06-01";
      const optional = id === "T10YIE" || id === "SP500";
      const d = await load(`fred:${id}`, label, "FRED", () => S.fred(id, cosd), dateOf, optional);
      if (d) raw.fred[id] = d;
    });
  }
  for (const [sym, label] of Object.entries(YAHOO_SYMS)) {
    tasks.push(async () => {
      const optional = sym === "^MOVE" || sym === "JPY=X" || sym === "EURUSD=X" || sym === "CNY=X" || sym === "HYG";
      const d = await load(`yahoo:${sym}`, label, "Yahoo Finance", () => S.yahoo(sym, "5y"), (x) => dateOf(x.close), optional);
      if (d) raw.yahoo[sym] = d;
    });
  }
  tasks.push(async () => {
    raw.stableTotal = (await load("stable:total", "稳定币总供应", "DefiLlama", S.llamaStablecoinTotal, dateOf)) ?? undefined;
  });
  tasks.push(async () => {
    raw.stableList = (await load("stable:list", "主要稳定币", "DefiLlama", S.llamaStablecoinList)) ?? undefined;
  });
  tasks.push(async () => {
    const d = await load("chain:Total", "DeFi 总 TVL", "DefiLlama", () => S.llamaChainTvl(), dateOf);
    if (d) raw.chainTvl["Total"] = d;
  });
  for (const c of [...L2_CHAINS, ...CONTEXT_CHAINS]) {
    tasks.push(async () => {
      const d = await load(`chain:${c}`, `${c} TVL`, "DefiLlama", () => S.llamaChainTvl(c), dateOf, true);
      if (d) raw.chainTvl[c] = d;
    });
  }
  for (const c of ["Arbitrum", "Base", "Optimism", "Ethereum", "Solana"]) {
    tasks.push(async () => {
      const d = await load(`dex:${c}`, `${c} DEX 成交`, "DefiLlama", () => S.llamaDexOverview(c), undefined, true);
      if (d) raw.dex[c] = d;
    });
  }
  // OKX / Hyperliquid / spot / depth
  for (const [asset, inst] of [
    ["BTC", "BTC-USDT-SWAP"],
    ["ETH", "ETH-USDT-SWAP"],
    ["SOL", "SOL-USDT-SWAP"],
  ] as const) {
    tasks.push(async () => {
      const f = await load(`okx:funding:${asset}`, `${asset} 资金费率`, "OKX", () => S.okxFunding(inst), undefined, true);
      if (f !== null) raw.okxFunding[asset] = f;
    });
  }
  for (const [asset, inst] of [
    ["BTC", "BTC-USDT-SWAP"],
    ["ETH", "ETH-USDT-SWAP"],
  ] as const) {
    tasks.push(async () => {
      const f = await load(`okx:fundhist:${asset}`, `${asset} 资金费率历史`, "OKX", () => S.okxFundingHistory(inst, 100), undefined, true);
      if (f) raw.okxFundHist[asset] = f;
      const oi = await load(`okx:oi:${asset}`, `${asset} 永续未平仓`, "OKX", () => S.okxOpenInterestUsd(inst), undefined, true);
      if (oi !== null) raw.okxOi[asset] = oi;
    });
  }
  tasks.push(async () => {
    raw.okxOiHist = (await load("okx:oihist", "BTC 合约未平仓历史", "OKX", () => S.okxOiHistory("BTC"), dateOf, true)) ?? undefined;
  });
  tasks.push(async () => {
    raw.okxDepth = (await load("okx:depth", "OKX BTC-USDT 订单簿", "OKX", () => S.okxDepth("BTC-USDT"), undefined, true)) ?? undefined;
  });
  tasks.push(async () => {
    raw.krakenDepth = (await load("kraken:depth", "Kraken BTC/USD 订单簿", "Kraken", () => S.krakenDepth(), undefined, true)) ?? undefined;
  });
  tasks.push(async () => {
    const v = await load("spot:coinbase", "BTC 现价", "Coinbase", S.coinbaseSpot, undefined, true);
    if (v !== null) raw.spot.coinbase = v;
  });
  tasks.push(async () => {
    const v = await load("spot:kraken", "BTC 现价", "Kraken", S.krakenSpot, undefined, true);
    if (v !== null) raw.spot.kraken = v;
  });
  tasks.push(async () => {
    const v = await load("binance:funding", "BTC 资金费率", "Binance", () => S.binanceFunding(), undefined, true);
    if (v !== null) raw.altFunding.binance = v;
  });
  tasks.push(async () => {
    const v = await load("bybit:funding", "BTC 资金费率", "Bybit", () => S.bybitFunding(), undefined, true);
    if (v !== null) raw.altFunding.bybit = v;
  });
  tasks.push(async () => {
    raw.hl = (await load("hl:assets", "永续合约全市场 OI/费率", "Hyperliquid", S.hyperliquidAssets, undefined, true)) ?? undefined;
  });
  tasks.push(async () => {
    raw.auctions = (await load("treasury:auctions", "国债拍卖需求", "US Treasury FiscalData", S.treasuryAuctions, undefined, true)) ?? undefined;
  });
  tasks.push(async () => {
    raw.pd = (await load("nyfed:pd", "一级交易商国债净头寸", "NY Fed", S.nyfedPrimaryDealerTreasuries, dateOf, true)) ?? undefined;
  });
  const feeds: [string, string][] = [
    ["Fed", "https://www.federalreserve.gov/feeds/press_monetary.xml"],
    ["ECB", "https://www.ecb.europa.eu/rss/press.html"],
    ["BOJ", "https://www.boj.or.jp/en/rss/whatsnew.xml"],
    ["BoE", "https://www.bankofengland.co.uk/rss/news"],
  ];
  for (const [bank, url] of feeds) {
    tasks.push(async () => {
      const d = await load(`rss:${bank}`, `${bank} 公告`, "央行 RSS", () => S.rssFeed(bank, url), undefined, true);
      if (d) raw.news.push(...d);
    });
  }
  // Cboe put/call: append-only history
  tasks.push(async () => {
    const prev = (await getDataset<{ date: string; total: number; equity: number }[]>("hist:cboe"))?.data ?? [];
    const have = new Set(prev.map((p) => p.date));
    const days: string[] = [];
    for (let i = 0; i < 45; i++) {
      const d = new Date(Date.now() - i * 86400000);
      const dow = d.getUTCDay();
      const iso = d.toISOString().slice(0, 10);
      if (dow === 0 || dow === 6 || have.has(iso)) continue;
      days.push(iso);
      if (prev.length > 0 && days.length >= 6) break;
    }
    const t0 = Date.now();
    const got = await Promise.all(days.map(async (d) => ({ d, r: await S.cboeRatios(d) })));
    const add = got.filter((g) => g.r).map((g) => ({ date: g.d, total: g.r!.total, equity: g.r!.equity }));
    const merged = [...prev, ...add]
      .filter((x, i, a) => a.findIndex((y) => y.date === x.date) === i)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-800);
    if (add.length) await setDataset("hist:cboe", merged).catch(() => {});
    raw.cboe = merged;
    statuses.push({
      key: "cboe:pcr",
      label: "期权 Put/Call",
      provider: "Cboe",
      ok: merged.length > 0,
      stale: add.length === 0,
      ms: Date.now() - t0,
      latest: merged.length ? merged[merged.length - 1].date : undefined,
      error: merged.length ? undefined : "no data",
    });
  });

  await pool(tasks, 12);

  // CoinGecko (rate-limited: sequential with compact spacing for Vercel budget)
  const cgGap = process.env.COINGECKO_API_KEY ? 250 : 750;
  await load("cg:global", "加密总市值", "CoinGecko", async () => {
    await sleep(150);
    return S.cgGlobal();
  }, undefined, true).then((d) => (raw.cg.global = d ?? undefined));
  await sleep(cgGap);
  await load("cg:categories", "赛道市值 / 成交量", "CoinGecko", S.cgCategories, undefined, true).then((d) => (raw.cg.categories = d ?? undefined));
  await sleep(cgGap);
  await load("cg:ai", "AI 赛道代币", "CoinGecko", () => S.cgMarketsByCategory("artificial-intelligence", 12), undefined, true).then(
    (d) => (raw.cg.ai = d ?? undefined),
  );
  await sleep(cgGap);
  await load("cg:meme", "Meme 赛道代币", "CoinGecko", () => S.cgMarketsByCategory("meme-token", 12), undefined, true).then(
    (d) => (raw.cg.meme = d ?? undefined),
  );

  // token enrichment for candidate projects (TVL >= $10M for earlier detection)
  if (raw.protocols) {
    const cands = raw.protocols
      .filter((p) => p.category !== "CEX" && (p.tvl ?? 0) >= 10e6 && p.change_7d != null)
      .sort((a, b) => (b.change_7d ?? 0) - (a.change_7d ?? 0));
    const top = cands.slice(0, 140);
    const bigs = [...cands].sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0)).slice(0, 140);
    const set = [...new Map([...top, ...bigs].map((p) => [p.slug, p])).values()];
    const ids = [...new Set(set.map((p) => p.gecko_id).filter((x): x is string => !!x))].slice(0, 250);
    const syms = [
      ...new Set(
        set
          .filter((p) => !p.gecko_id && p.symbol && /^[A-Za-z0-9]{2,8}$/.test(p.symbol))
          .map((p) => p.symbol.toLowerCase()),
      ),
    ].slice(0, 100);
    if (ids.length) {
      await sleep(cgGap);
      raw.cg.byIds = (await load("cg:ids", "项目代币行情(ID)", "CoinGecko", () => S.cgMarketsByIds(ids), undefined, true)) ?? undefined;
    }
    if (syms.length) {
      await sleep(cgGap);
      raw.cg.bySym = (await load("cg:symbols", "项目代币行情(符号)", "CoinGecko", () => S.cgMarketsBySymbols(syms), undefined, true)) ?? undefined;
    }
  }

  // append-only histories (depth, CEX reserves) – build proprietary history over time
  const now = Date.now();
  const hd = (await getDataset<HistPoint[]>("hist:depth"))?.data ?? [];
  if (raw.okxDepth || raw.krakenDepth) {
    const o = raw.okxDepth ? raw.okxDepth.bid05 + raw.okxDepth.ask05 : undefined;
    const k = raw.krakenDepth ? raw.krakenDepth.bid05 + raw.krakenDepth.ask05 : undefined;
    hd.push({ ts: now, v: o ?? 0, v2: k });
    await setDataset("hist:depth", hd.slice(-1500)).catch(() => {});
  }
  raw.hist.depth = hd.slice(-1500);
  const hc = (await getDataset<HistPoint[]>("hist:cex"))?.data ?? [];
  if (raw.protocols) {
    const total = raw.protocols.filter((p) => p.category === "CEX").reduce((s, p) => s + (p.tvl ?? 0), 0);
    if (total > 0) {
      hc.push({ ts: now, v: total });
      await setDataset("hist:cex", hc.slice(-1500)).catch(() => {});
    }
  }
  raw.hist.cex = hc.slice(-1500);

  statuses.sort((a, b) => a.provider.localeCompare(b.provider) || a.key.localeCompare(b.key));
  return raw;
}
