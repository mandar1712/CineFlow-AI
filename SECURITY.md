# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.0.x | ✅ |
| < 1.0 | ❌ |

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Use GitHub's private vulnerability reporting instead:
open the repository's **Security** tab and choose **Report a vulnerability**. Include the steps to reproduce, the
affected version and the impact you expect. You should receive a response within a week; fixes are released as a patch
version and noted in the [changelog](CHANGELOG.md).

## Security model

CineFlow AI is a desktop application. Its server is meant to be used only by the person sitting at the computer.

**Network exposure**

- The server binds to `127.0.0.1` only and is never reachable from the network.
- Requests whose `Host` header is not a local name are rejected, which blocks DNS-rebinding attacks from websites.
- Every state-changing request must carry the header `x-cineflow-client: 1`. Browsers will not send a custom header
  cross-origin without a CORS preflight, which the server never approves, so other websites cannot change projects.
- Responses set `X-Content-Type-Options: nosniff`; the `X-Powered-By` header is disabled.

**Files and processes**

- Project and media identifiers are validated; paths are built only from validated IDs, so path traversal is not
  possible.
- Uploaded files are checked by content (magic bytes) and by FFprobe, size-limited, and stored under generated names —
  user-supplied file names are never used on disk.
- FFmpeg and FFprobe are spawned with argument arrays and no shell. Filter graphs are written to files inside a per-job
  folder; user text (titles) reaches FFmpeg only through text files with `expansion=none`.
- Effects use fixed, clamped parameters; a plan cannot inject filter strings.
- JSON is written atomically; every editing plan is validated before it is saved, previewed or rendered.

**Secrets and the optional AI director**

- No secrets are stored in the repository. `.env` files are git-ignored; `.env.example` contains no values.
- The Anthropic API key is read by the server from `.env` only. It is never sent to the browser, returned by any
  endpoint, or written to logs.
- The AI director is off by default, requires explicit consent for each request, and sends only the instruction text
  and a few non-identifying facts — never photos, music, file names, paths or project names.
- AI answers are treated as untrusted input: only known setting names and in-range values are accepted, titles must come
  from the user's own instructions, and the plan built from them passes the same validation as any other plan.

**Desktop launcher**

- The app window uses a dedicated browser profile with sync and sign-in prompts disabled.
- The shortcut script passes paths to PowerShell through environment variables, never by concatenating them into script
  text.

## Known limitations

- Any program already running on the same computer as the same user could talk to the local server; CineFlow does not
  defend against local malware.
- Rendered videos and imported media are stored unencrypted in the project folder.
- Dependencies are kept to a minimum; run `npm audit` to check them.
