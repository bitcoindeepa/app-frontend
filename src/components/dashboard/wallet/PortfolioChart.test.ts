import { describe, expect, it } from "vitest";
import { buildPoints, fmtAxisAmount, niceScale, rangeStart } from "./PortfolioChart";
import type { DcaTransaction } from "@/hooks/query/useTransactionHistory";

const buy = (
  created_at: string,
  satoshis_purchased: number,
  btc_price_at_purchase: number,
  net_amount: number,
  status = "SUCCESS"
): DcaTransaction => ({
  id: created_at,
  created_at,
  satoshis_purchased,
  btc_price_at_purchase,
  package_amount: net_amount,
  gross_amount: net_amount + 100,
  net_amount,
  kind: "RECURRING",
  status,
});

describe("buildPoints", () => {
  const now = new Date("2026-12-09T10:00:00+05:30").getTime();

  it("values each buy at its own price and ends today at the current price", () => {
    const points = buildPoints(
      [
        buy("2026-12-01T09:00:00+05:30", 50_000, 20_000_000, 10_000),
        buy("2026-12-02T09:00:00+05:30", 0, 0, 5_000, "FAILED"),
        buy("2026-12-03T09:00:00+05:30", 100_000, 18_000_000, 18_000),
      ],
      16_000_000,
      now
    );

    expect(points).toEqual([
      expect.objectContaining({ isNow: false, invested: 10_000, portfolio: 10_000 }),
      expect.objectContaining({ isNow: false, invested: 28_000, portfolio: 27_000 }),
      { t: now, isNow: true, invested: 28_000, portfolio: 24_000 },
    ]);
  });

  it("has no points before the first buy", () => {
    expect(buildPoints([], 16_000_000, now)).toEqual([]);
  });
});

describe("niceScale", () => {
  it("picks 2 to 4 round steps just above the highest point", () => {
    expect(niceScale(949_000)).toEqual({ max: 1_000_000, step: 250_000 });
    expect(niceScale(1_430_000)).toEqual({ max: 1_500_000, step: 500_000 });
    expect(niceScale(12_000)).toEqual({ max: 15_000, step: 5_000 });
  });
});

describe("fmtAxisAmount", () => {
  it("drops the decimals the axis doesn't need", () => {
    expect(fmtAxisAmount(0)).toBe("0");
    expect(fmtAxisAmount(250_000)).toBe("250K");
    expect(fmtAxisAmount(1_000_000)).toBe("1M");
    expect(fmtAxisAmount(1_500_000)).toBe("1.5M");
  });
});

describe("rangeStart", () => {
  const now = new Date("2026-12-09T10:00:00+05:30").getTime();

  it("starts 3M at the first buy inside it", () => {
    const points = buildPoints(
      [
        buy("2026-06-01T09:00:00+05:30", 1_000, 18_000_000, 1_000),
        buy("2026-10-01T09:00:00+05:30", 1_000, 18_000_000, 1_000),
        buy("2026-11-01T09:00:00+05:30", 1_000, 18_000_000, 1_000),
      ],
      16_000_000,
      now
    );
    expect(rangeStart(points, "3M")).toBe(1);
    expect(rangeStart(points, "All")).toBeNull();
  });

  it("shows everything when no buy falls inside the range", () => {
    const points = buildPoints(
      [
        buy("2026-01-01T09:00:00+05:30", 1_000, 18_000_000, 1_000),
        buy("2026-05-01T09:00:00+05:30", 1_000, 18_000_000, 1_000),
      ],
      16_000_000,
      now
    );
    expect(rangeStart(points, "3M")).toBeNull();
  });
});
