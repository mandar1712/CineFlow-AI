<div align="center">

<img src="public/cineflow.svg" width="72" alt="CineFlow AI logo" />

# CineFlow AI

**Upload your photos. Add your music. Describe your vision. CineFlow creates your video.**

A Windows-first desktop studio that turns photos and a music track into a cinematic, beat-synced MP4. Describe the edit in
plain English, review and fine-tune an automatically generated timeline, preview it, and export. Everything runs locally
with FFmpeg — no account, no cloud upload and no paid API required.

[![CI](https://github.com/mandar1712/CineFlow-AI/actions/workflows/ci.yml/badge.svg)](https://github.com/mandar1712/CineFlow-AI/actions/workflows/ci.yml)
![Version](https://img.shields.io/badge/version-1.0.0-e3ab6d)
![Node](https://img.shields.io/badge/node-%E2%89%A520.12-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)
![FFmpeg](https://img.shields.io/badge/FFmpeg-7%2B-007808?logo=ffmpeg&logoColor=white)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078d4?logo=windows&logoColor=white)

<img src="docs/screenshots/06-timeline.png" alt="CineFlow AI editing plan: sections, clips, transitions, beat markers and the clip inspector" width="100%" />

</div>

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Testing and quality](#testing-and-quality)
- [Configuration](#configuration)
- [Performance and limitations](#performance-and-limitations)
- [Roadmap](#roadmap)
- [Security](#security) · [Contributing](#contributing) · [Changelog](CHANGELOG.md) · [License](#license)

## Features

**A guided ten-step workflow** — project details, photos, music, output, style, director instructions, analysis, editing
plan, preview and export, with a readiness check at every step and automatic saving.

**Custom AI Director (rule-based, runs offline).** Write instructions such as *“start slowly with warm golden tones, build
up gradually, then a beat drop at 0:10 with flashes to white”*. The director shows live what it understood and flags every
sentence it cannot act on as *not supported*, *needs attention* or *note* — nothing is silently ignored.
[See what it understands →](docs/USER_GUIDE.md#what-the-director-understands)

**Music analysis.** Tempo estimate, beat positions, quiet/loud sections and the most likely drop, shown on a waveform with
a confidence level. Cuts can follow the beat strictly, loosely, or ignore it.

**Editable timeline.** Sections (opening, build-up, drop, ending), clips with thumbnails, transitions, beat markers and the
music's energy. Change durations, transitions, motion and order; regenerate one section; snap cuts to beats. Every edit
is validated.

**Real rendering with FFmpeg.** Ken Burns, zoom and pan motion; crossfade, fade through black, flash to white, zoom,
slide, wipe, circle and blur transitions; colour looks (warm, cool, vintage, noir, teal & orange); vignette, film grain,
letterbox; animated titles; video and music fades. Output is H.264/AAC MP4 at 720p or 1080p in 9:16, 16:9 or 1:1.

**Preview with the same renderer.** A fast low-resolution draft of exactly what will be exported, with a playhead on the
timeline.

**Desktop app.** `CineFlow.cmd` opens CineFlow in its own window; closing it stops the app. Optional Desktop shortcut with
an icon.

**10 built-in templates**, reusable presets, export history, and an **optional** AI director (Anthropic Claude) that is off
by default, needs your own API key and explicit consent, and never sees your photos or music.

## Screenshots

All screenshots are of the real application. The photos are computer-generated landscape images and the music is a
synthesized track, created for these screenshots.

| | |
| --- | --- |
| <img src="docs/screenshots/01-dashboard.png" alt="Dashboard" /><br>**Dashboard** — recent projects and progress | <img src="docs/screenshots/02-templates.png" alt="Templates" /><br>**Templates** — ten starting points |
| <img src="docs/screenshots/03-photos.png" alt="Photo import" /><br>**Photos** — import, order and checks | <img src="docs/screenshots/04-director.png" alt="Director instructions" /><br>**Director** — plain-English instructions, read live |
| <img src="docs/screenshots/05-music-analysis.png" alt="Music analysis" /><br>**Music analysis** — tempo, beats, sections, drop | <img src="docs/screenshots/07-look-and-finish.png" alt="Look and finish" /><br>**Look & finish** — colour look, vignette, grain |
| <img src="docs/screenshots/08-preview.png" alt="Preview" /><br>**Preview** — draft render with a synced playhead | <img src="docs/screenshots/09-export.png" alt="Render and export" /><br>**Export** — 1080p MP4 and history (local path blurred) |
| <img src="docs/screenshots/10-settings.png" alt="Settings" /><br>**Settings** — optional AI director, system status (local path blurred) | <img src="docs/screenshots/output-frames.jpg" alt="Frames from an exported video" /><br>**Output** — four frames from the exported 1080p video: title, a crossfade, motion, night scene |

## Quick start

### Requirements

| | |
| --- | --- |
| OS | Windows 10/11 (macOS and Linux should work but are not the primary target) |
| [Node.js](https://nodejs.org/) | 20.12 or newer (developed with Node 26 and npm 11) |
| [FFmpeg and FFprobe](https://ffmpeg.org/download.html) | **7.0 or newer**, a full build (with `drawtext` for titles — the gyan.dev and BtbN builds have it), on `PATH` or set in `.env` (developed with 9.0.2) |
| Browser | Microsoft Edge (included with Windows) or Google Chrome |
| Memory | 8 GB RAM is enough; renders use about 650 MB |

On Windows, FFmpeg can be installed with `winget install --id Gyan.FFmpeg`. Check it with `ffmpeg -version`.

### Install and run

```bash
git clone https://github.com/mandar1712/CineFlow-AI.git
cd CineFlow-AI
npm install
npm run app
```

`npm run app` builds the interface (first time only), starts the local server and opens CineFlow in its own window.
**Closing the window stops CineFlow.** On Windows you can also double-click **`CineFlow.cmd`**, and
`npm run shortcut` creates a *CineFlow AI* shortcut on your Desktop.

### Development

```bash
npm run dev        # backend (auto-restart) + Vite dev server with hot reload → http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Backend and frontend with hot reload |
| `npm run app` | Desktop launcher (build if needed, server, app window). `-- --build` rebuilds, `-- --browser` uses the default browser |
| `npm start` | Backend only; serves the built interface at http://localhost:5174 |
| `npm run build` | Production build of the interface into `dist/` |
| `npm test` | All tests (Node test runner; uses FFmpeg and synthetic media) |
| `npm run lint` | ESLint |
| `npm run shortcut` | Create a Desktop shortcut (`-- --dir "<folder>"` for another folder) |

## How it works

1. **Create a project** from scratch or from a template, then add photos (JPEG, PNG, WebP) and one music track (MP3, WAV,
   M4A/AAC, OGG, FLAC). Files are validated with FFprobe and copied into the project folder under generated names.
2. **Describe the edit** with style settings and free-text instructions. The rule-based director parses them into
   structured directives and shows its reading as you type.
3. **Analyse the music.** Spectral-flux onsets, an autocorrelation tempo estimate and dynamic-programming beat tracking
   produce beats, energy sections and a likely drop — all reported as estimates with a confidence level.
4. **Generate the editing plan.** The planner times the sections, distributes your photos in order, shapes the clip
   lengths, snaps cuts to beats, and chooses transitions, motion, look, fades and titles. The result is a JSON plan that
   must pass `validatePlan()` before it is saved, edited, previewed or rendered.
5. **Edit, preview and export.** Timeline edits are validated; the preview and the export are rendered from the same plan
   by the same FFmpeg pipeline.

Full walkthrough, instruction vocabulary and troubleshooting: **[docs/USER_GUIDE.md](docs/USER_GUIDE.md)**.

## Technology stack

| Layer | Technology |
| --- | --- |
| Interface | React 19, Vite 8, plain CSS (no UI framework), hash router and stores built on `useSyncExternalStore` |
| Local server | Node.js, Express 5, bound to `127.0.0.1` only |
| Media | FFmpeg / FFprobe (spawned with argument arrays, never a shell) |
| Shared logic | Plain JavaScript modules used by both sides: plan schema and validation, director parser and planner, timeline edits, music analysis, FFmpeg filter-graph builder |
| Music analysis | Custom DSP in JavaScript (FFT, onsets, tempo, beat tracking) in a worker thread |
| Storage | JSON files and media in a project folder (atomic writes, per-project locks) |
| Optional AI | Anthropic SDK (`@anthropic-ai/sdk`), server side only, off by default |
| Quality | Node test runner, ESLint, GitHub Actions on Windows and Linux |

Runtime dependencies are deliberately few: React, Express and the Anthropic SDK.

## Architecture

```mermaid
flowchart LR
  subgraph UI["App window (React)"]
    Steps["10-step workflow"] --> Stores["Stores: projects, plans, preview, render"]
    Steps --> SharedUI["shared/: parser, plan edits, validation"]
  end
  Stores -- "HTTP /api, 127.0.0.1 only" --> API["Express API"]
  subgraph Server["Local server (Node.js)"]
    API --> Repo[("Project folder: JSON + media")]
    API --> Import["Media import"]
    API --> Analysis["Music analysis worker"]
    API --> Director["Director: rule-based / optional AI"]
    API --> Render["Render queue: preview and export"]
  end
  Import --> FF["FFmpeg / FFprobe"]
  Analysis --> FF
  Render --> FF
  Director -. "optional, with consent" .-> Claude["Anthropic API"]
```

The interface never touches files directly; the server owns media records and validates every plan. Rendering is split
into chunk passes of up to eight clips plus a final pass, which keeps FFmpeg at roughly 650 MB however long the video is
and gives exactly the same frames as a single graph.

Details — components, data layout, API reference, rendering pipeline and design decisions:
**[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

```
shared/     Plan schema and validation, director (parser, planner, edits), music analysis, render graphs, templates
server/     Express app, routes, services (projects, media, director, AI, analysis), render queue, launcher support
src/        React interface: pages, workflow steps, timeline, preview, export, stores and API client
scripts/    Dev runner, desktop launcher, app-window helper, shortcut creator
tests/      Unit, integration and rendering tests (synthetic media only)
docs/       Architecture, user guide, screenshots
```

## Testing and quality

```bash
npm run lint && npm run build && npm test
```

The test suite uses only synthetic media (generated with FFmpeg or in code) and temporary folders:

- **Unit** — plan validation, project model, output settings, templates, preferences merge.
- **Director** — instruction parsing, planner invariants across every style, speed, transition and template, timeline
  edits (including randomised edit sequences), beat snapping, and validation of AI answers against the fixed vocabulary.
- **Music analysis** — tempo, beats, drops and confidence on synthetic signals with known answers.
- **Rendering** — filter-graph construction, and real FFmpeg renders whose frames are sampled to prove that transitions,
  fades, letterbox, looks, vignette and grain are actually rendered; effects are measured on raw pixels.
- **Server** — API behaviour, security checks (host header, client header, path traversal), uploads, render queue and
  cancellation, and the optional AI director against a local mock of the Anthropic API (consent, what is sent, invalid
  and malicious answers, fallback).
- **Launcher** — app-window detection and argument handling.

GitHub Actions runs lint, build and the full suite on Windows and Linux for every push and pull request.

## Configuration

Copy `.env.example` to `.env` (git-ignored). Nothing is required; the defaults work.

| Variable | Default | Purpose |
| --- | --- | --- |
| `CINEFLOW_SERVER_PORT` | `5174` | Local server port |
| `CINEFLOW_DATA_DIR` | `./storage` | Project folder (projects, media, renders, preferences) |
| `FFMPEG_PATH`, `FFPROBE_PATH` | from `PATH` | FFmpeg and FFprobe executables |
| `CINEFLOW_FONT_FILE` | system font, then bundled Inter | Font for titles |
| `AI_PROVIDER`, `ANTHROPIC_API_KEY` | off | Optional AI director — see the [user guide](docs/USER_GUIDE.md#optional-ai-director) |
| `AI_MODEL`, `AI_EFFORT`, `AI_TIMEOUT_MS` | `claude-opus-5-5`, `medium`, `120000` | AI director tuning |

## Performance and limitations

Measured on the development PC with the screenshot project (20 s, 1920×1080, 12 photos, motion, transitions, title, music):

| Render | Time |
| --- | --- |
| Without colour look, vignette or film grain | 44 s (about 2.2× the video length) |
| With warm look, vignette and film grain | 184 s and 244 s in two runs (about 9–12×) |
| Draft preview (360 px on the short edge) | seconds to about a minute |

The whole-video effects are the main cost and the first candidate for optimisation. Known limitations:

- The director cannot see photo content (it keeps your order and cannot pick “the best shot”) and only understands the
  documented vocabulary; everything else is reported, not guessed.
- Beat detection is approximate and tuned for music with a clear beat; unclear beats fall back to time-based pacing.
- Photos only (no video clips); HEIC photos are not supported.
- One render at a time by design. Not a stand-alone installer: Node.js and FFmpeg must be installed.
- Running the whole editor in a browser (no server) was evaluated with FFmpeg compiled to WebAssembly and not adopted
  because it was far too slow — see [ARCHITECTURE.md](docs/ARCHITECTURE.md#evaluated-in-browser-rendering-not-adopted).
- The optional AI director has been tested against a mock of the Anthropic API, not against the live service.

## Roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Dashboard, guided workflow, uploads, output and style settings, templates, settings | ✅ Done |
| 2 | Local backend, project folders on disk, FFprobe validation, plan schema and validation | ✅ Done |
| 3 | Rule-based director: instruction parsing, honest reporting, editable timelines | ✅ Done |
| 4 | Music analysis: tempo, beats, energy, drop, waveform, beat sync modes | ✅ Done |
| 5 | FFmpeg renderer: motion, transitions, titles, music, MP4 export with progress and cancel | ✅ Done |
| 6 | Preview, export history, error handling, Windows and 8 GB RAM optimisation | ✅ Done |
| 7 | Looks and effects, new transitions and templates, optional AI director, desktop app window | ✅ Done |

Ideas for the future: a stand-alone installer bundling Node.js and FFmpeg (for example with Tauri), faster effects,
per-clip looks, video clips, and project import/export.

## Security

- The server listens on `127.0.0.1` only, rejects non-local host names (DNS rebinding) and requires a custom header on
  every state-changing request, so websites cannot drive it.
- User text and file names never reach a shell: FFmpeg runs with argument arrays, files are stored under generated
  names, and titles are passed to FFmpeg through text files with expansion disabled.
- Every plan is validated before it is saved, previewed or rendered — including plans built from AI answers, which are
  first checked against a fixed vocabulary.
- No secrets in the repository; API keys live only in a local `.env` and never reach the browser.

Full security model and how to report a vulnerability: **[SECURITY.md](SECURITY.md)**.

## Contributing

Contributions are welcome — please read **[CONTRIBUTING.md](CONTRIBUTING.md)** for setup, coding conventions and the test
requirements. Changes are recorded in **[CHANGELOG.md](CHANGELOG.md)**.

## License

No license has been chosen yet, so by default all rights are reserved by the author. **Recommendation: the
[MIT License](https://choosealicense.com/licenses/mit/)** — short, permissive, the most common choice for portfolio projects,
and compatible with all dependencies (React, Vite, Express and the Anthropic SDK are MIT-licensed). Notes:

- FFmpeg is not bundled; users install it separately under its own (LGPL/GPL) licence.
- The bundled title font, Inter, is licensed under the SIL Open Font License 1.1 (`public/fonts/Inter-OFL.txt`), which
  allows redistribution with the app.

## Acknowledgements

[FFmpeg](https://ffmpeg.org/) · [React](https://react.dev/) · [Vite](https://vite.dev/) · [Express](https://expressjs.com/) ·
[Inter](https://rsms.me/inter/) by Rasmus Andersson · [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript)
