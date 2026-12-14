"use client";

import { useMemo } from "react";
import type { Dashboard } from "@/lib/types";
import { C, ChartCard, EChart, timeOption } from "../charts";
import { Pill, SectionTitle, fmtPct, fmtUsd, pctCls } from "../ui";

export default function Sectors({ d }: { d: Dashboard }) {
  const names = d.sectors.map((s) => s.name);
  const barOption = {
    animation: false,
    backgroundColor: "transparent",
    grid: { left: 8, right: 12, top: 36, bottom: 8, containLabel: true },
    legend: { top: 4, left: 0, textStyle: { color: C.dim, fontSize: 11 }, icon: "roundRect", itemWidth: 10, itemHeight: 4 },
    tooltip: { trigger: "axis", backgroundColor: "#0b0e13ee", borderColor: C.line, textStyle: { color: C.text, fontSize: 12 }, valueFormatter: (v: unknown) => `${Number(v).toFixed(2)}%` },
    xAxis: { type: "category", data: names, axisLabel: { color: C.dim, fontSize: 10.5, rotate: 18 }, axisLine: { lineStyle: { color: C.line } } },
    yAxis: { type: "value", axisLabel: { color: C.dim, formatter: "{value}%" }, splitLine: { lineStyle: { color: "#141a23" } } },
    series: [
      { name: "1日", type: "bar", data: d.sectors.map((s) => s.ch1d), itemStyle: { color: C.cyan }, barMaxWidth: 18 },
      { name: "7日", type: "bar", data: d.sectors.map((s) => s.ch7d), itemStyle: { color: C.green }, barMaxWidth: 18 },
      { name: "30日", type: "bar", data: d.sectors.map((s) => s.ch30d), itemStyle: { color: C.violet }, barMaxWidth: 18 },
    ],
  };

  const bubbleOption = useMemo(() => {
    const pts = d.sectors
      .filter((s) => s.ch7d !== null && s.ch1d !== null && (s.tvl ?? 0) > 0)
      .map((s) => {
        const accel = (s.ch1d ?? 0) * 7 - (s.ch7d ?? 0);
        const col = s.signal === "accelerating" ? C.green : s.signal === "inflow" ? C.cyan : s.signal === "outflow" ? C.red : C.dim;
        return {
          name: s.name,
          value: [Number((s.ch7d ?? 0).toFixed(2)), Number(accel.toFixed(2)), s.tvl ?? 0],
          fees24h: s.fees24h,
          feesCh7d: s.feesCh7d,
          symbolSize: Math.max(14, Math.min(46, Math.log10(Math.max(1e6, s.tvl ?? 1e6)) * 5 - 24)),
          itemStyle: { color: col, opacity: 0.8 },
          label: { show: true, position: "top" as const, formatter: "{b}", color: C.text, fontSize: 10.5 },
        };
      });
    return {
      animation: false,
      backgroundColor: "transparent",
      grid: { left: 44, right: 24, top: 28, bottom: 34 },
      tooltip: {
        trigger: "item",
        backgroundColor: "#0b0e13ee",
        borderColor: C.line,
        textStyle: { color: C.text, fontSize: 12 },
        formatter: (p: { data?: { name: string; value: [number, number, number]; fees24h?: number | null; feesCh7d?: number | null } }) => {
          const dt = p.data;
          if (!dt) return "";
          return `<b>${dt.name}</b><br/>TVL: ${fmtUsd(dt.value[2])}<br/>7日增速: ${fmtPct(dt.value[0])}<br/>加速度(1d×7−7d): ${dt.value[1] >= 0 ? "+" : ""}${dt.value[1].toFixed(1)}%${dt.fees24h ? `<br/>24h协议费用: ${fmtUsd(dt.fees24h)} (7d ${fmtPct(dt.feesCh7d)})` : ""}`;
        },
      },
      xAxis: {
        type: "value",
        name: "7日 TVL 变化 (%)",
        nameLocation: "middle",
        nameGap: 22,
        nameTextStyle: { color: C.dim, fontSize: 10.5 },
        axisLine: { lineStyle: { color: C.line } },
        axisLabel: { color: C.dim, fontSize: 10.5 },
        splitLine: { lineStyle: { color: "#141a23" } },
      },
      yAxis: {
        type: "value",
        name: "加速度 (%)",
        nameTextStyle: { color: C.dim, fontSize: 10.5 },
        axisLine: { lineStyle: { color: C.line } },
        axisLabel: { color: C.dim, fontSize: 10.5 },
        splitLine: { lineStyle: { color: "#141a23" } },
      },
      series: [
        {
          type: "scatter",
          data: pts,
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { color: "#334155", type: "dashed", width: 1 },
            label: { show: false },
            data: [{ xAxis: 0 }, { yAxis: 0 }],
          },
        },
      ],
    };
  }, [d.sectors]);

  return (
    <div className="space-y-5">
      <SectionTitle hint="赛道层 · 8 大核心赛道（含 Perps / Lending / LST / RWA / AI / Meme）+ 协议真实费用">赛道流动性</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="赛道轮动气泡雷达（7日增速 vs 加速度）"
          subtitle="右上象限 = 资金流入且近1日加速；气泡大小 = TVL 规模"
          how="横轴为 7 日 TVL 变化，纵轴为加速度（1日×7 − 7日）。右上象限（绿色）为当下最强主线，右下象限为高位减速，左上象限为跌势企稳拐点。"
          impact="直观捕捉资金在 DeFi / L2 / Perps / Lending / RWA / AI / Meme 之间的轮动方向，避免在资金已撤离的赛道追高。"
          ranges={false}
        >
          {() => <EChart height={290} option={bubbleOption as never} />}
        </ChartCard>
        <ChartCard
          title="赛道 TVL 变化率对比"
          subtitle="1日 / 7日 / 30日（%）"
          how="比较各赛道资金净流入的速度。1日节奏高于7日均值说明正在加速；30日变化覆盖全部赛道。"
          impact="TVL 加速流入的赛道常先于代币价格上涨；需对照 24h 协议费用与成交量确认是真实需求。"
          ranges={false}
        >
          {() => <EChart height={290} option={barOption as never} />}
        </ChartCard>
      </div>

      <section className="panel overflow-x-auto p-4">
        <h3 className="mb-2 text-[13px] font-semibold text-slate-100">赛道明细（TVL + 真实协议费用 + 市值）</h3>
        <table className="tbl">
          <thead>
            <tr>
              <th>赛道</th>
              <th>TVL</th>
              <th>1d</th>
              <th>7d</th>
              <th>7d 净流入</th>
              <th>24h 协议费用</th>
              <th>费用 7d</th>
              <th>板块市值</th>
              <th>24h 成交</th>
              <th>信号</th>
            </tr>
          </thead>
          <tbody>
            {d.sectors.map((s) => (
              <tr key={s.id}>
                <td className="font-medium text-slate-200">
                  {s.name}
                  <div className="text-[10px] font-normal text-slate-600">{s.protocols} 个</div>
                </td>
                <td className="num">{fmtUsd(s.tvl)}</td>
                <td className={`num ${pctCls(s.ch1d)}`}>{fmtPct(s.ch1d)}</td>
                <td className={`num ${pctCls(s.ch7d)}`}>{fmtPct(s.ch7d)}</td>
                <td className={`num ${pctCls(s.flow7d)}`}>{s.flow7d === null ? "–" : `${s.flow7d >= 0 ? "+" : ""}${fmtUsd(s.flow7d)}`}</td>
                <td className="num text-sky-300/90">{fmtUsd(s.fees24h)}</td>
                <td className={`num ${pctCls(s.feesCh7d)}`}>{fmtPct(s.feesCh7d)}</td>
                <td className="num">{fmtUsd(s.mcap)}</td>
                <td className="num">{fmtUsd(s.volume24h)}</td>
                <td title={s.note}>
                  <Pill tone={s.signal === "accelerating" ? "pos" : s.signal === "inflow" ? "info" : s.signal === "outflow" ? "neg" : "neu"}>
                    {s.signal === "accelerating" ? "加速流入" : s.signal === "inflow" ? "流入" : s.signal === "outflow" ? "流出" : "平稳"}
                  </Pill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-[11px] leading-relaxed text-slate-600">
          注：DeFi 综合采用 DefiLlama 去重后的全市场 DeFi 总 TVL；Perps / Lending / LST / RWA / AI / Meme 为细分赛道协议聚合；Layer2 为 10 条主要 L2 链 TVL 之和。24h 协议费用来自 DefiLlama Fees，用于区分真实经济活动与币价虚胖。
        </p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="panel overflow-x-auto p-4">
          <h3 className="mb-1 text-[13px] font-semibold text-slate-100">Layer2 链：TVL 与活跃度</h3>
          <p className="mb-2 text-[11px] text-slate-600">使用方法：TVL 与 DEX 成交同步上升 = 真实使用扩张；TVL 上升而成交下降 = 资金停泊。</p>
          <table className="tbl">
            <thead>
              <tr>
                <th>链</th>
                <th>TVL</th>
                <th>1d</th>
                <th>7d</th>
                <th>30d</th>
                <th>DEX 24h</th>
                <th>DEX 7d</th>
              </tr>
            </thead>
            <tbody>
              {d.l2.map((r) => (
                <tr key={r.chain}>
                  <td className="font-medium text-slate-200">{r.chain}</td>
                  <td className="num">{fmtUsd(r.tvl)}</td>
                  <td className={`num ${pctCls(r.ch1d)}`}>{fmtPct(r.ch1d)}</td>
                  <td className={`num ${pctCls(r.ch7d)}`}>{fmtPct(r.ch7d)}</td>
                  <td className={`num ${pctCls(r.ch30d)}`}>{fmtPct(r.ch30d)}</td>
                  <td className="num">{fmtUsd(r.dex24h)}</td>
                  <td className={`num ${pctCls(r.dexCh7d)}`}>{fmtPct(r.dexCh7d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <ChartCard
          title="DeFi 总 TVL 与 Layer2 TVL"
          subtitle="DeFi 总 TVL（左，$B）· L2 合计（右，$B）"
          how="L2 占比持续上升说明资金向扩容层迁移；两者同步下行为系统性去杠杆。"
          impact="TVL 的拐点常伴随 DeFi 蓝筹代币的趋势转换；结合稳定币供应判断是否为新增资金。"
          defaultRange={1095}
        >
          {(from) => (
            <EChart
              height={280}
              option={timeOption(
                [
                  { name: "DeFi 总 TVL", data: d.series.tvlTotal, color: C.cyan },
                  { name: "Layer2 合计", data: d.series.l2tvl, color: C.green, axis: 1 },
                ],
                { from, axisNames: ["$B", "$B"] },
              )}
            />
          )}
        </ChartCard>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {d.sectors.map((s) => (
          <section key={s.id} className="panel p-3">
            <h4 className="text-[12.5px] font-semibold text-slate-200">{s.name} · Top 协议</h4>
            <p className="mb-1 text-[10.5px] text-slate-600">{s.note}</p>
            <ul className="divide-y divide-[#141a23]">
              {s.top.map((t) => (
                <li key={t.name} className="flex justify-between py-1 text-[11.5px]">
                  <span className="truncate pr-2 text-slate-300">{t.name}</span>
                  <span className="num shrink-0 text-slate-500">
                    {fmtUsd(t.tvl)} <span className={pctCls(t.ch7d)}>{fmtPct(t.ch7d)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
