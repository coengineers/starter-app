export interface Price {
  amount: number;
  currency: string;
  interval: string | null;
}
// One thing a member bought, as Stripe describes it now.
export interface Purchase {
  // Empty when they paid once.
  subscription: string | null;
  paid: boolean;
  refunded: boolean;
  periodEnd: string | null;
  stops: boolean;
  price: Price;
}
export interface Membership {
  status: "active" | "ended";
  periodEnd: string | null;
  // They have stopped, and it stays open until periodEnd.
  stops: boolean;
}

const grace = 24 * 60 * 60 * 1000;
const endOf = ({ periodEnd }: { periodEnd: string | null }) =>
  periodEnd ? Date.parse(periodEnd) : Infinity;

// What opens the paid part: something paid for and not given back. The longest one counts.
export function currentPurchase(purchases: Purchase[]) {
  return purchases
    .filter(({ paid, refunded }) => paid && !refunded)
    .reduce<Purchase | null>(
      (best, next) => (best && endOf(best) >= endOf(next) ? best : next),
      null,
    );
}
export function membershipFrom(purchases: Purchase[]): Membership {
  const current = currentPurchase(purchases);
  if (!current) return { status: "ended", periodEnd: null, stops: false };
  const { periodEnd, stops } = current;
  return { status: "active", periodEnd, stops };
}
// Stripe can take a renewal a little late, so a paid month has 24 hours' grace: never a
// calendar day, which is 23 or 25 hours when the clocks change. is_member() has the same rule.
export const isOpen = (membership: Membership, now = Date.now()) =>
  membership.status === "active" && endOf(membership) + grace > now;
