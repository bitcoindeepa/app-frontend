"use client";

import { Button } from "@/components/ui/button";
import { useCancelPlan } from "@/components/dashboard/plans/useCancelPlan";
import { useCancelSale } from "@/components/dashboard/sell/SellApproval";
import { stripFrequencySuffix } from "@/components/dashboard/wallet/PlanSummaryCard";
import { useSellOrders, type SellOrder } from "@/hooks/query/useSell";
import { useSubscriptionCurrent } from "@/hooks/query/useSubscriptionCurrent";
import { useWalletMetrics } from "@/hooks/query/useWalletMetrics";
import { fmtLkrCurrency, fmtSatsUnit } from "@/lib/formatters";

/** A sale that can still be cancelled (nothing sold yet) */
const cancellable = (order: SellOrder) =>
  order.status === "COLLECTING" || order.status === "QUOTED";

/**
 * What a member behind the CeyPass gate can still do in the app (the backend
 * keeps these routes open for them): see their balance, cancel their plan so
 * PayHere stops charging, and cancel a sale that isn't paid yet. Each part
 * hides while loading or when its call fails.
 */
export function GatedAccount() {
  const { isLoading, balanceAvailable, summary, totalSats, totalLkr } = useWalletMetrics();
  const { data: subscription } = useSubscriptionCurrent();
  const { data: orders } = useSellOrders();
  const { cancel: cancelPlan, cancelling } = useCancelPlan();
  const sale = orders?.find(cancellable);
  const showBalance = !isLoading && !!summary && balanceAvailable;
  const activePlan = subscription?.isActive ? subscription : null;

  if (!showBalance && !activePlan && !sale) return null;

  return (
    <section
      aria-label="Your account"
      className="bg-card shadow-card mb-2 flex flex-col gap-3 rounded-xl px-4 py-3.5"
    >
      {showBalance && (
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-ink2 text-[14px] font-semibold">Your balance</span>
          <span className="num text-right text-[15px] font-semibold">
            {fmtSatsUnit(totalSats)}
            <span className="text-ink3 block text-[13px]">{fmtLkrCurrency(totalLkr)}</span>
          </span>
        </div>
      )}
      {activePlan && (
        <Button
          variant="secondary"
          className="text-loss"
          loading={cancelling}
          disabled={cancelling}
          onClick={() => void cancelPlan(stripFrequencySuffix(activePlan.planName))}
        >
          Cancel my plan
        </Button>
      )}
      {sale && <CancelSale order={sale} />}
    </section>
  );
}

function CancelSale({ order }: { order: SellOrder }) {
  const { cancel, mutation } = useCancelSale(order.id);
  return (
    <Button
      variant="secondary"
      className="text-loss"
      loading={mutation.isPending}
      disabled={mutation.isPending}
      onClick={() => void cancel()}
    >
      Cancel my sale of {fmtSatsUnit(order.sats)}
    </Button>
  );
}
