import { z } from "zod";
export const profileInput = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(1, "Enter your name.")
      .max(80, "Use 80 characters or fewer."),
  })
  .strict();
export const profileOutput = z.object({
  id: z.string().uuid(),
  displayName: z.string().max(80),
});
export const fileName = z
  .string()
  .min(1)
  .max(160)
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._ -]*$/,
    "Use letters, numbers, spaces, dots or dashes.",
  );
export const fileOutput = z.object({
  name: fileName,
  size: z.number().nonnegative(),
  createdAt: z.string(),
});
const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const inviteInput = z.object({ email }).strict();
export const joinInput = z
  .object({
    link: z.string().regex(/^[\w-]{43}$/),
    email,
    password: z.string().min(12).max(72),
  })
  .strict();
export const doorInput = z.object({ open: z.boolean() }).strict();
export const personId = z.uuid();
// What is still there after someone was removed.
export const removedOutput = z.object({
  left: z.enum(["records", "account"]).nullable(),
});
export const peopleOutput = z.array(
  z.object({
    id: personId,
    email: z.string(),
    status: z.enum(["invited", "ended", "in"]),
  }),
);
// Who is signed in, and whether this app is open to them. "door" is null where there isn't one.
export const meOutput = z.object({
  owner: z.boolean(),
  closed: z.boolean(),
  door: z.boolean().nullable(),
});
export type Me = z.infer<typeof meOutput>;
export type Profile = z.infer<typeof profileOutput>;
export type PrivateFile = z.infer<typeof fileOutput>;
export const mimeTypes = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "text/plain",
];
export const maxFileBytes = 2 * 1024 * 1024;

// The practice conversation. The server holds these limits, and the page shows them.
export const conversationLimits = { turns: 30, letters: 600, callSeconds: 300 };
export const enoughToday =
  "That’s enough practice for today. Come back tomorrow.";
export const triedEnough =
  "That line has been tried three times. Say it another way, or press End conversation.";
const madeUpId = z.string().regex(/^[a-z0-9-]{1,40}$/);
// conversation/people.json. "shown" puts the conversation in the app. "counted" turns on the count.
export const peopleFile = z.object({
  shown: z.boolean(),
  counted: z.boolean(),
  people: z
    .array(
      z.object({
        id: madeUpId,
        name: z.string().trim().min(1).max(40),
        role: z.string().trim().min(1).max(120),
        // What has happened, in up to three short lines.
        happened: z.array(z.string().trim().min(1).max(160)).max(3).default([]),
        brief: z.string().trim().min(1).max(1500),
        // The id of an ElevenLabs voice, for talking out loud.
        voice: z.string().optional(),
      }),
    )
    .min(1)
    .max(6)
    .refine(
      (people) => new Set(people.map(({ id }) => id)).size === people.length,
      "Two people have the same id.",
    ),
});
// What the page is told about them. Never the brief: it says what they are holding back.
export const madeUpPeople = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    role: z.string(),
    happened: z.array(z.string()),
  }),
);
export type MadeUpPerson = z.infer<typeof madeUpPeople>[number];
export const turn = z.object({
  who: z.enum(["me", "them"]),
  text: z.string().trim().min(1).max(conversationLimits.letters),
});
export type Turn = z.infer<typeof turn>;
export const replyInput = z.object({
  // Made by the page for each practice, so a line that is tried again is counted once.
  practiceId: z.uuid(),
  personId: madeUpId,
  turns: z
    .array(turn)
    .min(1)
    .max(conversationLimits.turns)
    .refine((turns) => turns.at(-1)?.who === "me"),
});
export const replyOutput = z.union([
  // `work` when it was a real problem at work, so the stop screen puts HR and Acas first.
  z.object({ stop: z.literal(true), work: z.literal(true).optional() }),
  z.object({ text: z.string().min(1) }),
]);
export const callInput = z.object({
  personId: madeUpId,
  agreed: z.literal(true),
});
export const callOutput = z.object({
  signedUrl: z.string().startsWith("wss://"),
  maxSeconds: z.number().positive(),
});
// One finished practice. Nothing in it says what was said.
const how = z.enum(["typed", "spoken"]);
export const finishInput = z.strictObject({
  personId: madeUpId,
  how,
  minutes: z.number().int().min(1).max(240),
});
export type FinishedPractice = z.infer<typeof finishInput>;
export const practiceRow = z.object({
  member_code: z.string(),
  practised_on: z.string(),
  person: z.string(),
  how,
  minutes: z.number(),
});
export type PracticeRow = z.infer<typeof practiceRow>;

// Money. The price in payments.json is the one that is charged.
export const price = z.object({
  amount: z.number().int().positive(),
  currency: z.string(),
  interval: z.string().nullable(),
});
export type Price = z.infer<typeof price>;
export const membershipOutput = z.object({
  status: z.enum(["active", "ended"]),
  // Empty when they paid once: there is no end.
  periodEnd: z.string().nullable(),
  stops: z.boolean(),
  price: price.nullable(),
  overdue: z.boolean(),
});
export type Membership = z.infer<typeof membershipOutput>;
// "£8 a month", or "£8" for paying once.
export function priceLabel({ amount, currency, interval }: Price) {
  const money = new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    minimumFractionDigits: amount % 100 ? 2 : 0,
  }).format(amount / 100);
  return interval ? `${money} a ${interval}` : money;
}
