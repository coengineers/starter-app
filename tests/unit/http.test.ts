import { it, expect, vi, afterEach } from "vitest";
import app from "../../apps/api/src/index";
// Hidden here, whatever this app's own conversation/people.json says.
vi.mock(
  "../../apps/api/src/modules/conversation/infrastructure/people",
  () => ({
    shown: false,
    counted: false,
    people: [],
  }),
);
const env = {
  APP_ENV: "local",
  APP_ORIGIN: "http://127.0.0.1:4310",
  SUPABASE_URL: "http://127.0.0.1:58321",
  SUPABASE_PUBLISHABLE_KEY: "synthetic-publishable-value",
};
afterEach(() => vi.unstubAllGlobals());
it("returns liveness without contacting a provider, with no-store and request ID", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const response = await app.request("http://127.0.0.1/api/health", {}, env);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("x-request-id")).toMatch(/^[\da-f-]{36}$/);
  expect(fetch).not.toHaveBeenCalled();
});
it("answers liveness before the app has its database and settings", async () => {
  const response = await app.request("http://127.0.0.1/api/health", {}, {});
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", version: "0.1.0" });
  const config = await app.request("http://127.0.0.1/api/config", {}, {});
  expect(config.status).toBe(503);
  expect(await config.text()).not.toContain("SUPABASE");
});
it("local configuration refuses public hostnames", async () => {
  const response = await app.request(
    "https://accidental.workers.dev/api/config",
    {},
    env,
  );
  expect(response.status).toBe(503);
});
const practice = {
  APP_ENV: "practice",
  APP_MISSING: [],
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "synthetic-publishable-value",
};
const change = "https://week-15-club.someone.workers.dev";
it.each([
  ["local", env, "http://127.0.0.1", "https://attacker.example"],
  ["practice", practice, change, "https://attacker.example"],
  ["practice", practice, change, "https://club.someone.workers.dev"],
  ["staging", { ...practice, APP_ENV: "staging" }, change, "null"],
  [
    "live",
    { ...practice, APP_ENV: "live", APP_ORIGIN: "https://club.example" },
    "https://club-live.someone.workers.dev",
    "https://club-live.someone.workers.dev",
  ],
])(
  "on %s, refuses a request from another site before doing anything",
  async (_, settings, address, Origin) => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const response = await app.request(
      address + "/api/files",
      { headers: { Origin, Authorization: "Bearer someone" } },
      settings,
    );
    expect(response.status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  },
);
it("a change answers its own page", async () => {
  const response = await app.request(
    change + "/api/config",
    { headers: { Origin: change } },
    { ...practice, APP_CHANGE: "week-15" },
  );
  expect(await response.json()).toEqual({
    stage: "practice",
    change: "week-15",
    url: practice.SUPABASE_URL,
    publishableKey: practice.SUPABASE_PUBLISHABLE_KEY,
    signUp: false,
    payments: false,
    conversation: false,
    count: false,
    voice: false,
    atWork: true,
    missing: [],
  });
});
it("an app waiting for its settings names them and does nothing else", async () => {
  const settings = { APP_ENV: "setup", APP_MISSING: ["PRACTICE_PASSWORD"] };
  const response = await app.request(change + "/api/config", {}, settings);
  expect(await response.json()).toEqual({
    stage: "setup",
    change: null,
    url: null,
    publishableKey: null,
    signUp: false,
    payments: false,
    conversation: false,
    count: false,
    voice: false,
    atWork: true,
    missing: ["PRACTICE_PASSWORD"],
  });
  for (const path of ["/api/ready", "/api/files", "/api/trpc/profile"])
    expect((await app.request(change + path, {}, settings)).status).toBe(503);
});
it.each([
  ["doesn't answer", () => Promise.reject(new Error("private detail"))],
  ["is paused", () => Promise.resolve(new Response("", { status: 540 }))],
])("says asleep when the database %s", async (_, answer) => {
  vi.stubGlobal("fetch", vi.fn(answer));
  const response = await app.request(change + "/api/ready", {}, practice);
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ status: "asleep" });
});
it("missing config fails closed without disclosing environment values", async () => {
  const response = await app.request("http://127.0.0.1/api/config", {}, {});
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("SUPABASE");
});
it("shows only the settings that are meant to be public", async () => {
  const response = await app.request(
    "http://127.0.0.1/api/config",
    {},
    { ...env, PRIVATE_SERVER_VALUE: "do-not-expose" },
  );
  expect(await response.text()).not.toContain("do-not-expose");
});
it("requires a bearer token on private endpoints", async () => {
  const response = await app.request("http://127.0.0.1/api/files", {}, env);
  expect(response.status).toBe(401);
});
it.each([
  ["practice", practice],
  [
    "an Everyday live app",
    { ...practice, APP_ENV: "live", APP_COURSE: "everyday" },
  ],
])("nobody joins by a link on %s", async (_, settings) => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const response = await app.request(
    change + "/api/people/join",
    { method: "POST", body: "{}" },
    settings,
  );
  expect(response.status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});
it("a live app without an address of its own answers its own page only", async () => {
  const address = "https://club-live.someone.workers.dev";
  const ask = (Origin: string) =>
    app.request(
      address + "/api/config",
      { headers: { Origin } },
      { ...practice, APP_ENV: "live" },
    );
  expect((await ask(address)).status).toBe(200);
  expect((await ask("https://club.someone.workers.dev")).status).toBe(403);
});
