"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Card } from "@/components/ui/card";
import { Emoji } from "@/components/ui/emoji";
import { Progress } from "@/components/ui/progress";
import { Section } from "@/components/ui/section";
import { useSheets } from "@/components/dashboard/sheets";
import { useBankAccounts } from "@/hooks/query/useBankAccounts";
import { useUser } from "@/hooks/useUser";
import {
  ceyPassConnected,
  useAnswerTelegramQuestion,
  useTelegramLinkStartParam,
  useUserMe,
} from "@/hooks/query/useUserMe";
import { useSession } from "@/hooks/useSession";
import { TelegramAppIcon } from "@/components/ui/app-icons";
import { miniAppUrl } from "@/lib/constants";
import { openMiniApp } from "@/lib/open-mini-app";
import { queryKeys } from "@/lib/query-keys";
import { telegramStep } from "@/lib/telegram-step";
import { useCeyPassKyc, useConnectCeyPass } from "@/hooks/query/useCeyPass";
import { useCreateWebWallet } from "@/hooks/query/useWallets";
import { useToast } from "@/components/ui/toast";
import { ceyPassConnectMessage } from "@/lib/auth";
import { FetchyError } from "@/lib/fetchy";
import { UsernameSheet } from "@/components/dashboard/settings/UsernameSheet";
import { haptic, usePlatform } from "@/platform";

const COUNTS = ["", "One", "Two", "Three", "Four", "Five", "Six"];

function title(done: number, total: number): string {
  const left = total - done;
  if (done === 0) return `${COUNTS[total]} steps to get set up`;
  if (left === 1) return "Almost there, 1 to go";
  if (done * 2 >= total) return `Halfway there, ${left} to go`;
  return `Nice start, ${left} to go`;
}

interface Step {
  label: string;
  sub: string;
  img?: string;
  icon?: ReactNode;
  done: boolean;
  go: () => void;
  /** Opens this link (the Mini App) instead of running `go` */
  telegram?: boolean;
}

/** CeyPass sends them back here, where CeyPassRow shows how it went */
const CEYPASS_RETURN_TO = "/dashboard/profile";

/** Onboarding checklist on the wallet; hidden once every step is done. */
export function GetStartedCard({ hasSats }: { hasSats: boolean }) {
  const router = useRouter();
  const { openTrade, openAddBank } = useSheets();
  const { kycStatus } = useUser();
  const { current: bankAccount, isLoading: bankLoading } = useBankAccounts();
  const { data: me, isLoading: meLoading } = useUserMe();
  const [claiming, setClaiming] = useState(false);
  const ceyPassKyc = useCeyPassKyc();
  const connectCeyPass = useConnectCeyPass();
  const toast = useToast();
  const platform = usePlatform();
  const queryClient = useQueryClient();
  const answerTelegram = useAnswerTelegramQuestion();
  const createWebWallet = useCreateWebWallet();

  // Web only: a member who joined on the web may already have a Bitcoin Deepa
  // wallet in Telegram. Opening the Mini App once links the two, so it comes
  // first: other steps done here first give the web account data of its own,
  // and then the backend can't join the two by itself.
  const linked = me?.telegram_id != null;
  const memberId = me?.id;
  const asked = me?.telegram_question === "pending";
  // The popup's "Yes" also closes the question: the step stays until they
  // link, and only "I don't use Telegram" (here or in the popup) hides it
  const showTelegram =
    platform.kind === "web" &&
    !!memberId &&
    !telegramStep.saidNo(memberId) &&
    (asked || telegramStep.wasAsked(memberId));
  useEffect(() => {
    if (asked && memberId) telegramStep.markAsked(memberId);
  }, [asked, memberId]);
  // They link in Telegram and come back to this tab: read /user/me again then
  const waitingForTelegram = showTelegram && !linked;
  // The Mini App opens with a one-time ticket, so that launch can tell this
  // member when their Telegram wallet uses another CeyPass account
  const linkTicket = useTelegramLinkStartParam(waitingForTelegram);
  const { logout } = useSession();
  const [hintClosed, setHintClosed] = useState(false);
  const otherCeyPass =
    waitingForTelegram &&
    me?.telegram_link?.status === "other_ceypass" &&
    !hintClosed &&
    !!memberId &&
    !telegramStep.hintDismissed(memberId)
      ? me.telegram_link
      : null;
  useEffect(() => {
    if (!waitingForTelegram) return;
    const refresh = () => {
      if (document.visibilityState === "visible") {
        void queryClient.invalidateQueries({ queryKey: queryKeys.userMe });
      }
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [waitingForTelegram, queryClient]);

  // Don't flash the card for members who are already set up.
  if (kycStatus === undefined || bankLoading || meLoading) return null;

  const steps: Step[] = [
    ...(showTelegram
      ? [
          {
            label: "Link your Telegram wallet",
            sub: "Already use Bitcoin Deepa in Telegram? Open it once to link",
            icon: <TelegramAppIcon size={30} />,
            done: linked,
            go: () => {},
            telegram: true,
          },
        ]
      : []),
    // Only while verification runs on CeyPass: connects the Ceylon Cash account
    // (CeyPass's own pages ask for the email), which it needs. A member who is
    // verified already doesn't need it
    ...(ceyPassKyc
      ? [
          {
            label: "Confirm your email",
            sub: "Needed once to verify your identity",
            img: "/emoji/animated/id-card.webp",
            done: ceyPassConnected(me) || kycStatus === "APPROVED",
            go: () => {
              if (connectCeyPass.isPending || connectCeyPass.isSuccess) return;
              connectCeyPass.mutate(CEYPASS_RETURN_TO, {
                onError: (e) => {
                  // A locked web app shows the passkey lock; they tap again once unlocked
                  if (e instanceof FetchyError && e.code === "passkey_required") return;
                  haptic.notify("error");
                  toast({
                    type: "error",
                    title: "Couldn't confirm your email",
                    description: ceyPassConnectMessage(
                      e instanceof FetchyError ? (e.code ?? "") : ""
                    ),
                  });
                },
              });
            },
          },
        ]
      : []),
    {
      label: "Verify your identity",
      sub: "Needed once before you buy or sell",
      img: "/emoji/animated/id-card.webp",
      done: kycStatus === "APPROVED",
      go: () => router.push("/verification"),
    },
    {
      label: "Get your first sats",
      sub: "Buy any amount, or start a plan",
      img: "/emoji/coins.webp",
      done: hasSats,
      go: () => openTrade("buy"),
    },
    {
      label: "Add a bank account",
      sub: "Where your rupees go when you sell",
      img: "/emoji/wallet.webp",
      done: !!bankAccount,
      // The form needs a verified identity: send unverified members there first.
      go: () => (kycStatus === "APPROVED" ? openAddBank() : router.push("/verification")),
    },
    {
      label: "Set up your username",
      sub: "So others can send you sats",
      img: "/emoji/community.webp",
      done: !!me?.username,
      go: () => setClaiming(true),
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;

  return (
    <Section title="Get started">
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-2.5 px-4 pt-3.5 pb-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[16px] leading-[18px] font-semibold">
              {title(doneCount, steps.length)}
            </span>
            <span className="text-ink3 shrink-0 text-[13px] leading-4">
              {doneCount} of {steps.length} done
            </span>
          </div>
          <Progress
            value={(doneCount / steps.length) * 100}
            label={`${doneCount} of ${steps.length} setup steps done`}
          />
        </div>
        {steps.map((s) => {
          const rowClass =
            "press before:bg-line relative flex min-h-14 w-full items-center gap-3 border-0 bg-transparent px-4 py-3 text-left before:absolute before:top-0 before:right-0 before:left-[58px] before:h-px active:scale-100!";
          const content = (
            <>
              <span
                className={cn(
                  "mx-[5px] flex size-[26px] shrink-0 items-center justify-center rounded-full border-2 transition-all duration-300",
                  s.done ? "animate-pop border-success bg-success text-card" : "border-line"
                )}
              >
                {s.done && (
                  <svg
                    className="size-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                )}
              </span>
              <span className="flex min-w-0 grow flex-col gap-1 pl-0.5">
                <span
                  className={cn(
                    "text-[16px] leading-[18px] font-semibold",
                    s.done && "text-ink3 line-through"
                  )}
                >
                  {s.label}
                </span>
                <span className="text-ink3 truncate text-[13px] leading-4">{s.sub}</span>
              </span>
              {!s.done && (s.icon ?? (s.img ? <Emoji src={s.img} size={30} /> : null))}
            </>
          );
          if (s.telegram && !s.done) {
            return (
              <div key={s.label}>
                <a
                  href={miniAppUrl(linkTicket.startParam)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={rowClass}
                  onClick={(e) => {
                    haptic.impact("light");
                    // No answer here: the step stays until they actually link
                    openMiniApp(e, platform.isMobileDevice, linkTicket.startParam);
                    linkTicket.used();
                  }}
                >
                  {content}
                </a>
                {otherCeyPass && (
                  <div
                    role="status"
                    className="bg-chip mx-4 mb-2.5 ml-[58px] flex flex-col gap-2 rounded-xl px-3 py-2.5"
                  >
                    <p className="text-ink2 text-[13px] leading-[18px]">
                      Your Telegram wallet uses a different CeyPass account
                      {otherCeyPass.email_hint ? ` (${otherCeyPass.email_hint})` : ""}. Sign out and
                      sign in with that one to see your wallet.
                    </p>
                    <div className="flex gap-4">
                      <button
                        type="button"
                        onClick={() => {
                          haptic.impact("medium");
                          logout(false).catch(() => {
                            haptic.notify("error");
                          });
                        }}
                        className="text-ink border-0 bg-transparent p-0 text-[13px] leading-4 font-semibold underline underline-offset-2"
                      >
                        Sign out
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          haptic.impact("light");
                          if (memberId) telegramStep.dismissHint(memberId);
                          setHintClosed(true);
                        }}
                        className="text-ink3 border-0 bg-transparent p-0 text-[13px] leading-4 underline underline-offset-2"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}
                <div className="-mt-2 pb-2.5 pl-[58px]">
                  <button
                    type="button"
                    onClick={() => {
                      haptic.impact("light");
                      if (memberId) telegramStep.markNo(memberId);
                      answerTelegram.mutate("no");
                      // Same as the popup's "No": their choice of a web wallet
                      if (me?.wallet_status === "none") createWebWallet.mutate();
                    }}
                    className="text-ink3 border-0 bg-transparent p-0 text-[12px] leading-4 underline underline-offset-2"
                  >
                    I don&apos;t use Telegram
                  </button>
                </div>
              </div>
            );
          }
          return (
            <button
              key={s.label}
              type="button"
              disabled={s.done}
              onClick={() => {
                haptic.impact("light");
                s.go();
              }}
              className={rowClass}
            >
              {content}
            </button>
          );
        })}
      </Card>
      <UsernameSheet open={claiming} onOpenChange={setClaiming} />
    </Section>
  );
}
