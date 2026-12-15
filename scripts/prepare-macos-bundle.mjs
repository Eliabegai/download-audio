import { createHash } from "node:crypto";
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { pipeline } from "node:stream/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createGunzip } from "node:zlib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const resources = path.join(root, "apps", "desktop", "src-tauri", "resources");
const cache = path.join(process.env.RUNNER_TEMP || "/tmp", "downloader-pro-macos-bundle");
const target = process.env.TAURI_TARGET || (process.arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin");

const runtimes = {
  "aarch64-apple-darwin": {
    python: {
      url: "https://github.com/astral-sh/python-build-standalone/releases/download/20250317/cpython-3.12.9%2B20250317-aarch64-apple-darwin-install_only.tar.gz",
      sha256: "7c7fd9809da0382a601a79287b5d62d61ce0b15f5a5ee836233727a516e85381",
    },
    node: {
      url: "https://nodejs.org/dist/v22.14.0/node-v22.14.0-darwin-arm64.tar.gz",
      sha256: "e9404633bc02a5162c5c573b1e2490f5fb44648345d64a958b17e325729a5e42",
    },
    ffmpeg: {
      url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-darwin-arm64.gz",
      sha256: "8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa",
    },
  },
  "x86_64-apple-darwin": {
    python: {
      url: "https://github.com/astral-sh/python-build-standalone/releases/download/20250317/cpython-3.12.9%2B20250317-x86_64-apple-darwin-install_only.tar.gz",
      sha256: "1ee1b1bb9fbce5c145c4bec9a3c98d7a4fa22543e09a7c1d932bc8599283c2dc",
    },
    node: {
      url: "https://nodejs.org/dist/v22.14.0/node-v22.14.0-darwin-x64.tar.gz",
      sha256: "6698587713ab565a94a360e091df9f6d91c8fadda6d00f0cf6526e9b40bed250",
    },
    ffmpeg: {
      url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-darwin-x64.gz",
      sha256: "929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106",
    },
  },
};

const runtime = runtimes[target];
if (!runtime) throw new Error(`Unsupported macOS Tauri target: ${target}`);

function run(command, args, options = {}) {
  const { allowedStatuses = [0], ...spawnOptions } = options;
  const result = spawnSync(command, args, { stdio: "inherit", ...spawnOptions });
  if (!allowedStatuses.includes(result.status)) throw new Error(`${command} failed with ${result.status ?? "an unknown error"}`);
}

function digest(file) {
  const hash = createHash("sha256");
  hash.update(readFileSync(file));
  return hash.digest("hex");
}

async function download(input, name) {
  mkdirSync(cache, { recursive: true });
  const file = path.join(cache, `${name}-${input.sha256}`);
  if (!existsSync(file) || digest(file) !== input.sha256) {
    rmSync(file, { force: true });
    const response = await fetch(input.url);
    if (!response.ok || !response.body) throw new Error(`Could not download ${input.url}: HTTP ${response.status}`);
    await pipeline(response.body, createWriteStream(file));
  }
  if (digest(file) !== input.sha256) throw new Error(`SHA-256 mismatch for ${input.url}`);
  return file;
}

function copyPythonSources() {
  const dest = path.join(resources, "src");
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(path.join(root, "src"))) {
    if (entry.endsWith(".py")) copyFileSync(path.join(root, "src", entry), path.join(dest, entry));
  }
}

function copySingleFile(source, destination) {
  mkdirSync(path.dirname(destination), { recursive: true });
  copyFileSync(source, destination);
  run("chmod", ["755", destination]);
}

async function main() {
  const [pythonArchive, nodeArchive, ffmpegArchive] = await Promise.all([
    download(runtime.python, "python.tar.gz"),
    download(runtime.node, "node.tar.gz"),
    download(runtime.ffmpeg, "ffmpeg.gz"),
  ]);
  const python = path.join(resources, "python");
  const bin = path.join(resources, "bin");
  rmSync(python, { recursive: true, force: true });
  rmSync(bin, { recursive: true, force: true });
  mkdirSync(resources, { recursive: true });
  run("tar", ["-xzf", pythonArchive, "-C", resources]);
  const nodeExtract = path.join(cache, `node-${target}`);
  rmSync(nodeExtract, { recursive: true, force: true });
  mkdirSync(nodeExtract, { recursive: true });
  run("tar", ["-xzf", nodeArchive, "-C", nodeExtract]);
  const nodeRoot = readdirSync(nodeExtract).find((entry) => statSync(path.join(nodeExtract, entry)).isDirectory());
  if (!nodeRoot) throw new Error("Node archive has no top-level directory");
  copySingleFile(path.join(nodeExtract, nodeRoot, "bin", "node"), path.join(bin, "node"));
  mkdirSync(bin, { recursive: true });
  await pipeline(createReadStream(ffmpegArchive), createGunzip(), createWriteStream(path.join(bin, "ffmpeg")));
  run("chmod", ["755", path.join(bin, "ffmpeg")]);
  copyPythonSources();
  run(path.join(python, "bin", "python3"), ["-m", "pip", "install", "--require-hashes", "-r", path.join(root, "requirements.windows.lock")]);
  run(path.join(python, "bin", "python3"), ["-c", "import yt_dlp; print(yt_dlp.version.__version__)"], { env: { ...process.env, PYTHONNOUSERSITE: "1" } });
  run(path.join(python, "bin", "python3"), [path.join(resources, "src", "tauri_bridge.py")], { allowedStatuses: [2], env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, PYTHONNOUSERSITE: "1" } });
  writeFileSync(path.join(resources, ".runtime-pins"), `${target}\n${runtime.python.sha256}\n${runtime.node.sha256}\n${runtime.ffmpeg.sha256}\n`);
  console.log(`macOS ${target} runtime prepared in ${resources}`);
}

await main();
