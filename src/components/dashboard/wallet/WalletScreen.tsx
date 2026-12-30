"use client";

import { TotalValueCard } from "./TotalValueCard";
import { QuickActions } from "./QuickActions";
import { GetStartedCard } from "./GetStartedCard";
import { WalletSetupCard } from "./WalletSetup";
import { TelegramOfferCards } from "./TelegramOfferCard";
import { useWalletSetupNeeded } from "@/hooks/query/useWallets";
import { WalletSwitcher, usePlanWalletNote, useWalletSwitcherShown } from "./WalletSwitcher";
import { PlanSummaryCard } from "./PlanSummaryCard";
import { PerformanceGrid } from "./PerformanceGrid";
import { PortfolioChart } from "./PortfolioChart";
import { useWalletMetrics } from "@/hooks/query/useWalletMetrics";
import { useUser } from "@/hooks/useUser";
import { useBalanceVisible } from "@/hooks/useBalanceVisible";
import { useDisplayCurrency } from "@/hooks/useDisplayCurrency";
import { useSheets } from "@/components/dashboard/sheets";

/** The Wallet tab. `news` is the server-rendered carousel slot (off for now, see app/dashboard/page.tsx). */
export function WalletScreen({ news }: { news?: React.ReactNode }) {
  const { visible, toggle: toggleVisible } = useBalanceVisible();
  const { currency, toggle: toggleCurrency } = useDisplayCurrency();
  const { subscription, subscriptionLoading } = useUser();
  const { openCalculator } = useSheets();
  const planWalletNote = usePlanWalletNote(subscription?.walletId);
  const noWallet = useWalletSetupNeeded();
  const switcherShown = useWalletSwitcherShown();

  const {
    transactions,
    isLoading,
    totalLkr,
    totalSats,
    balanceAvailable,
    potSats,
    potLkr,
    dcaSpent,
    dcaFees,
    dcaSats,
    avgBtcPrice,
    avgBtcPriceUsd,
    changePercent,
    changeLkr,
    currentBtcPrice,
    currentBtcPriceUsd,
    currentValueLkr,
  } = useWalletMetrics({ withTransactions: true });

  const usdRate =
    currentBtcPriceUsd && currentBtcPrice ? currentBtcPriceUsd / currentBtcPrice : undefined;
  // The plan's own (it may pay into another wallet than this tab's); an
  // older backend doesn't say, so this wallet's latest plan charge
  const lastReward =
    subscription?.lastRewardAt !== undefined
      ? (subscription.lastRewardAt ?? undefined)
      : transactions
          ?.filter((tx) => tx.kind === "RECURRING" && tx.status.toUpperCase() === "SUCCESS")
          .at(-1)?.created_at;

  return (
    <div className="stagger flex w-full flex-col gap-5">
      <TotalValueCard
        totalLkr={totalLkr}
        totalSats={totalSats}
        potSats={potSats}
        potLkr={potLkr}
        balanceAvailable={balanceAvailable}
        noWallet={noWallet}
        // Web, several wallets: the balance is this tab's wallet's
        walletSwitch={switcherShown ? <WalletSwitcher /> : undefined}
        changePercent={changePercent}
        changeLkr={changeLkr}
        visible={visible}
        onToggleVisible={toggleVisible}
        currency={currency}
        onToggleCurrency={toggleCurrency}
        usdRate={usdRate}
        isLoading={isLoading}
        onOpenCalculator={openCalculator}
      />

      <QuickActions />

      {/* Web: Telegram accounts their CeyPass shares, added only if they choose */}
      <TelegramOfferCards />

      {/* Web, no wallet yet: Link Telegram, or Use a web wallet */}
      <WalletSetupCard />

      {!isLoading && <GetStartedCard hasSats={totalSats > 0} />}

      <PlanSummaryCard
        subscription={subscription}
        lastRewardAt={lastReward}
        isLoading={subscriptionLoading}
        walletNote={planWalletNote}
      />

      {news}

      <PerformanceGrid
        dcaSpent={dcaSpent}
        dcaFees={dcaFees}
        dcaSats={dcaSats}
        totalLkr={currentValueLkr}
        avgBtcPrice={avgBtcPrice}
        avgBtcPriceUsd={avgBtcPriceUsd}
        currentBtcPrice={currentBtcPrice}
        currentBtcPriceUsd={currentBtcPriceUsd}
        changePercent={changePercent}
        currency={currency}
        usdRate={usdRate}
        visible={visible}
        isLoading={isLoading}
      />

      <PortfolioChart
        transactions={transactions ?? []}
        currentBtcPrice={currentBtcPrice}
        visible={visible}
      />
    </div>
  );
}
