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
