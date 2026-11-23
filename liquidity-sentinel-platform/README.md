# Liquidity Sentinel · 流动性监测与预警系统

宏观 → 市场 → 赛道 → 项目 四层流动性穿透；计算未来 1–4 周流动性方向概率（扩张 / 中性 / 收缩 + 置信区间）；自动标记“流动性加速流入”项目并给出机会/风险评分。

- **前端**：Next.js (App Router) + Tailwind，深色高密度界面；ECharts（宏观/多指标叠加/时间范围切换/预警标注）+ Lightweight Charts（价格图 + 流动性事件箭头）
- **后端**：Next.js Route Handlers + PostgreSQL（Drizzle ORM），数据快照、原始数据缓存、预警日志都存库
- **数据源（全部免 Key）**：FRED、NY Fed、US Treasury FiscalData、Cboe、Yahoo Finance、DefiLlama（TVL / 稳定币 / 收益率池 / CEX 储备）、CoinGecko、OKX、Hyperliquid、Kraken、Coinbase、Fed/ECB/BOJ/BoE 官方 RSS；Binance/Bybit 在可访问地区自动加入资金费率交叉验证
- **准确性机制**：多源交叉验证（BTC 价格、资金费率、S&P、利率自洽等，见「数据与方法」页）；Yahoo 序列滚动中位数异常值过滤；任一数据源失败时回退到数据库中最近一次成功快照（页面标注“缓存”）

## 页面

| 页面 | 内容 |
| --- | --- |
| 总览 | 流动性状态指数、1–4 周方向概率 + 置信区间、实时预警、项目 Top、赛道热度 |
| 宏观 | 净流动性(WALCL−TGA−RRP)、准备金、TGA、RRP、M2、SOFR、QT/QE、三大央行资产负债表、美元与 NFCI |
| 政策 | 政策预期差(2Y−FFR)、QT/QE 进度、FOMC/ECB/BOJ/BoE/PBOC 日程、央行公告流（鹰/鸽分类） |
| 市场 | 美股（广度/VIX 期限结构/Put-Call/融资）、债券（曲线/信用利差/国债拍卖/一级交易商）、贵金属、加密（稳定币/资金费率/OI/订单簿深度/CEX 储备） |
| 赛道 | DeFi / Layer2 / AI / Meme / RWA 的 TVL 变化、净流入、市值、成交量，L2 链明细 |
| 项目 | TVL 增速、超额流入、成交量/TVL、APY、解锁压力、大额流入；自动“加速流入”标记 + 机会/风险评分 |
| 数据与方法 | 数据源健康、交叉验证、模型因子、已知数据缺口 |

每个图表与指标均可展开“使用方法 + 对市场的影响解读”。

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

## 部署到 GitHub + 自动更新数据（推荐：GitHub + Vercel + Neon）

> GitHub Pages 只能托管静态文件，无法运行 Postgres 与服务端抓取；因此用 **GitHub 存代码 + GitHub Actions 定时触发 + Vercel 运行 + Neon 托管 Postgres**，全部有免费额度。

1. **推送代码到 GitHub**
   ```bash
   git init && git add . && git commit -m "Liquidity Sentinel"
   git branch -M main
   git remote add origin git@github.com:<你的用户名>/liquidity-sentinel.git
   git push -u origin main
   ```
2. **创建 PostgreSQL**：在 [Neon](https://neon.tech)（或 Supabase / Railway）新建项目，复制连接串，形如
   `postgresql://user:pass@host/dbname?sslmode=require`。
3. **部署到 Vercel**：Vercel → *Add New Project* → 导入该 GitHub 仓库 → 在 *Environment Variables* 中添加：
   - `DATABASE_URL`：上一步的连接串
   - `CRON_SECRET`：随机长字符串（`openssl rand -hex 24`）
   - `COINGECKO_API_KEY`：可选（CoinGecko 免费 Demo Key，避免共享 IP 被限流）

   点击 Deploy。首次打开站点会自动建表并抓取全部数据。
4. **配置 GitHub Actions 自动更新**：仓库 → *Settings → Secrets and variables → Actions → New repository secret*：
   - `APP_URL`：你的站点地址，如 `https://liquidity-sentinel.vercel.app`
   - `CRON_SECRET`：与 Vercel 中相同的值

   `.github/workflows/refresh-data.yml` 会 **每 30 分钟**（准实时数据：加密、VIX、资金费率、TVL）和 **每日 06:15 UTC**（FRED/国债/NY Fed）调用 `POST /api/cron/refresh?force=1`。在 *Actions* 页面可点击 *Run workflow* 立即验证。
5. **（可选）Vercel Cron 兜底**：`vercel.json` 已配置每日 06:30 UTC 调用；Vercel 会自动带上 `Authorization: Bearer $CRON_SECRET`。
6. **CI**：`.github/workflows/ci.yml` 在每次 push/PR 时运行类型检查与生产构建。

### 其他部署方式

- **Docker**：`docker compose up --build`（自带 Postgres），随后同样用 GitHub Actions 定时调用 `APP_URL`；或在服务器上用 crontab：`*/30 * * * * curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" "https://你的域名/api/cron/refresh?force=1"`
- **Railway / Render / Fly.io**：设置同样三个环境变量，启动命令 `npm run build && npm run start`。

## 更新频率与限流

| 数据 | 来源 | 实际更新节奏 |
| --- | --- | --- |
| Fed 资产负债表 / 准备金 / TGA / M2 | FRED | 周度（周四）/ 月度 |
| ON RRP / SOFR / 利率 / 利差 / VIX | FRED | 每个工作日 |
| 股票 / 贵金属 / BTC 价格 | Yahoo Finance | 日线（每次刷新取最新） |
| 稳定币 / TVL / 项目 / CEX 储备 | DefiLlama | 近实时 |
| 资金费率 / OI / 订单簿 | OKX / Hyperliquid / Kraken | 实时（每次刷新取快照并累积历史） |
| Put/Call | Cboe | 每日 |
| 国债拍卖 / 一级交易商 | Treasury / NY Fed | 拍卖日 / 周度 |
| 央行公告 | 官方 RSS | 发布即更新 |

页面访问时若快照超过 30 分钟也会在后台触发刷新；刷新端点对未带密钥的请求限频（4 分钟一次）。

## 模型说明

- **状态指数**：9 因子（净流动性 4 周变化 25%、准备金 10%、TGA 2 周变化 15%、高收益利差 15%、NFCI 10%、美元 10%、VIX 5%、SOFR−FFR 5%、M2 同比 5%）标准化加权 → 0–100。短历史因子（如 FRED 的 ICE BofA 仅 3 年）缺失时对权重重新归一化。
- **方向概率**：以（复合得分，净流动性动量）为特征，在 2014 年以来的周度历史上做核加权近邻；目标为未来 k 周净流动性变化的三分类（阈值 ±0.3σ）；对基准率做 20% 收缩；80% Wilson 置信区间；同时给出变化幅度 P10/中位/P90 与 4 周回测命中率（剔除前后 9 周以避免泄漏）。
- **项目评分**：见「项目」页顶部公式说明。
- 所有输出为统计/规则结果，**不构成投资建议**。

## 已知限制（透明披露）

COMEX 库存与实物溢价、ETF 真实申赎、FINRA 月度融资余额、交易所分币种净流入、活跃地址与代币解锁日程、PBOC/BOJ 政策利率实时序列依赖付费或文件型数据，当前以代理指标替代（见应用内「数据与方法」）。可在 `src/lib/sources.ts` 与 `src/lib/ingest.ts` 中按相同模式接入。
