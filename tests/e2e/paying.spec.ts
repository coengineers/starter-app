import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { brand } from "../../apps/web/src/brand";
import { priceLabel } from "../../packages/contracts/src";
import { as, fitsAPhone, signIn } from "./phone";

// Each state a member can meet when they pay, on a phone. The server's answers are made up here:
// tests/database/payments.test.ts tries the real ones. The price, the words and when it stops come
// from payments.json and brand.ts, so changing those keeps these checks passing.
const offer = JSON.parse(readFileSync("payments.json", "utf8"));
const price = priceLabel(offer);
const straightAway = offer.stopping === "straight away";
const locked = brand.membersHeading;
const notCharged = "You haven’t been charged. Try again when you’re ready.";
async function answer(page: Page, path: string, json: object, status = 200) {
  await page.unroute("**/api/" + path);
  await page.route("**/api/" + path, (route) =>
    route.fulfill({ status, json }),
  );
}
const refuse = (page: Page) => answer(page, "members", { error: locked }, 403);
const membership = (page: Page, more: object) =>
  answer(page, "payments/membership", {
    status: "active",
    periodEnd: "2027-01-27T10:00:00.000Z",
    stops: false,
    overdue: false,
    price: { amount: 800, currency: "gbp", interval: "month" },
    ...more,
  });

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "These are phone checks.");
  await as(page, { stage: "practice", payments: true });
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("locked, then to Stripe's page, and back without paying", async ({
  page,
}) => {
  await refuse(page);
  await page.goto("/members");
  await expect(page.getByRole("heading", { name: locked })).toBeVisible();
  await expect(page.getByText(notCharged)).toHaveCount(0);
  await fitsAPhone(page);

  await answer(page, "payments/checkout", { error: "No." }, 503);
  await page.getByRole("button", { name: price }).click();
  await expect(page.getByRole("alert")).toContainText("didn’t open");
  await fitsAPhone(page);
  await answer(page, "payments/checkout", { error: "Busy." }, 502);
  await page.getByRole("button", { name: price }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Payments are busy. Try again in an hour. You haven’t been charged.",
  );
  await fitsAPhone(page);

  const stripe = "https://checkout.stripe.com/c/pay/cs_test_1";
  await page.route(stripe, (route) =>
    route.fulfill({ contentType: "text/html", body: "Stripe's page" }),
  );
  await answer(page, "payments/checkout", { url: stripe });
  await page.getByRole("button", { name: price }).click();
  await page.waitForURL(stripe);
  await page.goBack();
  await expect(page.getByText(notCharged)).toBeVisible();
  await expect(page.getByRole("button", { name: price })).toBeEnabled();
  await fitsAPhone(page);
});

test("a renewal that failed is paid as it was, not bought again", async ({
  page,
}) => {
  await refuse(page);
  await membership(page, { status: "ended", overdue: true, price: null });
  await page.goto("/members");
  await expect(page.getByText("didn’t go through")).toBeVisible();
  await expect(page.getByRole("button", { name: price })).toHaveCount(0);
  await fitsAPhone(page);
  const stripe = "https://invoice.stripe.com/i/sub_1";
  await page.route(stripe, (route) =>
    route.fulfill({ contentType: "text/html", body: "Stripe's page" }),
  );
  await answer(page, "payments/checkout", { url: stripe });
  await page.getByRole("button", { name: "Pay it now" }).click();
  await page.waitForURL(stripe);
  await page.goBack();
  await expect(page.getByRole("button", { name: "Pay it now" })).toBeEnabled();
  await expect(page.getByText(notCharged)).toHaveCount(0);
});

test("paid: it says it is checking, and then it opens", async ({ page }) => {
  await answer(page, "payments/return?session_id=cs_test_1", {
    state: "waiting",
  });
  await refuse(page);
  await page.goto("/members?session_id=cs_test_1");
  await expect(
    page.getByRole("heading", { name: "Checking with Stripe…" }),
  ).toBeVisible();
  await expect(page.getByText(locked)).toHaveCount(0);
  await fitsAPhone(page);

  await answer(page, "members", { heading: "You’re in.", words: ["Hello."] });
  await answer(page, "payments/return?session_id=cs_test_1", { state: "open" });
  await expect(page.getByRole("heading", { name: "You’re in." })).toBeVisible();
  await expect(page).toHaveURL(/\/members$/);
  await fitsAPhone(page);
});

test("a declined card, and trouble opening the page", async ({ page }) => {
  await refuse(page);
  await answer(page, "payments/return?session_id=cs_test_2", {
    state: "unpaid",
  });
  await page.goto("/members?session_id=cs_test_2");
  await expect(page.getByText(notCharged)).toBeVisible();
  await answer(page, "members", { error: "No." }, 503);
  await page.goto("/members");
  await expect(page.getByRole("alert")).toContainText("can’t open this");
  await fitsAPhone(page);
});

test("My account says what they pay, when it runs to and how to stop", async ({
  page,
}) => {
  for (const [more, says] of [
    [{}, "You pay £8 a month. Your next payment is on 27 January 2027."],
    [{ stops: true }, "It stays open until 27 January 2027"],
    [
      {
        periodEnd: null,
        price: { amount: 9900, currency: "gbp", interval: null },
      },
      "You paid £99 once.",
    ],
    [{ status: "ended", overdue: true }, "didn’t go through"],
    [{ status: "ended", periodEnd: null, price: null }, "not a member"],
  ] as const) {
    await membership(page, more);
    await page.goto("/account");
    await expect(page.getByText(says)).toBeVisible();
    await fitsAPhone(page);
  }
  await membership(page, {});
  await page.goto("/account");
  await page.getByRole("button", { name: "Stop my membership" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    straightAway ? "closes today" : "stays open until 27 January 2027",
  );
  await fitsAPhone(page);
  await answer(page, "payments/stop", {
    status: straightAway ? "ended" : "active",
    periodEnd: straightAway ? null : "2027-01-27T10:00:00.000Z",
    stops: !straightAway,
    overdue: false,
    price: null,
  });
  await page.getByRole("button", { name: "Stop it" }).click();
  await expect(
    page.getByText(straightAway ? "You’re not a member" : "You’ve stopped."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /Stop/ })).toHaveCount(0);
});

test("while paying is off, nothing asks for money", async ({ page }) => {
  await page.unroute("**/api/config");
  await as(page, { stage: "practice", payments: false });
  await page.goto("/account");
  await expect(page.getByText("Your membership")).toHaveCount(0);
  await expect(page.getByRole("link", { name: brand.navMembers })).toHaveCount(
    0,
  );
  await page.goto("/members");
  await expect(page.getByText(brand.membersNotOpen)).toBeVisible();
  await expect(page.getByRole("button", { name: price })).toHaveCount(0);
  await fitsAPhone(page);
});
