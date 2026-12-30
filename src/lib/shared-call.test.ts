import { describe, expect, it, vi } from "vitest";
import { sharedCall } from "./shared-call";

describe("sharedCall", () => {
  it("runs once while in flight, and again once it settles", async () => {
    let resolve!: (v: string) => void;
    const run = vi.fn(() => new Promise<string>((r) => (resolve = r)));
    const a = sharedCall("t", "k", run);
    const b = sharedCall("t", "k", run);
    expect(run).toHaveBeenCalledTimes(1);
    resolve("one");
    await expect(Promise.all([a, b])).resolves.toEqual(["one", "one"]);

    run.mockImplementationOnce(() => Promise.resolve("two"));
    await expect(sharedCall("t", "k", run)).resolves.toBe("two");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("doesn't share across keys, and a failure isn't kept", async () => {
    const fail = vi.fn(() => Promise.reject(new Error("down")));
    await expect(sharedCall("t", "k1", fail)).rejects.toThrow("down");
    const ok = vi.fn(() => Promise.resolve("ok"));
    await expect(sharedCall("t", "k1", ok)).resolves.toBe("ok");
    const other = sharedCall("t", "k2", () => Promise.resolve("k2"));
    await expect(other).resolves.toBe("k2");
  });
});
