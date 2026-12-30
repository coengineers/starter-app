import { brand } from "../../apps/web/src/brand";
import { commandOutput, supabaseCommand } from "../../scripts/local-tools.mjs";
import { test, expect, type APIRequestContext } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

const mails = z.object({
  messages: z.array(
    z.object({
      ID: z.string(),
      To: z.array(z.object({ Address: z.string() })),
    }),
  ),
});
async function emailedLink(
  request: APIRequestContext,
  inbox: string,
  email: string,
  type: "signup" | "recovery",
) {
  let found = "";
  await expect
    .poll(async () => {
      const list = mails.parse(
        await (await request.get(inbox + "messages")).json(),
      );
      for (const mail of list.messages) {
        if (!mail.To.some((to) => to.Address === email)) continue;
        const { HTML } = z
          .object({ HTML: z.string() })
          .parse(
            await (await request.get(inbox + "message/" + mail.ID)).json(),
          );
        const link = HTML.match(/href="([^"]+)"/)?.[1]?.replaceAll(
          "&amp;",
          "&",
        );
        if (link?.includes("type=" + type)) found = link;
      }
      return found;
    })
    .toMatch(/^http:\/\/127\.0\.0\.1:58321\/auth\/v1\/verify/);
  return found;
}

test("someone joins by a link in an email, and gets back in the same way", async ({
  page,
  request,
}) => {
  const statusOutput = commandOutput(supabaseCommand(), "status", "-o", "json");
  if (!statusOutput) throw Error("Start the local database and try again.");
  const status = JSON.parse(statusOutput);
  const inbox = status.MAILPIT_URL + "/api/v1/";
  const email = "recovery-" + Date.now() + "@example.test";
  const password = randomBytes(24).toString("base64url");
  const signIn = async (words: string) => {
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(words);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  };
  try {
    await page.goto("/");
    await page
      .getByRole("button", { name: "Create an account", exact: true })
      .click();
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("Check your email");
    await page.goto(await emailedLink(request, inbox, email, "signup"));
    await expect(
      page.getByRole("heading", { name: brand.homePanelFirst, exact: false }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("button", { name: "Forgot password?" }).click();
    await page.getByLabel("Email address").fill(email);
    await page.getByRole("button", { name: "Send recovery link" }).click();
    await expect(page.getByRole("status")).toContainText(
      "check your email for a recovery link",
    );
    await page.goto(await emailedLink(request, inbox, email, "recovery"));
    const replacement = randomBytes(24).toString("base64url");
    await page.getByLabel("New password", { exact: true }).fill(replacement);
    await page
      .getByRole("button", { name: "Update password", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Your password has been changed",
    );
    await page.getByRole("button", { name: "Sign out" }).click();
    await signIn(replacement);
    await expect(
      page.getByRole("heading", { name: brand.accountHeading }),
    ).toBeVisible();
  } finally {
    const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });
    const { data } = await admin.auth.admin.listUsers();
    const user = data.users.find((one) => one.email === email);
    if (user) await admin.auth.admin.deleteUser(user.id);
  }
});
