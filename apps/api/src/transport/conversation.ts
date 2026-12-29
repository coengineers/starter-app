import { Hono, type Context, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { appKey, parseConfiguration } from "../../../../packages/config/src";
import {
  callInput,
  callOutput,
  conversationLimits,
  enoughToday,
  finishInput,
  madeUpPeople,
  replyInput,
  replyOutput,
  triedEnough,
  type PracticeRow,
} from "../../../../packages/contracts/src";
import { pointsToHelp, risk, warmUp } from "../../../../packages/safety/src";
import { linkToACall } from "../modules/conversation/infrastructure/elevenlabs";
import {
  counted,
  people,
  shown,
} from "../modules/conversation/infrastructure/people";
import { workersAi } from "../modules/conversation/infrastructure/workers-ai";
import type { AppContext } from "./context";
// What a person types is read, answered and forgotten. Never store it, log it or put it in an error.

if (shown) warmUp();
const read = (c: Context) => c.req.json().catch(() => null);
const names = people.map(({ name }) => name);

// The safety stop comes first: before sign-in, before the sixty a day and before a door that is
// shut. The page has already looked, so this is the second look at the same words.
const lines = z.object({
  turns: z.array(z.object({ who: z.string(), text: z.string() })),
});
export const stopFirst: MiddlewareHandler<AppContext> = async (c, next) => {
  const said = shown ? lines.safeParse(await read(c)) : null;
  const mine = said?.data?.turns
    .filter(({ who }) => who === "me")
    .slice(-3)
    .map(({ text }) => text.slice(0, 2000));
  const last = mine?.pop();
  if (last && risk(last, mine, names))
    return c.json<z.infer<typeof replyOutput>>({ stop: true });
  return next();
};

// Talking out loud, if this build was given a key and could make the agents. Otherwise null.
function voice(env: unknown) {
  const key = appKey(env, "ELEVENLABS_API_KEY");
  const agents = parseConfiguration(env).APP_AGENTS;
  return key && Object.keys(agents).length ? { key, agents } : null;
}
export const conversationIsOn = (env: unknown) => ({
  conversation: shown,
  count: shown && counted,
  voice: shown && voice(env) !== null,
});

export const conversation = new Hono<AppContext>();
conversation.use("*", async (c, next) =>
  shown ? next() : c.json({ error: "Not found." }, 404),
);
const onceCounted: MiddlewareHandler<AppContext> = async (c, next) =>
  counted ? next() : c.json({ error: "Not found." }, 404);
const whoIs = (id: string) => people.find((person) => person.id === id);

conversation.get("/people", (c) => c.json(madeUpPeople.parse(people)));
conversation.post("/reply", async (c) => {
  const { practiceId, personId, turns } = replyInput.parse(await read(c));
  const person = whoIs(personId);
  if (!person) return c.json({ error: "Not found." }, 404);
  const text = await c
    .get("services")
    .conversation.reply(person, practiceId, turns, {
      ask: workersAi(c.env.AI),
      pointsToHelp: (answer) => pointsToHelp(answer, turns.at(-1)?.text, names),
      longest: conversationLimits.letters,
    });
  return c.json<z.infer<typeof replyOutput>>(text ? { text } : { stop: true });
});
conversation.post("/call", async (c) => {
  const { personId } = callInput.parse(await read(c));
  const on = voice(c.env);
  const agent = on?.agents[personId];
  if (!on || !agent) return c.json({ error: "Not found." }, 404);
  const signedUrl = await c
    .get("services")
    .conversation.call(() => linkToACall(on.key, agent));
  return c.json<z.infer<typeof callOutput>>({
    signedUrl,
    maxSeconds: conversationLimits.callSeconds,
  });
});
conversation.post("/finish", onceCounted, async (c) => {
  const practice = finishInput.parse(await read(c));
  if (!whoIs(practice.personId)) return c.json({ error: "Not found." }, 404);
  await c.get("services").conversation.finish(practice);
  return c.json({ done: true });
});
conversation.get("/code", onceCounted, async (c) =>
  c.json({ code: await c.get("services").conversation.code() }),
);
conversation.get("/count", onceCounted, async (c) =>
  c.json<PracticeRow[]>(await c.get("services").conversation.count()),
);
conversation.onError((error, c) => {
  if (error.message === "ENOUGH_TODAY")
    return c.json({ error: enoughToday }, 429);
  if (error.message === "TRIED_ENOUGH")
    return c.json({ error: triedEnough }, 429);
  if (error.message === "NOT_THE_OWNER")
    return c.json(
      { error: "This page is for the person who runs the app." },
      403,
    );
  throw error;
});
