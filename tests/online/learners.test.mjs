// The weeks as a learner lives them, on a real Supabase database: practice, staging, then live, and
// a first build that is cut off. Each has a feature with "security definer" functions, which staging
// and live refuse in a later change but have to take when it is there from the start.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { commandOutput, supabaseCommand } from "../../scripts/local-tools.mjs";
import { prepare } from "../../scripts/online/prepare.mjs";
import { emptyProject } from "../support/empty-project.mjs";

const url = "postgresql://postgres:postgres@127.0.0.1:58322/postgres";
const apiUrl = "http://127.0.0.1:58321";
const words = "invented-words-for-checks";
const status = JSON.parse(
  commandOutput(supabaseCommand(), "status", "-o", "json") ?? "{}",
);
const db = new pg.Client({ connectionString: url });
const root = mkdtempSync(join(tmpdir(), "learners-"));
const file = (name) => join(root, "supabase/migrations", name);

// Stands in front of npx, so a push can be cut off: before anything, or before the feature.
const bin = mkdtempSync(join(tmpdir(), "npx-"));
const realPath = process.env.PATH;
const npx = execFileSync("which", ["npx"], { encoding: "utf8" }).trim();
const cut = join(bin, "cut");
mkdirSync(join(bin, "held"));
writeFileSync(
  join(bin, "npx"),
  `#!/bin/bash
if [[ " $* " == *" push "* && -f "${cut}" ]]; then
  [ "$(cat "${cut}")" = "before anything" ] && exit 1
  mv supabase/migrations/*_feature.sql "${bin}/held/"
  "${npx}" "$@"; mv "${bin}"/held/*.sql supabase/migrations/; exit 1
fi
exec "${npx}" "$@"
`,
);
chmodSync(join(bin, "npx"), 0o755);

const realFetch = globalThis.fetch;
async function build(branch, { stage = "practice", course = "coach" } = {}) {
  // The checks' Supabase lets anyone sign up. A coach's has that turned off.
  globalThis.fetch = async (address, ...rest) => {
    const response = await realFetch(address, ...rest);
    return String(address).endsWith("/auth/v1/settings") && response.ok
      ? Response.json({
          ...(await response.json()),
          disable_signup: course === "coach",
        })
      : response;
  };
  writeFileSync(
    join(root, "wrangler.jsonc"),
    readFileSync("wrangler.jsonc", "utf8").replace(
      /"name": "[^"]*"/,
      '"name": "club"',
    ),
  );
  cpSync("apps/web/index.html", join(root, "apps/web/index.html"));
  writeFileSync(
    join(root, "online.json"),
    JSON.stringify({ course, stage, address: null }),
  );
  const rows =
    branch === "live"
      ? {
          LIVE_DATABASE_URL: url,
          LIVE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
          LIVE_SECRET_KEY: status.SECRET_KEY,
          LIVE_OWNER_EMAIL: "owner@example.test",
        }
      : {
          PRACTICE_DATABASE_URL: url,
          PRACTICE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
          PRACTICE_PASSWORD: words,
        };
  await prepare({
    env: { WORKERS_CI_BRANCH: branch, ...rows },
    root,
    say: () => {},
  });
}
const admin = createClient(apiUrl, status.SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
async function works(email, make = false) {
  if (make) {
    const { error } = await admin.auth.admin.createUser({
      email,
      password: words,
      email_confirm: true,
    });
    assert.equal(error, null);
  }
  const client = createClient(apiUrl, status.PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({
    email,
    password: words,
  });
  assert.equal(error, null);
  // Supabase's API hears about a new function a moment after the build has made it.
  let saved;
  for (const until = Date.now() + 5000; ;) {
    saved = await client.rpc("save_mood", { mood: "calm" });
    if (!saved.error || Date.now() > until) break;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.equal(saved.error, null);
  assert.equal(saved.data, "calm");
}
const table = (name, more = "") =>
  `create table public.${name} (member_id uuid primary key references auth.users(id) on delete cascade${more});
   alter table public.${name} enable row level security;
   revoke all on public.${name} from anon, authenticated;
   grant select on public.${name} to authenticated;
   create policy own on public.${name} for select to authenticated using ((select auth.uid()) = member_id);`;
async function start() {
  for (const name of readdirSync(join(root, "supabase/migrations")))
    if (name.startsWith("2999")) rmSync(file(name));
  writeFileSync(
    file("29990100000000_feature.sql"),
    table("moods", ", mood text") +
      `create function public.save_mood(mood text) returns text language sql security definer set search_path = '' as
         'insert into public.moods values ((select auth.uid()), $1) on conflict (member_id) do update set mood = excluded.mood returning mood';
       grant execute on function public.save_mood(text) to authenticated;`,
  );
  await emptyProject(db);
}

before(async () => {
  for (const name of ["supabase", "apps/web/index.html"])
    cpSync(name, join(root, name), {
      recursive: true,
      filter: (path) => !path.includes(".temp"),
    });
  process.env.PATH = bin + ":" + realPath;
  await db.connect();
});
after(async () => {
  // Leaves the database as this app's own migrations make it.
  try {
    await start();
    rmSync(file("29990100000000_feature.sql"));
    await build("main");
  } finally {
    globalThis.fetch = realFetch;
    process.env.PATH = realPath;
    await db.end();
    for (const folder of [root, bin])
      rmSync(folder, { recursive: true, force: true });
  }
});

test("practice and staging know their course, so an Everyday app never points to HR", async () => {
  await start();
  for (const [stage, course] of [
    ["practice", "everyday"],
    ["staging", "everyday"],
    ["practice", "coach"],
  ]) {
    await build("main", { stage, course });
    const { vars } = JSON.parse(readFileSync(join(root, "wrangler.jsonc")));
    assert.deepEqual([vars.APP_ENV, vars.APP_COURSE], [stage, course]);
  }
});

test("Week 14, a change in Week 16, staging in Week 19, and one more change", async () => {
  await start();
  await build("main");
  await works("member-a@example.test");
  writeFileSync(file("29990101000000_journal.sql"), table("journal"));
  await build("week-16");
  await build("main");
  await works("member-b@example.test");
  await build("week-19", { stage: "staging" });
  await build("main", { stage: "staging" });
  await works("tester@example.test");
  writeFileSync(file("29990102000000_plans.sql"), table("plans"));
  await build("week-20", { stage: "staging" });
  await build("main", { stage: "staging" });
  await works("member-a@example.test");
});
test("staging cut off part way leaves practice as it was, with sign-in", async () => {
  await start();
  await build("main");
  await works("member-a@example.test");
  // The push fails.
  writeFileSync(cut, "before anything");
  await build("main", { stage: "staging" }).catch(() => {});
  rmSync(cut);
  await works("member-a@example.test");

  // The last step fails, after everything else has gone in.
  await start();
  await build("main");
  await works("member-a@example.test");
  const { rows } = await db.query("select mood from public.moods");
  await db.query(`create function extensions.refuse() returns trigger language plpgsql as 'begin raise exception $$no$$; end';
    create trigger refuse before insert on auth.users for each row when (new.email = 'tester@example.test') execute function extensions.refuse();`);
  try {
    await assert.rejects(
      build("main", { stage: "staging" }),
      /nothing was changed/,
    );
  } finally {
    await db.query("drop function extensions.refuse() cascade");
  }
  assert.deepEqual(
    (await db.query("select mood from public.moods")).rows,
    rows,
  );
  await works("member-a@example.test");
  await build("main", { stage: "staging" });
  await works("tester@example.test");
});
test("a line that drops as staging is saved never says nothing was changed", async () => {
  await start();
  await build("main");
  const { query } = pg.Client.prototype;
  pg.Client.prototype.query = async function (...asked) {
    const answer = await query.apply(this, asked);
    // Saved, but the build never hears so.
    if (asked[0] === "commit")
      await query.call(this, "select pg_terminate_backend(pg_backend_pid())");
    return answer;
  };
  try {
    await assert.rejects(build("main", { stage: "staging" }), {
      message: /may or may not have saved.+safe/,
      partWay: true,
    });
  } finally {
    pg.Client.prototype.query = query;
  }
  await build("main", { stage: "staging" });
  await works("tester@example.test");
});
for (const course of ["coach", "everyday"])
  test(`live in Week 21, ${course}, and one more change`, async () => {
    await start();
    await build("live", { stage: "staging", course });
    await works("owner@example.test", true);
    writeFileSync(file("29990103000000_later.sql"), table("later"));
    await build("live", { stage: "staging", course });
    await works("owner@example.test");
  });
for (const branch of ["live", "main"])
  for (const when of ["before anything", "before the feature"])
    test(`the first build of ${branch}, cut off ${when}, then Retry build`, async () => {
      await start();
      writeFileSync(cut, when);
      try {
        await assert.rejects(
          build(branch, { stage: "staging" }),
          /only part ready/,
        );
      } finally {
        rmSync(cut);
      }
      if (branch === "main")
        await assert.rejects(
          build("week-19", { stage: "staging" }),
          /main address isn't set up yet/,
        );
      await build(branch, { stage: "staging" });
      if (branch === "live") await works("owner@example.test", true);
      else await works("member-a@example.test");
    });
