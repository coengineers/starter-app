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
import {
  pointsToHelp,
  risk,
  warmUp,
  type Risk,
} from "../../../../packages/safety/src";
import { linkToACall } from "../modules/conversation/infrastructure/elevenlabs";
import {
  counted,
  people,
  shown,
} from "../modules/conversation/infrastructure/people";
import { workersAi } from "../modules/conversation/infrastructure/workers-ai";
import type { AppContext } from "./context";
// What a person types is read, answered and forgotten. Never store it, log it or put it in an error.

const read = (c: Context) => c.req.json().catch(() => null);
const names = people.map(({ name }) => name);
// Cloudflare's free plan gives each request 10 ms and starting up a whole second. The first two
// looks are much the slowest, so both happen while starting, on made-up words.
if (shown) {
  warmUp();
  for (let look = 0; look < 2; look++)
    risk("Hello. What got in the way? I’d like to hear it.", ["I see."], names);
}

// The safety stop comes first: before sign-in, before the sixty a day and before a door that is
// shut. The page has already looked, so this is the second look at the same words. It reads every
// line of theirs since the last answer: usually one, and more when a request was cut off before it
// got here. The lines before that had their turn, and are here only because a new one may finish
// them: "I just don't want", then "to be here any more". `risk` uses six of them at most.
const lines = z.object({
  turns: z.array(z.object({ who: z.string(), text: z.string() })),
});
export const stopFirst: MiddlewareHandler<AppContext> = async (c, next) => {
  const turns = shown ? lines.safeParse(await read(c)).data?.turns : null;
  const all = turns ?? [];
  const mine = all
    .filter(({ who }) => who === "me")
    .map(({ text }) => text.slice(0, 2000));
  const answered = all.map(({ who }) => who).lastIndexOf("them");
  // One with too many turns is refused below and never reaches the AI, so only its newest is read.
  const waiting =
    all.length > conversationLimits.turns ? 1 : all.length - 1 - answered;
  let heard: Risk = null;
  // Harm in any of them comes before work.
  for (let i = mine.length - 1; i >= 0 && i >= mine.length - waiting; i--) {
    const before = mine.slice(Math.max(0, i - 6), i);
    heard = risk(mine[i]!, before, names, atWork(c.env)) ?? heard;
    if (heard === "real") break;
  }
  if (heard)
    return c.json<z.infer<typeof replyOutput>>(
      heard === "work" ? { stop: true, work: true } : { stop: true },
    );
  return next();
};
// An Everyday app is for a club or a family, so it never hears about HR. Harm stops it all the same.
const atWork = (env: unknown) =>
  parseConfiguration(env).APP_COURSE !== "everyday";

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
  atWork: atWork(env),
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
