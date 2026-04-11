# Brainrot Video Generator — Design Spec

**Date:** 2026-04-10
**Status:** Approved (design phase)
**Author:** brainstorming session

## 1. Purpose

A personal tool that turns a text dialogue script into a finished vertical short-form video in the "brainrot" format — two AI-voiced characters (e.g., Peter and Stewie) talking over looping Minecraft parkour footage, with word-by-word center captions and optional B-roll image popups.

The tool runs locally on one person's machine. It is **not** a SaaS product. There is no authentication, no multi-tenancy, no deployment target, and no payment processing. If and when it evolves into something shareable, that's a future project with its own spec.

## 2. Non-goals

To keep scope honest, the following are explicitly out of scope for this build:

- Drag-and-drop file upload in the web UI — assets are dropped into `public/assets/` via Finder.
- An "Export MP4" button in the web UI — rendering is done via `npx remotion render` from the terminal.
- Audio stitching with ffmpeg — Remotion's `<Sequence>` handles time-ordering of per-segment audios.
- Retry logic, queues, rate limit handling — errors are surfaced verbatim and the user re-clicks Generate.
- Unit tests — verification is a manual smoke test with a canned sample script.
- Authentication, user accounts, or multi-user storage.
- Deployment (Vercel, Fly, etc.). Everything runs via `npm run dev` locally.

## 3. Tech stack

| Layer | Choice | Why |
|---|---|---|
| App framework | Next.js (App Router) + TypeScript | Handles UI and server calls in one process; familiar React model. |
| Video engine | Remotion + `@remotion/player` | React-based compositing; lets us layer characters, captions, B-roll declaratively. |
| Styling | Tailwind CSS | Minimal setup for the one page we build. |
| TTS | ElevenLabs API | High-quality character voices; one HTTP call per segment. |
| Transcription | OpenAI Whisper API (`whisper-1`, `timestamp_granularities: ["word"]`) | Returns word-level timestamps in a single call; the user likely already has an OpenAI key. |
| Rendering (final mp4) | `npx remotion render` (CLI) | No extra code needed; Remotion ships a renderer. |

## 4. Project layout

```
ai videos/
├── app/
│   ├── page.tsx                  # The single webpage: textarea + Generate button + <Player /> preview
│   ├── layout.tsx                # Standard Next.js root layout
│   └── api/
│       └── generate/
│           └── route.ts          # Single POST endpoint: script text → { segments: [...] } JSON
├── remotion/
│   ├── MainComposition.tsx       # 1080×1920 @ 30fps wrapper; sequences segments
│   ├── BackgroundLayer.tsx       # Looped parkour.mp4 via <OffthreadVideo>
│   ├── AudioLayer.tsx            # Renders <Audio> inside each segment's <Sequence>
│   ├── CharacterLayer.tsx        # Bottom-center speaker cutout with spring entrance
│   ├── BRollLayer.tsx            # Top-half image popups when segment.broll is set
│   ├── CaptionLayer.tsx          # Center word-by-word captions (Impact, yellow, black stroke)
│   └── types.ts                  # Shared TypeScript types for inputProps
├── lib/
│   ├── parseScript.ts            # Parse textarea format into Segment[]
│   ├── elevenlabs.ts             # Thin wrapper: text + voiceId → mp3 buffer
│   └── whisper.ts                # Thin wrapper: mp3 buffer → word timestamps
├── public/
│   ├── assets/                   # User drops files here with Finder
│   │   ├── background.mp4        # Renamed parkour.mp4 (user already has this)
│   │   ├── peter.png             # Transparent PNG cutout
│   │   ├── stewie.png            # Transparent PNG cutout
│   │   └── *.jpg                 # Arbitrary B-roll images referenced by name in scripts
│   └── generated/                # Server writes TTS mp3s here (gitignored)
├── config/
│   └── characters.ts             # Maps speaker name → { imageFile, elevenLabsVoiceId }
├── .env.local                    # ELEVENLABS_API_KEY, OPENAI_API_KEY
├── .gitignore                    # Ignores node_modules, .next, public/generated
├── remotion.config.ts            # Remotion render config
├── tailwind.config.ts
├── tsconfig.json
└── package.json
```

## 5. Script input format

The textarea accepts one dialogue line per row in this format:

```
Peter: Hey Stewie, check this out.
Stewie: [website.jpg] What is this madness?
Peter: It's the new viral app everyone's talking about.
```

Rules:

- **`Name:` prefix** identifies the speaker. The name (case-insensitive) must exist in `config/characters.ts`.
- **`[filename.jpg]` (optional, immediately after `Name:`)** means "show this image as a B-roll popup during this line". The filename should exist in `public/assets/`; if it doesn't, the segment still generates (audio + captions + character) and a warning is logged server-side (see Section 9).
- **Everything after the colon (and optional bracket)** is the text to speak.
- **Blank lines are ignored.**
- Lines that don't match the `Name:` pattern cause a parse error that is returned to the UI with the line number and raw text.

## 6. Data flow (end-to-end)

1. User pastes script into the textarea on `app/page.tsx` and clicks **Generate**.
2. Frontend POSTs `{ script: string }` to `/api/generate`.
3. Server calls `lib/parseScript.ts` to turn the raw text into `Segment[]`:
   ```ts
   type ParsedSegment = {
     speaker: string;      // lowercased, validated against config/characters.ts
     text: string;         // the line to speak
     broll: string | null; // filename in public/assets/ or null
   };
   ```
4. For each parsed segment, the server (sequentially):
   - Calls `lib/elevenlabs.ts` with the speaker's voice ID and the line text. Saves the returned mp3 buffer to `public/generated/seg-<NNN>.mp3`.
   - Calls `lib/whisper.ts` on that mp3 buffer. Receives an array of `{ word, start, end }` in seconds.
   - Computes segment duration as `words[words.length - 1].end + 0.15` seconds (the last word's end time plus 150ms of tail padding so the audio isn't cut off abruptly). This avoids pulling in an audio-parsing library just to measure duration.
5. Server returns the full rendered JSON:
   ```ts
   type GenerateResponse = {
     fps: 30;
     segments: Array<{
       speaker: string;             // "peter" | "stewie" | ...
       audioUrl: string;            // "/generated/seg-001.mp3"
       durationSec: number;         // 2.14
       broll: string | null;        // "/assets/website.jpg" or null
       words: Array<{
         text: string;
         start: number;             // seconds, relative to this segment's audio
         end: number;
       }>;
     }>;
   };
   ```
6. Frontend converts seconds to frames (`round(sec * 30)`) and builds the `inputProps` object that `MainComposition` expects. Total composition duration is the sum of all segment durations in frames.
7. `<Player component={MainComposition} inputProps={...} />` plays the preview. The user can scrub, play, pause.
8. When the user is happy, they run `npx remotion render` in the terminal. Remotion bundles the composition and writes `out.mp4` in the project root.

## 7. Remotion composition design

`MainComposition.tsx` has two concerns:

**(a) A full-composition background layer** rendered once at the root, covering the entire video duration:

- **BackgroundLayer** — `<OffthreadVideo>` of `background.mp4`, `objectFit: cover`, muted, `loop`. Sits at the root of the composition (not inside any `<Sequence>`) so it plays continuously across every segment.

**(b) Per-segment layers** wrapped in `<Sequence from={offset} durationInFrames={segLength}>` for each segment, rendered in z-order bottom to top *on top of* the background:

1. **AudioLayer** — `<Audio src={segment.audioUrl}>`. Inside the segment's `<Sequence>` so Remotion time-aligns it automatically.
2. **BRollLayer** — if `segment.broll` is set, a positioned `<Img>` in the top half (roughly top: 10%, centered, max-width 80% of frame width). A `spring()` animation scales it from `0.8 → 1.0` over the first ~10 frames of the segment.
3. **CharacterLayer** — bottom-center cutout (roughly bottom: 5%, max-height 50% of frame height). Picks the image file based on `segment.speaker` via `config/characters.ts`. A `spring()` animation translates it from `translateY(+100px)` (offscreen) to `translateY(0)` over the first ~12 frames.
4. **CaptionLayer** — center of the frame. Reads `useCurrentFrame()` (relative to the segment's `<Sequence>`) and walks the segment's `words` array (converted to frame offsets) to find the active word. Renders a single word at a time. Styling:
   - Font family: `"Impact", "Arial Black", "Helvetica Neue", sans-serif`. Impact ships with macOS and Windows by default. If the user is on Linux or a minimal system, they need to install it separately; the fallback chain degrades gracefully.
   - Color: `#FFFF00`
   - Stroke: `WebkitTextStroke: 4px black` plus a matching `textShadow` fallback (`2px 2px 0 black, -2px -2px 0 black, 2px -2px 0 black, -2px 2px 0 black`) so it renders correctly even in contexts without webkit text-stroke support.
   - A subtle scale pop (`1.0 → 1.1 → 1.0` over the first 4 frames of each word) via `interpolate()`.

Each layer file stays small (~15–40 lines). A file growing past ~60 lines is a signal to split it.

## 8. Character configuration

`config/characters.ts` is the single source of truth mapping names from the script to assets and voices:

```ts
export const CHARACTERS = {
  peter: {
    imageFile: "peter.png",
    elevenLabsVoiceId: "XXXXXXXXXXXXXXXXXXXX", // user fills in
  },
  stewie: {
    imageFile: "stewie.png",
    elevenLabsVoiceId: "YYYYYYYYYYYYYYYYYYYY", // user fills in
  },
} as const;
```

Adding a new character = adding a PNG to `public/assets/`, finding its voice ID on ElevenLabs, and adding one entry here. No code changes elsewhere.

## 9. Error handling

Local-tool blunt-force error handling. No retries, no queues, no telemetry.

| Condition | Server response | UI behavior |
|---|---|---|
| Missing env var | 500 + `"Missing ELEVENLABS_API_KEY in .env.local"` | Show raw message in red below the button. |
| Unknown speaker in script | 400 + line number + name | Show parse error with line number. |
| Malformed line (no `Name:`) | 400 + line number + raw text | Same. |
| Missing B-roll file | 200 (don't fail the whole job) | Log warning server-side; segment renders without B-roll. |
| ElevenLabs API error | 500 + raw error text from their API | Show raw message. |
| Whisper API error | 500 + raw error text from OpenAI | Show raw message. |

The UI has exactly two states: idle and generating. No queue, no history, no progress bar beyond a spinner and "Generating segment X of Y…" text.

## 10. Verification plan

No automated tests. For a creative tool, "does it produce a good video" is the test.

**Smoke test script** (bundled as a default in the textarea on first load):

```
Peter: Hey Stewie, check out this crazy app.
Stewie: [website.jpg] What is this absolute madness?
Peter: It writes brainrot videos for you.
```

**Manual verification per phase** (see implementation plan):

1. Phase 1 complete → `npm run dev` loads the page, textarea and button render, Player shows empty placeholder composition.
2. Phase 2 complete → clicking Generate with the smoke test script produces real JSON visible in the Network tab and mp3 files in `public/generated/`.
3. Phase 3 complete → Player preview plays the smoke test with audio, character animations, captions, and the B-roll image all synced.
4. Phase 4 complete → `npx remotion render` produces `out.mp4` that matches the in-browser preview.

**Definition of done:** the user can paste a fresh script, click Generate, and have a preview playing within 60 seconds, followed by a terminal command that produces a shareable mp4.

## 11. Prerequisites the user must provide

These are not code tasks; the user must have them ready before Phase 2 can be verified:

1. **API keys** in `.env.local`:
   - `ELEVENLABS_API_KEY` — from elevenlabs.io (starter tier is sufficient for personal use)
   - `OPENAI_API_KEY` — from platform.openai.com (Whisper is ~$0.006/min of audio)
2. **ElevenLabs voice IDs** for each character, pasted into `config/characters.ts`.
3. **Asset files** dropped into `public/assets/`:
   - `background.mp4` — user's existing `parkour.mp4`, renamed
   - `peter.png`, `stewie.png` — transparent-background cutouts (Google Images → remove.bg)
   - Any B-roll images referenced in test scripts

## 12. Future extensions (out of scope now, noted for memory)

The user mentioned they may later "make it a website tool" to share with others. If/when that happens, the expected additions are:

- Drag-and-drop upload UI that writes to `public/assets/` (or cloud storage)
- "Export MP4" button that shells out to Remotion Lambda or a server-side render
- Auth (NextAuth or similar)
- Per-user asset/script storage (Postgres + S3)
- Deployment target (Vercel + Remotion Lambda)

None of this is part of the current build. Each would be its own spec.
