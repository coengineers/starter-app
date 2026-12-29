// Builds a practice copy with both payment keys on a real Supabase database, then runs the app with
// the settings that build wrote. Only Stripe is a stand-in.
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
// @ts-expect-error This package has no types here.
import pg from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import app from "../../apps/api/src/index";
import { isOpen } from "../../apps/api/src/modules/payments/domain/membership";
import { membershipStore } from "../../apps/api/src/modules/payments/infrastructure/supabase";
import { commandOutput, supabaseCommand } from "../../scripts/local-tools.mjs";
// @ts-expect-error The online build is plain JavaScript.
import { prepare } from "../../scripts/online/prepare.mjs";
// @ts-expect-error The online build is plain JavaScript.
import { emptyProject } from "../support/empty-project.mjs";
import { liveKey, message, signed, standInStripe, testKey } from "../stripe";

// A price of its own, so changing the one in payments.json keeps these checks passing.
const offer = vi.hoisted(() => ({
  name: "Club",
  amount: 800,
  currency: "gbp",
  interval: "month",
  stopping: "at the end",
}));
vi.mock("../../payments.json", () => ({ default: offer }));

const databaseUrl = "postgresql://postgres:postgres@127.0.0.1:58322/postgres";
const apiUrl = "http://127.0.0.1:58321";
const password = "invented-practice-words";
const home = "https://club.someone.workers.dev";
const status = JSON.parse(
  commandOutput(supabaseCommand(), "status", "-o", "json") ?? "{}",
);
const db = new pg.Client({ connectionString: databaseUrl });
const root = mkdtempSync(join(tmpdir(), "paying-"));
const stripe = standInStripe();
const realFetch = globalThis.fetch;
const said: string[] = [];
let coach = false;

async function build(branch = "main", address = home, course = "everyday") {
  const app = branch === "live" ? "LIVE" : "PRACTICE";
  for (const name of ["wrangler.jsonc", "apps/web/index.html"])
    cpSync(name, join(root, name));
  writeFileSync(
    join(root, "online.json"),
    JSON.stringify({ course, stage: "practice", address }),
  );
  coach = course === "coach";
  await prepare({
    env: {
      WORKERS_CI_BRANCH: branch,
      // Its name in Cloudflare counts, whatever wrangler.jsonc says.
      WRANGLER_CI_OVERRIDE_NAME: app === "LIVE" ? "club-live" : "club",
      [`${app}_DATABASE_URL`]: databaseUrl,
      [`${app}_PUBLISHABLE_KEY`]: status.PUBLISHABLE_KEY,
      [`${app}_SECRET_KEY`]: status.SECRET_KEY,
      ...(app === "LIVE"
        ? { STRIPE_LIVE_KEY: liveKey, LIVE_OWNER_EMAIL: "owner@example.test" }
        : { STRIPE_TEST_KEY: testKey, PRACTICE_PASSWORD: password }),
    },
    root,
    say: (line: string) => said.push(line),
  });
  const read = (name: string) => readFileSync(join(root, name), "utf8");
  const settings = JSON.parse(read("wrangler.jsonc"));
  return {
    vars: branch.startsWith("week") ? settings.previews.vars : settings.vars,
    secrets: JSON.parse(read(".online/secrets.json")),
  };
}
let env: Record<string, unknown>;
const messageSecret = () => String(env.STRIPE_WEBHOOK_SECRET);
const visitor = () =>
  createClient(apiUrl, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
async function signIn(name: string) {
  const client = visitor();
  const { data, error } = await client.auth.signInWithPassword({
    email: name + "@example.test",
    password,
  });
  if (error || !data.session) throw new Error("Sign in failed.");
  const headers = { Authorization: "Bearer " + data.session.access_token };
  return {
    client,
    id: data.user.id,
    call: (path: string, method = "GET", body?: string) =>
      app.request(home + "/api" + path, { method, headers, body }, env),
  };
}
type Someone = Awaited<ReturnType<typeof signIn>>;
let a: Someone;
let b: Someone;
const rowOf = async ({ id }: Someone) =>
  (
    await db.query("select * from public.memberships where member_id = $1", [
      id,
    ])
  ).rows[0];
const hear = (init: RequestInit) =>
  app.request(home + "/api/stripe/webhook", init, env);

beforeAll(async () => {
  globalThis.fetch = async (input, init) => {
    const address = String(input);
    if (address.startsWith("https://api.stripe.com/"))
      return stripe.fetch(address, init);
    const response = await realFetch(input, init);
    // The checks' Supabase doesn't confirm emails, and lets anyone sign up. A learner's confirms them,
    // and a coach's lets nobody sign up.
    return address.endsWith("/auth/v1/settings") && response.ok
      ? Response.json({
          ...((await response.json()) as object),
          mailer_autoconfirm: false,
          disable_signup: coach,
        })
      : response;
  };
  cpSync("supabase", join(root, "supabase"), {
    recursive: true,
    filter: (path) => !path.includes(".temp"),
  });
  writeFileSync(join(root, "payments.json"), JSON.stringify(offer));
  await db.connect();
  await emptyProject(db);
  const { vars, secrets } = await build();
  env = { ...vars, ...secrets };
  a = await signIn("member-a");
  b = await signIn("member-b");
});
afterAll(async () => {
  globalThis.fetch = realFetch;
  // Without the build's mark, as the checks' own start leaves it.
  await db.query(
    "drop schema if exists practice_build, live_build, live_copies cascade",
  );
  await db.end();
  rmSync(root, { recursive: true, force: true });
});

it("the build asks Stripe for its messages once, and shows no key", async () => {
  const { vars, secrets } = await build();
  expect(stripe.endpoints.map(({ url }) => url)).toEqual([
    home + "/api/stripe/webhook",
  ]);
  expect(secrets.STRIPE_WEBHOOK_SECRET).toBe(messageSecret());
  expect(secrets.STRIPE_SECRET_KEY).toBe(testKey);
  const change = await build("week-17");
  expect(change.secrets.STRIPE_WEBHOOK_SECRET).toBeUndefined();
  expect(change.vars.APP_KEYS).toContain("STRIPE_SECRET_KEY");
  // From Week 21 the address is the live one. Practice keeps the messages it has.
  const later = await build("main", "https://club.example");
  expect(later.secrets.STRIPE_WEBHOOK_SECRET).toBe(messageSecret());
  expect(stripe.endpoints).toHaveLength(1);
  const shown = JSON.stringify([said, vars, change.vars]);
  for (const secret of [testKey, status.SECRET_KEY, messageSecret()])
    expect(shown).not.toContain(secret);
});

it("a member pays and gets in, and member B stays out", async () => {
  expect((await a.call("/members")).status).toBe(403);
  expect((await a.call("/payments/checkout", "POST")).status).toBe(200);
  const page = stripe.pages.at(-1)!;
  // Not paid yet, whatever the address says.
  const back = "/payments/return?session_id=" + page.id;
  expect(await (await a.call(back)).json()).toEqual({ state: "unpaid" });
  expect((await a.call("/members")).status).toBe(403);
  stripe.pay(page);
  expect((await b.call(back)).status).toBe(404);
  expect(await (await a.call(back)).json()).toEqual({ state: "open" });
  expect((await a.call("/members")).status).toBe(200);
  const refused = await b.call("/members");
  expect(refused.status).toBe(403);
  expect(await refused.json()).toEqual({ error: "This part is for members." });
});

it("a member reads their own membership, and nobody changes one", async () => {
  const earlier = await rowOf(a);
  const mine = await a.client.from("memberships").select();
  expect(mine.data).toHaveLength(1);
  expect((await b.client.from("memberships").select()).data).toEqual([]);
  expect((await visitor().from("memberships").select()).error).toBeTruthy();
  const free = { status: "active", period_end: null, stops: false };
  for (const { client, id } of [a, b]) {
    const memberships = () => client.from("memberships");
    for (const { error } of [
      await memberships().insert({
        ...free,
        member_id: id,
        stripe_customer_id: "cus_x",
      }),
      await memberships().upsert({
        ...free,
        member_id: id,
        stripe_customer_id: "cus_x",
      }),
      await memberships().update(free).eq("member_id", a.id),
      await memberships().delete().eq("member_id", a.id),
      await client.from("stripe_events").select(),
      await client.from("stripe_events").insert({ id: "evt_x", type: "x" }),
    ])
      expect(error).toBeTruthy();
  }
  expect(await rowOf(a)).toEqual(earlier);
  expect(await rowOf(b)).toBeUndefined();
});

it("a paid table opens for members only", async () => {
  await db.query(
    `create table public.sample_paid (words text);
     alter table public.sample_paid enable row level security;
     grant select on public.sample_paid to authenticated;
     create policy members_read on public.sample_paid for select to authenticated using ((select public.is_member()));
     insert into public.sample_paid values ('for members');
     notify pgrst, 'reload schema';`,
  );
  try {
    await expect
      .poll(async () => (await a.client.from("sample_paid").select()).data)
      .toEqual([{ words: "for members" }]);
    expect((await b.client.from("sample_paid").select()).data).toEqual([]);
    expect((await visitor().rpc("is_member")).error).toBeTruthy();
    // They were removed, and still hold their old pass. A is the owner here, so nobody is for now.
    const removed = (until: string, owner: string) =>
      db.query(
        `update auth.users set banned_until = ${until} where email = 'member-a@example.test';
         update public.app_owner set email = ${owner};`,
      );
    await removed("now() + interval '1 day'", "null");
    expect((await a.client.from("sample_paid").select()).data).toEqual([]);
    await removed("null", "'member-a@example.test'");
    expect((await a.client.from("sample_paid").select()).data).toHaveLength(1);
    // A month that ran out two days ago, with no word from Stripe since.
    await db.query(
      "update public.memberships set period_end = now() - interval '2 days'",
    );
    expect((await a.client.from("sample_paid").select()).data).toEqual([]);
  } finally {
    await db.query(
      "drop table public.sample_paid; update public.memberships set updated_at = 'epoch'",
    );
  }
  expect((await a.call("/members")).status).toBe(200);
});

it("a paid month has 24 hours' grace in the app and the database, whatever the clocks do", async () => {
  // Two made-up time zones: in one the clocks went forward at the start of today, in the other back.
  const today = new Date();
  const start = Date.UTC(today.getUTCFullYear(), 0, 1);
  const day = Math.floor((today.getTime() - start) / 86_400_000);
  const other = (day + 180) % 365;
  try {
    for (const zone of [
      `AAA0BBB,${day}/0,${other}/0`,
      `AAA0BBB,${other}/0,${day}/0`,
    ])
      for (const [minutes, open] of [
        [23 * 60 + 30, true],
        [24 * 60 + 30, false],
      ] as const) {
        const { rows } = await db.query(
          "update public.memberships set period_end = now() - make_interval(mins => $1) where member_id = $2 returning period_end",
          [minutes, a.id],
        );
        const periodEnd = rows[0].period_end.toISOString();
        expect(isOpen({ status: "active", periodEnd, stops: false })).toBe(
          open,
        );
        await db.query("begin");
        await db.query(
          "select set_config('timezone', $1, true), set_config('request.jwt.claims', $2, true), set_config('role', 'authenticated', true)",
          [zone, JSON.stringify({ sub: a.id })],
        );
        const said = await db.query(
          "select public.is_member() as open, extract(epoch from now() - (now() - interval '1 day'))::int as day",
        );
        await db.query("rollback");
        expect(said.rows[0].day).not.toBe(86_400);
        expect(said.rows[0].open).toBe(open);
      }
  } finally {
    await db.query("rollback");
    await db.query("update public.memberships set updated_at = 'epoch'");
  }
  expect((await a.call("/members")).status).toBe(200);
});

it("one message twice, a bad signature, then a cancellation", async () => {
  const { stripe_customer_id: customer } = await rowOf(a);
  const count = async () =>
    (await db.query("select count(*)::int as n from public.stripe_events"))
      .rows[0].n;
  const renewed = message("evt_1", "customer.subscription.updated", customer);
  const send = (said: object) =>
    hear(signed(said, { secret: messageSecret() }));

  const before = await count();
  expect((await send(renewed)).status).toBe(200);
  const once = await rowOf(a);
  expect((await send(renewed)).status).toBe(200);
  expect(await rowOf(a)).toEqual(once);
  expect(await count()).toBe(before + 1);

  const ended = message("evt_2", "customer.subscription.deleted", customer);
  expect((await hear(signed(ended, { secret: "whsec_other" }))).status).toBe(
    400,
  );
  expect(await rowOf(a)).toEqual(once);
  expect((await a.call("/members")).status).toBe(200);

  stripe.subscriptions[0]!.status = "canceled";
  expect((await send(ended)).status).toBe(200);
  expect((await rowOf(a)).status).toBe("ended");
  expect((await a.call("/members")).status).toBe(403);
  // The first message, arriving late.
  expect((await send({ ...renewed, id: "evt_3" })).status).toBe(200);
  expect((await a.call("/members")).status).toBe(403);
});

it("an older answer from Stripe never replaces a newer one", async () => {
  const store = membershipStore(apiUrl, status.SECRET_KEY);
  const open = { status: "active", periodEnd: null, stops: false } as const;
  const now = await store.find(a.id);
  const earlier = new Date(now!.checkedAt.getTime() - 1);
  expect(await store.save(a.id, open, earlier)).toBe(null);
  expect(await store.find(a.id)).toEqual(now);
});

it("a live app keeps its messages from one build to the next", async () => {
  await emptyProject(db);
  const address = "https://club.example";
  const first = await build("live", address);
  expect(first.vars.APP_ENV).toBe("live");
  expect(first.secrets.STRIPE_SECRET_KEY).toBe(liveKey);
  expect(first.secrets.STRIPE_WEBHOOK_SECRET).toBeTruthy();
  expect((await build("live", address)).secrets).toEqual(first.secrets);
  expect(stripe.endpoints.map(({ url }) => url)).toEqual([
    home + "/api/stripe/webhook",
    address + "/api/stripe/webhook",
  ]);
  expect(said.join()).not.toContain(liveKey);
});

it("the owner removes people who pay, and nothing more is taken", async () => {
  await emptyProject(db);
  const { vars, secrets } = await build(
    "live",
    "https://club.example",
    "coach",
  );
  env = { ...vars, ...secrets };
  const admin = createClient(apiUrl, status.SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const person = (name: string) => ({
    email: name + "@example.test",
    password,
  });
  await admin.auth.admin.createUser({
    ...person("owner"),
    email_confirm: true,
  });
  const owner = await signIn("owner");
  await owner.call("/people/door", "PUT", '{"open":true}');
  // Everyone else comes in by the owner's link.
  const arrive = async (name: string) => {
    const { email } = person(name);
    const made = await owner.call("/people", "POST", JSON.stringify({ email }));
    const { link } = (await made.json()) as { link: string };
    const joining = { ...person(name), link: link.split("#")[1] };
    await owner.call("/people/join", "POST", JSON.stringify(joining));
    return signIn(name);
  };
  const paying = await arrive("paying");
  const late = await arrive("late");
  const remove = async (name: string) => {
    const people = (await (await owner.call("/people")).json()) as {
      id: string;
      email: string;
    }[];
    const { id } = people.find(({ email }) => email.startsWith(name))!;
    return (await owner.call("/people/" + id, "DELETE")).status;
  };

  await paying.call("/payments/checkout", "POST");
  stripe.pay(stripe.pages.at(-1)!);
  expect((await paying.call("/members")).status).toBe(200);
  stripe.broken.status = 500;
  expect(await remove("paying")).toBe(503);
  stripe.broken.status = null;
  expect((await paying.call("/members")).status).toBe(200);

  // Late pays while the owner is removing them, if their page is still open by then.
  await late.call("/payments/checkout", "POST");
  const page = stripe.pages.at(-1)!;
  const answer = stripe.fetch;
  stripe.fetch = (url, init) => {
    const said = answer(url, init);
    if (url.includes("/charges") && page.status === "open") stripe.pay(page);
    return said;
  };
  for (const [name, removed] of Object.entries({ late, paying })) {
    expect(await remove(name)).toBe(200);
    expect((await removed.call("/members")).status).toBe(401);
    expect(await rowOf(removed)).toBeUndefined();
  }

  // Quick presses Pay just after their pages were closed, and pays once they are gone.
  const quick = await arrive("quick");
  await quick.call("/payments/checkout", "POST");
  const { stripe_customer_id: customer } = await rowOf(quick);
  const usual = globalThis.fetch;
  let pressed = false;
  globalThis.fetch = async (input, init) => {
    const said = await usual(input, init);
    if (!pressed && String(input).includes("/v1/charges")) {
      pressed = true;
      await quick.call("/payments/checkout", "POST");
    }
    return said;
  };
  expect(await remove("quick")).toBe(200);
  globalThis.fetch = usual;
  const reopened = stripe.pages.at(-1)!;
  expect(reopened.status).toBe("open");
  stripe.pay(reopened);
  expect(stripe.subscriptions.at(-1)).toMatchObject({
    customer,
    status: "active",
  });
  const paid = message("evt_late", "checkout.session.completed", customer);
  const heard = await hear(signed(paid, { secret: messageSecret() }));
  expect(heard.status).toBe(200);

  for (const { status } of stripe.subscriptions)
    expect(status).toBe("canceled");
});
