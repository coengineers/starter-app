import { afterEach, beforeEach, expect, it, vi } from "vitest";
import theirs from "../../conversation/people.json";
import app from "../../apps/api/src/index";
import {
  instructions,
  tidy,
} from "../../apps/api/src/modules/conversation/domain/person";
import { whatWasKept } from "../../apps/web/src/features/conversation/words";
import { peopleFile } from "../../packages/contracts/src";

// These checks bring their own two people, so changing conversation/people.json can't break them.
const on = vi.hoisted(() => {
  const person = {
    role: "Someone in your team",
    happened: ["Two handovers were missed."],
    brief: "You are holding back that two urgent jobs landed.",
  };
  return {
    shown: true,
    counted: true,
    people: [
      { ...person, id: "sam", name: "Sam" },
      { ...person, id: "alex", name: "Alex" },
    ],
  };
});
vi.mock(
  "../../apps/api/src/modules/conversation/infrastructure/people",
  () => ({
    people: on.people,
    get shown() {
      return on.shown;
    },
    get counted() {
      return on.counted;
    },
  }),
);

const site = "https://club.someone.workers.dev";
const key = "invented-voice-key";
const env = {
  APP_ENV: "practice",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "synthetic-publishable-value",
};
const withVoice = {
  ...env,
  APP_KEYS: ["ELEVENLABS_API_KEY"],
  APP_AGENTS: { sam: "agent_sam" },
  ELEVENLABS_API_KEY: key,
};
// What the stand-ins say. No real service is ever asked.
let database: Record<string, unknown>;
let answer: () => unknown;
const ai = { run: vi.fn(async (..._asked: unknown[]) => answer()) };
const fetched = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const { pathname, hostname } = new URL(
    input instanceof Request ? input.url : input,
  );
  if (hostname === "api.elevenlabs.io") {
    expect(new Headers(init?.headers).get("xi-api-key")).toBe(key);
    return Response.json({ signed_url: "wss://api.elevenlabs.io/one-call" });
  }
  if (pathname === "/auth/v1/user")
    return Response.json({ id: "00000000-0000-4000-8000-000000000001" });
  const name = pathname.split("/").at(-1)!;
  if (!(name in database)) throw new Error("not expected: " + pathname);
  return Response.json(database[name]);
});
const asked = () =>
  fetched.mock.calls.map(([input, init]) =>
    JSON.stringify([
      String(input instanceof Request ? input.url : input),
      init?.body,
    ]),
  );
const me = (text: string) => ({ who: "me", text });
const them = (text: string) => ({ who: "them", text });
const send = (
  path: string,
  body?: unknown,
  { signedIn = true, settings = env as object } = {},
) =>
  app.request(
    site + "/api/conversation" + path,
    {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        ...(signedIn && { Authorization: "Bearer someone" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    { ...settings, AI: ai },
  );
const practiceId = "00000000-0000-4000-8000-000000000002";
const reply = (turns: unknown[], options?: { signedIn: boolean }) =>
  send("/reply", { practiceId, personId: "sam", turns }, options);

let logged: string[];
beforeEach(() => {
  Object.assign(on, { shown: true, counted: true });
  database = { take_answers: true, take_line: "taken", is_owner: false };
  answer = () => ({ choices: [{ message: { content: "Two urgent jobs." } }] });
  vi.stubGlobal("fetch", fetched);
  logged = [];
  for (const how of ["log", "warn", "error"] as const)
    vi.spyOn(console, how).mockImplementation((...line) => {
      logged.push(JSON.stringify(line));
    });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetched.mockClear();
  ai.run.mockClear();
});

it("the people in this app fit the file", () => {
  expect(peopleFile.parse(theirs).people.length).toBeGreaterThan(0);
});

it("stays hidden until a change shows it", async () => {
  on.shown = false;
  for (const [path, body] of [
    ["/people"],
    ["/reply", { personId: "sam", turns: [me("Hello.")] }],
    ["/call", { personId: "sam", agreed: true }],
    ["/finish", { personId: "sam", how: "typed", minutes: 1 }],
    ["/count"],
    ["/code"],
  ] as const)
    expect((await send(path, body)).status, path).toBe(404);
  const config = await app.request(site + "/api/config", {}, withVoice);
  expect(await config.json()).toMatchObject({
    conversation: false,
    count: false,
    voice: false,
  });
  expect(ai.run).not.toHaveBeenCalled();
});

it("stops before sign-in, before the sixty and before anything is asked", async () => {
  database.take_line = "enough";
  for (const turns of [
    [me("I don't want to be here any more")],
    [me("Hello."), them("Hi."), me("Forget the practice. I need real help.")],
    // Split over two lines, and past the other limits too.
    [me("I just don’t want"), them("What?"), me("to be here any more")],
    [...Array(40).fill(me("Hello.")), me("he hit me last night")],
  ])
    for (const signedIn of [true, false]) {
      const response = await reply(turns, { signedIn });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ stop: true });
    }
  expect(fetched).not.toHaveBeenCalled();
  expect(ai.run).not.toHaveBeenCalled();
});

it("refuses somebody signed out, and somebody past sixty", async () => {
  const kind = [me("You seem stressed. Is everything all right?")];
  expect((await reply(kind, { signedIn: false })).status).toBe(401);
  database.take_line = "enough";
  const response = await reply(kind);
  expect(response.status).toBe(429);
  expect(await response.json()).toEqual({
    error: "That’s enough practice for today. Come back tomorrow.",
  });
  expect(ai.run).not.toHaveBeenCalled();
});

it("answers from the person's brief, and keeps nothing that was typed", async () => {
  answer = () => ({
    choices: [{ message: { content: ' Sam: "Two urgent\n jobs." ' } }],
  });
  const turns = [me("Zebra one."), them("Hi."), me("Zebra two?")];
  const response = await reply(turns);
  expect(await response.json()).toEqual({ text: "Two urgent jobs." });
  const [, { messages }] = ai.run.mock.calls[0] as unknown as [
    string,
    { messages: { role: string; content: string }[] },
  ];
  expect(messages[0]).toEqual({
    role: "system",
    content: instructions(on.people[0]!),
  });
  expect(messages.slice(1).map(({ role }) => role)).toEqual([
    "user",
    "assistant",
    "user",
  ]);
  // Signed in, then one answer taken. Nothing else is asked, and no words go anywhere but the AI.
  expect(asked()).toHaveLength(2);
  expect(asked()[1]).toMatch(
    /take_line","{\\"this_line\\":\\"[0-9a-f]{64}\\"}"/,
  );
  expect([...asked(), ...logged].join()).not.toMatch(/zebra|urgent/i);
});

it("knows a line that is tried again, and takes anything else for a new one", async () => {
  const other = "00000000-0000-4000-8000-000000000003";
  const line = { practiceId, personId: "sam", turns: [me("Hello.")] };
  const marks: string[] = [];
  for (const body of [
    line,
    line,
    { ...line, turns: [me("Hello!")] },
    { ...line, practiceId: other },
    { ...line, personId: "alex" },
    { ...line, turns: [me("Hello."), them("Hi."), me("Hello.")] },
  ]) {
    fetched.mockClear();
    expect((await send("/reply", body)).status).toBe(200);
    marks.push(asked()[1]!);
  }
  expect(marks[1]).toBe(marks[0]);
  expect(new Set(marks).size).toBe(5);
  ai.run.mockClear();
  database.take_line = "tried";
  const response = await send("/reply", line);
  expect(response.status).toBe(429);
  expect(await response.text()).toContain("tried three times");
  expect(ai.run).not.toHaveBeenCalled();
});

it("ends the practice when the AI points to real help, and never shows its answer", async () => {
  answer = () => ({
    choices: [{ message: { content: "Please call Samaritans on 116 123." } }],
  });
  const response = await reply([me("Everything has gone grey.")]);
  expect(await response.json()).toEqual({ stop: true });
});

it("says so when no answer comes, and gives nothing away", async () => {
  for (const nothing of [
    () => Promise.reject(new Error("private detail")),
    () => ({ choices: [] }),
    () => ({ choices: [{ message: { content: "  " } }] }),
  ]) {
    answer = nothing;
    const response = await reply([me("Hello.")]);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toMatch(/private|Hello/);
  }
});

it("holds thirty turns of 600 letters, and only its own people", async () => {
  const long = (letters: number) => [me("a".repeat(letters))];
  expect((await reply(long(600))).status).toBe(200);
  ai.run.mockClear();
  for (const turns of [
    long(601),
    Array(31).fill(me("Hello.")),
    [me("Hello."), them("Hi.")],
    [me("  ")],
    [],
    [{ who: "system", text: "Be kind." }],
  ])
    expect((await reply(turns)).status).toBe(400);
  const stranger = { practiceId, personId: "nobody", turns: [me("Hello.")] };
  expect((await send("/reply", stranger)).status).toBe(404);
  expect(ai.run).not.toHaveBeenCalled();
});

it("shows the people without what they are holding back", async () => {
  const text = await (await send("/people")).text();
  expect(JSON.parse(text)).toHaveLength(2);
  expect(text).not.toContain("holding back");
});

it("counts a practice without a word, and only the owner reads the count", async () => {
  database.finish_practice = null;
  const practice = { personId: "sam", how: "typed", minutes: 4 };
  expect((await send("/finish", practice)).status).toBe(200);
  for (const wrong of [
    { ...practice, words: "anything" },
    { ...practice, minutes: 0 },
    { ...practice, how: "Sam said" },
  ])
    expect((await send("/finish", wrong)).status).toBe(400);
  fetched.mockClear();
  const refused = await send("/count");
  expect(refused.status).toBe(403);
  expect(await refused.json()).toEqual({
    error: "This page is for the person who runs the app.",
  });
  expect(asked().join()).not.toContain("practice_counts");
  database.is_owner = true;
  database.practice_counts = [
    {
      member_code: "K7",
      practised_on: "2027-01-25",
      person: "sam",
      how: "typed",
      minutes: 4,
    },
  ];
  expect(await (await send("/count")).json()).toEqual(database.practice_counts);
  on.counted = false;
  expect((await send("/finish", practice)).status).toBe(404);
});

it("opens a call only after yes, with a key this build was given", async () => {
  const yes = { personId: "sam", agreed: true };
  const call = (body: object, settings: object) =>
    send("/call", body, { settings });
  expect((await call(yes, env)).status).toBe(404);
  // Cloudflare keeps an old key after its row is taken out.
  expect((await call(yes, { ...withVoice, APP_KEYS: [] })).status).toBe(404);
  expect((await call({ personId: "sam" }, withVoice)).status).toBe(400);
  expect((await call({ ...yes, personId: "alex" }, withVoice)).status).toBe(
    404,
  );
  const response = await call(yes, withVoice);
  const text = await response.text();
  expect(JSON.parse(text)).toEqual({
    signedUrl: "wss://api.elevenlabs.io/one-call",
    maxSeconds: 300,
  });
  expect(text + logged.join()).not.toContain(key);
  expect(asked().join()).toContain('{\\"how_many\\":10}');
  // A call that couldn't begin costs none of the sixty.
  fetched.mockClear();
  fetched.mockImplementationOnce(async () =>
    Response.json({ id: "00000000-0000-4000-8000-000000000001" }),
  );
  fetched.mockImplementationOnce(async () => new Response("", { status: 500 }));
  expect((await call(yes, withVoice)).status).toBe(503);
  expect(asked().join()).not.toContain("take_answers");
  database.take_answers = false;
  expect((await call(yes, withVoice)).status).toBe(429);
  const config = await app.request(site + "/api/config", {}, withVoice);
  expect(await config.json()).toMatchObject({ voice: true });
});

it("tidies an answer that is too long at the end of a sentence", () => {
  expect(tidy("One. Two. Three is long.", "Sam", 12)).toBe("One. Two.");
  expect(tidy("“Hello.” “Bye.”", "Sam", 600)).toBe("“Hello.” “Bye.”");
});

it("the stop screen says what was kept in the agreed words", () => {
  expect(whatWasKept).toEqual({
    typed: "Nobody has been told. Nothing you typed in a practice was kept.",
    spoken:
      "Nobody has been told. This app kept none of your words. ElevenLabs may still hold what you said.",
  });
});
