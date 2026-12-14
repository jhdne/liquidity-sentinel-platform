"use client";

import { useMemo, useState } from "react";
import type { Dashboard, ProjectRow } from "@/lib/types";
import { C, ChartCard, EChart } from "../charts";
import { Pill, SectionTitle, fmtPct, fmtUsd, pctCls } from "../ui";

type SortKey = "opp" | "risk" | "flow7d" | "ch7d" | "tvl" | "accel" | "fees24h";

const scoreCls = (v: number, inv = false) => {
  const good = inv ? v < 35 : v >= 65;
  const bad = inv ? v >= 55 : v < 35;
  return good ? "text-emerald-400" : bad ? "text-rose-400" : "text-slate-300";
};

export default function Projects({ d }: { d: Dashboard }) {
  const [onlyFlag, setOnlyFlag] = useState(false);
  const [onlyReal, setOnlyReal] = useState(false);
  const [cat, setCat] = useState("all");
  const [minTvl, setMinTvl] = useState(10);
  const [sort, setSort] = useState<SortKey>("opp");
  const [q, setQ] = useState("");
  const [lowRisk, setLowRisk] = useState(false);
  const [openSlug, setOpenSlug] = useState<string | null>(null);

  const cats = useMemo(() => ["all", ...Array.from(new Set(d.projects.map((p) => p.category))).sort()], [d.projects]);
  const rows = useMemo(() => {
    const get = (p: ProjectRow) => ((p[sort] ?? -1e18) as number);
    return d.projects
      .filter(
        (p) =>
          (!onlyFlag || p.flagged) &&
          (!onlyReal || p.realFlowConfirmed) &&
          (cat === "all" || p.category === cat) &&
          p.tvl >= minTvl * 1e6 &&
          (!lowRisk || p.risk < 40) &&
          (!q || (p.name + p.symbol).toLowerCase().includes(q.toLowerCase())),
      )
      .sort((a, b) => get(b) - get(a))
      .slice(0, 150);
  }, [d.projects, onlyFlag, onlyReal, cat, minTvl, sort, q, lowRisk]);

  // Opportunity vs Risk 4-quadrant scatter radar
  const radarOption = useMemo(() => {
    const sample = rows.slice(0, 80);
    const pts = sample.map((p) => ({
      name: p.name,
      value: [p.risk, p.opp, p.tvl],
      ch7d: p.ch7d,
      fees24h: p.fees24h,
      realFlow: p.realFlowConfirmed,
      flagged: p.flagged,
      category: p.category,
      symbolSize: Math.max(8, Math.min(28, Math.log10(Math.max(1e6, p.tvl)) * 3.5 - 16)),
      itemStyle: {
        color: p.realFlowConfirmed ? C.green : p.flagged ? C.cyan : "#64748b",
        opacity: p.realFlowConfirmed || p.flagged ? 0.9 : 0.45,
      },
      label: {
        show: Boolean(p.realFlowConfirmed || (p.flagged && p.opp >= 72 && p.risk <= 45)),
        position: "top" as const,
        formatter: "{b}",
        color: C.text,
        fontSize: 10,
      },
    }));

    return {
      animation: false,
      backgroundColor: "transparent",
      grid: { left: 42, right: 20, top: 24, bottom: 34 },
      tooltip: {
        trigger: "item",
        backgroundColor: "#0b0e13ee",
        borderColor: C.line,
        textStyle: { color: C.text, fontSize: 12 },
        formatter: (x: { data?: { name: string; value: [number, number, number]; ch7d: number | null; fees24h?: number | null; category: string; realFlow?: boolean } }) => {
          const dt = x.data;
          if (!dt) return "";
          return `<b>${dt.name}</b> <span style="color:#7d8794">${dt.category}</span><br/>机会评分: <b>${dt.value[1]}</b> · 风险评分: <b>${dt.value[0]}</b><br/>TVL: ${fmtUsd(dt.value[2])} (7d ${fmtPct(dt.ch7d)})${dt.fees24h ? `<br/>24h费用: ${fmtUsd(dt.fees24h)}` : ""}${dt.realFlow ? "<br/><span style='color:#34d399'>✓ 真流确认（TVL+费用双增）</span>" : ""}`;
        },
      },
      xAxis: {
        type: "value",
        name: "风险评分 (越左越安全 →)",
        nameLocation: "middle",
        nameGap: 22,
        nameTextStyle: { color: C.dim, fontSize: 10.5 },
        min: 0,
        max: 100,
        axisLine: { lineStyle: { color: C.line } },
        axisLabel: { color: C.dim, fontSize: 10.5 },
        splitLine: { lineStyle: { color: "#141a23" } },
      },
      yAxis: {
        type: "value",
        name: "机会评分",
        nameTextStyle: { color: C.dim, fontSize: 10.5 },
        min: 0,
        max: 100,
        axisLine: { lineStyle: { color: C.line } },
        axisLabel: { color: C.dim, fontSize: 10.5 },
        splitLine: { lineStyle: { color: "#141a23" } },
      },
      series: [
        {
          type: "scatter",
          data: pts,
          markArea: {
            silent: true,
            label: { color: "#34d399aa", fontSize: 11, position: "insideTopLeft" },
            data: [
              [
                { name: "黄金击球区 (高机会·低风险)", xAxis: 0, yAxis: 65, itemStyle: { color: "rgba(52, 211, 153, 0.07)" } },
                { xAxis: 40, yAxis: 100 },
              ],
            ],
          },
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { color: "#334155", type: "dashed", width: 1 },
            label: { show: false },
            data: [{ xAxis: 40 }, { yAxis: 65 }],
          },
        },
      ],
    };
  }, [rows]);

  const th = (k: SortKey, label: string) => (
    <th className="cursor-pointer select-none hover:text-sky-300" onClick={() => setSort(k)}>
      {label}
      {sort === k ? " ↓" : ""}
    </th>
  );

  return (
    <div className="space-y-4">
      <SectionTitle hint="项目层 · TVL 增速 / 真实协议费用 / 交易深度 / 大额流入 / 解锁压力">项目流动性雷达</SectionTitle>

      <ChartCard
        title="机会 vs 风险 四象限散点雷达（左上角 = 高机会 · 低风险 黄金击球区）"
        subtitle="绿点 = 真流确认（TVL+协议费用双增） · 蓝点 = 加速流入 · 气泡大小 = TVL 规模"
        how="横轴为风险评分（越左越安全），纵轴为机会评分（越高越强）。优先锁定左上角绿色高亮区中带“真流确认”标记的项目，悬停查看 TVL、增速与 24h 协议费用。"
        impact="无需逐行翻表，3 秒内定位全市场风险收益比最优且有真实收入支撑的流动性爆发龙头。"
        ranges={false}
      >
        {() => <EChart height={290} option={radarOption as never} />}
      </ChartCard>

      <section className="panel p-4">
        <div className="grid gap-3 text-[11.5px] leading-relaxed text-slate-400 md:grid-cols-3">
          <p>
            <b className="text-slate-300">加速流入 + 真流确认：</b>7日 TVL ≥ +6%、近1日 &gt; +0.4% 且快于7日均值、7日净流入 ≥ $2M；若同期 7日协议费用 ≥ $50K 且增速 ≥ +10%，标记为<span className="text-emerald-400">真流确认</span>。
          </p>
          <p>
            <b className="text-slate-300">机会评分（0-100）：</b>30% 超额增速 + 18% 加速度 + 17% 净流入规模 + 15% 年化费率/TVL（资本效率） + 10% 成交量/TVL + 10% 池 APY。
          </p>
          <p>
            <b className="text-slate-300">风险评分（0-100）：</b>25% 近期价格涨幅（追高） + 30% 未解锁占比 + 15% 规模偏小 + 20% 激励型收益占比 + 10% 上线时间短。
          </p>
        </div>
      </section>

      <div className="panel flex flex-wrap items-center gap-3 p-3 text-xs">
        <label className="flex items-center gap-1.5 text-slate-400">
          <input type="checkbox" checked={onlyFlag} onChange={(e) => setOnlyFlag(e.target.checked)} /> 仅加速流入
        </label>
        <label className="flex items-center gap-1.5 text-emerald-400/90">
          <input type="checkbox" checked={onlyReal} onChange={(e) => setOnlyReal(e.target.checked)} /> 仅真流确认
        </label>
        <label className="flex items-center gap-1.5 text-slate-400">
          <input type="checkbox" checked={lowRisk} onChange={(e) => setLowRisk(e.target.checked)} /> 风险 &lt; 40
        </label>
        <select value={cat} onChange={(e) => setCat(e.target.value)} className="rounded border border-[#1c232e] bg-[#0b0e13] px-2 py-1 text-slate-300">
          {cats.map((c) => (
            <option key={c} value={c}>
              {c === "all" ? "全部类别" : c}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-slate-400">
          最低 TVL
          <select value={minTvl} onChange={(e) => setMinTvl(Number(e.target.value))} className="rounded border border-[#1c232e] bg-[#0b0e13] px-2 py-1 text-slate-300">
            {[10, 20, 50, 100, 500, 1000].map((v) => (
              <option key={v} value={v}>
                ${v}M
              </option>
            ))}
          </select>
        </label>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索项目/代币" className="rounded border border-[#1c232e] bg-[#0b0e13] px-2 py-1 text-slate-300 placeholder:text-slate-600" />
        <span className="ml-auto text-slate-600">{rows.length} 个项目 · 点击表头排序</span>
      </div>

      <section className="panel overflow-x-auto p-2">
        <table className="tbl">
          <thead>
            <tr>
              <th>项目</th>
              {th("tvl", "TVL")}
              <th>1d</th>
              {th("ch7d", "7d")}
              {th("flow7d", "7d 净流入")}
              {th("fees24h", "24h 费用")}
              <th>费率/TVL</th>
              {th("accel", "加速度")}
              <th>代币 7d</th>
              <th>池 APY</th>
              <th>未解锁</th>
              {th("opp", "机会")}
              {th("risk", "风险")}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr
                key={p.slug}
                onClick={() => p.reasons.length > 0 && setOpenSlug(openSlug === p.slug ? null : p.slug)}
                className={p.reasons.length > 0 ? "cursor-pointer" : ""}
                title={p.reasons.length > 0 ? p.reasons.join(" · ") : undefined}
              >
                <td className="min-w-[200px] max-w-[260px]">
                  <div className="flex items-center gap-1.5 overflow-hidden">
                    <span className="truncate font-medium text-slate-200">{p.name}</span>
                    {p.symbol && <span className="shrink-0 text-[10.5px] text-slate-600">{p.symbol}</span>}
                    {p.realFlowConfirmed && <Pill tone="pos">真流</Pill>}
                    {p.flagged && <Pill tone="info">加速</Pill>}
                    {p.whale && <Pill tone="warn">大额</Pill>}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-slate-500">
                    <span className="truncate">
                      {p.category} · {p.chains.slice(0, 2).join(", ")}
                    </span>
                    {p.reasons.length > 0 && (
                      <span className="shrink-0 rounded bg-[#141a23] px-1 text-[9.5px] text-sky-400/80">
                        {openSlug === p.slug ? "收起" : "详情"}
                      </span>
                    )}
                  </div>
                  {openSlug === p.slug && p.reasons.length > 0 && (
                    <div className="mt-1.5 rounded bg-[#0b0e13] px-2 py-1 text-[10.5px] leading-snug text-slate-400">
                      {p.reasons.join(" · ")}
                    </div>
                  )}
                </td>
                <td className="num">{fmtUsd(p.tvl)}</td>
                <td className={`num ${pctCls(p.ch1d)}`}>{fmtPct(p.ch1d)}</td>
                <td className={`num ${pctCls(p.ch7d)}`}>{fmtPct(p.ch7d)}</td>
                <td className={`num ${pctCls(p.flow7d)}`}>{p.flow7d === null ? "–" : `${p.flow7d >= 0 ? "+" : ""}${fmtUsd(p.flow7d)}`}</td>
                <td className="num text-sky-300/90">{fmtUsd(p.fees24h)}</td>
                <td className="num">{p.feeYield == null ? "–" : `${p.feeYield.toFixed(1)}%`}</td>
                <td className={`num ${pctCls(p.accel)}`}>{p.accel === null ? "–" : `${p.accel >= 0 ? "+" : ""}${p.accel.toFixed(1)}`}</td>
                <td className={`num ${pctCls(p.price7d)}`}>{fmtPct(p.price7d)}</td>
                <td className="num">{p.apy === null ? "–" : `${p.apy.toFixed(1)}%`}</td>
                <td className="num">{p.unlockLocked === null ? "–" : `${p.unlockLocked.toFixed(0)}%`}</td>
                <td className={`num font-semibold ${scoreCls(p.opp)}`}>{p.opp}</td>
                <td className={`num font-semibold ${scoreCls(p.risk, true)}`}>{p.risk}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-6 text-center text-xs text-slate-600">没有符合条件的项目</p>}
      </section>
      <p className="text-[11px] leading-relaxed text-slate-600">
        TVL 变化为 USD 计价，包含底层资产价格效应；叠加 DefiLlama Fees（24h/7d 协议真实费用）与年化费率/TVL 后，可有效过滤无真实需求的刷量项目。本页为数据筛选工具，不构成投资建议。
      </p>
    </div>
  );
}
