// The practice count and the sixty answers a day, asked of a real Supabase database as two members.
// It changes that database, so it never takes an address from outside.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { commandOutput, supabaseCommand } from "../../scripts/local-tools.mjs";
import { prepare } from "../../scripts/online/prepare.mjs";
import { emptyProject } from "../support/empty-project.mjs";

const url = "postgresql://postgres:postgres@127.0.0.1:58322/postgres";
const password = "invented-practice-words";
const status = JSON.parse(
  commandOutput(supabaseCommand(), "status", "-o", "json") ?? "{}",
);
const publishable = status.PUBLISHABLE_KEY;
assert.ok(publishable, "Start the local database and try again.");
const db = new pg.Client({ connectionString: url });
const root = mkdtempSync(join(tmpdir(), "practices-"));
const visitor = () =>
  createClient("http://127.0.0.1:58321", publishable, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
async function signIn(letter) {
  const client = visitor();
  const { data, error } = await client.auth.signInWithPassword({
    email: `member-${letter}@example.test`,
    password,
  });
  assert.equal(error, null);
  return Object.assign(client, { id: data.user.id });
}
const take = async (client, how_many = 1) =>
  (await client.rpc("take_answers", { how_many })).data;
// The server's mark for a line. It never holds the words.
const mark = (letter) => letter.repeat(64);
const line = async (client, letter) =>
  (await client.rpc("take_line", { this_line: mark(letter) })).data;
const answersOf = async (client) =>
  (await client.from("practice_members").select("answers").single()).data
    .answers;
const fresh = (client, day = "now()") =>
  db.query(
    `update public.practice_members set answers = 0, finished = 0, today = (${day} at time zone 'Europe/London')::date where member_id = $1`,
    [client.id],
  );
const finish = (client, with_person = "sam", minutes_long = 4) =>
  client.rpc("finish_practice", {
    with_person,
    how_said: "typed",
    minutes_long,
  });
const code = async (client) => (await client.rpc("my_practice_code")).data;

// Member A runs a practice copy. Member B is everybody else.
let a, b;
before(async () => {
  for (const name of ["supabase", "wrangler.jsonc"])
    cpSync(name, join(root, name), {
      recursive: true,
      filter: (path) => !path.includes(".temp"),
    });
  writeFileSync(join(root, "online.json"), '{ "stage": "practice" }');
  await db.connect();
  await emptyProject(db);
  await prepare({
    env: {
      WORKERS_CI_BRANCH: "main",
      PRACTICE_DATABASE_URL: url,
      PRACTICE_PUBLISHABLE_KEY: publishable,
      PRACTICE_PASSWORD: password,
    },
    root,
    say: () => {},
  });
  a = await signIn("a");
  b = await signIn("b");
});
after(async () => {
  await db.end();
  rmSync(root, { recursive: true, force: true });
});

test("each person has one code, and sees only their own", async () => {
  const [ofA, ofB] = [await code(a), await code(b)];
  for (const mine of [ofA, ofB]) assert.match(mine, /^[A-Z][1-9]\d?$/);
  assert.notEqual(ofA, ofB);
  assert.equal(await code(b), ofB);
  const { data } = await a.from("practice_members").select("member_id, code");
  assert.deepEqual(data, [{ member_id: a.id, code: ofA }]);
});

test("the count holds five things about a practice, and only the owner reads it", async () => {
  const { rows } = await db.query(
    "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'practice_counts' order by ordinal_position",
  );
  assert.deepEqual(
    rows.map(({ column_name }) => column_name),
    ["member_code", "practised_on", "person", "how", "minutes"],
  );
  // One practice with no answer isn't counted.
  assert.equal((await finish(b)).error, null);
  for (const client of [a, a, b]) {
    assert.equal(await take(client), true);
    assert.equal((await finish(client)).error, null);
  }
  const seen = await a.from("practice_counts").select();
  assert.equal(seen.data.length, 3);
  assert.deepEqual(
    seen.data.map((row) => row.member_code).sort(),
    [await code(a), await code(a), await code(b)].sort(),
  );
  assert.deepEqual((await b.from("practice_counts").select()).data, []);
});

test("nobody can write to either table, or put a sentence in the count", async () => {
  const row = {
    member_code: await code(b),
    practised_on: "2027-01-25",
    person: "sam",
    how: "typed",
    minutes: 4,
  };
  for (const client of [a, b]) {
    const counts = () => client.from("practice_counts");
    const members = () => client.from("practice_members");
    for (const attempt of [
      counts().insert(row),
      counts().update({ minutes: 5 }).eq("how", "typed"),
      counts().delete().eq("how", "typed"),
      members().insert({
        member_id: client.id,
        code: "Z1",
        today: "2027-01-25",
      }),
      members().update({ answers: 0 }).eq("member_id", client.id),
      members().delete().eq("member_id", client.id),
    ])
      assert.ok((await attempt).error);
  }
  await take(b);
  for (const [person, minutes] of [
    ["He told me he hit him", 4],
    ["sam", 0],
    ["sam", 241],
  ])
    assert.ok((await finish(b, person, minutes)).error);
  assert.equal((await a.from("practice_counts").select()).data.length, 3);
});

test("a signed-out visitor can use none of it", async () => {
  const nobody = visitor();
  for (const attempt of [
    nobody.rpc("take_answers", { how_many: 1 }),
    nobody.rpc("take_line", { this_line: mark("a") }),
    nobody.rpc("my_practice_code"),
    finish(nobody),
    nobody.from("practice_counts").select(),
    nobody.from("practice_members").select(),
    nobody.from("practice_lines").select(),
  ])
    assert.ok((await attempt).error);
});

test("sixty answers a day for each person, however fast they ask", async () => {
  await fresh(b);
  const answers = await Promise.all(Array.from({ length: 70 }, () => take(b)));
  assert.equal(answers.filter((yes) => yes === true).length, 60);
  assert.equal(answers.filter((no) => no === false).length, 10);
  // Nobody can ask for fewer than one, to win some back.
  for (const wrong of [0, -60, 61, null])
    assert.ok(
      (await b.rpc("take_answers", { how_many: wrong })).error,
      String(wrong),
    );
  assert.equal(await take(a), true);
  // A call takes ten, and only if ten are left.
  await fresh(b);
  assert.equal(await take(b, 55), true);
  assert.equal(await take(b, 10), false);
  assert.equal(await take(b, 5), true);
  // Tomorrow starts again.
  await db.query(
    "update public.practice_members set today = today - 1 where member_id = $1",
    [b.id],
  );
  assert.equal(await take(b), true);
});

test("a line that is tried again takes one answer in all", async () => {
  await fresh(b);
  // Sent together, as when the first is still on its way.
  assert.deepEqual(await Promise.all([line(b, "a"), line(b, "a")]), [
    "taken",
    "taken",
  ]);
  assert.equal(await answersOf(b), 1);
  // The sixtieth can be tried again, and so can one from just before midnight.
  assert.equal(await take(b, 58), true);
  assert.equal(await line(b, "b"), "taken");
  assert.equal(await line(b, "b"), "taken");
  assert.equal(await answersOf(b), 60);
  await fresh(b);
  await db.query(
    "update public.practice_lines set asked_on = asked_on - 1 where member_id = $1",
    [b.id],
  );
  assert.equal(await line(b, "b"), "taken");
  assert.equal(await answersOf(b), 0);
});

test("trying again is no way to get free answers", async () => {
  await fresh(b);
  const tries = await Promise.all(
    Array.from({ length: 10 }, () => line(b, "c")),
  );
  assert.equal(tries.filter((said) => said === "taken").length, 3);
  assert.equal(tries.filter((said) => said === "tried").length, 7);
  assert.equal(await answersOf(b), 1);
  // Another line takes another answer, and there are still sixty.
  assert.equal(await line(b, "d"), "taken");
  assert.equal(await answersOf(b), 2);
  assert.equal(await take(b, 58), true);
  assert.equal(await line(b, "e"), "enough");
  assert.equal(await line(b, "e"), "enough");
  // One person's line is nothing to do with another's.
  await fresh(a);
  assert.equal(await line(a, "c"), "taken");
  assert.equal(await answersOf(a), 1);
  // Nobody can clear their tries, or see them. Words are refused.
  const lines = () => b.from("practice_lines");
  for (const attempt of [
    lines().select(),
    lines().insert({
      member_id: b.id,
      line: mark("f"),
      asked_on: "2027-01-25",
    }),
    lines().update({ tries: 0 }).eq("member_id", b.id),
    lines().delete().eq("member_id", b.id),
    a.rpc("take_line", { this_line: "He told me he hit him" }),
    a.rpc("take_line", { this_line: null }),
  ])
    assert.ok((await attempt).error);
  assert.equal(await answersOf(a), 1);
});

test("when somebody is removed, their code and their practices go too", async () => {
  const counted = async () =>
    (await a.from("practice_counts").select()).data.map(
      (row) => row.member_code,
    );
  const [ofA, ofB] = [await code(a), await code(b)];
  assert.ok((await counted()).includes(ofB));
  await db.query("delete from auth.users where id = $1", [b.id]);
  assert.deepEqual(new Set(await counted()), new Set([ofA]));
});
