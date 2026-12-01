# User guide

This guide walks through making a video with CineFlow AI, lists the instructions the director understands, and covers
the optional AI director and common problems. For installation see the [README](../README.md#quick-start).

## Making a video

CineFlow guides you through ten steps. The step list on the left shows what is complete; everything is saved
automatically to the project folder.

1. **Project details** — name and description. Start from scratch or from one of the ten templates (each sets a style,
   instructions and a suggested format).
2. **Upload photos** — JPEG, PNG or WebP. Drag to reorder: the video follows this order. Unreadable or duplicate files
   are rejected with a reason; phone photos are rotated using their EXIF orientation.
3. **Upload music** — one track (MP3, WAV, M4A/AAC, OGG or FLAC). It must be at least as long as the video. CineFlow
   analyses it in the background.
4. **Configure output** — duration (presets or a custom length from 5 to 300 s), aspect ratio (9:16, 16:9, 1:1) and resolution (720p or 1080p).
5. **Editing style** — style (cinematic, wedding, travel, luxury, emotional, fast-paced), speed, transition family and
   beat-sync mode (strict, relaxed, cinematic).
6. **Custom AI Director** — describe the edit in your own words. The panel beside it shows, as you type, what the director
   understood and anything it cannot do.
7. **Analyse media** — tempo, beats, loud and quiet sections and the likely drop of your music (all estimates, with a
   confidence level), plus checks for missing, low-resolution or heavily cropped photos.
8. **Editing plan** — generate the timeline, then adjust it: click a clip to change its duration, transition, motion or
   position; regenerate a section for a different rhythm; align cuts to beats; and change the colour look, vignette,
   film grain, brightness, contrast, saturation, letterbox and fades in **Look & finish**.
9. **Preview** — a quick, low-resolution draft made by the same renderer as the final video. The white line on the
   timeline follows playback; click a clip to jump to it.
10. **Render & export** — render the MP4, watch it in the app, download it, show it in Explorer, or delete it.

Your photos and music are copied into the project folder (`storage/` by default); the originals are never changed.

## What the director understands

| You can say | Examples |
| --- | --- |
| Opening mood | “start slowly”, “open with a slow fade from black”, “hold the first photo for 3 seconds” |
| Build-up and drop | “build up gradually”, “drop at 0:15”, “drop halfway”, “a powerful beat drop” |
| Pace | “fast cuts”, “gentle pace throughout”, “speed up in the last 10 seconds”, “each photo for 2 seconds” |
| Transitions | “crossfades”, “quick slides after the drop”, “fade through black”, “zoom transitions”, “wipes”, “circle reveals”, “flash to white on the drop”, “hard cuts” |
| Motion | “slow zooms”, “Ken Burns”, “pan”, “zoom out”, “keep the photos still” |
| Ending | “end with a slow fade out”, “end on a hard cut”, “hold the last photo for 3 seconds” |
| Titles | add the title "Summer 2026" at the start / at the end / at 0:10 |
| Look | “warm golden tones”, “cooler tones”, “vintage”, “film noir”, “teal and orange colour grade”, “a subtle / strong vignette”, “light / heavy film grain”, “black and white”, “vibrant”, “muted”, “high contrast”, “letterbox” |
| Music | “start the music at 0:20”, “fade the music out”, “cut on the beat” |

Requests it cannot do — slow motion, recognising faces or “the best photo”, sound effects, stickers, split screen, LUTs,
glitch/VHS/light-leak effects, more than one song — get a specific explanation. Unknown sentences are reported as *not
understood*; timestamps past the end of the video, conflicting instructions and titles without text are flagged as
*needs attention*. Put title text in quotes.

### How a plan is built

Sections are timed from your instructions; each section gets a pace adjusted for the style; photos are distributed in
your order (every photo once, or an even selection if there are too many for the duration); clip lengths are shaped per
section (steady, accelerating build-ups, exact first/last holds); transitions and motion are chosen per section; the drop
lands on a hard cut (and, without a requested time, on the biggest energy rise in the music); cuts are snapped to the
detected beats according to the sync mode; fades, music offset and fades, titles and the look are added. The result must
pass validation before it is saved.

## Optional AI director

The rule-based director is always available, runs on your computer and is the default. You can optionally let
Anthropic's Claude interpret your instructions instead. It needs an Anthropic API key, and API use is billed by Anthropic
to that key's account.

**Turn it on** by adding to `.env` in the CineFlow folder (copy `.env.example`; `.env` is never committed) and restarting:

```
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=<your key from console.anthropic.com>
```

Optional settings: `AI_MODEL` (default `claude-opus-5-5`), `AI_EFFORT` (`low` … `max`, default `medium`),
`AI_TIMEOUT_MS`. Settings then shows *Anthropic Claude — Ready*.

**Use it:** in Step 8 choose **AI (Claude)**, allow sending your instructions (once — you can turn this off in Settings),
and generate. **See exactly what is sent** shows the request for the current project.

**What is sent:** the instruction text and a few facts — video length, aspect ratio, photo count, style, speed, transition
and beat-sync settings, music length and tempo. Never photos, music, file names, folder paths or the project name.
Nothing is sent with the rule-based director, before you allow it, or when there are no instructions.

**How the answer is used:** Claude can only choose settings from CineFlow's fixed vocabulary. CineFlow checks every value,
only accepts titles that appear in your own instructions, and plans the result with the same planner and checks as the
rule-based director. If the AI cannot be used (no internet, invalid key, refusal, unusable answer), the rule-based
director makes the plan and the plan's notes say why.

## Tips for good results

- Use sharp photos at least as large as the output frame (1920×1080 or 1080×1920 for 1080p); Step 7 lists any that will
  look soft or be cropped heavily.
- Put photos in story order — the director keeps your order.
- Choose music with a clear beat and analyse it before generating the plan, so cuts can land on the beat.
- Keep instructions short and concrete (“slow start, drop at 0:15, warm tones, end with a fade out”) and check the
  director's reading before generating.
- Preview first; render the full video once you are happy. Film grain and colour looks make renders several times slower.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| “FFmpeg was not found” | Install FFmpeg 7 or newer (`winget install --id Gyan.FFmpeg`) and restart CineFlow, or set `FFMPEG_PATH` and `FFPROBE_PATH` in `.env`. Settings → Re-check shows the status. |
| “Port 5174 is already in use” | Another CineFlow is running (close its window), or set `CINEFLOW_SERVER_PORT` in `.env`. |
| “This FFmpeg build cannot draw text” | Your FFmpeg has no `drawtext` filter, so titles were left out. Install a full build (for example `winget install --id Gyan.FFmpeg`). |
| “The project folder is not writable” | Choose another folder with `CINEFLOW_DATA_DIR` in `.env`. |
| A photo is rejected | Use JPEG, PNG or WebP. HEIC photos are not supported — export them as JPEG first. |
| “Beat detection was not confident” | The track has no clear beat; cuts are paced by time. Choose *cinematic* sync or another track. |
| The plan says it is out of date | Photos, music, output or director settings changed since it was generated; regenerate it. |
| Rendering is slow | Expect about 2× the video length for a plain edit at 1080p and more with looks, vignette and grain; try 720p, fewer effects, or preview first. |
| “AI director not used: …” | The message explains why (key, internet, model, refusal); the rule-based director made the plan instead. |

## Data and privacy

Projects, media, previews, renders, settings and presets are stored only in the project folder on your computer. The
local server accepts connections from this computer only. Nothing is uploaded anywhere, except the instruction text and
facts described above when you choose the optional AI director and allow it.
