// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The calls the page made to fbq, without the loader's own. */
function calls() {
  return (window.fbq!.queue as unknown[][]).filter((c) => c[0] !== "set" && c[0] !== "init");
}

async function load() {
  vi.resetModules();
  return import("./meta");
}

describe("Meta Pixel", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1818035272112095");
    delete window.fbq;
    delete window._fbq;
    document.head.innerHTML = "";
    window.history.replaceState(null, "", "/dashboard");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("loads fbevents.js with automatic events and pushState page views off", async () => {
    const meta = await load();
    meta.startPixel();
    expect(document.head.querySelector("script")?.getAttribute("src")).toBe(
      "https://connect.facebook.net/en_US/fbevents.js"
    );
    expect(window.fbq!.disablePushState).toBe(true);
    expect(window.fbq!.queue).toContainEqual(["set", "autoConfig", false, "1818035272112095"]);
    expect(calls()).toEqual([["track", "PageView"]]);
  });

  it("sends nothing while the URL holds an id or a token, and catches up on a clean page", async () => {
    window.history.replaceState(null, "", "/dashboard/send/abc");
    const meta = await load();
    meta.startPixel();
    meta.pixelEvent("InitiateCheckout");
    expect(calls()).toEqual([]);

    window.history.replaceState(null, "", "/dashboard");
    meta.pixelPageView();
    expect(calls()).toEqual([
      ["track", "PageView"],
      ["track", "InitiateCheckout"],
    ]);
  });

  it("sends nothing on the Mini App launch hash", async () => {
    window.history.replaceState(null, "", "/dashboard#tgWebAppData=user%3D42");
    const meta = await load();
    meta.startPixel();
    expect(calls()).toEqual([]);
  });

  it("stops after consent is withdrawn", async () => {
    const meta = await load();
    meta.startPixel();
    meta.stopPixel();
    meta.pixelEvent("InitiateCheckout");
    meta.pixelPageView();
    expect(calls()).toEqual([
      ["track", "PageView"],
      ["consent", "revoke"],
    ]);
  });

  it("does nothing without a valid id", async () => {
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1234<script>");
    const meta = await load();
    meta.startPixel();
    expect(window.fbq).toBeUndefined();
  });
});
