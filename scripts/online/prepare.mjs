// Runs inside Cloudflare's build, before the app is built. It gets the database ready and writes this
// build's settings. It prints fixed sentences and names, never a value.
import { pathToFileURL } from "node:url";
import {
  asleep,
  compare,
  fetchTool,
  keep,
  makeMembers,
  openDatabase,
  practiceMembers,
  practiceTrial,
  readMigrations,
  setOwner,
  tester,
} from "./database.mjs";
import { compareLive, finishLive, keepLive, liveTrial } from "./live.mjs";
import { checkPayments, setUpPayments } from "./payments.mjs";
import {
  appKeys,
  databaseFrom,
  readRows,
  refusal,
  whichApp,
  workerName,
} from "./rows.mjs";
import {
  letSearchEnginesIn,
  ownAddress,
  readConfig,
  readOnline,
  writeSettings,
} from "./settings.mjs";
import { Stop } from "./stop.mjs";
import { makeAgents } from "./voice.mjs";

async function ask(app, address, key) {
  try {
    return await fetch(address, {
      headers: { apikey: key },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Stop(asleep(app));
  }
}
const refusedKey = ({ status }) => status === 401 || status === 403;

// Checks that the keys belong to this project, and gives back what Supabase says about joining.
async function askSupabase(app, apiUrl, values) {
  const row = (name) => `${app.toUpperCase()}_${name}`;
  const wrongProject = (name) =>
    new Stop(
      `${row(name)} and ${row("DATABASE_URL")} are from different Supabase projects. Copy both from the one called ${app}, then press Retry build.`,
    );
  const publishable = values[row("PUBLISHABLE_KEY")];
  const response = await ask(app, apiUrl + "/auth/v1/settings", publishable);
  if (refusedKey(response)) throw wrongProject("PUBLISHABLE_KEY");
  const settings = response.ok ? await response.json().catch(() => null) : null;
  if (!settings) throw new Stop(asleep(app));
  const secret = values[row("SECRET_KEY")];
  if (
    secret &&
    refusedKey(
      await ask(app, apiUrl + "/auth/v1/admin/users?per_page=1", secret),
    )
  )
    throw wrongProject("SECRET_KEY");
  return settings;
}

const turnOnConfirm =
  "In Supabase, open Authentication, then the Email provider, turn on Confirm email and press Save. Then press Retry build.";

// On practice, nobody may join by themselves.
function checkPracticeDoors(settings) {
  if (settings.disable_signup === true) return;
  if (settings.mailer_autoconfirm !== false)
    throw new Stop(
      `Email confirmation is off, so a stranger could join. ${turnOnConfirm}`,
    );
  const others = Object.entries(settings.external ?? {}).filter(
    ([name, on]) => on === true && name !== "email",
  );
  if (others.length)
    throw new Stop(
      "Another way to join is on, so a stranger could get in. In Supabase, open Authentication and turn off every way to sign in except Email. Then press Retry build.",
    );
}

// On a coach's live app people join by a link, and nobody else can. An Everyday one is open to
// strangers, so it takes no money until their emails are confirmed.
function checkLiveDoors(settings, course, values) {
  if (course === "coach" && settings.disable_signup !== true)
    throw new Stop(
      "Strangers can make an account on your live app. In Supabase, open the project called live, then Authentication, turn off Allow new users to sign up and press Save. Then press Retry build.",
    );
  if (values.STRIPE_LIVE_KEY && settings.mailer_autoconfirm !== false)
    throw new Stop(
      `Email confirmation is off, so your live app can't take money yet. ${turnOnConfirm} Or take out STRIPE_LIVE_KEY to go live without payments.`,
    );
}

const partReady = (app) => {
  const stop = new Stop(
    `The ${app} database is only part ready, so sign-in may not work. Press Retry build. If it stops here again, paste this line to your assistant and ask what to try next.`,
  );
  stop.partWay = true;
  return stop;
};
const passed =
  "Safety check passed. Signed-out visitors can't see any records.";

async function practice({ root, say, online, worker, change, values }) {
  let paymentKeys;
  const database = databaseFrom(values.PRACTICE_DATABASE_URL);
  const migrations = readMigrations(root);
  checkPracticeDoors(await askSupabase("practice", database.apiUrl, values));
  await checkPayments({ root, app: "practice", values, say });
  const client = await openDatabase("practice", database);
  let shown = online.stage;
  try {
    // Only the main address becomes staging. Until it has, a change that asks for it is practice.
    const plan = await compare(client, migrations, {
      change,
      staging: online.stage === "staging" && !change,
    });
    if (change && !plan.cleared) shown = "practice";
    const { made } = await practiceTrial(client, plan, {
      strict:
        online.stage === "staging" &&
        !plan.first &&
        Boolean(change || plan.cleared),
    });
    say(passed);
    if (plan.waiting.length) fetchTool(root);
    try {
      const gone = await keep(client, root, {
        toolUrl: database.toolUrl,
        migrations,
        plan,
        made,
        change,
        people: async () => {
          await makeMembers(
            client,
            shown === "staging"
              ? [...practiceMembers, tester]
              : practiceMembers,
            values.PRACTICE_PASSWORD,
          );
          await setOwner(client, practiceMembers[0]);
        },
      });
      if (gone) {
        say("Your practice records were made fresh.");
        say(
          `Cleared: ${gone.records} records, ${gone.files} files and ${gone.people} practice people.`,
        );
      }
    } catch (error) {
      if (!plan.fresh) throw partReady("practice");
      // Making practice fresh is all or nothing, so sign-in and the records are still there. A line
      // that drops as it is saved has its own words.
      throw error instanceof Stop
        ? error
        : new Stop(
            "Your practice records couldn't be made fresh, so nothing was changed. Press Retry build. If it stops here again, paste this line to your assistant and ask what to try next.",
          );
    }
    paymentKeys = await setUpPayments(client, {
      say,
      app: "practice",
      worker,
      online,
      change,
      values,
    });
  } finally {
    await client.end().catch(() => {});
  }
  return {
    APP_ENV: shown,
    ...(online.course && { APP_COURSE: online.course }),
    SUPABASE_URL: database.apiUrl,
    SUPABASE_PUBLISHABLE_KEY: values.PRACTICE_PUBLISHABLE_KEY,
    paymentKeys,
  };
}

async function live({ root, say, online, worker, change, values }) {
  let paymentKeys;
  if (change)
    throw new Stop(
      "This is your live app, and it builds only the branch called live. In Cloudflare, open this app's Settings and find Builds. It has two tabs. In Production, choose the branch called live. In Previews Base, turn off Builds for Preview branches. If you see Branch control instead, choose live there and turn off Enable Preview Builds. Your live app was not changed.",
    );
  if (!online.course)
    throw new Stop('In online.json, "course" must be "everyday" or "coach".');
  const origin = ownAddress(online.address);
  const database = databaseFrom(values.LIVE_DATABASE_URL);
  const migrations = readMigrations(root);
  const settings = await askSupabase("live", database.apiUrl, values);
  checkLiveDoors(settings, online.course, values);
  await checkPayments({ root, app: "live", values, say });
  const client = await openDatabase("live", database);
  try {
    const plan = await compareLive(client, migrations);
    const { touched } = await liveTrial(client, plan);
    say(passed);
    if (plan.waiting.length) fetchTool(root);
    try {
      await keepLive(client, root, {
        toolUrl: database.toolUrl,
        migrations,
        plan,
        touched,
      });
      // Anyone can join an Everyday app, so an email there proves who runs it only when Supabase
      // makes people confirm theirs. is_owner() checks that the person has.
      const proves =
        online.course === "coach" || settings.mailer_autoconfirm === false;
      if (values.LIVE_OWNER_EMAIL && !proves)
        say(
          `Nobody can open the screens only you should see yet, because email confirmation is off. In Supabase, open Authentication, then the Email provider, turn on Confirm email and press Save. Next, join your live app, sign out, and sign back in with your own password. If you can't, don't reset it. Delete the account with your email in Supabase, under Authentication, then Users, and join again. Then press Retry build.`,
        );
      await setOwner(client, (proves && values.LIVE_OWNER_EMAIL) || null, {
        door: online.course === "coach",
      });
      await finishLive(client);
    } catch {
      throw partReady("live");
    }
    paymentKeys = await setUpPayments(client, {
      say,
      app: "live",
      worker,
      online,
      change,
      values,
    });
  } finally {
    await client.end().catch(() => {});
  }
  if (online.course === "everyday") letSearchEnginesIn(root);
  return {
    APP_ENV: "live",
    APP_COURSE: online.course,
    APP_ORIGIN: origin,
    APP_SIGN_UP:
      online.course === "everyday" && settings.disable_signup !== true,
    SUPABASE_URL: database.apiUrl,
    SUPABASE_PUBLISHABLE_KEY: values.LIVE_PUBLISHABLE_KEY,
    paymentKeys,
  };
}

export async function prepare({ env, root, say }) {
  const online = readOnline(root);
  const branch = env.WORKERS_CI_BRANCH?.trim() || "main";
  const appName = readConfig(root).name;
  const app = whichApp(env, branch, appName, online.stage);
  const change = branch === (app === "live" ? "live" : "main") ? null : branch;

  const refused = refusal(app, env);
  if (refused) throw new Stop(refused);

  const { values, missing, wrong, ready } = readRows(app, env, online.course);
  wrong.forEach(say);
  if (!ready) {
    // A new live app builds main until its branch is chosen, and must still show this page.
    const waiting = app === "live" ? null : change;
    writeSettings(root, {
      app,
      change: waiting,
      vars: { APP_ENV: "setup", APP_MISSING: missing },
    });
    say(
      waiting
        ? `This change needs these settings: ${missing.join(", ")}. Add them in Cloudflare, under Previews Base, then start a new branch. This one keeps the settings it started with.`
        : `Your app is online. Add these settings in Cloudflare, then press Retry build: ${missing.join(", ")}.`,
    );
    return;
  }

  // What Cloudflare calls this app. wrangler.jsonc may still say something else.
  const worker =
    env.WRANGLER_CI_OVERRIDE_NAME?.trim() || workerName(app, appName);
  const getReady = app === "live" ? live : practice;
  const { paymentKeys, ...vars } = await getReady({
    root,
    say,
    online,
    worker,
    change,
    values,
  });
  const agents = await makeAgents({
    root,
    app: env.WRANGLER_CI_OVERRIDE_NAME?.trim() || app,
    change,
    key: values.ELEVENLABS_API_KEY,
    say,
  });
  writeSettings(root, {
    app,
    change,
    vars: {
      ...vars,
      APP_MISSING: missing,
      ...(Object.keys(agents).length && { APP_AGENTS: agents }),
    },
    keys: { ...appKeys(app, values), ...paymentKeys },
  });
  say(`Your ${app} database is ready.`);
}

if (
  process.env.WORKERS_CI &&
  import.meta.url === pathToFileURL(process.argv[1] ?? "").href
) {
  const say = (line) => console.log(line);
  try {
    await prepare({ env: process.env, root: process.cwd(), say });
  } catch (error) {
    say(
      error instanceof Stop
        ? error.message
        : "This build stopped before it finished. Press Retry build. If it stops again, paste this line to your assistant and ask what to try next.",
    );
    if (!error.partWay) say("Your main address has not changed.");
    process.exitCode = 1;
  }
}
