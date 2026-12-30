import { createHmac } from "node:crypto";

// A stand-in for Stripe, in Stripe's own shapes. It knows only what this app asks for, and anything
// else is an error. Keys are put together here so that no whole key is in the code.
export const testKey = "sk_test_" + "a1B2".repeat(6);
export const liveKey = "sk_live_" + "a1B2".repeat(6);
export const messageSecret = "whsec_" + "c3D4".repeat(6);
const month = 30 * 24 * 60 * 60;
const invoicePage = "https://invoice.stripe.com/i/";
const now = () => Math.floor(Date.now() / 1000);

interface Page {
  id: string;
  status: "open" | "complete" | "expired";
  created: number;
  asked: Record<string, string>;
}
interface Subscription {
  id: string;
  customer: string;
  status: string;
  cancel_at_period_end: boolean;
  cancel_at: number | null;
  current_period_end: number;
  price: { unit_amount: number; currency: string; interval: string };
  // The payments that went through, newest first.
  intents: string[];
}
interface Charge {
  status: string;
  refunded: boolean;
  payment_intent: string;
  amount: number;
  currency: string;
  customer: string;
  metadata: Record<string, string>;
}
export interface Endpoint {
  id: string;
  url: string;
  status: string;
  enabled_events: string[];
}

export function standInStripe() {
  let count = 0;
  const id = (kind: string) => `${kind}_${(count += 1)}`;
  const customers = new Map<
    string,
    { id: string; email: string; metadata: { app?: string } }
  >();
  const pages: Page[] = [];
  const subscriptions: Subscription[] = [];
  const charges: Charge[] = [];
  const endpoints: Endpoint[] = [];
  // The bills for renewals that failed, once they are paid or void. Until then they are open.
  const bills = new Map<string, string>();
  const once = new Map<string, Response>();
  const asked: string[] = [];
  // Set to make every answer this one.
  const broken: { status: number | null } = { status: null };

  const shownPage = ({ id, status, created, asked }: Page) => ({
    id,
    status,
    created,
    url: status === "open" ? "https://checkout.stripe.com/c/pay/" + id : null,
    client_reference_id: asked.client_reference_id ?? null,
    payment_status: status === "complete" ? "paid" : "unpaid",
  });
  const shownSubscription = (one: Subscription) => ({
    id: one.id,
    status: one.status,
    cancel_at_period_end: one.cancel_at_period_end,
    cancel_at: one.cancel_at,
    items: {
      data: [
        {
          current_period_end: one.current_period_end,
          price: {
            unit_amount: one.price.unit_amount,
            currency: one.price.currency,
            recurring: { interval: one.price.interval },
          },
        },
      ],
    },
  });

  function answer(method: string, path: string, form: URLSearchParams) {
    const fields = Object.fromEntries(form);
    const [kind = "", ...rest] = path.split("/");
    if (path === "customers" && method === "POST") {
      const made = {
        id: id("cus"),
        email: fields.email ?? "",
        metadata: { app: fields["metadata[app]"] },
      };
      customers.set(made.id, made);
      return made;
    }
    if (kind === "customers") {
      const found = customers.get(rest[0] ?? "");
      return (
        found && {
          ...found,
          subscriptions: {
            data: subscriptions
              .filter(
                ({ customer, status }) =>
                  customer === found.id && status !== "canceled",
              )
              .map(shownSubscription),
          },
        }
      );
    }
    // Stripe doesn't list anything for a customer or a subscription it doesn't know.
    if (fields.customer && !customers.has(fields.customer)) return undefined;
    if (path === "charges" && method === "GET")
      return {
        data: charges.filter(({ customer }) => customer === fields.customer),
      };
    if (path === "invoices" && method === "GET") {
      if (!fields.subscription) return { data: [] };
      const found = subscriptions.find(({ id }) => id === fields.subscription);
      // A renewal that failed leaves a bill to pay. Once Stripe gives up, newer ones stay drafts.
      if (!fields.status) {
        const bill = {
          id: "in_" + found?.id,
          status: bills.get("in_" + found?.id) ?? "open",
          hosted_invoice_url: invoicePage + found?.id,
        };
        const draft = {
          id: "in_draft",
          status: "draft",
          hosted_invoice_url: null,
        };
        const owed = { past_due: [bill], unpaid: [draft, bill] };
        return found && { data: owed[found.status as keyof typeof owed] ?? [] };
      }
      return (
        found && {
          data: found.intents.slice(0, 1).map((intent) => ({
            payments: { data: [{ payment: { payment_intent: intent } }] },
          })),
        }
      );
    }
    if (kind === "invoices" && rest[1] === "void") {
      const known = subscriptions.some(({ id }) => "in_" + id === rest[0]);
      if (known) bills.set(rest[0]!, "void");
      return known ? { id: rest[0] } : undefined;
    }
    if (path === "checkout/sessions" && method === "POST") {
      const page: Page = {
        id: id("cs_test"),
        status: "open",
        created: now(),
        asked: fields,
      };
      pages.push(page);
      return shownPage(page);
    }
    if (path === "checkout/sessions" && method === "GET")
      return {
        data: pages
          .filter(({ asked }) => asked.customer === fields.customer)
          .map(shownPage)
          .reverse(),
      };
    if (kind === "checkout") {
      const page = pages.find((one) => one.id === rest[1]);
      if (page && rest[2] === "expire") page.status = "expired";
      return page && shownPage(page);
    }
    if (kind === "subscriptions") {
      const found = subscriptions.find((one) => one.id === rest[0]);
      if (!found || found.status === "canceled") return undefined;
      if (method === "DELETE") found.status = "canceled";
      if (fields.cancel_at_period_end) found.cancel_at_period_end = true;
      return shownSubscription(found);
    }
    if (path === "webhook_endpoints" && method === "GET")
      return { data: endpoints };
    if (path === "webhook_endpoints" && method === "POST") {
      const made: Endpoint = {
        id: id("we"),
        url: fields.url ?? "",
        status: "enabled",
        enabled_events: Object.keys(fields)
          .filter((name) => name.startsWith("enabled_events"))
          .map((name) => fields[name]!),
      };
      endpoints.push(made);
      return { ...made, secret: messageSecret + made.id };
    }
    if (kind === "webhook_endpoints") {
      const at = endpoints.findIndex((one) => one.id === rest[0]);
      if (at < 0) return undefined;
      const found = endpoints[at]!;
      if (method === "DELETE") endpoints.splice(at, 1);
      else if (fields.disabled === "false") found.status = "enabled";
      return found;
    }
    throw new Error(`The stand-in for Stripe doesn't know ${method} ${path}.`);
  }

  function respond(input: string, init: RequestInit) {
    const { pathname, searchParams } = new URL(input);
    const method = init.method ?? "GET";
    const path = pathname.replace("/v1/", "");
    asked.push(`${method} ${path}`);
    if (broken.status) return Response.json({}, { status: broken.status });
    const key = new Headers(init.headers).get("Authorization");
    if (key !== "Bearer " + testKey && key !== "Bearer " + liveKey)
      return Response.json({}, { status: 401 });
    const form =
      method === "POST"
        ? new URLSearchParams(String(init.body ?? ""))
        : searchParams;
    const said = answer(method, path, form);
    // Nothing found is a 404 for one thing, and a 400 for a list of its things.
    return said
      ? Response.json(said)
      : Response.json(
          { error: { code: "resource_missing" } },
          { status: method === "GET" && form.has("limit") ? 400 : 404 },
        );
  }

  return {
    pages,
    subscriptions,
    bills,
    endpoints,
    customers,
    asked,
    broken,
    fetch(input: string, init: RequestInit = {}) {
      // Stripe answers the same key with the same words, its own errors too.
      const repeat = new Headers(init.headers).get("Idempotency-Key") ?? "";
      const said = once.get(repeat) ?? respond(input, init);
      if (repeat) once.set(repeat, said);
      return said.clone();
    },
    // What people do on Stripe's own pages.
    pay(page: Page) {
      const { asked } = page;
      const customer = asked.customer ?? "";
      const intent = id("pi");
      const amount = Number(asked["line_items[0][price_data][unit_amount]"]);
      const currency = asked["line_items[0][price_data][currency]"] ?? "";
      const marked = asked["payment_intent_data[metadata][membership]"];
      page.status = "complete";
      charges.push({
        status: "succeeded",
        refunded: false,
        payment_intent: intent,
        amount,
        currency,
        customer,
        metadata: marked ? { membership: marked } : {},
      });
      if (asked.mode === "subscription")
        subscriptions.push({
          id: id("sub"),
          customer,
          status: "active",
          cancel_at_period_end: false,
          cancel_at: null,
          current_period_end: now() + month,
          price: {
            unit_amount: amount,
            currency,
            interval:
              asked["line_items[0][price_data][recurring][interval]"] ?? "",
          },
          intents: [intent],
        });
      return intent;
    },
    payInvoice(one: Subscription) {
      one.status = "active";
      one.intents.unshift(id("pi"));
      one.current_period_end = now() + month;
    },
    refund(intent: string) {
      const found = charges.find((one) => one.payment_intent === intent);
      if (found) found.refunded = true;
    },
  };
}

// A message as Stripe sends it.
export function signed(
  message: object,
  { secret = messageSecret, at = now() } = {},
) {
  const body = JSON.stringify(message);
  const signature = createHmac("sha256", secret)
    .update(`${at}.${body}`)
    .digest("hex");
  return {
    method: "POST",
    body,
    headers: { "Stripe-Signature": `t=${at},v1=${signature},v0=older` },
  };
}
export const message = (id: string, type: string, customer: string) => ({
  id,
  type,
  data: { object: { customer } },
});
