import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function read(relativePath) {
  return readFile(new URL(relativePath, root), "utf8");
}

test("release profile favors a small distributable binary", async () => {
  const cargo = await read("apps/desktop/src-tauri/Cargo.toml");

  assert.match(cargo, /^\[profile\.release\]$/m);
  assert.match(cargo, /^opt-level = "z"$/m);
  assert.match(cargo, /^lto = "thin"$/m);
  assert.match(cargo, /^codegen-units = 1$/m);
  assert.match(cargo, /^strip = true$/m);
  assert.match(cargo, /^panic = "abort"$/m);
});

test("committed lockfiles meet JavaScript and Rust dependency floors", async () => {
  const packageLock = JSON.parse(await read("apps/desktop/package-lock.json"));
  const cargoToml = await read("apps/desktop/src-tauri/Cargo.toml");
  const cargoLock = await read("apps/desktop/src-tauri/Cargo.lock");
  const cargoVersion = cargoToml.match(/^version = "([^"]+)"$/m)?.[1];

  assert.ok(cargoVersion, "Cargo.toml must declare a package version");
  assert.match(cargoLock, new RegExp(`name = "downloader_pro_desktop"\\nversion = "${cargoVersion}"`));

  assert.ok(
    packageLock.packages["node_modules/vite"].version >= "8.1.6",
    "vite must be at least 8.1.6",
  );
  assert.ok(
    packageLock.packages["node_modules/source-map-js"].version >= "1.2.2",
    "source-map-js must be at least 1.2.2",
  );
  assert.match(cargoLock, /name = "zip"\nversion = "(?:9\.(?:0\.(?:[5-9]\d*)|[1-9]\d*\.\d+)|[1-9]\d+\.\d+\.\d+)"/);
  assert.match(cargoLock, /name = "cookie"\nversion = "(?:0\.18\.(?:[3-9]\d*)|0\.(?:1[9]|[2-9]\d)\.\d+|[1-9]\d+\.\d+\.\d+)"/);
});

test("release workflow builds native platform artifacts before publishing", async () => {
  const workflow = await read(".github/workflows/release.yml");

  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /workflow_call:\s*\n\s*inputs:\s*\n\s*tag_name:\s*\n\s*required: true\s*\n\s*type: string/);
  assert.match(workflow, /tags:\s*\n\s*- "v\[0-9\]\+\.\[0-9\]\+\.\[0-9\]\+"/);
  assert.match(workflow, /uses: actions\/checkout@v5\s*\n\s*with:\s*\n\s*ref: \$\{\{ inputs\.tag_name \|\| github\.ref \}\}/);
  assert.match(workflow, /runner: macos-15/);
  assert.match(workflow, /target: aarch64-apple-darwin/);
  assert.match(workflow, /runner: macos-15-intel/);
  assert.match(workflow, /target: x86_64-apple-darwin/);
  assert.match(workflow, /runner: windows-latest/);
  assert.match(workflow, /target: x86_64-pc-windows-msvc/);
  assert.match(workflow, /node scripts\/prepare-bundle\.mjs/);
  assert.match(workflow, /node scripts\/attach-portable\.mjs/);
  assert.match(workflow, /shasum -a 256/);
  assert.match(workflow, /Get-FileHash/);
  assert.match(workflow, /needs: build/);
  assert.match(workflow, /github\.event_name == 'push'[\s\S]*github\.event_name == 'workflow_call'/);
  assert.match(workflow, /actions\/download-artifact@v5/);
  assert.match(workflow, /softprops\/action-gh-release@v2/);
  assert.match(workflow, /tag_name: \$\{\{ inputs\.tag_name \|\| github\.ref_name \}\}/);
});

test("Windows portable attachment follows an explicit native target", async () => {
  const attachScript = await read("scripts/attach-portable-payload.py");

  assert.match(attachScript, /os\.environ\.get\("TAURI_TARGET"\)/);
  assert.match(attachScript, /TARGET_DIR/);
});

test("Windows portable preparation creates every tar extraction directory", async () => {
  const prepareScript = await read("scripts/prepare-windows-bundle.ps1");

  assert.doesNotMatch(prepareScript, /Expand-Archive\s+-Path/);
  assert.match(prepareScript, /tar -xf \$zip -C \$PythonDir/);
  assert.match(
    prepareScript,
    /\$extract = Join-Path \$Cache "ffmpeg"[\s\S]*?Remove-Item -Recurse -Force \$extract[\s\S]*?New-Item -ItemType Directory -Force -Path \$extract[\s\S]*?tar -xf \$zip -C \$extract/,
  );
  assert.match(
    prepareScript,
    /\$extract = Join-Path \$Cache "node"[\s\S]*?Remove-Item -Recurse -Force \$extract[\s\S]*?New-Item -ItemType Directory -Force -Path \$extract[\s\S]*?tar -xf \$zip -C \$extract/,
  );
});

test("macOS builds have a tracked Tauri resource directory", async () => {
  const resource = await read("apps/desktop/src-tauri/resources/README.md");

  assert.match(resource, /portátil/i);
});

test("documentation explains the remediated toolchain and release flow", async () => {
  const readme = await read("README.md");

  assert.match(readme, /Node\.js `\^20\.19\.0 \|\| >=22\.12\.0`/);
  assert.match(readme, /Rust 1\.88\+/);
  assert.match(readme, /Run workflow/);
  assert.match(readme, /Create Release/);
  assert.match(readme, /versão sem o prefixo `v`/);
  assert.match(readme, /mesma execução/);
  assert.match(readme, /Pushes comuns para `main` não publicam releases/);
  assert.match(readme, /Downloader-Pro-macos-arm64\.dmg/);
  assert.match(readme, /Downloader-Pro-macos-x64\.dmg/);
  assert.match(readme, /Downloader-Pro-windows-x64\.exe/);
  assert.match(readme, /\.sha256/);
  assert.match(readme, /shasum -a 256 -c/);
  assert.match(readme, /Get-FileHash/);
  assert.match(readme, /Gatekeeper/);
  assert.match(readme, /SmartScreen/);
  assert.match(readme, /sem assinatura/i);
  assert.match(readme, /glib 0\.18\.5/);
  assert.match(readme, /3f8427a8b698b6a599e710fed6e36895b2bbcbef/);
  assert.match(readme, /gtk-rs\/gtk-rs-core#1343/);
  assert.match(readme, /g_variant_get_child\(&mut p, …\)/);
  assert.match(readme, /GHSA-wrw7-89jp-8q8g/);
  assert.match(readme, /RUSTSEC-2024-0429/);
  assert.match(readme, /glib 0\.20\+/);
});

import { mkdtemp, mkdir, readFile as readFileFromPath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

test("version synchronization updates every desktop manifest", async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), "download-audio-release-"));
  const desktop = join(fixture, "apps", "desktop");
  const tauri = join(desktop, "src-tauri");
  await mkdir(tauri, { recursive: true });
  await Promise.all([
    writeFile(join(desktop, "package.json"), '{"version":"0.1.0"}\n'),
    writeFile(join(tauri, "tauri.conf.json"), '{"version":"0.1.0"}\n'),
    writeFile(join(tauri, "Cargo.toml"), '[package]\nversion = "0.1.0"\n'),
  ]);
  t.after(async () => {
    await (await import("node:fs/promises")).rm(fixture, { recursive: true, force: true });
  });

  const result = spawnSync(process.execPath, ["scripts/sync-version.mjs", "2.3.0", "--root", fixture], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    await readFileFromPath(join(desktop, "package.json"), "utf8"),
    '{\n  "version": "2.3.0"\n}\n',
  );
  assert.equal(
    await readFileFromPath(join(tauri, "tauri.conf.json"), "utf8"),
    '{\n  "version": "2.3.0"\n}\n',
  );
  assert.equal(
    await readFileFromPath(join(tauri, "Cargo.toml"), "utf8"),
    '[package]\nversion = "2.3.0"\n',
  );

  const prefixedVersion = spawnSync(
    process.execPath,
    ["scripts/sync-version.mjs", "v2.3.0", "--root", fixture],
    { cwd: new URL("../", import.meta.url), encoding: "utf8" },
  );
  assert.notEqual(prefixedVersion.status, 0);
  assert.match(prefixedVersion.stderr, /plain semantic versioning/);
});

test("release creator is manually dispatched and creates an annotated version tag", async () => {
  const workflow = await read(".github/workflows/create-release.yml");
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /version:[\s\S]*required: true/);
  assert.match(workflow, /test "\$\{GITHUB_REF\}" = "refs\/heads\/main"/);
  assert.match(workflow, /\[\[ "\$VERSION" =~ \^\(0\|\[1-9\]\[0-9\]\*\)\\\.\(0\|\[1-9\]\[0-9\]\*\)\\\.\(0\|\[1-9\]\[0-9\]\*\)\$/);
  assert.match(workflow, /git check-ref-format --normalize "refs\/tags\/v\$\{VERSION\}"/);
  assert.match(workflow, /git cat-file -e "refs\/tags\/v\$\{VERSION\}"/);
  assert.match(workflow, /node scripts\/sync-version\.mjs "\$VERSION"/);
  assert.match(workflow, /git add apps\/desktop\/package\.json apps\/desktop\/src-tauri\/tauri\.conf\.json apps\/desktop\/src-tauri\/Cargo\.toml apps\/desktop\/src-tauri\/Cargo\.lock/);
  assert.match(workflow, /git push origin HEAD:main/);
  assert.match(workflow, /git tag -a "v\$\{VERSION\}"/);
  assert.match(workflow, /git push origin "v\$\{VERSION\}"/);
  assert.match(workflow, /concurrency:/);
  assert.match(workflow, /release:\s*\n\s*needs: create-release[\s\S]*uses: \.\/\.github\/workflows\/release\.yml/);
  assert.match(workflow, /permissions:\s*\n\s*contents: write[\s\S]*uses: \.\/\.github\/workflows\/release\.yml/);
  assert.match(workflow, /tag_name: v\$\{\{ inputs\.version \}\}/);
});
