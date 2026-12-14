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
import { signInWithTelegram } from "@/hooks/useRegisterUser";
import { ceyPassConnectMessage } from "@/lib/auth";
import {
  ceyPassGateReason,
  clearCeyPassGate,
  getCeyPassGateSnapshot,
  getServerCeyPassGateSnapshot,
  subscribeCeyPassGate,
  type CeyPassGateReason,
  type CeyPassLoginResult,
} from "@/lib/ceypass-gate";
import { TELEGRAM_BOT_URL } from "@/lib/constants";
import { FetchyError } from "@/lib/fetchy";
import { haptic, usePlatform } from "@/platform";

/** Where CeyPass sends them back to after connecting from the gate */
export const GATE_RETURN_TO = "/dashboard?tab=wallet";
const RETURN_PATH = "/dashboard";

/**
 * Mini App only: while the backend requires CeyPass (lib/ceypass-gate.ts) and
 * this member hasn't connected it, a full-screen screen replaces the app:
 * connect it, try again (CeyPass unreachable), or contact support (that
 * CeyPass belongs to another account). The bot chat always stays open to them,
 * and so do their balance and cancelling their plan or an unpaid sale
 * (GatedAccount: the backend keeps those routes open for gated members).
 * Connecting comes back to the wallet with ?ceypass=connected (let them in) or
 * ?ceypass_error=<code> (shown on this screen). The web app is untouched.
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

  // Back from CeyPass: once per page load, then off the address
  useEffect(() => {
    if (!inMiniApp || handled.current) return;
    handled.current = true;
    const url = new URL(window.location.href);
    if (url.pathname !== RETURN_PATH) return;
    const connected = url.searchParams.get("ceypass") === "connected";
    const error = url.searchParams.get("ceypass_error");
    if (!connected && error === null) return;
    url.searchParams.delete("ceypass");
    url.searchParams.delete("ceypass_error");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    if (connected) {
      clearCeyPassGate();
      void queryClient.invalidateQueries();
      haptic.notify("success");
      toast({ type: "success", title: "CeyPass connected" });
    }
  }, [inMiniApp, queryClient, toast]);

  const reason = inMiniApp ? ceyPassGateReason(state, requiredByBackend) : null;
  if (!reason) return children;
  return (
    <GateScreen
      reason={reason}
      login={state.login}
      connectError={connectError}
      onConnectError={setConnectError}
    />
  );
}

function GateScreen({
  reason,
  login,
  connectError,
  onConnectError,
}: {
  reason: CeyPassGateReason;
  login: CeyPassLoginResult | null;
  connectError: string | null;
  onConnectError: (message: string | null) => void;
}) {
  const platform = usePlatform();
  const initDataRaw = platform.launch?.initDataRaw;
  const queryClient = useQueryClient();
  const connect = useConnectCeyPass();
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

  let title: string;
  let message: string;
  let art: React.ReactNode;
  let action: React.ReactNode = null;
  if (reason === "unavailable") {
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
    title = "Connect CeyPass to continue";
    message =
      "Bitcoin Deepa now uses CeyPass, your Ceylon Cash account, to keep your account safe. Connect it once to keep going.";
    action = (
      <Button
        loading={connect.isPending || connect.isSuccess}
        disabled={connect.isPending || connect.isSuccess}
        onClick={() => {
          haptic.impact("medium");
          onConnectError(null);
          connect.mutate(GATE_RETURN_TO, {
            onError: (e) => {
              haptic.notify("error");
              onConnectError(ceyPassConnectMessage(e instanceof FetchyError ? (e.code ?? "") : ""));
            },
          });
        }}
      >
        Connect CeyPass
      </Button>
    );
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
          <p className="text-ink3 mt-1 text-center text-[13px] leading-4 font-semibold">
            You can still use Bitcoin Deepa in the bot chat
          </p>
          {botChat}
        </>
      }
    >
      {message}
    </StatusScreen>
  );
}
