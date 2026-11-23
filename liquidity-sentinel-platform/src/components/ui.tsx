"use client";

import type { ReactNode } from "react";
import type { Metric } from "@/lib/types";

export const toneText = (t: string) => (t === "pos" ? "text-emerald-400" : t === "neg" ? "text-rose-400" : "text-slate-400");

export function Spark({ data, tone }: { data?: number[]; tone: string }) {
  if (!data || data.length < 3) return <div className="h-7" />;
  const mn = Math.min(...data);
  const mx = Math.max(...data);
  const w = 96;
  const h = 28;
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - mn) / (mx - mn || 1)) * (h - 4)).toFixed(1)}`).join(" ");
  const color = tone === "pos" ? "#34d399" : tone === "neg" ? "#f87171" : "#7d8794";
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

export function MetricCard({ m }: { m: Metric }) {
  return (
    <div className="panel p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[11px] text-slate-500" title={m.name}>
            {m.name}
            {m.stale && <span className="ml-1 rounded bg-amber-500/15 px-1 text-[9px] text-amber-400">缓存</span>}
          </div>
          <div className={`num mt-1 text-[17px] font-semibold leading-tight ${m.value.length > 22 ? "text-[13px]" : ""} text-slate-100`}>{m.value}</div>
        </div>
        <Spark data={m.spark} tone={m.tone} />
      </div>
      {m.delta && <div className={`num mt-1 text-[11px] ${toneText(m.tone)}`}>{m.delta}</div>}
      <details className="group mt-2">
        <summary className="cursor-pointer list-none text-[11px] text-sky-400/70 hover:text-sky-300">
          <span className="group-open:hidden">▸ 解读</span>
          <span className="hidden group-open:inline">▾ 收起</span>
        </summary>
        <div className="mt-1.5 space-y-1.5 text-[11.5px] leading-relaxed text-slate-400">
          <p>
            <b className="text-slate-300">使用方法：</b>
            {m.how}
          </p>
          <p>
            <b className="text-slate-300">市场影响：</b>
            {m.impact}
          </p>
          <p className="text-[10.5px] text-slate-600">
            来源：{m.source}
            {m.asOf ? ` · 截至 ${m.asOf}` : ""}
          </p>
        </div>
      </details>
    </div>
  );
}

export function MetricGrid({ items }: { items: Metric[] }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {items.map((m) => (
        <MetricCard key={m.id} m={m} />
      ))}
    </div>
  );
}

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-3 mt-1 flex items-baseline gap-3">
      <h2 className="text-sm font-semibold tracking-wider text-slate-200">{children}</h2>
      {hint && <span className="text-[11px] text-slate-600">{hint}</span>}
    </div>
  );
}

export function Pill({ children, tone = "neu" }: { children: ReactNode; tone?: "pos" | "neg" | "neu" | "warn" | "info" }) {
  const cls =
    tone === "pos"
      ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/20"
      : tone === "neg"
        ? "bg-rose-500/10 text-rose-300 border-rose-500/20"
        : tone === "warn"
          ? "bg-amber-500/10 text-amber-300 border-amber-500/20"
          : tone === "info"
            ? "bg-sky-500/10 text-sky-300 border-sky-500/20"
            : "bg-slate-500/10 text-slate-400 border-slate-500/20";
  return <span className={`inline-block rounded border px-1.5 py-px text-[10.5px] leading-4 ${cls}`}>{children}</span>;
}

export const fmtUsd = (v: number | null | undefined, d = 1) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  const s = v < 0 ? "-" : "";
  if (a >= 1e12) return `${s}$${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(d)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(d)}M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(0)}K`;
  return `${s}$${a.toFixed(0)}`;
};
export const fmtPct = (v: number | null | undefined, d = 1) =>
  v === null || v === undefined || !Number.isFinite(v) ? "–" : `${v >= 0 ? "+" : ""}${v.toFixed(d)}%`;
export const pctCls = (v: number | null | undefined) =>
  v === null || v === undefined ? "text-slate-500" : v > 0 ? "text-emerald-400" : v < 0 ? "text-rose-400" : "text-slate-400";
