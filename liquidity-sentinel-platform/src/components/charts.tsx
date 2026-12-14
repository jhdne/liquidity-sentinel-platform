"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { EChartsOption } from "echarts";
import type { Pt } from "@/lib/types";

export const C = {
  bg: "#0b0e13",
  panel: "#0f131a",
  line: "#1c232e",
  text: "#c9d1dc",
  dim: "#7d8794",
  cyan: "#38bdf8",
  green: "#34d399",
  red: "#f87171",
  amber: "#fbbf24",
  violet: "#a78bfa",
  pink: "#f472b6",
  orange: "#fb923c",
  teal: "#2dd4bf",
};

/* ------------------------------ ECharts ------------------------------ */
export function EChart({ option, height = 300 }: { option: EChartsOption; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<import("echarts/core").ECharts | null>(null);
  const optRef = useRef(option);
  optRef.current = option;

  useEffect(() => {
    let disposed = false;
    let ro: ResizeObserver | undefined;
    (async () => {
      const echarts = await import("echarts/core");
      const { LineChart, BarChart, ScatterChart, EffectScatterChart } = await import("echarts/charts");
      const {
        GridComponent,
        TooltipComponent,
        LegendComponent,
        DataZoomComponent,
        MarkPointComponent,
        MarkLineComponent,
        MarkAreaComponent,
      } = await import("echarts/components");
      const { CanvasRenderer } = await import("echarts/renderers");
      echarts.use([
        LineChart,
        BarChart,
        ScatterChart,
        EffectScatterChart,
        GridComponent,
        TooltipComponent,
        LegendComponent,
        DataZoomComponent,
        MarkPointComponent,
        MarkLineComponent,
        MarkAreaComponent,
        CanvasRenderer,
      ]);
      if (disposed || !ref.current) return;
      chart.current = echarts.init(ref.current);
      chart.current.setOption(optRef.current);
      ro = new ResizeObserver(() => chart.current?.resize());
      ro.observe(ref.current);
    })();
    return () => {
      disposed = true;
      ro?.disconnect();
      chart.current?.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption(option, true);
  }, [option]);

  return <div ref={ref} style={{ height, width: "100%" }} />;
}

export interface LineSpec {
  name: string;
  data: Pt[];
  color: string;
  type?: "line" | "bar";
  area?: boolean;
  axis?: 0 | 1;
  hidden?: boolean;
  step?: boolean;
  width?: number;
  digits?: number;
}
export interface Mark {
  ts: number;
  label: string;
  color: string;
}

const fmtNum = (v: number, d = 2) =>
  Math.abs(v) >= 1e4 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v.toFixed(d);

export function timeOption(
  specs: LineSpec[],
  o: { from: number; marks?: Mark[]; axisNames?: [string, string?]; zero?: boolean; height?: number; legendTop?: boolean } = { from: 0 },
): EChartsOption {
  const sliced = specs.map((s) => ({ ...s, data: o.from ? s.data.filter((p) => p[0] >= o.from) : s.data }));
  const two = sliced.some((s) => s.axis === 1);
  const asOf = (d: Pt[], ts: number) => {
    let r: number | null = null;
    for (const p of d) {
      if (p[0] <= ts) r = p[1];
      else break;
    }
    return r;
  };
  const first = sliced[0];
  const markData =
    o.marks && first
      ? o.marks
          .filter((m) => m.ts >= (o.from || 0))
          .map((m) => ({ coord: [m.ts, asOf(first.data, m.ts) ?? 0], name: m.label, itemStyle: { color: m.color } }))
      : [];
  return {
    animation: false,
    backgroundColor: "transparent",
    textStyle: { fontFamily: "inherit" },
    grid: { left: 8, right: two ? 8 : 12, top: 38, bottom: 34, containLabel: true },
    legend: {
      top: 4,
      left: 0,
      textStyle: { color: C.dim, fontSize: 11 },
      icon: "roundRect",
      itemWidth: 10,
      itemHeight: 4,
      inactiveColor: "#3a4350",
      selected: Object.fromEntries(sliced.map((s) => [s.name, !s.hidden])),
    },
    tooltip: {
      trigger: "axis",
      backgroundColor: "#0b0e13ee",
      borderColor: C.line,
      textStyle: { color: C.text, fontSize: 12 },
      axisPointer: { type: "cross", lineStyle: { color: "#3a4350" }, crossStyle: { color: "#3a4350" }, label: { backgroundColor: "#1c232e" } },
      valueFormatter: (v) => (typeof v === "number" ? fmtNum(v) : String(v)),
    },
    dataZoom: [{ type: "inside", throttle: 30 }],
    xAxis: {
      type: "time",
      axisLine: { lineStyle: { color: C.line } },
      axisLabel: { color: C.dim, fontSize: 11 },
      splitLine: { show: false },
    },
    yAxis: [
      {
        type: "value",
        scale: true,
        name: o.axisNames?.[0],
        nameTextStyle: { color: C.dim, fontSize: 10, align: "left" },
        axisLabel: { color: C.dim, fontSize: 11 },
        splitLine: { lineStyle: { color: "#141a23" } },
      },
      ...(two
        ? [
            {
              type: "value" as const,
              scale: true,
              name: o.axisNames?.[1],
              nameTextStyle: { color: C.dim, fontSize: 10, align: "right" as const },
              axisLabel: { color: C.dim, fontSize: 11 },
              splitLine: { show: false },
            },
          ]
        : []),
    ],
    series: sliced.map((s, i) => ({
      name: s.name,
      type: s.type ?? "line",
      yAxisIndex: s.axis ?? 0,
      data: s.data,
      showSymbol: false,
      step: s.step ? ("end" as const) : undefined,
      sampling: "lttb" as const,
      lineStyle: { width: s.width ?? 1.6, color: s.color },
      itemStyle: { color: s.color },
      areaStyle: s.area ? { color: s.color, opacity: 0.1 } : undefined,
      markLine:
        i === 0 && o.zero
          ? { silent: true, symbol: "none", lineStyle: { color: "#4b5563", type: "dashed" as const }, data: [{ yAxis: 0 }], label: { show: false } }
          : undefined,
      markPoint:
        i === 0 && markData.length
          ? {
              symbol: "pin",
              symbolSize: 22,
              label: { show: false },
              data: markData,
              tooltip: { formatter: (p: { name?: string }) => p.name ?? "" },
            }
          : undefined,
    })),
  } as EChartsOption;
}

/* ------------------------- Lightweight Charts ------------------------- */
export interface PriceSpec {
  name: string;
  data: Pt[];
  color: string;
}
export function PriceChart({
  specs,
  from,
  marks,
  height = 320,
  logScale,
}: {
  specs: PriceSpec[];
  from: number;
  marks?: Mark[];
  height?: number;
  logScale?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    let chart: import("lightweight-charts").IChartApi | null = null;
    let ro: ResizeObserver | undefined;
    let dead = false;
    (async () => {
      const lc = await import("lightweight-charts");
      if (dead || !ref.current) return;
      chart = lc.createChart(ref.current, {
        height,
        layout: { background: { type: lc.ColorType.Solid, color: "transparent" }, textColor: C.dim, fontSize: 11 },
        grid: { vertLines: { visible: false }, horzLines: { color: "#141a23" } },
        rightPriceScale: { borderColor: C.line, mode: logScale ? lc.PriceScaleMode.Logarithmic : lc.PriceScaleMode.Normal },
        timeScale: { borderColor: C.line },
        crosshair: { mode: lc.CrosshairMode.Normal },
        autoSize: true,
      });
      specs.forEach((s, idx) => {
        const data = s.data
          .filter((p) => p[0] >= from)
          .map((p) => ({ time: Math.floor(p[0] / 1000) as import("lightweight-charts").UTCTimestamp, value: p[1] }));
        const series = chart!.addSeries(lc.LineSeries, { color: s.color, lineWidth: 2, title: s.name, priceLineVisible: idx === 0, lastValueVisible: true });
        series.setData(data);
        if (idx === 0 && marks && data.length) {
          const mk = marks
            .filter((m) => m.ts >= from)
            .map((m) => {
              const t = data.find((d) => d.time * 1000 >= m.ts);
              return t
                ? {
                    time: t.time,
                    position: m.color === C.red ? ("aboveBar" as const) : ("belowBar" as const),
                    color: m.color,
                    shape: m.color === C.red ? ("arrowDown" as const) : ("arrowUp" as const),
                    text: m.color === C.red ? "抽离" : "注入",
                  }
                : null;
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
          lc.createSeriesMarkers(series, mk);
        }
      });
      chart.timeScale().fitContent();
      ro = new ResizeObserver(() => chart?.timeScale().fitContent());
    })();
    return () => {
      dead = true;
      ro?.disconnect();
      chart?.remove();
    };
  }, [specs, from, marks, height, logScale]);
  return <div ref={ref} style={{ height, width: "100%" }} />;
}

/* ------------------------------ Chart card ------------------------------ */
export const RANGES: { label: string; days: number }[] = [
  { label: "1M", days: 30 },
  { label: "3M", days: 90 },
  { label: "6M", days: 182 },
  { label: "1Y", days: 365 },
  { label: "3Y", days: 1095 },
  { label: "全部", days: 0 },
];

export function ChartCard({
  title,
  subtitle,
  how,
  impact,
  defaultRange = 365,
  ranges = true,
  children,
  right,
  className = "",
}: {
  title: string;
  subtitle?: string;
  how: string;
  impact: string;
  defaultRange?: number;
  ranges?: boolean;
  children: (from: number) => ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  const [days, setDays] = useState(defaultRange);
  const [open, setOpen] = useState(false);
  const from = useMemo(() => (days ? Date.now() - days * 86400000 : 0), [days]);
  return (
    <section className={`panel ${className}`}>
      <header className="flex flex-wrap items-start justify-between gap-2 px-4 pt-3">
        <div className="min-w-0">
          <h3 className="text-[13px] font-semibold tracking-wide text-slate-100">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[11px] text-slate-500">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2">
          {right}
          {ranges && (
            <div className="flex overflow-hidden rounded-md border border-[#1c232e]">
              {RANGES.map((r) => (
                <button
                  key={r.label}
                  onClick={() => setDays(r.days)}
                  className={`px-2 py-0.5 text-[11px] transition ${days === r.days ? "bg-sky-500/15 text-sky-300" : "text-slate-500 hover:text-slate-300"}`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>
      <div className="px-2 pt-1">{children(from)}</div>
      <footer className="border-t border-[#161c25] px-4 py-2">
        <button onClick={() => setOpen(!open)} className="text-[11px] text-sky-400/80 hover:text-sky-300">
          {open ? "▾" : "▸"} 使用方法 · 市场影响解读
        </button>
        {open && (
          <div className="mt-2 grid gap-2 text-[12px] leading-relaxed text-slate-400 md:grid-cols-2">
            <p>
              <b className="text-slate-300">使用方法：</b>
              {how}
            </p>
            <p>
              <b className="text-slate-300">对市场的影响：</b>
              {impact}
            </p>
          </div>
        )}
      </footer>
    </section>
  );
}
