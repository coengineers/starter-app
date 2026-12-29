import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { MembershipRow, MembershipStore } from "../application/service";

const columns =
  "member_id, stripe_customer_id, status, period_end, stops, updated_at";
const row = z.object({
  member_id: z.string(),
  stripe_customer_id: z.string(),
  status: z.enum(["active", "ended"]),
  period_end: z.string().nullable(),
  stops: z.boolean(),
  updated_at: z.string(),
});
type Answer = { data: unknown; error: unknown };
function read({ data, error }: Answer): MembershipRow | null {
  if (error) throw new Error("DEPENDENCY_UNAVAILABLE");
  if (!data) return null;
  const found = row.parse(data);
  return {
    memberId: found.member_id,
    customer: found.stripe_customer_id,
    status: found.status,
    periodEnd: found.period_end,
    stops: found.stops,
    checkedAt: new Date(found.updated_at),
  };
}

// Members can't write here, so this uses the key that skips row-level security. Every line names
// the member or the customer it is about.
export function membershipStore(
  url: string,
  secretKey: string,
): MembershipStore {
  const client = createClient(url, secretKey, {
    global: {
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(8000) }),
    },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const memberships = () => client.from("memberships");
  return {
    async find(memberId) {
      return read(
        await memberships()
          .select(columns)
          .eq("member_id", memberId)
          .maybeSingle(),
      );
    },
    async findCustomer(customer) {
      return read(
        await memberships()
          .select(columns)
          .eq("stripe_customer_id", customer)
          .maybeSingle(),
      );
    },
    async start(memberId, customer) {
      const started = read(
        await memberships()
          .upsert({
            member_id: memberId,
            stripe_customer_id: customer,
            status: "ended",
            period_end: null,
            stops: false,
            updated_at: new Date(0).toISOString(),
          })
          .select(columns)
          .single(),
      );
      if (!started) throw new Error("DEPENDENCY_UNAVAILABLE");
      return started;
    },
    async save(memberId, membership, askedAt) {
      return read(
        await memberships()
          .update({
            status: membership.status,
            period_end: membership.periodEnd,
            stops: membership.stops,
            updated_at: askedAt.toISOString(),
          })
          .eq("member_id", memberId)
          .lt("updated_at", askedAt.toISOString())
          .select(columns)
          .maybeSingle(),
      );
    },
    async hasHeard(eventId) {
      const { data, error } = await client
        .from("stripe_events")
        .select("id")
        .eq("id", eventId)
        .maybeSingle();
      if (error) throw new Error("DEPENDENCY_UNAVAILABLE");
      return Boolean(data);
    },
    async remember(eventId, type) {
      const { error } = await client
        .from("stripe_events")
        .upsert({ id: eventId, type }, { ignoreDuplicates: true });
      if (error) throw new Error("DEPENDENCY_UNAVAILABLE");
    },
  };
}
