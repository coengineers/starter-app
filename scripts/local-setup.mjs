import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { setPrivateVars } from "./private-settings.mjs";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { commandOutput, supabaseCommand } from "./local-tools.mjs";
import { setOwner } from "./online/database.mjs";
try {
  await setup();
} catch (error) {
  console.error(
    error.constructor === Error && !error.code
      ? error.message
      : "Could not finish the local setup. Check that the local app's database is running.",
  );
  process.exitCode = 1;
}

async function setup() {
  const output = commandOutput(supabaseCommand(), "status", "-o", "json");
  if (!output) throw Error("The local database is not running.");
  const status = JSON.parse(output);
  if (
    new URL(status.API_URL).hostname !== "127.0.0.1" ||
    !status.API_URL.endsWith(":58321")
  )
    throw new Error("Use the local app database for this setup.");
  await mkdir(".local", { recursive: true, mode: 0o700 });
  const fixtures = await Promise.all([
    member("reviewer.json", "a"),
    member("member-b.json", "b"),
  ]);
  const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
  const found = new Set();
  let page = 1;
  while (page && found.size < fixtures.length) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 100,
    });
    if (error) throw Error("Could not read the local accounts.");
    for (const { email } of fixtures) {
      if (data.users.some((user) => user.email === email)) found.add(email);
    }
    page = data.nextPage;
  }
  for (const fixture of fixtures) {
    if (found.has(fixture.email)) continue;
    const { error } = await admin.auth.admin.createUser({
      ...fixture,
      email_confirm: true,
    });
    if (error) throw Error("Could not create a local test account.");
  }
  await openTheDoor(status.DB_URL, fixtures[0].email);
  setPrivateVars(".dev.vars", { SUPABASE_PUBLISHABLE_KEY: status.ANON_KEY });
  console.log("Both local test accounts are ready.");
}

// Practice makes member A the owner with the door open, so this copy does too. Without it, a table
// members share turns everyone away.
async function openTheDoor(url, owner) {
  if (new URL(url).hostname !== "127.0.0.1")
    throw Error("Use the local app database for this setup.");
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
    await setOwner(client, owner);
  } catch {
    throw Error("Could not set the owner of the local app.");
  } finally {
    await client.end().catch(() => {});
  }
}

async function member(file, letter) {
  const path = ".local/" + file;
  try {
    const fixture = JSON.parse(await readFile(path, "utf8"));
    await chmod(path, 0o600);
    return fixture;
  } catch (error) {
    if (error.code !== "ENOENT")
      throw Error("Could not read a local test account.");
  }
  const fixture = {
    email:
      "member-" +
      letter +
      "-" +
      randomBytes(6).toString("hex") +
      "@example.test",
    password: randomBytes(24).toString("base64url"),
  };
  await writeFile(path, JSON.stringify(fixture), { mode: 0o600, flag: "wx" });
  return fixture;
}
