import { Hono, type Context, type MiddlewareHandler } from "hono";
import {
  parseConfiguration,
  parseOpenConfiguration,
} from "../../../../packages/config/src";
import {
  doorInput,
  inviteInput,
  joinInput,
  personId,
  type Me,
} from "../../../../packages/contracts/src";
import { accountsToRemove, joinByLink } from "../composition";
import type { AppContext } from "./context";
// A coach's live app has a door, and lets people in by a link. No other copy does.
const hasDoor = (env: unknown) => {
  const config = parseConfiguration(env);
  return config.APP_ENV === "live" && config.APP_COURSE === "coach";
};
const read = (c: Context) => c.req.json().catch(() => null);

const refusedLink =
  "This link doesn't work. It may have been used, or it was made for another email. Ask the person who sent it for a new one.";

export async function join(c: Context<AppContext>) {
  if (!hasDoor(c.env)) return c.json({ error: "Not found." }, 404);
  const input = joinInput.safeParse(await read(c));
  if (input.error?.issues.some(({ path }) => path[0] === "link"))
    return c.json({ error: refusedLink }, 403);
  if (!input.success)
    return c.json(
      { error: "Check your email, and use 12 to 72 characters." },
      400,
    );
  try {
    await joinByLink(c.env, input.data);
    return c.json({ joined: true }, 201);
  } catch (error) {
    const why = error instanceof Error ? error.message : "";
    if (why === "LINK_REFUSED") return c.json({ error: refusedLink }, 403);
    if (why === "LINK_BUSY")
      return c.json(
        {
          error:
            "Your last try may still be going through. Wait a minute, then try again.",
        },
        403,
      );
    if (why === "PASSWORD_WEAK")
      return c.json(
        { error: "That password is easy to guess. Try another." },
        400,
      );
    throw error;
  }
}

export async function me(c: Context<AppContext>) {
  const { people } = c.get("services");
  const owner = await people.isOwner();
  const door = hasDoor(c.env);
  const open = door ? await people.doorIsOpen() : true;
  return c.json<Me>({
    owner,
    closed: !open && !owner,
    door: door ? open : null,
  });
}

// While the door is shut, only the owner gets past this line.
export const door: MiddlewareHandler<AppContext> = async (c, next) => {
  if (hasDoor(c.env)) {
    const { people } = c.get("services");
    if (!(await people.doorIsOpen()) && !(await people.isOwner()))
      return c.json(
        { error: "This app is closed for now. Ask the person who runs it." },
        403,
      );
  }
  return next();
};

export const people = new Hono<AppContext>();
people.use("*", async (c, next) => {
  if (!hasDoor(c.env)) return c.json({ error: "Not found." }, 404);
  if (!(await c.get("services").people.isOwner()))
    return c.json(
      { error: "Only the person who runs this app can do that." },
      403,
    );
  return next();
});
people.get("/", async (c) => c.json(await c.get("services").people.list()));
people.post("/", async (c) => {
  const { email } = inviteInput.parse(await read(c));
  try {
    const link = await c.get("services").people.invite(email);
    // After the #, so the secret part is never sent to a server or kept in a log.
    return c.json({ link: new URL(c.req.url).origin + "/join#" + link }, 201);
  } catch (error) {
    if (error instanceof Error && error.message === "OWN_EMAIL")
      return c.json({ error: "That's your own email." }, 409);
    throw error;
  }
});
people.put("/door", async (c) => {
  const { open } = doorInput.parse(await read(c));
  await c.get("services").people.setDoor(open);
  return c.json({ open });
});
people.delete("/:id", async (c) => {
  const id = personId.parse(c.req.param("id"));
  const accounts = accountsToRemove(c.env, parseOpenConfiguration(c.env));
  try {
    return c.json({
      left: await c.get("services").people.remove(id, accounts),
    });
  } catch (error) {
    const why = error instanceof Error ? error.message : "";
    if (why === "STILL_PAYING")
      return c.json(
        {
          error:
            "Stripe didn't answer, so we couldn't stop their payments. They're still in. Try again in a few minutes.",
        },
        503,
      );
    if (why === "MORE_TO_REMOVE")
      return c.json(
        {
          error:
            "They can't sign in any more. There are more files to remove. Press Remove again to carry on.",
        },
        503,
      );
    throw error;
  }
});
