"use client";

import { useMemo, useState } from "react";
import type { Dashboard, FastPulseOut, MarketForecast, RegimePoint } from "@/lib/types";
import { C, ChartCard, EChart, timeOption } from "../charts";
import { MetricCard, Pill, SectionTitle, fmtPct, fmtUsd, pctCls } from "../ui";

const levelStyle: Record<string, { dot: string; label: string; tone: "neg" | "warn" | "pos" | "info" }> = {
  critical: { dot: "bg-rose-500", label: "严重", tone: "neg" },
  warning: { dot: "bg-amber-400", label: "预警", tone: "warn" },
  opportunity: { dot: "bg-emerald-400", label: "机会", tone: "pos" },
  info: { dot: "bg-sky-400", label: "提示", tone: "info" },
};
const layerName: Record<string, string> = { macro: "宏观", market: "市场", sector: "赛道", project: "项目", policy: "政策" };

const quadrantMeta: Record<RegimePoint["quadrant"], { label: string; desc: string; cls: string }> = {
  expansion: { label: "扩张期 (Expansion)", desc: "水位高 + 动量向上：风险资产顺风期", cls: "text-emerald-400" },
  rebound: { label: "复苏拐点 (Rebound)", desc: "水位偏低但动量转正：左侧布局窗口", cls: "text-sky-300" },
  turbulence: { label: "高位减速 (Turbulence)", desc: "水位尚高但动量转负：警惕见顶回撤", cls: "text-amber-300" },
  contraction: { label: "收缩期 (Contraction)", desc: "水位低 + 动量向下：防御与降杠杆", cls: "text-rose-400" },
};

/* ---------------- 1. 四层流动性穿透指挥条 ---------------- */
function TransmissionStrip({ d, onNavigate }: { d: Dashboard; onNavigate?: (tab: string) => void }) {
  const f = d.forecast;
  const fp = d.fastPulse;
  const markets = d.marketForecasts ?? [];
  const hotSectors = [...d.sectors]
    .filter((s) => s.ch7d !== null)
    .sort((a, b) => (b.ch7d ?? -999) - (a.ch7d ?? -999))
    .slice(0, 2);
  const flagged = d.projects.filter((p) => p.flagged);
  const realConfirmed = flagged.filter((p) => p.realFlowConfirmed).length;
  const topProj = flagged[0] ?? d.projects[0];

  const cardCls =
    "panel group relative flex flex-col justify-between p-3.5 text-left transition hover:border-sky-500/40 cursor-pointer";

  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <button type="button" onClick={() => onNavigate?.("macro")} className={cardCls}>
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium tracking-wider text-sky-400">① 宏观水龙头</span>
          <span className="text-[10px] text-slate-600 group-hover:text-sky-400">穿透 →</span>
        </div>
        <div className="mt-2 flex items-baseline gap-3">
          <div>
            <span className="text-[10px] text-slate-500">慢水位</span>
            <div className={`num text-2xl font-semibold leading-tight ${f.index >= 55 ? "text-emerald-400" : f.index <= 45 ? "text-rose-400" : "text-slate-100"}`}>
              {f.index.toFixed(0)} <span className="text-xs font-normal">{f.label}</span>
            </div>
          </div>
          {fp && (
            <div className="border-l border-[#1c232e] pl-3">
              <span className="text-[10px] text-slate-500">高频脉冲</span>
              <div className={`num text-xl font-semibold leading-tight ${fp.index >= 55 ? "text-emerald-400" : fp.index <= 45 ? "text-rose-400" : "text-sky-300"}`}>
                {fp.index.toFixed(0)}
              </div>
            </div>
          )}
        </div>
        <p className="mt-1.5 truncate text-[11px] text-slate-500">
          {fp ? fp.divergenceText : "点击查看 G3 全球央行与抵押品乘数"}
        </p>
      </button>

      <button type="button" onClick={() => onNavigate?.("markets")} className={cardCls}>
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium tracking-wider text-violet-400">② 市场传导</span>
          <span className="text-[10px] text-slate-600 group-hover:text-violet-300">穿透 →</span>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {markets.map((m) => {
            const cls = m.index >= 55 ? "text-emerald-400" : m.index <= 45 ? "text-rose-400" : "text-slate-200";
            return (
              <div key={m.id} className="rounded bg-[#0a0d12] px-2 py-1">
                <div className="truncate text-[10px] text-slate-500">{m.targetName}</div>
                <div className={`num text-sm font-semibold ${cls}`}>{m.index.toFixed(0)}</div>
              </div>
            );
          })}
          {markets.length === 0 && <div className="col-span-3 text-xs text-slate-500">美股 · 债市 · 贵金属 · 加密</div>}
        </div>
        <p className="mt-1.5 truncate text-[11px] text-slate-500">
          {markets.length > 0
            ? `最强传导：${[...markets].sort((a, b) => b.index - a.index)[0].name}（${[...markets].sort((a, b) => b.index - a.index)[0].index.toFixed(0)}）`
            : "点击查看分市场流动性"}
        </p>
      </button>

      <button type="button" onClick={() => onNavigate?.("sectors")} className={cardCls}>
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium tracking-wider text-emerald-400">③ 赛道轮动</span>
          <span className="text-[10px] text-slate-600 group-hover:text-emerald-300">穿透 →</span>
        </div>
        <div className="mt-2 space-y-1">
          {hotSectors.map((s) => (
            <div key={s.id} className="flex items-center justify-between text-[12px]">
              <span className="truncate text-slate-200">{s.name}</span>
              <span className={`num font-medium ${pctCls(s.ch7d)}`}>7d {fmtPct(s.ch7d)}</span>
            </div>
          ))}
        </div>
        <p className="mt-1.5 truncate text-[11px] text-slate-500">
          已监测 {d.sectors.length} 大赛道 · {d.sectors.filter((s) => s.signal === "accelerating").length} 个加速流入
        </p>
      </button>

      <button type="button" onClick={() => onNavigate?.("projects")} className={cardCls}>
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium tracking-wider text-amber-400">④ 项目爆发雷达</span>
          <span className="text-[10px] text-slate-600 group-hover:text-amber-300">穿透 →</span>
        </div>
        <div className="mt-2 flex items-baseline gap-2.5">
          <div className="num text-2xl font-semibold text-emerald-400">{flagged.length}</div>
          <div className="text-[11px] text-slate-400">
            个加速流入{realConfirmed > 0 ? ` · ${realConfirmed} 个真流确认` : ""}
          </div>
        </div>
        <p className="mt-1.5 truncate text-[11px] text-slate-500">
          {topProj
            ? `龙头：${topProj.name}（机会 ${topProj.opp} / 7d ${fmtPct(topProj.ch7d)}）`
            : "点击查看机会/风险四象限雷达"}
        </p>
      </button>
    </div>
  );
}

/* ---------------- 2. 高频快脉冲雷达面板 ---------------- */
function FastPulsePanel({ fp, macroIndex }: { fp: FastPulseOut; macroIndex: number }) {
  const color = fp.index >= 55 ? "text-emerald-400" : fp.index <= 45 ? "text-rose-400" : "text-sky-300";
  const divTone =
    fp.divergenceState === "early_warning" ? "neg" : fp.divergenceState === "early_rebound" ? "pos" : "neu";
  const divLabel =
    fp.divergenceState === "early_warning" ? "快慢背离 · 转弱预警" : fp.divergenceState === "early_rebound" ? "快慢背离 · 底部抢跑" : "快慢共振";

  return (
    <section className="panel flex h-full flex-col p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-semibold text-slate-100">高频流动性快脉冲（日频灵敏雷达）</h3>
          <p className="text-[11px] text-slate-500">不等待周四联储表，实时捕捉 1–5 日突发性流动性冲击</p>
        </div>
        <Pill tone={divTone}>{divLabel}</Pill>
      </div>

      <div className="mt-3 flex items-center justify-between gap-4 rounded-lg border border-[#1a212b] bg-[#090c11] px-3.5 py-2.5">
        <div>
          <div className="text-[10.5px] text-slate-500">高频快脉冲</div>
          <div className={`num text-3xl font-semibold leading-tight ${color}`}>
            {fp.index.toFixed(0)} <span className="text-xs font-normal">{fp.label}</span>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10.5px] text-slate-500">剪刀差 (快 − 慢)</div>
          <div className={`num text-lg font-semibold ${fp.divergence >= 10 ? "text-emerald-400" : fp.divergence <= -10 ? "text-rose-400" : "text-slate-300"}`}>
            {fp.divergence >= 0 ? "+" : ""}
            {fp.divergence.toFixed(1)}
          </div>
          <div className="num text-[10px] text-slate-600">慢水位 {macroIndex.toFixed(0)}</div>
        </div>
      </div>

      <div className="mt-3 grid flex-1 grid-cols-1 gap-2 sm:grid-cols-2">
        {fp.signals.map((sig) => (
          <div
            key={sig.key}
            title={sig.note}
            className="flex items-center justify-between rounded-md border border-[#161d27] bg-[#0b0f15] px-2.5 py-1.5"
          >
            <div className="min-w-0 pr-2">
              <div className="flex items-center gap-1.5">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    sig.status === "pos" ? "bg-emerald-400" : sig.status === "neg" ? "bg-rose-400" : "bg-slate-500"
                  }`}
                />
                <span className="truncate text-[11.5px] text-slate-200">{sig.name}</span>
              </div>
              <div className="num pl-3 text-[10px] text-slate-500">{sig.delta}</div>
            </div>
            <div className={`num shrink-0 text-[12px] font-semibold ${sig.status === "pos" ? "text-emerald-400" : sig.status === "neg" ? "text-rose-400" : "text-slate-300"}`}>
              {sig.value}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500">{fp.divergenceText}</p>
    </section>
  );
}

/* ---------------- 3. 全球流动性周期四象限图（CrossBorder GLI 风格） ---------------- */
function RegimeQuadrantCard({ trail }: { trail: RegimePoint[] }) {
  const latest = trail[trail.length - 1];
  const meta = latest ? quadrantMeta[latest.quadrant] : null;

  const option = useMemo(() => {
    const pts = trail.map((p, idx) => ({
      value: [p.momentum, p.level],
      date: p.date,
      idx,
      symbolSize: idx === trail.length - 1 ? 14 : 5 + Math.round((idx / Math.max(1, trail.length - 1)) * 5),
      itemStyle: {
        color: idx === trail.length - 1 ? C.cyan : C.amber,
        opacity: idx === trail.length - 1 ? 1 : 0.22 + (idx / Math.max(1, trail.length - 1)) * 0.65,
      },
    }));
    const lineData = trail.map((p) => [p.momentum, p.level]);
    const maxMom = Math.max(18, ...trail.map((p) => Math.abs(p.momentum) + 4));

    return {
      animation: false,
      backgroundColor: "transparent",
      grid: { left: 42, right: 20, top: 26, bottom: 34 },
      tooltip: {
        trigger: "item",
        backgroundColor: "#0b0e13ee",
        borderColor: C.line,
        textStyle: { color: C.text, fontSize: 12 },
        formatter: (p: { data?: { date?: string; value?: [number, number] } }) => {
          const v = p.data?.value;
          if (!v) return "";
          return `${p.data?.date ?? ""}<br/>水位指数: <b>${v[1].toFixed(1)}</b><br/>4周动量: <b>${v[0] >= 0 ? "+" : ""}${v[0].toFixed(1)}</b>`;
        },
      },
      xAxis: {
        type: "value",
        name: "4周动量 (加速 →)",
        nameLocation: "middle",
        nameGap: 22,
        nameTextStyle: { color: C.dim, fontSize: 10.5 },
        min: -Math.ceil(maxMom),
        max: Math.ceil(maxMom),
        axisLine: { lineStyle: { color: C.line } },
        axisLabel: { color: C.dim, fontSize: 10.5 },
        splitLine: { lineStyle: { color: "#141a23" } },
      },
      yAxis: {
        type: "value",
        name: "水位指数",
        nameTextStyle: { color: C.dim, fontSize: 10.5 },
        min: 10,
        max: 90,
        axisLine: { lineStyle: { color: C.line } },
        axisLabel: { color: C.dim, fontSize: 10.5 },
        splitLine: { lineStyle: { color: "#141a23" } },
      },
      series: [
        {
          type: "line",
          data: lineData,
          smooth: 0.25,
          showSymbol: false,
          lineStyle: { color: "#38bdf866", width: 2 },
          markArea: {
            silent: true,
            label: { color: "#64748b", fontSize: 11, position: "inside" },
            data: [
              [
                { name: "扩张期 Expansion", xAxis: 0, yAxis: 50, itemStyle: { color: "rgba(52, 211, 153, 0.06)" } },
                { xAxis: Math.ceil(maxMom), yAxis: 90 },
              ],
              [
                { name: "复苏拐点 Rebound", xAxis: 0, yAxis: 10, itemStyle: { color: "rgba(56, 189, 248, 0.05)" } },
                { xAxis: Math.ceil(maxMom), yAxis: 50 },
              ],
              [
                { name: "高位减速 Turbulence", xAxis: -Math.ceil(maxMom), yAxis: 50, itemStyle: { color: "rgba(251, 191, 36, 0.05)" } },
                { xAxis: 0, yAxis: 90 },
              ],
              [
                { name: "收缩期 Contraction", xAxis: -Math.ceil(maxMom), yAxis: 10, itemStyle: { color: "rgba(248, 113, 113, 0.06)" } },
                { xAxis: 0, yAxis: 50 },
              ],
            ],
          },
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { color: "#334155", type: "dashed", width: 1 },
            label: { show: false },
            data: [{ xAxis: 0 }, { yAxis: 50 }],
          },
        },
        {
          type: "scatter",
          data: pts.slice(0, -1),
        },
        ...(pts.length
          ? [
              {
                type: "effectScatter",
                rippleEffect: { scale: 2.8, brushType: "stroke" },
                data: [pts[pts.length - 1]],
              },
            ]
          : []),
      ],
    };
  }, [trail]);

  return (
    <ChartCard
      title="全球流动性周期四象限（近 16 周轨迹）"
      subtitle={meta ? `当前象限：${meta.label} · ${meta.desc}` : "借鉴 CrossBorder Capital GLI 周期时钟"}
      how="横轴为流动性指数4周变化（动量），纵轴为当前水位（0–100）。轨迹点由暗到亮代表时间推进，蓝色脉冲点为最新位置。标准顺时针轮动：复苏(右下) → 扩张(右上) → 减速(左上) → 收缩(左下)。"
      impact="周期从左下进入右下（动量由负转正）通常是风险资产最佳左侧布局点；从右上进入左上（高位减速）是提前减仓防回撤的预警信号。"
      ranges={false}
    >
      {() => <EChart height={255} option={option as never} />}
    </ChartCard>
  );
}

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
        方法：11 因子全球复合得分（含 G3 央行 + MOVE 抵押品乘数）→ 历史相似状态核回归（kNN, n≈{f.horizons[0].n}）→ 未来 k 周分类频率，80% Wilson 置信区间。
        {f.backtest && ` 4周回测命中率 ${(f.backtest.accuracy * 100).toFixed(0)}% vs 基准 ${(f.backtest.baseRate * 100).toFixed(0)}%（n=${f.backtest.n}）。`}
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

export default function Overview({ d, onNavigate }: { d: Dashboard; onNavigate?: (tab: string) => void }) {
  const f = d.forecast;
  const marks = useMemo(() => d.signals.map((s) => ({ ts: s.ts, label: s.label, color: s.type === "drain" ? C.red : C.green })), [d.signals]);
  const regimeColor = f.index >= 55 ? "text-emerald-400" : f.index <= 45 ? "text-rose-400" : "text-slate-200";
  const pick = (id: string) => [...d.metrics.macro, ...d.metrics.bond, ...d.metrics.crypto].find((m) => m.id === id);
  const kpis = ["netliq", "g3Usd", "move", "usdjpy", "hy", "stable"].map(pick).filter((m): m is NonNullable<typeof m> => !!m);
  const flagged = d.projects.filter((p) => p.flagged).slice(0, 6);
  const factorsSorted = [...f.factors].sort((a, b) => Math.abs(b.z * b.weight) - Math.abs(a.z * a.weight));
  const trail = d.regimeTrail ?? f.regimeTrail ?? [];

  return (
    <div className="space-y-5">
      {/* 1. 四层穿透指挥条 */}
      <TransmissionStrip d={d} onNavigate={onNavigate} />

      {/* 2. 快脉冲雷达 + 全球流动性周期四象限 */}
      {(d.fastPulse || trail.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-12">
          {d.fastPulse && (
            <div className="lg:col-span-5">
              <FastPulsePanel fp={d.fastPulse} macroIndex={f.index} />
            </div>
          )}
          {trail.length > 0 && (
            <div className={d.fastPulse ? "lg:col-span-7" : "lg:col-span-12"}>
              <RegimeQuadrantCard trail={trail} />
            </div>
          )}
        </div>
      )}

      {/* 3. 慢变量水位 + 1-4周方向概率 + 实时预警 */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="panel p-4 lg:col-span-3">
          <h3 className="text-[13px] font-semibold text-slate-100">全球流动性水位指数（11因子）</h3>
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
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
            周度基准截至 <span className="num text-slate-400">{new Date(f.asOf).toISOString().slice(0, 10)}</span>。综合美联储净流动性、G3 央行、MOVE 抵押品乘数与信用/汇率条件。
          </p>
          <div className="mt-3 space-y-1.5 border-t border-[#161c25] pt-3">
            {factorsSorted.slice(0, 9).map((x) => {
              const c = x.z * x.weight;
              const pct = Math.min(100, Math.abs(c) * 180);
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
            <p className="pt-1 text-[10px] text-slate-700">因子贡献 = 权重 × z 分数（悬停查看含义）</p>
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
          how="左轴为状态指数（0-100），右轴为净流动性（十亿美元）。指数下穿 45 且净流动性出现抽离标记，是风险预警的叠加确认；上穿 55 且注入标记出现则为扩张确认。"
          impact="净流动性与状态指数同步走低时，风险资产（尤其高 Beta 的加密与小盘股）回撤概率上升；两者背离往往是先行布局窗口。"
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
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-slate-100">流动性加速流入 · 项目 Top</h3>
            <button type="button" onClick={() => onNavigate?.("projects")} className="text-[11px] text-sky-400/80 hover:text-sky-300">
              全部雷达 →
            </button>
          </div>
          <p className="text-[11px] text-slate-600">TVL 加速 + 真实协议费用确认优先</p>
          <ul className="mt-2 divide-y divide-[#141a23]">
            {flagged.length === 0 && <li className="py-4 text-center text-xs text-slate-600">暂无满足“加速流入”条件的项目</li>}
            {flagged.map((p) => (
              <li key={p.slug} className="py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 truncate text-[13px] text-slate-200">
                    <span className="truncate">{p.name}</span>
                    {p.realFlowConfirmed && <Pill tone="pos">真流</Pill>}
                  </span>
                  <span className="num shrink-0 text-[11px]">
                    <span className="text-emerald-400">机会 {p.opp}</span> <span className="text-rose-400/90">风险 {p.risk}</span>
                  </span>
                </div>
                <div className="num mt-0.5 flex gap-3 text-[11px] text-slate-500">
                  <span>TVL {fmtUsd(p.tvl)}</span>
                  <span className={pctCls(p.ch7d)}>7d {fmtPct(p.ch7d)}</span>
                  <span>流入 {fmtUsd(p.flow7d)}</span>
                  {p.fees24h ? <span className="text-sky-400/80">费 {fmtUsd(p.fees24h)}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div>
        <SectionTitle hint="覆盖美联储、G3 全球央行、MOVE 抵押品乘数、日元套息、信用与稳定币">核心读数</SectionTitle>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {kpis.map((m) => (
            <MetricCard key={m.id} m={m} />
          ))}
        </div>
      </div>

      <div>
        <SectionTitle hint="8 大核心赛道 · TVL 变化 + 真实协议费用">赛道流动性热度</SectionTitle>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {d.sectors.map((s) => (
            <div key={s.id} className="panel p-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-slate-200">{s.name}</span>
                <Pill tone={s.signal === "accelerating" ? "pos" : s.signal === "inflow" ? "info" : s.signal === "outflow" ? "neg" : "neu"}>
                  {s.signal === "accelerating" ? "加速流入" : s.signal === "inflow" ? "流入" : s.signal === "outflow" ? "流出" : "平稳"}
                </Pill>
              </div>
              <div className="num mt-1 text-base text-slate-100">{fmtUsd(s.tvl)}</div>
              <div className="num mt-0.5 flex flex-wrap gap-x-3 text-[11px]">
                <span className={pctCls(s.ch1d)}>1d {fmtPct(s.ch1d)}</span>
                <span className={pctCls(s.ch7d)}>7d {fmtPct(s.ch7d)}</span>
                {s.fees24h ? <span className="text-sky-400/80">24h费 {fmtUsd(s.fees24h)}</span> : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
