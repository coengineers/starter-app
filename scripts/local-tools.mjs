import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";

const windows = process.platform === "win32";

export function commandOutput([file, ...args], ...more) {
  try {
    return execFileSync(file, [...args, ...more], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 120_000,
      windowsHide: true,
    }).trim();
  } catch {
    return null;
  }
}

function npx(pkg) {
  // Start npm through Node on Windows so it can run without a shell shim.
  return windows
    ? [
        process.execPath,
        join(dirname(process.execPath), "node_modules/npm/bin/npx-cli.js"),
        "--yes",
        pkg,
      ]
    : ["npx", "--yes", pkg];
}

export function supabaseCommand(announce = console.log) {
  const installed = [windows ? "supabase.exe" : "supabase"];
  if (commandOutput(installed, "--version")) return installed;

  announce("Getting the Supabase CLI for this app. This may take a minute.");
  const bootstrap = npx("supabase@2.72.7");
  if (commandOutput(bootstrap, "--version")) return bootstrap;
  throw Error(
    "This app needs the Supabase CLI. Follow the install steps at https://supabase.com/docs/guides/local-development/cli/getting-started, then try again.",
  );
}
