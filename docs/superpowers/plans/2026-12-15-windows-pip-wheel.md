# Windows pip Wheel Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Make the Windows portable-runtime job install the pinned pip wheel successfully.

**Architecture:** Preserve the existing download, hash verification, and pip bootstrap flow. Change only the cached wheel filename and add a static regression assertion that rejects hash-suffixed wheel names.

**Tech Stack:** PowerShell, Node.js test runner, GitHub Actions

---

### Task 1: Preserve the canonical pip wheel filename

**Files:**
- Modify: `test/release-config.test.mjs:85`
- Modify: `scripts/prepare-windows-bundle.ps1:89`

- [x] **Step 1: Write the failing regression assertion**

Add this assertion after the existing pip wheel URL assertion:

```js
assert.match(
  prepareScript,
  /\$pipWheel = Join-Path \$Cache "pip-24\.3\.1-py3-none-any\.whl"/,
);
```

- [x] **Step 2: Run the focused test and verify RED**

Run: `npm run test:release-config`

Expected: FAIL because the current assignment contains `$PipWheelHash` instead of the canonical wheel tags.

- [x] **Step 3: Apply the minimal production fix**

Replace the cache assignment with:

```powershell
$pipWheel = Join-Path $Cache "pip-24.3.1-py3-none-any.whl"
```

Keep `Get-File $PipWheelUrl $pipWheel $PipWheelHash` unchanged so every cached or downloaded file remains SHA-256 verified.

- [x] **Step 4: Run tests and verify GREEN**

Run: `npm run test:release-config`

Expected: all release-configuration tests pass.

Run: `npm run build --prefix apps/desktop`

Expected: frontend build completes successfully.

Run: `git diff --check`

Expected: no output and exit code 0.

- [x] **Step 5: Commit the fix**

```bash
git add scripts/prepare-windows-bundle.ps1 test/release-config.test.mjs docs/superpowers/plans/2026-12-15-windows-pip-wheel.md
git commit -m "fix(ci): preserve canonical pip wheel name"
```

### Task 2: Remove the unavailable hashing cmdlet

**Files:**
- Modify: `test/release-config.test.mjs:89-102`
- Modify: `scripts/prepare-windows-bundle.ps1:23-64`

- [x] **Step 1: Require runner-independent SHA-256 hashing**

Assert that the script defines `Get-Sha256`, opens files as streams, uses it for downloads and the requirements lock, and contains no `Get-FileHash` references.

- [x] **Step 2: Verify the regression test fails**

Run: `npm run test:release-config`

Expected: FAIL because `Get-Sha256` does not exist.

- [x] **Step 3: Implement streaming SHA-256 hashing**

Use `System.Security.Cryptography.SHA256.Create()` with `System.IO.File.OpenRead()`, dispose both objects in `finally`, and replace both `Get-FileHash` calls.

- [x] **Step 4: Verify the test suite passes**

Run: `npm run test:release-config`

Expected: all 16 tests pass.

### Task 3: Make verifier scripts available in artifact jobs

**Files:**
- Modify: `test/release-config.test.mjs:267-304`
- Modify: `.github/workflows/create-release.yml:121-188`

- [x] **Step 1: Add failing checkout assertions**

Require both artifact-verification jobs to depend on `prepare-release-candidate`, check out its `release_sha` without persisted credentials, and perform checkout before downloading artifacts.

- [x] **Step 2: Verify the regression tests fail**

Run: `npm run test:release-config`

Expected: FAIL because neither job checks out the repository.

- [x] **Step 3: Check out the immutable candidate**

Add `actions/checkout@v5` with `ref: ${{ needs.prepare-release-candidate.outputs.release_sha }}` and `persist-credentials: false` to `verify-release-artifacts` and `publish-release`.

- [x] **Step 4: Verify the release configuration**

Run: `npm run test:release-config`

Expected: all 17 tests pass.

### Task 4: Accept Windows checksum line endings

**Files:**
- Modify: `test/release-config.test.mjs:47-62,283-284,307-335`
- Modify: `scripts/verify-release-artifacts.sh:28-29`
- Modify: `.github/workflows/release.yml:85`
- Modify: `.github/workflows/create-release.yml:132,184`

- [x] **Step 1: Reproduce the CRLF failure**

Write the Windows checksum fixture with `\r\n` and run `npm run test:release-config`.

Expected: the verifier test fails with exit code 1.

- [x] **Step 2: Normalize the trailing carriage return**

Remove one trailing `\r` from the manifest line before parsing the hash and literal filename.

- [x] **Step 3: Require Node 24 artifact actions**

Update regression assertions to require `actions/upload-artifact@v7` and `actions/download-artifact@v8`, then confirm they fail against the old workflow versions.

- [x] **Step 4: Upgrade artifact actions and verify**

Update both workflows and run `npm run test:release-config`.

Expected: all 17 tests pass.

### Task 5: Configure the annotated tag identity

**Files:**
- Modify: `test/release-config.test.mjs:287-304`
- Modify: `.github/workflows/create-release.yml:166-172`

- [x] **Step 1: Add a failing tagger identity test**

Slice the promotion job and require the official GitHub Actions bot name and noreply email to appear before the annotated tag command.

- [x] **Step 2: Verify the regression test fails**

Run: `npm run test:release-config`

Expected: FAIL because the promotion runner has no Git identity configuration.

- [x] **Step 3: Configure the tagger identity**

Add `git config user.name "github-actions[bot]"` and `git config user.email "41898282+github-actions[bot]@users.noreply.github.com"` immediately before `git tag -a`.

- [x] **Step 4: Verify the release configuration**

Run: `npm run test:release-config`

Expected: all 18 tests pass.
