"use client";

import { useState } from "react";
import type { Dashboard } from "@/lib/types";
import { C, ChartCard, EChart, timeOption } from "../charts";
import { Pill, SectionTitle } from "../ui";

export default function Policy({ d }: { d: Dashboard }) {
  const p = d.policy;
  const [bank, setBank] = useState("all");
  const banks = ["all", ...Array.from(new Set(p.news.map((n) => n.bank)))];
  const news = p.news.filter((n) => bank === "all" || n.bank === bank);
  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="panel p-4">
          <h3 className="text-[13px] font-semibold text-slate-100">政策预期差（市场 vs 政策利率）</h3>
          <div className="num mt-2 text-3xl font-semibold text-slate-100">
            {p.gap.value === null ? "–" : `${p.gap.value >= 0 ? "+" : ""}${p.gap.value.toFixed(2)}pp`}
          </div>
          <p className="text-[11px] text-slate-500">2Y 国债收益率 − 联邦基金有效利率</p>
          <p className="mt-3 text-[12px] leading-relaxed text-slate-400">{p.gap.text}</p>
          <p className="mt-3 border-t border-[#161c25] pt-3 text-[11.5px] leading-relaxed text-slate-500">
            <b className="text-slate-300">使用方法：</b>负值=市场已定价降息；正值=定价加息/更久高利率。真实“预期差”= 决议结果 − 已定价路径，利率期货（CME FedWatch）可进一步精确化。
            <br />
            <b className="text-slate-300">市场影响：</b>决议偏离定价时，风险资产在公布后 1–3 个交易日内重定价，流动性预期随之改变。
          </p>
        </section>
        <section className="panel p-4">
          <h3 className="text-[13px] font-semibold text-slate-100">QT / QE 进度</h3>
          <div className="mt-2 text-lg font-semibold text-slate-100">{p.qt.status}</div>
          <p className="mt-2 text-[12px] leading-relaxed text-slate-400">{p.qt.detail}</p>
          <p className="mt-3 border-t border-[#161c25] pt-3 text-[11.5px] leading-relaxed text-slate-500">
            关注 FOMC 声明中对“securities holdings / reserve management purchases”的措辞；缩表放缓或重启购债是明确的流动性边际改善信号。
          </p>
        </section>
        <section className="panel p-4">
          <h3 className="text-[13px] font-semibold text-slate-100">关键会议日程</h3>
          <ul className="mt-2 divide-y divide-[#141a23]">
            {p.events.slice(0, 7).map((e) => (
              <li key={e.bank + e.date} className="flex items-center justify-between py-1.5 text-[12px]">
                <span className="flex items-center gap-2">
                  <Pill tone="info">{e.bank}</Pill>
                  <span className="text-slate-300">{e.name}</span>
                </span>
                <span className="num text-slate-500">
                  {e.date} <span className={e.daysTo <= 7 ? "text-amber-400" : ""}>({e.daysTo}d)</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[10.5px] text-slate-700">日程来自各央行公开日历，以官方更新为准。</p>
        </section>
      </div>

      <section className="panel overflow-x-auto p-4">
        <h3 className="mb-2 text-[13px] font-semibold text-slate-100">主要央行：政策利率与资产负债表</h3>
        <table className="tbl">
          <thead>
            <tr>
              <th>央行</th>
              <th>政策利率</th>
              <th>说明</th>
              <th>总资产</th>
              <th>13周</th>
              <th>52周</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            {p.rates.map((r) => (
              <tr key={r.bank}>
                <td className="font-medium text-slate-200">{r.bank}</td>
                <td className="num">{r.policyRate}</td>
                <td className="text-slate-500">{r.rateNote}</td>
                <td className="num">{r.assets}</td>
                <td className="num">{r.assetsChg13w}</td>
                <td className="num">{r.assetsChg52w}</td>
                <td className="text-slate-400">{r.stance}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <ChartCard
        title="政策预期差走势：2Y−FFR 与 3M−FFR"
        subtitle="百分点；零轴以下=市场定价降息"
        how="2Y−FFR 持续深度为负而 FOMC 未配合，说明市场“抢跑”，鹰派意外风险大；由负转正则表明降息预期被收回。"
        impact="预期差收敛的过程本身就是流动性预期的变化：降息预期上升→风险资产估值与杠杆需求上升。"
        defaultRange={730}
      >
        {(from) => (
          <EChart
            height={260}
            option={timeOption(
              [
                { name: "2Y − FFR", data: d.series.gap2y, color: C.cyan },
                { name: "3M − FFR", data: d.series.gap3m, color: C.amber },
              ],
              { from, zero: true, axisNames: ["pp"] },
            )}
          />
        )}
      </ChartCard>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionTitle hint="实时抓取官方 RSS，并做关键词立场分类（启发式，仅供快速筛选）">央行公告与政策动态</SectionTitle>
          <div className="flex gap-1 text-[11px]">
            {banks.map((b) => (
              <button key={b} onClick={() => setBank(b)} className={`rounded px-2 py-0.5 ${bank === b ? "bg-sky-500/15 text-sky-300" : "text-slate-500 hover:text-slate-300"}`}>
                {b === "all" ? "全部" : b}
              </button>
            ))}
          </div>
        </div>
        <ul className="panel divide-y divide-[#141a23]">
          {news.length === 0 && <li className="p-6 text-center text-xs text-slate-600">暂无公告（RSS 源不可达时显示为空）</li>}
          {news.map((n, i) => (
            <li key={i} className="flex flex-wrap items-start gap-2 px-4 py-2.5">
              <span className="num w-20 shrink-0 text-[11px] text-slate-600">{n.date.slice(0, 10)}</span>
              <Pill tone="info">{n.bank}</Pill>
              <Pill tone={n.stance === "dovish" ? "pos" : n.stance === "hawkish" ? "neg" : "neu"}>
                {n.stance === "dovish" ? "偏鸽" : n.stance === "hawkish" ? "偏鹰" : "中性"}
              </Pill>
              <Pill>{n.tag}</Pill>
              <a href={n.link} target="_blank" rel="noreferrer" className="min-w-0 flex-1 text-[12.5px] text-slate-300 hover:text-sky-300">
                {n.title}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
