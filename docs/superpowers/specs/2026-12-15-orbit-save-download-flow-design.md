# Orbit Save identity and download flow

## Goal

Replace the current generic download identity and ambiguous search screen with the Orbit Save visual system. Make URL analysis the primary path, present media-specific download options after analysis, and retain title search as a secondary path.

## Scope

- Introduce the Orbit Save icon and visual identity across the React interface and native desktop icon assets.
- Support matched dark and light themes using one semantic token system.
- Redesign the primary screen around URL analysis, selected media, and available download options.
- Retain title, artist, album, and video search as a secondary route.
- Query the available formats for an analyzed media item and present download choices using real metadata where available.
- Preserve the existing download, progress, native dialog, and packaging flows unless the format-options contract needs an additive backend command.

## Product flow

### URL-first path

1. The default screen asks for a YouTube URL and explains that videos, Shorts, and playlists are accepted.
2. The primary action is `Analisar link`.
3. Analysis shows the selected media with thumbnail, title, channel, duration, and an action to replace the URL.
4. The app displays available download options grouped by audio and video. Each option shows the real format, bitrate or resolution, estimated size when supplied by the extractor, and a focused download action.
5. The primary download action names the selected output, such as `Salvar MP3` or `Salvar vídeo MP4`.
6. The destination defaults to Downloads. It remains visible and can be changed without resetting the selected media.
7. Playlist mode accepts only URLs and explains this before analysis.

### Secondary title-search path

1. A visible secondary control, `Pesquisar por título`, changes the input context without competing with the URL-first action.
2. The user searches by title, artist, album, or video.
3. Results display thumbnail, title, channel, and duration.
4. The user must select a result before format options appear. The product must not silently download the first title-search result.
5. The selected result joins the same media-details and download-options state used by a URL.

## Visual identity

### Orbit Save symbol

The symbol is a square application mark containing:

- a soft-cornered deep-violet field;
- an incomplete pale orbit;
- a central download arrow;
- a mint activity point.

The mark must remain legible at 16, 32, 128, 512, and 1024 pixels. It has no text inside the native icon. The same geometric symbol appears in the application header as a reusable UI mark.

### Tokens

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| Ink | `#2B2540` | `#201A3E` | primary text and dark surfaces |
| Orbit violet | `#5B47C4` | `#8C73EF` | primary actions, focus, selected controls |
| Signal mint | `#72E7D0` | `#72E7D0` | ready, success, active progress, subtle details |
| Cloud | `#F4F1FA` | `#17132D` | application background and quiet surfaces |
| Surface | `#FFFFFF` | `#272144` | cards, fields, selected-media blocks |

Violet is the only primary action color. Mint communicates real status and must not compete with primary actions. Both themes use the same hierarchy, radii, typography scale, focus treatment, and interaction states.

## Screen structure

1. Header: Orbit mark, Downloader Pro wordmark, short support copy, theme toggle, and a secondary title-search entry point.
2. Input panel: URL label, input, one primary `Analisar link` action, and helper text.
3. Selected-media panel: thumbnail, title, channel, duration, and `Trocar link`.
4. Download-options panel: All, Audio, and Video filters. Options display only metadata returned for the selected media.
5. Destination row: current folder and `Alterar pasta` action.
6. Download activity: queue/progress, speed, ETA, completion, and actionable errors.
7. Secondary search view: title input, result list, selection action, then the same selected-media and options panels.

## Data and backend contract

The current static download profiles remain valid fallback presets. Add an additive metadata/format-inspection command that accepts a resolved URL and returns the selected media metadata plus available format choices. Each option may include:

- extractor format identifier;
- container and codecs;
- audio bitrate or video resolution and frame rate;
- estimated or exact file size where provided;
- language and subtitles where available;
- whether video and audio are already combined or require merge.

The existing download command must accept a selected inspected option safely, or map that option to an existing profile where the chosen output requires transcoding. The new contract must validate extractor-provided identifiers at the trust boundary. Do not expose arbitrary command arguments to the frontend.

The existing title-search command remains a discovery mechanism. The interface must require an explicit result selection before inspecting formats or downloading.

## States and errors

- Empty: clear instruction for URL and a secondary title-search route.
- Analyzing/searching: disable conflicting actions, preserve field content, and show a contextual loading state.
- No results: explain that the query returned no media and offer correction.
- Invalid URL: show an inline message under the URL input with a retry path.
- Playlist with title search: explain before request that a playlist URL is required.
- Format inspection failure: retain selected media, explain the problem, and offer retry or link replacement.
- Download error: retain media, option, destination, and logs needed to retry.
- Completion: report final output location and retain a non-destructive way to start another download.

## Accessibility and interaction

- All fields have visible labels and explanatory helper text.
- One primary action exists for each state.
- Theme toggle, folder picker, result cards, option cards, and download controls are keyboard reachable with visible focus.
- Colors do not convey state alone. Use text and appropriate icons for ready, progress, error, and completion.
- Both themes meet WCAG AA contrast for normal text and primary controls.
- Loading, success, and error messages use accessible live regions without stealing focus.
- Motion remains subtle, respects reduced-motion preferences, and expresses state changes only.

## Native icon pipeline

Add a versioned master vector asset for Orbit Save. Generate or update every Tauri icon derivative used by the bundle configuration, including PNG, ICNS, ICO, and platform-specific assets. Native bundle validation must confirm that all configured icon files exist and are derived from the approved mark.

## Validation

- Component and behavior coverage for URL classification, title search selection, playlist URL restriction, format inspection, profile mapping, and download request validation.
- Visual review in Orbit light and dark themes at compact and desktop window widths.
- Keyboard and screen-reader checks for new controls and state changes.
- Frontend build, Rust tests, release-configuration tests, and workflow lint.
- Native icon and packaging verification for macOS Apple Silicon, macOS Intel, and Windows x64 before release.

## Out of scope

- A copy of the reference website's branding or visual design.
- Transcription features shown in the reference screenshots.
- Developer ID signing and notarization.
- Replacing the current download engine or changing its copyright and platform-policy responsibilities.
