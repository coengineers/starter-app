// The rows a learner adds in Cloudflare: Settings, Builds, then Variables and secrets in both the
// Production and the Previews Base tab.
// `appName` is what the running app calls a key it needs. A row without one never leaves the build.
// Stripe's has its own way in: payments.mjs passes it on once paying can work.
// Nothing here may print or return a value inside a sentence.

const poolerAddress =
  /^postgres(?:ql)?:\/\/postgres\.([a-z0-9]+):(.+)@([a-z0-9-]+\.pooler\.supabase\.com):(?:5432|6543)\/postgres(?:\?.*)?$/s;
// The stand-in database that the checks on GitHub use.
const checkAddress =
  /^postgresql:\/\/postgres:(.+)@127\.0\.0\.1:58322\/postgres$/;

const startsWith = (prefix) => (value) =>
  value.startsWith(prefix) && /^[\w-]{20,}$/.test(value);

const databaseUrl = {
  needed: true,
  works: (value) => Boolean(databaseFrom(value)),
  wrong:
    "It needs the Session pooler address from Supabase, with your database password in place of the square brackets.",
};
const publishableKey = {
  needed: true,
  works: startsWith("sb_publishable_"),
  wrong:
    "It needs the key that starts with sb_publishable_. Never put a secret key here.",
};
const secretKey = {
  appName: "SUPABASE_SECRET_KEY",
  works: startsWith("sb_secret_"),
  wrong: "It needs the key that starts with sb_secret_.",
};
const voiceKey = {
  appName: "ELEVENLABS_API_KEY",
  // A Stripe key starts sk_ too. This one is sent to ElevenLabs, so another service's is refused.
  works: (value) =>
    /^(?!(?:[srp]k_(?:test|live)|whsec|sb)_)\w{20,}$/.test(value),
  wrong: "It needs the whole key from ElevenLabs, and no other key.",
};

// The practice app and the live app are two apps in Cloudflare, each with its own rows.
export const rows = {
  practice: {
    PRACTICE_DATABASE_URL: databaseUrl,
    PRACTICE_PUBLISHABLE_KEY: publishableKey,
    PRACTICE_PASSWORD: {
      needed: true,
      works: (value, all) =>
        value.length >= 12 &&
        Buffer.byteLength(value) <= 72 &&
        databaseFrom(all.PRACTICE_DATABASE_URL)?.password !== value,
      wrong:
        "It needs 12 to 72 characters, and it can't be your database password.",
    },
    PRACTICE_SECRET_KEY: secretKey,
    STRIPE_TEST_KEY: {
      beside: "PRACTICE_SECRET_KEY",
      works: (value) => /^[sr]k_test_\w{10,}$/.test(value),
      wrong: "It needs the key that starts with sk_test_.",
    },
    ELEVENLABS_API_KEY: voiceKey,
  },
  live: {
    LIVE_DATABASE_URL: databaseUrl,
    LIVE_PUBLISHABLE_KEY: publishableKey,
    // A coach's app lets people in by a link, so it must know who runs it. An Everyday app may say.
    LIVE_SECRET_KEY: { ...secretKey, needed: (course) => course === "coach" },
    LIVE_OWNER_EMAIL: {
      needed: (course) => course === "coach",
      works: (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
      wrong: "It needs the email you will sign in with.",
    },
    STRIPE_LIVE_KEY: {
      beside: "LIVE_SECRET_KEY",
      works: (value) => /^[sr]k_live_\w{10,}$/.test(value),
      wrong: "It needs the key that starts with sk_live_.",
    },
    ELEVENLABS_API_KEY: voiceKey,
  },
};

const filled = (env) => Object.keys(env).filter((name) => env[name]?.trim());

export const workerName = (app, appName) =>
  app === "live" ? appName + "-live" : appName;

// Which of the two apps in Cloudflare is building. Both watch the same GitHub copy, so the branch
// alone can't say: the practice app also builds the branch called live, as a change. The live app is
// called what this app is called with -live after it. A practice app's own name may end that way too,
// so with no rows to go by, that ending counts only once the app has left practice.
export function whichApp(env, branch, appName, stage) {
  const holds = (start) => filled(env).some((name) => name.startsWith(start));
  const name = env.WRANGLER_CI_OVERRIDE_NAME?.trim();
  if (name === workerName("live", appName)) return "live";
  if (holds("LIVE_")) return name && holds("PRACTICE_") ? "practice" : "live";
  if (!name) return branch === "live" ? "live" : "practice";
  const says =
    name.endsWith("-live") && name !== appName && stage === "staging";
  return says && !holds("PRACTICE_") ? "live" : "practice";
}

export function databaseFrom(value = "") {
  const check = checkAddress.exec(value);
  if (check)
    return {
      url: value,
      toolUrl: value + "?sslmode=disable",
      password: check[1],
      apiUrl: "http://127.0.0.1:58321",
      encrypted: false,
    };
  const pooler = poolerAddress.exec(value);
  if (!pooler || /[[\]]/.test(value)) return null;
  const [, project, typed, host] = pooler;
  let password = typed;
  try {
    password = decodeURIComponent(typed);
  } catch {
    // A password with a bare % in it is used as it was typed.
  }
  // Port 5432 is the Session pooler. Someone who copied the Transaction one gets the right one.
  const url = `postgresql://postgres.${project}:${encodeURIComponent(password)}@${host}:5432/postgres`;
  return {
    url,
    toolUrl: url + "?sslmode=require",
    password,
    apiUrl: `https://${project}.supabase.co`,
    encrypted: true,
  };
}

// Why this build may not go ahead at all, or null. Checked before the database is touched.
export function refusal(app, env) {
  const present = filled(env);
  const holds = (pattern) =>
    present.find(
      (name) =>
        /^(?:STRIPE|PRACTICE|LIVE)_/.test(name) &&
        pattern.test(env[name].trim()),
    );
  if (app === "live") {
    const row =
      present.find((name) => name.startsWith("PRACTICE_")) ??
      present.find((name) => name === "STRIPE_TEST_KEY") ??
      holds(/^[sr]k_test_/);
    return row
      ? `This is your live app, so it can't use ${row.startsWith("PRACTICE_") ? row : `the test Stripe key in ${row}`}. Take that row out, then press Retry build.`
      : null;
  }
  const live = present.find((name) => name.startsWith("LIVE_"));
  if (live)
    return `This is your practice app, so it can't use ${live}. That row belongs in your live app. Take it out, then press Retry build.`;
  const row =
    present.find((name) => name === "STRIPE_LIVE_KEY") ?? holds(/^[sr]k_live_/);
  return row
    ? `This is your practice app, so it can't use a live Stripe key. Take it out of ${row}, then press Retry build.`
    : null;
}

export function readRows(app, env, course = null) {
  const needs = ({ needed }) =>
    typeof needed === "function" ? needed(course) : Boolean(needed);
  const all = {};
  for (const name of Object.keys(rows[app]))
    all[name] = env[name]?.trim() ?? "";
  const missing = [];
  const wrong = [];
  const values = {};
  for (const [name, row] of Object.entries(rows[app])) {
    if (all[name] && row.works(all[name], all)) values[name] = all[name];
    else if (all[name]) wrong.push(`${name} isn't right yet. ${row.wrong}`);
    if (!values[name] && (needs(row) || all[name])) missing.push(name);
    // Paying takes two keys.
    if (values[name] && row.beside && !all[row.beside]) {
      if (!missing.includes(row.beside)) missing.push(row.beside);
      wrong.push(`${name} needs ${row.beside} too. Paying stays off.`);
    }
  }
  return {
    values,
    missing,
    wrong,
    ready: missing.every((name) => !needs(rows[app][name])),
  };
}

// Only the keys the running app needs, under the names it reads.
export function appKeys(app, values) {
  return Object.fromEntries(
    Object.entries(rows[app])
      .filter(([name, row]) => row.appName && values[name])
      .map(([name, row]) => [row.appName, values[name]]),
  );
}
