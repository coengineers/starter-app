import { createClient } from "@supabase/supabase-js";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { z } from "zod";
import type { AppRouter } from "../../../api/src/transport/router";
import { config } from "./config";
import { queryClient } from "./session";
if (!config.url || !config.publishableKey)
  throw new Error("The app is waiting for its settings.");
export const auth = createClient(config.url, config.publishableKey);

// Set just before someone presses Sign out, so the app can tell that from a session that ended.
let leaving = false;
export const choseToLeave = () => leaving;
export async function signOut() {
  leaving = true;
  const { error } = await auth.auth.signOut();
  leaving = false;
  return error;
}
const session = async () => (await auth.auth.getSession()).data.session;
async function send(input: RequestInfo | URL, init?: RequestInit) {
  const asker = await session();
  const headers = new Headers(init?.headers);
  if (asker) headers.set("Authorization", "Bearer " + asker.access_token);
  const response = await fetch(input, { ...init, headers });
  // Somebody else may have signed in from another tab since. This answer isn't theirs, so nothing
  // that was waiting for it may show it or act on it.
  if ((await session())?.user.id !== asker?.user.id)
    throw new Error("Somebody else is signed in now.");
  if (response.status === 401) await auth.auth.signOut({ scope: "local" });
  // The door may have been shut since this page was opened.
  if (response.status === 403)
    void queryClient.invalidateQueries({ queryKey: ["me"] });
  return response;
}
export async function isAsleep() {
  const response = await fetch("/api/ready").catch(() => null);
  const body: unknown = await response?.json().catch(() => null);
  return z.object({ status: z.literal("asleep") }).safeParse(body).success;
}
export const api = createTRPCClient<AppRouter>({
  links: [
    httpBatchLink({
      url: "/api/trpc",
      fetch: (input, init) => send(input, init as RequestInit),
    }),
  ],
});
export async function privateRequest(path: string, options: RequestInit = {}) {
  const response = await send("/api" + path, options);
  if (!response.ok) {
    const payload = z
      .object({ error: z.string() })
      .safeParse(await response.json().catch(() => null));
    throw new Error(
      payload.success
        ? payload.data.error
        : "We could not complete that request. Please try again.",
      { cause: response.status },
    );
  }
  return response;
}
