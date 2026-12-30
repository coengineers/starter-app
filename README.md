# Your app

This is the app you build on from Week 14. It has sign-in, a home page, an account page and private files. It runs online, so there is nothing to install.

Your prompt for each day or week takes you through the set-up and what comes after it.

## See a change

Your assistant gives you an address in the chat. Open it on your phone. The line at the top says it is a change, not your main address.

Sign in as `member-a@example.test` with the practice password you chose in Cloudflare. `member-b@example.test` has the same password, so you can check that one member can't see another's records.

## Approve it

Open the pull request on GitHub. Press **Merge pull request**, then **Confirm merge**. Your main address changes a few minutes later.

## Undo it

Open the merged pull request. Press **Revert**, then merge the new one it makes.

## Your keys

Keys go in Cloudflare and nowhere else. Never paste one into a chat.

1. Open your app's **Settings** and find **Builds**. It has two tabs, **Production** and **Previews Base**.
2. In **Production**, find **Variables and secrets** and press **Add**. Choose **Secret**, paste the name and the value, and save.
3. Do the same in **Previews Base**. Each tab keeps its own list, so every row goes in both.

**Runtime variables and secrets** is a different list. Your app can't use anything you put there.

If you see **Branch control** instead of two tabs, put each row in **Build variables and secrets**, once.

| Row                        | Where you get it                                                    |
| -------------------------- | ------------------------------------------------------------------- |
| `PRACTICE_DATABASE_URL`    | Supabase, **Connect**, **Session pooler**, with your password in it |
| `PRACTICE_PUBLISHABLE_KEY` | Supabase, **API Keys**                                              |
| `PRACTICE_PASSWORD`        | You make it up. 12 characters or more                               |
| `PRACTICE_SECRET_KEY`      | Supabase, **API Keys**. From Week 17                                |
| `STRIPE_TEST_KEY`          | Stripe, in test mode, **API keys**. From Week 17                    |

After a change to a row, press **Deployments**, then **View build history**. Press the three dots beside the top build, then **Retry build**.

A change that is already open keeps the rows it started with, and **Retry build** won't give it a new one. Ask your assistant to put it on a new branch.

## Your live app

From Week 21 you have a second app in Cloudflare, with `-live` on the end of its name. Real people use that one. It has its own Supabase project, its own rows and its own records. Your practice app stays, so you can try each change there first.

To go back a version, open the live app in Cloudflare, then **Deployments**. Press the three dots beside the version before, then **Rollback**. The app goes back. What people saved stays.

## If something is wrong

| What you see                                | What to do                                                                        |
| ------------------------------------------- | --------------------------------------------------------------------------------- |
| The app names some settings                 | Add those rows, then press **Retry build**. For a change, start a new branch      |
| Your practice database may be asleep        | Open Supabase, choose your project and press **Resume project**. Wait two minutes |
| A build failed                              | Your main address has not changed. Tell your assistant                            |
| Your practice records were made fresh       | A change was undone, so practice started again. Sign in as before                 |
| Your assistant says it couldn't finish this | Paste the line about what went wrong to your assistant and ask what to try next   |

For whoever works on the code: [AGENTS.md](AGENTS.md) and the [documentation](docs/README.md).
