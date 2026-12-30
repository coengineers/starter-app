// Gets Stripe ready once both keys are in. Before the database is opened it checks the price and the
// key. After, it asks Stripe to send its messages to the main address. It charges nobody.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Stop } from "./stop.mjs";

const events = [
  "checkout.session.completed",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "charge.refunded",
];

// Everything the running app does with its key. Nothing here exists or is made: Stripe only says
// whether the key would be allowed.
const jobs = [
  ["GET", "charges?limit=1"],
  ["POST", "customers/none"],
  ["POST", "subscriptions/none"],
  ["POST", "checkout/sessions/none/expire"],
  ["POST", "invoices/none/void"],
  ["POST", "webhook_endpoints/none"],
];

// Gives back a line with the price in words, because an amount in pence is easy to get wrong.
export function checkPrice(root) {
  let price;
  try {
    price = JSON.parse(readFileSync(join(root, "payments.json"), "utf8"));
  } catch {
    throw new Stop("payments.json can't be read. Check its commas and quotes.");
  }
  const { name, amount, currency, interval, stopping } = price ?? {};
  const wrong =
    typeof name !== "string" || !name.trim() || name.length > 200
      ? '"name" must say what people are buying.'
      : !Number.isSafeInteger(amount) || amount < 1 || amount > 99_999_999
        ? '"amount" is in pence, so £8 is 800. The least is 100.'
        : !["gbp", "eur", "usd"].includes(currency)
          ? '"currency" must be "gbp", "eur" or "usd".'
          : !["month", "year", null].includes(interval)
            ? '"interval" must be "month", "year" or null for paying once.'
            : !["at the end", "straight away"].includes(stopping)
              ? '"stopping" must be "at the end" or "straight away".'
              : null;
  if (wrong) throw new Stop("In payments.json, " + wrong);
  const money = new Intl.NumberFormat("en-GB", { style: "currency", currency });
  const often = interval ? " a " + interval : ", paid once";
  const words = money.format(amount / 100) + often;
  const meant = money.format(amount).replace(".00", "");
  if (amount < 100)
    throw new Stop(
      `In payments.json, your price is ${currency === "gbp" ? amount + "p" + often : words}. Write ${meant} as ${amount * 100}.`,
    );
  return amount < 500
    ? `Your price is ${words}. If you meant ${meant}, write ${amount * 100}.`
    : `Your price: ${words}.`;
}

function stripe(key, row) {
  async function send(method, path, fields = {}) {
    let response;
    try {
      response = await fetch("https://api.stripe.com/v1/" + path, {
        method,
        body: method === "POST" ? new URLSearchParams(fields) : undefined,
        headers: { Authorization: "Bearer " + key },
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new Stop(
        "Stripe didn't answer. Wait two minutes, then press Retry build.",
      );
    }
    if (response.status === 401)
      throw new Stop(
        `Stripe doesn't know the key in ${row}. Make a new one in Stripe, under API keys, and put it in that row. Then press Retry build.`,
      );
    if (response.status === 403)
      throw new Stop(
        `The key in ${row} isn't allowed to do enough. In Stripe, under API keys, give it Write for Customers, Checkout Sessions, Invoices, Subscriptions and Webhook Endpoints, and Read for Charges. Then press Retry build.`,
      );
    return response;
  }
  // Gives back null when Stripe doesn't have it.
  async function ask(method, path, fields) {
    const response = await send(method, path, fields);
    if (response.status === 404) return null;
    if (!response.ok)
      throw new Stop(
        `Stripe couldn't finish this step (code ${response.status}). Press Retry build. If it stops here again, paste this line to your assistant and ask what to try next.`,
      );
    return response.json();
  }
  return { send, ask };
}

const rowOf = (app) => (app === "live" ? "STRIPE_LIVE_KEY" : "STRIPE_TEST_KEY");
const hasBothKeys = (app, values) =>
  Boolean(values[rowOf(app)] && values[`${app.toUpperCase()}_SECRET_KEY`]);

export async function checkPayments({ root, app, values, say }) {
  if (!hasBothKeys(app, values)) return;
  say(checkPrice(root));
  const { send } = stripe(values[rowOf(app)], rowOf(app));
  await Promise.all(jobs.map(([method, path]) => send(method, path)));
}

// Where Stripe sends its messages, or null when online.json holds the other app's address: from
// Week 21 it is the live one, and the practice app keeps the messages it already has.
export function messagesAddress(app, address, worker) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const [first] = url.hostname.split(".");
  const ours = url.hostname.endsWith(".workers.dev")
    ? first === worker
    : app === "live";
  return url.protocol === "https:" && ours
    ? url.origin + "/api/stripe/webhook"
    : null;
}

// Gives back the secret that signs Stripe's messages. Stripe shows it once, so it is kept in the
// build's own schema, which no member can reach.
async function listen(client, ask, { app, address, worker }) {
  const kept = `${app}_build.stripe_messages`;
  await client.query(
    `create table if not exists ${kept} (only_one boolean primary key default true check (only_one), id text not null, url text not null, secret text not null);
     alter table ${kept} enable row level security;`,
  );
  const { rows } = await client.query(`select id, url, secret from ${kept}`);
  const [known] = rows;
  const url = messagesAddress(app, address, worker) ?? known?.url;
  if (!url) return null;
  const wanted = {
    url,
    ...Object.fromEntries(
      events.map((name, index) => [`enabled_events[${index}]`, name]),
    ),
  };
  if (
    known &&
    (await ask("POST", "webhook_endpoints/" + known.id, {
      ...wanted,
      disabled: "false",
    }))
  ) {
    await client.query(`update ${kept} set url = $1`, [url]);
    return known.secret;
  }
  // One at this address that we hold no secret for is no use to us.
  const { data } = await ask("GET", "webhook_endpoints?limit=100");
  for (const one of data)
    if (one.url === url) await ask("DELETE", "webhook_endpoints/" + one.id);
  const made = await ask("POST", "webhook_endpoints", wanted);
  await client.query(
    `insert into ${kept} (id, url, secret) values ($1, $2, $3)
     on conflict (only_one) do update set id = excluded.id, url = excluded.url, secret = excluded.secret`,
    [made.id, url, made.secret],
  );
  return made.secret;
}

// Gives back the keys that turn paying on in the app, or none.
export async function setUpPayments(
  client,
  { say, app, worker, online, change, values },
) {
  if (!hasBothKeys(app, values)) return {};
  const off = () => {
    say(
      "Paying is off. Stripe needs somewhere to send its messages, so put this app's own address in online.json.",
    );
    return {};
  };
  const { address } = online;
  if (!address) return off();
  const keys = { STRIPE_SECRET_KEY: values[rowOf(app)] };
  // Stripe sends nothing to a change. It asks Stripe itself.
  if (!change) {
    const { ask } = stripe(keys.STRIPE_SECRET_KEY, rowOf(app));
    const secret = await listen(client, ask, { app, address, worker });
    if (!secret) return off();
    keys.STRIPE_WEBHOOK_SECRET = secret;
  }
  say("Paying is on.");
  return keys;
}
