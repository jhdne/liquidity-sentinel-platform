import Dashboard from "@/components/Dashboard";
import { getDashboard } from "@/lib/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function Page() {
  const { data, error } = await getDashboard();
  if (!data) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-xl font-semibold text-slate-100">Liquidity Sentinel</h1>
        <p className="text-sm text-slate-400">首次数据抓取失败，请稍后刷新页面重试。</p>
        <pre className="max-w-full overflow-auto rounded border border-[#1c232e] bg-[#0b0e13] p-3 text-left text-xs text-rose-60">{error}</pre>
        <p className="text-xs text-slate-600">也可调用 POST /api/cron/refresh?force=1 手动触发抓取。</p>
      </main>
    );
  }
  return <Dashboard initial={data} />;
}
