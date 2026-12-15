"use client";

import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Emoji } from "@/components/ui/emoji";
import { KeyValueList } from "@/components/ui/section";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { PageTitle } from "@/components/ui/page-title";
import { PlanCard } from "@/components/ui/plan-card";
import { ValueSkeleton } from "@/components/ui/value-skeleton";
import { WebBackButton } from "@/components/ui/back-button";
import { ChoosePlanSkeleton } from "@/components/skeletons/choose-plan";
import { KycRequiredNotice } from "@/components/dashboard/plans/KycRequiredNotice";
import { PLAN_CTA_BAR } from "@/components/dashboard/plans/plan-cta-bar";
import { GateNotice } from "@/components/dashboard/trade/DualAmount";
import {
  getPlanIconSrc,
  stripFrequencySuffix,
} from "@/components/dashboard/wallet/PlanSummaryCard";
import fetchy, { FetchyError } from "@/lib/fetchy";
import { usePayHereRedirect } from "@/lib/hooks";
import { estimateBuy } from "@/lib/buy";
import { fmtLkrCurrency, fmtSatsUnit } from "@/lib/formatters";
import { usePackages } from "@/hooks/query/usePackages";
import { queryKeys } from "@/lib/query-keys";
import { useBuyPrice } from "@/hooks/query/useBuy";
import { useUser } from "@/hooks/useUser";
import { useOffline } from "@/hooks/useOffline";
import { useSession } from "@/hooks/useSession";
import { useKycStatus } from "@/hooks/query/useKyc";
import { useWalletAtOpen, useWalletLoading } from "@/hooks/query/useWallets";
import { type CheckoutDetailField, checkoutDetailsMissing } from "@/hooks/query/useCheckoutDetails";
import { CheckoutDetailsForm } from "@/components/checkout/CheckoutDetailsForm";
import { haptic, useBackButton } from "@/platform";
import type { SubscriptionPlan } from "@/lib/types";

type PlanDuration = SubscriptionPlan["type"];

const DURATIONS = [
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
] as const;

const EMPTY_PLANS: SubscriptionPlan[] = [];

const perLabel = (type: PlanDuration) => (type === "weekly" ? "week" : "month");

/**
 * The plan picker. Rendered inside the dashboard layout, so the tab bar stays
 * visible: either directly as the Plans tab when the user has no plan
 * (`asTab`), or as the pushed /dashboard/plans/choose page (change plan).
 *
 * Changing plan is one checkout: the member picks the new plan and pays for
 * it (`switch: true`), and the backend retires the old plan only once that
 * first payment goes through. Abandoning the checkout leaves the old plan.
 */
export function ChoosePlanView({ asTab = false }: { asTab?: boolean }) {
  const { data: kyc, isLoading: kycLoading } = useKycStatus();
  const router = useRouter();
  const redirectToPayHereViaPage = usePayHereRedirect();
  const { status: sessionStatus } = useSession();
  const { subscription, subscriptionLoading } = useUser();
  const offline = useOffline();

  // null = not picked yet: follow the current plan's frequency (weekly otherwise).
  const [pickedDuration, setPickedDuration] = useState<PlanDuration | null>(null);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [payhereLinkLoading, setPayhereLinkLoading] = useState(false);
  // The checkout asked for details we don't have: the confirm sheet asks
  const [missing, setMissing] = useState<CheckoutDetailField[] | null>(null);
  const toast = useToast();
  const queryClient = useQueryClient();
  // The plan pays into the wallet shown when this page opened
  const shownWallet = useWalletAtOpen(true);
  const walletLoading = useWalletLoading(shownWallet);

  const { data: fetchedPackages, isLoading: packagesLoading } = usePackages();
  const packages = fetchedPackages ?? EMPTY_PLANS;
  // Plan charges are priced like buys (same fees, same BTC price): used for the estimate.
  const { data: price } = useBuyPrice();
  const feeBps = price
    ? price.paymentProcessorFeeBasisPoints + price.bitcoindeepaFeeBasisPoints
    : undefined;
  const feeText = feeBps !== undefined ? `${+(feeBps / 100).toFixed(2)}%` : undefined;

  // Without an active plan, /dashboard/plans renders this same picker, so
  // fall back to the wallet page instead.
  const goBack = () => router.push(subscription?.isActive ? "/dashboard/plans" : "/dashboard");
  // Once, above the early returns, so the native button stays up while loading.
  // As the Plans tab root there's nothing to go back to.
  useBackButton(goBack, !asTab);

  const currentPlan = useMemo(
    () =>
      subscription?.isActive ? packages.find((p) => p.id === subscription.packageId) : undefined,
    [packages, subscription]
  );
  // Whether this checkout is a switch: any active plan, even one whose package
  // isn't in the catalog. Keyed on the catalog match, a member whose package is
  // missing would be sent without `switch` and get 409 on every try.
  const switching = !!subscription?.isActive;

  const duration: PlanDuration = pickedDuration ?? currentPlan?.type ?? "weekly";

  const filteredPlans = useMemo(
    () => packages.filter((p) => p.type === duration),
    [packages, duration]
  );

  // Until the user taps one, the first plan of this frequency is selected (the
  // first one that isn't their current plan, when changing plans).
  const defaultPlan = filteredPlans.find((p) => p.id !== currentPlan?.id) ?? filteredPlans[0];
  const selectedPlan = packages.find((p) => p.id === selectedId) ?? defaultPlan;

  const estimateText = (plan: SubscriptionPlan) => {
    if (!price || feeBps === undefined) return plan.features?.[0] ?? "Bitcoin membership rewards";
    const { sats } = estimateBuy(
      plan.amount,
      price.paymentProcessorFeeBasisPoints,
      price.bitcoindeepaFeeBasisPoints,
      price.btcLkrPrice
    );
    return `≈ ${fmtSatsUnit(sats)} every ${perLabel(plan.type)} at today’s rate`;
  };

  const handleDurationChange = (d: PlanDuration) => {
    setPickedDuration(d);
    setSelectedId(undefined);
  };

  const handleContinue = () => {
    if (!selectedPlan || selectedPlan.id === currentPlan?.id) return;
    haptic.impact("light");
    setConfirmOpen(true);
  };

  const handleSubscribe = async () => {
    const plan = selectedPlan;
    if (!plan || plan.id === currentPlan?.id || sessionStatus !== "authenticated") return;

    haptic.impact("medium");

    try {
      setPayhereLinkLoading(true);
      // With an active plan this is a switch: the backend keeps the old plan
      // until the new one's first payment goes through.
      const result = await fetchy.post<
        { link?: string },
        { package_id: string; switch?: true; wallet_id?: string }
      >("/subscription/payhere-link", {
        package_id: plan.id,
        ...(switching ? { switch: true as const } : {}),
        ...(shownWallet ? { wallet_id: shownWallet.id } : {}),
      });

      if (!result.link) throw new Error("No payment link in response");
      haptic.notify("success");
      redirectToPayHereViaPage(result.link);
    } catch (err) {
      // Backend's KycVerifiedGuard rejects with 403 until KYC is approved.
      if (err instanceof FetchyError && err.status === 403) {
        router.push("/verification");
        return;
      }
      // PayHere needs details we don't have yet: ask, then try again
      const asked = checkoutDetailsMissing(err);
      if (asked) {
        setMissing(asked);
        return;
      }
      // Another tab switched wallet: nothing was set up (the app reads the wallet again)
      if (err instanceof FetchyError && err.code === "wallet_mismatch") {
        haptic.notify("error");
        setConfirmOpen(false);
        toast({ type: "error", title: "Wallet changed", description: err.message });
        return;
      }
      // 409: their plan changed meanwhile (another device, or it ended).
      if (err instanceof FetchyError && err.status === 409) {
        haptic.notify("error");
        setConfirmOpen(false);
        void queryClient.invalidateQueries({ queryKey: queryKeys.subscriptionCurrent });
        toast({
          type: "error",
          title: "Your plan changed",
          description: "We've refreshed it. Check your plan and try again.",
        });
        return;
      }
      // Also covers "online but unreachable", which the offline check can't see.
      haptic.notify("error");
      console.error(err);
      toast({
        type: "error",
        title: "Couldn't Start Payment",
        description: "Check your connection and try again.",
      });
    } finally {
      setPayhereLinkLoading(false);
    }
  };

  const header = asTab ? null : (
    <div className="relative flex min-h-11 items-center">
      <WebBackButton onBack={goBack} className="-ml-2" />
    </div>
  );

  // "loading" session = server render / hydration: KYC hasn't been fetched
  // yet, so don't show "Verification Required" to a verified user.
  if (kycLoading || sessionStatus === "loading") {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <ChoosePlanSkeleton />
      </div>
    );
  }
  if (kyc?.status !== "APPROVED") {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <KycRequiredNotice />
      </div>
    );
  }

  const currentName = currentPlan
    ? stripFrequencySuffix(currentPlan.name)
    : subscription?.isActive
      ? stripFrequencySuffix(subscription.planName)
      : undefined;
  const onCurrent = !!currentPlan && selectedPlan?.id === currentPlan.id;
  const ctaLabel = !selectedPlan
    ? "Select a plan"
    : onCurrent
      ? `You're on ${currentName}`
      : `${switching ? "Switch to" : "Activate"} ${stripFrequencySuffix(selectedPlan.name)} · ${fmtLkrCurrency(selectedPlan.amount)}/${perLabel(selectedPlan.type)}`;

  return (
    <div className="flex flex-col gap-5">
      {header}

      <PageTitle
        title={switching ? "Change your plan" : "Choose your plan"}
        subtitle="Activate your Bitcoin දීප membership today, grow with the community, cancel anytime."
      />

      <Segmented
        label="Plan frequency"
        options={DURATIONS}
        value={duration}
        onChange={handleDurationChange}
      />

      {switching && (
        <GateNotice
          className=""
          title={`You're on ${currentName}`}
          text={`Pick a new plan and pay for it. ${currentName} stops once that first payment goes through, and your sats stay in your wallet.`}
        />
      )}

      {packagesLoading ? (
        <div className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <ValueSkeleton key={i} className="h-[76px] w-full rounded-xl" />
          ))}
        </div>
      ) : filteredPlans.length === 0 ? (
        <p className="text-ink3 py-8 text-center text-[14px]">No {duration} plans available</p>
      ) : (
        <div className="stagger flex flex-col gap-3">
          {filteredPlans.map((plan) => (
            <PlanCard
              key={plan.id}
              emojiSrc={getPlanIconSrc(plan.name)}
              name={stripFrequencySuffix(plan.name)}
              price={fmtLkrCurrency(plan.amount)}
              period={`/${perLabel(plan.type)}`}
              selected={selectedPlan?.id === plan.id}
              current={plan.id === currentPlan?.id}
              popular={plan.popular}
              onSelect={() => setSelectedId(plan.id)}
              details={
                <>
                  <span className="text-ink2 text-[14px]">{estimateText(plan)}</span>
                  <span className="text-ink3 text-[12px]">
                    {feeText ? `${feeText} fee per payment` : "Fees apply per payment"} · cancel any
                    time
                  </span>
                </>
              }
            />
          ))}
        </div>
      )}

      <p className="text-ink3 text-center text-[12px]">
        Paid securely through PayHere with your bank.
      </p>

      {!switching && !asTab && (
        <Link
          href="/dashboard"
          className="press text-link self-center rounded-xl px-2.5 py-2 text-[14px] font-bold"
        >
          Skip to wallet
        </Link>
      )}

      {/* Room for the CTA bar, which floats above the tab bar. */}
      <div aria-hidden className="h-[62px] shrink-0" />

      <div className={PLAN_CTA_BAR}>
        <Button
          className="animate-rise"
          disabled={!selectedPlan || onCurrent || packagesLoading || subscriptionLoading || offline}
          onClick={handleContinue}
        >
          <span className="truncate">{ctaLabel}</span>
        </Button>
      </div>

      <Sheet
        open={confirmOpen}
        onOpenChange={(open) => {
          if (payhereLinkLoading) return;
          setConfirmOpen(open);
          if (!open) setMissing(null);
        }}
        title={missing ? "Your details" : switching ? "Confirm switch" : "Confirm plan"}
        onBack={missing ? () => setMissing(null) : undefined}
        hideClose={payhereLinkLoading}
        footer={
          missing ? undefined : (
            <Button
              loading={payhereLinkLoading || walletLoading}
              disabled={offline || !selectedPlan || walletLoading}
              onClick={handleSubscribe}
            >
              Continue to PayHere
            </Button>
          )
        }
      >
        {missing ? (
          <div className="px-4">
            <CheckoutDetailsForm
              missing={missing}
              onSaved={() => {
                setMissing(null);
                void handleSubscribe();
              }}
            />
          </div>
        ) : (
          selectedPlan && (
            <div className="flex flex-col gap-4 px-4">
              <div className="flex flex-col items-center gap-1 px-5 text-center">
                <Emoji src={getPlanIconSrc(selectedPlan.name)} size={84} className="animate-pop" />
                <h2 className="mt-1 text-[24px]">{stripFrequencySuffix(selectedPlan.name)}</h2>
                <p className="flex items-baseline gap-0.5">
                  <span className="num text-link text-[18px] font-bold">
                    {fmtLkrCurrency(selectedPlan.amount)}
                  </span>
                  <span className="text-ink3 text-[12px]">/{perLabel(selectedPlan.type)}</span>
                </p>
                <p className="text-ink2 text-[14px]">{estimateText(selectedPlan)}</p>
              </div>
              <KeyValueList
                rows={[
                  { k: "Pays with", v: "PayHere · bank" },
                  { k: "Billed", v: selectedPlan.type === "weekly" ? "Every week" : "Every month" },
                  ...(feeText ? [{ k: "Fee", v: `${feeText} of each payment` }] : []),
                  ...(currentName
                    ? [{ k: "Replaces", v: `${currentName}, once you've paid` }]
                    : []),
                  { k: "Cancel", v: "Any time, in Plans" },
                ]}
              />
            </div>
          )
        )}
      </Sheet>
    </div>
  );
}
