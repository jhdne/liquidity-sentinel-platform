"use client";

import { useMemo } from "react";
import type { Dashboard } from "@/lib/types";
import { C, ChartCard, EChart, timeOption } from "../charts";
import { MetricGrid, SectionTitle } from "../ui";

export default function Macro({ d }: { d: Dashboard }) {
  const s = d.series;
  const marks = useMemo(() => d.signals.map((x) => ({ ts: x.ts, label: x.label, color: x.type === "drain" ? C.red : C.green })), [d.signals]);
  return (
    <div className="space-y-5">
      <SectionTitle hint="宏观层 · 美联储、G3 全球央行、抵押品乘数与套息阀门">宏观流动性读数</SectionTitle>
      <MetricGrid items={d.metrics.macro} />

      <div className="grid gap-4 lg:grid-cols-2">
        {(s.g3Usd?.length ?? 0) > 10 && (
          <ChartCard
            title="G3 全球央行美元流动性（$T）vs BTC / S&P 500"
            subtitle="Fed + ECB(美元计价) + BOJ(美元计价) 合成全球水龙头（借鉴 CrossBorder GLI）"
            how="左轴为三大央行按实时汇率折算后的美元总资产（万亿美元），右轴为 S&P 500（可点击图例切换 BTC）。观察全球央行合力与风险资产的领先/背离关系。"
            impact="全球风险资产定价取决于全球美元总供给，而非单一美联储。当欧日央行缩表或汇率大跌时，即使美联储不动，全球美元流动性也在收缩。"
            defaultRange={1095}
          >
            {(from) => (
              <EChart
                height={330}
                option={timeOption(
                  [
                    { name: "G3 全球央行($T)", data: s.g3Usd, color: C.green, width: 1.8 },
                    { name: "S&P 500", data: s.spx, color: C.cyan, axis: 1 },
                    { name: "BTC", data: s.btc, color: C.violet, axis: 1, hidden: true },
                  ],
                  { from, axisNames: ["$T", "价格"] },
                )}
              />
            )}
          </ChartCard>
        )}

        {(s.move?.length ?? 0) > 10 && (
          <ChartCard
            title="抵押品乘数（MOVE 债市波动率）vs 日元套息（USD/JPY）"
            subtitle="MOVE（左轴，越低越宽松）· USD/JPY（右轴，急跌=套息平仓冲击）"
            how="MOVE 衡量美债波动率：美债是全球金融体系最核心的回购抵押品，MOVE 跌破 90 释放杠杆乘数，突破 115–130 触发全球去杠杆。USD/JPY 短期急跌代表日元套息平仓。"
            impact="MOVE 飙升 + USD/JPY 急跌同时出现是全球流动性最危险的“双杀共振”，往往在 1–3 天内直接传导至科技股与加密市场。"
            defaultRange={730}
          >
            {(from) => (
              <EChart
                height={330}
                option={timeOption(
                  [
                    { name: "MOVE 债市波动率", data: s.move, color: C.red, width: 1.6 },
                    { name: "USD/JPY", data: s.usdjpy ?? [], color: C.amber, axis: 1, width: 1.5 },
                  ],
                  { from, axisNames: ["MOVE", "JPY"] },
                )}
              />
            )}
          </ChartCard>
        )}

        <ChartCard
          title="美元净流动性 vs S&P 500 / BTC"
          subtitle="净流动性 = WALCL − TGA − ON RRP（$B，左轴）；价格右轴。图例点击叠加 BTC。"
          how="观察价格是否跟随净流动性：净流动性升而价格未动=潜在补涨；净流动性下降而价格新高=脆弱。红/绿标记为抽离/注入事件，hover 查看幅度。"
          impact="净流动性是 Fed/财政部/货基三方资金流的综合结果，历史上对 S&P、纳指与 BTC 有数周的领先性，但并非即时因果，需配合信用与美元条件。"
          defaultRange={1095}
        >
          {(from) => (
            <EChart
              height={330}
              option={timeOption(
                [
                  { name: "净流动性($B)", data: s.netliq, color: C.amber, width: 1.6 },
                  { name: "S&P 500", data: s.spx, color: C.cyan, axis: 1 },
                  { name: "BTC", data: s.btc, color: C.violet, axis: 1, hidden: true },
                ],
                { from, marks, axisNames: ["$B", "价格"] },
              )}
            />
          )}
        </ChartCard>

        <ChartCard
          title="Fed 资产负债表构成：总资产 / 准备金 / TGA / RRP"
          subtitle="单位 十亿美元"
          how="总资产=Fed 持有证券规模；准备金、TGA、RRP 是负债端的三个主要去向。TGA 或 RRP 上升会抽走准备金。关注 RRP 是否已耗尽缓冲。"
          impact="准备金下滑到临界水平会触发回购利率飙升（2019 年 9 月式事件）；Fed 通常据此调整缩表节奏，政策转向是重要拐点。"
          defaultRange={1095}
        >
          {(from) => (
            <EChart
              height={330}
              option={timeOption(
                [
                  { name: "Fed 总资产", data: s.walcl, color: C.cyan, axis: 0 },
                  { name: "银行准备金", data: s.reserves, color: C.green, axis: 0 },
                  { name: "TGA", data: s.tga, color: C.red, axis: 0 },
                  { name: "ON RRP", data: s.rrp, color: C.amber, axis: 0 },
                ],
                { from, axisNames: ["$B"] },
              )}
            />
          )}
        </ChartCard>

        <ChartCard
          title="M2 同比增速"
          subtitle="%，月度（FRED M2SL）"
          how="观察同比由负转正或加速的拐点。零轴虚线以下为货币收缩。与资产价格相比有数月滞后，适合判断中期背景而非短期择时。"
          impact="M2 加速扩张通常伴随信用与风险资产的中期牛市环境；持续负增长对应流动性收缩期，估值承压。"
          defaultRange={1825}
        >
          {(from) => (
            <EChart height={280} option={timeOption([{ name: "M2 同比(%)", data: s.m2yoy, color: C.teal, area: true }], { from, zero: true })} />
          )}
        </ChartCard>

        <ChartCard
          title="资金市场：SOFR vs 联邦基金 与 利差(bp)"
          subtitle="左轴利率(%)，右轴 SOFR−FFR(bp)"
          how="SOFR 持续高于联邦基金（利差 > +10bp）说明回购市场抵押品/现金失衡。突发性跳升比绝对水平更重要。"
          impact="资金市场压力会迫使杠杆资金去杠杆，通常先传导到美债基差，再外溢到股票与加密；Fed 常以常设回购便利（SRF）或停止缩表应对。"
          defaultRange={730}
        >
          {(from) => (
            <EChart
              height={280}
              option={timeOption(
                [
                  { name: "SOFR", data: s.sofr, color: C.cyan },
                  { name: "联邦基金", data: s.dff, color: C.amber },
                  { name: "SOFR−FFR(bp)", data: s.sofrSpread, color: C.red, axis: 1, width: 1 },
                ],
                { from, axisNames: ["%", "bp"] },
              )}
            />
          )}
        </ChartCard>

        <ChartCard
          title="三大央行资产负债表（2020-01 = 100）"
          subtitle="Fed (WALCL) · ECB (ECBASSETSW) · BOJ (JPNASSETS)"
          how="比较主要央行的本币口径扩表/缩表节奏：全球流动性不是单一央行决定。BOJ 月度数据有滞后。"
          impact="Fed 与 ECB 同步缩表会加剧全球美元与欧元流动性收紧；BOJ 政策调整会通过套息交易回撤影响全球风险资产。"
          defaultRange={1825}
        >
          {(from) => (
            <EChart
              height={280}
              option={timeOption(
                [
                  { name: "Fed", data: s.fedIdx, color: C.cyan },
                  { name: "ECB", data: s.ecbIdx, color: C.violet },
                  { name: "BOJ", data: s.bojIdx, color: C.orange, step: true },
                ],
                { from, axisNames: ["指数"] },
              )}
            />
          )}
        </ChartCard>

        <ChartCard
          title="美元指数 vs 金融状况指数 NFCI"
          subtitle="美元广义指数（左）· NFCI（右，>0 偏紧）"
          how="美元走强与 NFCI 上升同时出现，是全球流动性收紧的共振信号；关注 NFCI 是否上穿 0。"
          impact="强美元提高非美借款人偿债成本、抑制商品与加密；NFCI 转正代表金融条件整体收紧，风险资产回撤概率提高。"
          defaultRange={1095}
        >
          {(from) => (
            <EChart
              height={280}
              option={timeOption(
                [
                  { name: "美元广义指数", data: s.dxy, color: C.green },
                  { name: "NFCI", data: s.nfci, color: C.pink, axis: 1 },
                ],
                { from, axisNames: ["指数", "NFCI"] },
              )}
            />
          )}
        </ChartCard>
      </div>
    </div>
  );
}
