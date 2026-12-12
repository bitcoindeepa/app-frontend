"use client";

import { useCallback, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type { ActiveElement, ChartData, ChartOptions, Plugin } from "chart.js";
import { cn } from "cn";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { Segmented } from "@/components/ui/segmented";
import { fmtLkrCurrency, fmtPriceCompact, maskDigits } from "@/lib/formatters";
import { useTheme } from "@/app/context/theme";
import type { DcaTransaction } from "@/hooks/query/useTransactionHistory";

// chart.js (~115 KB) lives in its own chunk, loaded after the page is interactive.
const Line = dynamic(() => import("./PortfolioLine"), {
  ssr: false,
  loading: () => <span className="skeleton block h-full w-full rounded-lg" />,
});

const RANGES = [
  { value: "3M", label: "3M" },
  { value: "1Y", label: "1Y" },
  { value: "All", label: "All" },
] as const;
type Range = (typeof RANGES)[number]["value"];
const RANGE_MONTHS: Record<Exclude<Range, "All">, number> = { "3M": 3, "1Y": 12 };

const INVESTED_COLOR = "#f8931a";

export interface ChartPoint {
  /** Epoch ms: the x position on the time axis. */
  t: number;
  /** The last point is "now", valued at the current price; the rest are buys. */
  isNow: boolean;
  invested: number;
  /** What the sats held at `t` were worth at that time's price. */
  portfolio: number;
}

/**
 * One point per successful buy, valued at that buy's price (the only price we have for that
 * day), then a final point for today at the current price, so the line ends at the value the
 * cards above show.
 */
export function buildPoints(
  transactions: DcaTransaction[],
  currentBtcPrice: number,
  now = Date.now()
): ChartPoint[] {
  let cumulativeSats = 0;
  let cumulativeInvested = 0;

  // Only purchases that actually bought BTC; failed/pending/cancelled
  // attempts have no price and would drop the line to 0.
  const purchases = transactions.filter(
    (tx) => tx.status.toUpperCase() === "SUCCESS" && tx.satoshis_purchased > 0
  );

  const points: ChartPoint[] = purchases.map((tx) => {
    cumulativeSats += tx.satoshis_purchased;
    // Same basis as the "You invested" card: excluding fees
    cumulativeInvested += tx.net_amount || tx.gross_amount;
    return {
      t: new Date(tx.created_at).getTime(),
      isNow: false,
      invested: cumulativeInvested,
      portfolio: (cumulativeSats / 1e8) * (tx.btc_price_at_purchase || currentBtcPrice),
    };
  });

  if (points.length > 0 && currentBtcPrice > 0) {
    points.push({
      t: Math.max(now, points[points.length - 1].t),
      isNow: true,
      invested: cumulativeInvested,
      portfolio: (cumulativeSats / 1e8) * currentBtcPrice,
    });
  }
  return points;
}

/**
 * The first point a range starts at; null when the whole history fits in it, or when fewer than
 * two points fall inside it (no buy in the window), so the chart shows everything instead.
 */
export function rangeStart(points: ChartPoint[], range: Range): number | null {
  if (range === "All" || points.length === 0) return null;
  const cutoff = new Date(points[points.length - 1].t);
  cutoff.setMonth(cutoff.getMonth() - RANGE_MONTHS[range]);
  const first = points.findIndex((p) => p.t >= cutoff.getTime());
  return first > 0 && first < points.length - 1 ? first : null;
}

/** Axis labels without the noise: 0, 250K, 1M, 1.5M. */
export function fmtAxisAmount(value: number): string {
  if (value === 0) return "0";
  return fmtPriceCompact(value).replace(/\.0(?=[KM])/, "");
}

/** A y scale of 2 to 4 round steps above 0 that just clears the highest point. */
export function niceScale(maxValue: number): { max: number; step: number } {
  const target = Math.max(maxValue, 1) * 1.04;
  const magnitude = 10 ** Math.floor(Math.log10(target / 4));
  let best = { max: Infinity, step: 0 };
  for (const m of [1, 2, 2.5, 5, 10, 20]) {
    const step = m * magnitude;
    const steps = Math.max(2, Math.ceil(target / step));
    if (steps <= 4 && steps * step < best.max) best = { max: steps * step, step };
  }
  return best;
}

const fmtDay = (t: number, withYear = false) =>
  new Date(t).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  });

/** A faint vertical line through the point being read. */
const crosshair: Plugin<"line"> = {
  id: "crosshair",
  afterDatasetsDraw(chart) {
    const active = chart.getActiveElements()[0];
    if (!active) return;
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.strokeStyle = chart.options.scales?.y?.grid?.color as string;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(active.element.x, chartArea.top);
    ctx.lineTo(active.element.x, chartArea.bottom);
    ctx.stroke();
    ctx.restore();
  },
};
const PLUGINS = [crosshair];

export interface PortfolioChartProps {
  transactions: DcaTransaction[];
  currentBtcPrice: number;
  /** False when the member hides their balance: amounts show as ****. */
  visible: boolean;
}

export function PortfolioChart({ transactions, currentBtcPrice, visible }: PortfolioChartProps) {
  const { isDark } = useTheme();
  const [range, setRange] = useState<Range>("All");
  const [active, setActive] = useState<number | null>(null);

  const points = useMemo(
    () => buildPoints(transactions, currentBtcPrice),
    [transactions, currentBtcPrice]
  );
  const startIndex = useMemo(() => rangeStart(points, range), [points, range]);
  const shown = useMemo(
    () => (startIndex === null ? points : points.slice(startIndex)),
    [points, startIndex]
  );
  // Ranges only help once there's more history than the shortest one.
  const showRanges = rangeStart(points, "3M") !== null;

  const last = points[points.length - 1];
  const isUp = !last || last.portfolio >= last.invested;
  const colors = useMemo(
    () => ({
      pl: isUp ? (isDark ? "#3dbe7a" : "#1e7b4f") : isDark ? "#f45a5a" : "#d63b3b",
      grid: isDark ? "#2a323d" : "#e2e8f0",
      tick: isDark ? "#94a3b8" : "#64748b",
    }),
    [isUp, isDark]
  );

  // Memoized so PortfolioLine only updates the chart when the data or theme actually change,
  // not while the member scrubs. Points are {x: time, y}, so buys are spaced by date.
  const data = useMemo<ChartData<"line">>(
    () => ({
      datasets: [
        {
          label: "Value",
          data: shown.map((p) => ({ x: p.t, y: p.portfolio })),
          borderColor: colors.pl,
          backgroundColor: (ctx) => {
            const area = ctx.chart.chartArea;
            if (!area) return "transparent";
            const g = ctx.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
            g.addColorStop(0, `${colors.pl}40`);
            g.addColorStop(1, `${colors.pl}00`);
            return g;
          },
          fill: true,
          cubicInterpolationMode: "monotone",
          pointRadius: (ctx) => (ctx.dataIndex === shown.length - 1 ? 4 : 0),
          pointHoverRadius: 5,
          pointBackgroundColor: colors.pl,
          pointBorderColor: isDark ? "#1b2027" : "#fffffe",
          pointBorderWidth: 2,
          pointHoverBorderWidth: 2,
          borderWidth: 2.4,
          // Don't cut the end dot at the chart's edge.
          clip: 8,
        },
        {
          label: "Invested",
          data: shown.map((p) => ({ x: p.t, y: p.invested })),
          borderColor: INVESTED_COLOR,
          backgroundColor: "transparent",
          // Money goes in at each buy and stays flat until the next one.
          stepped: "after",
          fill: false,
          pointRadius: 0,
          pointHoverRadius: 4,
          pointHoverBackgroundColor: INVESTED_COLOR,
          pointHoverBorderColor: isDark ? "#1b2027" : "#fffffe",
          pointHoverBorderWidth: 2,
          borderWidth: 1.6,
        },
      ],
    }),
    [shown, colors, isDark]
  );

  const onHover = useCallback((_: unknown, elements: ActiveElement[]) => {
    setActive(elements[0]?.index ?? null);
  }, []);

  const yScale = useMemo(
    () => niceScale(Math.max(...shown.map((p) => Math.max(p.portfolio, p.invested)))),
    [shown]
  );

  const options = useMemo<ChartOptions<"line">>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 700, easing: "easeOutQuart" },
      // touchend lets go of the point when the finger lifts.
      events: ["mousemove", "mouseout", "touchstart", "touchmove", "touchend"],
      onHover: (event, elements) =>
        onHover(event, event.native?.type === "touchend" ? [] : elements),
      interaction: { mode: "index", intersect: false, axis: "x" },
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
      layout: { padding: { top: 6, right: 6, left: 2 } },
      scales: {
        x: {
          type: "linear",
          min: shown[0]?.t,
          max: shown[shown.length - 1]?.t,
          grid: { display: false },
          border: { display: false },
          // Two dates: where the line starts, and today.
          afterBuildTicks: (scale) => {
            scale.ticks = [{ value: scale.min }, { value: scale.max }];
          },
          ticks: {
            color: colors.tick,
            font: { size: 11, weight: 600 },
            align: "inner",
            maxRotation: 0,
            callback: (value) => {
              const t = Number(value);
              if (last?.isNow && t === last.t) return "Today";
              // The year once the line starts in an earlier one.
              return fmtDay(t, new Date(t).getFullYear() !== new Date(last?.t ?? t).getFullYear());
            },
          },
        },
        y: {
          position: "right",
          min: 0,
          max: yScale.max,
          grid: { color: colors.grid, drawTicks: false },
          border: { display: false, dash: [3, 4] },
          ticks: {
            display: visible,
            color: colors.tick,
            font: { size: 11, weight: 600 },
            padding: 6,
            stepSize: yScale.step,
            callback: (value) => fmtAxisAmount(Number(value)),
          },
        },
      },
    }),
    [colors, shown, last, yScale, visible, onHover]
  );

  // The readout above the chart: the point being touched, or today.
  const point = (active !== null ? shown[active] : undefined) ?? last;
  const gain = point ? point.portfolio - point.invested : 0;
  const gainPct = point && point.invested > 0 ? (gain / point.invested) * 100 : 0;
  const money = (value: number) => maskDigits(fmtLkrCurrency(value), visible);

  return (
    <Section title="Reward portfolio performance">
      <Card className="p-4">
        {points.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center gap-1 text-center">
            <p className="font-bold">No rewards yet</p>
            <p className="text-ink3 text-[14px]">Your chart starts with your first reward.</p>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3" aria-live="polite">
              <div className="min-w-0">
                <Key color={colors.pl} label="Value" />
                <p className="font-display mt-0.5 text-[20px] leading-6 font-bold tabular-nums">
                  {money(point.portfolio)}
                </p>
                <p
                  className={cn(
                    "mt-0.5 text-[13px] font-bold tabular-nums",
                    gain >= 0 ? "text-success" : "text-loss"
                  )}
                >
                  {maskDigits(
                    `${gain >= 0 ? "+" : "−"}${fmtLkrCurrency(Math.abs(gain))} (${gainPct >= 0 ? "+" : "−"}${Math.abs(gainPct).toFixed(2)}%)`,
                    visible
                  )}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <Key color={INVESTED_COLOR} label="Invested" className="justify-end" />
                <p className="mt-0.5 text-[15px] leading-6 font-bold tabular-nums">
                  {money(point.invested)}
                </p>
                <p className="text-ink3 mt-0.5 text-[13px] font-semibold">
                  {point.isNow ? "Today" : fmtDay(point.t, true)}
                </p>
              </div>
            </div>
            <div className="mt-3 h-44" onMouseLeave={() => setActive(null)}>
              <Line data={data} options={options} plugins={PLUGINS} />
            </div>
            {showRanges && (
              <Segmented
                label="Chart range"
                options={RANGES}
                value={range}
                onChange={(next) => {
                  setActive(null);
                  setRange(next);
                }}
                className="mx-auto mt-3 w-[168px]"
              />
            )}
          </>
        )}
      </Card>
    </Section>
  );
}

function Key({ color, label, className }: { color: string; label: string; className?: string }) {
  return (
    <span
      className={cn("text-ink3 flex items-center gap-1.5 text-[12px] font-semibold", className)}
    >
      <i className="inline-block h-[3px] w-3 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}
