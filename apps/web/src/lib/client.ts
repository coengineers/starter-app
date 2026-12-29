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
async function send(input: RequestInfo | URL, init?: RequestInit) {
  const response = await fetch(input, init);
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
      async headers() {
        const { data } = await auth.auth.getSession();
        return data.session
          ? { Authorization: "Bearer " + data.session.access_token }
          : {};
      },
    }),
  ],
});
export async function privateRequest(path: string, options: RequestInit = {}) {
  const { data } = await auth.auth.getSession();
  const response = await send("/api" + path, {
    ...options,
    headers: {
      ...options.headers,
      Authorization: "Bearer " + (data.session?.access_token ?? ""),
    },
  });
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
