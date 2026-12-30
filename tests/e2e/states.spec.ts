import { test, expect } from "@playwright/test";
import { as, fitsAPhone, signIn } from "./phone";

// Each state a learner can meet, on the phones they are most likely to hold.
const words = {
  setup: "Add these settings in Cloudflare, then press Retry build.",
  setupChange:
    "Add these settings in Cloudflare, under Previews Base, then start a new branch.",
  asleep:
    "Open Supabase, choose your project and press Resume project. Wait two minutes.",
  practice: "Practice copy. Invented people only.",
  change: "Week 15 change. Not on your main address yet.",
  staging: "Private test copy. Invented people only.",
  signIn: "Use member-a@example.test and your practice password.",
  wrong:
    "That didn't match. Use the practice password you chose in Cloudflare.",
  notGiven: "That didn't match. Check the email and password you were given.",
  ended: "Your session has ended. Please sign in again.",
  shut: "Ask the person who runs it.",
};
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "mobile", "These are phone checks.");
});

test("waiting for its settings", async ({ page }) => {
  const waiting = {
    stage: "setup",
    url: null,
    publishableKey: null,
    missing: [
      "PRACTICE_DATABASE_URL",
      "PRACTICE_PUBLISHABLE_KEY",
      "PRACTICE_PASSWORD",
    ],
  };
  await as(page, { ...waiting, change: "week-15" });
  await page.goto("/");
  await expect(page.getByText(words.setupChange)).toBeVisible();
  await as(page, waiting);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Your app is online." }),
  ).toBeVisible();
  await expect(page.getByText(words.setup)).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveText([
    "PRACTICE_DATABASE_URL",
    "PRACTICE_PUBLISHABLE_KEY",
    "PRACTICE_PASSWORD",
  ]);
  await fitsAPhone(page);
});

test("practice: sign in, a wrong password, and the app itself", async ({
  page,
}) => {
  // Week 15 turns the conversation on, and then help is one press away before anyone signs in.
  await as(page, { stage: "practice", conversation: true });
  await page.goto("/");
  await expect(page.getByRole("button")).toHaveText([
    "Ask for real help",
    "Sign in",
  ]);
  await fitsAPhone(page);
  await page.unroute("**/api/config");
  await as(page, { stage: "practice", conversation: false });
  await page.goto("/");
  await expect(page.getByText(words.practice)).toBeVisible();
  await expect(page.getByText(words.signIn)).toBeVisible();
  await expect(page.getByRole("button")).toHaveText(["Sign in"]);
  await fitsAPhone(page);
  await signIn(page, "not-the-practice-password");
  await expect(page.getByRole("alert")).toHaveText(words.wrong);
  await fitsAPhone(page);
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  for (const path of ["/", "/files", "/account", "/guide"]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(page.getByText(words.practice)).toBeVisible();
    await expect(page.getByLabel("New password")).toHaveCount(0);
    await fitsAPhone(page);
  }
});

test("a change, and staging, say what they are", async ({ page }) => {
  await as(page, { stage: "practice", change: "week-15" });
  await page.goto("/");
  await expect(page.getByText(words.change)).toBeVisible();
  await fitsAPhone(page);
  await page.unroute("**/api/config");
  await as(page, { stage: "staging" });
  await page.goto("/");
  await expect(page.getByText(words.staging)).toBeVisible();
  await expect(page.getByText(words.signIn)).toHaveCount(0);
  await signIn(page, "not-the-practice-password");
  await expect(page.getByRole("alert")).toHaveText(words.notGiven);
  await fitsAPhone(page);
});

test("a sleeping database, then Try again", async ({ page }) => {
  await as(page, { stage: "practice" });
  await page.route("**/api/ready", (route) =>
    route.fulfill({ status: 503, json: { status: "asleep" } }),
  );
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name: "Your practice database may be asleep.",
    }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(words.asleep);
  await fitsAPhone(page);
  await page.unroute("**/api/ready");
  await page.getByRole("button", { name: "Try again" }).click();
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("a session that ended says so, and pressing Sign out does not", async ({
  page,
}) => {
  await as(page, { stage: "practice" });
  await page.goto("/");
  await signIn(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText(words.signIn)).toBeVisible();
  await expect(page.getByText(words.ended)).toHaveCount(0);
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.route("**/api/trpc/**", (route) =>
    route.fulfill({ status: 401, json: { error: words.ended } }),
  );
  await page.goto("/account");
  await expect(page.getByText(words.ended)).toBeVisible();
  await fitsAPhone(page);
});

test("behind a shut door, a paying member can still stop their membership", async ({
  page,
}) => {
  await as(page, { stage: "live", payments: true });
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { owner: false, closed: true, door: false } }),
  );
  const membership = {
    status: "active",
    periodEnd: "2027-01-27T10:00:00.000Z",
    stops: false,
    overdue: false,
    price: { amount: 800, currency: "gbp", interval: "month" },
  };
  await page.route("**/api/payments/membership", (route) =>
    route.fulfill({ json: membership }),
  );
  await page.route("**/api/payments/stop", (route) =>
    route.fulfill({ json: { ...membership, stops: true } }),
  );
  await page.goto("/");
  await signIn(page);
  await expect(page.getByText(words.shut)).toBeVisible();
  await expect(page.getByText("You pay £8 a month.")).toBeVisible();
  await fitsAPhone(page);
  await page.getByRole("button", { name: "Stop my membership" }).click();
  await page.getByRole("button", { name: "Stop it" }).click();
  await expect(page.getByText("You’ve stopped.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Stop/ })).toHaveCount(0);
});

test("live: a shut door, a link to join, and the owner's People page", async ({
  page,
}) => {
  await as(page, { stage: "live" });
  let who = { owner: false, closed: true, door: false };
  await page.route("**/api/me", (route) => route.fulfill({ json: who }));
  await page.goto("/");
  await expect(page.locator(".stage-strip")).toHaveCount(0);
  await signIn(page);
  await expect(
    page.getByRole("heading", { name: "This app is closed for now." }),
  ).toBeVisible();
  await expect(page.getByText(words.shut)).toBeVisible();
  await fitsAPhone(page);

  who = { owner: false, closed: false, door: true };
  await page.reload();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(
    page.getByRole("link", { name: "My account", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "People" })).toHaveCount(0);
  await page.goto("/people");
  await expect(
    page.getByRole("link", { name: "Back to overview" }),
  ).toBeVisible();

  who = { owner: true, closed: false, door: false };
  const id = "6f1b1f0c-6f5e-4c0a-9d1c-0d6f0a7b1c2d";
  await page.route("**/api/people", (route) =>
    route.fulfill({
      json:
        route.request().method() === "POST"
          ? { link: "https://club.example/join#" + "a".repeat(43) }
          : [
              { id, email: "a.colleague@example.test", status: "in" },
              {
                id: id.replace("6f", "7f"),
                email: "b@example.test",
                status: "invited",
              },
            ],
    }),
  );
  await page.goto("/people");
  await page.getByLabel("Their email address").fill("b@example.test");
  await page.getByRole("button", { name: "Copy their link" }).click();
  await expect(page.getByText("https://club.example/join#")).toBeVisible();
  await page
    .getByRole("button", { name: "Remove a.colleague@example.test" })
    .click();
  await expect(page.getByRole("button", { name: "Keep them" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Let people in" }),
  ).toBeVisible();
  await fitsAPhone(page);

  await page.route("**/api/people/join", (route) =>
    route.fulfill({ status: 403, json: { error: "This link doesn't work." } }),
  );
  await page.goto("/join#" + "a".repeat(43));
  await page.getByLabel("Email address").fill("b@example.test");
  await page.getByLabel("New password").fill("invented-words-for-checks");
  await page.getByRole("button", { name: "Join" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "This link doesn't work.",
  );
  await fitsAPhone(page);
});
