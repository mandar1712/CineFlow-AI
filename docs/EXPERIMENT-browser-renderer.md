# Experiment: rendering in the browser (not adopted)

This branch keeps a prototype that renders CineFlow plans entirely inside a web browser with
[ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) (FFmpeg 5.1.4 compiled to WebAssembly, single-threaded), so the
app could run from a static website without the local server. **It is not part of CineFlow AI** — the `main` branch is
the desktop application.

## What is here

- `src/web/render/wasmRender.js` — runs the desktop renderer's own filter graphs (`shared/render/graph.js`) in
  ffmpeg.wasm: adapts the arguments for FFmpeg 5.1, prepares photos with the browser's image decoder, renders the chunk
  and final passes, reports progress and checks the result.
- `src/web/render/photoPrep.js` — decodes and cover-crops photos with `createImageBitmap` and a canvas.
- `speed-test.html`, `src/speedtest/` — a device speed test that renders a 15-second, 8-photo plan (motion,
  transitions, warm look, vignette, grain, a title, music) from generated test images.
- `vite.config.js` — a `web` build mode that outputs to `dist-web/`.

```bash
npm install
npm run build:web
npm run preview:web      # then open http://localhost:4173/speed-test.html
```

## Findings (development PC, desktop Chrome)

| Test | Result |
| --- | --- |
| Filters and encoders CineFlow needs | All available in ffmpeg.wasm 5.1.4 |
| 15 s preview at 360×640 | About 30 s (chunk pass 10 s, final pass 19 s) |
| 15 s export at 720×1280 | Did not finish within about an hour; stopped |

The engine download is about 32 MB (10.4 MB compressed). Phones are slower and browsers limit WebAssembly memory, so
this approach was not adopted. A server-free CineFlow would need a different renderer, for example WebCodecs with GPU
compositing.
