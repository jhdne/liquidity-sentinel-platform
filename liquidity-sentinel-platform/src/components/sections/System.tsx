"use client";

import type { Dashboard } from "@/lib/types";
import { Pill, SectionTitle } from "../ui";

export default function System({ d }: { d: Dashboard }) {
  const f = d.forecast;
  const okN = d.sources.filter((s) => s.ok && !s.stale).length;
  const staleN = d.sources.filter((s) => s.stale).length;
  const failN = d.sources.filter((s) => !s.ok).length;
  return (
    <div className="space-y-5">
      <SectionTitle hint="多源交叉验证 · 异常值过滤 · 数据健康">数据与方法</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="panel overflow-x-auto p-4">
          <h3 className="mb-1 text-[13px] font-semibold text-slate-100">多源交叉验证</h3>
          <p className="mb-2 text-[11px] text-slate-600">同一指标由多个独立来源计算，超出容忍度即标记。</p>
          <table className="tbl">
            <thead>
              <tr>
                <th>指标</th>
                <th>各来源数值</th>
                <th>偏差</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              {d.validation.map((v) => (
                <tr key={v.name}>
                  <td className="text-slate-200">
                    {v.name}
                    <div className="text-[10px] text-slate-600">{v.note}</div>
                  </td>
                  <td className="num text-[11.5px]">
                    {v.values.map((x) => (
                      <div key={x.source}>
                        <span className="text-slate-500">{x.source}</span> {Math.abs(x.value) >= 1000 ? x.value.toFixed(0) : x.value.toFixed(4)}
                      </div>
                    ))}
                  </td>
                  <td className="num">{v.status === "single" ? "–" : v.spreadPct.toFixed(v.unit === "%" || v.unit === "pp" ? 3 : 3)}</td>
                  <td>
                    <Pill tone={v.status === "ok" ? "pos" : v.status === "warn" ? "warn" : "neu"}>{v.status === "ok" ? "一致" : v.status === "warn" ? "偏差" : "单源/信息"}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel p-4">
          <h3 className="mb-1 text-[13px] font-semibold text-slate-100">预测模型因子（当前）</h3>
          <table className="tbl">
            <thead>
              <tr>
                <th>因子</th>
                <th>权重</th>
                <th>当前值</th>
                <th>z</th>
              </tr>
            </thead>
            <tbody>
              {f.factors.map((x) => (
                <tr key={x.key}>
                  <td className="text-slate-300">
                    {x.name}
                    <div className="text-[10px] text-slate-600">{x.note}</div>
                  </td>
                  <td className="num">{(x.weight * 100).toFixed(0)}%</td>
                  <td className="num">{x.raw === null || !Number.isFinite(x.raw) ? "–" : `${x.raw.toFixed(2)}${x.unit}`}</td>
                  <td className={`num ${x.z >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{x.z.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[11.5px] leading-relaxed text-slate-500">
            z 分数用全样本均值/标准差标准化（存在轻微前视，仅用于状态刻画）；概率估计的回测已剔除评估点前后 9 周样本。分类阈值 = 0.3σ（各周期不同）：
            {Object.entries(f.thresholds).map(([k, v]) => ` ${k}周 ±${v.toFixed(2)}%`).join("，")}。
          </p>
        </section>
      </div>

      <section className="panel overflow-x-auto p-4">
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h3 className="text-[13px] font-semibold text-slate-100">数据源健康</h3>
          <Pill tone="pos">正常 {okN}</Pill>
          <Pill tone="warn">缓存回退 {staleN}</Pill>
          <Pill tone={failN ? "neg" : "neu"}>失败 {failN}</Pill>
          <span className="text-[11px] text-slate-600">生成于 {d.generatedAt.slice(0, 19).replace("T", " ")}Z</span>
        </div>
        <table className="tbl">
          <thead>
            <tr>
              <th>数据</th>
              <th>来源</th>
              <th>最新</th>
              <th>耗时</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            {d.sources.map((s) => (
              <tr key={s.key}>
                <td className="text-slate-300">{s.label}</td>
                <td className="text-slate-500">{s.provider}</td>
                <td className="num text-slate-500">{s.latest ?? "–"}</td>
                <td className="num text-slate-600">{s.ms}ms</td>
                <td title={s.error}>
                  <Pill tone={s.stale ? "warn" : s.ok ? "pos" : "neg"}>{s.stale ? "缓存" : s.ok ? "OK" : "失败"}</Pill>
                  {s.error && <span className="ml-2 text-[10px] text-slate-600">{s.error.slice(0, 60)}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel p-4">
        <h3 className="mb-2 text-[13px] font-semibold text-slate-100">已知数据缺口（诚实披露）</h3>
        <ul className="list-disc space-y-1 pl-5 text-[12px] leading-relaxed text-slate-400">
          {d.gaps.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
