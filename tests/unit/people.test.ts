import { afterEach, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { hashOf } from "../../apps/api/src/modules/people/domain/link";
import { peopleStore } from "../../apps/api/src/modules/people/infrastructure/supabase";
import { accounts } from "../../apps/api/src/modules/people/infrastructure/accounts";
import {
  join,
  peopleService,
} from "../../apps/api/src/modules/people/application/service";

const env = {
  APP_ENV: "live",
  APP_COURSE: "coach",
  APP_ORIGIN: null,
  APP_SIGN_UP: false,
  APP_KEYS: ["SUPABASE_SECRET_KEY"],
  SUPABASE_URL: "http://127.0.0.1:58321",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_only",
  SUPABASE_SECRET_KEY: "sb_secret_test_only",
};
const person = "6f1b1f0c-6f5e-4c0a-9d1c-0d6f0a7b1c2d";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Supabase, holding some files, a thousand to a batch.
function supabaseHolds(batches: number) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (address: string | URL | Request) => {
      const path = new URL(address instanceof Request ? address.url : address)
        .pathname;
      calls.push(path);
      if (path.endsWith("/rpc/account_from")) return Response.json(person);
      if (path.endsWith("/rpc/files_of"))
        return Response.json(
          batches
            ? [{ store: "private-files", path: person + "/a/b.txt" }]
            : [],
        );
      if (path.includes("/storage/")) {
        batches--;
        return Response.json([{ name: person + "/a/b.txt" }]);
      }
      return path.includes("/rpc/")
        ? new Response(null, { status: 204 })
        : Response.json({ id: person });
    }),
  );
  return calls;
}

it("removing someone with a great many files stops in time, and carries on when pressed again", async () => {
  const calls = supabaseHolds(20);
  await expect(accounts(env).remove(person)).rejects.toThrow("MORE_TO_REMOVE");
  // Cloudflare's free plan allows 50 for each request, and the rest of the app needs a few.
  expect(calls.length).toBeLessThan(40);
  expect(calls.some((path) => path.includes("empty_copies"))).toBe(false);
  await expect(accounts(env).remove(person)).resolves.toBe(true);
});

it("someone whose files won't all go stays on the list", async () => {
  supabaseHolds(20);
  const markRemoved = vi.fn();
  const people = peopleService(
    {
      markRemoved,
      beginRemoval: async () => ({
        id: "link",
        email: "a@example.test",
        userId: person,
      }),
    } as never,
    { id: "owner", email: "owner@example.test" },
  );
  await expect(people.remove("link", accounts(env))).rejects.toThrow(
    "MORE_TO_REMOVE",
  );
  expect(markRemoved).not.toHaveBeenCalled();
});

it("using a link never makes an existing account the link's to delete", async () => {
  const { input, admin, people, row, markRemoved } = await invitation();
  admin.find.mockResolvedValue(person);
  await join(admin, input);
  expect(row.user_id).toBe(person);
  expect(admin.setPassword).toHaveBeenCalledWith(person, input.password);
  expect(await people.remove(row.id, admin)).toBe("account");
  expect(admin.madeBy).toHaveBeenCalledWith(row.id);
  expect(admin.remove).not.toHaveBeenCalled();
  expect(markRemoved).toHaveBeenCalledOnce();
  expect(row.removed_at).toBeTruthy();
});

// One invitation. Each update checks its conditions against the row at the time of the write.
async function invitation() {
  vi.useFakeTimers({ toFake: ["Date"] });
  const input = {
    email: "a@example.test",
    link: "invitation",
    password: "invented words",
  };
  const row = {
    id: "link",
    email: input.email,
    link_hash: await hashOf(input.link),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    used_at: null,
    removed_at: null,
    user_id: null,
  };
  const lost = { nextWrite: false };
  vi.stubGlobal("fetch", async (address: string, init: RequestInit) => {
    const url = new URL(address);
    expect(url.pathname).toBe("/rest/v1/people_links");
    for (const [name, filter] of url.searchParams) {
      if (name === "select" || name === "order") continue;
      const value = String(row[name as keyof typeof row]);
      if (
        filter.startsWith("gt.")
          ? value > filter.slice(3)
          : filter === "eq." + value || filter === "is." + value
      )
        continue;
      return Response.json([]);
    }
    if (init.method === "PATCH") {
      Object.assign(row, JSON.parse(String(init.body)));
      if (lost.nextWrite) {
        lost.nextWrite = false;
        throw new Error("Reply lost");
      }
    }
    return Response.json([row]);
  });
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const store = peopleStore(client);
  const markRemoved = vi.spyOn(store, "markRemoved");
  const people = peopleService(store, {
    id: "owner",
    email: "owner@example.test",
  });
  const admin = {
    ...accounts(env),
    find: vi.fn(async (): Promise<string | null> => null),
    setPassword: vi.fn(async () => {}),
    create: vi.fn(async () => person),
    madeBy: vi.fn(async (): Promise<string | null> => null),
    remove: vi.fn(async () => true),
  };
  return { input, row, admin, people, lost, markRemoved };
}

it("a lost reply to a claim leaves a visible invitation that works again after a minute", async () => {
  const { input, row, admin, people, lost } = await invitation();
  lost.nextWrite = true;
  await expect(join(admin, input)).rejects.toThrow("DEPENDENCY_UNAVAILABLE");
  expect((await people.list())[0].status).toBe("invited");
  expect(row.used_at).toBeNull();
  vi.advanceTimersByTime(60_001);
  await join(admin, input);
  expect(row.user_id).toBe(person);
  expect(row.used_at).toBeTruthy();
  await expect(join(admin, input)).rejects.toThrow("LINK_REFUSED");
  expect(admin.create).toHaveBeenCalledOnce();
});

it("a lost reply after joining cannot reopen a completed link", async () => {
  const { input, admin, row, lost } = await invitation();
  admin.create.mockImplementationOnce(async () => {
    lost.nextWrite = true;
    return person;
  });
  await expect(join(admin, input)).rejects.toThrow("DEPENDENCY_UNAVAILABLE");
  expect(row.user_id).toBe(person);
  vi.advanceTimersByTime(60_001);
  await expect(join(admin, input)).rejects.toThrow("LINK_REFUSED");
  expect(admin.create).toHaveBeenCalledOnce();
});

it("a link cannot be removed or replaced while its account is being made", async () => {
  const { input, admin, people, row } = await invitation();
  admin.create.mockImplementationOnce(async () => {
    await expect(people.remove(row.id, admin)).rejects.toThrow(
      "DEPENDENCY_UNAVAILABLE",
    );
    await expect(people.invite(input.email)).rejects.toThrow(
      "DEPENDENCY_UNAVAILABLE",
    );
    expect(row.removed_at).toBeNull();
    return person;
  });
  await join(admin, input);
  admin.madeBy.mockResolvedValue(person);
  await people.remove(row.id, admin);
  expect(admin.remove).toHaveBeenCalledWith(person);
  expect(row.removed_at).toBeTruthy();
});

it("removal shuts the link before looking for an account, even if removal has to resume", async () => {
  const { input, admin, people, row } = await invitation();
  admin.madeBy.mockImplementationOnce(async () => {
    await expect(join(admin, input)).rejects.toThrow("LINK_REFUSED");
    throw new Error("No reply");
  });
  await expect(people.remove(row.id, admin)).rejects.toThrow("No reply");
  expect(row.removed_at).toBeNull();
  await expect(join(admin, input)).rejects.toThrow("LINK_REFUSED");
  await people.remove(row.id, admin);
  expect(row.removed_at).toBeTruthy();
  expect(admin.create).not.toHaveBeenCalled();
});

it("a delayed lookup cannot create an account after its claim expired and the owner removed it", async () => {
  const { input, admin, people, row } = await invitation();
  admin.find.mockImplementationOnce(async () => {
    vi.advanceTimersByTime(60_001);
    await people.remove(row.id, admin);
    return null;
  });
  await expect(join(admin, input)).rejects.toThrow("LINK_REFUSED");
  expect(admin.create).not.toHaveBeenCalled();
});

it("removal finds an account even when creation succeeded and its reply was lost", async () => {
  const { input, admin, people, row } = await invitation();
  admin.create.mockImplementationOnce(async () => {
    admin.madeBy.mockResolvedValue(person);
    throw new Error("No reply");
  });
  await expect(join(admin, input)).rejects.toThrow("No reply");
  expect(row.user_id).toBeNull();
  vi.advanceTimersByTime(60_001);
  await people.remove(row.id, admin);
  expect(admin.madeBy).toHaveBeenCalledWith(row.id);
  expect(admin.remove).toHaveBeenCalledWith(person);
  expect(row.removed_at).toBeTruthy();
});

it("an expired claim cannot finish or release a later one", async () => {
  const { input, admin, row } = await invitation();
  const rowHash = row.link_hash;
  const claim = () => admin.claim(input.email, rowHash);
  const first = (await claim())!;
  vi.advanceTimersByTime(60_001);
  const next = (await claim())!;
  await admin.release(first);
  await expect(admin.joined(first, person)).rejects.toThrow("LINK_REFUSED");
  await expect(claim()).rejects.toThrow("LINK_BUSY");
  await admin.joined(next, person);
  expect(row.user_id).toBe(person);
});

it.each(["existing", "new"])(
  "retrying a lost account reply keeps the origin of a %s account",
  async (kind) => {
    const { input, admin, people, row } = await invitation();
    if (kind === "existing") {
      admin.find.mockResolvedValue(person);
      admin.setPassword.mockRejectedValueOnce(new Error("No reply"));
    } else {
      admin.create.mockImplementationOnce(async () => {
        admin.find.mockResolvedValue(person);
        admin.madeBy.mockResolvedValue(person);
        throw new Error("No reply");
      });
    }
    await expect(join(admin, input)).rejects.toThrow("No reply");
    expect(row.used_at).toBeNull();
    vi.advanceTimersByTime(60_001);
    await join(admin, input);
    expect(row.user_id).toBe(person);
    expect(await people.remove(row.id, admin)).toBe(
      kind === "existing" ? "account" : null,
    );
    expect(admin.create).toHaveBeenCalledTimes(kind === "existing" ? 0 : 1);
    expect(admin.remove).toHaveBeenCalledTimes(kind === "existing" ? 0 : 1);
  },
);
