"use client";

import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { BigEmoji } from "@/components/auth/StatusScreen";
import { useAnswerTelegramQuestion, useUserMe } from "@/hooks/query/useUserMe";
import { TELEGRAM_MINI_APP_URL } from "@/lib/constants";
import { openMiniApp } from "@/lib/open-mini-app";
import { haptic, usePlatform } from "@/platform";

/**
 * Web only: a member the backend wants to ask (`GET /user/me`
 * `telegram_question: "pending"`, e.g. someone who signed in with CeyPass and
 * may also have a Telegram account here) is asked once whether they already
 * use Bitcoin Deepa in Telegram. Opening the Mini App once links the two (the
 * backend only merges them when one side holds nothing; otherwise support
 * sorts it out), so the copy promises a link, not a merge. Either answer goes to the backend and the question never shows again;
 * closing the sheet without answering hides it until the next visit.
 */
export function TelegramQuestionSheet() {
  const platform = usePlatform();
  const { data: me } = useUserMe();
  const answer = useAnswerTelegramQuestion();
  const [dismissed, setDismissed] = useState(false);
  if (platform.kind !== "web" || me?.telegram_question !== "pending") return null;

  return (
    <Sheet
      open={!dismissed}
      // Closing without answering: ask again next visit
      onOpenChange={(next) => setDismissed(!next)}
      title="Telegram"
      footer={
        <div className="flex flex-col gap-2">
          <a
            href={TELEGRAM_MINI_APP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants()}
            onClick={(e) => {
              haptic.impact("medium");
              answer.mutate("yes");
              openMiniApp(e, platform.isMobileDevice);
            }}
          >
            Yes, open Telegram
          </a>
          <Button
            variant="secondary"
            onClick={() => {
              haptic.impact("light");
              answer.mutate("no");
            }}
          >
            No
          </Button>
        </div>
      }
    >
      <div className="flex flex-col items-center gap-2 px-6 pt-1 pb-2 text-center">
        <BigEmoji src="/emoji/animated/id-card.webp" />
        <h2 className="mt-1 text-[20px] leading-6">Already use Bitcoin Deepa in Telegram?</h2>
        <p className="text-ink2 text-[14px] leading-5">
          Open Bitcoin Deepa in Telegram once to link the two.
        </p>
      </div>
    </Sheet>
  );
}
