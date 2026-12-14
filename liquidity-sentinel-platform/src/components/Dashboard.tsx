"use client";

import { useCallback, useEffect, useState } from "react";
import type { Dashboard as DashboardData } from "@/lib/types";
import Overview from "./sections/Overview";
import Macro from "./sections/Macro";
import Policy from "./sections/Policy";
import Markets from "./sections/Markets";
import Sectors from "./sections/Sectors";
import Projects from "./sections/Projects";
import System from "./sections/System";

const TABS = [
  { id: "overview", label: "总览" },
  { id: "macro", label: "宏观" },
  { id: "policy", label: "政策" },
  { id: "markets", label: "市场" },
  { id: "sectors", label: "赛道" },
  { id: "projects", label: "项目" },
  { id: "system", label: "数据与方法" },
];

function ago(ms: number) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} 小时前` : `${Math.floor(h / 24)} 天前`;
}

export default function Dashboard({ initial }: { initial: DashboardData }) {
  const [d, setD] = useState(initial);
  const [tab, setTab] = useState("overview");
  const [now, setNow] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const h = window.location.hash.replace("#", "");
    if (TABS.some((t) => t.id === h)) setTab(h);
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const reload = useCallback(async () => {
    try {
      const r = await fetch("/api/dashboard", { cache: "no-store" });
      if (r.ok) setD(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const t = setInterval(reload, 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [reload]);

  const refresh = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/cron/refresh", { method: "POST" });
      const j = await r.json();
      setMsg(j.skipped ? "数据已是最新（4 分钟内刚刷新）" : j.ok ? "刷新完成" : `刷新失败：${j.error}`);
      await reload();
    } catch (e) {
      setMsg(`刷新失败：${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
      setTimeout(() => setMsg(null), 5000);
    }
  };

  const go = (id: string) => {
    setTab(id);
    window.history.replaceState(null, "", `#${id}`);
    window.scrollTo({ top: 0 });
  };

  const f = d.forecast;
  const fp = d.fastPulse;
  const active = d.alerts.filter((a) => a.active);
  const crit = active.filter((a) => a.level === "critical").length;
  const warn = active.filter((a) => a.level === "warning").length;
  const opp = active.filter((a) => a.level === "opportunity").length;
  const idxCls = f.index >= 55 ? "text-emerald-400" : f.index <= 45 ? "text-rose-400" : "text-slate-200";
  const fpCls = fp ? (fp.index >= 55 ? "text-emerald-400" : fp.index <= 45 ? "text-rose-400" : "text-sky-300") : "text-slate-400";
  const age = now ? now - new Date(d.generatedAt).getTime() : 0;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-[#141a23] bg-[#07090c]/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <div className="relative h-6 w-6 rounded-md border border-sky-400/40 bg-sky-400/10">
              <div className="absolute inset-1 rounded-sm bg-gradient-to-t from-sky-400/70 to-transparent" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-[14px] font-semibold tracking-wide text-slate-100">
                Liquidity Sentinel
                <span className="rounded bg-sky-500/15 px-1 py-px text-[9.5px] font-medium text-sky-300">v3</span>
              </div>
              <div className="-mt-0.5 text-[10px] tracking-[0.16em] text-slate-600">全球流动性监测 · 宏观 → 市场 → 赛道 → 项目</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3.5 text-[11.5px]">
            <span className="text-slate-500">
              宏观水位 <b className={`num ml-1 text-sm ${idxCls}`}>{f.index.toFixed(0)}</b> <span className={idxCls}>{f.label}</span>
            </span>
            {fp && (
              <span className="text-slate-500">
                高频脉冲 <b className={`num ml-1 text-sm ${fpCls}`}>{fp.index.toFixed(0)}</b>
                {fp.divergenceState === "early_warning" && <span className="ml-1 rounded bg-rose-500/20 px-1 text-[10px] text-rose-300">转弱预警</span>}
                {fp.divergenceState === "early_rebound" && <span className="ml-1 rounded bg-emerald-500/20 px-1 text-[10px] text-emerald-300">抢跑回暖</span>}
              </span>
            )}
            <span className="hidden text-slate-500 md:inline">
              2周 <b className="num text-emerald-400">{(f.horizons[1].exp * 100).toFixed(0)}%</b>/<b className="num text-slate-400">{(f.horizons[1].neu * 100).toFixed(0)}%</b>/
              <b className="num text-rose-400">{(f.horizons[1].con * 100).toFixed(0)}%</b>
            </span>
            <span className="hidden gap-1.5 sm:flex">
              {crit > 0 && <span className="rounded bg-rose-500/15 px-1.5 text-rose-300">严重 {crit}</span>}
              <span className="rounded bg-amber-500/10 px-1.5 text-amber-300">预警 {warn}</span>
              <span className="rounded bg-emerald-500/10 px-1.5 text-emerald-300">机会 {opp}</span>
            </span>
          </div>
          <div className="ml-auto flex items-center gap-3 text-[11px] text-slate-500">
            <span suppressHydrationWarning>更新于 {now ? ago(age) : "…"}</span>
            {msg && <span className="text-sky-300">{msg}</span>}
            <button onClick={refresh} disabled={busy} className="rounded-md border border-[#1c232e] px-2.5 py-1 text-slate-300 transition hover:border-sky-500/40 hover:text-sky-300 disabled:opacity-50">
              {busy ? "刷新中…" : "↻ 刷新数据"}
            </button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-[1500px] gap-1 overflow-x-auto px-3">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => go(t.id)}
              className={`whitespace-nowrap border-b-2 px-3.5 py-2 text-[12.5px] transition ${tab === t.id ? "border-sky-400 text-sky-300" : "border-transparent text-slate-500 hover:text-slate-300"}`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-[1500px] px-4 py-5">
        {tab === "overview" && <Overview d={d} onNavigate={go} />}
        {tab === "macro" && <Macro d={d} />}
        {tab === "policy" && <Policy d={d} />}
        {tab === "markets" && <Markets d={d} />}
        {tab === "sectors" && <Sectors d={d} />}
        {tab === "projects" && <Projects d={d} />}
        {tab === "system" && <System d={d} />}
      </main>

      <footer className="mx-auto max-w-[1500px] px-4 pb-8 text-[11px] leading-relaxed text-slate-700">
        数据：FRED · Federal Reserve · US Treasury · NY Fed · Cboe · Yahoo Finance (MOVE/FX) · DefiLlama (TVL/Fees/Perps) · CoinGecko · OKX · Hyperliquid · Kraken · Coinbase。概率与评分为统计/规则模型输出，仅供研究，不构成投资建议。
      </footer>
    </div>
  );
}
