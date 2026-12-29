import { z } from "zod";
const everyStage = {
  // The branch this copy was built from, when it is a change and not the main address.
  APP_CHANGE: z.string().min(1).nullable().default(null),
  // The Cloudflare rows that still need a value. Names only.
  APP_MISSING: z.array(z.string()).default([]),
  APP_SIGN_UP: z.boolean().default(false),
  APP_COURSE: z.enum(["everyday", "coach"]).nullable().default(null),
  // The keys this build was given, by the name the app reads. Cloudflare keeps an old key after its
  // row is taken out, so a key that isn't named here must not be used.
  APP_KEYS: z.array(z.string()).default([]),
  // The talking agents this build made in ElevenLabs, by the id of the made-up person.
  APP_AGENTS: z.record(z.string(), z.string()).default({}),
};
const open = {
  ...everyStage,
  SUPABASE_URL: z.string().url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
};
const withOrigin = { ...open, APP_ORIGIN: z.string().url() };
export const configuration = z.discriminatedUnion("APP_ENV", [
  // Online, waiting for its settings.
  z.object({ ...everyStage, APP_ENV: z.literal("setup") }),
  z.object({ ...open, APP_ENV: z.literal("practice") }),
  z.object({ ...open, APP_ENV: z.literal("staging") }),
  // Its own address, once it has one.
  z.object({
    ...open,
    APP_ENV: z.literal("live"),
    APP_ORIGIN: z.string().url().nullable().default(null),
  }),
  // The checks on GitHub.
  z.object({ ...withOrigin, APP_ENV: z.literal("local") }),
]);
export type Configuration = z.infer<typeof configuration>;
export type OpenConfiguration = Exclude<Configuration, { APP_ENV: "setup" }>;

const onThisMachine = (address: string) =>
  ["127.0.0.1", "localhost"].includes(new URL(address).hostname);

export function parseConfiguration(value: unknown): Configuration {
  const parsed = configuration.safeParse(value);
  if (!parsed.success) throw new Error("CONFIGURATION_INVALID");
  const config = parsed.data;
  if (config.APP_ENV === "setup") return config;
  if (config.APP_ENV === "local") {
    if (!onThisMachine(config.SUPABASE_URL))
      throw new Error("The check settings need the check database.");
    return config;
  }
  if (
    !config.SUPABASE_URL.startsWith("https://") &&
    !onThisMachine(config.SUPABASE_URL)
  )
    throw new Error("The database address must start with https.");
  if (
    config.APP_ENV === "live" &&
    config.APP_ORIGIN &&
    !config.APP_ORIGIN.startsWith("https://")
  )
    throw new Error("The live address must start with https.");
  return config;
}
// A key from this build's rows, or null. Read keys only with this: see APP_KEYS above.
export function appKey(env: unknown, name: string): string | null {
  const value = (env as Record<string, unknown>)[name];
  return parseConfiguration(env).APP_KEYS.includes(name) &&
    typeof value === "string" &&
    value
    ? value
    : null;
}
export function parseOpenConfiguration(value: unknown): OpenConfiguration {
  const config = parseConfiguration(value);
  if (config.APP_ENV === "setup") throw new Error("CONFIGURATION_INVALID");
  return config;
}
