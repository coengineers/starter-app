import { describe, it, expect } from "vitest";
// @ts-expect-error The repository checker is an executable JavaScript tool.
import { namesSecretKey, violation } from "../../scripts/boundaries.mjs";

describe.each(["/", "\\"])(
  "dependency boundaries with %s paths",
  (separator) => {
    const check = (file: string, dependency: string, typeOnly = false) =>
      violation(file.replaceAll("/", separator), dependency, typeOnly);

    it("rejects reversed dependencies and runtime server imports in the browser", () => {
      expect(
        check(
          "apps/api/src/modules/account/domain/rule.ts",
          "../infrastructure/db",
        ),
      ).toBeTruthy();
      expect(
        check(
          "apps/api/src/modules/account/application/action.ts",
          "../infrastructure/db",
        ),
      ).toBeTruthy();
      expect(
        check("apps/web/src/view.ts", "../../api/src/composition"),
      ).toBeTruthy();
      expect(
        check(
          "packages/contracts/src/index.ts",
          "../../../apps/api/src/composition",
        ),
      ).toBeTruthy();
    });
    it("permits pure rules, declared ports and the erased API router contract", () => {
      expect(
        check(
          "apps/api/src/modules/account/application/action.ts",
          "../domain/profile",
        ),
      ).toBe(null);
      expect(
        check(
          "apps/api/src/modules/account/infrastructure/db.ts",
          "../application/service",
        ),
      ).toBe(null);
      expect(
        check(
          "apps/web/src/lib/client.ts",
          "../../../api/src/transport/router",
          true,
        ),
      ).toBe(null);
    });
  },
);

it("only payments and people may name the database secret key", () => {
  const text = "const key = env.SUPABASE_SECRET_KEY;";
  for (const file of [
    "apps/api/src/index.ts",
    "apps/api/src/modules/journal/infrastructure/db.ts",
    "apps/api/src/modules/payments-log/db.ts",
    "apps/web/src/modules/payments/view.ts",
    "packages/config/src/index.ts",
  ])
    expect(namesSecretKey(file, text), file).toBe(true);
  for (const file of [
    "apps/api/src/modules/payments/infrastructure/store.ts",
    "apps/api/src/modules/people/infrastructure/links.ts",
  ])
    expect(namesSecretKey(file, text), file).toBe(false);
  expect(namesSecretKey("apps/api/src/index.ts", "PUBLISHABLE_KEY")).toBe(
    false,
  );
});
