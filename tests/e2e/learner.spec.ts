import { brand } from "../../apps/web/src/brand";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { memberA } from "./members";
test("learner signs in, changes their name, keeps a private file and signs out", async ({
  page,
}, testInfo) => {
  const fixture = memberA();
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: brand.signInFormHeading }),
  ).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByLabel("Email address").fill(fixture.email);
  await page.getByLabel("Password", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: brand.homePanelFirst, exact: false }),
  ).toBeVisible();
  if (testInfo.project.name === "mobile") {
    await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(
      page.getByRole("dialog", { name: "Workspace navigation" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Open navigation" }),
    ).toBeFocused();
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page
      .getByRole("dialog")
      .getByRole("link", { name: brand.navFiles })
      .click();
    await expect(
      page.getByRole("heading", { name: brand.filesHeading }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goto("/");
  }
  // Scan once Home has rendered: after the reload the opening message has no heading yet.
  await expect(
    page.getByRole("heading", { name: brand.homePanelFirst, exact: false }),
  ).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // The card with exactly these words. Another card may mention them.
  await page
    .getByRole("link")
    .filter({ has: page.getByText(brand.accountCardLink, { exact: true }) })
    .click();
  await page.getByLabel("Your name").fill("Alex Example");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Your details have been saved",
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.reload();
  await expect(page.getByLabel("Your name")).toHaveValue("Alex Example");
  await page.goto("/files");
  await expect(
    page.getByRole("heading", { name: brand.filesHeading }),
  ).toBeVisible();
  const name = "test-" + testInfo.project.name + "-" + Date.now() + ".txt";
  await page.getByLabel("Add a file").setInputFiles({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from("File for the sign-in and storage test."),
  });
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  const downloadEvent = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download " + name, exact: true })
    .click();
  expect((await downloadEvent).suggestedFilename()).toBe(name);
  await page
    .getByRole("button", { name: "Remove " + name, exact: true })
    .click();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Keep file", exact: true }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Keep file", exact: true }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Remove " + name, exact: true })
    .click();
  await page.getByRole("button", { name: "Remove file", exact: true }).click();
  await expect(page.getByText(name, { exact: true })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const width = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: innerWidth,
  }));
  expect(width.content).toBeLessThanOrEqual(width.viewport);
  await page.goto("/guide");
  await expect(
    page.getByRole("heading", { name: brand.guideHeading }),
  ).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { name: brand.signInFormHeading }),
  ).toBeVisible();
  await page.goto("/account");
  await expect(
    page.getByRole("heading", { name: brand.signInFormHeading }),
  ).toBeVisible();
});
test("invalid login stays private and keyboard focus is visible", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Email address").fill("nobody@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("wrong-password-example");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "We could not sign you in",
  );
  // Start from a known field: a click does not always leave the same thing focused.
  await page.getByLabel("Email address").focus();
  await page.keyboard.press("Tab");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const focused = document.activeElement;
        return !focused || focused === document.body
          ? "nothing focused"
          : getComputedStyle(focused).outlineStyle;
      }),
    )
    .toBe("solid");
});
