"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { buttonVariants } from "@/components/ui/button";
import { TelegramAppIcon } from "@/components/ui/app-icons";
import { ListRow } from "@/components/ui/section";
import { useTelegramLinkStartParam, useUserMe } from "@/hooks/query/useUserMe";
import { miniAppUrl } from "@/lib/constants";
import { openMiniApp } from "@/lib/open-mini-app";
import { queryKeys } from "@/lib/query-keys";
import { haptic, usePlatform } from "@/platform";

/**
 * Web only, while the member has no Telegram: "Link" opens the Mini App with
 * the same one-time ticket as the wallet's "Link your Telegram wallet" step.
 * Always here, so a member who answered "No" to "Already use Bitcoin Deepa in
 * Telegram?" (which hides that step for good) can still link later. Coming
 * back to this tab reads `/user/me` and the wallets again; once linked the
 * row goes away.
 */
export function TelegramLinkRow() {
  const platform = usePlatform();
  const { data: me } = useUserMe();
  const queryClient = useQueryClient();
  const shown = platform.kind === "web" && !!me && me.telegram_id == null;
  const linkTicket = useTelegramLinkStartParam(shown);

  useEffect(() => {
    if (!shown) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.userMe });
      void queryClient.invalidateQueries({ queryKey: queryKeys.wallets });
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [shown, queryClient]);

  if (!shown) return null;
  return (
    <ListRow
      icon={<TelegramAppIcon size={26} />}
      title="Telegram"
      subtitle="Use Bitcoin Deepa in Telegram too"
      after={
        <a
          href={miniAppUrl(linkTicket.startParam)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Link Telegram"
          className={buttonVariants({ size: "sm" })}
          onClick={(e) => {
            haptic.impact("light");
            openMiniApp(e, platform.isMobileDevice, linkTicket.startParam);
            linkTicket.used();
          }}
        >
          Link
        </a>
      }
    />
  );
}
