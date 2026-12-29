import { expect, it, vi } from "vitest";
// @ts-expect-error The online build is plain JavaScript.
import { applyMigrations, compare } from "../../scripts/online/database.mjs";
// @ts-expect-error The online build is plain JavaScript.
import { compareLive } from "../../scripts/online/live.mjs";

const push = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ spawnSync: push }));

const file = { version: "20270104093000", hash: "original" };
const edited = { ...file, hash: "edited" };

// The build keeps the file. Supabase keeps the version that actually ran.
function history(app: string) {
  const applied: string[] = [];
  const kept = new Map<string, string>();
  const client = {
    async query(sql: string, [version, hash]: string[] = []) {
      if (sql.includes("as live,"))
        return { rows: [{ live: true, finished: true }] };
      if (sql.includes("to_regclass")) return { rows: [{ found: true }] };
      if (sql.includes("from supabase_migrations.schema_migrations"))
        return { rows: applied.map((version) => ({ version })) };
      if (sql.startsWith("select from practice_build.")) return { rowCount: 1 };
      if (sql.startsWith("select version, hash"))
        return {
          rows: [...kept].map(([version, hash]) => ({
            version,
            hash,
            on_main: true,
          })),
        };
      if (sql.startsWith(`insert into ${app}_build.migrations`)) {
        kept.set(version, hash);
        return { rowCount: 1 };
      }
      if (sql.startsWith(`update ${app}_build.migrations`))
        return { rowCount: Number(kept.get(version) === hash) };
      throw new Error(sql);
    },
  };
  const run = (waiting: object[]) =>
    applyMigrations(client, ".", {
      app,
      toolUrl: "unused",
      onMain: true,
      migrations: [file],
      waiting,
    });
  const plan = (one: object) =>
    app === "live" ? compareLive(client, [one]) : compare(client, [one]);
  return { run, plan, applied, kept };
}

it.each(["practice", "live"])(
  "%s remembers the original file when interrupted just after it ran",
  async (app) => {
    const { applied, kept, run, plan } = history(app);
    push.mockImplementationOnce(() => {
      applied.push(file.version);
      throw new Error("Interrupted");
    });
    await expect(run([file])).rejects.toThrow("Interrupted");
    expect(kept.get(file.version)).toBe(file.hash);
    if (app === "live")
      await expect(plan(edited)).rejects.toThrow(/missing a database change/);
    else expect((await plan(edited)).fresh).toBe(true);
    const retry = await plan(file);
    expect(retry.waiting).toEqual([]);
    await run(retry.waiting);
    expect(kept.get(file.version)).toBe(file.hash);
  },
);

it.each(["practice", "live"])(
  "%s never guesses a missing hash from a later file",
  async (app) => {
    const { applied, plan } = history(app);
    applied.push(file.version);
    await expect(plan(edited)).rejects.toThrow(/database change/);
  },
);

it.each(["practice", "live"])(
  "%s still applies a file if the tool stopped before it ran",
  async (app) => {
    const { run, plan, applied } = history(app);
    push.mockReturnValueOnce({ status: 1 });
    await expect(run([file])).rejects.toThrow(/not all applied/);
    const retry = await plan(file);
    expect(retry.waiting).toEqual([file]);
    push.mockImplementationOnce(() => {
      applied.push(file.version);
      return { status: 0 };
    });
    await run(retry.waiting);
    expect((await plan(file)).waiting).toEqual([]);
  },
);
