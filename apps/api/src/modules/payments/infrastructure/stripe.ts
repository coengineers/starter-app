import { z } from "zod";
import type { Stripe } from "../application/service";
import type { Price, Purchase } from "../domain/membership";

// Stripe answers in the shape of this version, whatever the account's own is.
const version = "2026-12-16.endive";

const list = <T extends z.ZodType>(item: T) =>
  z.object({ data: z.array(item) });
const made = z.object({ id: z.string() });
const customer = z.object({
  deleted: z.literal(true).optional(),
  metadata: z.record(z.string(), z.string()).optional(),
  subscriptions: list(
    z.object({
      id: z.string(),
      status: z.string(),
      cancel_at_period_end: z.boolean(),
      cancel_at: z.number().nullable(),
      items: z.object({
        data: z
          .array(
            z.object({
              current_period_end: z.number(),
              price: z.object({
                unit_amount: z.number().nullable(),
                currency: z.string(),
                recurring: z.object({ interval: z.string() }).nullable(),
              }),
            }),
          )
          .min(1),
      }),
    }),
  ).optional(),
});
const charges = list(
  z.object({
    status: z.string(),
    refunded: z.boolean(),
    payment_intent: z.string().nullable(),
    amount: z.number(),
    currency: z.string(),
    metadata: z.record(z.string(), z.string()),
  }),
);
const invoices = list(
  z.object({
    payments: list(
      z.object({
        payment: z.object({ payment_intent: z.string().nullish() }),
      }),
    ),
  }),
);
const bills = list(
  z.object({
    id: z.string(),
    status: z.string(),
    hosted_invoice_url: z.string().nullable(),
  }),
);
const page = z.object({
  id: z.string(),
  status: z.string(),
  url: z.string().url().nullable(),
  client_reference_id: z.string().nullable(),
  payment_status: z.string(),
  created: z.number(),
});
const missing = z.object({
  error: z.object({ code: z.literal("resource_missing") }),
});
const finished = ["canceled", "incomplete_expired"];
// Two requests at the same moment send the same key, so Stripe makes one thing for both. It repeats
// a failed answer too, for a day, so a key has to change with time.
const minute = 60_000;
const nowIn = (length: number) => Math.floor(Date.now() / length);

export function stripeClient(
  key: string,
  offer: Price & { name: string },
  app: string,
): Stripe {
  // Gives back nothing when Stripe doesn't have it.
  async function ask<T extends z.ZodType>(
    shape: T,
    method: "GET" | "POST" | "DELETE",
    path: string,
    fields: Record<string, string> = {},
    onlyOnce?: string,
  ): Promise<z.infer<T> | null> {
    const form = new URLSearchParams(fields).toString();
    const response = await fetch(
      "https://api.stripe.com/v1/" +
        path +
        (method === "GET" && form ? "?" + form : ""),
      {
        method,
        body: method === "POST" ? form : undefined,
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/x-www-form-urlencoded",
          "Stripe-Version": version,
          ...(onlyOnce ? { "Idempotency-Key": onlyOnce } : {}),
        },
        signal: AbortSignal.timeout(8000),
      },
    );
    const said: unknown = await response.json().catch(() => null);
    if (missing.safeParse(said).success) return null;
    const answer = shape.safeParse(said);
    if (!response.ok || !answer.success)
      throw new Error("DEPENDENCY_UNAVAILABLE", { cause: response.status });
    return answer.data;
  }
  async function must<T>(answer: Promise<T | null>) {
    const found = await answer;
    if (!found) throw new Error("DEPENDENCY_UNAVAILABLE");
    return found;
  }

  async function billsOf(subscription: string) {
    const found = await ask(bills, "GET", "invoices", {
      subscription,
      limit: "100",
    });
    return found?.data ?? [];
  }
  async function closePages(customer: string) {
    const found = await ask(list(page), "GET", "checkout/sessions", {
      customer,
      limit: "100",
    });
    const pages = found?.data ?? [];
    for (const { id, status } of pages)
      if (status === "open")
        await must(ask(made, "POST", `checkout/sessions/${id}/expire`));
    return `${pages.length}-${pages[0]?.id}`;
  }

  return {
    closePages,
    async purchases(id) {
      const [person, taken] = await Promise.all([
        ask(customer, "GET", "customers/" + id, {
          "expand[]": "subscriptions",
        }),
        ask(charges, "GET", "charges", { customer: id, limit: "100" }),
      ]);
      if (!person || person.deleted || !taken) return null;
      const payments = taken.data;
      // Whether the last payment that went through was given back in full.
      const givenBack = async (subscription: string) => {
        const paid = await must(
          ask(invoices, "GET", "invoices", {
            subscription,
            status: "paid",
            limit: "1",
            "expand[]": "data.payments",
          }),
        );
        const intents = paid.data.flatMap((invoice) =>
          invoice.payments.data.map(({ payment }) => payment.payment_intent),
        );
        return payments.some(
          ({ refunded, payment_intent }) =>
            refunded && payment_intent && intents.includes(payment_intent),
        );
      };
      const once: Purchase[] = payments
        .filter(({ metadata }) => metadata.membership === "once")
        .map(({ status, refunded, amount, currency }) => ({
          subscription: null,
          paid: status === "succeeded",
          refunded,
          periodEnd: null,
          stops: false,
          price: { amount, currency, interval: null },
        }));
      const regular = (person.subscriptions?.data ?? [])
        .filter(({ status }) => !finished.includes(status))
        .map(async (one): Promise<Purchase> => {
          const { current_period_end, price } = one.items.data[0]!;
          return {
            subscription: one.id,
            paid: ["active", "trialing"].includes(one.status),
            refunded: await givenBack(one.id),
            periodEnd: new Date(current_period_end * 1000).toISOString(),
            stops: one.cancel_at_period_end || one.cancel_at !== null,
            price: {
              amount: price.unit_amount ?? 0,
              currency: price.currency,
              interval: price.recurring?.interval ?? null,
            },
          };
        });
      return [...once, ...(await Promise.all(regular))];
    },
    async addCustomer(member, earlier) {
      const added = await must(
        ask(
          made,
          "POST",
          "customers",
          {
            email: member.email,
            "metadata[member_id]": member.id,
            "metadata[app]": app,
          },
          `customer-${member.id}-${earlier}-${nowIn(60 * minute)}`,
        ),
      ).catch((error: Error) => {
        // Stripe repeats its own error until the key changes, so asking again sooner is no use.
        throw Number(error.cause) >= 500 ? new Error("PAYMENTS_BUSY") : error;
      });
      return added.id;
    },
    async isOurs(id) {
      const found = await ask(customer, "GET", "customers/" + id);
      return found?.metadata?.app === app;
    },
    async openPage({ member, customer, origin, earlier }) {
      const opened = await must(
        ask(
          page,
          "POST",
          "checkout/sessions",
          {
            customer,
            client_reference_id: member.id,
            locale: "en-GB",
            "payment_method_types[0]": "card",
            "line_items[0][quantity]": "1",
            "line_items[0][price_data][currency]": offer.currency,
            "line_items[0][price_data][unit_amount]": String(offer.amount),
            "line_items[0][price_data][product_data][name]": offer.name,
            ...(offer.interval
              ? {
                  mode: "subscription",
                  "line_items[0][price_data][recurring][interval]":
                    offer.interval,
                }
              : {
                  mode: "payment",
                  "payment_intent_data[metadata][membership]": "once",
                }),
            success_url: origin + "/members?session_id={CHECKOUT_SESSION_ID}",
            cancel_url: origin + "/members?stopped=true",
          },
          `page-${customer}-${earlier}-${nowIn(minute)}`,
        ),
      );
      if (!opened.url) throw new Error("DEPENDENCY_UNAVAILABLE");
      return opened.url;
    },
    async page(id) {
      const found = await ask(page, "GET", "checkout/sessions/" + id);
      return (
        found && {
          memberId: found.client_reference_id,
          paid: found.payment_status !== "unpaid",
          openedAt: new Date(found.created * 1000),
        }
      );
    },
    async latestBill(subscription) {
      // Newest first. Only paying the newest opens a subscription again, so an older bill is never
      // offered: they would pay and still be shut out.
      const newest = (await billsOf(subscription)).find(
        ({ status }) => status !== "void",
      );
      return {
        paid: newest?.status === "paid",
        page: newest?.status === "open" ? newest.hosted_invoice_url : null,
      };
    },
    async cancel(id) {
      // The bills go first. A cancelled subscription isn't listed any more, so if this stopped half
      // way, the next try wouldn't find what it left.
      for (const { id: bill, status } of await billsOf(id))
        if (["open", "uncollectible"].includes(status))
          await ask(made, "POST", `invoices/${bill}/void`);
      await ask(made, "DELETE", "subscriptions/" + id);
    },
    async cancelAtPeriodEnd(id) {
      await ask(made, "POST", "subscriptions/" + id, {
        cancel_at_period_end: "true",
      });
    },
  };
}

const encoder = new TextEncoder();
const fiveMinutes = 5 * 60;
const event = z.object({
  id: z.string(),
  type: z.string(),
  data: z.object({ object: z.object({ customer: z.string().nullish() }) }),
});

// Reads a message only if Stripe signed it in the last five minutes. Anything else gives nothing.
export async function readMessage(
  body: string,
  signature: string,
  secret: string,
) {
  const parts = signature.split(",").map((part) => part.split("=", 2));
  const sentAt = parts.find(([name]) => name === "t")?.[1] ?? "";
  if (!/^\d+$/.test(sentAt)) return null;
  if (Math.abs(Date.now() / 1000 - Number(sentAt)) > fiveMinutes) return null;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  for (const [name, value = ""] of parts) {
    if (name !== "v1" || !/^[\da-f]{64}$/.test(value)) continue;
    const signed = Uint8Array.from(value.match(/../g)!, (pair) =>
      parseInt(pair, 16),
    );
    const matches = await crypto.subtle.verify(
      "HMAC",
      key,
      signed,
      encoder.encode(sentAt + "." + body),
    );
    if (!matches) continue;
    const { id, type, data } = event.parse(JSON.parse(body));
    return { id, type, customer: data.object.customer ?? null };
  }
  return null;
}
