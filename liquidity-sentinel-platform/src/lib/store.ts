import { pool } from "@/db";

const g = globalThis as typeof globalThis & { __lsSchema?: Promise<void> };

/** Self-bootstrapping schema so a fresh deployment works without a manual migration step. */
export function ensureSchema(): Promise<void> {
  if (!g.__lsSchema) {
    g.__lsSchema = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS datasets (
          key text PRIMARY KEY,
          data jsonb NOT NULL,
          updated_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS alerts (
          id serial PRIMARY KEY,
          dedupe_key text NOT NULL UNIQUE,
          level text NOT NULL,
          layer text NOT NULL,
          title text NOT NULL,
          detail text NOT NULL,
          active boolean NOT NULL DEFAULT true,
          created_at timestamptz NOT NULL DEFAULT now(),
          last_seen_at timestamptz NOT NULL DEFAULT now()
        );
      `);
    })().catch((e) => {
      g.__lsSchema = undefined;
      throw e;
    });
  }
  return g.__lsSchema;
}

export async function getDataset<T>(
  key: string,
): Promise<{ data: T; updatedAt: Date } | null> {
  await ensureSchema();
  const r = await pool.query(
    "SELECT data, updated_at FROM datasets WHERE key = $1",
    [key],
  );
  if (!r.rows[0]) return null;
  return { data: r.rows[0].data as T, updatedAt: r.rows[0].updated_at as Date };
}

export async function setDataset(key: string, data: unknown): Promise<void> {
  await ensureSchema();
  await pool.query(
    `INSERT INTO datasets (key, data, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
    [key, JSON.stringify(data)],
  );
}

export interface AlertRow {
  id: number;
  level: string;
  layer: string;
  title: string;
  detail: string;
  active: boolean;
  createdAt: string;
  lastSeenAt: string;
}

export interface AlertInput {
  dedupeKey: string;
  level: "critical" | "warning" | "opportunity" | "info";
  layer: "macro" | "market" | "sector" | "project" | "policy";
  title: string;
  detail: string;
}

export async function syncAlerts(current: AlertInput[]): Promise<AlertRow[]> {
  await ensureSchema();
  await pool.query("UPDATE alerts SET active = false");
  for (const a of current) {
    await pool.query(
      `INSERT INTO alerts (dedupe_key, level, layer, title, detail, active)
       VALUES ($1,$2,$3,$4,$5,true)
       ON CONFLICT (dedupe_key) DO UPDATE
       SET active = true, last_seen_at = now(), detail = EXCLUDED.detail, title = EXCLUDED.title`,
      [a.dedupeKey, a.level, a.layer, a.title, a.detail],
    );
  }
  const r = await pool.query(
    `SELECT id, level, layer, title, detail, active, created_at, last_seen_at
     FROM alerts ORDER BY active DESC, last_seen_at DESC LIMIT 60`,
  );
  return r.rows.map((x) => ({
    id: x.id,
    level: x.level,
    layer: x.layer,
    title: x.title,
    detail: x.detail,
    active: x.active,
    createdAt: new Date(x.created_at).toISOString(),
    lastSeenAt: new Date(x.last_seen_at).toISOString(),
  }));
}
