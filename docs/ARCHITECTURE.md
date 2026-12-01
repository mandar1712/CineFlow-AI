# Architecture

CineFlow AI is a desktop application made of two processes on the same computer:

- a **local server** (Node.js + Express) that owns all data and runs FFmpeg, and
- an **interface** (React, built with Vite) shown in an Edge/Chrome app window or any browser on the same machine.

Most of the editing logic lives in **`shared/`**: plain JavaScript modules with no Node.js or browser dependencies that are
used by both sides — the plan schema and validation, the director's parser and planner, timeline edits, music analysis
and the FFmpeg filter-graph builder. The interface uses them for instant feedback; the server uses the same code as the
authority before anything is saved or rendered.

```mermaid
flowchart TB
  subgraph Window["App window (React 19)"]
    Pages["Pages: dashboard, projects, templates, settings"]
    Steps["Project editor: 10 workflow steps"]
    Stores["Stores (useSyncExternalStore): projects, plan, analysis, preview, render, settings"]
    Pages --> Stores
    Steps --> Stores
  end
  Stores -- "fetch /api (127.0.0.1)" --> App
  subgraph Server["Local server (Node.js, Express 5)"]
    App["app.js: host check, client header, JSON, errors"]
    App --> Routes["routes/: projects, media, plans, analysis, renders, preferences, health"]
    Routes --> Repo["projectRepository: JSON + media folders, atomic writes, locks"]
    Routes --> MediaSvc["mediaService: upload streaming, FFprobe, thumbnails"]
    Routes --> DirectorSvc["director: rule-based / optional AI + fallback"]
    Routes --> AnalysisSvc["audioAnalysis: decode, worker thread, cache"]
    Routes --> RenderSvc["renderService: queue, chunk + final passes, preview, exports"]
  end
  subgraph Shared["shared/ (pure JS, used by both sides)"]
    Plan["plan.js: schema + validatePlan"]
    Dir["director/: parse, planner, edit, aiDirectives"]
    Audio["audio/: fft, analyze"]
    Graph["render/graph.js: filter graphs + arguments"]
  end
  Steps -.-> Shared
  DirectorSvc -.-> Dir
  AnalysisSvc -.-> Audio
  RenderSvc -.-> Graph
  MediaSvc --> FF["FFmpeg / FFprobe (child processes)"]
  AnalysisSvc --> FF
  RenderSvc --> FF
  DirectorSvc -. "optional, with consent" .-> Claude["Anthropic Messages API"]
```

## Repository layout

```
shared/                 Pure JavaScript used by the interface and the server
  constants.js          Styles, speeds, transitions, ratios, resolutions, limits, defaults
  media.js              Supported formats, magic-byte detection, media limits and messages
  output.js             Duration resolution, output validation, frame sizes
  project.js            Project model: create, normalize (load), duplicate, readiness, status
  plan.js               Editing-plan schema and validation (transitions, looks, effects, limits)
  templates.js          Built-in templates
  audio/                Music analysis: fft.js, analyze.js (onsets, tempo, beats, energy, drops, waveform)
  director/             parse.js (instructions), planner.js, edit.js (timeline and video edits), layout.js
                        (timeline maths), time.js, aiDirectives.js (vocabulary and checks for AI answers), index.js
  render/graph.js       FFmpeg filter graphs for a plan and FFmpeg argument lists
server/
  index.js              Entry point: .env, writable check, services, listen on 127.0.0.1, graceful shutdown
  app.js                Express app: security middleware, routes, error handling, serves dist/
  config.js             Configuration from the environment
  routes/               health, projects, media, plans, analysis, renders, preferences
  services/             projectRepository, mediaService, ffmpeg (spawn wrapper), director, aiDirector,
                        audioAnalysis
  workers/              analyzeWorker.js (music analysis off the main thread)
  render/               renderService.js (queue, passes, progress, cancel, exports, preview), fonts.js
  lib/                  File helpers (atomic writes, locks), HTTP errors, JPEG size reader
src/                    React interface
  components/           App shell, icons, dialogs, toasts, segmented controls, error boundary
  features/             workflow, media, director, timeline, preview, export, projects, templates
  pages/                Dashboard, New Project, Project editor, My Projects, Templates, Settings
  services/             API client and stores (optimistic updates, debounced saves, preference sync)
  hooks/, utils/        Router, store subscription, clock, formatting helpers
scripts/                dev.mjs (dev runner), app.mjs (desktop launcher), appWindow.mjs, create-shortcut.mjs
assets/cineflow.ico     Windows icon
public/                 Static files (logo, bundled Inter font and its licence)
tests/                  Node test runner suites (see "Testing")
```

## Data and storage

Everything is stored under the project folder (`CINEFLOW_DATA_DIR`, default `./storage`, git-ignored):

```
storage/
  preferences.json   settings and saved presets (shared by the app window and browsers; also cached in the browser)
  .app-window/       the app window's own browser profile
  projects/<project-id>/
    project.json     settings, photo order, director instructions, media metadata, export records
    plan.json        the editing plan (when one is saved)
    analysis.json    music analysis for the current track (tempo, beats, energy, waveform)
    media/           copies of imported files, named <media-id>.<ext> (never the original file names)
    thumbs/          360 px JPEG thumbnails
    renders/         finished MP4s ("<project> - <date time>.mp4"); .job-<id>/ for a render in progress;
                     .preview/ for the latest draft preview
```

- **JSON is written atomically** (temporary file, then rename) under a per-project lock; saves for one project are
  serialised.
- **The server owns media records.** The interface can reorder photos but cannot add, change or remove media except
  through the media endpoints; stored files always use generated names.
- **Fields the server computes** (plan and analysis summaries, missing-file flags, media records and export records) are
  never accepted from the client; saving a project only applies the fields the interface is allowed to change.
- Original files are never modified or moved.

### The editing plan

A plan is the single source of truth handed to the preview and the renderer:

- `output` — duration, width, height, fps (30), aspect ratio.
- `sections` — timed sections (opening, build-up, drop, ending, custom) with their pace.
- `clips` — ordered clips: photo, start/end, section, transition into the clip (type and duration) and motion (type and
  intensity). Clip *i* starts `transition.duration` before clip *i−1* ends; no more than two clips are ever on screen.
- `video` — fades, letterbox, colour adjustments, look, vignette and grain.
- `audio` — music, start offset, fades, volume.
- `overlays` — text titles with position, size and timing.
- `beats` — estimated beat positions (when the music was analysed).
- `notes`, `interpretation` — what the director understood, decided and could not do.

`validatePlan(plan, { project })` checks types, ranges, timeline continuity and overlaps, references to existing
photos and music, and that the music covers the video. It runs before saving, after every edit, before previewing and
before rendering.

## API

All endpoints are under `/api`. State-changing requests must send `x-cineflow-client: 1`.

| Method and path | Purpose |
| --- | --- |
| `GET /health[?refresh=1]` | Server, FFmpeg/FFprobe, disk and memory status, and which directors are available (never the key) |
| `GET` / `PUT /preferences` | Settings and saved presets kept in the project folder |
| `GET` / `POST /projects` | List / create projects |
| `GET` / `PUT` / `DELETE /projects/:id` | Read / save / delete a project |
| `POST /projects/:id/duplicate` | Duplicate a project including media |
| `POST /projects/:id/media?kind=photo&name=…` | Upload one file as a raw `application/octet-stream` body (`kind=music` for audio) |
| `GET /projects/:id/media/:mediaId/file` and `/thumb` | Original file (supports range requests) and thumbnail |
| `DELETE /projects/:id/media/:mediaId` | Remove a photo or the music |
| `POST /projects/:id/plan/generate` | Run the director and save a validated plan. Body `{ "provider": "rule-based" }` (default) or `{ "provider": "ai", "consent": true }`; the response's `director` says which one made the plan and why if the AI was not used |
| `GET /projects/:id/plan/ai-preview` | Exactly what the AI director would send for this project (nothing is sent) |
| `GET` / `PUT` / `DELETE /projects/:id/plan` | Load (re-validated) / save (validated) / delete the editing plan |
| `GET` / `POST /projects/:id/analysis` | Current music analysis / run it (cached per music file; `{ "force": true }` re-runs) |
| `POST /projects/:id/renders` | Start rendering the saved plan (`202`; queued if another render is running) |
| `GET /projects/:id/renders/latest` · `GET` / `DELETE /renders/:jobId` | Latest job for a project · job status and progress / cancel |
| `GET` / `POST /projects/:id/preview` · `GET …/preview/file` | Preview state (`current` when it matches the plan) / render one unless current · the preview video |
| `GET /projects/:id/exports/:exportId/file[?download=1]` | Play (range requests) or download a rendered video |
| `DELETE /projects/:id/exports/:exportId` · `POST …/reveal` | Delete a rendered video · show it in Windows Explorer |
| `POST /projects/:id/reveal` | Open the project folder in Windows Explorer |
| `POST /plans/validate` | Validate a plan, optionally against a project |

## The director

```mermaid
flowchart LR
  Text["Instructions (text)"] --> Parse["parseInstructions()"]
  Parse --> Directives["Directives + understood + notes"]
  AI["Optional: Claude answer (JSON)"] --> Check["interpretAiResult(): vocabulary and range checks"]
  Check --> Directives
  Directives --> Planner["generatePlan()"]
  Settings["Style, speed, transitions, sync mode"] --> Planner
  Analysis["Beats, drop (estimates)"] --> Planner
  Planner --> Validate["validatePlan()"]
  Validate --> PlanOut["Saved plan"]
```

- **Parsing** (`shared/director/parse.js`) splits the text into clauses and maps each one to directives for a scope
  (whole video, opening, build-up, drop, ending): pace, transitions, motion, holds, fades, drop timing, beat sync, titles,
  look, vignette, grain, letterbox and music offset/fades. Known impossible requests get a specific explanation; anything
  unmatched is reported as *not understood*; conflicts and out-of-range times are flagged.
- **Planning** (`planner.js`): sections are timed from the directives (a drop with no time lands on the biggest energy
  rise in the music); each section gets a pace adjusted for the style; photos are distributed in the user's order (every
  photo once, or an even selection when there are too many); hold lengths are shaped per section; cuts are snapped to
  beats according to the sync mode; transitions and motion are chosen per section; fades, titles and the look are added.
- **Editing** (`edit.js`): move, retime, change transition or motion, regenerate one section with a different variant,
  move or snap cuts, and change whole-video settings. Each operation returns a new plan that passes `validatePlan()` or
  throws an error the interface shows.

### Optional AI director

`server/services/aiDirector.js` sends the instruction text and a few non-identifying facts (video length, aspect ratio,
photo count, style settings, music tempo and limits) to the Anthropic Messages API using the official SDK, with
structured output constrained to a JSON schema. The answer is **untrusted**: `shared/director/aiDirectives.js` accepts
only setting names from a fixed vocabulary, checks every value's type and range, only accepts titles whose text appears
in the user's own instructions, strips control characters, and limits counts and lengths. The checked result has the same
shape as the parser's output, so the same planner and `validatePlan()` produce the plan. Any failure (network, key,
refusal, unusable answer) falls back to the rule-based director with an explanation. The feature is off unless
`AI_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` are set, and each request requires `consent: true`.

## Music analysis

Music is decoded by FFmpeg to 11 025 Hz mono and analysed in a worker thread (`shared/audio/analyze.js`):

1. Spectral-flux onset strength (frame 512, hop 128) with a detrended envelope.
2. Tempo by autocorrelation with a log-Gaussian prior around 120 BPM and a harmonic/octave check.
3. Beat positions by dynamic programming (Ellis-style beat tracking), trimmed to the audible part.
4. Energy in 0.5 s steps, quiet/medium/loud sections, and drop candidates refined by the largest energy jump.
5. A confidence value; when the beat is unclear, plans pace cuts by time instead of trusting the beats.

Results are cached per music file (`analysis.json`) and only used while they match the current track.

## Rendering pipeline

`server/render/renderService.js` turns a validated plan into an MP4 using the graphs built by `shared/render/graph.js`:

1. **Frame timeline.** Clip times are converted to whole frames at 30 fps; the last clip ends exactly on the last frame,
   so the output always has `duration × 30` frames.
2. **Chunk passes.** Up to eight consecutive clips per FFmpeg run: each photo is decoded once, cover-scaled with 1.5–2×
   oversampling, animated with `zoompan` (zoom, Ken Burns, pans), and joined to its neighbours with `xfade` (or `concat`
   for cuts). Intermediates use fast, near-lossless H.264.
3. **Final pass.** Chunks are joined with the plan's own transitions at the chunk boundaries — exact, because a plan never
   has three clips on screen at once — then colour adjustments, the look (`colorbalance`/`curves`/`hue`), vignette, film
   grain (`noise` on luma), letterbox (`drawbox`), titles (`drawtext` reading text files with expansion disabled), video
   fades and the trimmed, faded music are applied and encoded to H.264 (CRF 20) and AAC.
4. **Checks and output.** The result is probed (duration must match), moved to `renders/` under a unique name and added
   to the project's export history.

Design constraints:

- **Memory.** Chunking keeps FFmpeg at about 650 MB regardless of length, so 8 GB machines are fine. One render runs at
  a time; further requests wait in a queue.
- **Safety.** FFmpeg runs inside a per-job folder with generated file names; filter graphs are read from files
  (`-/filter_complex`, FFmpeg 7+); arguments are arrays (no shell). Effects use fixed, clamped parameters, so a plan can
  never carry an arbitrary filter string.
- **Responsiveness.** FFmpeg runs at below-normal priority on Windows; the server checks free disk space and warns about
  low memory.
- **Cancellation and shutdown.** Cancelling kills FFmpeg and removes the job folder; on shutdown (Ctrl+C, closing the app
  window, or the launcher exiting) running renders are cancelled first so no FFmpeg process is left behind; leftover job
  folders are removed at the next start.
- **Previews** use the same pipeline with the frame scaled to 360 px on the short edge and faster encoder settings, and
  are cached by a hash of everything that affects the pixels (clips, video settings, audio, titles, frame and the exact
  media files), so a preview can never drift from the export.

## Desktop packaging

`scripts/app.mjs` builds the interface if needed, starts the server with an IPC channel, and opens CineFlow in Microsoft
Edge or Google Chrome in app mode (`--app`) with a dedicated profile (`storage/.app-window`, sign-in and sync prompts
disabled). When that window closes, the launcher asks the server to shut down cleanly; if the launcher itself is killed,
the server notices the closed IPC channel and stops too. `scripts/create-shortcut.mjs` creates a Windows shortcut with
the CineFlow icon via PowerShell, passing paths as environment variables rather than script text.

Options considered:

| Option | Size and memory | Notes |
| --- | --- | --- |
| **Edge/Chrome app window (chosen)** | No extra download; uses the browser already on the PC | No new dependencies; needs Node.js and FFmpeg installed. |
| Electron | ~150–250 MB installed, plus a second Chromium in memory | A true installer, but heavy for 8 GB PCs and still needs FFmpeg. |
| Tauri | Small installer using the system WebView2 | Needs a Rust toolchain, and the Node.js server would have to ship as a sidecar executable. The best next step if a real installer is wanted. |

## Evaluated: in-browser rendering (not adopted)

To make CineFlow usable from a public website without a server, rendering inside the browser with FFmpeg compiled to
WebAssembly (`ffmpeg.wasm`, FFmpeg 5.1.4, single-threaded) was prototyped, reusing the same filter graphs.

Findings on the development PC, in desktop Chrome:

- All filters and encoders CineFlow uses were available.
- A 15-second, 8-photo plan with motion, transitions, look, vignette, grain, a title and music rendered as a **360p
  preview in about 30 seconds**.
- The **720p export of the same plan did not finish within about an hour**, so the test was stopped.

Phones are slower still, and browsers limit memory for WebAssembly, so the approach was not adopted. CineFlow stays a
desktop application. A server-free version would need a different renderer (for example WebCodecs with GPU compositing).

## Testing

`npm test` runs every `tests/**/*.test.js` file with the Node test runner. Tests use temporary folders and synthetic
media only (generated with FFmpeg or in code — never real photos or music):

| Folder | Covers |
| --- | --- |
| `tests/*.test.js` | Plan validation, project model, output, media formats, utilities, preferences |
| `tests/director/` | Parser vocabulary and honesty, planner invariants across all styles/templates/durations, timeline edits including randomised sequences, beat snapping, AI answer validation |
| `tests/audio/` | Analysis on synthetic signals with known tempo, beats and drops |
| `tests/render/` | Filter graphs and arguments; looks, vignette and grain measured on FFmpeg output pixels; title font selection |
| `tests/server/` | API and security checks, uploads, analysis, renders with frame sampling, queue, cancellation and shutdown, the AI director against a mock Anthropic API |
| `tests/app/` | Desktop launcher helpers |

CI (`.github/workflows/ci.yml`) runs lint, build and the full suite on Windows and Linux with FFmpeg installed.
