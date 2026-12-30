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
import { onIdentityChange, walletJoinErrorMessage } from "@/lib/auth";
import { CeyPassGate } from "@/components/auth/CeyPassGate";
import { Analytics } from "@/components/analytics/Analytics";
import { useResetOnWalletPick } from "@/hooks/query/useWallets";
import { PushSync } from "@/components/push/PushSync";
import { AppLockBoundary } from "@/components/passkey/AppLockBoundary";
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
  if (!browserQueryClient) {
    const client = makeQueryClient();
    browserQueryClient = client;
    // Signed out (logout, a 401, an expired session) or signed in as someone
    // else in this tab (e.g. passkey sign-in, no page load): drop everything
    // cached for the previous account before the new session renders, so
    // its profile, balances or bank accounts never show to the next one.
    onIdentityChange(() => clearPrivateCache(client));
  }
  return browserQueryClient;
}

function clearPrivateCache(client: QueryClient) {
  // Stop in-flight requests first: a late answer for the previous account
  // must not land in the fresh cache
  void client.cancelQueries();
  client.getQueryCache().clear();
  // Finished mutations hold the previous account's inputs and answers. A
  // running one (e.g. the Mini App signing in again) is left to finish.
  const mutations = client.getMutationCache();
  for (const m of mutations.getAll()) {
    if (m.state.status !== "pending") mutations.remove(m);
  }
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
          {/* Web / PWA: this device's push subscription follows the member */}
          <PushSync />
          <ToastProvider>
            <BotWalletOnLaunch />
            <OfflineBanner />
            {/* Mini App: replaces the app while CeyPass is required and not connected.
                Outside the passkey lock: an on-hold member can't call the passkey routes,
                so the lock would keep them from the screen that says why */}
            <CeyPassGate>
              {/* Every route, not only /dashboard: verification and payment
                  pages show the member's data too */}
              <AppLockBoundary>{children}</AppLockBoundary>
            </CeyPassGate>
            {/* Beside both (the gate's screens confirm too): while locked,
                PasskeyLock makes its dialog inert like anything else in <body> */}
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
