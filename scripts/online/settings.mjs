import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { Stop } from "./stop.mjs";

export function readOnline(root) {
  let online;
  try {
    online = JSON.parse(readFileSync(join(root, "online.json"), "utf8"));
  } catch {
    throw new Stop("online.json can't be read. Check its commas and quotes.");
  }
  if (!["practice", "staging"].includes(online?.stage))
    throw new Stop('In online.json, "stage" must be "practice" or "staging".');
  if (![null, undefined, "everyday", "coach"].includes(online.course))
    throw new Stop('In online.json, "course" must be "everyday" or "coach".');
  return online;
}

// The live app's own address, or null. A workers.dev address is Cloudflare's, and until Week 21 the
// file holds the practice one, so neither ever decides who may talk to the live app.
export function ownAddress(address) {
  if (!address) return null;
  let url;
  try {
    url = new URL(address);
  } catch {
    // Said below.
  }
  if (url?.protocol !== "https:")
    throw new Stop(
      'In online.json, "address" must start with https://, like https://your-name.co.uk.',
    );
  return url.hostname.endsWith(".workers.dev") ? null : url.origin;
}

// A live app that anyone may join can be found by search engines. Every other copy asks not to be.
export function letSearchEnginesIn(root) {
  const path = join(root, "apps/web/index.html");
  const page = readFileSync(path, "utf8");
  writeFileSync(path, page.replace(/\s*<meta name="robots"[^>]*>/, ""));
}

export function readConfig(root) {
  const path = join(root, "wrangler.jsonc");
  const { config, error } = ts.parseConfigFileTextToJson(
    path,
    readFileSync(path, "utf8"),
  );
  if (error || !config)
    throw new Stop("wrangler.jsonc can't be read. Check its commas.");
  return config;
}

// Changes this build's own copy of wrangler.jsonc. The copy in GitHub keeps the check settings.
// A change writes to its own block, so it can never set up the main address.
export function writeSettings(
  root,
  { app = "practice", vars, change = null, keys = {} },
) {
  const config = readConfig(root);
  if (app === "live") {
    // The live app takes its own block, so its commands are the same as the practice app's.
    config.name += "-live";
    Object.assign(config, config.env?.live);
    delete config.previews;
  }
  // A practice build has no way to reach the live app.
  delete config.env;
  // Cloudflare keeps an old key after its row is taken out, so the app is told which ones to use.
  const settings = { ...vars, APP_KEYS: Object.keys(keys) };
  if (change)
    config.previews = {
      ...config.previews,
      vars: { ...settings, APP_CHANGE: change },
    };
  else config.vars = settings;
  writeFileSync(
    join(root, "wrangler.jsonc"),
    JSON.stringify(config, null, 2) + "\n",
  );
  mkdirSync(join(root, ".online"), { recursive: true, mode: 0o700 });
  writeFileSync(join(root, ".online/secrets.json"), JSON.stringify(keys), {
    mode: 0o600,
  });
}
