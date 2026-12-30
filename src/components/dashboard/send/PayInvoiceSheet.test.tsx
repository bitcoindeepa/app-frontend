// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { startAuthentication } from "@simplewebauthn/browser";
import { stubLocation } from "@/test/dom";
import { p2pMe, p2pTransfer, passkeyStatus, userMe, walletSummary } from "@/test/fixtures";
import { telegramPlatform, setPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, failWith, startBackend } from "@/test/server";
import { signInMiniApp, signInWeb, signOut } from "@/test/session";
import type { DecodedInvoice, P2pMe } from "@/lib/p2p";
import PayInvoiceSheet from "@/components/dashboard/send/PayInvoiceSheet";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/celebrate", () => ({ celebrate: vi.fn() }));
vi.mock("@simplewebauthn/browser", async (original) => ({
  ...(await original<typeof import("@simplewebauthn/browser")>()),
  startAuthentication: vi.fn(),
}));

startBackend();

const authenticate = vi.mocked(startAuthentication);
// BOLT 11's example invoice (what it asks for comes from the faked decode)
const INVOICE =
  "lnbc2500u1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpuaztrnwngzn3kdzw5hydlzf03qdgm2hdq27cqv3agm2awhz5se903vruatfhq77w3ls4evs3ch9zw97j25emudupq63nyw24cg27h2rspfj9srp";

const decoded = (over: Partial<DecodedInvoice> = {}): DecodedInvoice => ({
  amount: 21_000,
  description: "Coffee",
  payment_hash: "ab".repeat(32),
  expires_at: "2099-01-01T00:00:00Z",
  over_limit: false,
  ...over,
});

const paid = p2pTransfer({
  kind: "invoice",
  status: "completed",
  amount: 21_000,
  to: undefined,
  description: "Coffee",
  fee: 3,
});

function wallet({
  me = p2pMe(),
  invoice = decoded() as DecodedInvoice | (() => Response),
}: { me?: P2pMe; invoice?: DecodedInvoice | (() => Response) } = {}) {
  backend("GET", "/p2p/me", me);
  backend("GET", "/transaction/dca-summary", walletSummary());
  backend("GET", "/user/me", userMe());
  return backend("POST", "/p2p/invoice/decode", invoice as never);
}

async function open() {
  const view = renderScreen(<PayInvoiceSheet open onOpenChange={vi.fn()} />);
  await screen.findByRole("dialog", { name: "Pay invoice" });
  return view;
}

type User = Awaited<ReturnType<typeof open>>["user"];
const field = () => screen.getByRole("textbox", { name: "Lightning invoice" });
const reviewButton = () => screen.getByRole("button", { name: /^Review/ }) as HTMLButtonElement;

async function review(user: User) {
  await user.click(field());
  await user.paste(`lightning:${INVOICE.toUpperCase()}`);
  await screen.findByText("Coffee");
  await user.click(reviewButton());
  await screen.findByRole("dialog", { name: "Review" });
}

beforeEach(async () => {
  signOut();
  setPlatform(webPlatform());
  stubLocation("/dashboard");
  authenticate.mockReset().mockResolvedValue({ id: "cred-1" } as never);
  await signInWeb();
});

describe("PayInvoiceSheet", () => {
  it("reads a pasted invoice and shows what it asks for", async () => {
    const decodes = wallet();
    const { user } = await open();
    expect(reviewButton().disabled).toBe(true);

    await user.type(field(), `lightning:${INVOICE.toUpperCase()}`);

    expect(await screen.findByText("Coffee")).toBeTruthy();
    expect(screen.getByText("21,000 sats")).toBeTruthy();
    expect(decodes.at(-1)?.body).toEqual({ invoice: INVOICE });
    expect(reviewButton().disabled).toBe(false);
    // Typed key by key, it is read once, when it stops changing
    expect(decodes).toHaveLength(1);
  });

  it("says when what's typed isn't an invoice, without asking the backend", async () => {
    const decodes = wallet();
    const { user } = await open();
    await user.type(field(), "bc1qnotaninvoice");
    expect(await screen.findByText(/doesn't look like a Lightning invoice/)).toBeTruthy();
    expect(decodes).toHaveLength(0);
    expect(reviewButton().disabled).toBe(true);
  });

  it("shows the bot's reason for an invoice it can't read", async () => {
    wallet({ invoice: failWith(400, "This invoice has no amount.") });
    const { user } = await open();
    await user.type(field(), INVOICE);
    expect(await screen.findByText("This invoice has no amount.")).toBeTruthy();
    expect(reviewButton().disabled).toBe(true);
  });

  it("won't pay an invoice above the balance, the limit or past its expiry", async () => {
    for (const [setup, reason] of [
      [{ me: p2pMe({ balance: 1_000 }) }, /balance isn't enough/],
      // Exactly the amount leaves nothing for the routing fee the bot holds back
      [
        { me: p2pMe({ balance: 21_000 }) },
        /balance isn't enough for this invoice and its network fee/,
      ],
      [{ invoice: decoded({ over_limit: true }) }, "You can pay up to 100,000 sats at a time."],
      [{ invoice: decoded({ expires_at: "2020-01-01T00:00:00Z" }) }, /has expired/],
    ] as const) {
      wallet(setup as never);
      const { user, unmount } = await open();
      // Pasted: typing it key by key takes about a second a case
      await user.click(field());
      await user.paste(INVOICE);
      expect(await screen.findByText(reason)).toBeTruthy();
      expect(reviewButton().disabled).toBe(true);
      unmount();
    }
  });

  it("asks for the passkey for exactly this invoice, pays it and shows it paid", async () => {
    wallet();
    backend("GET", "/passkey", passkeyStatus());
    const approvals = backend("POST", "/passkey/approve/options", { challenge: "abc" });
    const pays = backend("POST", "/p2p/invoice/pay", paid);
    backend("GET", "/p2p/transfers/tr_12345678abcd", paid);
    const { user } = await open();
    await review(user);
    expect(screen.getByText("Lightning invoice")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Pay 21,000 sats" }));

    expect(await screen.findByText("Invoice paid: Coffee")).toBeTruthy();
    const body = pays[0].body as Record<string, unknown>;
    expect(body).toEqual({
      invoice: INVOICE,
      idempotency_key: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(approvals[0].body).toEqual({ action: "p2p_invoice", ...body });
    expect(pays[0].headers.has("X-Passkey-Assertion")).toBe(true);
    expect(screen.getByText("3 sats")).toBeTruthy();
  });

  it("retries the same payment when the outcome is unknown, never a second one", async () => {
    wallet();
    backend("GET", "/passkey", passkeyStatus());
    backend("POST", "/passkey/approve/options", { challenge: "abc" });
    let down = true;
    const pays = backend("POST", "/p2p/invoice/pay", () =>
      down
        ? Response.json({ message: "Timed out", code: "outcome_unknown" }, { status: 502 })
        : Response.json(paid)
    );
    backend("GET", "/p2p/transfers/tr_12345678abcd", paid);
    const { user } = await open();
    await review(user);

    await user.click(screen.getByRole("button", { name: "Pay 21,000 sats" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/won't pay twice/);
    down = false;
    await user.click(screen.getByRole("button", { name: "Pay 21,000 sats" }));
    await waitFor(() => expect(pays).toHaveLength(2));
    const keys = pays.map((p) => (p.body as { idempotency_key: string }).idempotency_key);
    expect(keys[1]).toBe(keys[0]);
  });

  it("keeps the payment's key through Back and Review again", async () => {
    wallet();
    backend("GET", "/passkey", passkeyStatus());
    backend("POST", "/passkey/approve/options", { challenge: "abc" });
    let down = true;
    const pays = backend("POST", "/p2p/invoice/pay", () =>
      down
        ? Response.json({ message: "Timed out", code: "outcome_unknown" }, { status: 502 })
        : Response.json(paid)
    );
    backend("GET", "/p2p/transfers/tr_12345678abcd", paid);
    const { user } = await open();
    await review(user);
    await user.click(screen.getByRole("button", { name: "Pay 21,000 sats" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: /back/i }));
    await screen.findByRole("dialog", { name: "Pay invoice" });
    await user.click(reviewButton());
    await screen.findByRole("dialog", { name: "Review" });
    down = false;
    await user.click(screen.getByRole("button", { name: "Pay 21,000 sats" }));

    await waitFor(() => expect(pays).toHaveLength(2));
    const keys = pays.map((p) => (p.body as { idempotency_key: string }).idempotency_key);
    expect(keys[1]).toBe(keys[0]);
  });

  it("lets them check an unknown outcome even when the balance now says it went through", async () => {
    let balance = 50_000;
    backend("GET", "/p2p/me", () => Response.json(p2pMe({ balance })));
    backend("GET", "/transaction/dca-summary", walletSummary());
    backend("GET", "/user/me", userMe());
    backend("POST", "/p2p/invoice/decode", decoded());
    backend("GET", "/passkey", passkeyStatus());
    backend("POST", "/passkey/approve/options", { challenge: "abc" });
    let down = true;
    const pays = backend("POST", "/p2p/invoice/pay", () =>
      down
        ? Response.json({ message: "Timed out", code: "outcome_unknown" }, { status: 502 })
        : Response.json(paid)
    );
    backend("GET", "/p2p/transfers/tr_12345678abcd", paid);
    const { user } = await open();
    await review(user);
    // It went through: the balance read after the error no longer covers it
    balance = 1_000;

    await user.click(screen.getByRole("button", { name: "Pay 21,000 sats" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/won't pay twice/);
    const payButton = () =>
      screen.getByRole("button", { name: "Pay 21,000 sats" }) as HTMLButtonElement;
    await waitFor(() => expect(payButton().disabled).toBe(false));
    expect(screen.queryByText(/balance isn't enough/)).toBeNull();

    down = false;
    await user.click(payButton());
    expect(await screen.findByText("Invoice paid: Coffee")).toBeTruthy();
    const keys = pays.map((p) => (p.body as { idempotency_key: string }).idempotency_key);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it("won't pay from the review once the invoice has expired", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      wallet({ invoice: decoded({ expires_at: new Date(Date.now() + 20_000).toISOString() }) });
      const { user } = await open();
      await review(user);
      const payButton = () =>
        screen.getByRole("button", { name: "Pay 21,000 sats" }) as HTMLButtonElement;
      expect(payButton().disabled).toBe(false);

      vi.advanceTimersByTime(31_000);

      expect(await screen.findByText(/has expired/)).toBeTruthy();
      expect(payButton().disabled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("pays with no passkey step in the Mini App", async () => {
    signOut();
    setPlatform(telegramPlatform());
    await signInMiniApp();
    wallet();
    const pays = backend("POST", "/p2p/invoice/pay", paid);
    backend("GET", "/p2p/transfers/tr_12345678abcd", paid);
    const { user } = await open();
    await review(user);
    await user.click(screen.getByRole("button", { name: "Pay 21,000 sats" }));
    expect(await screen.findByText("Invoice paid: Coffee")).toBeTruthy();
    expect(pays[0].headers.has("X-Passkey-Assertion")).toBe(false);
    expect(authenticate).not.toHaveBeenCalled();
  });
});
