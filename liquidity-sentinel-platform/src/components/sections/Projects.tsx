"use client";

import { useMemo, useState } from "react";
import type { Dashboard, ProjectRow } from "@/lib/types";
import { Pill, SectionTitle, fmtPct, fmtUsd, pctCls } from "../ui";

type SortKey = "opp" | "risk" | "flow7d" | "ch7d" | "tvl" | "accel";

const scoreCls = (v: number, inv = false) => {
  const good = inv ? v < 35 : v >= 65;
  const bad = inv ? v >= 55 : v < 35;
  return good ? "text-emerald-400" : bad ? "text-rose-400" : "text-slate-300";
};

export default function Projects({ d }: { d: Dashboard }) {
  const [onlyFlag, setOnlyFlag] = useState(false);
  const [cat, setCat] = useState("all");
  const [minTvl, setMinTvl] = useState(20);
  const [sort, setSort] = useState<SortKey>("opp");
  const [q, setQ] = useState("");
  const [lowRisk, setLowRisk] = useState(false);
  const [openSlug, setOpenSlug] = useState<string | null>(null);

  const cats = useMemo(() => ["all", ...Array.from(new Set(d.projects.map((p) => p.category))).sort()], [d.projects]);
  const rows = useMemo(() => {
    const get = (p: ProjectRow) => (p[sort] ?? -1e18) as number;
    return d.projects
      .filter((p) => (!onlyFlag || p.flagged) && (cat === "all" || p.category === cat) && p.tvl >= minTvl * 1e6 && (!lowRisk || p.risk < 40) && (!q || (p.name + p.symbol).toLowerCase().includes(q.toLowerCase())))
      .sort((a, b) => get(b) - get(a))
      .slice(0, 150);
  }, [d.projects, onlyFlag, cat, minTvl, sort, q, lowRisk]);

  const th = (k: SortKey, label: string) => (
    <th className="cursor-pointer select-none hover:text-sky-300" onClick={() => setSort(k)}>
      {label}
      {sort === k ? " ↓" : ""}
    </th>
  );

  return (
    <div className="space-y-4">
      <SectionTitle hint="项目层 · TVL 增速 / 交易深度 / 大额流入 / 解锁压力 / 挖矿吸引力">项目流动性雷达</SectionTitle>
      <section className="panel p-4">
        <div className="grid gap-3 text-[11.5px] leading-relaxed text-slate-400 md:grid-cols-3">
          <p>
            <b className="text-slate-300">自动标记“流动性加速流入”：</b>7日 TVL ≥ +8%、近1日 &gt; +0.5% 且节奏快于7日均值、7日净流入 ≥ $3M、相对全市场 TVL 超额 &gt; 3pp。
          </p>
          <p>
            <b className="text-slate-300">机会评分（0-100）：</b>35% 超额增速 + 20% 加速度 + 20% 净流入规模 + 15% 成交量/TVL（交易深度） + 10% 池 APY（挖矿吸引力），均为样本内百分位。
          </p>
          <p>
            <b className="text-slate-300">风险评分（0-100）：</b>25% 近期价格涨幅（追高） + 30% 未解锁占比 + 15% 规模偏小 + 20% 激励型（奖励）收益占比 + 10% 上线时间短。无数据项按中性偏高处理。
          </p>
        </div>
      </section>

      <div className="panel flex flex-wrap items-center gap-3 p-3 text-xs">
        <label className="flex items-center gap-1.5 text-slate-400">
          <input type="checkbox" checked={onlyFlag} onChange={(e) => setOnlyFlag(e.target.checked)} /> 仅加速流入
        </label>
        <label className="flex items-center gap-1.5 text-slate-400">
          <input type="checkbox" checked={lowRisk} onChange={(e) => setLowRisk(e.target.checked)} /> 风险评分 &lt; 40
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
            {[20, 50, 100, 500, 1000].map((v) => (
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
              {th("accel", "加速度")}
              <th>代币 7d</th>
              <th>量/TVL</th>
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
                <td className="min-w-[200px] max-w-[250px]">
                  <div className="flex items-center gap-1.5 overflow-hidden">
                    <span className="truncate font-medium text-slate-200">{p.name}</span>
                    {p.symbol && <span className="shrink-0 text-[10.5px] text-slate-600">{p.symbol}</span>}
                    {p.flagged && <Pill tone="pos">加速</Pill>}
                    {p.whale && <Pill tone="info">大额</Pill>}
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
                <td className={`num ${pctCls(p.accel)}`}>{p.accel === null ? "–" : `${p.accel >= 0 ? "+" : ""}${p.accel.toFixed(1)}`}</td>
                <td className={`num ${pctCls(p.price7d)}`}>{fmtPct(p.price7d)}</td>
                <td className="num">{p.volTvl === null ? "–" : p.volTvl.toFixed(2)}</td>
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
        TVL 变化为 USD 计价，包含底层资产价格效应；“超额”= 项目7日变化 − DeFi 全市场7日变化，用于剔除大盘涨跌。代币行情来自 CoinGecko（按 gecko_id 或符号匹配并做市值一致性校验）；“–”表示无法可靠匹配。
        解锁压力以 (1 − 流通/最大或总供应) 近似，真实解锁日程需 Token Unlocks 等付费数据。本页为数据筛选工具，不构成投资建议。
      </p>
    </div>
  );
}
