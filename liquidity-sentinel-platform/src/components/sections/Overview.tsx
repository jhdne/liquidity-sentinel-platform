"use client";

import { useMemo, useState } from "react";
import type { Dashboard, MarketForecast } from "@/lib/types";
import { C, ChartCard, EChart, timeOption } from "../charts";
import { MetricCard, Pill, SectionTitle, fmtPct, fmtUsd, pctCls } from "../ui";

const levelStyle: Record<string, { dot: string; label: string; tone: "neg" | "warn" | "pos" | "info" }> = {
  critical: { dot: "bg-rose-500", label: "严重", tone: "neg" },
  warning: { dot: "bg-amber-400", label: "预警", tone: "warn" },
  opportunity: { dot: "bg-emerald-400", label: "机会", tone: "pos" },
  info: { dot: "bg-sky-400", label: "提示", tone: "info" },
};
const layerName: Record<string, string> = { macro: "宏观", market: "市场", sector: "赛道", project: "项目", policy: "政策" };

export function Alerts({ d, limit = 14 }: { d: Dashboard; limit?: number }) {
  const [layer, setLayer] = useState("all");
  const [showOld, setShowOld] = useState(false);
  const active = d.alerts.filter((a) => a.active);
  const old = d.alerts.filter((a) => !a.active);
  const list = (showOld ? [...active, ...old] : active).filter((a) => layer === "all" || a.layer === layer).slice(0, limit * (showOld ? 3 : 1));
  return (
    <section className="panel flex h-full flex-col">
      <header className="flex items-center justify-between px-4 pt-3">
        <h3 className="text-[13px] font-semibold text-slate-100">
          实时预警 <span className="num ml-1 text-slate-500">{active.length}</span>
        </h3>
        <div className="flex gap-1 text-[11px]">
          {["all", "macro", "market", "sector", "project", "policy"].map((l) => (
            <button key={l} onClick={() => setLayer(l)} className={`rounded px-1.5 py-0.5 ${layer === l ? "bg-sky-500/15 text-sky-300" : "text-slate-500 hover:text-slate-300"}`}>
              {l === "all" ? "全部" : layerName[l]}
            </button>
          ))}
        </div>
      </header>
      <ul className="scroll-thin mt-2 max-h-[420px] flex-1 divide-y divide-[#141a23] overflow-y-auto px-4">
        {list.length === 0 && <li className="py-6 text-center text-xs text-slate-600">当前无触发预警</li>}
        {list.map((a) => {
          const st = levelStyle[a.level] ?? levelStyle.info;
          return (
            <li key={a.id} className={`py-2 ${a.active ? "" : "opacity-50"}`}>
              <div className="flex items-start gap-2">
                <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${st.dot}`} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Pill tone={st.tone}>{st.label}</Pill>
                    <Pill>{layerName[a.layer] ?? a.layer}</Pill>
                    <span className="text-[12.5px] text-slate-200">{a.title}</span>
                  </div>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">{a.detail}</p>
                  <p className="num text-[10px] text-slate-700">{new Date(a.lastSeenAt).toISOString().slice(0, 16).replace("T", " ")}Z</p>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <footer className="border-t border-[#161c25] px-4 py-2 text-[11px]">
        <button onClick={() => setShowOld(!showOld)} className="text-sky-400/80 hover:text-sky-300">
          {showOld ? "仅看当前触发" : `显示历史预警（${old.length}）`}
        </button>
      </footer>
    </section>
  );
}

function ProbBars({ d }: { d: Dashboard }) {
  const f = d.forecast;
  return (
    <section className="panel p-4">
      <div className="flex items-baseline justify-between">
        <h3 className="text-[13px] font-semibold text-slate-100">未来 1–4 周流动性方向概率</h3>
        <span className="text-[10.5px] text-slate-600">目标：美元净流动性</span>
      </div>
      <div className="mt-3 space-y-3.5">
        {f.horizons.map((h) => (
          <div key={h.weeks}>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="num text-slate-300">{h.weeks} 周</span>
              <span className="num text-slate-500">
                预期变化 {fmtPct(h.change.median, 2)}（P10 {fmtPct(h.change.p10, 2)} / P90 {fmtPct(h.change.p90, 2)}）
              </span>
            </div>
            <div className="flex h-6 overflow-hidden rounded-md text-[11px] font-medium">
              <div style={{ width: `${h.exp * 100}%` }} className="flex items-center justify-center bg-emerald-500/70 text-emerald-950">
                {h.exp > 0.12 && `${(h.exp * 100).toFixed(0)}%`}
              </div>
              <div style={{ width: `${h.neu * 100}%` }} className="flex items-center justify-center bg-slate-500/50 text-slate-200">
                {h.neu > 0.12 && `${(h.neu * 100).toFixed(0)}%`}
              </div>
              <div style={{ width: `${h.con * 100}%` }} className="flex items-center justify-center bg-rose-500/70 text-rose-950">
                {h.con > 0.12 && `${(h.con * 100).toFixed(0)}%`}
              </div>
            </div>
            <div className="num mt-1 flex justify-between text-[10.5px] text-slate-500">
              <span className="text-emerald-400/80">扩张 {(h.ci.exp[0] * 100).toFixed(0)}–{(h.ci.exp[1] * 100).toFixed(0)}%</span>
              <span>中性 {(h.ci.neu[0] * 100).toFixed(0)}–{(h.ci.neu[1] * 100).toFixed(0)}%</span>
              <span className="text-rose-400/80">收缩 {(h.ci.con[0] * 100).toFixed(0)}–{(h.ci.con[1] * 100).toFixed(0)}%</span>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-slate-600">
        方法：9 因子复合得分 + 净流动性动量 → 历史相似状态核回归（kNN, n≈{f.horizons[0].n}）→ 未来 k 周净流动性分类频率，80% Wilson 置信区间，并向历史基准率收缩。
        {f.backtest && ` 回测(4周，剔除±9周泄漏窗口)：命中率 ${(f.backtest.accuracy * 100).toFixed(0)}% vs 基准 ${(f.backtest.baseRate * 100).toFixed(0)}%（n=${f.backtest.n}）。`}
        概率为统计频率，不构成投资建议。
      </p>
    </section>
  );
}


function MarketForecastCard({ m }: { m: MarketForecast }) {
  const color = m.index >= 55 ? "text-emerald-400" : m.index <= 45 ? "text-rose-400" : "text-slate-200";
  const h1 = m.horizons[0];
  const h4 = m.horizons[3] ?? m.horizons[m.horizons.length - 1];
  const topFactors = [...m.factors].sort((a, b) => Math.abs(b.z * b.weight) - Math.abs(a.z * a.weight)).slice(0, 3);
  return (
    <section className="panel p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-semibold text-slate-100">{m.name}</h3>
          <p className="text-[10.5px] text-slate-500">预测目标：{m.targetName}</p>
        </div>
        <div className="text-right">
          <div className={`num text-2xl font-semibold leading-none ${color}`}>{m.index.toFixed(0)}</div>
          <div className={`mt-0.5 text-[11px] font-medium ${color}`}>{m.label}</div>
        </div>
      </div>
      <div className="relative mt-3 h-1.5 rounded-full" style={{ background: "linear-gradient(90deg,#f87171,#475569 50%,#34d399)" }}>
        <div className="absolute -top-1 h-3.5 w-0.5 rounded bg-white shadow" style={{ left: `${m.index}%` }} />
      </div>

      <div className="mt-3 space-y-2">
        {[
          { tag: "1周方向", h: h1 },
          { tag: "4周方向", h: h4 },
        ].map(
          ({ tag, h }) =>
            h && (
              <div key={tag}>
                <div className="mb-1 flex items-center justify-between text-[10.5px] text-slate-500">
                  <span>{tag}</span>
                  <span className="num">
                    扩张 {(h.exp * 100).toFixed(0)}% · 中性 {(h.neu * 100).toFixed(0)}% · 收缩 {(h.con * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="flex h-4 overflow-hidden rounded text-[10px] font-medium">
                  <div style={{ width: `${h.exp * 100}%` }} className="flex items-center justify-center bg-emerald-500/70 text-emerald-950">
                    {h.exp > 0.16 && `${(h.exp * 100).toFixed(0)}%`}
                  </div>
                  <div style={{ width: `${h.neu * 100}%` }} className="flex items-center justify-center bg-slate-500/50 text-slate-200">
                    {h.neu > 0.16 && `${(h.neu * 100).toFixed(0)}%`}
                  </div>
                  <div style={{ width: `${h.con * 100}%` }} className="flex items-center justify-center bg-rose-500/70 text-rose-950">
                    {h.con > 0.16 && `${(h.con * 100).toFixed(0)}%`}
                  </div>
                </div>
              </div>
            ),
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#161c25] pt-2.5">
        {topFactors.map((x) => {
          const c = x.z * x.weight;
          return (
            <span
              key={x.key}
              title={x.note}
              className={`rounded border px-1.5 py-0.5 text-[10px] ${
                c >= 0 ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300" : "border-rose-500/25 bg-rose-500/10 text-rose-300"
              }`}
            >
              {x.name} {c >= 0 ? "+" : ""}
              {c.toFixed(2)}
            </span>
          );
        })}
      </div>

      {m.backtest && (
        <p className="num mt-2 text-[10px] text-slate-600">
          4周回测命中率 {(m.backtest.accuracy * 100).toFixed(0)}%（基准 {(m.backtest.baseRate * 100).toFixed(0)}%，n={m.backtest.n}）
        </p>
      )}
    </section>
  );
}

export default function Overview({ d }: { d: Dashboard }) {
  const f = d.forecast;
  const marks = useMemo(() => d.signals.map((s) => ({ ts: s.ts, label: s.label, color: s.type === "drain" ? C.red : C.green })), [d.signals]);
  const regimeColor = f.index >= 55 ? "text-emerald-400" : f.index <= 45 ? "text-rose-400" : "text-slate-200";
  const pick = (id: string) => [...d.metrics.macro, ...d.metrics.bond, ...d.metrics.crypto].find((m) => m.id === id);
  const kpis = ["netliq", "reserves", "tga", "sofrSpread", "hy", "stable"].map(pick).filter((m): m is NonNullable<typeof m> => !!m);
  const flagged = d.projects.filter((p) => p.flagged).slice(0, 5);
  const factorsSorted = [...f.factors].sort((a, b) => Math.abs(b.z * b.weight) - Math.abs(a.z * a.weight));

  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="panel p-4 lg:col-span-3">
          <h3 className="text-[13px] font-semibold text-slate-100">流动性状态指数</h3>
          <div className="mt-3 flex items-end gap-3">
            <div className={`num text-5xl font-semibold leading-none ${regimeColor}`}>{f.index.toFixed(0)}</div>
            <div className="pb-1">
              <div className={`text-lg font-semibold ${regimeColor}`}>{f.label}</div>
              <div className="text-[11px] text-slate-500">0 极度收缩 · 100 极度扩张</div>
            </div>
          </div>
          <div className="relative mt-4 h-2 rounded-full" style={{ background: "linear-gradient(90deg,#f87171,#475569 50%,#34d399)" }}>
            <div className="absolute -top-1 h-4 w-0.5 rounded bg-white shadow" style={{ left: `${f.index}%` }} />
          </div>
          <p className="mt-4 text-[11.5px] leading-relaxed text-slate-500">
            数据截至 <span className="num text-slate-400">{new Date(f.asOf).toISOString().slice(0, 10)}</span>。综合净流动性、准备金、TGA、信用利差、金融状况、美元、波动率、资金市场与 M2 的标准化得分。
          </p>
          <div className="mt-3 space-y-1.5 border-t border-[#161c25] pt-3">
            {factorsSorted.slice(0, 9).map((x) => {
              const c = x.z * x.weight;
              const pct = Math.min(100, Math.abs(c) * 160);
              return (
                <div key={x.key} className="text-[10.5px]">
                  <div className="flex justify-between text-slate-500">
                    <span className="truncate pr-2" title={x.note}>{x.name}</span>
                    <span className={`num ${c >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{c >= 0 ? "+" : ""}{c.toFixed(2)}</span>
                  </div>
                  <div className="relative mt-0.5 h-1 rounded bg-[#141a23]">
                    <div className={`absolute top-0 h-1 rounded ${c >= 0 ? "bg-emerald-500/70" : "bg-rose-500/70"}`} style={c >= 0 ? { left: "50%", width: `${pct / 2}%` } : { right: "50%", width: `${pct / 2}%` }} />
                  </div>
                </div>
              );
            })}
            <p className="pt-1 text-[10px] text-slate-700">因子贡献 = 权重 × z 分数（悬停因子名查看含义）</p>
          </div>
        </section>
        <div className="lg:col-span-4">
          <ProbBars d={d} />
        </div>
        <div className="lg:col-span-5">
          <Alerts d={d} />
        </div>
      </div>

      {(d.marketForecasts?.length ?? 0) > 0 && (
        <div>
          <SectionTitle hint="分市场状态指数（0–100）+ 未来 1周 / 4周方向概率（kNN 核回归）">
            市场流动性状态与方向预测（股票 · 贵金属 · 加密货币）
          </SectionTitle>
          <div className="grid gap-4 md:grid-cols-3">
            {d.marketForecasts!.map((m) => (
              <MarketForecastCard key={m.id} m={m} />
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        <ChartCard
          className="lg:col-span-8"
          title="流动性状态指数 vs 美元净流动性"
          subtitle="红/绿标记：净流动性4周变化超过 ±1.6σ 的抽离/注入事件"
          how="左轴为状态指数（0-100），右轴为净流动性（十亿美元）。指数下穿 45 且净流动性出现抽离标记，是风险预警的叠加确认；上穿 55 且注入标记出现则为扩张确认。点击图例可开关叠加项，滚轮缩放。"
          impact="净流动性与状态指数同步走低时，风险资产（尤其高 Beta 的加密与小盘股）回撤概率上升；两者背离（指数回升而价格仍弱）往往是先行布局的窗口。"
          defaultRange={1095}
        >
          {(from) => (
            <EChart
              height={320}
              option={timeOption(
                [
                  { name: "状态指数", data: d.series.scoreIdx, color: C.cyan, width: 1.6 },
                  { name: "净流动性($B)", data: d.series.netliq, color: C.amber, axis: 1, width: 1.4 },
                ],
                { from, marks, axisNames: ["指数", "$B"] },
              )}
            />
          )}
        </ChartCard>
        <section className="panel p-4 lg:col-span-4">
          <h3 className="text-[13px] font-semibold text-slate-100">流动性加速流入 · 项目 Top</h3>
          <p className="text-[11px] text-slate-600">机会评分↑ 风险评分↓ 的项目优先；完整列表见「项目」页</p>
          <ul className="mt-2 divide-y divide-[#141a23]">
            {flagged.length === 0 && <li className="py-4 text-center text-xs text-slate-600">暂无满足“加速流入”条件的项目</li>}
            {flagged.map((p) => (
              <li key={p.slug} className="py-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] text-slate-200">
                    {p.name} <span className="text-[10.5px] text-slate-600">{p.category}</span>
                  </span>
                  <span className="num text-[11px]">
                    <span className="text-emerald-400">机会 {p.opp}</span> <span className="text-rose-400/90">风险 {p.risk}</span>
                  </span>
                </div>
                <div className="num mt-0.5 flex gap-3 text-[11px] text-slate-500">
                  <span>TVL {fmtUsd(p.tvl)}</span>
                  <span className={pctCls(p.ch7d)}>7d {fmtPct(p.ch7d)}</span>
                  <span>流入 {fmtUsd(p.flow7d)}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div>
        <SectionTitle hint="每个指标均可展开“使用方法 + 市场影响”">核心读数</SectionTitle>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {kpis.map((m) => (
            <MetricCard key={m.id} m={m} />
          ))}
        </div>
      </div>

      <div>
        <SectionTitle hint="TVL 变化（DefiLlama）+ 市值（CoinGecko）">赛道流动性热度</SectionTitle>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {d.sectors.map((s) => (
            <div key={s.id} className="panel p-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-slate-200">{s.name}</span>
                <Pill tone={s.signal === "accelerating" ? "pos" : s.signal === "inflow" ? "info" : s.signal === "outflow" ? "neg" : "neu"}>
                  {s.signal === "accelerating" ? "加速流入" : s.signal === "inflow" ? "流入" : s.signal === "outflow" ? "流出" : "平稳"}
                </Pill>
              </div>
              <div className="num mt-1 text-base text-slate-100">{fmtUsd(s.tvl)}</div>
              <div className="num mt-0.5 flex gap-3 text-[11px]">
                <span className={pctCls(s.ch1d)}>1d {fmtPct(s.ch1d)}</span>
                <span className={pctCls(s.ch7d)}>7d {fmtPct(s.ch7d)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
