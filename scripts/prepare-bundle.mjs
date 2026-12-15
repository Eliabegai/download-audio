import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scripts = {
  win32: "prepare-windows-bundle.ps1",
  darwin: "prepare-macos-bundle.mjs",
};

if (!scripts[process.platform]) {
  console.log("prepare-bundle: ignorado (runtime portátil indisponível nesta plataforma).");
  process.exit(0);
}

const script = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  scripts[process.platform],
);

const result = process.platform === "win32"
  ? spawnSync(
      "powershell",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script],
      { stdio: "inherit" },
    )
  : spawnSync(process.execPath, [script], { stdio: "inherit" });

process.exit(result.status ?? 1);
