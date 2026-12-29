import { createClient } from "@supabase/supabase-js";
import offer from "../../../payments.json";
import type { OpenConfiguration } from "../../../packages/config/src";
import { accountService } from "./modules/account/application/service";
import { profileRepository } from "./modules/account/infrastructure/supabase";
import { conversationService } from "./modules/conversation/application/service";
import { practiceStore } from "./modules/conversation/infrastructure/supabase";
import { filesService } from "./modules/files/application/service";
import { fileStore } from "./modules/files/infrastructure/supabase";
import { paymentsService } from "./modules/payments/application/service";
import { paymentKeys } from "./modules/payments/infrastructure/keys";
import { stripeClient } from "./modules/payments/infrastructure/stripe";
import { membershipStore } from "./modules/payments/infrastructure/supabase";
import { join, peopleService } from "./modules/people/application/service";
import { accounts } from "./modules/people/infrastructure/accounts";
import { peopleStore } from "./modules/people/infrastructure/supabase";
export const joinByLink = (env: unknown, person: Parameters<typeof join>[1]) =>
  join(accounts(env), person);
export async function services(config: OpenConfiguration, token: string) {
  const client = createClient(
    config.SUPABASE_URL,
    config.SUPABASE_PUBLISHABLE_KEY,
    {
      global: {
        headers: { Authorization: "Bearer " + token },
        fetch: (input, init) =>
          fetch(input, { ...init, signal: AbortSignal.timeout(8000) }),
      },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  const { data, error } = await client.auth.getUser(token);
  if (
    error &&
    ((error.status ?? 0) >= 500 || error.name === "AuthRetryableFetchError")
  )
    throw new Error("DEPENDENCY_UNAVAILABLE");
  if (error || !data.user) throw new Error("UNAUTHENTICATED");
  return {
    member: { id: data.user.id, email: data.user.email ?? "" },
    account: accountService(profileRepository(client, data.user.id)),
    files: filesService(fileStore(client, data.user.id)),
    people: peopleService(peopleStore(client), {
      id: data.user.id,
      email: data.user.email ?? "",
    }),
    conversation: conversationService(practiceStore(client)),
  };
}
export type Services = Awaited<ReturnType<typeof services>>;

const minute = 60_000;
// Nothing until payments are on.
export function payments(env: unknown, config: OpenConfiguration) {
  const keys = paymentKeys(env, config);
  if (!keys) return null;
  return {
    messageSecret: keys.messages,
    ...paymentsService(
      membershipStore(config.SUPABASE_URL, keys.database),
      stripeClient(keys.stripe, offer, config.SUPABASE_URL),
      {
        stopping: offer.stopping,
        // On practice, a change hears nothing from Stripe, so it asks more often.
        askAgainAfter: config.APP_ENV === "live" ? 60 * minute : minute,
      },
    ),
  };
}
// Removing someone stops their payments first. If Stripe can't, they stay, and the owner is told.
export function accountsToRemove(env: unknown, config: OpenConfiguration) {
  const people = accounts(env);
  return {
    ...people,
    async remove(userId: string) {
      await payments(env, config)
        ?.leave(userId)
        .catch(() => {
          throw new Error("STILL_PAYING");
        });
      return people.remove(userId);
    },
  };
}
