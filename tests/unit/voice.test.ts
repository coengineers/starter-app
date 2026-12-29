import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
// @ts-expect-error The online build is plain JavaScript.
import { makeAgents } from "../../scripts/online/voice.mjs";

const key = "invented-voice-key";
const person = { id: "sam", name: "Sam", brief: "You missed two Fridays." };
let root: string;
let said: string[];
let made: Record<string, { name: string; platform_settings: any }>;
const run = (key?: string, change: string | null = null): Promise<object> =>
  makeAgents({
    root,
    app: "club",
    change,
    key,
    say: (line: string) => said.push(line),
  });
const people = (more: object) =>
  writeFileSync(
    join(root, "conversation/people.json"),
    JSON.stringify({ shown: true, people: [person], ...more }),
  );
// A stand-in for ElevenLabs that remembers what it is told.
const elevenLabs = vi.fn(async (address: string, init: RequestInit) => {
  const { pathname } = new URL(address);
  const id = pathname.split("/").at(-1)!;
  const body = init.body ? JSON.parse(String(init.body)) : null;
  if (id === "agents")
    return Response.json({
      agents: Object.entries(made).map(([agent_id, { name }]) => ({
        agent_id,
        name,
      })),
    });
  if (id === "create") {
    const agent_id = "agent_" + (Object.keys(made).length + 1);
    made[agent_id] = body;
    return Response.json({ agent_id });
  }
  if (body) made[id] = body;
  return Response.json(made[id]);
});
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "voice-"));
  mkdirSync(join(root, "conversation"));
  people({});
  said = [];
  made = {};
  elevenLabs.mockClear();
  vi.stubGlobal("fetch", elevenLabs);
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

it("makes one agent for each person, with recording off and nothing kept", async () => {
  expect(await run(key)).toEqual({ sam: "agent_1" });
  expect(made.agent_1).toMatchObject({
    name: "club: sam",
    conversation_config: { conversation: { max_duration_seconds: 300 } },
    platform_settings: {
      auth: { enable_auth: true },
      privacy: { record_voice: false, retention_days: 0 },
    },
  });
  expect(JSON.stringify(made.agent_1)).toContain(person.brief);
  // The next build updates the same one.
  expect(await run(key)).toEqual({ sam: "agent_1" });
  expect(Object.keys(made)).toEqual(["agent_1"]);
  // A change that isn't merged has its own, and leaves the main one as it was.
  const before = JSON.stringify(made.agent_1);
  people({ people: [{ ...person, brief: "Not merged yet." }] });
  expect(await run(key, "week-16")).toEqual({ sam: "agent_2" });
  expect(await run(key, "week-17")).toEqual({ sam: "agent_2" });
  expect(JSON.stringify(made.agent_1)).toBe(before);
  expect(said.join()).not.toContain(key);
});
it("asks nothing without a key, or while the conversation is hidden", async () => {
  expect(await run(undefined)).toEqual({});
  people({ shown: false });
  expect(await run(key)).toEqual({});
  expect(elevenLabs).not.toHaveBeenCalled();
});
it.each([
  [
    "ElevenLabs refused ELEVENLABS_API_KEY",
    async () => new Response("", { status: 401 }),
  ],
  ["ElevenLabs didn't answer", async () => Promise.reject(new Error(key))],
  [
    "ElevenLabs didn't turn recording off",
    async (address: string, init: RequestInit) => {
      const answer = await elevenLabs(address, init);
      if (made.agent_1)
        made.agent_1.platform_settings.privacy.record_voice = true;
      return answer;
    },
  ],
])("builds without the call when %s", async (words, answer) => {
  vi.stubGlobal("fetch", vi.fn(answer));
  expect(await run(key)).toEqual({});
  expect(said.join()).toContain(words);
  expect(said.join()).toContain("Everything else works.");
  expect(said.join()).not.toContain(key);
});
