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

async function updatePackageLock() {
  const path = resolve(root, "apps/desktop/package-lock.json");
  const lock = JSON.parse(await readFile(path, "utf8"));
  lock.version = version;
  if (!lock.packages?.[""]) {
    throw new Error("Could not update package-lock root package version.");
  }
  lock.packages[""].version = version;
  await writeFile(path, `${JSON.stringify(lock, null, 2)}\n`);
}

async function updateCargo() {
  const manifestPath = resolve(root, "apps/desktop/src-tauri/Cargo.toml");
  const manifest = await readFile(manifestPath, "utf8");
  const updatedManifest = manifest.replace(/^(version = )"[^"]+"$/m, `$1"${version}"`);
  if (updatedManifest === manifest) throw new Error("Could not update Cargo package version.");
  await writeFile(manifestPath, updatedManifest);

  const lockPath = resolve(root, "apps/desktop/src-tauri/Cargo.lock");
  const lock = await readFile(lockPath, "utf8");
  const updatedLock = lock.replace(
    /(name = "downloader_pro_desktop"\nversion = )"[^"]+"/,
    `$1"${version}"`,
  );
  if (updatedLock === lock) throw new Error("Could not update Cargo lock package version.");
  await writeFile(lockPath, updatedLock);
}

await Promise.all([
  updateJson("apps/desktop/package.json"),
  updatePackageLock(),
  updateJson("apps/desktop/src-tauri/tauri.conf.json"),
  updateCargo(),
]);
