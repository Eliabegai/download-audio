# Orbit Save identity and URL-first download flow Implementation Plan

> **For agentic workers:** Implement this plan feature by feature on the checked-out `main` branch. Do not create a worktree, push, tag, publish a release, or stage/commit the existing untracked `.superpowers/` directory.

**Goal:** Deliver the approved Orbit Save light/dark identity and a URL-first flow where direct URL analysis or an explicit title-search result selection produces real, safely downloadable media options.

**Architecture:** Keep the existing Tauri-to-Python process boundary, `yt-dlp` engine, progress events, native folder dialog, and portable runtime preparation. Add an additive `inspect_media` command that normalizes extractor metadata and constructs trusted download options; the selected option is re-derived and validated in Python immediately before it reaches `yt-dlp`. The React application becomes a URL/search state machine sharing one selected-media/options view, and the canonical SVG drives both the UI mark and all generated native icon derivatives.

**Tech Stack:** React 18 + TypeScript + Vite, Tauri v2 + Rust, Python + yt-dlp, Vitest + Testing Library, Python `unittest`, Node.js scripts, Tauri icon generator, GitHub Actions/actionlint.

---

- [ ] 1. Add the inspected-media contract and enforce selected-option downloads at the Python/Tauri boundary.
      In `src/tauri_bridge.py`, keep the legacy preview/search commands available, but add a direct-YouTube-URL inspection path that returns normalized title, thumbnail, channel, duration, media kind, and bounded audio/video option arrays. Build option identifiers only from the freshly extracted format list, including a backend-computed video-plus-audio selector where a video stream requires merging; show exact/estimated sizes only when yt-dlp supplied them. The download path must reject title text, reject a playlist without a URL, and re-inspect the supplied URL so a submitted `formatId` must match the newly generated trusted options before passing the backend-created selector to yt-dlp; no frontend string may become an arbitrary yt-dlp format expression.

      Preserve the four existing profile IDs as fallback choices. For legacy/profile downloads retain the existing retry-to-permissive-format behavior. In `src/functions_download.py`, add a narrowly scoped selected-format download helper that writes into the existing `audios`/`video` destination groups and retries alternate player clients without silently replacing the selected selector. Keep playlist downloads profile-based and URL-only, correcting the visible fallback MP3 quality to 192 kbps rather than changing `format_profiles.py`'s actual encoder quality.

      Add Rust serializable `InspectedMedia`/`InspectedFormat` payload structs, an `inspect_media` command that forwards only a trimmed URL and cookies to Python, and an optional selected-format field on `DownloadRequest`; register the new command without changing runtime discovery, portable payload handling, folder picker, or progress event names.

      Files: `src/tauri_bridge.py`, `src/functions_download.py`, `apps/desktop/src-tauri/src/lib.rs`, `test/test_tauri_bridge.py` (new)

      Verify: `./.venv/bin/python -m unittest discover -s test -p 'test_*.py'` passes mapper/validation cases for audio, combined-video, unavailable/malformed selections, profile fallback, title rejection, and playlist URL rejection. `cargo test --locked` from `apps/desktop/src-tauri` passes the existing runtime tests plus command-contract compilation. `npm run build` passes.

- [ ] 2. Add a canonical Orbit Save native-icon pipeline and regenerate every Tauri asset as a checked-in, reproducible set.
      Create `apps/desktop/public/orbit-save.svg` as the versioned source of truth: a text-free square with a soft-cornered deep-violet field, incomplete pale orbit, central download arrow, and mint activity point designed with safe margins for 16 through 1024 pixels. The UI mark must reference this exact file rather than a separately drawn brand asset.

      Add `scripts/generate-orbit-save-icons.mjs` that invokes the repository’s locked local Tauri CLI against the canonical SVG, writes `apps/desktop/src-tauri/icons/`, verifies every icon path configured in `tauri.conf.json` exists, and supports a check mode that regenerates then fails if the tracked derivative set differs. Add root `icons:generate` and `icons:verify` scripts. Regenerate and version the configured PNG, ICNS, ICO, Windows Store, Android, and iOS derivatives together; leave `tauri.conf.json`’s configured cross-platform icon list intact unless the generator requires an already-generated configured equivalent.

      Extend `test/release-config.test.mjs` to assert the canonical source, generator/check commands, and configured icon files exist. Add `npm run icons:verify` after `npm ci` in the existing release-guardrails job so CI proves the checked-in native assets derive from the canonical source before the Apple Silicon, Intel, and Windows release matrix packages them. Keep the recently added macOS runtime preparation and ad-hoc signing verification unchanged.

      Files: `apps/desktop/public/orbit-save.svg` (new), `scripts/generate-orbit-save-icons.mjs` (new), `package.json`, `apps/desktop/src-tauri/icons/**` (regenerated), `test/release-config.test.mjs`, `.github/workflows/ci.yml`, and, only if its direct paths need regeneration, `apps/desktop/src-tauri/tauri.conf.json`

      Verify: `npm run icons:generate` succeeds, `npm run icons:verify` leaves no icon diff, and `npm run test:release-config` passes. Run `sips -g pixelWidth -g pixelHeight` on the 32, 128, 256 (`128x128@2x`), and master PNGs; confirm the configured `.png`, `.icns`, and `.ico` files exist. Run the exact CI actionlint command: `docker run --rm --read-only -v "$PWD:/repo:ro" -w /repo rhysd/actionlint:1.7.7@sha256:887a259a5a534f3c4f36cb02dca341673c6089431057242cdc931e9f133147e9` and expect exit code 0.

- [ ] 3. Establish repeatable frontend behavior tests before replacing the current ambiguous Preview/Buscar flow.
      Add a desktop Vitest/jsdom configuration and a `test` script in `apps/desktop/package.json`, exposed as `npm run test:desktop` from the root `package.json`. Add Testing Library dependencies to the desktop manifest/lockfile and a test setup that mocks Tauri `invoke`, progress listeners, and the native folder dialog without requiring a desktop shell.

      Write `apps/desktop/src/App.test.tsx` against the observable Portuguese controls and mocked command payloads. Cover URL analysis calling `inspect_media`; search returning discovery cards without inspection/download; explicit result selection causing the selected URL to be inspected; playlist search being blocked with its URL requirement before a request; filter/option selection producing a request containing the inspected URL plus the selected option identifier; and output-folder/theme/progress state surviving the new layout. The tests must assert that no title-search request can cause a first-result download.

      Files: `package.json`, `apps/desktop/package.json`, `apps/desktop/package-lock.json`, `apps/desktop/vitest.config.ts` (new), `apps/desktop/src/test/setup.ts` (new), `apps/desktop/src/App.test.tsx` (new)

      Verify: `npm run test:desktop` passes all behavior tests. `npm run build` still runs `tsc && vite build` successfully.

- [ ] 4. Replace the desktop screen with the approved URL-first Orbit Save interaction while preserving download activity behavior.
      Rework `apps/desktop/src/App.tsx` around explicit entry modes and a shared selected-media state. The default URL panel uses the only primary action, **Analisar link**, and gives an inline invalid-URL/retry message without discarding the field. The secondary **Pesquisar por título** view submits discovery only; its cards expose title, channel, duration, thumbnail, and an explicit selection action that calls inspection. Do not render format choices or enable downloading until inspection succeeds. Keep playlist as a URL-only mode, explain that restriction before any title-search request, and retain its existing audio-profile fallback behavior instead of pretending a playlist has one video’s formats.

      Render selected media after either successful route with thumbnail, title, channel, duration, and a link-replacement action. For one media item, show backend-returned **Todos**, **Áudio**, and **Vídeo** filters and option cards with container/codecs, bitrate or resolution/FPS, exact or estimated size, and merge/subtitle/language details only if returned. Selecting a card determines a precise action label such as **Salvar MP3** or **Salvar vídeo MP4**. The download request must use the selected inspected media URL and option ID, preserve the selected media, option, destination, logs, and retry context on errors and completion, and continue using the existing `download-progress`/`download-complete` listeners and native folder picker. The destination row displays Downloads as the default without sending a literal `~/Downloads` path.

      Update `apps/desktop/src/styles.css` into the semantic Orbit token system from the approved design: violet is the sole primary/focus action color, mint is reserved for real ready/progress/success signals, and light/dark use their specified Cloud/Surface/Ink values. Build responsive compact and desktop layouts for the panel order in the specification, visible focus styles, labelled controls, status `aria-live` regions, non-color status text/icons, and reduced-motion-safe transitions. Add `apps/desktop/src/components/OrbitMark.tsx` (new) to render the same canonical SVG source as the header mark. Update the document theme-color values in `apps/desktop/index.html` to Orbit colors.

      Update `README.md`’s usage flow so it describes URL analysis, explicit title-result selection, real format choices, URL-only playlists, and the exact local launch command. Do not change the download engine, packaging scripts, signing configuration, or release workflow behavior in this step.

      Files: `apps/desktop/src/App.tsx`, `apps/desktop/src/styles.css`, `apps/desktop/src/components/OrbitMark.tsx` (new), `apps/desktop/src/App.test.tsx`, `apps/desktop/index.html`, `README.md`

      Verify: `npm run test:desktop` and `npm run build` pass. Run `npm run tauri:dev` from the repository root, then inspect the native window at compact and desktop widths in both theme settings: URL analysis reaches actual options, title search requires a selected result, playlist offers no title search, selected choices begin a validated download, and existing progress/speed/ETA/log rendering still updates. Stop the local process after review without building a release.

- [ ] 5. Run the complete local integration and visual review without a release or remote operation.
      From a clean staged-work review, confirm the only intended changes are the backend inspection contract, frontend/test harness and Orbit UI, canonical icon source/derivatives/generator, CI guard, README, and this plan. Explicitly leave `.superpowers/` untracked and unstaged. Do not invoke GitHub release workflows, `git push`, `git tag`, or any bundling command that contacts release infrastructure.

      Run the checked-in checks in dependency order, then launch the Tauri app for the manual behavior matrix. The live check uses a currently accessible URL selected by the tester; do not add network fixtures or commit downloaded media. Verify that an invalid URL remains editable with an inline error; an analyzed video or Short shows extractor-provided choices; a title query never exposes choices until a result is chosen; a playlist cannot begin from title search; a selected option produces the validated request; folder selection survives analysis; and both themes retain visible keyboard focus and legible ready/progress/error/completion messages. Record any extractor/network-only failure separately from deterministic test failures.

      Files: no production files beyond the changes above; `docs/superpowers/plans/2026-12-15-orbit-save-download-flow-implementation-plan.md` is the implementation record.

      Verify: run `npm run test:desktop`; `./.venv/bin/python -m unittest discover -s test -p 'test_*.py'`; `cargo test --locked` from `apps/desktop/src-tauri`; `npm run test:release-config`; `npm run icons:verify`; `npm run build`; the actionlint Docker command from item 2; and `git diff --check`, all with exit code 0. Launch locally with `npm run tauri:dev` from `/Users/eliabenextil/Projects/download-audio` and inspect both design and functionality before closing the app.

## Digest

| File | Block to change | Test/verification coverage |
| --- | --- | --- |
| `src/tauri_bridge.py` | URL helpers at `34-67`; `cmd_preview`/`cmd_search` at `89-181`; `cmd_download` at `184-264`; add inspection/selection normalization beside these command handlers. | New `test/test_tauri_bridge.py` exercises normalized metadata/options, title and playlist rejection, reinspection membership validation, and profile fallback. |
| `src/functions_download.py` | `_download_with_fallback` at `47-112`; `_base_opts` at `114-143`; `downloadAudio`/`downloadVideo`/`downloadPlaylist` at `146-203`. | Python unit tests distinguish profile fallback from selected-format retry behavior. |
| `apps/desktop/src-tauri/src/lib.rs` | response/request structs at `39-59`; Python JSON bridge at `488-529`; `preview_url`, `search_youtube`, `start_download`, and handler registration at `531-704`. | `cargo test --locked` passed today with 3 runtime tests; rerun after adding `inspect_media` and selected-format request wiring. |
| `apps/desktop/src/App.tsx` | Entire current single-component screen and handlers, `200-738`, including progress listeners, input/search/download handlers, and JSX. | New `App.test.tsx` covers URL analysis, explicit search selection, playlist restriction, selected-option request payload, theme/destination/progress retention. |
| `apps/desktop/src/styles.css` | Existing global tokens/layout/control/status rules, `1-784`. | Vite TypeScript build plus native-window visual keyboard/theme review at compact and desktop widths. |
| `apps/desktop/src/components/OrbitMark.tsx` | New reusable header mark that references `/orbit-save.svg`. | App behavior/build tests and visual comparison in both themes. |
| `apps/desktop/public/orbit-save.svg` | New versioned, text-free canonical Orbit mark. | `icons:verify` regenerates all derivatives from this exact source; visual check at 16/32/128/512/1024. |
| `scripts/generate-orbit-save-icons.mjs` | New local-CLI generator/check-mode wrapper. | `npm run icons:generate`, `npm run icons:verify`, release-config test, and CI guardrail. |
| `apps/desktop/src-tauri/icons/**` | Regenerated Tauri PNG, ICNS, ICO, Windows Store, Android, and iOS derivatives; configured bundle assets include `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.icns`, `icon.ico`. | `sips` dimension check, configured-file check, regeneration diff check; native packaging remains covered by the existing macOS arm64/x64 and Windows x64 release matrix. |
| `package.json`, `apps/desktop/package.json`, `apps/desktop/package-lock.json`, `apps/desktop/vitest.config.ts`, `apps/desktop/src/test/setup.ts` | Root scripts `4-12`; desktop scripts/dev dependencies `6-27`; new test configuration/setup. | `npm run test:desktop` and `npm run build`. |
| `test/release-config.test.mjs`, `.github/workflows/ci.yml` | Release static assertions beginning at `11`; guardrail job commands at `17-47`. | `npm run test:release-config` passed today with 20 tests; actionlint command passes after the icon reproducibility guard is added. |
| `apps/desktop/index.html`, `README.md` | Theme-color metadata at `4-16`; `## Fluxo de uso` at `165-184`. | Frontend build and manual `npm run tauri:dev` review. |

Baseline verification completed before planning: `npm run build` passed; `npm run test:release-config` passed all 20 tests; and `cargo test --locked` passed all 3 existing Rust tests. The current branch is `main`, one commit ahead of `origin/main`, with only the pre-existing untracked `.superpowers/` directory in `git status`.
