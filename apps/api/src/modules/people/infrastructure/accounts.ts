import { createClient } from "@supabase/supabase-js";
import {
  appKey,
  parseOpenConfiguration,
} from "../../../../../../packages/config/src";
import type { Accounts } from "../application/service";
import { availableHash } from "./link";
// Skips row-level security. Nothing here gives back a record: it only answers "did that work?"
export function accounts(env: unknown): Accounts {
  const key = appKey(env, "SUPABASE_SECRET_KEY");
  if (!key) throw new Error("DEPENDENCY_UNAVAILABLE");
  const admin = createClient(parseOpenConfiguration(env).SUPABASE_URL, key, {
    global: {
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(8000) }),
    },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const links = () => admin.from("people_links");
  const check = ({ error }: { error: object | null }) => {
    if (error && "code" in error && error.code === "weak_password")
      throw new Error("PASSWORD_WEAK");
    if (error) throw new Error("DEPENDENCY_UNAVAILABLE");
  };
  const change = async (
    userId: string,
    to: { password?: string; email_confirm?: true; ban_duration: string },
  ) => check(await admin.auth.admin.updateUserById(userId, to));
  return {
    async claim(email, hash) {
      const found = await links()
        .select("link_hash")
        .eq("email", email)
        .is("removed_at", null)
        .is("used_at", null)
        .maybeSingle();
      check(found);
      const stored = found.data?.link_hash ?? "";
      if (availableHash(stored) !== hash) {
        if (stored.startsWith(hash + ":")) throw new Error("LINK_BUSY");
        return null;
      }
      // Only one request can replace this exact hash. A late reply can't finish a later claim.
      const until = Date.now() + 60_000;
      const token = `${hash}:${until}:${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      const claimed = await links()
        .update({ link_hash: token })
        .eq("link_hash", stored)
        .eq("email", email)
        .is("used_at", null)
        .is("removed_at", null)
        .gt("expires_at", now)
        .select("id, user_id")
        .maybeSingle();
      check(claimed);
      return (
        claimed.data && {
          id: claimed.data.id,
          email,
          userId: claimed.data.user_id,
          token,
          until,
        }
      );
    },
    async release({ id, token }) {
      check(
        await links()
          .update({ link_hash: token.split(":")[0] })
          .eq("id", id)
          .eq("link_hash", token)
          .is("removed_at", null)
          .is("used_at", null),
      );
    },
    async find(email) {
      const found = await admin.rpc("account_of", { person_email: email });
      check(found);
      return found.data ?? null;
    },
    async madeBy(linkId) {
      const found = await admin.rpc("account_from", { link: linkId });
      check(found);
      return found.data ?? null;
    },
    async create(linkId, email, password) {
      const made = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { people_link: linkId },
      });
      check(made);
      return made.data.user!.id;
    },
    setPassword: (userId, password) =>
      change(userId, { password, email_confirm: true, ban_duration: "none" }),
    async joined({ id, token }, userId) {
      const saved = await links()
        .update({
          user_id: userId,
          used_at: new Date().toISOString(),
          link_hash: token.split(":")[0],
        })
        .eq("id", id)
        .eq("link_hash", token)
        .is("removed_at", null)
        .is("used_at", null)
        .select("id")
        .maybeSingle();
      check(saved);
      if (!saved.data) throw new Error("LINK_REFUSED");
    },
    async remove(userId) {
      // Shut out first, so they can't get back in if a later step fails.
      await change(userId, { ban_duration: "876000h" });
      // Up to 1,000 files at a time, in any folder. Cloudflare allows 50 calls for each press.
      for (let batch = 0; ; batch++) {
        const files = await admin.rpc("files_of", { person: userId });
        check(files);
        const [first] = files.data;
        if (!first) break;
        if (batch === 15) throw new Error("MORE_TO_REMOVE");
        const paths = files.data
          .filter(({ store }: { store: string }) => store === first.store)
          .map(({ path }: { path: string }) => path);
        const gone = await admin.storage.from(first.store).remove(paths);
        check(gone);
        if (!gone.data?.length) throw new Error("DEPENDENCY_UNAVAILABLE");
      }
      check(await admin.rpc("empty_copies"));
      // Fails if a table keeps their records without "on delete cascade".
      const { error } = await admin.auth.admin.deleteUser(userId);
      return !error;
    },
  };
}
