# Contributing to CineFlow AI

Thank you for your interest in improving CineFlow AI. This guide explains how to set up the project, the conventions it
follows, and what a change needs before it can be merged.

## Getting set up

1. Install [Node.js](https://nodejs.org/) 20.12 or newer and [FFmpeg](https://ffmpeg.org/download.html) 7 or newer
   (`ffmpeg -version` and `ffprobe -version` must work).
2. Fork and clone the repository, then:

   ```bash
   npm install
   npm run dev      # backend + Vite dev server with hot reload → http://localhost:5173
   ```

3. Before opening a pull request, run everything CI runs:

   ```bash
   npm run lint
   npm run build
   npm test
   ```

## Project conventions

- **Keep `shared/` pure.** Modules in `shared/` must not import Node.js or browser APIs; they are used by both the
  interface and the server. Put server-only code in `server/` and interface code in `src/`.
- **The server is the authority.** Anything that is saved or rendered is validated on the server (`validatePlan()`,
  project normalisation, media checks), even when the interface already checked it.
- **Never use a shell.** Spawn FFmpeg and other programs with argument arrays. Never build command lines or filter
  graphs from user text or file names; write user text to files and keep generated file names.
- **Be honest in the interface.** Do not add buttons for features that do not work. Label estimates as estimates, and
  report instructions or requests that cannot be done instead of ignoring them.
- **Keep it light.** Avoid new runtime dependencies unless they are clearly worth it; CineFlow must stay usable on 8 GB
  machines (one render at a time, bounded memory).
- **No mandatory paid services.** The app must work fully without any API key. The AI director stays optional.
- **Style.** ESLint (`npm run lint`) defines the rules; use 2-space indentation, single quotes and no semicolons, as in
  the existing code. Prefer small, focused modules and clear names over comments that restate the code.

## Tests

- Add or update tests for every behaviour change. Tests live in `tests/` and run with the Node test runner.
- **Use synthetic media only** — generate images and audio with FFmpeg (`lavfi`) or in code. Never commit real photos or
  music.
- Rendering changes should be verified on real FFmpeg output (sample frames or pixels), not only on the generated filter
  text.
- Tests must not depend on network access or on any API key; the AI director is tested against a local mock.

## Commits and pull requests

- Keep pull requests focused on one change and describe what changed and how you tested it (the template asks for this).
- Write commit messages in the imperative mood with a short summary line, for example
  `Add wipe transitions to the planner`.
- Update `README.md`, `docs/` and `CHANGELOG.md` (under *Unreleased*) when behaviour changes.
- CI must pass on Windows and Linux.

## Security

Never commit `.env` files, API keys, tokens or personal data. Report vulnerabilities privately as described in
[SECURITY.md](SECURITY.md) rather than in a public issue.
