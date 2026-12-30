import {
  currentPurchase,
  isOpen,
  membershipFrom,
  type Membership,
  type Price,
  type Purchase,
} from "../domain/membership";

export interface Member {
  id: string;
  email: string;
}
export interface MembershipRow extends Membership {
  memberId: string;
  customer: string;
  checkedAt: Date;
}
// What My account shows.
export interface MembershipView extends Membership {
  price: Price | null;
  // A payment failed, so it is closed, and Stripe may still try the card again.
  overdue: boolean;
}
export interface MembershipStore {
  find(memberId: string): Promise<MembershipRow | null>;
  findCustomer(customer: string): Promise<MembershipRow | null>;
  start(memberId: string, customer: string): Promise<MembershipRow>;
  // Gives back nothing if a later answer is already written down.
  save(
    memberId: string,
    membership: Membership,
    askedAt: Date,
  ): Promise<MembershipRow | null>;
  hasHeard(eventId: string): Promise<boolean>;
  remember(eventId: string, type: string): Promise<void>;
}
export interface Stripe {
  // Nothing when Stripe doesn't know this customer.
  purchases(customer: string): Promise<Purchase[] | null>;
  addCustomer(member: Member, earlier: string | null): Promise<string>;
  // Whether this app added them. Other apps can share a Stripe account.
  isOurs(customer: string): Promise<boolean>;
  // Two tabs that saw the same pages use the same reference for the next one.
  closePages(customer: string): Promise<string>;
  openPage(order: {
    member: Member;
    customer: string;
    origin: string;
    earlier: string;
  }): Promise<string>;
  page(
    id: string,
  ): Promise<{ memberId: string | null; paid: boolean; openedAt: Date } | null>;
  // The one bill that opens this subscription again: whether it is paid, and where to pay it.
  // It has no page when paying it wouldn't.
  latestBill(
    subscription: string,
  ): Promise<{ paid: boolean; page: string | null }>;
  // Its unpaid bills go too, so nobody can pay one for nothing.
  cancel(subscription: string): Promise<void>;
  cancelAtPeriodEnd(subscription: string): Promise<void>;
}

const hour = 60 * 60 * 1000;

function view(
  now: { row: MembershipRow; purchases: Purchase[] | null } | null,
): MembershipView {
  const purchases = now?.purchases ?? [];
  const { status, periodEnd, stops } =
    now && isOpen(now.row) ? now.row : membershipFrom([]);
  return {
    status,
    periodEnd,
    stops,
    price: currentPurchase(purchases)?.price ?? null,
    overdue:
      status === "ended" &&
      purchases.some(({ subscription, paid }) => subscription && !paid),
  };
}

export function paymentsService(
  store: MembershipStore,
  stripe: Stripe,
  settings: { stopping: string; askAgainAfter: number },
) {
  async function cancel(
    purchases: Purchase[] | null | undefined,
    which = (_: Purchase) => true,
  ) {
    for (const one of purchases ?? [])
      if (one.subscription && which(one)) await stripe.cancel(one.subscription);
  }
  // The only way a membership changes: ask Stripe how things stand now, and write that down. So it
  // doesn't matter if a message from Stripe is late, repeated or out of order.
  async function check(row: MembershipRow, viewing = false) {
    const askedAt = new Date();
    let purchases;
    try {
      purchases = await stripe.purchases(row.customer);
    } catch (error) {
      // Only a failed read can leave an open membership standing.
      if (viewing && isOpen(row)) return { row, purchases: null };
      throw error;
    }
    const saved =
      (await store.save(
        row.memberId,
        membershipFrom(purchases ?? []),
        askedAt,
      )) ??
      (await store.find(row.memberId)) ??
      row;
    // Money given back ends the subscription too, so Stripe never takes the next payment.
    try {
      await cancel(purchases, ({ refunded }) => refunded);
    } catch (error) {
      // Show the confirmed refund. A message from Stripe must still fail so it will be retried.
      if (!viewing) throw error;
    }
    return { row: saved, purchases };
  }
  const look = (row: MembershipRow) => check(row, true);

  async function beforeCheckout(row: MembershipRow) {
    // A payment that beats the closing of its page must count before another page can open.
    const earlier = await stripe.closePages(row.customer);
    return { earlier, ...(await check(row)) };
  }

  return {
    // Whether the paid part opens. A "no" is always checked with Stripe first. A "yes" is checked
    // again once it is old, in case a message from Stripe never came.
    async mayEnter(member: Member) {
      const row = await store.find(member.id);
      if (!row) return false;
      const age = Date.now() - row.checkedAt.getTime();
      if (isOpen(row) && age < settings.askAgainAfter) return true;
      return isOpen((await look(row)).row);
    },
    async membership(member: Member): Promise<MembershipView> {
      const row = await store.find(member.id);
      return view(row && (await look(row)));
    },
    // Gives back the address to send the member to.
    async checkout(member: Member, origin: string) {
      let row = await store.find(member.id);
      let now = row && (await beforeCheckout(row));
      if (!row || !now?.purchases) {
        row = await store.start(
          member.id,
          await stripe.addCustomer(member, row?.customer ?? null),
        );
        now = await beforeCheckout(row);
      }
      if (!now.purchases) throw new Error("DEPENDENCY_UNAVAILABLE");
      // Two checks can share a timestamp. A paid answer still counts if its save lost the tie.
      if (isOpen(now.row) || isOpen(membershipFrom(now.purchases)))
        return origin + "/members";
      // A renewal that failed is paid as it was, so they keep their price and there is only ever one.
      for (const { subscription, paid, refunded } of now.purchases) {
        if (!subscription || paid || refunded) continue;
        const bill = await stripe.latestBill(subscription);
        // Paid a moment ago, and Stripe is about to open it again. A new one would charge them twice.
        if (bill.paid) return origin + "/members";
        if (bill.page) return bill.page;
      }
      // Anything left over could take money later, beside the new one.
      await cancel(now.purchases);
      return stripe.openPage({
        member,
        customer: row.customer,
        origin,
        earlier: now.earlier,
      });
    },
    // They are back from Stripe's page. What the address says is only a question to ask Stripe.
    async comeBack(member: Member, pageId: string) {
      const page = await stripe.page(pageId);
      const row = await store.find(member.id);
      if (!row || page?.memberId !== member.id) return null;
      const now = await check(row);
      if (isOpen(now.row)) return "open";
      if (!page.paid) return "unpaid";
      // Paid, and Stripe hasn't caught up. An older page only says what was true then.
      return Date.now() - page.openedAt.getTime() < hour ? "waiting" : "closed";
    },
    async stop(member: Member): Promise<MembershipView> {
      const row = await store.find(member.id);
      if (!row) return view(null);
      const purchases = (await stripe.purchases(row.customer)) ?? [];
      for (const { subscription, paid } of purchases)
        if (subscription)
          await (settings.stopping === "straight away" || !paid
            ? stripe.cancel(subscription)
            : stripe.cancelAtPeriodEnd(subscription));
      return view(await check(row));
    },
    // Their account is about to go, so nothing may be taken from them again. The pages close first:
    // a payment that beats that is then in the list to cancel.
    async leave(memberId: string) {
      const row = await store.find(memberId);
      if (!row) return;
      await stripe.closePages(row.customer);
      await cancel(await stripe.purchases(row.customer));
    },
    async hear(event: { id: string; type: string; customer: string | null }) {
      if (await store.hasHeard(event.id)) return;
      const { customer } = event;
      if (!customer) return;
      const row = await store.findCustomer(customer);
      if (row) await check(row);
      // They paid as they were being removed, so nobody here has this membership. It ends now.
      else if (await stripe.isOurs(customer))
        await cancel(await stripe.purchases(customer));
      else return;
      await store.remember(event.id, event.type);
    },
  };
}
