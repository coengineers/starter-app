import { readFileSync } from "node:fs";

// An invented member that scripts/local-setup.mjs makes for the checks.
function member(file: string): { email: string; password: string } {
  try {
    return JSON.parse(readFileSync(".local/" + file, "utf8"));
  } catch {
    throw Error("Run pnpm run setup to make the test members.");
  }
}
export const memberA = () => member("reviewer.json");
