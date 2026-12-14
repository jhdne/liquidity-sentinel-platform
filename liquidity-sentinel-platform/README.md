# Liquidity Sentinel v3 · 全球流动性穿透与高频预警系统

宏观 → 市场 → 赛道 → 项目 四层流动性穿透监测平台。v3 版本在原有 9 因子美联储净流动性框架基础上，对标 CrossBorder Capital GLI、MacroMicro、DefiLlama 与 CoinGlass 等行业标杆进行了三大维度升级：

- **更灵敏（高频脉冲雷达）**：新增日频 **7 因子高频流动性脉冲（Fast Pulse 0–100）**，捕捉 MOVE 债市波动率、VIX 期限倒挂、HY OAS 5 日斜率、SOFR−FFR 资金面压力、USD/JPY 套息阀急升、DXY 5 日挤压、稳定币 7 日流速与资金费率拥挤度；自动计算与周频宏观指数的 **背离差（Early Warning / Early Rebound）**，不再被动等待周四美联储资产负债表公布。
- **更全面（全球 G3 流动性 + 8 大赛道 + 真实协议收入）**：
  - 宏观层升级为 **11 因子模型**，引入美元计价 **G3 全球央行流动性（Fed + ECB×EUR/USD + BOJ/USDJPY，单位 $T）**、**ICE BofA MOVE 指数**（抵押品乘数核心）、USD/JPY、USD/CNY 与 10Y 盈亏平衡通胀（T10YIE）。
  - 赛道层由 5 个扩展至 **8 大赛道**（DeFi 综合、Layer2、Perps 衍生品、Lending 借贷、质押/再质押、RWA、AI、Meme），全面接入 DefiLlama 真实协议费用（Fees）与永续合约成交量（Perps）。
  - 项目层扫描门槛由 `$20M` 降至 `$10M`，引入 **年化费率/TVL（Fee Yield）** 与 **真流确认（Real Flow Confirmed）** 过滤，剔除纯刷量/空转 TVL 噪音。
- **更直观（决策指挥台与四象限可视化）**：总览页顶部新增 **四层传导指挥带**（一键下钻）、**高频脉冲雷达** 与 **16 周全球流动性周期象限钟**；赛道页新增 **动量-加速度轮动气泡图**；项目页新增 **机会 vs 风险四象限散点雷达**（标出「黄金击球区」）。
- **Vercel Serverless 加固**：重构数据库连接池（`max: 5`、全局复用防连接耗尽）、收紧外部 API 超时与并发调度，确保刷新稳定运行在 Vercel `maxDuration: 60s` 预算内；补全 `.github/workflows/ci.yml`、`.github/workflows/refresh-data.yml` 与 `.env.example`。

## 页面结构

| 页面 | 内容 |
| --- | --- |
| 总览 | 四层传导指挥带、宏观状态指数（11 因子）+ 高频脉冲雷达与背离预警、16 周周期象限钟、1–4 周方向概率、实时预警、真流项目 Top、8 大赛道热度 |
| 宏观 | 净流动性（WALCL−TGA−RRP）、G3 全球央行美元流动性 vs 风险资产、MOVE 债市波动率 vs USD/JPY 套息阀、准备金、TGA、RRP、M2、SOFR、美元与 NFCI |
| 政策 | 政策预期差（2Y−FFR）、QT/QE 进度、FOMC/ECB/BOJ/BoE/PBOC 日程、央行公告流（鹰/鸽分类） |
| 市场 | 美股（广度/VIX 期限结构/Put-Call）、债券（曲线/信用利差/国债拍卖/一级交易商）、贵金属、加密（稳定币/资金费率/OI/订单簿深度/CEX 储备/Perps 与协议收入） |
| 赛道 | 8 大赛道 TVL 变化、净流入、24h/7d 真实费用、动量-加速度轮动气泡雷达、L2 链明细 |
| 项目 | 机会 vs 风险四象限雷达、真流确认筛选、TVL 增速、超额流入、年化费率/TVL、成交量/TVL、APY、解锁压力 |
| 数据与方法 | 数据源健康、多源交叉验证、11 因子模型权重与 z 分数、已知数据缺口 |

## 本地运行

```bash
cp .env.example .env          # 配置 DATABASE_URL
npm install
npm run dev                   # 首次访问会自动建表并抓取数据（约 15–30 秒）
```

数据表在首次访问时由 `ensureSchema()` 自动创建（也可用 `npx drizzle-kit push`）。

手动触发刷新：

```bash
curl -X POST "http://localhost:3000/api/cron/refresh?force=1" -H "Authorization: Bearer $CRON_SECRET"
```

## 部署到 GitHub + Vercel + Neon

1. **推送代码到 GitHub**
   ```bash
   git init && git add . && git commit -m "Liquidity Sentinel v3"
   git branch -M main
   git remote add origin git@github.com:<你的用户名>/liquidity-sentinel.git
   git push -u origin main
   ```
2. **创建 PostgreSQL**：在 [Neon](https://neon.tech)（或 Supabase / Railway）新建项目，复制连接串（Neon 建议使用 Pooled connection string，形如 `postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require`）。
3. **部署到 Vercel**：Vercel → *Add New Project* → 导入该 GitHub 仓库 → 在 *Environment Variables* 中添加：
   - `DATABASE_URL`：上一步的数据库连接串
   - `CRON_SECRET`：随机长字符串（`openssl rand -hex 24`）
   - `COINGECKO_API_KEY`：可选（CoinGecko 免费 Demo Key，避免共享 IP 被限流）

   点击 Deploy。首次打开站点会自动建表并抓取全部数据（从 v2 升级到 v3 时，缓存版本检查 `version !== 3` 会自动触发重建）。
4. **配置 GitHub Actions 自动更新**：仓库 → *Settings → Secrets and variables → Actions → New repository secret*：
   - `APP_URL`：你的 Vercel 域名，如 `https://liquidity-sentinel.vercel.app`
   - `CRON_SECRET`：与 Vercel 中相同的值

   `.github/workflows/refresh-data.yml` 会每 30 分钟和每日 06:15 UTC 自动调用 `POST /api/cron/refresh?force=1`。在 *Actions* 页面点击 *Run workflow* 可立即验证。
5. **Vercel Cron 兜底**：`vercel.json` 已配置每日 06:30 UTC 调用；Vercel 会自动带上 `Authorization: Bearer $CRON_SECRET`。
6. **CI 检查**：`.github/workflows/ci.yml` 在每次 push / PR 时运行 `npm run typecheck` 与 `npm run build`。

## 免责声明

所有指标、评分与方向概率均基于公开数据的统计与规则模型输出，**不构成投资建议**。
