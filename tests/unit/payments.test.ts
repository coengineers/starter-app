import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../apps/api/src/index";
import {
  paymentsService,
  type MembershipRow,
  type MembershipStore,
} from "../../apps/api/src/modules/payments/application/service";
import { stripeClient } from "../../apps/api/src/modules/payments/infrastructure/stripe";
import { priceLabel } from "../../packages/contracts/src";
import {
  liveKey,
  message,
  messageSecret,
  signed,
  standInStripe,
  testKey,
} from "../stripe";

const home = "https://club.someone.workers.dev";
const practice = {
  APP_ENV: "practice",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "synthetic-publishable-value",
  APP_KEYS: [
    "STRIPE_SECRET_KEY",
    "SUPABASE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
  ],
  STRIPE_SECRET_KEY: testKey,
  SUPABASE_SECRET_KEY: "synthetic-secret-value",
  STRIPE_WEBHOOK_SECRET: messageSecret,
};
const live = { ...practice, APP_ENV: "live", APP_ORIGIN: home };
const configOf = async (env: object) => {
  const response = await app.request(home + "/api/config", {}, env);
  return response.text();
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("on and off", () => {
  it("is on with both keys, and shows neither", async () => {
    const shown = await configOf(practice);
    expect(JSON.parse(shown).payments).toBe(true);
    for (const secret of [testKey, "synthetic-secret-value", messageSecret])
      expect(shown).not.toContain(secret);
    const onLive = await configOf({ ...live, STRIPE_SECRET_KEY: liveKey });
    expect(JSON.parse(onLive).payments).toBe(true);
  });
  it.each([
    ["there is no Stripe key", { ...practice, STRIPE_SECRET_KEY: undefined }],
    [
      "there is no database key",
      { ...practice, SUPABASE_SECRET_KEY: undefined },
    ],
    ["the rows were taken out", { ...practice, APP_KEYS: [] }],
    ["a live key is on practice", { ...practice, STRIPE_SECRET_KEY: liveKey }],
    ["a test key is on live", live],
  ])("is off, and nothing answers, when %s", async (_, env) => {
    const fetch = vi.fn(async () =>
      Response.json({ id: "a", email: "a@example.test" }),
    );
    vi.stubGlobal("fetch", fetch);
    expect(JSON.parse(await configOf(env)).payments).toBe(false);
    const asA = { headers: { Authorization: "Bearer a" } };
    for (const [path, init] of [
      ["/api/members", asA],
      ["/api/payments/membership", asA],
      ["/api/payments/checkout", { ...asA, method: "POST" }],
      ["/api/stripe/webhook", signed(message("evt_1", "x", "cus_1"))],
    ] as const)
      expect((await app.request(home + path, init, env)).status, path).toBe(
        404,
      );
  });
  it("answers nobody who hasn't signed in", async () => {
    for (const path of ["/api/members", "/api/payments/membership"])
      expect((await app.request(home + path, {}, practice)).status).toBe(401);
  });
});

describe("a message that Stripe didn't sign", () => {
  const said = message("evt_1", "customer.subscription.deleted", "cus_1");
  const minutes = (count: number) => Math.floor(Date.now() / 1000) - count * 60;
  it.each([
    ["has no signature", { ...signed(said), headers: {} }],
    ["is signed by someone else", signed(said, { secret: "whsec_other" })],
    ["is old", signed(said, { at: minutes(6) })],
    ["is from the future", signed(said, { at: minutes(-6) })],
    [
      "was changed on the way",
      { ...signed(said), body: JSON.stringify({ ...said, id: "evt_2" }) },
    ],
  ])("is refused when it %s", async (_, init) => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const response = await app.request(
      home + "/api/stripe/webhook",
      init,
      practice,
    );
    expect(response.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });
});

const a = { id: "member-a", email: "member-a@example.test" };
const b = { id: "member-b", email: "member-b@example.test" };
const monthly = {
  name: "Club",
  amount: 800,
  currency: "gbp",
  interval: "month",
};
const single = { ...monthly, interval: null };

// Does what the database does. tests/database/payments.test.ts tries the real one.
function memoryStore() {
  const rows = new Map<string, MembershipRow>();
  const events = new Set<string>();
  let saves = 0;
  const store: MembershipStore = {
    find: async (id) => rows.get(id) ?? null,
    findCustomer: async (customer) =>
      [...rows.values()].find((row) => row.customer === customer) ?? null,
    async start(memberId, customer) {
      const row: MembershipRow = {
        memberId,
        customer,
        status: "ended",
        periodEnd: null,
        stops: false,
        checkedAt: new Date(0),
      };
      rows.set(memberId, row);
      return row;
    },
    async save(memberId, membership, checkedAt) {
      const row = rows.get(memberId);
      if (!row || row.checkedAt >= checkedAt) return null;
      const next = { ...row, ...membership, checkedAt };
      rows.set(memberId, next);
      saves += 1;
      return next;
    },
    hasHeard: async (id) => events.has(id),
    remember: async (id) => void events.add(id),
  };
  return { store, saves: () => saves, rows };
}

describe("what a member may open", () => {
  let stripe: ReturnType<typeof standInStripe>;
  let memory: ReturnType<typeof memoryStore>;
  const till = (
    offer = monthly as typeof monthly | typeof single,
    stopping = "at the end",
  ) =>
    paymentsService(
      memory.store,
      stripeClient(testKey, offer, "https://this.supabase.co"),
      { stopping, askAgainAfter: 60_000 },
    );
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    stripe = standInStripe();
    memory = memoryStore();
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      // A real answer takes a moment, and so does this one.
      vi.advanceTimersByTime(1);
      return stripe.fetch(url, init);
    });
  });
  async function join(
    member = a,
    offer: typeof monthly | typeof single = monthly,
  ) {
    await till(offer).checkout(member, home);
    const page = stripe.pages.at(-1)!;
    const intent = stripe.pay(page);
    await till(offer).comeBack(member, page.id);
    return { page, intent };
  }
  const customerOf = async (member = a) =>
    (await memory.store.find(member.id))!.customer;

  it("the server sets the price, the person and the way back", async () => {
    const url = await till().checkout(a, home);
    const page = stripe.pages.at(-1)!;
    expect(url).toBe("https://checkout.stripe.com/c/pay/" + page.id);
    expect(page.asked).toMatchObject({
      mode: "subscription",
      client_reference_id: a.id,
      "line_items[0][price_data][unit_amount]": "800",
      "line_items[0][price_data][currency]": "gbp",
      "line_items[0][price_data][recurring][interval]": "month",
      success_url: home + "/members?session_id={CHECKOUT_SESSION_ID}",
      cancel_url: home + "/members?stopped=true",
    });
  });
  it("opens for the member who paid, and nobody else", async () => {
    const { page } = await join(a);
    expect(await till().mayEnter(a)).toBe(true);
    expect(await till().mayEnter(b)).toBe(false);
    // Member B, holding member A's way back.
    expect(await till().comeBack(b, page.id)).toBe(null);
    expect(await till().mayEnter(b)).toBe(false);
  });
  it("a declined card opens nothing", async () => {
    await till().checkout(b, home);
    const page = stripe.pages.at(-1)!;
    expect(await till().comeBack(b, page.id)).toBe("unpaid");
    expect(await till().mayEnter(b)).toBe(false);
  });
  it("says it is checking when Stripe is slow, and not about an old page", async () => {
    await till().checkout(a, home);
    const page = stripe.pages.at(-1)!;
    page.status = "complete";
    expect(await till().comeBack(a, page.id)).toBe("waiting");
    stripe.pay(page);
    expect(await till().comeBack(a, page.id)).toBe("open");
    stripe.subscriptions[0]!.status = "canceled";
    vi.advanceTimersByTime(2 * 60 * 60_000);
    expect(await till().comeBack(a, page.id)).toBe("closed");
  });
  it("the same message twice changes nothing twice", async () => {
    await join(a);
    const said = {
      id: "evt_1",
      type: "customer.subscription.updated",
      customer: await customerOf(),
    };
    const earlier = memory.saves();
    await till().hear(said);
    await till().hear(said);
    expect(memory.saves()).toBe(earlier + 1);
  });
  it("a message about somebody this app doesn't know changes nothing", async () => {
    await till().hear({ id: "evt_1", type: "x", customer: "cus_other" });
    await till().hear({ id: "evt_2", type: "x", customer: null });
    // Only whose customer it is.
    expect(stripe.asked).toEqual(["GET customers/cus_other"]);
  });
  it("late messages can't open what has closed since", async () => {
    await join(a);
    const customer = await customerOf();
    stripe.subscriptions[0]!.status = "canceled";
    await till().hear({
      id: "evt_2",
      type: "customer.subscription.deleted",
      customer,
    });
    await till().hear({
      id: "evt_1",
      type: "checkout.session.completed",
      customer,
    });
    expect(await till().mayEnter(a)).toBe(false);
  });
  it("closes when a renewal fails, and says the card may be tried again", async () => {
    await join(a);
    stripe.subscriptions[0]!.status = "past_due";
    await till().hear({
      id: "evt_1",
      type: "customer.subscription.updated",
      customer: await customerOf(),
    });
    expect(await till().mayEnter(a)).toBe(false);
    expect(await till().membership(a)).toMatchObject({
      status: "ended",
      overdue: true,
    });
  });
  it("a failed renewal is paid at its own price, and turning back loses nothing", async () => {
    await join(a);
    const [first] = stripe.subscriptions;
    first!.status = "past_due";
    // The price has gone up since they joined.
    const now = till({ ...monthly, amount: 1200 });
    const url = await now.checkout(a, home);
    expect(first!.status).toBe("past_due");
    expect(url).toBe("https://invoice.stripe.com/i/" + first!.id);
    expect(stripe.pages).toHaveLength(1);
    stripe.payInvoice(first!);
    expect(await now.mayEnter(a)).toBe(true);
    expect(await now.membership(a)).toMatchObject({ price: { amount: 800 } });
    expect(stripe.subscriptions).toHaveLength(1);
  });
  it("a bill paid a moment ago keeps the membership, and nothing new is offered", async () => {
    await join(a);
    const [first] = stripe.subscriptions;
    // Paid, and Stripe hasn't opened the subscription again yet.
    first!.status = "past_due";
    stripe.bills.set("in_" + first!.id, "paid");
    expect(await till().checkout(a, home)).toBe(home + "/members");
    expect(first!.status).toBe("past_due");
    expect(stripe.pages).toHaveLength(1);
  });
  it.each(["stop", "leave"] as const)(
    "after %s, the bill for a failed renewal can't be paid for nothing",
    async (how) => {
      await join(a);
      const [first] = stripe.subscriptions;
      first!.status = "past_due";
      // The first try fails as the subscription is cancelled. The next still finds the bill.
      const cancelling = (init: RequestInit) => init.method === "DELETE";
      vi.stubGlobal("fetch", async (url: string, init: RequestInit) =>
        cancelling(init)
          ? Response.json({}, { status: 500 })
          : stripe.fetch(url, init),
      );
      const go = () => (how === "stop" ? till().stop(a) : till().leave(a.id));
      await expect(go()).rejects.toThrow();
      vi.stubGlobal("fetch", stripe.fetch);
      await go();
      expect(first!.status).toBe("canceled");
      expect(stripe.bills.get("in_" + first!.id)).toBe("void");
    },
  );
  it("a bill that wouldn't open it again is never offered, and joining again can't leave two running", async () => {
    await join(a);
    stripe.subscriptions[0]!.status = "unpaid";
    expect(await till().checkout(a, home)).toContain("checkout.stripe.com");
    expect(stripe.subscriptions[0]!.status).toBe("canceled");
    expect(stripe.pages.at(-1)!.status).toBe("open");
  });
  it("a refund closes it, and Stripe won't take the next payment", async () => {
    const { intent } = await join(a);
    stripe.refund(intent);
    await till().hear({
      id: "evt_1",
      type: "charge.refunded",
      customer: await customerOf(),
    });
    expect(await till().mayEnter(a)).toBe(false);
    expect(stripe.subscriptions[0]!.status).toBe("canceled");
  });
  it("a refund still closes it when a newer payment hasn't gone through", async () => {
    const { intent } = await join(a);
    // The renewal failed, and Stripe is still trying the card.
    stripe.subscriptions[0]!.status = "past_due";
    stripe.refund(intent);
    await till().membership(a);
    expect(stripe.subscriptions[0]!.status).toBe("canceled");
  });
  it("a failed cancellation cannot reopen a confirmed refund, and Stripe can retry", async () => {
    const { intent } = await join(a);
    stripe.refund(intent);
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      vi.advanceTimersByTime(1);
      return init.method === "DELETE"
        ? Response.json({}, { status: 500 })
        : stripe.fetch(url, init);
    });
    expect((await till().membership(a)).status).toBe("ended");
    expect((await memory.store.find(a.id))!.status).toBe("ended");
    expect(await till().mayEnter(a)).toBe(false);
    const event = {
      id: "evt_refund",
      type: "charge.refunded",
      customer: await customerOf(),
    };
    await expect(till().hear(event)).rejects.toThrow("DEPENDENCY_UNAVAILABLE");
    expect(await memory.store.hasHeard(event.id)).toBe(false);
    vi.stubGlobal("fetch", stripe.fetch);
    await till().hear(event);
    expect(stripe.subscriptions[0]!.status).toBe("canceled");
  });
  it("a failed save cannot bring back the earlier active membership either", async () => {
    const { intent } = await join(a);
    stripe.refund(intent);
    vi.spyOn(memory.store, "save").mockRejectedValue(new Error("No reply"));
    await expect(till().membership(a)).rejects.toThrow("No reply");
  });
  it("giving back an older month changes nothing", async () => {
    const { intent } = await join(a);
    stripe.subscriptions[0]!.intents.unshift("pi_later");
    stripe.refund(intent);
    expect((await till().membership(a)).status).toBe("active");
  });
  it("someone who is removed is never charged again", async () => {
    await join(a);
    // B has only got as far as Stripe's page, and it is still open.
    await till().checkout(b, home);
    await till().leave(a.id);
    await till().leave(b.id);
    expect(stripe.subscriptions[0]!.status).toBe("canceled");
    expect(stripe.pages.at(-1)!.status).toBe("expired");
  });
  it("someone who pays while they are being removed isn't charged again", async () => {
    await till().checkout(a, home);
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      const said = stripe.fetch(url, init);
      const page = stripe.pages.at(-1)!;
      if (url.includes("/charges") && page.status === "open") stripe.pay(page);
      return said;
    });
    await till().leave(a.id);
    expect(stripe.subscriptions.map(({ status }) => status)).not.toContain(
      "active",
    );
    // Their customer was deleted in Stripe, so there is nothing left to stop.
    stripe.customers.clear();
    await till().leave(a.id);
  });
  it("a payment that lands after they were removed is cancelled", async () => {
    await till().checkout(a, home);
    // Another app on the same Stripe account, with a member this one has never seen.
    const other = stripeClient(testKey, monthly, "https://other.supabase.co");
    const theirs = await other.addCustomer(b, null);
    await other.openPage({
      member: b,
      customer: theirs,
      origin: home,
      earlier: await other.closePages(theirs),
    });
    const ours = await customerOf();
    memory.rows.delete(a.id);
    stripe.pages.forEach(stripe.pay);
    const type = "checkout.session.completed";
    const said = [
      { id: "evt_1", type, customer: ours },
      { id: "evt_2", type, customer: theirs },
    ];
    // Stripe sends a message again until it is heard.
    stripe.broken.status = 500;
    await expect(till().hear(said[0]!)).rejects.toThrow();
    stripe.broken.status = null;
    for (const one of said) await till().hear(one);
    expect(
      stripe.subscriptions.map(({ customer, status }) => [customer, status]),
    ).toEqual([
      [ours, "canceled"],
      [theirs, "active"],
    ]);
  });
  it("paid once has no end, until it is refunded", async () => {
    const { intent } = await join(a, single);
    expect(await till(single).membership(a)).toEqual({
      status: "active",
      periodEnd: null,
      stops: false,
      overdue: false,
      price: { amount: 800, currency: "gbp", interval: null },
    });
    stripe.refund(intent);
    expect((await till(single).membership(a)).status).toBe("ended");
  });
  it("stopping keeps what was paid for, or locks it that day", async () => {
    await join(a);
    await till().stop(a);
    expect(await till().membership(a)).toMatchObject({
      status: "active",
      stops: true,
    });
    await till(monthly, "straight away").stop(a);
    expect(await till().mayEnter(a)).toBe(false);
    expect(stripe.subscriptions[0]!.status).toBe("canceled");
  });
  it("one press of Stop returns the check after cancellation without asking a third time", async () => {
    await join(a);
    const row = {
      member_id: a.id,
      stripe_customer_id: await customerOf(),
      status: "active",
      period_end: new Date(
        stripe.subscriptions[0]!.current_period_end * 1000,
      ).toISOString(),
      stops: false,
      updated_at: new Date().toISOString(),
    };
    const first = stripe.asked.length;
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      vi.advanceTimersByTime(1);
      if (url.includes("/auth/v1/user")) return Response.json(a);
      if (url.includes("/rest/v1/memberships")) {
        if (init.method === "PATCH")
          Object.assign(row, JSON.parse(String(init.body)));
        return Response.json([row]);
      }
      return stripe.fetch(url, init);
    });
    const result = await app.request(
      home + "/api/payments/stop",
      {
        method: "POST",
        headers: { Authorization: "Bearer a" },
      },
      practice,
    );
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({
      status: "active",
      stops: true,
      price: { amount: 800 },
    });
    const calls = stripe.asked.slice(first);
    expect(calls.filter((call) => call.startsWith("GET "))).toHaveLength(6);
    expect(calls.filter((call) => call.startsWith("POST "))).toHaveLength(1);
  });
  it("a member can see and stop their membership while the door is shut", async () => {
    await join(a);
    const saved = (await memory.store.find(a.id))!;
    const row = {
      member_id: a.id,
      stripe_customer_id: saved.customer,
      status: saved.status,
      period_end: saved.periodEnd,
      stops: saved.stops,
      updated_at: saved.checkedAt.toISOString(),
    };
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      vi.advanceTimersByTime(1);
      if (url.includes("/auth/v1/user")) return Response.json(a);
      // Shut, and they don't run the app.
      if (url.includes("/rpc/")) return Response.json(false);
      if (url.includes("/rest/v1/memberships")) {
        if (init.method === "PATCH")
          Object.assign(row, JSON.parse(String(init.body)));
        return Response.json([row]);
      }
      return stripe.fetch(url, init);
    });
    const shut = {
      ...live,
      APP_COURSE: "coach",
      STRIPE_SECRET_KEY: liveKey,
    };
    const ask = (path: string, method = "GET") =>
      app.request(
        home + "/api" + path,
        { method, headers: { Authorization: "Bearer a" } },
        shut,
      );
    const before = await ask("/payments/membership");
    expect(before.status).toBe(200);
    expect(await before.json()).toMatchObject({ stops: false });
    const stopped = await ask("/payments/stop", "POST");
    expect(stopped.status).toBe(200);
    // Now or at the end of what they paid for: payments.json says which.
    expect(stripe.subscriptions[0]).not.toMatchObject({
      status: "active",
      cancel_at_period_end: false,
    });
    // Everything else stays shut.
    expect((await ask("/members")).status).toBe(403);
    expect((await ask("/payments/checkout", "POST")).status).toBe(403);
    expect((await ask("/files")).status).toBe(403);
  });
  it("nobody pays twice, and only one page can be paid", async () => {
    await till().checkout(a, home);
    await till().checkout(a, home);
    expect(stripe.pages.map(({ status }) => status)).toEqual([
      "expired",
      "open",
    ]);
    expect(stripe.customers.size).toBe(1);
    stripe.pay(stripe.pages[1]!);
    expect(await till().checkout(a, home)).toBe(home + "/members");
    expect(stripe.pages).toHaveLength(2);
  });
  it("asked for twice at the same moment, there is one page to pay", async () => {
    await till().checkout(a, home);
    await Promise.all([till().checkout(a, home), till().checkout(a, home)]);
    expect(stripe.pages.filter(({ status }) => status === "open")).toHaveLength(
      1,
    );
    expect(stripe.customers.size).toBe(1);
  });
  it("a payment still counts if two checks have the same time", async () => {
    vi.stubGlobal("fetch", stripe.fetch);
    await till().checkout(a, home);
    stripe.pay(stripe.pages[0]!);
    expect(await till().checkout(a, home)).toBe(home + "/members");
    expect(stripe.pages).toHaveLength(1);
    expect(stripe.subscriptions[0]!.status).toBe("active");
  });
  it.each([monthly, single])(
    "a payment in the first tab just before the second lists pages keeps the second from charging again ($interval)",
    async (offer) => {
      await till(offer).checkout(a, home);
      const first = stripe.pages[0]!;
      vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
        vi.advanceTimersByTime(1);
        if (url.includes("/checkout/sessions?") && first.status === "open")
          stripe.pay(first);
        return stripe.fetch(url, init);
      });
      expect(await till(offer).checkout(a, home)).toBe(home + "/members");
      expect(stripe.pages.map(({ status }) => status)).toEqual(["complete"]);
      expect(await till(offer).mayEnter(a)).toBe(true);
    },
  );
  it("one bad moment at Stripe doesn't stop them paying", async () => {
    await till().checkout(a, home);
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const making = init.method === "POST" && url.endsWith("sessions");
      stripe.broken.status = making ? 500 : null;
      return stripe.fetch(url, init);
    });
    await expect(till().checkout(a, home)).rejects.toThrow();
    stripe.broken.status = null;
    vi.stubGlobal("fetch", stripe.fetch);
    vi.advanceTimersByTime(60_000);
    expect(await till().checkout(a, home)).toContain("stripe.com");
  });
  it("finds out within a minute when a message never came", async () => {
    await join(a);
    stripe.subscriptions[0]!.status = "canceled";
    expect(await till().mayEnter(a)).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(await till().mayEnter(a)).toBe(false);
  });
  it("keeps to the last answer while Stripe is down", async () => {
    await join(a);
    vi.advanceTimersByTime(60_000);
    stripe.broken.status = 500;
    expect(await till().mayEnter(a)).toBe(true);
    await expect(till().checkout(b, home)).rejects.toThrow();
    // Two months on, what they paid for has run out. It doesn't open, and nobody says why yet.
    vi.advanceTimersByTime(60 * 24 * 60 * 60_000);
    await expect(till().mayEnter(a)).rejects.toThrow();
  });
  it("starts again when the customer was deleted in Stripe", async () => {
    await join(a);
    stripe.customers.clear();
    vi.advanceTimersByTime(60_000);
    expect(await till().mayEnter(a)).toBe(false);
    await join(a);
    expect(await till().mayEnter(a)).toBe(true);
  });
});

it("tells a new member to wait an hour only when Stripe will repeat its error", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-27T10:01:00Z") });
  const stripe = standInStripe();
  const adding: { answer: () => Response | null } = { answer: () => null };
  vi.stubGlobal("fetch", async (to: string | URL, init: RequestInit) => {
    const url = String(to);
    if (url.includes("/auth/v1/user")) return Response.json(a);
    if (url.includes("/rest/v1/memberships"))
      return Response.json(
        init.method === "POST"
          ? {
              member_id: a.id,
              stripe_customer_id: [...stripe.customers.keys()][0],
              status: "ended",
              period_end: null,
              stops: false,
              updated_at: new Date(0).toISOString(),
            }
          : [],
      );
    return (
      (url.endsWith("/customers") && adding.answer()) || stripe.fetch(url, init)
    );
  });
  const pay = async () => {
    const init = { method: "POST", headers: { Authorization: "Bearer a" } };
    const url = home + "/api/payments/checkout";
    return (await app.request(url, init, practice)).status;
  };
  // Stripe never answered, or turned it away. It keeps neither, so a minute is enough.
  adding.answer = () => {
    throw new TypeError("no answer");
  };
  expect(await pay()).toBe(503);
  adding.answer = () => Response.json({}, { status: 429 });
  expect(await pay()).toBe(503);
  adding.answer = () => null;
  stripe.broken.status = 500;
  expect(await pay()).toBe(502);
  stripe.broken.status = null;
  vi.advanceTimersByTime(58 * 60_000);
  expect(await pay()).toBe(502);
  vi.advanceTimersByTime(60_000);
  expect(await pay()).toBe(200);
  expect(stripe.customers.size).toBe(1);
});

it.each([
  [{ amount: 800, currency: "gbp", interval: "month" }, "£8 a month"],
  [{ amount: 1250, currency: "gbp", interval: "year" }, "£12.50 a year"],
  [{ amount: 9900, currency: "gbp", interval: null }, "£99"],
])("writes the price the way people say it", (price, words) => {
  expect(priceLabel(price)).toBe(words);
});
