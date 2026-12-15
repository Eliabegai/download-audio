# Windows pip wheel CI fix

## Problem

The Windows portable-runtime job downloads the pinned pip 24.3.1 wheel but saves it as `pip-24.3.1-<sha256>.whl`. Pip interprets wheel metadata from the filename and rejects this renamed file before Tauri can build the Windows executable.

## Design

Keep the existing pinned URL, SHA-256 verification, retry behavior, and runtime cache. Save the wheel with its canonical filename, `pip-24.3.1-py3-none-any.whl`, so pip can parse and install it. Do not change dependency versions or the release workflow.

## Regression coverage

Add a release-configuration assertion for the exact `$pipWheel` cache assignment. The test must fail against the current hash-suffixed filename, then pass after the script uses the canonical filename.

## Validation

Run the release-configuration test suite, the repository test suite, and available workflow/static checks. The existing Windows GitHub Actions job remains the end-to-end verification because the portable Python runtime is Windows-specific.
