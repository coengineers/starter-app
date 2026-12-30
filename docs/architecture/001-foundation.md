# How it is built, and why

Decided 20 September 2026. Changed 27 December 2026, when building moved online.

## What it is

Every learner has their own private copy, with their own Cloudflare and Supabase accounts. It starts with sign-in, a profile, private files and clear navigation. It holds no customers or course content, taking payments is switched off, and it runs without anything from CoEngineers.

## The parts

React and Vite in the browser. Hono and tRPC in one Cloudflare Worker, which also serves the pages. Supabase for sign-in, Postgres and files. Zod checks what crosses each edge.

One address serves the pages and the API, so there are no cross-site rules to set. The API reads the database as the signed-in member, so row-level security decides what comes back. No key that skips those rules is in the app, except inside `modules/payments` and `modules/people`.

Each module has four layers. The domain knows only its own rules. The application owns the ports. Infrastructure implements them. Transport checks and maps. `composition.ts` joins them up. `scripts/boundaries.mjs` checks this on every change. It uses the TypeScript compiler, so TypeScript stays on 5.9.3 until that check is moved.

## How a change goes online

Cloudflare builds every branch. `scripts/online/prepare.mjs` runs first:

1. It reads the rows. If one is missing, the app goes online as a page that names it.
2. It checks who can join.
3. It runs every waiting migration in one transaction, looks for anything a stranger could reach, and undoes it all.
4. If nothing was open, it applies the migrations for real and makes the practice members.
5. It writes this build's settings. The database address and the practice password stay in the build.

Main and every change share one practice database, so only one change is open at a time. A change may add to what main put there, but not alter it or take it away. `practice_build.parts` is the list. Practice is made fresh when a merged change is undone, when a dropped one is in the way, and once when the main address becomes staging.

Making it fresh clears only what this app's migrations made and the practice people, by name. If the build finds anything else, it stops and clears nothing. The clearing, the migrations and the practice people go in together, so if any of them fails, practice stays as it was. Someone who typed an email into the sign-up and never confirmed it stops only the clearing that makes practice into staging. The `practice_build` schema is its record.

## The live app

It is a second Worker with its own Supabase project, and it builds only the branch `live`. `scripts/online/live.mjs` holds its rules:

- It is never cleared or made fresh. If the code lacks a migration that live already has, the build stops.
- Each change is tried first. If a table, a column, a saved record, a limit, a rule, a view, a function, a trigger or something members may do would change or go, the build stops. It compares every record, and what every part says, before and after. So how the change is written makes no difference.
- A change that only adds may still open an old table. The next part says what is stopped.
- The tables a change touches are copied to the `live_copies` schema first. Members can't reach it. The next such change replaces the copies. Removing someone empties the copies.

A coach's live app has sign-ups off and a door that starts shut. `app_owner` holds one email, from `LIVE_OWNER_EMAIL`. While the door is shut, the API answers nobody else, except that a member can still see their own membership and stop it. Someone with an account can still ask Supabase directly, so the policies on a table that members share check the door as well. The owner makes a link for one email. It works once, for seven days, and only its hash is kept. Opening it makes the account, with the database secret key. A new link for someone who is already in sets a new password. Removing someone stops their payments, shuts them out, then deletes their files and their account, which takes their records with it. If Stripe doesn't answer, nothing is removed and the owner is told. If a table keeps their records, the owner is told. An account that was there before its link is left alone, and the owner is told that too.

Someone who was removed can hold their old pass for up to an hour. The app refuses it. So do files, and tables that check the door. Until it runs out they can still ask Supabase directly for records of their own that a table has kept. They can reach nobody else's.

An Everyday live app has no door, because anyone may join it. Its owner is `LIVE_OWNER_EMAIL`, if that was set, and Supabase made people confirm their email, at the last build. Otherwise it has none. Whoever holds the account with that email runs the app, so the learner joins with it first.

## Opening what is already there

The rule protects real people's records, and practice holds only invented ones. `scripts/online/reach.mjs` holds it.

- **At every stage** the build stops a rule or a grant on Supabase's own tables, a new parent table over an old one, and anything for a signed-out visitor. A file rule may open only a member's own files or a new file store.
- **On practice** a change may open an old table to a buddy, a coach or a friend. The two-member tests keep members apart.
- **From staging on, and on live,** a new rule on an old table may name only the owner, or the person column that its rules already use. `and` may follow, because that only narrows it. What was closed to members stays closed, and a new `security definer` function may only say yes or no.
- **The first live build** has nothing old in it, so all that practice allowed goes in. A build counts as the first until one has finished, so if it stops part way, **Retry build** carries on by the same rule. `live_build.finished` is the mark. From then on, or if a person's record or file is in there sooner, live is never treated as empty. Practice works the same way, and its mark is the list in `practice_build.parts`.

The build can't tell when a change copies old records into a new table that members share, or adds people to a group that an old rule goes by. `AGENTS.md` says never to copy. The learner owns the app, so this is not there to stop someone who is set on it.

Two more things to know:

- The build reads the stage from the change's own `online.json`. A Week 18 change that is still open when staging is merged is judged as practice until it is brought up to date with main.
- If a change is merged although its own build failed, main's build on staging doesn't notice that it altered an old rule. Live does.

## Payments

A member pays on Stripe's own page, so no card number reaches this app. `modules/payments` holds the rules:

- The server sets the price, the member and the way back. The page sends nothing.
- A membership changes in one way only. The server asks Stripe how that member's payments stand now, and writes that down. So a message that is late, repeated or out of order can't open or close anything wrongly. A message counts only if Stripe signed it in the last five minutes.
- An answer that says closed is checked with Stripe before anyone is refused. One that says open is checked again after an hour on live, and after a minute elsewhere. While Stripe is down, an open membership stands until what was paid for runs out.
- A failed renewal closes the paid part at once. Paying again opens Stripe's own page for that bill, so they keep the subscription and the price they joined at. If paying that bill wouldn't open it again, the old subscription is cancelled and a new one offered.
- Giving back the last payment in full closes it and cancels the subscription, so no later payment is taken. A part refund closes nothing.
- Cancelling a subscription cancels its unpaid bills first, so nobody can pay one for nothing.
- Removing someone closes Stripe's pages and cancels their subscription first. If they pay in that moment, Stripe's message about it cancels the new one. Each customer in Stripe is marked with the app that added them, so one that another app added is left alone.
- A test key never runs on live, nor a live key anywhere else. The build refuses it, and so does the app.

The build checks the price, and what the Stripe key may do, before it opens the database. Then it asks Stripe to send its messages to the main address. Without an address of its own, an app takes no payments. Stripe shows the secret that signs them once, so the build keeps it in its own schema, which members can't reach. The practice app keeps its messages after `address` becomes the live one.

Not handled: a payment that someone disputes with their bank, an account deleted by hand in Supabase, and someone removed after the Stripe key was taken out. For each, cancel the subscription in Stripe. The app never gives money back, so a payment that lands as someone is removed is yours to refund there.

## The practice conversation

It is hidden until `conversation/people.json` says so. The answers come from Cloudflare's own AI, so there is no key to look after. Talking out loud goes from the phone to ElevenLabs, by a link the server asks for.

What somebody types is only ever in their page. The server reads it, answers and forgets it. The database holds a code for each person, how many answers they have had today, and one row for each finished practice: code, date, who, typed or spoken, minutes. It also holds a mark for each line, so a line that is tried again isn't counted twice. The mark is made with a random number that only the page holds, so nobody can work back to the words. Marks from before yesterday go when the person next sends a line.

Its tables and four functions are in the starter from the first build, even while it is hidden. Staging and live refuse them as a later change, because the functions do more than say yes or no. An app copied before they were there has to take them in while it is still at practice, before Week 19.

The safety stop reads each line three ways:

1. The phone checks a line before it is sent. A list knows harm by name, and a table of numbers weighs the rest of the line with the two before it. This works with no signal and uses no AI.
2. The server looks again, ahead of sign-in, the sixty a day and the door.
3. The AI is told to drop the part and point to Samaritans if somebody sounds in danger. If it does, its answer isn't shown and the practice ends.

A real problem at work stops it too, and puts HR and Acas first. An Everyday app leaves that out.

It misses things. On 380 invented lines from two writers who hadn't seen the rules, it missed 5. The version before it missed 269. It also stops some ordinary lines: 10 of 92, where the old one stopped none. That is why Ask for real help is on every page.

Talking out loud is different. ElevenLabs hears the words first, and the phone checks each line as it comes back. The stop screen replaces the whole app, so nothing of the practice is left behind it.

## Limits

Files are up to 2 MB, and lists show 100. A practice is up to 30 turns of 600 letters, and each person has 60 answers a day. A line takes one, however often it is tried, up to three tries. Free Workers have 10 ms of CPU a request. A free Supabase project sleeps after a quiet week and has no backups.
