"use client";

import { Sheet } from "@/components/ui/sheet";
import { BuyOrderStatus } from "@/components/dashboard/buy/BuyOrderStatus";

/**
 * A one-time buy's live status, over whatever screen the member was on (back
 * from PayHere, or a "Confirming" row in Activity). As tall as its content, at most 90% of the screen; swipe
 * it down to close.
 */
export default function PurchaseSheet({
  orderId,
  cancelled,
  open,
  onOpenChange,
  onBuyAgain,
}: {
  orderId: string;
  cancelled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onBuyAgain: () => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Purchase"
      className="max-h-[90dvh] min-[640px]:max-h-[88dvh]"
    >
      <BuyOrderStatus
        orderId={orderId}
        cancelled={cancelled}
        inSheet
        onBuyAgain={() => {
          onOpenChange(false);
          onBuyAgain();
        }}
      />
    </Sheet>
  );
}
