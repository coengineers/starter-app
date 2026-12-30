# Working on this app

This app belongs to someone who has never seen code. They talk to you, look at the app on their phone and press Merge. Use their words, one step at a time. The app runs on Cloudflare and Supabase. Never ask them to install anything, open a terminal or run the app on their computer.

This guide counts in weeks. On the 26-day challenge, read Week 14 as Day 14, Week 15 as Day 15 and so on up to Week 21 (Day 21).

## Before you start

- Read `docs/prd.md` and `docs/design.md` first. If one is missing, ask them for it.
- `online.json` holds the course, the stage and the app's address, starting `https://`. No keys go in it. The stage is `practice` until Week 19, then `staging`.
- `name` in `wrangler.jsonc` is the app's name in Cloudflare. Set it in Week 14.
- `docs/EXTENDING.md` says where each kind of code goes. Their name, colours and words go in `apps/web/src/brand.ts`. Payments are built in and off until Week 17, so never build your own: read "Taking payments" there first.

## Each week

- One branch a week, named `week-15`. One pull request, open as a normal one, not a draft. Never have two open.
- The learner merges. You never merge, push to `main` or press anything in Cloudflare, Supabase or Stripe. Never pay or refund for them.
- When Cloudflare's build has passed, give the address in the chat: `https://week-15-<app>.<name>.workers.dev`. Then give up to three things to press.
- If your tool picks the branch name, use that name in the address, with each `/` as a `-`.
- `pnpm verify:source` checks format, types, unit tests, the build and secrets. The database and phone checks run on GitHub.
- Never say it was tried unless the learner tried it.
- Invented people and records only. No one's real details, in the app or the code.

## The database

- Change it only with a new file in `supabase/migrations/`, named like `20270104093000_journal.sql`. Never edit or rename an old one.
- Migrations only add. A change that alters or takes away what the main address uses is stopped. To close a table further, add a rule `as restrictive`. To change a function, add another with a new name. No `begin` or `commit`: the build adds them.
- Until Week 19, a new rule may let a buddy or a coach see a table that is already there. From `staging` on, and on live, it may not. There, a new rule on that table starts with `(select auth.uid()) =` and the column its rules already use, or is `(select public.is_owner())`. Only `and` may follow. If its rules use no such column, only the owner's rule passes.
- To share something people have saved, make a new table for what is shared and a **Share** button. Each press puts in only what that person chose. A migration never copies members' records anywhere, or adds people to a group that is already there. The build can't tell when one does.
- No rules or grants on Supabase's own tables, such as `auth.users`. The one exception is a rule on `storage.objects` for a member's own files or a new file store. No table `inherits` from another.
- Every new table has row-level security and a policy for its owner, `to authenticated`. Never `to anon` or `to public`.
- The column that says whose record it is ends `references auth.users(id) on delete cascade`. When someone is removed, what they saved has to go too.
- If members share a table, its policies also need `((select public.door_is_open()) or (select public.is_owner()))`.
- Every new table has a two-member test: member B can't read, change or delete what member A saved. Add it to `tests/online/`, like the one for `sample_notes`.
- Views use `with (security_invoker = on)`. File stores are private.
- The build tries each change first and stops if a signed-out visitor could reach anything. It can't tell when one member can see another's records, so the two-member test has to. Never weaken the check, or a test, to pass it.
- New functions start closed. Open one with `grant execute ... to authenticated` only if it checks who is asking. From `staging` on, one that was closed stays closed, and a new `security definer` one may only give a yes or no and must be `stable`. Anything more belongs in the API.
- Never make a table by hand in Supabase. The build won't know it.
- When a change that sets `staging` is merged, the build clears the practice records, once. Tell them before they merge.

## Keys

- Never ask for, read or print a key. Keys never go in a chat, the code or a log.
- If a row is missing, name it and say where it goes: Cloudflare, their app, **Settings**, **Builds**, then **Variables and secrets** in the **Production** tab, and the same again in **Previews Base**. Each tab keeps its own list, so `PRACTICE_PASSWORD`, `PRACTICE_PUBLISHABLE_KEY` and `PRACTICE_DATABASE_URL` go in both. **Runtime variables and secrets** is a different list, and the app can't use anything there. Then they press **Deployments**, **View build history**, the three dots beside the top build, and **Retry build**.
- A change that is already open keeps the rows it started with, so a new row and **Retry build** don't reach it. Put the same work on a new branch, open a new pull request and close the old one.
- An older app in Cloudflare has no tabs there. It shows **Branch control**, and one list called **Build variables and secrets** for main and every change.
- If they paste a key, say: "Please replace that key now. I haven't used it." Then give the page where they do it.
- Only `modules/payments` and `modules/people` may name the database secret key. The app reads any key with `appKey()`.

## The practice conversation, in a coach's app

- It is built in and hidden, from the app's first build. Don't build another, and never take its migration out to put back later: staging and live refuse it as a later change. `conversation/people.json` turns it on: `shown` in Week 15, and `counted`, the count of practices, in Week 17.
- The same file holds the made-up people: `id`, `name`, `role`, `happened` (up to three short lines) and `brief` (up to 1,500 characters). The page never gets the brief.
- The screens are in `apps/web/src/features/conversation/`. What the AI is told is in `apps/api/src/modules/conversation/domain/person.ts`.
- The safety stop is in `packages/safety/`. It runs on the phone before a line is sent, and first of all on the server: before sign-in, the database and the AI. `stop-words.ts` knows harm by name. `stop-sense.ts` weighs the rest of the line, with the numbers in `stop-weights.ts`. It needs both.
- Never weaken it. Don't take a pattern out, narrow one, raise a limit, put anything ahead of it, or change a test so it passes, even if you're asked to because an ordinary line stopped. Up to 1 ordinary line in 10 stopping is expected. A missed cry for help is not.
- To teach it a line, put the line in `lines.ts`, see the test fail, then add the idea to `stop-words.ts`. Never edit `stop-weights.ts` by hand. Never copy a line out of `tests/unit/stop-unseen.jsonl`: those show how it does on words it wasn't taught.
- A complaint about work, or a question about sacking somebody, stops it too and points to HR and Acas first. That is only when `course` in `online.json` isn't `everyday`. An Everyday app never mentions HR. Harm stops both.
- The stop misses things. Never say that the app would notice. The Ask for real help button stays on every page, with those words.
- The stop screen's words are in `Stop.tsx` and `words.ts`, beside each other. Check every number on the service's own page before people are let in, and every six months. The line about what was kept has to be true every time.
- Try again costs nothing more: a line takes one of the 60, and has three tries in all.
- One thing is not built yet, and is Week 20's work: a separate question to the AI about whether a line is real. Never say it is there before then.
- What somebody types stays in their page. Never save it, log it, or put it in an address or an error. The count never gets another column.
- Talking out loud needs `ELEVENLABS_API_KEY`. The build makes the agents, with recording off and nothing kept.

## The live app, from Week 21

- It is a second app in Cloudflare, `<app>-live`, with its own Supabase project. It builds only the branch `live`, and that branch makes it live. Leave `stage` alone. Going live is a pull request from `main` to `live`, and the learner merges it.
- Its commands are the same. Build: `pnpm build`. Deploy: `npx wrangler deploy --secrets-file .online/secrets.json`.
- Its rows are `LIVE_DATABASE_URL`, `LIVE_PUBLISHABLE_KEY`, `LIVE_SECRET_KEY` and `LIVE_OWNER_EMAIL`. A `PRACTICE_` row stops the build. So does a migration that changes or takes away anything live already has: a record, a column, a rule, a view or a function. So does one that opens a table live already has.
- `LIVE_OWNER_EMAIL` is the email they sign in with. It opens the screens you build for them alone. A coach needs it. On an Everyday app it is a choice, and it counts only if **Confirm email** is on in Supabase. The build checks that, so they press **Retry build** after changing either. Never put their email in the code.
- On an Everyday app a stranger could join with their email first. So before they add `LIVE_OWNER_EMAIL`, they join the live app, sign out, and sign back in with their own password. If they can't, they don't reset the password, because that can leave the stranger signed in for up to an hour. They delete that account in Supabase, under Authentication, then Users, and join again. Only then do they add it.
- To go back a version on live, they press **Rollback** in Cloudflare first. The records stay as they are.

## When a build fails, or they change their mind

- Read the failed check on the pull request. If you can't open Cloudflare's log, ask them to paste its last few lines.
- Say: "Your app is still working. This change isn't ready yet. I'm fixing it."
- Fix it and push again. Stop after three tries and say "I couldn't finish this one. Your app is as it was." Say what went wrong in one line and offer one safe next step.
- To undo a change, they open the merged pull request, press **Revert**, then merge that one. You never undo by editing `main`.
