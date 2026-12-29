# Capability and exclusion contract

| Capability                         | Why it belongs                                                         | Replacement boundary                           |
| ---------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------- |
| Identity and session recovery      | Every private app needs verified users                                 | Supabase Auth adapter; browser identity client |
| Minimal profile                    | Demonstrates an actor-owned persistence path without a business domain | Account application port                       |
| Private files                      | Demonstrates owned storage and bounded uploads                         | File-store application port                    |
| Typed config and contracts         | Prevents invalid input crossing trust boundaries                       | Zod boundary schemas                           |
| Errors, request IDs and readiness  | Makes failure diagnosable without exposing private values              | HTTP middleware and provider adapter           |
| Accessible shell and feedback      | Gives learners usable pages from the start                             | UI primitives, tokens and feature screens      |
| The door and people                | Lets a coach's live app open to people they choose, by a link          | People application ports                       |
| Payments and a paid part           | Lets members pay on Stripe's page. Off until both keys are there       | `Stripe` and `MembershipStore` ports           |
| The practice conversation          | A coach's app needs one, and its safety stop. Hidden until Week 15     | Conversation application ports                 |
| Authenticated system MCP           | Establishes a safe Claude integration seam                             | MCP transport; no product tools                |
| Migrations, tests and online build | Makes a change repeatable and reviewable                               | `scripts/online/` and the checks on GitHub     |

No business-specific pages, recipes, videos, teams, fabricated contacts or learner-specific schema. Course content stays in the course platform. This application has no runtime dependency on it.

Files are private, restricted to approved formats, limited to 2 MB and downloaded as attachments. The current list shows up to 100 files. The browser never submits an owner ID for profile or file operations.

Not built in: limits and alerts on use, an audit log and backups. Supabase's free plan has no backups. If you ever put an older copy of the live database back, anyone who joined after it was made loses their account, and the app cancels their subscription the next time Stripe sends a message about it.
