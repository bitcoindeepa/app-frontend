"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BitcoinDeepaAppIcon, CeyPassAppIcon } from "@/components/ui/app-icons";
import { BigEmoji, StatusScreen } from "@/components/auth/StatusScreen";
import { GatedAccount } from "@/components/auth/GatedAccount";
import { useToast } from "@/components/ui/toast";
import { useConnectCeyPass, useCeyPassRequired } from "@/hooks/query/useCeyPass";
import { useUserMe } from "@/hooks/query/useUserMe";
import { useSession } from "@/hooks/useSession";
import { signInWithTelegram } from "@/hooks/useRegisterUser";
import { ceyPassConnectMessage, RECONNECT_SAME_ACCOUNT_MESSAGE } from "@/lib/auth";
import {
  clearOnHold,
  ceyPassGateReason,
  clearCeyPassGate,
  getCeyPassGateSnapshot,
  getServerCeyPassGateSnapshot,
  subscribeCeyPassGate,
  type CeyPassGateReason,
  type CeyPassLoginResult,
} from "@/lib/ceypass-gate";
import { SUPPORT_EMAIL, TELEGRAM_BOT_URL } from "@/lib/constants";
import { queryKeys } from "@/lib/query-keys";
import { FetchyError } from "@/lib/fetchy";
import { haptic, usePlatform } from "@/platform";

/** Where CeyPass sends them back to after connecting from the gate */
export const GATE_RETURN_TO = "/dashboard?tab=wallet";
const RETURN_PATH = "/dashboard";
/** How often the on-hold screen asks again whether CeyPass restored the account */
export const ON_HOLD_RECHECK_MS = 30_000;

/**
 * Mini App only: while the backend requires CeyPass (lib/ceypass-gate.ts) and
 * this member hasn't connected it, a full-screen screen replaces the app:
 * connect it, try again (CeyPass unreachable), or contact support (that
 * CeyPass belongs to another account). The bot chat always stays open to them,
 * and so do their balance and cancelling their plan or an unpaid sale
 * (GatedAccount: the backend keeps those routes open for gated members).
 * Connecting comes back to the wallet with ?ceypass=connected (let them in) or
 * ?ceypass_error=<code> (shown on this screen). A member who was connected
 * but whose link died (`ceypass_state` needs_reconnect) is asked to connect
 * again. A member whose CeyPass account is on hold (the login's `on_hold`,
 * a 403 account_on_hold, or `GET /user/me` `ceypass_state`) gets "Your
 * account is on hold", with no Connect: in the Mini App and on the web. On
 * the web the screen also shows when their link died (needs_reconnect: they
 * revoked us on CeyPass), with Connect again and Log out instead of the bot
 * chat; the web app is otherwise untouched.
 */
export function CeyPassGate({ children }: { children: React.ReactNode }) {
  const platform = usePlatform();
  const inMiniApp = platform.kind === "telegram";
  const state = useSyncExternalStore(
    subscribeCeyPassGate,
    getCeyPassGateSnapshot,
    getServerCeyPassGateSnapshot
  );
  const requiredByBackend = useCeyPassRequired(inMiniApp);
  const meQuery = useUserMe();
  const me = meQuery.data;
  const queryClient = useQueryClient();
  const toast = useToast();
  // A connect from the gate that failed comes back with ?ceypass_error=<code>
  const [connectError, setConnectError] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const url = new URL(window.location.href);
    const error = url.searchParams.get("ceypass_error");
    if (url.pathname !== RETURN_PATH || error === null || error === "cancelled") return null;
    return ceyPassConnectMessage(error);
  });
  const handled = useRef(false);
  const initDataRaw = platform.launch?.initDataRaw;

  // Back from CeyPass: once per page load, then off the address (on the web
  // there's no initData: the profile is read again and lets them in)
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const url = new URL(window.location.href);
    if (url.pathname !== RETURN_PATH) return;
    const connected = url.searchParams.get("ceypass") === "connected";
    const error = url.searchParams.get("ceypass_error");
    if (!connected && error === null) return;
    url.searchParams.delete("ceypass");
    url.searchParams.delete("ceypass_error");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    if (!connected) return;
    void (async () => {
      // Sign in again from this launch's initData: the login checks this
      // Telegram account with CeyPass once more (e.g. one removed from their
      // CeyPass and now linked again) and says what the gate should show.
      // Without it (too old, refused, failed): let them in as before
      const relogin = initDataRaw ? await signInWithTelegram(initDataRaw).catch(() => null) : null;
      if (!relogin || relogin.rejected) clearCeyPassGate();
      void queryClient.invalidateQueries();
      const login = getCeyPassGateSnapshot().login;
      if (relogin && !relogin.rejected && login && login.status !== "connected") return;
      haptic.notify("success");
      toast({ type: "success", title: "CeyPass connected" });
    })();
  }, [inMiniApp, initDataRaw, queryClient, toast]);

  const fromState = ceyPassGateReason(state, requiredByBackend);
  const reason: CeyPassGateReason | null =
    fromState === "on_hold" || me?.ceypass_state === "on_hold"
      ? "on_hold"
      : inMiniApp
        ? fromState
        : me?.ceypass_state === "needs_reconnect"
          ? "connect_required"
          : null;
  const onHold = reason === "on_hold";

  // On hold: ask for the profile again now, every 30 s and on focus, so a
  // restore lets them back in without a reload. `checkFrom` is when the
  // latest ask began: invalidating cancels a fetch still in flight, so only a
  // profile fetched after it may lift the hold (never one from before the 403).
  const checkFrom = useRef<number | null>(null);
  useEffect(() => {
    if (!onHold) {
      checkFrom.current = null;
      return;
    }
    const check = () => {
      checkFrom.current = Date.now();
      void queryClient.invalidateQueries({ queryKey: queryKeys.userMe });
    };
    check();
    const timer = window.setInterval(check, ON_HOLD_RECHECK_MS);
    window.addEventListener("focus", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [onHold, queryClient]);
  const meUpdatedAt = meQuery.dataUpdatedAt;
  const meState = me?.ceypass_state;
  useEffect(() => {
    const from = checkFrom.current;
    if (!onHold || from === null || !me || meState === "on_hold") return;
    if (meUpdatedAt >= from) clearOnHold();
  }, [onHold, me, meState, meUpdatedAt]);

  if (!reason) return children;
  return (
    <GateScreen
      reason={reason}
      login={state.login}
      reconnect={state.login?.reconnect === true || me?.ceypass_state === "needs_reconnect"}
      connectError={connectError}
      onConnectError={setConnectError}
    />
  );
}

function GateScreen({
  reason,
  login,
  reconnect,
  connectError,
  onConnectError,
}: {
  reason: CeyPassGateReason;
  login: CeyPassLoginResult | null;
  reconnect: boolean;
  connectError: string | null;
  onConnectError: (message: string | null) => void;
}) {
  const platform = usePlatform();
  const inMiniApp = platform.kind === "telegram";
  const initDataRaw = platform.launch?.initDataRaw;
  const queryClient = useQueryClient();
  const connect = useConnectCeyPass();
  const { logout } = useSession();
  const logOut = useMutation({ mutationFn: () => logout(false) });
  // "I've finished": checking, then "not yet" when nothing changed
  const [finishCheck, setFinishCheck] = useState<"idle" | "checking" | "not_yet">("idle");
  // "Try again": the launch check once more (the login answers CeyPass's state again)
  const retry = useMutation({
    mutationFn: async () => {
      if (!initDataRaw) return { rejected: true } as const;
      return signInWithTelegram(initDataRaw);
    },
    onSuccess: (result) => {
      if (result.rejected) return;
      void queryClient.invalidateQueries();
    },
  });

  const retryError =
    retry.data?.rejected === true
      ? "Close Bitcoin Deepa and open it again from the bot to continue."
      : retry.isError
        ? "Couldn't reach Bitcoin Deepa. Check your connection and try again."
        : null;
  const error = reason === "unavailable" ? retryError : connectError;

  const botChat = (
    <Button
      variant="secondary"
      onClick={() => {
        haptic.impact("light");
        platform.openTelegramLink(TELEGRAM_BOT_URL);
      }}
    >
      Open the bot chat
    </Button>
  );
  const emailSupport = SUPPORT_EMAIL && (
    <Button
      variant="secondary"
      onClick={() => {
        haptic.impact("light");
        window.location.assign(`mailto:${SUPPORT_EMAIL}`);
      }}
    >
      Email support
    </Button>
  );
  const supportChat = (
    <Button
      variant="secondary"
      onClick={() => {
        haptic.impact("light");
        platform.openTelegramLink(TELEGRAM_BOT_URL);
      }}
    >
      Contact support
    </Button>
  );

  /** `switchAccount`: CeyPass asks who signs in, for when its sign-in is on another account */
  const connectButton = (switchAccount = false) => (
    <Button
      loading={connect.isPending || connect.isSuccess}
      disabled={connect.isPending || connect.isSuccess}
      onClick={() => {
        haptic.impact("medium");
        onConnectError(null);
        setFinishCheck("idle");
        connect.mutate(
          { returnTo: GATE_RETURN_TO, switchAccount },
          {
            onError: (e) => {
              haptic.notify("error");
              onConnectError(ceyPassConnectMessage(e instanceof FetchyError ? (e.code ?? "") : ""));
            },
          }
        );
      }}
    >
      Connect CeyPass
    </Button>
  );

  let title: string;
  let message: string;
  let art: React.ReactNode;
  let action: React.ReactNode = null;
  if (reason === "on_hold") {
    art = <BigEmoji src="/emoji/animated/exclamation-mark.webp" />;
    title = "Your account is on hold";
    // Support runs in the bot chat; on the web they may not use Telegram: email
    message =
      inMiniApp || !SUPPORT_EMAIL
        ? "Your CeyPass account is on hold. Contact support in the bot chat."
        : `Your CeyPass account is on hold. Email us at ${SUPPORT_EMAIL} and we'll help.`;
  } else if (reason === "unavailable") {
    art = <BigEmoji src="/emoji/animated/microscope.webp" />;
    title = "CeyPass is unavailable";
    message = "CeyPass is unavailable right now. Try again shortly.";
    action = (
      <Button
        loading={retry.isPending}
        disabled={retry.isPending}
        onClick={() => {
          haptic.impact("medium");
          retry.mutate();
        }}
      >
        Try again
      </Button>
    );
  } else if (reason === "conflict" && login?.reason === "other_telegram") {
    // One CeyPass, two Telegram accounts: open it from the one it's used with
    const name = login.telegram_username ? `@${login.telegram_username}` : null;
    art = <BigEmoji src="/emoji/animated/cross-mark.webp" />;
    title = name
      ? `You use Bitcoin Deepa with ${name}`
      : "You use Bitcoin Deepa with another Telegram account";
    message = `Your CeyPass is connected to Bitcoin Deepa through ${name ?? "another Telegram account"}. Open Bitcoin Deepa from that Telegram account to see your wallet.`;
    action = (
      <>
        <p className="text-ink3 text-center text-[13px] leading-4 font-semibold">
          Still stuck? Contact support in the bot chat.
        </p>
        {login.can_switch && (
          <Button
            variant="text"
            size="text"
            loading={connect.isPending || connect.isSuccess}
            disabled={connect.isPending || connect.isSuccess}
            onClick={() => {
              haptic.impact("light");
              onConnectError(null);
              connect.mutate(
                { returnTo: GATE_RETURN_TO, switchAccount: true },
                {
                  onError: (e) => {
                    haptic.notify("error");
                    onConnectError(
                      ceyPassConnectMessage(e instanceof FetchyError ? (e.code ?? "") : "")
                    );
                  },
                }
              );
            }}
          >
            Use a different CeyPass account
          </Button>
        )}
      </>
    );
  } else if (reason === "conflict" && login?.reason === "web_account") {
    art = <BigEmoji src="/emoji/animated/cross-mark.webp" />;
    title = "You already have a Bitcoin Deepa account";
    message =
      "Your CeyPass already has a Bitcoin Deepa account you made on the web. Contact support in the bot chat and we'll join them.";
  } else if (reason === "conflict" && login?.code === "ceypass_reconnect_same_account") {
    // They stopped sharing with us and tried another CeyPass account: only the
    // one they had can come back. CeyPass's sign-in may be on the wrong
    // account, so Connect asks CeyPass who signs in (prompt=login).
    art = <BigEmoji src="/emoji/animated/exclamation-mark.webp" />;
    title = "Connect the same CeyPass account";
    message = RECONNECT_SAME_ACCOUNT_MESSAGE;
    action = connectButton(true);
  } else if (reason === "conflict") {
    art = <BigEmoji src="/emoji/animated/cross-mark.webp" />;
    title = "This CeyPass is already in use";
    message =
      login?.code === "ceypass_other_account"
        ? "Your Bitcoin Deepa account is connected to a different CeyPass account. Contact support in the bot chat and we'll sort it out."
        : "The CeyPass account for this Telegram account is already used by another Bitcoin Deepa account. Contact support in the bot chat and we'll sort it out.";
  } else {
    art = (
      <div className="flex items-center gap-4 py-3" data-testid="ceypass-link-art" aria-hidden>
        <BitcoinDeepaAppIcon size={64} />
        <ArrowLeftRight className="text-ink3 size-8" strokeWidth={2} />
        <CeyPassAppIcon size={64} />
      </div>
    );
    title = reconnect ? "Connect CeyPass again" : "Connect CeyPass to continue";
    message = !reconnect
      ? "Bitcoin Deepa now uses CeyPass, your Ceylon Cash account, to keep your account safe. Connect it once to keep going."
      : login?.reason === "telegram_removed"
        ? "This Telegram account is no longer on your CeyPass. Connect CeyPass again to add it back and keep going."
        : "Bitcoin Deepa lost access to your CeyPass account. Connect it again to keep going.";
    action = connectButton();
  }

  return (
    <StatusScreen
      art={art}
      title={title}
      actions={
        <>
          <GatedAccount />
          {error && (
            <p role="alert" className="text-loss text-center text-[13px] font-semibold">
              {error}
            </p>
          )}
          {action}
          {connect.openedInBrowser && reason !== "on_hold" && reason !== "unavailable" && (
            // CeyPass opened in the phone's browser (passkeys work there)
            <>
              <p className="text-ink3 text-center text-[13px] leading-4 font-semibold">
                Finish connecting in your browser, then come back here.
              </p>
              <Button
                variant="text"
                size="text"
                loading={finishCheck === "checking"}
                disabled={finishCheck === "checking"}
                onClick={() => {
                  haptic.impact("light");
                  setFinishCheck("checking");
                  void connect
                    .checkNow()
                    .catch(() => false)
                    .then((connected) => {
                      if (!connected) haptic.notify("warning");
                      setFinishCheck(connected ? "idle" : "not_yet");
                    });
                }}
              >
                I&apos;ve finished
              </Button>
              {finishCheck === "not_yet" && (
                <p
                  role="status"
                  className="text-ink3 text-center text-[13px] leading-4 font-semibold"
                >
                  Not connected yet. Finish in your browser, or tap Connect CeyPass to start again.
                </p>
              )}
            </>
          )}
          {!inMiniApp ? (
            // The web: they may have no Telegram; signing out is the way off this screen
            <>
              {reason === "on_hold" && (emailSupport || supportChat)}
              {logOut.isError && (
                <p role="alert" className="text-loss text-center text-[13px] font-semibold">
                  Couldn&apos;t log out. Try again.
                </p>
              )}
              <Button
                variant="secondary"
                loading={logOut.isPending}
                disabled={logOut.isPending}
                onClick={() => {
                  haptic.impact("light");
                  logOut.mutate();
                }}
              >
                Log out
              </Button>
            </>
          ) : reason === "on_hold" ? (
            // The Mini App on hold: the bot chat is only where support is, not a way to keep using it
            supportChat
          ) : (
            <>
              <p className="text-ink3 mt-1 text-center text-[13px] leading-4 font-semibold">
                You can still use Bitcoin Deepa in the bot chat
              </p>
              {botChat}
            </>
          )}
        </>
      }
    >
      {message}
    </StatusScreen>
  );
}
