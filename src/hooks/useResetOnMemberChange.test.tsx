// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { act, waitFor } from "@testing-library/react";
import { useQuery } from "@tanstack/react-query";
import { accountOnHold, getCeyPassGateSnapshot } from "@/lib/ceypass-gate";
import { refreshWebSession } from "@/lib/auth";
import { renderHookWithClient } from "@/test/render";
import { backend, startBackend } from "@/test/server";
import { signInWeb, signOut } from "@/test/session";
import { useResetOnMemberChange } from "@/hooks/useResetOnMemberChange";

startBackend();
beforeEach(() => signOut());

async function signInAs(id: string) {
  backend("GET", "/auth/me", { user: { telegram_id: id, username: null } });
  await act(async () => {
    await refreshWebSession({ fresh: true });
  });
}

describe("useResetOnMemberChange", () => {
  it("drops the last member's data and hold when someone else signs in", async () => {
    await signInWeb();
    const { queryClient } = renderHookWithClient(() => useResetOnMemberChange());
    queryClient.setQueryData(["user", "me"], { name: "Nimal" });
    signOut();
    act(() => accountOnHold());

    await signInAs("888");
    expect(queryClient.getQueryData(["user", "me"])).toBeUndefined();
    expect(getCeyPassGateSnapshot().onHold).toBe(false);
  });

  it("keeps it when the same member signs in again", async () => {
    await signInWeb();
    const { queryClient } = renderHookWithClient(() => useResetOnMemberChange());
    queryClient.setQueryData(["user", "me"], { name: "Nimal" });
    signOut();
    await signInWeb();
    expect(queryClient.getQueryData(["user", "me"])).toEqual({ name: "Nimal" });
  });

  it("keeps what was loaded before anyone signed in", async () => {
    const { queryClient } = renderHookWithClient(() => {
      useResetOnMemberChange();
      return useQuery({ queryKey: ["ceypass"], queryFn: () => ({ enabled: true }) });
    });
    await waitFor(() => expect(queryClient.getQueryData(["ceypass"])).toBeTruthy());
    await signInWeb();
    expect(queryClient.getQueryData(["ceypass"])).toEqual({ enabled: true });
  });
});
