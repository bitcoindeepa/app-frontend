import { describe, expect, it } from "vitest";
import type { CaptureResult } from "posthog-js";
import { scrubEvent } from "./posthog";

const APP = "https://app.bitcoindeepa.com";
const LAUNCH = `${APP}/dashboard#tgWebAppData=user%3D%257B%2522id%2522%253A42%257D`;

function event(
  properties: CaptureResult["properties"],
  extra: Partial<CaptureResult> = {}
): CaptureResult {
  return { uuid: "u", event: "$pageview", properties, ...extra };
}

describe("scrubEvent", () => {
  it("cleans every URL property, including person properties", () => {
    const e = scrubEvent(
      event(
        {
          $current_url: LAUNCH,
          $pathname: "/dashboard/send/abc",
          $referrer: `${APP}/dashboard/buy?buy_order=1`,
          $session_entry_url: `${APP}/payment/success?order_id=7`,
          $prev_pageview_pathname: "/dashboard/sell/xyz",
          $host: "app.bitcoindeepa.com",
        },
        { $set_once: { $initial_current_url: LAUNCH, $initial_pathname: "/dashboard/send/abc" } }
      )
    )!;
    expect(e.properties).toMatchObject({
      $current_url: `${APP}/dashboard`,
      $pathname: "/dashboard/send/:id",
      $referrer: `${APP}/dashboard/buy`,
      $session_entry_url: `${APP}/payment/success`,
      $prev_pageview_pathname: "/dashboard/sell/:id",
      $host: "app.bitcoindeepa.com",
    });
    expect(e.$set_once).toEqual({
      $initial_current_url: `${APP}/dashboard`,
      $initial_pathname: "/dashboard/send/:id",
    });
  });

  it("cleans hrefs in the clicked element chain and drops element text", () => {
    const e = scrubEvent(
      event({
        $elements_chain:
          'a:attr__href="/dashboard/send/abc?x=1"href="/dashboard/send/abc?x=1"nth-child="1"',
        $el_text: "Rs 25,000.00",
      })
    )!;
    expect(e.properties.$elements_chain).toBe(
      'a:attr__href="/dashboard/send/:id"href="/dashboard/send/:id"nth-child="1"'
    );
    expect(e.properties).not.toHaveProperty("$el_text");
  });
});
