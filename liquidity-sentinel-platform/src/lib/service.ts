import { compute } from "./compute";
import { ingest } from "./ingest";
import { getDataset, setDataset, syncAlerts } from "./store";
import type { Dashboard } from "./types";

const g = globalThis as typeof globalThis & { __lsRun?: Promise<Dashboard> };

export interface RefreshInfo {
  ok: boolean;
  at: string;
  ms: number;
  error?: string;
  okSources: number;
  failedSources: number;
}

/** Fetch all sources, compute everything, persist. Single-flight per process. */
export function refreshDashboard(): Promise<Dashboard> {
  if (g.__lsRun) return g.__lsRun;
  const t0 = Date.now();
  g.__lsRun = (async () => {
    try {
      const raw = await ingest();
      const { alertInputs, ...rest } = await compute(raw);
      const alerts = await syncAlerts(alertInputs);
      const dash: Dashboard = { ...rest, alerts };
      await setDataset("dashboard", dash);
      const info: RefreshInfo = {
        ok: true,
        at: dash.generatedAt,
        ms: Date.now() - t0,
        okSources: raw.statuses.filter((s) => s.ok).length,
        failedSources: raw.statuses.filter((s) => !s.ok).length,
      };
      await setDataset("refresh:status", info);
      return dash;
    } catch (e) {
      const info: RefreshInfo = {
        ok: false,
        at: new Date().toISOString(),
        ms: Date.now() - t0,
        error: e instanceof Error ? e.message : String(e),
        okSources: 0,
        failedSources: 0,
      };
      await setDataset("refresh:status", info).catch(() => {});
      throw e;
    } finally {
      g.__lsRun = undefined;
    }
  })();
  return g.__lsRun;
}

export async function getRefreshInfo(): Promise<RefreshInfo | null> {
  return (await getDataset<RefreshInfo>("refresh:status"))?.data ?? null;
}

export const STALE_MS = 30 * 60 * 1000;

/** Returns the stored dashboard; computes it on first run; refreshes in background when stale. */
export async function getDashboard(): Promise<{ data: Dashboard | null; error?: string }> {
  const cur = await getDataset<Dashboard>("dashboard");
  if (!cur || cur.data.version !== 3) {
    try {
      return { data: await refreshDashboard() };
    } catch (e) {
      return { data: null, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (Date.now() - cur.updatedAt.getTime() > STALE_MS && !g.__lsRun) {
    refreshDashboard().catch(() => {});
  }
  return { data: cur.data };
}
