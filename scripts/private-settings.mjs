import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";

function readOptional(path) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return "";
  }
}

function saveFile(path, contents) {
  const temporary = path + "." + randomUUID();
  try {
    writeFileSync(temporary, contents, { flag: "wx", mode: 0o600 });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function setPrivateVars(path, settings) {
  const lines = readOptional(path)
    .split(/\r?\n/)
    .filter((line) => {
      const key = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(
        line,
      )?.[1];
      return !key || !Object.hasOwn(settings, key);
    });
  while (lines.at(-1) === "") lines.pop();
  for (const [key, value] of Object.entries(settings)) {
    if (/[\r\n"]/.test(value)) throw Error("A setting could not be saved.");
    lines.push(key + '="' + value + '"');
  }
  saveFile(path, lines.join("\n") + "\n");
}
