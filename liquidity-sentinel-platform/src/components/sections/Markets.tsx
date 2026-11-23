"use client";

import { useMemo, useState } from "react";
import type { Dashboard, Pt } from "@/lib/types";
import { C, ChartCard, EChart, PriceChart, timeOption } from "../charts";
import { MetricGrid, SectionTitle, fmtPct, fmtUsd, pctCls } from "../ui";

function AssetPrice({
  d,
  assets,
  title,
  how,
  impact,
}: {
  d: Dashboard;
  assets: { key: string; name: string; color: string }[];
  title: string;
  how: string;
  impact: string;
}) {
  const [k, setK] = useState(assets[0].key);
  const a = assets.find((x) => x.key === k) ?? assets[0];
  const marks = useMemo(() => d.signals.map((x) => ({ ts: x.ts, label: x.label, color: x.type === "drain" ? C.red : C.green })), [d.signals]);
  const data: Pt[] = d.series[a.key] ?? [];
  const specs = useMemo(() => [{ name: a.name, data, color: a.color }], [a.name, data, a.color]);
  return (
    <ChartCard
      title={title}
      subtitle="Lightweight Charts · 箭头：净流动性抽离/注入事件（宏观层）"
      how={how}
      impact={impact}
      defaultRange={730}
      right={
        assets.length > 1 ? (
          <div className="flex gap-1">
            {assets.map((x) => (
              <button key={x.key} onClick={() => setK(x.key)} className={`rounded px-2 py-0.5 text-[11px] ${k === x.key ? "bg-sky-500/15 text-sky-300" : "text-slate-500 hover:text-slate-300"}`}>
                {x.name}
              </button>
            ))}
          </div>
        ) : null
      }
    >
      {(from) => <PriceChart specs={specs} from={from} marks={marks} height={320} />}
    </ChartCard>
  );
}

function Equity({ d }: { d: Dashboard }) {
  const s = d.series;
  return (
    <div className="space-y-5">
      <MetricGrid items={d.metrics.equity} />
      <div className="grid gap-4 lg:grid-cols-2">
        <AssetPrice
          d={d}
          assets={[{ key: "spx", name: "S&P 500", color: C.cyan }]}
          title="S&P 500 与流动性事件"
          how="将价格与宏观层抽离/注入标记对照：抽离标记后若价格不跌，需关注后续补跌；注入标记后价格滞涨则为潜在机会。"
          impact="股票是对流动性最“主流”的定价资产，指数对净流动性变化的反应常滞后 2–8 周。"
        />
        <ChartCard
          title="市场广度与小盘相对强度"
          subtitle="RSP/SPY（左）· IWM/SPY（右），均 ×100"
          how="价格创新高但广度下降（背离）是典型的流动性集中、脆弱上涨；广度与小盘同时回升说明融资环境改善。"
          impact="广度恶化往往发生在流动性收紧阶段，指数更容易因少数权重股下跌而回撤。"
          defaultRange={730}
        >
          {(from) => (
            <EChart
              height={320}
              option={timeOption(
                [
                  { name: "RSP/SPY", data: s.rspSpy, color: C.green },
                  { name: "IWM/SPY", data: s.iwmSpy, color: C.amber, axis: 1 },
                ],
                { from, axisNames: ["RSP/SPY", "IWM/SPY"] },
              )}
            />
          )}
        </ChartCard>
        <ChartCard
          title="VIX 与期限结构（VIX / VIX3M）"
          subtitle="期限结构 > 1 = 现货倒挂（压力）"
          how="VIX 绝对水平看风险偏好，期限结构倒挂是短期压力的快速信号。比值回落到 0.9 以下表示恐慌消退。"
          impact="VIX 飙升触发波动率目标基金减仓，抽走股票与加密流动性；期限结构恢复正常常伴随风险资产反弹。"
          defaultRange={365}
        >
          {(from) => (
            <EChart
              height={280}
              option={timeOption(
                [
                  { name: "VIX", data: s.vix, color: C.red },
                  { name: "VIX/VIX3M", data: s.vixRatio, color: C.violet, axis: 1, width: 1.2 },
                ],
                { from, axisNames: ["VIX", "比值"] },
              )}
            />
          )}
        </ChartCard>
        <ChartCard
          title="Cboe 股票/总体 Put-Call 比率"
          subtitle="每次刷新累积历史（Cboe 每日统计）"
          how="反向指标：> 1.0 极度避险，< 0.55 极度乐观。结合 VIX 与价格位置判断。仅在极端读数时使用。"
          impact="极端 Put/Call 标示情绪拥挤：恐慌极端后流动性往往回流，乐观极端后回撤风险上升。"
          ranges={false}
        >
          {() => (
            <EChart
              height={280}
              option={timeOption(
                [
                  { name: "股票 P/C", data: s.pcrEq, color: C.cyan },
                  { name: "总体 P/C", data: s.pcrTot, color: C.amber },
                ],
                { from: 0, axisNames: ["比率"] },
              )}
            />
          )}
        </ChartCard>
      </div>
    </div>
  );
}

function Bonds({ d }: { d: Dashboard }) {
  const s = d.series;
  return (
    <div className="space-y-5">
      <MetricGrid items={d.metrics.bond} />
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="收益率曲线：10Y−2Y 与 10Y−3M"
          subtitle="百分点；零轴以下=倒挂"
          how="倒挂后重新陡峭化（尤其短端下行）常对应降息周期启动；长端飙升导致的熊陡则是流动性与估值压力。"
          impact="持续倒挂压缩银行净息差、抑制信贷；陡峭化若伴随信用利差稳定，对风险资产偏正面。"
          defaultRange={1095}
        >
          {(from) => (
            <EChart
              height={290}
              option={timeOption(
                [
                  { name: "10Y−2Y", data: s.t10y2y, color: C.cyan },
                  { name: "10Y−3M", data: s.t10y3m, color: C.amber },
                ],
                { from, zero: true, axisNames: ["pp"] },
              )}
            />
          )}
        </ChartCard>
        <ChartCard
          title="信用利差：高收益 vs 投资级 OAS"
          subtitle="%（ICE BofA 指数，FRED）"
          how="HY 与 IG 同时走阔 = 系统性信用收紧；仅 HY 走阔 = 低评级风险溢价上升。月度走阔 > 50bp 需警惕。"
          impact="信用利差是风险资产的“煤矿金丝雀”，通常领先股票回撤数周；利差收窄确认融资条件改善。"
          defaultRange={1095}
        >
          {(from) => (
            <EChart
              height={290}
              option={timeOption(
                [
                  { name: "HY OAS", data: s.hy, color: C.red },
                  { name: "IG OAS", data: s.ig, color: C.green, axis: 1 },
                ],
                { from, axisNames: ["HY %", "IG %"] },
              )}
            />
          )}
        </ChartCard>
        <ChartCard
          title="2Y / 10Y 名义收益率与 10Y 实际收益率"
          subtitle="%"
          how="实际收益率变动决定黄金与长久期资产的估值；名义利率上行但实际利率下行表示通胀预期抬升。"
          impact="实际利率急升压制黄金、加密与成长股；回落释放估值与流动性。"
          defaultRange={730}
        >
          {(from) => (
            <EChart
              height={290}
              option={timeOption(
                [
                  { name: "2Y", data: s.dgs2, color: C.cyan },
                  { name: "10Y", data: s.dgs10, color: C.violet },
                  { name: "10Y 实际", data: s.dfii10, color: C.amber },
                ],
                { from, axisNames: ["%"] },
              )}
            />
          )}
        </ChartCard>
        <ChartCard
          title="一级交易商国债净头寸"
          subtitle="十亿美元（NY Fed，周度）"
          how="头寸快速累积说明二级市场承接不足，交易商资产负债表被占用；与国债拍卖需求疲弱同时出现为双重警示。"
          impact="交易商库存高企 + 资金市场紧张→债市流动性脆弱，容易触发基差交易平仓，冲击其他资产。"
          defaultRange={1095}
        >
          {(from) => <EChart height={290} option={timeOption([{ name: "净头寸($B)", data: s.pd, color: C.teal, area: true }], { from, zero: true })} />}
        </ChartCard>
      </div>
      <section className="panel overflow-x-auto p-4">
        <h3 className="mb-1 text-[13px] font-semibold text-slate-100">近期国债拍卖需求（Note / Bond）</h3>
        <p className="mb-2 text-[11px] text-slate-600">
          使用方法：认购倍数 &lt; 近期均值、间接竞标占比下滑代表需求走弱。影响：需求疲弱→收益率被迫抬升→抽走风险资产流动性。
        </p>
        <table className="tbl">
          <thead>
            <tr>
              <th>日期</th>
              <th>类型</th>
              <th>期限</th>
              <th>认购倍数</th>
              <th>间接竞标%</th>
              <th>中标收益率</th>
            </tr>
          </thead>
          <tbody>
            {d.auctions.map((a, i) => (
              <tr key={i}>
                <td className="num">{a.date}</td>
                <td>{a.type}</td>
                <td>{a.term}</td>
                <td className="num">{a.btc.toFixed(2)}x</td>
                <td className="num">{a.indirectPct === null ? "–" : a.indirectPct.toFixed(1)}</td>
                <td className="num">{a.highYield === null ? "–" : a.highYield.toFixed(3) + "%"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Metals({ d }: { d: Dashboard }) {
  const s = d.series;
  return (
    <div className="space-y-5">
      <MetricGrid items={d.metrics.metals} />
      <div className="grid gap-4 lg:grid-cols-2">
        <AssetPrice
          d={d}
          assets={[
            { key: "gold", name: "黄金", color: C.amber },
            { key: "silver", name: "白银", color: "#cbd5e1" },
            { key: "copper", name: "铜", color: C.orange },
          ]}
          title="贵金属价格与流动性事件"
          how="切换品种对比。黄金上行同时净流动性下降，说明驱动来自避险/央行购金而非流动性扩张。"
          impact="黄金反映货币信用与实际利率预期；白银、铜的弹性体现风险偏好与增长预期。"
        />
        <ChartCard
          title="黄金 vs 10Y 实际收益率"
          subtitle="黄金（左）· 10Y TIPS 收益率（右）"
          how="历史上两者负相关。二者同升表示避险需求主导；实际利率下行而金价滞涨则有补涨空间。"
          impact="实际利率下行→持有黄金机会成本降低，对黄金与比特币是同向利好。"
          defaultRange={730}
        >
          {(from) => (
            <EChart
              height={320}
              option={timeOption(
                [
                  { name: "黄金", data: s.gold, color: C.amber },
                  { name: "10Y 实际收益率", data: s.dfii10, color: C.cyan, axis: 1 },
                ],
                { from, axisNames: ["$/oz", "%"] },
              )}
            />
          )}
        </ChartCard>
        <ChartCard
          title="金银比 与 铜/金比"
          subtitle="金银比（左）· 铜/金×1000（右）"
          how="金银比下降、铜/金上升=风险偏好与增长预期改善；反之为避险。极端金银比常见于阶段转折。"
          impact="铜/金比与美债收益率高度相关，可作为流动性与增长预期的交叉验证。"
          defaultRange={1095}
        >
          {(from) => (
            <EChart
              height={290}
              option={timeOption(
                [
                  { name: "金银比", data: s.gsr, color: C.violet },
                  { name: "铜/金×1000", data: s.cuAu, color: C.orange, axis: 1 },
                ],
                { from, axisNames: ["金银比", "铜/金"] },
              )}
            />
          )}
        </ChartCard>
        <section className="panel p-4">
          <h3 className="text-[13px] font-semibold text-slate-100">数据说明</h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-4 text-[12px] leading-relaxed text-slate-400">
            <li>COMEX 库存与实物溢价（LBMA/上海金溢价）需要 CME 文件或付费数据，当前未接入；可在 <code className="text-sky-300">src/lib/sources.ts</code> 扩展。</li>
            <li>ETF 持仓变化以成交额 20/60 日比作活跃度代理；官方持仓吨数需 SPDR/iShares 文件。</li>
            <li>价格取自 Yahoo Finance 期货连续合约，已做滚动中位数异常值过滤。</li>
          </ul>
        </section>
      </div>
    </div>
  );
}

function Crypto({ d }: { d: Dashboard }) {
  const s = d.series;
  const c = d.crypto;
  return (
    <div className="space-y-5">
      <MetricGrid items={d.metrics.crypto} />
      <div className="grid gap-4 lg:grid-cols-2">
        <AssetPrice
          d={d}
          assets={[
            { key: "btc", name: "BTC", color: C.orange },
            { key: "eth", name: "ETH", color: C.violet },
          ]}
          title="BTC / ETH 价格与流动性事件"
          how="与稳定币供应、净流动性共同观察：稳定币扩张+净流动性注入同时出现，加密上涨的持续性更强。"
          impact="加密是全球流动性的高 Beta 资产，宏观抽离事件后常出现放大的下跌。"
        />
        <ChartCard
          title="稳定币总供应 vs BTC"
          subtitle="稳定币（左，$B，DefiLlama）· BTC（右）"
          how="稳定币供应是场内“弹药”。供应连续增长而币价滞涨，属于潜在蓄势；供应萎缩则资金离场。"
          impact="稳定币净铸造常领先币价数周，是加密资金流最直接的链上代理。"
          defaultRange={1095}
        >
          {(from) => (
            <EChart
              height={320}
              option={timeOption(
                [
                  { name: "稳定币供应($B)", data: s.stable, color: C.green, area: true },
                  { name: "BTC", data: s.btc, color: C.orange, axis: 1 },
                ],
                { from, axisNames: ["$B", "BTC"] },
              )}
            />
          )}
        </ChartCard>
        <ChartCard
          title="永续合约资金费率（每 8 小时，%）"
          subtitle="OKX 最近 100 期（约 33 天）"
          how="持续高正费率=多头拥挤；负费率=空头拥挤。关注极端值与方向反转，并结合 OI 判断杠杆是否堆积。"
          impact="极端正费率后常见多头清算级联；负费率往往对应逼空与阶段底部。"
          ranges={false}
        >
          {() => (
            <EChart
              height={260}
              option={timeOption(
                [
                  { name: "BTC", data: s.fundBtc, color: C.orange, type: "bar" },
                  { name: "ETH", data: s.fundEth, color: C.violet, type: "bar" },
                ],
                { from: 0, zero: true, axisNames: ["% / 8h"] },
              )}
            />
          )}
        </ChartCard>
        <ChartCard
          title="BTC 永续未平仓（OKX）与订单簿深度"
          subtitle="OI（左，$B）· ±0.5% 深度（右，$M，每次刷新累积）"
          how="OI 上升+深度下降=杠杆堆积而缓冲变薄，最容易发生剧烈波动；OI 回落+深度恢复=去杠杆完成。"
          impact="薄订单簿放大同等资金冲击的滑点，是流动性撤退的微观信号。"
          defaultRange={180}
        >
          {(from) => (
            <EChart
              height={260}
              option={timeOption(
                [
                  { name: "OI($B)", data: s.oiBtc, color: C.cyan, area: true },
                  { name: "OKX 深度($M)", data: s.depthOkx, color: C.green, axis: 1 },
                  { name: "Kraken 深度($M)", data: s.depthKraken, color: C.pink, axis: 1 },
                ],
                { from, axisNames: ["$B", "$M"] },
              )}
            />
          )}
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="panel overflow-x-auto p-4 lg:col-span-2">
          <h3 className="text-[13px] font-semibold text-slate-100">永续合约：资金费率 / 未平仓（Hyperliquid + OKX）</h3>
          <p className="mb-2 text-[11px] text-slate-600">年化费率 = 小时费率 × 24 × 365。红色=多头拥挤（&gt;30%），绿色=空头拥挤（&lt;0）。</p>
          <table className="tbl">
            <thead>
              <tr>
                <th>资产</th>
                <th>OKX 8h</th>
                <th>HL 年化</th>
                <th>OI</th>
                <th>24h 成交</th>
              </tr>
            </thead>
            <tbody>
              {c.funding.map((f) => (
                <tr key={f.asset}>
                  <td className="font-medium text-slate-200">{f.asset}</td>
                  <td className="num">{f.okx8h === null ? "–" : `${f.okx8h.toFixed(4)}%`}</td>
                  <td className={`num ${f.hlAnnual !== null && f.hlAnnual > 30 ? "text-rose-400" : f.hlAnnual !== null && f.hlAnnual < 0 ? "text-emerald-400" : ""}`}>
                    {f.hlAnnual === null ? "–" : `${f.hlAnnual.toFixed(1)}%`}
                  </td>
                  <td className="num">{fmtUsd(f.oiUsd)}</td>
                  <td className="num">{fmtUsd(f.volUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="panel p-4">
          <h3 className="text-[13px] font-semibold text-slate-100">稳定币净铸造/赎回</h3>
          <table className="tbl mt-2">
            <thead>
              <tr>
                <th>币种</th>
                <th>流通</th>
                <th>7d</th>
                <th>30d</th>
              </tr>
            </thead>
            <tbody>
              {c.stables.map((x) => (
                <tr key={x.symbol}>
                  <td className="font-medium text-slate-200">{x.symbol}</td>
                  <td className="num">{fmtUsd(x.circ)}</td>
                  <td className={`num ${pctCls(x.ch7d)}`}>{fmtPct(x.ch7d, 2)}</td>
                  <td className={`num ${pctCls(x.ch30d)}`}>{fmtPct(x.ch30d, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="panel p-4">
          <h3 className="text-[13px] font-semibold text-slate-100">中心化交易所储备（净流入/流出代理）</h3>
          {c.cex ? (
            <>
              <div className="num mt-2 text-2xl font-semibold text-slate-100">{fmtUsd(c.cex.total)}</div>
              <div className="num mt-1 flex gap-4 text-[12px]">
                <span className={pctCls(c.cex.flow1d)}>1d {c.cex.flow1d >= 0 ? "+" : ""}{fmtUsd(c.cex.flow1d)}</span>
                <span className={pctCls(c.cex.flow7d)}>7d {c.cex.flow7d >= 0 ? "+" : ""}{fmtUsd(c.cex.flow7d)}</span>
              </div>
              <table className="tbl mt-3">
                <thead>
                  <tr>
                    <th>交易所</th>
                    <th>储备</th>
                    <th>7d</th>
                  </tr>
                </thead>
                <tbody>
                  {c.cex.top.map((x) => (
                    <tr key={x.name}>
                      <td className="text-slate-200">{x.name}</td>
                      <td className="num">{fmtUsd(x.tvl)}</td>
                      <td className={`num ${pctCls(x.ch7d)}`}>{fmtPct(x.ch7d)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-[11.5px] leading-relaxed text-slate-500">
                <b className="text-slate-300">使用方法：</b>储备含价格效应，应结合币价变动判断：价格持平而储备上升=真实流入。
                <b className="ml-1 text-slate-300">影响：</b>流入交易所=潜在抛压或入场资金；持续流出=自托管/长期持有，供给收紧。
              </p>
            </>
          ) : (
            <p className="mt-2 text-xs text-slate-600">暂无数据</p>
          )}
        </section>
        <ChartCard
          title="CEX 总储备（累积快照）"
          subtitle="每次刷新记录一个点，随时间自动积累历史"
          how="趋势性下降表示资金/币从交易所流出；快速上升且价格下跌，提示抛压入场。"
          impact="交易所储备变化是供需边际的先行指标，但需结合稳定币与币本位拆分（需付费 API）。"
          ranges={false}
        >
          {() => <EChart height={240} option={timeOption([{ name: "CEX 储备($B)", data: s.cex, color: C.cyan, area: true }], { from: 0 })} />}
        </ChartCard>
      </div>
    </div>
  );
}

const SUBS = [
  { id: "equity", label: "美股" },
  { id: "bond", label: "债券" },
  { id: "metals", label: "贵金属" },
  { id: "crypto", label: "加密" },
];

export default function Markets({ d }: { d: Dashboard }) {
  const [sub, setSub] = useState("equity");
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <SectionTitle hint="市场层 · 四大市场的资金、杠杆与深度">市场流动性</SectionTitle>
        <div className="ml-auto flex gap-1">
          {SUBS.map((x) => (
            <button
              key={x.id}
              onClick={() => setSub(x.id)}
              className={`rounded-md border px-3 py-1 text-xs ${sub === x.id ? "border-sky-500/40 bg-sky-500/10 text-sky-300" : "border-[#1c232e] text-slate-500 hover:text-slate-300"}`}
            >
              {x.label}
            </button>
          ))}
        </div>
      </div>
      {sub === "equity" && <Equity d={d} />}
      {sub === "bond" && <Bonds d={d} />}
      {sub === "metals" && <Metals d={d} />}
      {sub === "crypto" && <Crypto d={d} />}
    </div>
  );
}
