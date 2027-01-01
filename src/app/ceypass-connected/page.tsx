"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BigEmoji, StatusScreen, SuccessCheck } from "@/components/auth/StatusScreen";
import { buttonVariants } from "@/components/ui/button";
import { ceyPassConnectMessage } from "@/lib/auth";
import { TELEGRAM_MINI_APP_URL } from "@/lib/constants";

/** This browser's ?ceypass_error= code, as user-facing text */
function errorMessage(code: string, fromWeb: boolean): string {
  if (fromWeb) {
    switch (code) {
      case "cancelled":
        return "Connecting was cancelled. Go back to Bitcoin Deepa and link Telegram again.";
      case "telegram_not_linked":
        return "Your Telegram account wasn't added to your CeyPass. Go back to Bitcoin Deepa, link Telegram again and keep “Link Telegram” ticked.";
      case "signed_out":
        return "Your Bitcoin Deepa session in Telegram ended. Go back to Bitcoin Deepa and link Telegram again.";
      default:
        return ceyPassConnectMessage(code);
    }
  }
  switch (code) {
    case "cancelled":
      return "Connecting was cancelled. Go back to Telegram to try again.";
    case "telegram_not_linked":
      return "Your Telegram account wasn't added to your CeyPass, so Bitcoin Deepa in Telegram is still locked. Go back to Telegram, tap Connect CeyPass and keep “Link Telegram” ticked.";
    case "signed_out":
      return "Your Bitcoin Deepa session in Telegram ended. Open Bitcoin Deepa in Telegram again and try again.";
    default:
      return ceyPassConnectMessage(code);
  }
}

/**
 * Where a CeyPass connect started in the Mini App ends: it ran in the phone's
 * browser (Telegram's webview can't use passkeys), which has no session of
 * this member, so this page only says how it went and sends them back to
 * Telegram, where the Mini App picks it up (useConnectCeyPass). With
 * ?from=web they opened the Mini App from the web's "Link your Telegram
 * wallet", so it sends them back to the web app instead.
 */
function Content() {
  const params = useSearchParams();
  const error = params.get("ceypass_error");
  const fromWeb = params.get("from") === "web";
  const back = fromWeb ? (
    <Link href="/dashboard?tab=wallet" className={buttonVariants()}>
      Back to Bitcoin Deepa
    </Link>
  ) : (
    <a href={TELEGRAM_MINI_APP_URL} className={buttonVariants()}>
      Back to Telegram
    </a>
  );
  if (error !== null || params.get("ceypass") !== "connected") {
    return (
      <StatusScreen
        art={<BigEmoji src="/emoji/animated/cross-mark.webp" />}
        title={
          error === "telegram_not_linked" ? "Telegram wasn't added" : "CeyPass wasn't connected"
        }
        actions={back}
      >
        {errorMessage(error ?? "", fromWeb)}
      </StatusScreen>
    );
  }
  return (
    <StatusScreen art={<SuccessCheck />} title="CeyPass connected" actions={back}>
      {fromWeb
        ? "Go back to Bitcoin Deepa to carry on."
        : "Close this page and go back to Bitcoin Deepa in Telegram to carry on."}
    </StatusScreen>
  );
}

export default function CeyPassConnectedPage() {
  return (
    <Suspense>
      <Content />
    </Suspense>
  );
}
