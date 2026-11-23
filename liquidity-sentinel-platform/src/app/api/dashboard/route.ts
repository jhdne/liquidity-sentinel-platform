import { getDashboard } from "@/lib/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  const { data, error } = await getDashboard();
  if (!data) return Response.json({ ok: false, error }, { status: 503 });
  return Response.json(data, { headers: { "cache-control": "no-store" } });
}
