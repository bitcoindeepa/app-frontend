"use client";

import { environmentManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HapticsLayer, PlatformProvider, usePlatform } from "@/platform";
import { useRegisterUser } from "@/hooks/useRegisterUser";
import { ToastProvider } from "@/components/ui/toast";
import { ConfirmHost } from "@/components/ui/confirm-dialog";
import { OfflineBanner } from "@/components/offline-banner";
import { SwipeClickGuard } from "@/components/swipe-click-guard";
import { useBotWalletInit } from "@/hooks/useBotWalletInit";
import { useToast } from "@/components/ui/toast";
import { TELEGRAM_BOT_URL } from "@/lib/constants";
import { walletJoinErrorMessage } from "@/lib/auth";
import { CeyPassGate } from "@/components/auth/CeyPassGate";
import { Analytics } from "@/components/analytics/Analytics";
import { useResetOnWalletPick } from "@/hooks/query/useWallets";
import { useResetOnMemberChange } from "@/hooks/useResetOnMemberChange";
import { PushSync } from "@/components/push/PushSync";
import ThemeProvider from "./theme";

// Signs the Telegram user in on launch (and after the session ends),
// whichever route it lands on. The login also registers them.
function RegisterUserOnLaunch() {
  useRegisterUser();
  return null;
}

// Creates the bot wallet in the background for users who never started the
// bot. Needs the toast provider (the "Open the bot" nudge).
function BotWalletOnLaunch() {
  const toast = useToast();
  const platform = usePlatform();
  useBotWalletInit(
    () =>
      toast({
        title: "Get updates from the bot",
        description: (
          <button
            type="button"
            className="text-primary font-semibold underline"
            onClick={() => platform.openTelegramLink(TELEGRAM_BOT_URL)}
          >
            Open the bot and press Start
          </button>
        ),
        timeout: 15_000,
      }),
    // The login couldn't join their Telegram wallet to their app wallet
    (code) => {
      const notice = walletJoinErrorMessage(code);
      if (notice) toast({ ...notice, timeout: 15_000 });
    }
  );
  return null;
}

/** This tab picked another wallet: drop the old one's data */
function WalletPickReset() {
  useResetOnWalletPick();
  return null;
}

/** Another member signed in on this page (the last one's session ended): start clean */
function MemberChangeReset() {
  useResetOnMemberChange();
  return null;
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      // Don't refetch on every mount/focus; data is fresh for a minute.
      queries: { staleTime: 60 * 1000 },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

// TanStack's Next.js setup: a new client per server render, one shared client
// in the browser (kept even if React throws away a suspended first render).
function getQueryClient() {
  if (environmentManager.isServer()) return makeQueryClient();
  browserQueryClient ??= makeQueryClient();
  return browserQueryClient;
}

export default function Providers({ children }: { children: React.ReactNode }) {
  const queryClient = getQueryClient();
  return (
    <PlatformProvider>
      <SwipeClickGuard />
      {/* A haptic for every tap: Telegram, Android vibration, iOS web via ios-haptics */}
      <HapticsLayer />
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          {/* Needs the query client (useSession). */}
          <RegisterUserOnLaunch />
          <WalletPickReset />
          <MemberChangeReset />
          {/* Web / PWA: this device's push subscription follows the member */}
          <PushSync />
          <ToastProvider>
            <BotWalletOnLaunch />
            <OfflineBanner />
            {/* Mini App: replaces the app while CeyPass is required and not connected */}
            <CeyPassGate>{children}</CeyPassGate>
            <ConfirmHost />
            {/* Consent and page views for GA, PostHog and the Meta Pixel; the
                banner itself is in the dashboard layout, under the passkey lock */}
            <Analytics />
          </ToastProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </PlatformProvider>
  );
}
