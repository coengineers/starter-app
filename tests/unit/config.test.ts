import { it, expect } from "vitest";
import { appKey, parseConfiguration } from "../../packages/config/src";
const open = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "synthetic-publishable-value",
};
const defaults = {
  APP_CHANGE: null,
  APP_MISSING: [],
  APP_SIGN_UP: false,
  APP_COURSE: null,
  APP_KEYS: [],
  APP_AGENTS: {},
};
const local = {
  ...open,
  APP_ENV: "local",
  SUPABASE_URL: "http://127.0.0.1:58321",
  APP_ORIGIN: "http://127.0.0.1:4310",
};
const live = { ...open, APP_ENV: "live", APP_ORIGIN: "https://club.example" };

it.each([
  { APP_ENV: "setup" },
  { ...open, APP_ENV: "practice" },
  { ...open, APP_ENV: "staging" },
  live,
  local,
])("accepts $APP_ENV and drops anything it doesn't know", (value) => {
  expect(parseConfiguration({ ...value, PRIVATE_VALUE: "never" })).toEqual({
    ...defaults,
    ...value,
  });
});
it.each([
  ["an old stage", { ...live, APP_ENV: "production" }],
  ["practice without its database", { APP_ENV: "practice" }],
  ["an open live address", { ...live, APP_ORIGIN: "http://club.example" }],
  [
    "an open database address",
    { ...open, APP_ENV: "practice", SUPABASE_URL: "http://example.test" },
  ],
  [
    "check settings on a hosted database",
    { ...local, SUPABASE_URL: open.SUPABASE_URL },
  ],
])("refuses %s", (_, value) => {
  expect(() => parseConfiguration(value)).toThrow();
});
it("a key whose row was taken out is not used", () => {
  const settings = { ...live, APP_KEYS: ["KEPT"], KEPT: "one", OLD: "two" };
  expect(appKey(settings, "KEPT")).toBe("one");
  expect(appKey(settings, "OLD")).toBe(null);
  expect(appKey({ ...settings, KEPT: undefined }, "KEPT")).toBe(null);
});
