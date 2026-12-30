import { z } from "zod";
const publicConfig = z.object({
  stage: z.enum(["local", "setup", "practice", "staging", "live"]),
  change: z.string().nullable(),
  url: z.string().url().nullable(),
  publishableKey: z.string().min(20).nullable(),
  signUp: z.boolean(),
  payments: z.boolean(),
  // The practice conversation, the count of practices, and talking out loud.
  conversation: z.boolean(),
  count: z.boolean(),
  voice: z.boolean(),
  // A coach for work, not an Everyday app. Only then does the stop screen name HR and Acas.
  atWork: z.boolean(),
  missing: z.array(z.string()),
});
const response = await fetch("/api/config");
if (!response.ok)
  throw new Error("The app cannot connect. Please refresh in a moment.");
export const config = publicConfig.parse(await response.json());
// Practice and staging share the invented members, so nobody joins or changes a password there.
export const invitedOnly =
  config.stage === "practice" || config.stage === "staging";
