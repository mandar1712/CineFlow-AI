# Changelog

All notable changes to CineFlow AI are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- Rendering no longer fails when the installed FFmpeg has no `drawtext` filter: titles are left out with a warning.
- Cancelling a render (and shutting down during one) now stops FFmpeg immediately on Linux and macOS as well.

### Changed

- CI installs a full static FFmpeg build on Linux and checks for `drawtext` before running the tests.

## [1.0.0] — 2026-12-01

First public release. CineFlow AI was built in seven phases; this release contains all of them.

### Added

- **Phase 7 — looks, effects and desktop app**
  - Colour looks (warm, cool, vintage, noir, teal & orange), vignette and film grain, rendered by FFmpeg in previews and
    exports, and an editable **Look & finish** panel in the editing plan.
  - Transitions: wipe left/right, circle reveal and flash to white; the director understands them in instructions.
  - Four templates: Golden Hour, Retro Film, Noir Story and Blockbuster Trailer (ten in total).
  - Optional AI director using Anthropic Claude through the local server: off by default, requires an API key and
    explicit consent, shows exactly what is sent, validates every AI answer against a fixed vocabulary, and falls back to
    the rule-based director.
  - Desktop app window (Edge/Chrome app mode) that stops CineFlow when closed, clean shutdown that cancels running
    renders, a Windows icon and a Desktop shortcut script.
  - Settings and saved presets stored in the project folder, shared by the app window and browsers.
  - Bundled Inter font as a fallback for titles on systems without a suitable system font.
- **Phase 6 — preview and export workflow**
  - Draft preview rendered by the same pipeline as the export, with a synced timeline playhead.
  - Export history, download, show in Explorer and delete; error boundaries with *Copy details*; disk, memory and FFmpeg
    checks; below-normal FFmpeg priority; `CineFlow.cmd` launcher.
- **Phase 5 — FFmpeg renderer**
  - Chunked rendering with frame-exact timing: Ken Burns, zoom and pan motion, crossfade, fade-through-black, zoom, slide
    and blur transitions, letterbox, titles, colour adjustments, video and music fades; H.264/AAC MP4 output with
    progress, a one-at-a-time queue and safe cancellation.
- **Phase 4 — music analysis**
  - Tempo estimate, beat tracking, energy sections and drop detection with confidence levels; beat-synced plans with
    strict, relaxed and cinematic modes; waveform and energy views; align and snap cuts to beats.
- **Phase 3 — rule-based director**
  - Instruction parser that reports unsupported and ambiguous requests, a planner producing validated plans, and an
    editable timeline (durations, transitions, motion, order, section regeneration).
- **Phase 2 — local backend**
  - Express server on `127.0.0.1` with project folders on disk, streaming uploads, FFprobe validation, thumbnails,
    duplicate and missing-file detection, and the editing-plan schema and validation.
- **Phase 1 — interface**
  - Dashboard, guided ten-step project workflow, photo and music import, output and style settings, templates, presets
    and settings.

### Changed

- Render-time guidance in the app now reflects measurements: about 2× the video length for a plain 1080p edit, several
  times longer with looks, vignette and film grain.

### Security

- Localhost-only server with host-header and client-header checks, shell-free FFmpeg execution, generated file names,
  validated plans, and server-side handling of the optional API key. See [SECURITY.md](SECURITY.md).

[Unreleased]: https://github.com/mandar1712/CineFlow-AI/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/mandar1712/CineFlow-AI/releases/tag/v1.0.0
