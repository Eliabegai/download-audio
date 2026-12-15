import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptDirectory, "..");
const check = process.argv.slice(2);

if (check.length > 1 || (check.length === 1 && check[0] !== "--check")) {
  throw new Error("Usage: node scripts/generate-orbit-save-icons.mjs [--check]");
}

const source = join(root, "apps/desktop/public/orbit-save.svg");
const desktop = join(root, "apps/desktop");
const icons = join(desktop, "src-tauri/icons");
const tauri = join(desktop, "node_modules/.bin/tauri");
const config = JSON.parse(readFileSync(join(desktop, "src-tauri/tauri.conf.json"), "utf8"));
const tracked = spawnSync("git", ["ls-files", "-z", "--", "apps/desktop/src-tauri/icons"], {
  cwd: root,
  encoding: "utf8",
});

if (tracked.error) throw tracked.error;
if (tracked.status !== 0) process.exit(tracked.status ?? 1);

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

function fingerprint(relativePath) {
  const content = readFileSync(join(root, relativePath));
  if (!relativePath.endsWith(".icns")) return hash(content);

  const chunks = [];
  for (let offset = 8; offset < content.length;) {
    const type = content.subarray(offset, offset + 4).toString("ascii");
    const length = content.readUInt32BE(offset + 4);
    chunks.push(`${type}:${hash(content.subarray(offset + 8, offset + length))}`);
    offset += length;
  }
  return hash(chunks.sort().join("\n"));
}

function snapshots() {
  return new Map(
    tracked.stdout.split("\0").filter(Boolean).map((relativePath) => [
      relativePath,
      existsSync(join(root, relativePath)) ? fingerprint(relativePath) : null,
    ]),
  );
}

const before = check.length === 1 ? snapshots() : null;
const result = spawnSync(tauri, ["icon", source, "-o", icons], {
  cwd: root,
  stdio: "inherit",
});

if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

for (const icon of config.bundle.icon) {
  const path = join(desktop, "src-tauri", icon);
  if (!existsSync(path)) throw new Error(`Configured icon is missing: ${icon}`);
}

if (before) {
  const after = snapshots();
  const changed = [...before].some(([path, fingerprint]) => after.get(path) !== fingerprint);
  if (changed) {
    throw new Error("Generated native icons differ from the tracked derivatives. Run npm run icons:generate and commit the result.");
  }
}
