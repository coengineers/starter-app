import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import offer from "../../payments.json";
import {
  checkPayments,
  checkPrice,
  messagesAddress,
  setUpPayments,
  // @ts-expect-error The online build is plain JavaScript.
} from "../../scripts/online/payments.mjs";
// @ts-expect-error The online build is plain JavaScript.
import { readRows, workerName } from "../../scripts/online/rows.mjs";
import { liveKey, messageSecret, standInStripe, testKey } from "../stripe";

const secretKey = "sb_secret_" + "a1B2".repeat(6);
const practiceAddress = "https://club.someone.workers.dev";
const hook = practiceAddress + "/api/stripe/webhook";
const both = { STRIPE_TEST_KEY: testKey, PRACTICE_SECRET_KEY: secretKey };

let root: string;
let stripe: ReturnType<typeof standInStripe>;
let said: string[];
// The one row that the build keeps. tests/database/payments.test.ts tries the real one.
let kept: { id: string; url: string; secret: string } | undefined;
const client = {
  async query(sql: string, values: string[] = []) {
    if (sql.startsWith("insert")) {
      const [id = "", url = "", secret = ""] = values;
      kept = { id, url, secret };
    }
    if (sql.startsWith("update") && kept) kept.url = values[0] ?? "";
    return { rows: kept && sql.startsWith("select") ? [{ ...kept }] : [] };
  },
};
const check = (values: object = both) =>
  checkPayments({
    root,
    app: "practice",
    values,
    say: (line: string) => said.push(line),
  });
const setUp = (more = {}) =>
  setUpPayments(client, {
    say: (line: string) => said.push(line),
    app: "practice",
    worker: "club",
    online: { address: practiceAddress },
    change: null,
    values: both,
    ...more,
  });
const price = (more = {}) =>
  writeFileSync(
    join(root, "payments.json"),
    JSON.stringify({ ...offer, ...more }),
  );
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "price-"));
  price();
  kept = undefined;
  said = [];
  stripe = standInStripe();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) =>
    stripe.fetch(url, init),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

it("the price in this app is one that Stripe can take", () => {
  expect(() => checkPrice(".")).not.toThrow();
});
it.each([
  [{ amount: 8.5 }, "in pence"],
  [{ amount: "800" }, "in pence"],
  [{ amount: 0 }, "in pence"],
  [{ currency: "£" }, "currency"],
  [{ interval: "monthly" }, "interval"],
  [{ stopping: "never" }, "stopping"],
  [{ name: " " }, "name"],
])("stops at a price like %o", async (wrong, says) => {
  price(wrong);
  await expect(check()).rejects.toThrow(says);
  expect(stripe.asked).toEqual([]);
});
it("says the price in words, and stops when pounds were written as pence", async () => {
  for (const [more, words] of [
    [{ amount: 800, interval: "month" }, "Your price: £8.00 a month."],
    [{ amount: 9900, interval: null }, "Your price: £99.00, paid once."],
    [{ amount: 500, interval: "month" }, "Your price: £5.00 a month."],
    [
      { amount: 150, interval: "month" },
      "Your price is £1.50 a month. If you meant £150, write 15000.",
    ],
  ] as const) {
    price({ currency: "gbp", ...more });
    await check();
    expect(said.pop()).toBe(words);
  }
  price({ amount: 50, currency: "gbp", interval: "month" });
  await expect(check()).rejects.toThrow(
    "your price is 50p a month. Write £50 as 5000.",
  );
  expect(said).toEqual([]);
});

it("asks Stripe for messages once, and keeps the secret", async () => {
  const first = await setUp();
  expect(first.STRIPE_WEBHOOK_SECRET).toContain(messageSecret);
  // Stripe turns off an address that failed for days. The next build turns it on again.
  stripe.endpoints[0]!.status = "disabled";
  expect(await setUp()).toEqual(first);
  expect(stripe.endpoints).toMatchObject([
    {
      url: hook,
      status: "enabled",
      enabled_events: [
        "checkout.session.completed",
        "customer.subscription.updated",
        "customer.subscription.deleted",
        "charge.refunded",
      ],
    },
  ]);
  expect(said.join()).not.toContain(messageSecret);
});
it("replaces one it has no secret for, and leaves other apps' alone", async () => {
  await setUp();
  stripe.endpoints[0]!.url = "https://another.example/hook";
  stripe.endpoints.push({
    id: "we_old",
    url: hook,
    status: "enabled",
    enabled_events: [],
  });
  kept = undefined;
  await setUp();
  expect(stripe.endpoints.map(({ url }) => url)).toEqual([
    "https://another.example/hook",
    hook,
  ]);
  expect(stripe.endpoints[1]!.id).not.toBe("we_old");
});
it("a change asks for no messages", async () => {
  expect(await setUp({ change: "week-17" })).toEqual({
    STRIPE_SECRET_KEY: testKey,
  });
  expect(stripe.asked).toEqual([]);
});
it("stays off while it has no address of its own", async () => {
  const values = { STRIPE_LIVE_KEY: liveKey, LIVE_SECRET_KEY: secretKey };
  // Live, while online.json still holds the practice address.
  expect(await setUp({ app: "live", worker: "club-live", values })).toEqual({});
  expect(said.pop()).toContain("Paying is off");
  // A change says so too, before anyone merges it.
  const online = { address: null };
  expect(await setUp({ online, change: "week-17" })).toEqual({});
  expect(said.pop()).toContain("Paying is off");
  expect(stripe.endpoints).toEqual([]);
});
it("practice can be called club-live, with club-live-live for live", async () => {
  const appName = "club-live";
  const onLive = workerName("live", appName);
  const address = "https://club-live.someone.workers.dev";
  const live = "https://club-live-live.someone.workers.dev";
  const setup = await setUp({ worker: appName, online: { address } });
  expect(setup.STRIPE_WEBHOOK_SECRET).toContain(messageSecret);
  expect(stripe.endpoints[0]?.url).toBe(address + "/api/stripe/webhook");
  expect(messagesAddress("live", address, onLive)).toBeNull();
  expect(messagesAddress("practice", live, appName)).toBeNull();
  expect(messagesAddress("live", live, onLive)).toBe(
    live + "/api/stripe/webhook",
  );
  expect(messagesAddress("practice", practiceAddress, appName)).toBeNull();
});
it("each app has its own address", () => {
  const free = "https://club-live.someone.workers.dev";
  const own = "https://club.example";
  expect(messagesAddress("practice", practiceAddress, "club")).toBe(hook);
  expect(messagesAddress("live", practiceAddress, "club-live")).toBe(null);
  for (const address of [free, own]) {
    expect(messagesAddress("practice", address, "club")).toBe(null);
    expect(messagesAddress("live", address, "club-live")).toBe(
      address + "/api/stripe/webhook",
    );
  }
});
it.each([
  [401, "doesn't know the key in STRIPE_TEST_KEY"],
  [403, "isn't allowed"],
])("stops with a next step when Stripe answers %i", async (status, says) => {
  stripe.broken.status = status;
  const stopped = check();
  await expect(stopped).rejects.toThrow(says);
  await expect(stopped).rejects.not.toThrow(testKey);
});

it("tries what the key may do without making anything", async () => {
  await check();
  expect(stripe.endpoints).toEqual([]);
  expect(stripe.customers.size).toBe(0);
});
it.each([
  "customers",
  "subscriptions",
  "checkout/sessions",
  "invoices",
  "webhook_endpoints",
])("stops at a key that can't write %s", async (part) => {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) =>
    init.method === "POST" && url.includes(`/v1/${part}`)
      ? Response.json({}, { status: 403 })
      : stripe.fetch(url, init),
  );
  await expect(check()).rejects.toThrow("isn't allowed");
});

it("one key without the other keeps paying off, and names the row", async () => {
  const practice = readRows("practice", { STRIPE_TEST_KEY: testKey });
  expect(practice.missing).toContain("PRACTICE_SECRET_KEY");
  expect(practice.wrong.join()).toContain("Paying stays off");
  const live = readRows("live", { STRIPE_LIVE_KEY: liveKey }, "coach");
  expect(
    live.missing.filter((name: string) => name === "LIVE_SECRET_KEY"),
  ).toHaveLength(1);
  await check({ STRIPE_TEST_KEY: testKey });
  expect(await setUp({ values: { STRIPE_TEST_KEY: testKey } })).toEqual({});
  expect(await setUp({ values: { PRACTICE_SECRET_KEY: secretKey } })).toEqual(
    {},
  );
  expect(stripe.asked).toEqual([]);
});
