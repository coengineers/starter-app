import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { memberA } from "./members";

// The app as it is on another copy: these settings in place of the checks' own.
export async function as(page: Page, more: object) {
  await page.route("**/api/config", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), signUp: false, ...more },
    });
  });
}
export async function signIn(page: Page, password = memberA().password) {
  await page.getByLabel("Email address").fill(memberA().email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
// No sideways scroll, nothing too small to tap, and nothing a screen reader would trip on.
export async function fitsAPhone(page: Page) {
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 780 });
    const faults = await page.evaluate(() => {
      const small = [
        ...document.querySelectorAll("button, a, input, textarea, summary"),
      ]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          const shown =
            box.width > 0 && getComputedStyle(element).opacity !== "0";
          const offered = !element.matches(".skip-link");
          return shown && offered && (box.height < 44 || box.width < 44);
        })
        .map((element) => element.outerHTML.slice(0, 90));
      // A phone widens innerWidth to fit whatever spills over, so it never shows.
      const root = document.documentElement;
      const wide = root.scrollWidth - root.clientWidth;
      return [...small, ...(wide > 0 ? [`${wide}px of sideways scroll`] : [])];
    });
    expect(faults, `at ${width} wide`).toEqual([]);
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}
