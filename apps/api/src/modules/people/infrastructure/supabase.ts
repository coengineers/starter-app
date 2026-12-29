import type { SupabaseClient } from "@supabase/supabase-js";
import type { PeopleStore, Person } from "../application/service";
import { availableHash } from "./link";
const unavailable = () => new Error("DEPENDENCY_UNAVAILABLE");
const columns = "id, email, expires_at, used_at, user_id";
function person(row: {
  id: string;
  email: string;
  expires_at: string;
  used_at: string | null;
  user_id: string | null;
}): Person {
  const over = new Date(row.expires_at).getTime() < Date.now();
  return {
    id: row.id,
    email: row.email,
    status: row.user_id || row.used_at ? "in" : over ? "ended" : "invited",
  };
}
export function peopleStore(client: SupabaseClient): PeopleStore {
  const links = () => client.from("people_links");
  // Joining, replacing and withdrawing a link all compete for the same stored hash.
  async function current(column: "email" | "id", value: string) {
    const { data, error } = await links()
      .select("id, link_hash")
      .eq(column, value)
      .is("removed_at", null)
      .maybeSingle();
    if (error) throw unavailable();
    return data;
  }
  return {
    async isOwner() {
      const { data, error } = await client.rpc("is_owner");
      if (error) throw unavailable();
      return data === true;
    },
    async doorIsOpen() {
      const { data, error } = await client.rpc("door_is_open");
      if (error) throw unavailable();
      return data === true;
    },
    async setDoor(open) {
      const { error } = await client.rpc("set_door", { let_in: open });
      if (error) throw unavailable();
    },
    async list() {
      const { data, error } = await links()
        .select(columns)
        .is("removed_at", null)
        .order("email");
      if (error) throw unavailable();
      return data.map(person);
    },
    async saveLink(email, hash) {
      const fresh = {
        link_hash: hash,
        expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        used_at: null,
      };
      const old = await current("email", email);
      if (old) {
        if (!availableHash(old.link_hash)) throw unavailable();
        const saved = await links()
          .update(fresh)
          .eq("id", old.id)
          .eq("link_hash", old.link_hash)
          .is("removed_at", null)
          .select("id")
          .single();
        if (saved.error) throw unavailable();
        return;
      }
      const { error } = await links().insert({ email, ...fresh });
      if (error) throw unavailable();
    },
    async beginRemoval(id) {
      const old = await current("id", id);
      if (!old) return null;
      // A failed removal can resume by id. Its invitation stays shut, even between batches of files.
      const removing = "removing:" + id;
      if (old.link_hash !== removing && !availableHash(old.link_hash))
        throw unavailable();
      const { data, error } = await links()
        .update({ link_hash: removing })
        .eq("id", id)
        .eq("link_hash", old.link_hash)
        .is("removed_at", null)
        .select("id, email, user_id")
        .maybeSingle();
      if (error || !data) throw unavailable();
      return { id: data.id, email: data.email, userId: data.user_id };
    },
    async markRemoved(id) {
      const { error } = await links()
        .update({ removed_at: new Date().toISOString() })
        .eq("id", id)
        .eq("link_hash", "removing:" + id);
      if (error) throw unavailable();
    },
  };
}
