import { getDataset } from "@/lib/store";
import { getRefreshInfo, refreshDashboard, type RefreshInfo } from "@/lib/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Refresh endpoint.
 *  - Called by GitHub Actions / Vercel Cron with `Authorization: Bearer $CRON_SECRET` (or ?secret=) and ?force=1.
 *  - Unauthenticated callers (the "refresh" button in the UI) are allowed but throttled to once / 4 min and cannot force.
 */
function isAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true; // open if no secret configured (set CRON_SECRET in production!)
  const h = req.headers.get("authorization");
  const q = new URL(req.url).searchParams.get("secret");
  return h === `Bearer ${secret}` || q === secret;
}

async function handle(req: Request) {
  const auth = isAuthorized(req);
  const force = auth && new URL(req.url).searchParams.get("force") === "1";
  const info = await getRefreshInfo();
  const stamp = await getDataset<unknown>("dashboard");
  if (!force && info?.ok && stamp && Date.now() - stamp.updatedAt.getTime() < 4 * 60 * 1000) {
    return Response.json({ ok: true, skipped: true, reason: "refreshed < 4 min ago", info });
  }
  try {
    const d = await refreshDashboard();
    const fresh = (await getRefreshInfo()) as RefreshInfo | null;
    return Response.json({ ok: true, generatedAt: d.generatedAt, alerts: d.alerts.filter((a) => a.active).length, info: fresh });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
