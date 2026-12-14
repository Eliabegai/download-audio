import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const [version, ...options] = process.argv.slice(2);
const rootOption = options.indexOf("--root");
const root = rootOption === -1 ? process.cwd() : options[rootOption + 1];

if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version ?? "")) {
  throw new Error("Version must use plain semantic versioning (for example: 2.3.0).");
}
if (rootOption !== -1 && (!root || options.length !== rootOption + 2)) {
  throw new Error("Use --root with exactly one directory path.");
}

async function updateJson(relativePath) {
  const path = resolve(root, relativePath);
  const manifest = JSON.parse(await readFile(path, "utf8"));
  manifest.version = version;
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`);
}

async function updateCargo() {
  const path = resolve(root, "apps/desktop/src-tauri/Cargo.toml");
  const manifest = await readFile(path, "utf8");
  const updated = manifest.replace(/^(version = )"[^"]+"$/m, `$1"${version}"`);
  if (updated === manifest) throw new Error("Could not update Cargo package version.");
  await writeFile(path, updated);
}

await Promise.all([
  updateJson("apps/desktop/package.json"),
  updateJson("apps/desktop/src-tauri/tauri.conf.json"),
  updateCargo(),
]);
