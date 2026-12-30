import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { stageLine } from "../../apps/web/src/lib/stage";
// @ts-expect-error The online build is plain JavaScript.
import { prepare } from "../../scripts/online/prepare.mjs";
// @ts-expect-error The online build is plain JavaScript.
import { keepsToOne, keepsToOwnFiles } from "../../scripts/online/reach.mjs";
// @ts-expect-error The online build is plain JavaScript.
import { appKeys, readRows, whichApp } from "../../scripts/online/rows.mjs";
// @ts-expect-error The online build is plain JavaScript.
import { ownAddress, writeSettings } from "../../scripts/online/settings.mjs";

const openDatabase = vi.hoisted(() => vi.fn());
vi.mock("../../scripts/online/database.mjs", async (original) => ({
  ...(await original<object>()),
  openDatabase,
}));

// Invented values, built here so the secret scan has nothing to find.
const databasePassword = "inventeddatabaseword";
const good = {
  PRACTICE_DATABASE_URL: `postgresql://postgres.abcdefghijklmnop:${databasePassword}@aws-0-eu-west-2.pooler.supabase.com:5432/postgres`,
  PRACTICE_PUBLISHABLE_KEY: "sb_publishable_" + "a1B2".repeat(6),
  PRACTICE_PASSWORD: "invented-practice-words",
};
const secretKey = "sb_secret_" + "a1B2".repeat(6);
const testKey = "sk_test_" + "a1B2".repeat(6);
const liveKey = "sk_live_" + "a1B2".repeat(6);
const goodLive = {
  WORKERS_CI_BRANCH: "live",
  LIVE_DATABASE_URL: good.PRACTICE_DATABASE_URL,
  LIVE_PUBLISHABLE_KEY: good.PRACTICE_PUBLISHABLE_KEY,
  LIVE_SECRET_KEY: secretKey,
  LIVE_OWNER_EMAIL: "owner@example.test",
};

let root: string;
let said: string[];
const build = (env: Record<string, string>) =>
  prepare({ env, root, say: (line: string) => said.push(line) });
const settings = () =>
  JSON.parse(readFileSync(join(root, "wrangler.jsonc"), "utf8"));
const onlineIs = (online: object) =>
  writeFileSync(join(root, "online.json"), JSON.stringify(online));
// What Supabase says about who may join.
const supabaseSays = (settings: object) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(settings)),
  );
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "online-"));
  for (const file of ["wrangler.jsonc", "online.json", "supabase/migrations"])
    cpSync(file, join(root, file), { recursive: true });
  // A learner names their app in Week 14, so no check may lean on the name in the code.
  writeFileSync(
    join(root, "wrangler.jsonc"),
    readFileSync("wrangler.jsonc", "utf8").replace(
      /"name": "[^"]*"/,
      '"name": "club"',
    ),
  );
  said = [];
  openDatabase.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

it("a new copy builds with no rows, and names the three it needs", async () => {
  await build({ WORKERS_CI_BRANCH: "main" });
  const missing = [
    "PRACTICE_DATABASE_URL",
    "PRACTICE_PUBLISHABLE_KEY",
    "PRACTICE_PASSWORD",
  ];
  expect(settings().vars).toEqual({
    APP_ENV: "setup",
    APP_MISSING: missing,
    APP_KEYS: [],
  });
  expect(readFileSync(join(root, ".online/secrets.json"), "utf8")).toBe("{}");
  expect(said.join()).toContain(missing.join(", "));
  expect(openDatabase).not.toHaveBeenCalled();
});

it("the Supabase tool of today can read the settings, and so can the build's older one", () => {
  // Today's stops at the old name for this part, and the build's stops at the new one.
  expect(readFileSync("supabase/config.toml", "utf8")).not.toMatch(
    /^\[(inbucket|local_smtp)\]/m,
  );
});
it("a change keeps the rows it started with, so it is told to start again", async () => {
  await build({ WORKERS_CI_BRANCH: "week-15" });
  expect(said.join()).toContain("start a new branch");
  expect(said.join()).not.toContain("Retry build");
});

it.each([
  ["PRACTICE_DATABASE_URL", "[YOUR-PASSWORD]", "square brackets"],
  [
    "PRACTICE_DATABASE_URL",
    `postgresql://postgres:${databasePassword}@db.abcdefghijklmnop.supabase.co:5432/postgres`,
    "Session pooler",
  ],
  ["PRACTICE_PUBLISHABLE_KEY", secretKey, "Never put a secret key here"],
  ["PRACTICE_PASSWORD", "short", "12 to 72 characters"],
  ["PRACTICE_PASSWORD", databasePassword, "can't be your database password"],
])("%s filled in wrongly counts as missing", async (row, value, says) => {
  const typed = value.startsWith("[")
    ? good.PRACTICE_DATABASE_URL.replace(databasePassword, value)
    : value;
  await build({ ...good, [row]: typed });
  expect(settings().vars).toEqual({
    APP_ENV: "setup",
    APP_MISSING: [row],
    APP_KEYS: [],
  });
  expect(said.join()).toContain(says);
  expect(said.join()).not.toContain(typed);
  expect(openDatabase).not.toHaveBeenCalled();
});

it.each([
  ["a live Stripe key on practice", "main", { STRIPE_LIVE_KEY: liveKey }],
  ["a live key in the test row", "main", { STRIPE_TEST_KEY: liveKey }],
  ["a live key on a change", "week-17", { STRIPE_TEST_KEY: liveKey }],
  ["a live key and nothing else", "main", { STRIPE_LIVE_KEY: liveKey }, {}],
  [
    "a live row on practice",
    "main",
    { LIVE_SECRET_KEY: secretKey, WRANGLER_CI_OVERRIDE_NAME: "club" },
  ],
  ["practice rows on live", "live", { WRANGLER_CI_OVERRIDE_NAME: "club-live" }],
  ["a practice row beside live ones", "live", goodLive],
  ["a test key on live", "live", { STRIPE_TEST_KEY: testKey }, goodLive],
  [
    "a test key in the live row",
    "live",
    { STRIPE_LIVE_KEY: testKey },
    goodLive,
  ],
])("stops before the database: %s", async (_, branch, more, base = good) => {
  const before = readFileSync(join(root, "wrangler.jsonc"), "utf8");
  const stopped = build({ ...base, ...more, WORKERS_CI_BRANCH: branch });
  await expect(stopped).rejects.toThrow(/take .+ then press Retry build/i);
  await expect(stopped).rejects.not.toThrow(liveKey);
  expect(openDatabase).not.toHaveBeenCalled();
  expect(readFileSync(join(root, "wrangler.jsonc"), "utf8")).toBe(before);
  expect(existsSync(join(root, ".online"))).toBe(false);
});

it("staging refuses a live key too", async () => {
  onlineIs({ stage: "staging" });
  await expect(build({ ...good, STRIPE_LIVE_KEY: liveKey })).rejects.toThrow(
    "live Stripe key",
  );
  expect(openDatabase).not.toHaveBeenCalled();
});

it("knows the live app from the practice one, which builds the live branch too", () => {
  const named = (name: string) => ({ WRANGLER_CI_OVERRIDE_NAME: name });
  expect(whichApp({}, "main")).toBe("practice");
  expect(whichApp({}, "live")).toBe("live");
  expect(whichApp(named("club"), "live")).toBe("practice");
  expect(whichApp(named("club-live"), "main", "club")).toBe("live");
  expect(whichApp({ ...named("club"), ...goodLive }, "main")).toBe("live");
  expect(whichApp({ ...named("club"), ...good, ...goodLive }, "main")).toBe(
    "practice",
  );
  // An app whose own name ends that way, before and after the name is in the file.
  expect(whichApp(named("club-live"), "main", "base", "practice")).toBe(
    "practice",
  );
  expect(whichApp(named("club-live"), "main", "club-live", "staging")).toBe(
    "practice",
  );
  // A live app whose name in Cloudflare isn't quite the one in the file.
  expect(whichApp(named("my-club-live"), "main", "club", "staging")).toBe(
    "live",
  );
  expect(whichApp(named("club-live-live"), "main", "club-live")).toBe("live");
});

// Cloudflare builds main until the learner has chosen the branch.
it.each(["live", "main"])(
  "a new live app builds %s with no rows, and names the ones its course needs",
  async (branch) => {
    onlineIs({ course: "coach", stage: "staging" });
    await build({
      WORKERS_CI_BRANCH: branch,
      WRANGLER_CI_OVERRIDE_NAME: "club-live",
    });
    expect(settings().vars.APP_MISSING).toEqual([
      "LIVE_DATABASE_URL",
      "LIVE_PUBLISHABLE_KEY",
      "LIVE_SECRET_KEY",
      "LIVE_OWNER_EMAIL",
    ]);
    expect(settings()).toMatchObject({
      name: "club-live",
      preview_urls: false,
      vars: { APP_ENV: "setup" },
    });
    expect(settings().previews).toBeUndefined();
    expect(settings().env).toBeUndefined();
    expect(readRows("live", goodLive, "everyday").ready).toBe(true);
    expect(readRows("live", {}, "everyday").missing).toEqual([
      "LIVE_DATABASE_URL",
      "LIVE_PUBLISHABLE_KEY",
    ]);
  },
);

const confirmed = {
  disable_signup: false,
  mailer_autoconfirm: false,
  external: { email: true },
};
it.each([
  [
    "the live app builds another branch",
    "coach",
    { WORKERS_CI_BRANCH: "main" },
    { ...confirmed, disable_signup: true },
    "turn off Builds for Preview branches. If you see Branch control instead",
  ],
  [
    "anyone could join a coach's live app",
    "coach",
    {},
    confirmed,
    "Allow new users to sign up",
  ],
  [
    "a live Stripe key before emails are confirmed",
    "everyday",
    { STRIPE_LIVE_KEY: liveKey },
    { ...confirmed, mailer_autoconfirm: true },
    "Confirm email",
  ],
  ["live doesn't know its course", null, {}, confirmed, '"course"'],
])("stops before the live database: %s", async (_, course, more, says, why) => {
  onlineIs({ course, stage: "staging" });
  supabaseSays(says);
  const stopped = build({ ...goodLive, ...more });
  await expect(stopped).rejects.toThrow(why);
  await expect(stopped).rejects.not.toThrow(liveKey);
  expect(openDatabase).not.toHaveBeenCalled();
  expect(existsSync(join(root, ".online"))).toBe(false);
});

it("only an address of their own decides who may talk to the live app", () => {
  expect(ownAddress(null)).toBe(null);
  expect(ownAddress("https://club.someone.workers.dev")).toBe(null);
  expect(ownAddress("https://club.example/")).toBe("https://club.example");
  for (const wrong of ["club.example", "http://club.example"])
    expect(() => ownAddress(wrong)).toThrow("https://");
});

it("stops at a wrong price before the database", async () => {
  const price = { amount: 8, currency: "gbp", interval: "month" };
  writeFileSync(
    join(root, "payments.json"),
    JSON.stringify({ name: "Club", ...price, stopping: "at the end" }),
  );
  supabaseSays({ disable_signup: true });
  const keys = { STRIPE_TEST_KEY: testKey, PRACTICE_SECRET_KEY: secretKey };
  await expect(build({ ...good, ...keys })).rejects.toThrow("£8 as 800");
  expect(openDatabase).not.toHaveBeenCalled();
});

it("only the keys the app needs leave the build", () => {
  const { values, missing } = readRows("practice", {
    ...good,
    STRIPE_TEST_KEY: testKey,
    PRACTICE_SECRET_KEY: secretKey,
    ELEVENLABS_API_KEY: "not a key",
  });
  expect(missing).toEqual(["ELEVENLABS_API_KEY"]);
  // It would be sent to ElevenLabs. Made up, and joined here so no key is written down.
  for (const start of ["sk_test_", "sk_live_", "rk_live_", "sb_secret_"]) {
    const { values } = readRows("practice", {
      ELEVENLABS_API_KEY: start + "a".repeat(24),
    });
    expect(values).not.toHaveProperty("ELEVENLABS_API_KEY");
  }
  const keys = appKeys("practice", values);
  // Stripe's key has its own way in: see payments-build.test.ts.
  expect(keys).toEqual({ SUPABASE_SECRET_KEY: secretKey });
  writeSettings(root, {
    change: "week-17",
    vars: { APP_ENV: "practice" },
    keys,
  });
  expect(settings().vars.APP_ENV).toBe("local");
  expect(settings().previews.vars).toEqual({
    APP_ENV: "practice",
    APP_CHANGE: "week-17",
    APP_KEYS: ["SUPABASE_SECRET_KEY"],
  });
  const written = ["wrangler.jsonc", ".online/secrets.json"]
    .map((file) => readFileSync(join(root, file), "utf8"))
    .join();
  expect(written).not.toContain(databasePassword);
  expect(written).not.toContain(good.PRACTICE_PASSWORD);
});

it("the line at the top says which copy this is", () => {
  expect(stageLine("practice", null)).toBe(
    "Practice copy. Invented people only.",
  );
  expect(stageLine("staging", null)).toBe(
    "Private test copy. Invented people only.",
  );
  expect(stageLine("practice", "week-15")).toBe(
    "Week 15 change. Not on your main address yet.",
  );
  expect(stageLine("practice", "claude/week-7-journey")).toBe(
    "Week 7 change. Not on your main address yet.",
  );
  expect(stageLine("practice", "revert-12-week-15")).toBe(
    "A change. Not on your main address yet.",
  );
  expect(stageLine("practice", "claude/zen-fermi")).toBe(
    "A change. Not on your main address yet.",
  );
  expect(stageLine("live", null)).toBe(null);
  expect(stageLine("setup", null)).toBe(null);
});

// Rules as Postgres prints them.
const me = "( SELECT auth.uid() AS uid)";
const owner = "( SELECT is_owner() AS is_owner)";
it("knows a rule that keeps to one person", () => {
  for (const rule of [
    `(${me} = member_id)`,
    "(member_id = auth.uid())",
    owner,
    `((${me} = member_id) AND (( SELECT door_is_open() AS door_is_open) OR ${owner}))`,
  ])
    expect(keepsToOne(rule, ["member_id"]), rule).toBe(true);
  for (const rule of [
    "true",
    `(${me} IS NOT NULL)`,
    `(${me} = buddy_id)`,
    `(${me} = ${me})`,
    `(${me} <> member_id)`,
    `(NOT (${me} = member_id))`,
    `((${me} = member_id) OR shared)`,
    `(((${me} = member_id) AND shared) OR open)`,
    `(shared AND ((${me} = member_id) OR open))`,
    `(member_id(id) = ${me})`,
    `(EXISTS ( SELECT 1 FROM groups g WHERE (g.member_id = ${me})))`,
  ])
    expect(keepsToOne(rule, ["member_id"]), rule).toBe(false);
});
it("knows a file rule that keeps to a member's own files or a new store", () => {
  const folder = `((storage.foldername(name))[1] = (${me})::text)`;
  const isOld = (store: string) => store === "private-files";
  for (const rule of [
    folder,
    // A cast inside the brackets, as many guides write it.
    "((bucket_id = 'private-files'::text) AND ((storage.foldername(name))[1] = ( SELECT (auth.uid())::text AS uid)))",
    "(owner_id = ( SELECT (auth.uid())::text AS uid))",
    `((bucket_id = 'private-files'::text) AND ${folder})`,
    "((bucket_id = 'paid-files'::text) AND ( SELECT is_member() AS is_member))",
  ])
    expect(keepsToOwnFiles(rule, isOld), rule).toBe(true);
  for (const rule of [
    "(bucket_id = 'private-files'::text)",
    "((bucket_id = 'private-files'::text) AND (( SELECT (auth.uid())::text AS uid) IS NOT NULL))",
    "((bucket_id = 'paid-files'::text) OR (bucket_id = 'private-files'::text))",
    `(((bucket_id = 'private-files'::text) AND ${folder}) OR (${me} IS NOT NULL))`,
    `((bucket_id = 'private-files'::text) AND ${owner})`,
  ])
    expect(keepsToOwnFiles(rule, isOld), rule).toBe(false);
});
