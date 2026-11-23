import {
  boolean,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/** Key/value store for raw source snapshots + the computed dashboard payload. */
export const datasets = pgTable("datasets", {
  key: text("key").primaryKey(),
  data: jsonb("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Persistent alert log (de-duplicated by dedupe_key). */
export const alerts = pgTable("alerts", {
  id: serial("id").primaryKey(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  level: text("level").notNull(), // critical | warning | opportunity | info
  layer: text("layer").notNull(), // macro | market | sector | project | policy
  title: text("title").notNull(),
  detail: text("detail").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
