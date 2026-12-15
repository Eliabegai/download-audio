#!/usr/bin/env bash
set -euo pipefail

assets=(
  Downloader-Pro-macos-arm64.dmg
  Downloader-Pro-macos-x64.dmg
  Downloader-Pro-windows-x64.exe
)

if [[ "${1:-}" == "--list" ]]; then
  for asset in "${assets[@]}"; do
    printf '%s\n%s.sha256\n' "$asset" "$asset"
  done
  exit 0
fi

release_dir="${1:?usage: verify-release-artifacts.sh <release-directory>}"
expected_count=$((${#assets[@]} * 2))
actual_count=$(find "$release_dir" -type f | wc -l | tr -d ' ')
test "$actual_count" = "$expected_count"

for asset in "${assets[@]}"; do
  manifest="$asset.sha256"
  test -f "$release_dir/$asset"
  test -f "$release_dir/$manifest"

  actual_hash=$(shasum -a 256 "$release_dir/$asset" | awk '{print $1}')
  manifest_line=$(cat "$release_dir/$manifest")
  manifest_line=${manifest_line%$'\r'}
  manifest_hash=${manifest_line%% *}
  manifest_name=${manifest_line#"$manifest_hash"}
  manifest_name=${manifest_name#"${manifest_name%%[![:space:]]*}"}
  manifest_name=${manifest_name#\*}

  [[ "$manifest_hash" =~ ^[0-9a-f]{64}$ ]]
  test "$actual_hash" = "$manifest_hash"
  test "$manifest_name" = "$asset"
done
