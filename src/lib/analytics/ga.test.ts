// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ID = "G-VX3KGZGMYL";

/** What the page queued for gtag.js, as plain arrays. */
function queued() {
  return (window.dataLayer ?? []).map((a) => Array.from(a as ArrayLike<unknown>));
}

/** The events sent, without the loader's js/config calls. */
function events() {
  return queued().filter((c) => c[0] === "event");
}

async function load() {
  vi.resetModules();
  return import("./ga");
}

describe("Google Analytics", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_GA_MEASUREMENT_ID", ID);
    delete window.dataLayer;
    delete window.gtag;
    delete (window as unknown as Record<string, unknown>)[`ga-disable-${ID}`];
    document.head.innerHTML = "";
    window.history.replaceState(null, "", "/dashboard");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("loads nothing before consent", async () => {
    const ga = await load();
    ga.gaPageView();
    ga.gaEvent("send_completed");
    expect(document.head.querySelector("script")).toBeNull();
    expect(window.dataLayer).toBeUndefined();
  });

  it("loads gtag.js on consent, with a clean address, and lets GA send the first page view", async () => {
    window.history.replaceState(null, "", "/dashboard?ref=alice&utm_source=fb#tgWebAppData=x");
    const ga = await load();
    ga.startGa();
    expect(document.head.querySelector("script")?.getAttribute("src")).toBe(
      `https://www.googletagmanager.com/gtag/js?id=${ID}`
    );
    expect(queued()).toContainEqual([
      "set",
      { page_location: "http://localhost:3000/dashboard?utm_source=fb" },
    ]);
    expect(queued()).toContainEqual(["config", ID]);
    expect(events()).toEqual([]);
  });

  it("sends in-app page views with the cleaned address, product, and the previous page as referrer", async () => {
    const ga = await load();
    ga.startGa();
    window.history.pushState(null, "", "/dashboard/send/abc123?username=bob");
    ga.gaPageView();
    expect(queued()).toContainEqual([
      "set",
      {
        page_location: "http://localhost:3000/dashboard/send/:id",
        page_referrer: "http://localhost:3000/dashboard",
      },
    ]);
    expect(events()).toEqual([["event", "page_view", { product: "bitcoin_deepa" }]]);
    // Same clean address (only a private query changed): no second page view.
    window.history.replaceState(null, "", "/dashboard/send/abc123");
    ga.gaPageView();
    expect(events()).toHaveLength(1);
  });

  it("waits for a page without an id before loading, and sends held events then", async () => {
    window.history.replaceState(null, "", "/dashboard/send/abc123");
    const ga = await load();
    ga.startGa();
    ga.gaEvent("send_completed");
    expect(document.head.querySelector("script")).toBeNull();
    window.history.pushState(null, "", "/dashboard");
    ga.gaPageView();
    expect(document.head.querySelector("script")).not.toBeNull();
    expect(events()).toEqual([["event", "send_completed", { product: "bitcoin_deepa" }]]);
  });

  it("starting twice (banner and consent watcher) adds no second page view", async () => {
    const ga = await load();
    ga.startGa();
    ga.startGa();
    expect(document.head.querySelectorAll("script")).toHaveLength(1);
    expect(events()).toEqual([]);
  });

  it("tags app events with product and keeps their categorical props", async () => {
    const ga = await load();
    ga.startGa();
    ga.gaEvent("plan_checkout_started", { kind: "switch" });
    expect(events()).toEqual([
      ["event", "plan_checkout_started", { kind: "switch", product: "bitcoin_deepa" }],
    ]);
  });

  it("stops sending when consent is withdrawn, and resumes on a new accept", async () => {
    const ga = await load();
    ga.startGa();
    ga.stopGa();
    expect((window as unknown as Record<string, unknown>)[`ga-disable-${ID}`]).toBe(true);
    ga.gaEvent("send_completed");
    window.history.pushState(null, "", "/dashboard/settings");
    ga.gaPageView();
    expect(events()).toEqual([]);
    ga.startGa();
    expect((window as unknown as Record<string, unknown>)[`ga-disable-${ID}`]).toBe(false);
    expect(events()).toEqual([["event", "page_view", { product: "bitcoin_deepa" }]]);
  });

  it("stays off with a malformed id", async () => {
    vi.stubEnv("NEXT_PUBLIC_GA_MEASUREMENT_ID", 'G-1"><script>');
    const ga = await load();
    expect(ga.gaOn).toBe(false);
    ga.startGa();
    expect(document.head.querySelector("script")).toBeNull();
  });
});
