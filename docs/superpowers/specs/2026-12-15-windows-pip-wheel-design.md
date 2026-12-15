# Windows pip wheel CI fix

## Problem

The Windows portable-runtime job downloads the pinned pip 24.3.1 wheel but saves it as `pip-24.3.1-<sha256>.whl`. Pip interprets wheel metadata from the filename and rejects this renamed file before Tauri can build the Windows executable.

## Design

Keep the existing pinned URL, SHA-256 verification, retry behavior, and runtime cache. Save the wheel with its canonical filename, `pip-24.3.1-py3-none-any.whl`, so pip can parse and install it. Do not change dependency versions or the release workflow.

## Regression coverage

Add a release-configuration assertion for the exact `$pipWheel` cache assignment. The test must fail against the current hash-suffixed filename, then pass after the script uses the canonical filename.

## Validation

Run the release-configuration test suite, the repository test suite, and available workflow/static checks. The existing Windows GitHub Actions job remains the end-to-end verification because the portable Python runtime is Windows-specific.

## Follow-up: runner-independent hashing

The release preflight executes the script through the Node wrapper, where `Get-FileHash` is unavailable even though the guardrail job exposes that cmdlet. Use a streaming SHA-256 helper built on `System.Security.Cryptography.SHA256` and `System.IO.File.OpenRead` for both cached downloads and the requirements lock. This keeps Windows PowerShell 5.1 compatibility, works in PowerShell 7, avoids loading large runtime archives into memory, and preserves every pinned hash check.

## Follow-up: verifier script availability

Artifact verification jobs start with an empty workspace. Both `verify-release-artifacts` and `publish-release` must check out the immutable candidate SHA before invoking `scripts/verify-release-artifacts.sh`. The checkout must disable persisted credentials and precede artifact download and verification.

## Follow-up: cross-platform checksum manifests

PowerShell writes the Windows checksum manifest with CRLF. Bash command substitution removes the newline but preserves the trailing carriage return, so the literal asset-name comparison fails. Remove one trailing `\r` before parsing while retaining exact hash and filename checks. Cover the behavior with a real CRLF fixture. Upgrade artifact upload and download actions to their Node 24 majors to remove the deprecation warnings.

## Follow-up: annotated tag identity

Each GitHub Actions job starts with a fresh Git configuration. The identity configured while creating the candidate commit is unavailable in the later promotion job, but an annotated tag requires a tagger identity. Configure the official `github-actions[bot]` name and noreply address immediately before creating the release tag.
