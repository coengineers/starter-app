import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { parseOpenConfiguration } from "../../../../../../packages/config/src";
import { payments } from "../../../composition";
import { membersOnly } from "../../../members-only";
import type { AppContext } from "../../../transport/context";
import { readMessage } from "../infrastructure/stripe";

type Payments = NonNullable<ReturnType<typeof payments>>;

// Stripe's own messages. Nobody is signed in here: the signature is the proof.
export const stripeMessages = new Hono<AppContext>();
stripeMessages.post("/webhook", async (c) => {
  const till = payments(c.env, parseOpenConfiguration(c.env));
  if (!till?.messageSecret) return c.json({ error: "Not found." }, 404);
  const message = await readMessage(
    await c.req.text(),
    c.req.header("Stripe-Signature") ?? "",
    till.messageSecret,
  );
  if (!message) return c.json({ error: "Not signed by Stripe." }, 400);
  await till.hear(message);
  return c.json({ received: true });
});

// Everything below is for someone who is signed in.
type SignedIn = AppContext & { Variables: { payments: Payments } };
const whenOn: MiddlewareHandler<SignedIn> = async (c, next) => {
  const till = payments(c.env, parseOpenConfiguration(c.env));
  if (!till) return c.json({ error: "Not found." }, 404);
  c.set("payments", till);
  await next();
};

// Ahead of the door.
export const ownMembership = new Hono<SignedIn>();
ownMembership.get("/membership", whenOn, async (c) =>
  c.json(await c.get("payments").membership(c.get("services").member)),
);
ownMembership.post("/stop", whenOn, async (c) =>
  c.json(await c.get("payments").stop(c.get("services").member)),
);

// Behind it.
export const paidRoutes = new Hono<SignedIn>();
paidRoutes.use("/payments/*", whenOn);
paidRoutes.use("/members/*", whenOn);
// The lock. Every address that starts /api/members is refused unless this person has paid.
paidRoutes.use("/members/*", async (c, next) => {
  if (!(await c.get("payments").mayEnter(c.get("services").member)))
    return c.json({ error: "This part is for members." }, 403);
  await next();
});
paidRoutes.get("/members", (c) => c.json(membersOnly));

paidRoutes.post("/payments/checkout", async (c) => {
  // The page sends nothing. The price and the person both come from here.
  const config = parseOpenConfiguration(c.env);
  const origin =
    ("APP_ORIGIN" in config && config.APP_ORIGIN) || new URL(c.req.url).origin;
  try {
    const url = await c
      .get("payments")
      .checkout(c.get("services").member, origin);
    return c.json({ url });
  } catch (error) {
    if (!(error instanceof Error && error.message === "PAYMENTS_BUSY"))
      throw error;
    return c.json({ error: "Payments are busy. Try again in an hour." }, 502);
  }
});
paidRoutes.get("/payments/return", async (c) => {
  const page = z
    .string()
    .regex(/^cs_\w{1,200}$/)
    .parse(c.req.query("session_id"));
  const state = await c
    .get("payments")
    .comeBack(c.get("services").member, page);
  return state ? c.json({ state }) : c.json({ error: "Not found." }, 404);
});
