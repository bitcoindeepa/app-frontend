import { describe, expect, it, vi } from "vitest";

const load = () => {
  vi.resetModules();
  return import("./constants");
};

describe("Mini App links with a start param", () => {
  it("adds startapp to the default links", async () => {
    vi.stubEnv("NEXT_PUBLIC_TELEGRAM_BOT_USERNAME", "TestBot");
    vi.stubEnv("NEXT_PUBLIC_TELEGRAM_MINI_APP_NAME", "app");
    vi.stubEnv("NEXT_PUBLIC_TELEGRAM_MINI_APP_URL", "");
    vi.stubEnv("NEXT_PUBLIC_TELEGRAM_MINI_APP_DEEP_LINK", "");
    const { miniAppUrl, miniAppDeepLink } = await load();
    expect(miniAppUrl("wl_abc")).toBe("https://t.me/TestBot/app?startapp=wl_abc");
    expect(miniAppDeepLink("wl_abc")).toBe(
      "tg://resolve?domain=TestBot&appname=app&startapp=wl_abc"
    );
  });

  it("keeps one startapp when the env link already has it", async () => {
    vi.stubEnv("NEXT_PUBLIC_TELEGRAM_MINI_APP_URL", "https://t.me/TestBot?startapp");
    vi.stubEnv("NEXT_PUBLIC_TELEGRAM_MINI_APP_DEEP_LINK", "tg://resolve?domain=TestBot&startapp");
    const { getInviteUrl, miniAppUrl, miniAppDeepLink } = await load();
    expect(miniAppUrl("wl_abc")).toBe("https://t.me/TestBot?startapp=wl_abc");
    expect(miniAppDeepLink("wl_abc")).toBe("tg://resolve?domain=TestBot&startapp=wl_abc");
    expect(getInviteUrl("42")).toBe("https://t.me/TestBot?startapp=42");
  });
});
