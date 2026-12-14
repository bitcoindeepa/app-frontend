import { describe, expect, it } from "vitest";
import { cleanPath, cleanUrl, isCleanUrl } from "./urls";

const APP = "https://app.bitcoindeepa.com";

describe("cleanUrl", () => {
  it("drops the Mini App launch hash (Telegram id, name, login hash)", () => {
    const launch = `${APP}/dashboard#tgWebAppData=user%3D%257B%2522id%2522%253A42%257D%26hash%3Dabc&tgWebAppVersion=8.0`;
    expect(cleanUrl(launch)).toBe(`${APP}/dashboard`);
  });

  it("replaces send and sell ids", () => {
    expect(cleanUrl(`${APP}/dashboard/send/9f1c2e`)).toBe(`${APP}/dashboard/send/:id`);
    expect(cleanUrl(`${APP}/dashboard/sell/abc123/receipt`)).toBe(
      `${APP}/dashboard/sell/:id/receipt`
    );
    expect(cleanPath("/dashboard/send/")).toBe("/dashboard/send/");
  });

  it("replaces id-like segments anywhere", () => {
    expect(cleanPath("/x/3f2504e0-4f89-11d3-9a0c-0305e82c3301")).toBe("/x/:id");
    expect(cleanPath("/x/650f1c2e9b1d4a0012345678")).toBe("/x/:id");
    expect(cleanPath("/x/1234567")).toBe("/x/:id");
    expect(cleanPath("/dashboard/news")).toBe("/dashboard/news");
  });

  it("keeps campaign params and drops everything else", () => {
    expect(
      cleanUrl(
        `${APP}/dashboard/buy?buy_order=ord_1&utm_source=fb&ref=alice&fbclid=xyz&username=bob`
      )
    ).toBe(`${APP}/dashboard/buy?utm_source=fb&fbclid=xyz`);
    expect(cleanUrl(`${APP}/payment/success?order_id=77&sig=s`)).toBe(`${APP}/payment/success`);
    expect(cleanUrl(`${APP}/?login_error=denied&return_to=%2Fdashboard`)).toBe(`${APP}/`);
  });

  it("cleans paths, and leaves non-URLs alone", () => {
    expect(cleanUrl("/dashboard/send/abc?x=1#h")).toBe("/dashboard/send/:id");
    expect(cleanUrl("$direct")).toBe("$direct");
    expect(cleanUrl("")).toBe("");
  });
});

describe("isCleanUrl", () => {
  it("is true only when there is nothing to clean", () => {
    expect(isCleanUrl(`${APP}/dashboard`)).toBe(true);
    expect(isCleanUrl(`${APP}/dashboard?utm_campaign=x`)).toBe(true);
    expect(isCleanUrl(`${APP}/dashboard#tgWebAppData=x`)).toBe(false);
    expect(isCleanUrl(`${APP}/dashboard/send/abc`)).toBe(false);
    expect(isCleanUrl(`${APP}/dashboard/buy?buy_order=1`)).toBe(false);
  });
});
