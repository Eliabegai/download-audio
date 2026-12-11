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

test("release workflow builds native platform artifacts before publishing", async () => {
  const workflow = await read(".github/workflows/release.yml");

  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /tags:\s*\n\s*- "v\[0-9\]\+\.\[0-9\]\+\.\[0-9\]\+"/);
  assert.match(workflow, /runner: macos-14/);
  assert.match(workflow, /target: aarch64-apple-darwin/);
  assert.match(workflow, /runner: macos-13/);
  assert.match(workflow, /target: x86_64-apple-darwin/);
  assert.match(workflow, /runner: windows-latest/);
  assert.match(workflow, /target: x86_64-pc-windows-msvc/);
  assert.match(workflow, /node scripts\/prepare-bundle\.mjs/);
  assert.match(workflow, /node scripts\/attach-portable\.mjs/);
  assert.match(workflow, /shasum -a 256/);
  assert.match(workflow, /Get-FileHash/);
  assert.match(workflow, /needs: build/);
  assert.match(workflow, /actions\/download-artifact@v5/);
  assert.match(workflow, /softprops\/action-gh-release@v2/);
});

test("Windows portable attachment follows an explicit native target", async () => {
  const attachScript = await read("scripts/attach-portable-payload.py");

  assert.match(attachScript, /os\.environ\.get\("TAURI_TARGET"\)/);
  assert.match(attachScript, /TARGET_DIR/);
});

test("macOS builds have a tracked Tauri resource directory", async () => {
  const resource = await read("apps/desktop/src-tauri/resources/README.md");

  assert.match(resource, /portátil/i);
});

test("documentation explains versioned releases and unsigned-install warnings", async () => {
  const readme = await read("README.md");

  assert.match(readme, /git tag vX\.Y\.Z/);
  assert.match(readme, /git push origin vX\.Y\.Z/);
  assert.match(readme, /Gatekeeper/);
  assert.match(readme, /SmartScreen/);
  assert.match(readme, /sem assinatura/i);
});
