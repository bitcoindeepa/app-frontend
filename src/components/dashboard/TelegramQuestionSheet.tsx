"use client";

import { useEffect, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { ArrowLeftRight } from "lucide-react";
import { BitcoinDeepaAppIcon, TelegramAppIcon } from "@/components/ui/app-icons";
import {
  useAnswerTelegramQuestion,
  useTelegramLinkStartParam,
  useUserMe,
} from "@/hooks/query/useUserMe";
import { useCreateWebWallet } from "@/hooks/query/useWallets";
import { miniAppUrl } from "@/lib/constants";
import { openMiniApp } from "@/lib/open-mini-app";
import { haptic, usePlatform } from "@/platform";
import { telegramStep } from "@/lib/telegram-step";

/**
 * Web only: a member the backend wants to ask (`GET /user/me`
 * `telegram_question: "pending"`, e.g. someone who signed in with CeyPass and
 * may also have a Telegram account here) is asked once whether they already
 * use Bitcoin Deepa in Telegram. Opening the Mini App once links the two (the
 * backend only merges them when one side holds nothing; otherwise support
 * sorts it out), so the copy promises a link, not a merge. Either answer goes to the backend and the question never shows again.
 * A tap outside doesn't close it (it's easy to miss the question that way);
 * the close button or a swipe does, and it asks again next visit.
 * The wallet's "Link your Telegram wallet" step stays until they link, so
 * closing this (or "Yes") doesn't lose it; "No" hides both. Showing this
 * marks the member as asked on this device, so the step appears even when
 * they answer here before the wallet's card has loaded, or on another page.
 * "No" is their choice of a web wallet, so a member without one gets it
 * right away (`POST /wallets/web`); if that fails, the wallet's "Set up your
 * wallet" card still offers it.
 */
export function TelegramQuestionSheet() {
  const platform = usePlatform();
  const { data: me } = useUserMe();
  const answer = useAnswerTelegramQuestion();
  const createWebWallet = useCreateWebWallet();
  const [dismissed, setDismissed] = useState(false);
  const showing = platform.kind === "web" && me?.telegram_question === "pending";
  const memberId = me?.id;
  useEffect(() => {
    if (showing && memberId) telegramStep.markAsked(memberId);
  }, [showing, memberId]);
  // Same one-time ticket as the wallet's step (see GetStartedCard)
  const linkTicket = useTelegramLinkStartParam(showing && !dismissed);
  if (platform.kind !== "web" || me?.telegram_question !== "pending") return null;

  return (
    <Sheet
      open={!dismissed}
      // Closing without answering: ask again next visit
      onOpenChange={(next) => setDismissed(!next)}
      title="Telegram"
      keepOpenOnOutsidePress
      footer={
        <div className="flex flex-col gap-2">
          <a
            href={miniAppUrl(linkTicket.startParam)}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants()}
            onClick={(e) => {
              haptic.impact("medium");
              answer.mutate("yes");
              openMiniApp(e, platform.isMobileDevice, linkTicket.startParam);
              linkTicket.used();
            }}
          >
            Yes, open Telegram
          </a>
          <Button
            variant="secondary"
            onClick={() => {
              haptic.impact("light");
              // Also hides the "Link your Telegram wallet" step on the wallet
              telegramStep.markNo(me.id);
              answer.mutate("no");
              if (me.wallet_status === "none") createWebWallet.mutate();
            }}
          >
            No
          </Button>
        </div>
      }
    >
      <div className="flex flex-col items-center gap-2 px-6 pt-1 pb-2 text-center">
        <div className="flex items-center gap-4 py-3" aria-hidden>
          <TelegramAppIcon size={64} />
          <ArrowLeftRight className="text-ink3 size-8" strokeWidth={2} />
          <BitcoinDeepaAppIcon size={64} />
        </div>
        <h2 className="mt-1 text-[20px] leading-6">Already use Bitcoin Deepa in Telegram?</h2>
        <p className="text-ink2 text-[14px] leading-5">
          Open Bitcoin Deepa in Telegram once to link the two.
        </p>
      </div>
    </Sheet>
  );
}
