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
  const packageManifest = JSON.parse(await read("apps/desktop/package.json"));
  assert.equal(packageLock.version, packageManifest.version);
  assert.equal(packageLock.packages[""].version, packageManifest.version);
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
  assert.match(cargoToml, /^zip = \{ version = "=9\.0\.5", default-features = false, features = \["deflate"\] \}$/m);
  assert.match(cargoLock, /name = "zip"\nversion = "9\.0\.5"/);
  assert.match(cargoLock, /name = "cookie"\nversion = "(?:0\.18\.(?:[3-9]\d*)|0\.(?:1[9]|[2-9]\d)\.\d+|[1-9]\d+\.\d+\.\d+)"/);
});

test("release workflow builds native platform artifacts before controlled publishing", async () => {
  const workflow = await read(".github/workflows/release.yml");

  assert.match(workflow, /workflow_call:\s*\n\s*inputs:\s*\n\s*source_ref:\s*\n\s*required: true/);
  assert.doesNotMatch(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /push:\s*\n\s*tags:/);
  assert.match(workflow, /ref: \$\{\{ inputs\.source_ref \}\}/);
  assert.match(workflow, /runner: macos-15/);
  assert.match(workflow, /target: aarch64-apple-darwin/);
  assert.match(workflow, /runner: macos-15-intel/);
  assert.match(workflow, /target: x86_64-apple-darwin/);
  assert.match(workflow, /runner: windows-latest/);
  assert.match(workflow, /target: x86_64-pc-windows-msvc/);
  assert.match(workflow, /node scripts\/prepare-bundle\.mjs/);
  assert.match(workflow, /node scripts\/attach-portable\.mjs/);
  assert.match(workflow, /actions\/upload-artifact@v7/);
  assert.match(workflow, /npm run tauri --prefix apps\/desktop -- build --target \$\{\{ matrix\.target \}\} -- --locked/);
  assert.match(workflow, /path: release\/\*/);
});

test("Windows portable attachment follows an explicit native target", async () => {
  const attachScript = await read("scripts/attach-portable-payload.py");

  assert.match(attachScript, /os\.environ\.get\("TAURI_TARGET"\)/);
  assert.match(attachScript, /TARGET_DIR/);
});

test("Windows portable preparation pins and verifies downloaded runtime inputs", async () => {
  const prepareScript = await read("scripts/prepare-windows-bundle.ps1");
  const requirementsLock = await read("requirements.windows.lock");

  const requirements = (await read("requirements.txt")).trim().split("\n");
  const directRequirements = requirements.map((entry) => entry.replace(/\[.*?\]/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  for (const requirement of directRequirements) {
    assert.match(requirementsLock, new RegExp(`^${requirement}\\s+\\\\`, "m"));
  }
  assert.match(prepareScript, /--require-hashes -r \$RequirementsLock/);
  assert.match(requirementsLock, /^#    uv pip compile --python 3\.12 --python-platform windows --generate-hashes --output-file requirements\.windows\.lock requirements\.txt$/m);
  assert.match(prepareScript, /pip-24\.3\.1-py3-none-any\.whl/);
  assert.match(
    prepareScript,
    /\$pipWheel = Join-Path \$Cache "pip-24\.3\.1-py3-none-any\.whl"/,
  );
  assert.doesNotMatch(prepareScript, /bootstrap\.pypa\.io/);
  assert.match(prepareScript, /python-3\.12\.10-embed-amd64\.zip/);
  assert.match(prepareScript, /4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3/);
  assert.match(prepareScript, /function Get-Sha256\(\$Path\)/);
  assert.match(prepareScript, /\[System\.IO\.File\]::OpenRead\(\$Path\)/);
  assert.match(prepareScript, /\$ReqHash = Get-Sha256 \$RequirementsLock/);
  assert.doesNotMatch(prepareScript, /Get-FileHash/);
  assert.match(prepareScript, /Set-StrictMode -Version Latest/);
  assert.match(prepareScript, /\$StampHash = "\$ReqHash\|\$PinHash"/);
  assert.match(prepareScript, /-TimeoutSec 900/);
  assert.doesNotMatch(prepareScript, /GITHUB_TOKEN/);
  assert.match(prepareScript, /releases\/download\/autobuild-2026-12-14-12-45/);
  assert.match(prepareScript, /node-v22\.14\.0-win-x64\.zip/);
  assert.match(prepareScript, /55b639295920b219bb2acbcfa00f90393a2789095b7323f79475c9f34795f217/);
  assert.match(prepareScript, /\$actualHash = Get-Sha256 \$Destination/);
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

test("Windows portable preparation invokes PowerShell with spawnSync", async () => {
  const prepareBundle = await read("scripts/prepare-bundle.mjs");

  assert.match(prepareBundle, /import \{ spawnSync \} from "node:child_process"/);
  assert.doesNotMatch(prepareBundle, /import \{ spawnSync \} from "node:child_process";[\s\S]*import \{ spawnSync \}/);
});

test("macOS runtime preparation bundles pinned architecture-specific dependencies", async () => {
  const prepareBundle = await read("scripts/prepare-bundle.mjs");
  const prepareMacos = await read("scripts/prepare-macos-bundle.mjs");
  const workflow = await read(".github/workflows/release.yml");

  assert.match(prepareBundle, /prepare-macos-bundle\.mjs/);
  assert.match(prepareMacos, /aarch64-apple-darwin/);
  assert.match(prepareMacos, /x86_64-apple-darwin/);
  assert.match(prepareMacos, /createHash\(["']sha256["']\)/);
  assert.match(prepareMacos, /tauri_bridge\.py/);
  assert.match(prepareMacos, /--require-hashes/);
  assert.match(prepareMacos, /ffmpeg/);
  assert.match(prepareMacos, /node/);
  assert.match(workflow, /Prepare macOS bundled runtime[\s\S]*?node scripts\/prepare-bundle\.mjs/);
  assert.match(workflow, /Verify macOS bundled runtime contents[\s\S]*?tauri_bridge\.py/);
  assert.match(workflow, /PYTHONNOUSERSITE=1/);
  assert.match(workflow, /test -f "\$runtime\/\.runtime-pins"/);
  assert.match(workflow, /"\$runtime\/bin\/node" --version/);
  assert.match(workflow, /"\$runtime\/bin\/ffmpeg" -version/);
});

test("macOS bundles have a tracked Tauri resource directory", async () => {
  const resource = await read("apps/desktop/src-tauri/resources/README.md");

  assert.match(resource, /portátil/i);
});

test("macOS bundles receive an outer ad-hoc signature before staging", async () => {
  const config = JSON.parse(await read("apps/desktop/src-tauri/tauri.conf.json"));
  const workflow = await read(".github/workflows/release.yml");
  const signatureVerification = workflow.indexOf("- name: Verify macOS bundled runtime contents and app bundle signature");
  const artifactStaging = workflow.indexOf("- name: Stage macOS artifact and checksum");

  assert.equal(config.bundle.macOS.signingIdentity, "-");
  assert.match(workflow, /codesign --verify --deep --strict --verbose=2 "\$app"/);
  assert.ok(signatureVerification >= 0);
  assert.ok(artifactStaging > signatureVerification);
});

test("documentation explains the remediated toolchain and release flow", async () => {
  const readme = await read("README.md");

  assert.match(readme, /Node\.js `\^20\.19\.0 \|\| >=22\.12\.0`/);
  assert.match(readme, /Rust 1\.88\+/);
  assert.match(readme, /Run workflow/);
  assert.match(readme, /Create Release/);
  assert.match(readme, /versão sem o prefixo `v`/);
  assert.match(readme, /commit de candidato em uma branch temporária/);
  assert.match(readme, /Pushes diretos de tags `v\*` não publicam releases/);
  assert.match(readme, /valida o runtime Windows e os três builds nativos/i);
  assert.match(readme, /`main` e tags permanecem inalterados/i);
  assert.match(readme, /artefatos verificados do preflight são promovidos/i);
  assert.match(readme, /release `autobuild-2026-12-14-12-45`, asset `879642336`/);
  assert.match(readme, /3790624780082365f47549d032f3770eeb2b1e8bd1f7b2e02dace1afa361b4ed/);
  assert.match(readme, /requirements\.windows\.lock/);
  assert.match(readme, /BtbN pode remover autobuilds antigos/i);
  assert.match(readme, /validação agendada do runtime Windows/i);
  assert.match(readme, /--python-platform windows/);
  assert.match(readme, /SHA-256/i);
  assert.match(readme, /atualizar deliberadamente/i);
  assert.match(readme, /Downloader-Pro-macos-arm64\.dmg/);
  assert.match(readme, /Downloader-Pro-macos-x64\.dmg/);
  assert.match(readme, /Downloader-Pro-windows-x64\.exe/);
  assert.match(readme, /tauri_bridge\.py/);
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
    writeFile(join(desktop, "package-lock.json"), '{"version":"0.1.0","packages":{"":{"version":"0.1.0"}}}\n'),
    writeFile(join(tauri, "tauri.conf.json"), '{"version":"0.1.0"}\n'),
    writeFile(join(tauri, "Cargo.toml"), '[package]\nversion = "0.1.0"\n'),
    writeFile(join(tauri, "Cargo.lock"), '[[package]]\nname = "downloader_pro_desktop"\nversion = "0.1.0"\n'),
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
    await readFileFromPath(join(desktop, "package-lock.json"), "utf8"),
    '{\n  "version": "2.3.0",\n  "packages": {\n    "": {\n      "version": "2.3.0"\n    }\n  }\n}\n',
  );
  assert.equal(
    await readFileFromPath(join(tauri, "tauri.conf.json"), "utf8"),
    '{\n  "version": "2.3.0"\n}\n',
  );
  assert.equal(
    await readFileFromPath(join(tauri, "Cargo.toml"), "utf8"),
    '[package]\nversion = "2.3.0"\n',
  );
  assert.equal(
    await readFileFromPath(join(tauri, "Cargo.lock"), "utf8"),
    '[[package]]\nname = "downloader_pro_desktop"\nversion = "2.3.0"\n',
  );

  const prefixedVersion = spawnSync(
    process.execPath,
    ["scripts/sync-version.mjs", "v2.3.0", "--root", fixture],
    { cwd: new URL("../", import.meta.url), encoding: "utf8" },
  );
  assert.notEqual(prefixedVersion.status, 0);
  assert.match(prefixedVersion.stderr, /plain semantic versioning/);
});

test("release guardrails run on main, candidates, and pull requests", async () => {
  const workflow = await read(".github/workflows/ci.yml");

  assert.match(workflow, /^concurrency:\s*\n\s*group: release-guardrails/m);
  assert.match(workflow, /branches: \[main, "release-candidates\/\*\*"\]/);
  assert.match(workflow, /npm run test:release-config/);
  assert.match(workflow, /dtolnay\/rust-toolchain@1\.88[\s\S]*?cargo check --locked/);
  assert.match(workflow, /name: Exercise Windows portable runtime[\s\S]*?scripts\/prepare-windows-bundle\.ps1/);
  assert.match(workflow, /schedule:[\s\S]*?cron:/);
  assert.match(workflow, /rhysd\/actionlint:1\.7\.7@sha256:/);
  assert.match(workflow, /\$PWD:\/repo:ro/);
  assert.match(workflow, /Install-Module -Name PSScriptAnalyzer[\s\S]*?-RequiredVersion/);
});

test("release creator preflights an immutable versioned candidate before tagging", async () => {
  const workflow = await read(".github/workflows/create-release.yml");

  assert.match(workflow, /prepare-release-candidate:[\s\S]*?release_sha:/);
  assert.match(workflow, /validate-candidate-guardrails:[\s\S]*?dtolnay\/rust-toolchain@1\.88[\s\S]*?cargo check --locked/);
  assert.match(workflow, /preflight-native-builds:[\s\S]*?source_ref: \$\{\{ needs\.prepare-release-candidate\.outputs\.release_sha \}\}/);
  assert.match(workflow, /git push --atomic "\$PUSH_REMOTE" HEAD:refs\/heads\/main "refs\/tags\/v\$\{VERSION\}"/);
  assert.match(workflow, /publish-release:[\s\S]*?uses: softprops\/action-gh-release@v2[\s\S]*?draft: true[\s\S]*?gh release download "v\$\{VERSION\}"[\s\S]*?gh release edit "v\$\{VERSION\}" --draft=false/);
});

test("release creator validates the versioned candidate with all native builds before tagging", async () => {
  const workflow = await read(".github/workflows/create-release.yml");

  assert.match(workflow, /validate-release-request:[\s\S]*?source_sha:/);
  assert.match(workflow, /prepare-release-candidate:[\s\S]*?node scripts\/sync-version\.mjs/);
  assert.doesNotMatch(workflow, /publish: false/);
  assert.match(workflow, /preflight-native-builds:[\s\S]*?uses: \.\/\.github\/workflows\/release\.yml/);
  assert.match(workflow, /verify-release-artifacts:[\s\S]*?permissions:\s*\n\s*contents: read[\s\S]*?scripts\/verify-release-artifacts\.sh release/);
  assert.doesNotMatch(workflow, /grep -Eq/);
  assert.match(workflow, /create-release:[\s\S]*?test "\$\(git rev-parse HEAD\^\)" = "\$SOURCE_SHA"[\s\S]*?test "\$\(git rev-parse origin\/main\)" = "\$SOURCE_SHA"/);
});

test("artifact verification jobs checkout the immutable candidate scripts", async () => {
  const workflow = await read(".github/workflows/create-release.yml");
  const verifyJob = workflow.slice(
    workflow.indexOf("  verify-release-artifacts:"),
    workflow.indexOf("  create-release:"),
  );
  const publishJob = workflow.slice(
    workflow.indexOf("  publish-release:"),
    workflow.indexOf("  cleanup-release-candidate:"),
  );
  const candidateCheckout = /actions\/checkout@v5[\s\S]*?ref: \$\{\{ needs\.prepare-release-candidate\.outputs\.release_sha \}\}[\s\S]*?persist-credentials: false/;

  assert.match(verifyJob, /needs: \[prepare-release-candidate, preflight-native-builds\]/);
  assert.match(publishJob, /needs: \[prepare-release-candidate, preflight-native-builds, create-release\]/);
  assert.match(verifyJob, candidateCheckout);
  assert.match(publishJob, candidateCheckout);
  assert.match(verifyJob, /actions\/checkout@v5[\s\S]*?actions\/download-artifact@v8[\s\S]*?scripts\/verify-release-artifacts\.sh release/);
  assert.match(publishJob, /actions\/checkout@v5[\s\S]*?actions\/download-artifact@v8[\s\S]*?scripts\/verify-release-artifacts\.sh release/);
});

test("release promotion configures the annotated tag identity", async () => {
  const workflow = await read(".github/workflows/create-release.yml");
  const createJob = workflow.slice(
    workflow.indexOf("  create-release:"),
    workflow.indexOf("  publish-release:"),
  );
  const nameConfig = 'git config user.name "github-actions[bot]"';
  const emailConfig = 'git config user.email "41898282+github-actions[bot]@users.noreply.github.com"';
  const tagCommand = 'git tag -a "v${VERSION}" -m "Release v${VERSION}"';

  assert.ok(createJob.indexOf(nameConfig) >= 0);
  assert.ok(createJob.indexOf(emailConfig) >= 0);
  assert.ok(createJob.indexOf(nameConfig) < createJob.indexOf(tagCommand));
  assert.ok(createJob.indexOf(emailConfig) < createJob.indexOf(tagCommand));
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
  assert.match(workflow, /git add apps\/desktop\/package\.json apps\/desktop\/package-lock\.json apps\/desktop\/src-tauri\/tauri\.conf\.json apps\/desktop\/src-tauri\/Cargo\.toml apps\/desktop\/src-tauri\/Cargo\.lock/);
  assert.match(workflow, /git push --atomic "\$PUSH_REMOTE" HEAD:refs\/heads\/main "refs\/tags\/v\$\{VERSION\}"/);
  assert.match(workflow, /concurrency:/);
  assert.match(workflow, /publish-release:\s*\n\s*needs: \[prepare-release-candidate, preflight-native-builds, create-release\]/);
  assert.match(workflow, /uses: softprops\/action-gh-release@v2/);
  assert.match(workflow, /^permissions:\s*\n\s*contents: read$/m);
  assert.match(workflow, /cleanup-release-candidate:[\s\S]*?actions\/checkout@v5[\s\S]*?git config --get remote\.origin\.url[\s\S]*?git push origin --delete/);
  assert.match(workflow, /tag_name: v\$\{\{ inputs\.version \}\}/);
});


test("release artifact verifier binds manifests to literal asset names", async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), "download-audio-artifacts-"));
  t.after(async () => {
    await (await import("node:fs/promises")).rm(fixture, { recursive: true, force: true });
  });

  const list = spawnSync("bash", ["scripts/verify-release-artifacts.sh", "--list"], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.equal(list.status, 0, list.stderr);
  const expected = list.stdout.trim().split("\n");
  const assets = expected.filter((entry) => !entry.endsWith(".sha256"));
  assert.deepEqual(expected, assets.flatMap((asset) => [asset, `${asset}.sha256`]));
  const readme = await read("README.md");
  for (const asset of assets) {
    assert.match(readme, new RegExp(asset.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    const payload = `payload:${asset}\n`;
    const hash = (await import("node:crypto")).createHash("sha256").update(payload).digest("hex");
    const lineEnding = asset.endsWith(".exe") ? "\r\n" : "\n";
    await writeFile(join(fixture, asset), payload);
    await writeFile(join(fixture, `${asset}.sha256`), `${hash}  ${asset}${lineEnding}`);
  }

  const verified = spawnSync("bash", ["scripts/verify-release-artifacts.sh", fixture], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.equal(verified.status, 0, verified.stderr);

  const badManifest = join(fixture, "Downloader-Pro-macos-arm64.dmg.sha256");
  const badContent = await readFileFromPath(badManifest, "utf8");
  await writeFile(badManifest, badContent.replace(".dmg", "Xdmg"));
  const rejected = spawnSync("bash", ["scripts/verify-release-artifacts.sh", fixture], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.notEqual(rejected.status, 0, "a manifest filename must match literally");
});

test("Rust toolchain policy is committed and agrees with release metadata", async () => {
  const toolchain = await read("rust-toolchain.toml");
  const cargo = await read("apps/desktop/src-tauri/Cargo.toml");

  assert.match(toolchain, /^channel = "1\.88"$/m);
  assert.match(toolchain, /aarch64-apple-darwin/);
  assert.match(toolchain, /x86_64-apple-darwin/);
  assert.match(toolchain, /x86_64-pc-windows-msvc/);
  assert.match(cargo, /^rust-version = "1\.88"$/m);
});

test("Orbit Save native icons derive reproducibly from the canonical SVG", async () => {
  const source = await read("apps/desktop/public/orbit-save.svg");
  const generator = await read("scripts/generate-orbit-save-icons.mjs");
  const manifest = JSON.parse(await read("package.json"));
  const config = JSON.parse(await read("apps/desktop/src-tauri/tauri.conf.json"));
  const workflow = await read(".github/workflows/ci.yml");

  assert.doesNotMatch(source, /<text[\s>]/i);
  assert.match(source, /viewBox="0 0 1024 1024"/);
  assert.match(generator, /node_modules\/\.bin\/tauri/);
  assert.match(generator, /--check/);
  assert.equal(manifest.scripts["icons:generate"], "node scripts/generate-orbit-save-icons.mjs");
  assert.equal(manifest.scripts["icons:verify"], "node scripts/generate-orbit-save-icons.mjs --check");
  for (const icon of config.bundle.icon) {
    await read(`apps/desktop/src-tauri/${icon}`);
  }
  assert.match(workflow, /npm ci[\s\S]*?npm run icons:verify[\s\S]*?npm run build --prefix apps\/desktop/);
});
