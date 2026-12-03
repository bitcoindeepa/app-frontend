"use client";

import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { BigEmoji } from "@/components/dashboard/trade/parts";
import { userMeOptions } from "@/hooks/query/useUserMe";
import { startCeyPassLogin, startWebLogin } from "@/lib/auth";
import { usePlatform } from "@/platform";

/**
 * The bot hasn't linked this user to our session yet (401 relogin_required),
 * e.g. the first wallet action after this update. A new login links them:
 * in the Mini App by reopening it (fresh launch data), on the web with
 * "Log In with Telegram", which comes back to this page. A member who joined
 * with CeyPass has no Telegram: they sign in with CeyPass again instead (a
 * Telegram login would be another account), which creates their wallet if it
 * wasn't made the first time.
 */
export function ReloginPrompt({
  open,
  onOpenChange,
  action = "send",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the user is doing, for the copy: "send" or "pay" */
  action?: "send" | "pay";
}) {
  const platform = usePlatform();
  const inTelegram = platform.kind === "telegram";
  // Only what the dashboard already loaded (the header reads it): no request of its own
  const { data: me } = useQuery({ ...userMeOptions(), enabled: false });
  const viaCeyPass = !inTelegram && me?.telegram_id === null;
  const loginName = viaCeyPass ? "CeyPass" : "Telegram";
  const returnTo =
    typeof window === "undefined" ? "/" : window.location.pathname + window.location.search;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={inTelegram ? `Reopen to ${action}` : `Log in to ${action}`}
      footer={
        inTelegram ? (
          <Button onClick={() => platform.close()}>Close the app</Button>
        ) : (
          <Button
            onClick={() => (viaCeyPass ? startCeyPassLogin(returnTo) : startWebLogin(returnTo))}
          >
            Log in with {loginName}
          </Button>
        )
      }
    >
      <div className="flex flex-col items-center gap-2 px-6 pb-4 text-center">
        <BigEmoji src="/emoji/animated/id-card.webp" size={84} />
        <h2 className="text-[22px] leading-7">Connect your wallet</h2>
        <p className="text-ink2 text-[14px] leading-5">
          {inTelegram
            ? `Close the app and open it again from the bot to connect your wallet, then ${action} again.`
            : `Log in with ${loginName} once more to connect your wallet, then ${action} again.`}
        </p>
      </div>
    </Sheet>
  );
}
