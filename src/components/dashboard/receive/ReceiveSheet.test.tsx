// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { stubLocation } from "@/test/dom";
import { p2pMe, userMe, walletSummary } from "@/test/fixtures";
import { setPlatform, telegramPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, failWith, startBackend } from "@/test/server";
import { signInMiniApp, signInWeb, signOut } from "@/test/session";
import type { ReceiveInvoice, ReceiveStatus } from "@/lib/p2p";
import { celebrate } from "@/lib/celebrate";
import ReceiveSheet from "@/components/dashboard/receive/ReceiveSheet";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/celebrate", () => ({ celebrate: vi.fn() }));

startBackend();

const HASH = "ab".repeat(32);
const INVOICE = "lnbc210u1pexampleinvoice";

const created = (): ReceiveInvoice => ({
  payment_hash: HASH,
  invoice: INVOICE,
  amount: 21_000,
  memo: "Lunch",
  expires_at: new Date(Date.now() + 3_000_000).toISOString(),
});
const status = (s: ReceiveStatus["status"]): ReceiveStatus => ({
  payment_hash: HASH,
  status: s,
  amount: 21_000,
});

function wallet() {
  const balances = backend("GET", "/p2p/me", p2pMe());
  backend("GET", "/transaction/dca-summary", walletSummary());
  backend("GET", "/user/me", userMe());
  backend("GET", "/wallets", { wallets: [], selected_wallet_id: null });
  const creates = backend("POST", "/p2p/invoice/create", () => Response.json(created()));
  return { balances, creates };
}

async function open() {
  const onOpenChange = vi.fn();
  const view = renderScreen(<ReceiveSheet open onOpenChange={onOpenChange} />);
  await screen.findByRole("dialog", { name: "Receive sats" });
  return { ...view, onOpenChange };
}

type User = Awaited<ReturnType<typeof open>>["user"];
const createButton = () =>
  screen.getByRole("button", { name: "Create invoice" }) as HTMLButtonElement;
const qr = () => screen.findByRole("img", { name: "Lightning invoice QR code" });

async function create(user: User) {
  await user.type(screen.getByLabelText("You receive"), "21000");
  await user.click(createButton());
}

beforeEach(async () => {
  vi.mocked(celebrate).mockClear();
  signOut();
  setPlatform(webPlatform());
  stubLocation("/dashboard");
  await signInWeb();
});

describe("ReceiveSheet", () => {
  it("makes an invoice for the amount and note, and shows it as a QR code", async () => {
    const { creates } = wallet();
    backend("GET", `/p2p/invoice/${HASH}`, status("pending"));
    const { user } = await open();
    expect(createButton().disabled).toBe(true);

    await user.type(screen.getByLabelText(/^Note/), " Lunch ");
    await create(user);

    expect(await qr()).toBeTruthy();
    expect(creates.map((c) => c.body)).toEqual([{ amount: 21_000, memo: "Lunch" }]);
    // No passkey: nothing leaves the wallet
    expect(creates[0].headers.has("X-Passkey-Assertion")).toBe(false);
    expect(screen.getByText("21,000 sats")).toBeTruthy();
    expect(screen.getByText(/Waiting for payment/).textContent).toMatch(/\d+:\d\d left/);
  });

  it("won't ask for more than the wallet's limit", async () => {
    wallet();
    const { user } = await open();
    await screen.findByText("Up to 100,000 sats at a time");
    await user.type(screen.getByLabelText("You receive"), "100001");
    expect(createButton().disabled).toBe(true);
  });

  it("copies and shares the invoice", async () => {
    vi.stubGlobal("isSecureContext", true);
    const platform = setPlatform(webPlatform({ share: vi.fn(async () => "copied" as const) }));
    wallet();
    backend("GET", `/p2p/invoice/${HASH}`, status("pending"));
    const { user } = await open();
    await create(user);
    await qr();

    await user.click(screen.getByRole("button", { name: "Copy invoice" }));
    expect(await navigator.clipboard.readText()).toBe(INVOICE);

    await user.click(screen.getByRole("button", { name: "Share invoice" }));
    expect(platform.share).toHaveBeenCalledExactlyOnceWith({ text: INVOICE });
    expect(await screen.findByText("Invoice copied")).toBeTruthy();
  });

  it("shows it as received once paid, and reads the balance again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { balances } = wallet();
      let now: ReceiveStatus["status"] = "pending";
      const checks = backend("GET", `/p2p/invoice/${HASH}`, () => Response.json(status(now)));
      const { user, onOpenChange } = await open();
      await create(user);
      await waitFor(() => expect(checks).toHaveLength(1));
      const before = balances.length;

      now = "paid";
      await vi.advanceTimersByTimeAsync(3_000);

      expect(await screen.findByRole("dialog", { name: "Received" })).toBeTruthy();
      expect(screen.getByText("21,000 sats")).toBeTruthy();
      await waitFor(() => expect(balances.length).toBe(before + 1));
      // Settled: it isn't asked again
      await vi.advanceTimersByTimeAsync(10_000);
      expect(checks).toHaveLength(2);
      await user.click(screen.getByRole("button", { name: "Done" }));
      expect(onOpenChange).toHaveBeenCalledWith(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the QR code and goes on checking when a check fails", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      wallet();
      let down = true;
      backend("GET", `/p2p/invoice/${HASH}`, () =>
        down
          ? Response.json({ message: "Not found", code: "not_found" }, { status: 404 })
          : Response.json(status("paid"))
      );
      const { user } = await open();
      await create(user);
      expect(await screen.findByText(/can't check for the payment right now/)).toBeTruthy();
      expect(await qr()).toBeTruthy();

      down = false;
      await vi.advanceTimersByTimeAsync(3_000);
      expect(await screen.findByRole("dialog", { name: "Received" })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers a new invoice when this one expired, keeping the amount", async () => {
    const { creates } = wallet();
    backend("GET", `/p2p/invoice/${HASH}`, status("expired"));
    const { user } = await open();
    await create(user);
    expect(await screen.findByText("This invoice has expired")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Make a new invoice" }));
    expect((screen.getByLabelText("You receive") as HTMLInputElement).value).toBe("21,000");
    await user.click(createButton());
    await waitFor(() => expect(creates).toHaveLength(2));
    expect(creates[1].body).toEqual({ amount: 21_000 });
  });

  it("takes the QR code away once time is up and checks fail, but goes on checking", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      wallet();
      backend("POST", "/p2p/invoice/create", () =>
        Response.json({ ...created(), expires_at: new Date(Date.now() + 10_000).toISOString() })
      );
      let down = true;
      backend("GET", `/p2p/invoice/${HASH}`, () =>
        down ? Response.json({ message: "Down" }, { status: 503 }) : Response.json(status("paid"))
      );
      const { user } = await open();
      await create(user);
      await qr();
      await vi.advanceTimersByTimeAsync(12_000);

      expect(await screen.findByText("Time is up for this invoice")).toBeTruthy();
      expect(screen.queryByRole("img", { name: "Lightning invoice QR code" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Share invoice" })).toBeNull();

      down = false;
      await vi.advanceTimersByTimeAsync(3_000);
      expect(await screen.findByRole("dialog", { name: "Received" })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads the balance again when it's paid after the sheet is closed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      wallet();
      const summaries = backend("GET", "/transaction/dca-summary", walletSummary());
      let now: ReceiveStatus["status"] = "pending";
      const checks = backend("GET", `/p2p/invoice/${HASH}`, () => Response.json(status(now)));
      const { user, rerender } = await open();
      await create(user);
      await waitFor(() => expect(checks).toHaveLength(1));
      const before = summaries.length;

      rerender(<ReceiveSheet open={false} onOpenChange={vi.fn()} />);
      now = "paid";
      await vi.advanceTimersByTimeAsync(20_000);
      expect(checks).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(10_000);

      await waitFor(() => expect(checks).toHaveLength(2));
      await waitFor(() => expect(summaries.length).toBe(before + 1));
      expect(celebrate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads the balance again when it's paid after going back to the form", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      wallet();
      const summaries = backend("GET", "/transaction/dca-summary", walletSummary());
      let now: ReceiveStatus["status"] = "pending";
      const checks = backend("GET", `/p2p/invoice/${HASH}`, () => Response.json(status(now)));
      const { user } = await open();
      await create(user);
      await waitFor(() => expect(checks).toHaveLength(1));

      await user.click(screen.getByRole("button", { name: "Back" }));
      expect(createButton()).toBeTruthy();
      const before = summaries.length;
      const asked = checks.length;
      now = "paid";
      await vi.advanceTimersByTimeAsync(31_000);

      await waitFor(() => expect(checks.length).toBeGreaterThan(asked));
      await waitFor(() => expect(summaries.length).toBe(before + 1));
      // The form stays as it is, with nothing to celebrate
      expect(createButton()).toBeTruthy();
      expect(celebrate).not.toHaveBeenCalled();
      const settled = checks.length;
      await vi.advanceTimersByTimeAsync(120_000);
      expect(checks).toHaveLength(settled);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["the wallet was switched", 404, 3_000_000],
    ["it expired and checks fail", 503, 40_000],
  ])("stops checking a closed sheet's invoice once %s", async (_, code, lifetime) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      wallet();
      backend("POST", "/p2p/invoice/create", () =>
        Response.json({ ...created(), expires_at: new Date(Date.now() + lifetime).toISOString() })
      );
      let down = false;
      const checks = backend("GET", `/p2p/invoice/${HASH}`, () =>
        down ? Response.json({ message: "No" }, { status: code }) : Response.json(status("pending"))
      );
      const { user, rerender } = await open();
      await create(user);
      await waitFor(() => expect(checks).toHaveLength(1));

      rerender(<ReceiveSheet open={false} onOpenChange={vi.fn()} />);
      down = true;
      await vi.advanceTimersByTimeAsync(31_000);
      await waitFor(() => expect(checks).toHaveLength(2));
      await vi.advanceTimersByTimeAsync(31_000);
      // A failure before the expiry is tried again, one after it isn't
      const last = code === 404 ? 2 : 3;
      await waitFor(() => expect(checks).toHaveLength(last));
      await vi.advanceTimersByTimeAsync(120_000);
      expect(checks).toHaveLength(last);
    } finally {
      vi.useRealTimers();
    }
  });

  it("names the wallet the sats go to when there are several", async () => {
    wallet();
    backend("GET", "/wallets", {
      wallets: [
        { id: "w_tg", kind: "telegram", label: "@main_account", selected: true },
        { id: "w_web", kind: "web", label: "Web wallet", selected: false },
      ],
      selected_wallet_id: "w_tg",
    });
    await open();
    expect(await screen.findByText("Sats go to")).toBeTruthy();
    expect(screen.getByText("@main_account")).toBeTruthy();
  });

  it("shows hours for a long invoice, and keeps the note short enough for one", async () => {
    wallet();
    backend("POST", "/p2p/invoice/create", () =>
      Response.json({ ...created(), expires_at: new Date(Date.now() + 86_000_000).toISOString() })
    );
    backend("GET", `/p2p/invoice/${HASH}`, status("pending"));
    const { user } = await open();
    expect((screen.getByLabelText(/^Note/) as HTMLInputElement).maxLength).toBe(100);
    await create(user);
    expect((await screen.findByText(/Waiting for payment/)).textContent).toMatch(/23h 5\dm left/);
  });

  it("says why an invoice couldn't be made", async () => {
    wallet();
    backend("POST", "/p2p/invoice/create", failWith(503, "Receiving isn't available yet."));
    const { user } = await open();
    await create(user);
    expect((await screen.findByRole("alert")).textContent).toBe("Receiving isn't available yet.");
  });

  it("asks to sign in again when the wallet isn't linked", async () => {
    signOut();
    setPlatform(telegramPlatform());
    await signInMiniApp();
    wallet();
    backend("POST", "/p2p/invoice/create", () =>
      Response.json({ message: "Log in again", code: "relogin_required" }, { status: 403 })
    );
    const { user } = await open();
    await create(user);
    expect(await screen.findByRole("button", { name: /Close the app/ })).toBeTruthy();
  });
});
