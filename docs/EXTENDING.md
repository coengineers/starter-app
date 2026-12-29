# Add a part to the app

Start with `docs/prd.md`: who needs what, which records belong to them, and what done looks like.

1. Start the week's branch. Write one example of it working, in everyday words.
2. Put pure rules in `apps/api/src/modules/<name>/domain`. No network, React or database imports.
3. Put the use case and its storage/integration interfaces in `application`.
4. Implement those interfaces in `infrastructure`. Wire them in the composition root.
5. Add Zod request and response schemas to contracts. Derive the actor from verified authentication; never trust a submitted owner ID.
6. Add thin transport handlers and a browser feature. The web may import an erased tRPC router type, never server code.
7. Add a migration if the data changes. Include least-privilege grants, RLS and two-user denial tests.
8. Verify the rule, boundary, full journey and failure path. Give the learner the change's address to try.

## Taking payments

- They turn on when the app's rows hold both keys: `STRIPE_TEST_KEY` and `PRACTICE_SECRET_KEY`. On live they are `STRIPE_LIVE_KEY` and `LIVE_SECRET_KEY`. Each app needs its own address in `online.json` first, because that is where Stripe sends its messages.
- `payments.json` holds the price. `amount` is in pence, so £8 is 800. The build says it in words, asks if you meant it under £5, and stops under £1. `interval` is `month`, `year`, or `null` for paying once. `stopping` is `at the end` or `straight away`. There is no price to make in Stripe.
- What people see before they pay is in `brand.ts`: `membersInside` and the lines beside it.
- A change hears nothing from Stripe, so it asks Stripe itself and can be a minute behind.
- Test cards only on practice.

## Put something behind the price

The paid part's own words go in `apps/api/src/members-only.ts`, never in `apps/web`: anyone can read those. Anything that needs its own address starts with `/api/members`, so add it to `paidRoutes` in `modules/payments/transport/routes.ts`, under the lock.

If practices are part of what people pay for, leave their addresses where they are. In `transport/conversation.ts`, lock only `/reply`, `/call` and `/finish`, by asking `payments()` in `composition.ts`. The safety stop runs before that, so it answers everyone, paid or not. The owner still needs the count.

A table of paid records needs the lock in its own policy, because members can also ask the database directly:

```sql
create policy members_read on public.weekly_posts for select to authenticated
using ((select public.is_member()));
```

To close a table that members can already open, add a rule beside its old ones, and leave those alone:

```sql
create policy members_only on public.notes as restrictive for select to authenticated
using ((select public.is_member()));
```

`is_member()` checks the door too, so a paid rule needs nothing more for that.

Paid files work the same way. Make a private file store, and use `bucket_id = 'weekly-files' and (select public.is_member())`. The two-member test in `tests/database/payments.test.ts` shows both sides: a member reads it, and member B gets nothing.

![Allowed dependencies](architecture/dependency-boundaries.svg)

Shared code is intentionally small. Do not introduce a utils folder as a substitute for ownership. Browser work belongs in `apps/web/src/features/<capability>`, with only application chrome and semantic primitives in `ui`.

A replacement Supabase adapter must implement the same application port and pass the same ownership tests. Keep retries bounded and only retry safe reads automatically. Profile upsert is idempotent per authenticated actor. File upload refuses duplicate names; it never silently overwrites. A membership is never edited: it is read from Stripe again.

No queue is necessary for the baseline. When the first use case needs durable work, define its job port in that module; do not rely on request-lifetime background execution for critical work.
