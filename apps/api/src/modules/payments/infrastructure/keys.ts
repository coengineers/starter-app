import {
  appKey,
  type OpenConfiguration,
} from "../../../../../../packages/config/src";

// Payments are off, and this gives nothing, until this build was given both keys. The build refuses
// the wrong kind of Stripe key. This refuses it again: a test key never runs live, nor the reverse.
export function paymentKeys(env: unknown, config: OpenConfiguration) {
  const stripe = appKey(env, "STRIPE_SECRET_KEY");
  const database = appKey(env, "SUPABASE_SECRET_KEY");
  const kind = config.APP_ENV === "live" ? /^[sr]k_live_/ : /^[sr]k_test_/;
  if (!stripe || !database || !kind.test(stripe)) return null;
  // Only the main address has the last one. Stripe sends its messages there.
  return { stripe, database, messages: appKey(env, "STRIPE_WEBHOOK_SECRET") };
}
