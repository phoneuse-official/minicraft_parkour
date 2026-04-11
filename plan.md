# Brainrot Video Generator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local Next.js webpage that takes a dialogue script, generates AI voice audio with word-level timings, and previews a vertical "brainrot"-format video in the browser via Remotion Player. Final mp4 export via the Remotion CLI.

**Architecture:** Single Next.js App Router project. One page (textarea + Generate button + `<Player />` + export hint). One API route (`/api/generate`) that parses the script, calls ElevenLabs per segment for TTS, calls OpenAI Whisper per segment for word-level timestamps, and returns a single JSON structure. A `lib/` folder of pure helper functions. A `remotion/` folder of layered video components. No database, no auth, no upload UI.

**Tech Stack:** Next.js 14+ (App Router) + TypeScript, Tailwind CSS, Remotion + `@remotion/player`, ElevenLabs API, OpenAI Whisper API (`whisper-1` with `timestamp_granularities: ["word"]`).

**Design spec reference:** `docs/superpowers/specs/2026-04-10-brainrot-video-generator-design.md`

**Testing approach:** Per the spec (Section 2 non-goals + Section 10), this is a personal creative tool with **no automated tests**. Verification happens at the end of each phase via a canned smoke test script that exercises all features. This plan uses manual verification commands instead of TDD steps.

---

## Prerequisites (do these before Task 1)

- [ ] **P1. Verify Node.js 20+ is installed**

```bash
node -v
```
Expected: `v20.x.x` or higher. If older, install from nodejs.org.

- [ ] **P2. Get ElevenLabs API key**

Sign up at https://elevenlabs.io → Profile → API Keys → Create new key. Save it for Task 3.

- [ ] **P3. Get OpenAI API key**

Sign up at https://platform.openai.com → API Keys → Create new secret key. Save it for Task 3.

- [ ] **P4. Pick two ElevenLabs voice IDs**

Go to https://elevenlabs.io/app/voice-library → click any voice → copy its Voice ID (20-character string). Pick one for `peter` and one for `stewie`. Save both for Task 3.

- [ ] **P5. Gather asset files**

You'll need these in Task 3:
- Your existing `parkour.mp4` file (already on your Desktop)
- A transparent-background PNG cutout of "Peter" (find on Google Images → run through remove.bg)
- A transparent-background PNG cutout of "Stewie"
- One JPG B-roll image to test with (any meme or screenshot)

---

## Task 1: Scaffold Next.js project with TypeScript + Tailwind

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.mjs`, `tailwind.config.ts`, `postcss.config.mjs`, `app/layout.tsx`, `app/globals.css`, `app/page.tsx`, `.gitignore`, `next-env.d.ts`

- [ ] **Step 1: Temporarily stash `plan.md` and `docs/` so `create-next-app` sees an empty directory**

`create-next-app` refuses to scaffold into a directory that contains conflicting files. `plan.md` and the `docs/` folder (where the design spec lives) are enough to trip it. Move them to `/tmp` before scaffolding, then move them back.

From the project root:

```bash
mv plan.md /tmp/brainrot-plan.md
mv docs /tmp/brainrot-docs
```

Verify the directory is now effectively empty:
```bash
ls -la
```
Expected: only `.`, `..`, and maybe hidden system files like `.DS_Store`. No `plan.md`, no `docs/`.

- [ ] **Step 2: Run create-next-app in the (now empty) current directory**

```bash
npx create-next-app@latest . --typescript --tailwind --app --eslint --no-src-dir --import-alias "@/*" --use-npm
```

When prompted "Would you like to use Turbopack for `next dev`?" answer **No**. (Remotion's Next.js integration has occasional issues with Turbopack; classic webpack is safer.)

If any other prompt appears, accept its default by pressing Enter.

- [ ] **Step 3: Restore `plan.md` and `docs/`**

```bash
mv /tmp/brainrot-plan.md plan.md
mv /tmp/brainrot-docs docs
```

Verify:
```bash
ls -la
```
Expected: the scaffolded Next.js files (`app/`, `package.json`, `node_modules/`, etc.) plus `plan.md` and `docs/` restored alongside them.

- [ ] **Step 4: Verify dev server starts**

```bash
npm run dev
```
Expected: terminal shows `Ready in X ms` and `Local: http://localhost:3000`. Open that URL in your browser — you should see the default Next.js starter page. Stop the dev server with `Ctrl+C`.

- [ ] **Step 5: Replace `app/page.tsx` with a placeholder so we know it's our code**

```tsx
// app/page.tsx
export default function Home() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-zinc-950 text-white">
      <h1 className="text-4xl font-bold">Brainrot Generator — scaffolding works</h1>
    </main>
  );
}
```

- [ ] **Step 6: Replace `app/layout.tsx` with a minimal version**

```tsx
// app/layout.tsx
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Brainrot Video Generator",
  description: "Turn dialogue scripts into vertical short-form videos.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
```

- [ ] **Step 7: Verify the placeholder renders**

```bash
npm run dev
```
Open http://localhost:3000. Expected: dark page with the text "Brainrot Generator — scaffolding works". Stop the dev server.

---

## Task 2: Install Remotion and scaffold a Remotion Root

**Files:**
- Modify: `package.json` (adds dependencies)
- Create: `remotion.config.ts`, `remotion/Root.tsx`, `remotion/MainComposition.tsx` (stub)

- [ ] **Step 1: Install Remotion packages**

```bash
npm install remotion @remotion/player @remotion/cli @remotion/bundler
```

Expected: installs complete with no peer-dependency errors. (If there are peer warnings about React 19, they are informational — Remotion 4.0+ supports React 19.)

- [ ] **Step 2: Create `remotion.config.ts` at the project root**

```ts
// remotion.config.ts
import { Config } from "@remotion/cli/config";

Config.setVideoImageFormat("jpeg");
Config.setPixelFormat("yuv420p");
Config.setCodec("h264");
Config.overrideWebpackConfig((current) => current);
```

- [ ] **Step 3: Create `remotion/MainComposition.tsx` as a stub**

```tsx
// remotion/MainComposition.tsx
import { AbsoluteFill } from "remotion";

export type MainCompositionProps = {
  fps: 30;
  segments: [];
};

export const MainComposition: React.FC<MainCompositionProps> = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: "#0b0b10", color: "white", fontSize: 80, display: "flex", alignItems: "center", justifyContent: "center" }}>
      Main Composition stub
    </AbsoluteFill>
  );
};
```

This stub will be replaced in Task 10. It exists now only so Remotion Studio has something to render.

- [ ] **Step 4: Create `remotion/Root.tsx`**

```tsx
// remotion/Root.tsx
import { Composition } from "remotion";
import { MainComposition } from "./MainComposition";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="Main"
        component={MainComposition}
        durationInFrames={150}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{
          fps: 30 as const,
          segments: [] as [],
        }}
      />
    </>
  );
};
```

- [ ] **Step 5: Add Remotion entry point and scripts to `package.json`**

Create `remotion/index.ts`:

```ts
// remotion/index.ts
import { registerRoot } from "remotion";
import { RemotionRoot } from "./Root";

registerRoot(RemotionRoot);
```

Then edit `package.json` — add these two entries to the `"scripts"` object (keep the existing `dev`, `build`, `start`, `lint` scripts):

```json
"studio": "remotion studio remotion/index.ts",
"render": "remotion render remotion/index.ts Main out.mp4 --props=./public/generated/latest.json"
```

The `--props` flag on `render` points at the JSON file the API route writes to disk every time you click Generate (see Task 8). That's what makes the final export in Task 13 a single command instead of a manual JSON-editing exercise. Note that `studio` does **not** take `--props` — Studio reads the `defaultProps` hardcoded in `remotion/Root.tsx`, which exists purely as placeholder data when you haven't generated anything yet. The authoritative preview is the `<Player />` inside the Next.js app at `localhost:3000`, not Studio.

- [ ] **Step 6: Verify Remotion Studio loads**

```bash
npm run studio
```
Expected: browser opens to `http://localhost:3000` (or next free port) showing the Remotion Studio UI with a composition named "Main" in the sidebar. Clicking it shows a dark canvas with the text "Main Composition stub". Stop the studio with `Ctrl+C`.

---

## Task 3: Environment variables, gitignore, character config, and asset placement

**Files:**
- Create: `.env.local`, `.env.example`, `config/characters.ts`
- Modify: `.gitignore`
- Place (manual file drop): `public/assets/background.mp4`, `public/assets/peter.png`, `public/assets/stewie.png`, `public/assets/test-broll.jpg`

- [ ] **Step 1: Create `.env.example` (the template other developers would copy)**

```bash
# .env.example
# Copy this file to .env.local and fill in real values.
ELEVENLABS_API_KEY=your_elevenlabs_key_here
OPENAI_API_KEY=your_openai_key_here
```

- [ ] **Step 2: Create `.env.local` with your real keys**

```bash
# .env.local  (do NOT commit this file)
ELEVENLABS_API_KEY=sk_your_real_elevenlabs_key
OPENAI_API_KEY=sk-proj-your_real_openai_key
```

Paste the keys you saved during prerequisite steps P2 and P3.

- [ ] **Step 3: Update `.gitignore`**

`create-next-app` already created a `.gitignore`. Append these lines at the end (do not duplicate entries already present):

```
# local env and generated artifacts
.env.local
public/generated/
out.mp4
```

- [ ] **Step 4: Create `config/characters.ts`**

```ts
// config/characters.ts
// Maps lowercase speaker names (as they appear in scripts) to their assets and voice.
// Add new characters by: (1) dropping a PNG into public/assets/,
// (2) finding a voice ID at https://elevenlabs.io/app/voice-library,
// (3) adding an entry here.

export type CharacterConfig = {
  imageFile: string; // filename in public/assets/, e.g. "peter.png"
  elevenLabsVoiceId: string; // 20-character ID from ElevenLabs voice library
};

export const CHARACTERS: Record<string, CharacterConfig> = {
  peter: {
    imageFile: "peter.png",
    elevenLabsVoiceId: "REPLACE_WITH_PETER_VOICE_ID",
  },
  stewie: {
    imageFile: "stewie.png",
    elevenLabsVoiceId: "REPLACE_WITH_STEWIE_VOICE_ID",
  },
};

export function getCharacter(name: string): CharacterConfig | null {
  return CHARACTERS[name.toLowerCase()] ?? null;
}

export function listCharacterNames(): string[] {
  return Object.keys(CHARACTERS);
}
```

Paste the real voice IDs you saved in prerequisite P4, replacing `REPLACE_WITH_PETER_VOICE_ID` and `REPLACE_WITH_STEWIE_VOICE_ID`.

- [ ] **Step 5: Create the public directories and drop in your assets**

```bash
mkdir -p public/assets public/generated
```

Then, using **Finder** (not the terminal — this is a one-time manual step), drag these files into `public/assets/`:

1. Your existing `parkour.mp4` file → rename it to `background.mp4` after copying
2. Your Peter cutout → rename to `peter.png`
3. Your Stewie cutout → rename to `stewie.png`
4. Any B-roll JPG → rename to `test-broll.jpg`

- [ ] **Step 6: Verify the assets are in place**

```bash
ls public/assets/
```
Expected output:
```
background.mp4
peter.png
stewie.png
test-broll.jpg
```

---

## Task 4: Define shared TypeScript types and the seconds→frames converter

**Files:**
- Create: `lib/types.ts`, `lib/toFrameSegments.ts`

- [ ] **Step 1: Create `lib/types.ts`**

```ts
// lib/types.ts
// Shared types used by the API route, libraries, and Remotion components.

/**
 * A single word with its start and end time in seconds, relative to the
 * segment's audio file (not the whole composition).
 */
export type Word = {
  text: string;
  start: number; // seconds
  end: number;   // seconds
};

/**
 * A parsed line from the user's script, before any API calls.
 */
export type ParsedSegment = {
  speaker: string;       // lowercased, validated against config/characters.ts
  text: string;          // the line to speak
  broll: string | null;  // filename in public/assets/, or null
};

/**
 * A fully rendered segment with audio and timings, ready for Remotion.
 */
export type RenderedSegment = {
  speaker: string;              // "peter", "stewie", ...
  audioUrl: string;             // "/generated/seg-001.mp3"
  durationSec: number;          // derived: lastWord.end + 0.15s tail padding
  broll: string | null;         // "/assets/test-broll.jpg" or null (full public path)
  words: Word[];
};

/**
 * The full response from POST /api/generate — exactly the shape fed to
 * <Player inputProps={...} /> after converting seconds to frames.
 */
export type GenerateResponse = {
  fps: 30;
  segments: RenderedSegment[];
};

/**
 * A frame-space segment used by Remotion (seconds converted to frames).
 * Built client-side from GenerateResponse before passing to <Player />.
 */
export type FrameSegment = {
  speaker: string;
  audioUrl: string;
  durationInFrames: number;
  broll: string | null;
  words: Array<{ text: string; startFrame: number; endFrame: number }>;
};

export type MainCompositionInputProps = {
  fps: 30;
  segments: FrameSegment[];
};
```

- [ ] **Step 2: Create `lib/toFrameSegments.ts` — the seconds→frames converter shared by server and client**

```ts
// lib/toFrameSegments.ts
import type { FrameSegment, GenerateResponse, MainCompositionInputProps } from "./types";

/**
 * Converts a server `GenerateResponse` (seconds-based) into Remotion
 * `MainCompositionInputProps` (frames-based). Used by both the API route
 * (to persist a render-ready props file) and the page (to feed <Player />),
 * so the conversion lives in one place.
 */
export function toFrameSegments(resp: GenerateResponse): MainCompositionInputProps {
  const fps = resp.fps;
  const segments: FrameSegment[] = resp.segments.map((seg) => {
    const durationInFrames = Math.max(1, Math.round(seg.durationSec * fps));
    const words = seg.words.map((w) => {
      const startFrame = Math.round(w.start * fps);
      const endFrame = Math.max(startFrame + 1, Math.round(w.end * fps));
      return { text: w.text, startFrame, endFrame };
    });
    return {
      speaker: seg.speaker,
      audioUrl: seg.audioUrl,
      durationInFrames,
      broll: seg.broll,
      words,
    };
  });
  return { fps: 30, segments };
}
```

- [ ] **Step 3: Verify it compiles**

```bash
npx tsc --noEmit
```
Expected: no output (zero errors). If you see errors, fix typos and re-run.

---

## Task 5: Write the script parser (`lib/parseScript.ts`)

**Files:**
- Create: `lib/parseScript.ts`

- [ ] **Step 1: Create `lib/parseScript.ts`**

```ts
// lib/parseScript.ts
import { getCharacter, listCharacterNames } from "@/config/characters";
import type { ParsedSegment } from "./types";

export class ScriptParseError extends Error {
  constructor(public lineNumber: number, public rawLine: string, message: string) {
    super(`Line ${lineNumber}: ${message} — "${rawLine}"`);
    this.name = "ScriptParseError";
  }
}

/**
 * Parses a script into segments. Format per line:
 *
 *   Name: text to speak
 *   Name: [filename.jpg] text to speak
 *
 * Blank lines are ignored. Lines that don't match throw ScriptParseError.
 */
export function parseScript(raw: string): ParsedSegment[] {
  const lines = raw.split(/\r?\n/);
  const segments: ParsedSegment[] = [];

  // Matches "Name: " followed by optional "[filename] " followed by text.
  // Group 1: speaker name (letters/digits/_/-)
  // Group 2: optional broll filename (everything inside brackets)
  // Group 3: the spoken text
  const lineRegex = /^\s*([A-Za-z0-9_-]+)\s*:\s*(?:\[([^\]]+)\]\s*)?(.+?)\s*$/;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    if (rawLine.trim() === "") continue; // skip blanks

    const match = lineRegex.exec(rawLine);
    if (!match) {
      throw new ScriptParseError(
        i + 1,
        rawLine,
        `Expected format "Name: text" or "Name: [image.jpg] text"`,
      );
    }

    const [, rawName, brollRaw, text] = match;
    const speaker = rawName.toLowerCase();

    if (!getCharacter(speaker)) {
      throw new ScriptParseError(
        i + 1,
        rawLine,
        `Unknown speaker "${rawName}". Known characters: ${listCharacterNames().join(", ")}`,
      );
    }

    segments.push({
      speaker,
      text: text.trim(),
      broll: brollRaw ? brollRaw.trim() : null,
    });
  }

  return segments;
}
```

- [ ] **Step 2: Verify compilation**

```bash
npx tsc --noEmit
```
Expected: zero errors.

- [ ] **Step 3: Smoke-test the parser with a one-off Node script**

Create a temporary file `scratch-parse.ts` at the project root:

```ts
// scratch-parse.ts
import { parseScript, ScriptParseError } from "./lib/parseScript";

const sample = `
Peter: Hey Stewie, check out this crazy app.
Stewie: [test-broll.jpg] What is this absolute madness?
Peter: It writes brainrot videos for you.
`;

try {
  const result = parseScript(sample);
  console.log(JSON.stringify(result, null, 2));
} catch (e) {
  if (e instanceof ScriptParseError) {
    console.error("PARSE ERROR:", e.message);
  } else {
    throw e;
  }
}
```

Run it:

```bash
npx tsx scratch-parse.ts
```

(If `tsx` isn't installed: `npm install -D tsx` first, then re-run.)

Expected output:
```json
[
  { "speaker": "peter",  "text": "Hey Stewie, check out this crazy app.", "broll": null },
  { "speaker": "stewie", "text": "What is this absolute madness?",         "broll": "test-broll.jpg" },
  { "speaker": "peter",  "text": "It writes brainrot videos for you.",     "broll": null }
]
```

- [ ] **Step 4: Delete the scratch file**

```bash
rm scratch-parse.ts
```

---

## Task 6: ElevenLabs TTS library (`lib/elevenlabs.ts`)

**Files:**
- Create: `lib/elevenlabs.ts`

- [ ] **Step 1: Create `lib/elevenlabs.ts`**

```ts
// lib/elevenlabs.ts
// Thin wrapper around the ElevenLabs text-to-speech API.
// Reference: https://elevenlabs.io/docs/api-reference/text-to-speech

const BASE_URL = "https://api.elevenlabs.io/v1/text-to-speech";

/**
 * Converts a line of text to an mp3 using a specific ElevenLabs voice.
 * Returns the raw mp3 bytes as a Buffer.
 * Throws on any non-2xx response, with the body text in the error message.
 */
export async function synthesizeSpeech(params: {
  text: string;
  voiceId: string;
}): Promise<Buffer> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    throw new Error("Missing ELEVENLABS_API_KEY in .env.local");
  }

  const response = await fetch(`${BASE_URL}/${params.voiceId}`, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text: params.text,
      model_id: "eleven_multilingual_v2",
      voice_settings: {
        stability: 0.4,
        similarity_boost: 0.8,
        style: 0.3,
        use_speaker_boost: true,
      },
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`ElevenLabs TTS failed (${response.status}): ${body}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}
```

- [ ] **Step 2: Verify compilation**

```bash
npx tsc --noEmit
```
Expected: zero errors.

---

## Task 7: Whisper transcription library (`lib/whisper.ts`)

**Files:**
- Create: `lib/whisper.ts`

- [ ] **Step 1: Create `lib/whisper.ts`**

```ts
// lib/whisper.ts
// Thin wrapper around OpenAI's Whisper API with word-level timestamps.
// Reference: https://platform.openai.com/docs/api-reference/audio/createTranscription

import type { Word } from "./types";

const URL = "https://api.openai.com/v1/audio/transcriptions";

// Raw word shape returned by the OpenAI API. Across different API revisions
// the word-timestamp data has been exposed either as a top-level `words`
// array OR nested under each `segments[].words`. We accept both so this code
// keeps working through API drift.
type RawWord = { word: string; start: number; end: number };

type VerboseJsonResponse = {
  words?: RawWord[];
  segments?: Array<{
    words?: RawWord[];
  }>;
};

/**
 * Transcribes an mp3 buffer and returns word-level timestamps in seconds.
 * Uses OpenAI's whisper-1 model with `timestamp_granularities: ["word", "segment"]`
 * so we get BOTH shapes the API might return, then we flatten whichever is
 * populated.
 */
export async function transcribeWords(mp3: Buffer): Promise<Word[]> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("Missing OPENAI_API_KEY in .env.local");
  }

  // Multipart form with the mp3 as a File-like blob.
  // We request BOTH word and segment granularities so the response is
  // guaranteed to contain word-level data in at least one of the two shapes.
  const form = new FormData();
  const blob = new Blob([mp3], { type: "audio/mpeg" });
  form.append("file", blob, "segment.mp3");
  form.append("model", "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("timestamp_granularities[]", "segment");

  const response = await fetch(URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: form,
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Whisper transcription failed (${response.status}): ${body}`);
  }

  const data = (await response.json()) as VerboseJsonResponse;

  // Extract words from whichever shape the API returned.
  // Priority 1: top-level `words` array (newer API shape).
  // Priority 2: flatten `segments[].words` arrays (older / alternate shape).
  let rawWords: RawWord[] = [];
  if (Array.isArray(data.words) && data.words.length > 0) {
    rawWords = data.words;
  } else if (Array.isArray(data.segments)) {
    for (const seg of data.segments) {
      if (Array.isArray(seg.words)) {
        rawWords.push(...seg.words);
      }
    }
  }

  if (rawWords.length === 0) {
    throw new Error(
      "Whisper returned no word timestamps. Is the audio silent or corrupt? " +
        `Raw response keys: ${Object.keys(data).join(", ")}`,
    );
  }

  return rawWords.map((w) => ({
    text: w.word,
    start: w.start,
    end: w.end,
  }));
}
```

- [ ] **Step 2: Verify compilation**

```bash
npx tsc --noEmit
```
Expected: zero errors.

---

## Task 8: The `/api/generate` route — orchestration

**Files:**
- Create: `app/api/generate/route.ts`

- [ ] **Step 1: Create `app/api/generate/route.ts`**

```ts
// app/api/generate/route.ts
import { NextResponse } from "next/server";
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { parseScript, ScriptParseError } from "@/lib/parseScript";
import { synthesizeSpeech } from "@/lib/elevenlabs";
import { transcribeWords } from "@/lib/whisper";
import { getCharacter } from "@/config/characters";
import { toFrameSegments } from "@/lib/toFrameSegments";
import type { GenerateResponse, RenderedSegment } from "@/lib/types";

// Disable caching — every request generates fresh audio.
export const dynamic = "force-dynamic";

const GENERATED_DIR = path.join(process.cwd(), "public", "generated");
const ASSETS_DIR = path.join(process.cwd(), "public", "assets");
const TAIL_PADDING_SEC = 0.15;

export async function POST(req: Request) {
  let body: { script?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON with a `script` field." }, { status: 400 });
  }

  if (typeof body.script !== "string" || body.script.trim() === "") {
    return NextResponse.json({ error: "`script` must be a non-empty string." }, { status: 400 });
  }

  // Step 1: parse the script.
  let parsed;
  try {
    parsed = parseScript(body.script);
  } catch (e) {
    if (e instanceof ScriptParseError) {
      return NextResponse.json(
        { error: e.message, lineNumber: e.lineNumber, rawLine: e.rawLine },
        { status: 400 },
      );
    }
    throw e;
  }

  if (parsed.length === 0) {
    return NextResponse.json({ error: "Script parsed to zero segments — did you paste it?" }, { status: 400 });
  }

  // Step 2: make sure the output dir exists.
  await mkdir(GENERATED_DIR, { recursive: true });

  // Step 3: for each parsed segment, run TTS + Whisper sequentially.
  const rendered: RenderedSegment[] = [];
  try {
    for (let i = 0; i < parsed.length; i++) {
      const seg = parsed[i];
      const char = getCharacter(seg.speaker);
      if (!char) {
        // parseScript already validated this, but TS can't prove it.
        throw new Error(`Unknown speaker "${seg.speaker}" slipped past the parser.`);
      }

      // Run TTS.
      const mp3 = await synthesizeSpeech({
        text: seg.text,
        voiceId: char.elevenLabsVoiceId,
      });

      // Save mp3 to disk so the browser can load it via <Audio src="/generated/...">
      const filename = `seg-${String(i).padStart(3, "0")}.mp3`;
      const fsPath = path.join(GENERATED_DIR, filename);
      await writeFile(fsPath, mp3);
      const audioUrl = `/generated/${filename}`;

      // Run Whisper for word-level timings.
      const words = await transcribeWords(mp3);

      // Duration = last word's end + tail padding (see spec §6).
      const durationSec = words[words.length - 1].end + TAIL_PADDING_SEC;

      // Handle B-roll: check that the referenced file exists; degrade gracefully.
      let brollUrl: string | null = null;
      if (seg.broll) {
        const brollPath = path.join(ASSETS_DIR, seg.broll);
        try {
          const { access } = await import("node:fs/promises");
          await access(brollPath);
          brollUrl = `/assets/${seg.broll}`;
        } catch {
          console.warn(`[generate] B-roll file missing, segment ${i} will render without it: ${seg.broll}`);
          brollUrl = null;
        }
      }

      rendered.push({
        speaker: seg.speaker,
        audioUrl,
        durationSec,
        broll: brollUrl,
        words,
      });
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: message }, { status: 500 });
  }

  const response: GenerateResponse = {
    fps: 30,
    segments: rendered,
  };

  // Persist the frame-space props next to the audio so `npm run render`
  // can consume them directly without any manual JSON editing. This is
  // what makes the final render step in Task 13 a single command.
  const frameProps = toFrameSegments(response);
  const latestPath = path.join(GENERATED_DIR, "latest.json");
  await writeFile(latestPath, JSON.stringify(frameProps, null, 2));

  return NextResponse.json(response);
}
```

- [ ] **Step 2: Verify compilation**

```bash
npx tsc --noEmit
```
Expected: zero errors.

- [ ] **Step 3: Smoke test the API with curl**

Start the dev server in one terminal:
```bash
npm run dev
```

In a second terminal, POST the smoke-test script:
```bash
curl -X POST http://localhost:3000/api/generate \
  -H "Content-Type: application/json" \
  -d '{"script":"Peter: Hey Stewie, check this out.\nStewie: [test-broll.jpg] What is this madness?\nPeter: It writes brainrot videos for you."}' \
  | python3 -m json.tool
```

Expected: pretty-printed JSON with a top-level `fps: 30` and a `segments` array of length 3. Each segment has `speaker`, `audioUrl` (like `/generated/seg-000.mp3`), `durationSec` (a number > 0), `broll` (`"/assets/test-broll.jpg"` for segment 1, `null` for 0 and 2), and `words` (an array of objects with `text`, `start`, `end`).

Also verify that three mp3 files AND `latest.json` appeared:
```bash
ls public/generated/
```
Expected:
```
latest.json
seg-000.mp3
seg-001.mp3
seg-002.mp3
```

Peek at `latest.json` to confirm it's the frame-space props (not seconds):
```bash
cat public/generated/latest.json | python3 -m json.tool | head -20
```
Expected: a JSON object with `"fps": 30` and a `segments` array whose entries have `durationInFrames`, and whose `words` entries have `startFrame`/`endFrame` (integers), not `start`/`end` (seconds).

Play one to make sure it's a real voice (macOS):
```bash
afplay public/generated/seg-000.mp3
```

Stop the dev server.

**If this step fails:** the error JSON body will tell you which API call failed (ElevenLabs vs. Whisper). Check your keys in `.env.local` and your voice IDs in `config/characters.ts`.

---

## Task 9: Build three of the Remotion layers (Background, Audio, Character)

**Files:**
- Create: `remotion/BackgroundLayer.tsx`, `remotion/AudioLayer.tsx`, `remotion/CharacterLayer.tsx`

- [ ] **Step 1: Create `remotion/BackgroundLayer.tsx`**

```tsx
// remotion/BackgroundLayer.tsx
import { AbsoluteFill, Video, staticFile } from "remotion";

/**
 * Looping Minecraft parkour background. Plays muted and covers the full frame.
 * Rendered once at the composition root (not per-segment) so it plays
 * continuously across every segment.
 *
 * We use <Video loop /> rather than <OffthreadVideo>. OffthreadVideo is faster
 * for rendering long videos but it does NOT natively restart a clip that ends
 * before the composition does — a 30-second parkour clip behind a 90-second
 * script would freeze on its last frame for the remaining 60 seconds. <Video>
 * loads the whole clip into an HTMLVideoElement, which means the native `loop`
 * attribute does the right thing automatically. For a 16 MB background clip
 * this tradeoff is fine; dev preview and final render both loop correctly.
 */
export const BackgroundLayer: React.FC = () => {
  return (
    <AbsoluteFill>
      <Video
        src={staticFile("assets/background.mp4")}
        muted
        loop
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
    </AbsoluteFill>
  );
};
```

- [ ] **Step 2: Create `remotion/AudioLayer.tsx`**

```tsx
// remotion/AudioLayer.tsx
import { Audio, staticFile } from "remotion";

/**
 * Plays one segment's generated voice audio. Rendered inside a per-segment
 * <Sequence>, which time-aligns it to the segment's start frame automatically.
 */
export const AudioLayer: React.FC<{ audioUrl: string }> = ({ audioUrl }) => {
  // audioUrl starts with "/generated/..." — staticFile expects the path
  // relative to `public/`, so strip the leading slash.
  const src = audioUrl.startsWith("/") ? audioUrl.slice(1) : audioUrl;
  return <Audio src={staticFile(src)} />;
};
```

- [ ] **Step 3: Create `remotion/CharacterLayer.tsx`**

```tsx
// remotion/CharacterLayer.tsx
import { AbsoluteFill, Img, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { getCharacter } from "@/config/characters";

/**
 * Bottom-center character cutout. Springs in from below at segment start.
 * Reads the current frame *within the segment's <Sequence>*, so frame 0
 * here means "the first frame of this character's line".
 */
export const CharacterLayer: React.FC<{ speaker: string }> = ({ speaker }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const character = getCharacter(speaker);
  if (!character) {
    // Graceful fallback — shouldn't happen if the API validated the speaker.
    return null;
  }

  // Spring in: translate from +200px (offscreen) to 0 over ~12 frames.
  const enter = spring({
    frame,
    fps,
    config: { damping: 12, stiffness: 180, mass: 0.6 },
  });
  const translateY = (1 - enter) * 200;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        paddingBottom: 80,
      }}
    >
      <Img
        src={staticFile(`assets/${character.imageFile}`)}
        style={{
          maxHeight: "55%",
          maxWidth: "80%",
          objectFit: "contain",
          transform: `translateY(${translateY}px)`,
        }}
      />
    </AbsoluteFill>
  );
};
```

- [ ] **Step 4: Verify compilation**

```bash
npx tsc --noEmit
```
Expected: zero errors.

---

## Task 10: Build the remaining two Remotion layers (BRoll, Caption)

**Files:**
- Create: `remotion/BRollLayer.tsx`, `remotion/CaptionLayer.tsx`

- [ ] **Step 1: Create `remotion/BRollLayer.tsx`**

```tsx
// remotion/BRollLayer.tsx
import { AbsoluteFill, Img, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

/**
 * Top-half B-roll image popup. Springs to full scale over the first ~10 frames.
 */
export const BRollLayer: React.FC<{ brollUrl: string }> = ({ brollUrl }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 10, stiffness: 200, mass: 0.5 },
  });
  const scale = 0.8 + enter * 0.2; // 0.8 → 1.0

  // brollUrl starts with "/assets/...". Strip leading slash for staticFile().
  const src = brollUrl.startsWith("/") ? brollUrl.slice(1) : brollUrl;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-start",
        alignItems: "center",
        paddingTop: 180,
      }}
    >
      <Img
        src={staticFile(src)}
        style={{
          maxWidth: "80%",
          maxHeight: "35%",
          objectFit: "contain",
          borderRadius: 16,
          boxShadow: "0 10px 40px rgba(0,0,0,0.6)",
          transform: `scale(${scale})`,
        }}
      />
    </AbsoluteFill>
  );
};
```

- [ ] **Step 2: Create `remotion/CaptionLayer.tsx`**

```tsx
// remotion/CaptionLayer.tsx
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";

type FrameWord = { text: string; startFrame: number; endFrame: number };

/**
 * Center-screen word-by-word captions in the classic "brainrot" style:
 * Impact font, bright yellow, thick black stroke, subtle scale pop on each word.
 * Reads the current frame relative to its segment's <Sequence> and renders
 * whichever word is currently active.
 */
export const CaptionLayer: React.FC<{ words: FrameWord[] }> = ({ words }) => {
  const frame = useCurrentFrame();

  // Find the word whose [startFrame, endFrame] window contains the current frame.
  const activeIndex = words.findIndex((w) => frame >= w.startFrame && frame < w.endFrame);
  if (activeIndex === -1) return null;
  const active = words[activeIndex];

  // Scale pop: 1.0 → 1.1 → 1.0 over the first 4 frames of this word.
  const localFrame = frame - active.startFrame;
  const scale = interpolate(localFrame, [0, 2, 4], [1.0, 1.12, 1.0], {
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <div
        style={{
          fontFamily: '"Impact", "Arial Black", "Helvetica Neue", sans-serif',
          fontSize: 140,
          fontWeight: 900,
          color: "#FFFF00",
          WebkitTextStroke: "8px black",
          textShadow:
            "4px 4px 0 #000, -4px -4px 0 #000, 4px -4px 0 #000, -4px 4px 0 #000, 0 6px 0 #000",
          textTransform: "uppercase",
          letterSpacing: 2,
          transform: `scale(${scale})`,
          padding: "0 40px",
          textAlign: "center",
          maxWidth: "90%",
          lineHeight: 1.1,
        }}
      >
        {active.text.trim()}
      </div>
    </AbsoluteFill>
  );
};
```

- [ ] **Step 3: Verify compilation**

```bash
npx tsc --noEmit
```
Expected: zero errors.

---

## Task 11: Wire up `MainComposition` and preview in Remotion Studio

**Files:**
- Modify: `remotion/MainComposition.tsx` (replace the stub)
- Modify: `remotion/Root.tsx` (update defaultProps for a live preview)

- [ ] **Step 1: Replace `remotion/MainComposition.tsx` with the real implementation**

```tsx
// remotion/MainComposition.tsx
import { AbsoluteFill, Sequence } from "remotion";
import type { MainCompositionInputProps } from "@/lib/types";
import { BackgroundLayer } from "./BackgroundLayer";
import { AudioLayer } from "./AudioLayer";
import { CharacterLayer } from "./CharacterLayer";
import { BRollLayer } from "./BRollLayer";
import { CaptionLayer } from "./CaptionLayer";

export const MainComposition: React.FC<MainCompositionInputProps> = ({ segments }) => {
  // Compute cumulative frame offsets so each segment's <Sequence> starts
  // exactly when the previous one ends.
  let cursor = 0;
  const placedSegments = segments.map((seg) => {
    const from = cursor;
    cursor += seg.durationInFrames;
    return { ...seg, from };
  });

  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {/* Full-composition background (plays once across the whole video). */}
      <BackgroundLayer />

      {/* Per-segment layers wrapped in <Sequence>. */}
      {placedSegments.map((seg, i) => (
        <Sequence
          key={i}
          from={seg.from}
          durationInFrames={seg.durationInFrames}
          name={`seg-${i}-${seg.speaker}`}
        >
          <AudioLayer audioUrl={seg.audioUrl} />
          {seg.broll && <BRollLayer brollUrl={seg.broll} />}
          <CharacterLayer speaker={seg.speaker} />
          <CaptionLayer words={seg.words} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
```

- [ ] **Step 2: Update `remotion/Root.tsx` with realistic default props**

Replace the file entirely:

```tsx
// remotion/Root.tsx
import { Composition, getInputProps } from "remotion";
import { MainComposition } from "./MainComposition";
import type { MainCompositionInputProps } from "@/lib/types";

// Hardcoded fallback props so Remotion Studio can render something without
// running the Next.js API. These reference seg-000.mp3 through seg-002.mp3,
// which you generated in Task 8. If you haven't run Task 8 yet, the preview
// will show "Media not found" errors — expected. The real preview happens
// in the Next.js app via <Player />, not here.
const DEFAULT_PROPS: MainCompositionInputProps = {
  fps: 30,
  segments: [
    {
      speaker: "peter",
      audioUrl: "/generated/seg-000.mp3",
      durationInFrames: 90, // ~3 seconds; updated dynamically at runtime
      broll: null,
      words: [
        { text: "Hey", startFrame: 0, endFrame: 15 },
        { text: "Stewie", startFrame: 15, endFrame: 40 },
        { text: "check", startFrame: 40, endFrame: 60 },
        { text: "this", startFrame: 60, endFrame: 75 },
        { text: "out", startFrame: 75, endFrame: 90 },
      ],
    },
    {
      speaker: "stewie",
      audioUrl: "/generated/seg-001.mp3",
      durationInFrames: 75,
      broll: "/assets/test-broll.jpg",
      words: [
        { text: "What", startFrame: 0, endFrame: 18 },
        { text: "is", startFrame: 18, endFrame: 30 },
        { text: "this", startFrame: 30, endFrame: 48 },
        { text: "madness", startFrame: 48, endFrame: 75 },
      ],
    },
  ],
};

const totalFrames = DEFAULT_PROPS.segments.reduce(
  (sum, s) => sum + s.durationInFrames,
  0,
);

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="Main"
        component={MainComposition}
        durationInFrames={totalFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_PROPS}
        // `calculateMetadata` lets the real frontend pass different-length
        // input props at render time and adjusts durationInFrames dynamically.
        calculateMetadata={({ props }) => {
          const total = props.segments.reduce(
            (sum, s) => sum + s.durationInFrames,
            0,
          );
          return {
            durationInFrames: Math.max(1, total),
            props,
          };
        }}
      />
    </>
  );
};
```

- [ ] **Step 3: Verify compilation**

```bash
npx tsc --noEmit
```
Expected: zero errors.

- [ ] **Step 4: Preview in Remotion Studio**

```bash
npm run studio
```
Expected: browser opens Remotion Studio. The "Main" composition shows the parkour background with characters springing up at the bottom, a B-roll image in the top during the second segment, and yellow Impact captions flashing word-by-word. Audio plays when you click play.

**If anything looks wrong:**
- **No video background** → double-check `public/assets/background.mp4` exists and is a valid mp4.
- **"Media not found" for mp3s** → you haven't run Task 8's smoke test yet (or you deleted `public/generated/`). Re-run the curl from Task 8 Step 3 to regenerate the three mp3s, then refresh Studio.
- **Captions look plain instead of yellow+stroke** → Impact font isn't installed on your machine. On macOS it should be there by default; if not, install it or edit `CaptionLayer.tsx` to use `"Arial Black"`.

Stop the studio with `Ctrl+C`.

---

## Task 12: Build the single webpage — textarea, Generate button, `<Player />`

**Files:**
- Modify: `app/page.tsx` (replace the scaffolding placeholder)

- [ ] **Step 1: Replace `app/page.tsx` with the full UI**

```tsx
// app/page.tsx
"use client";

import { useCallback, useMemo, useState } from "react";
import { Player } from "@remotion/player";
import { MainComposition } from "@/remotion/MainComposition";
import { toFrameSegments } from "@/lib/toFrameSegments";
import type { GenerateResponse, MainCompositionInputProps } from "@/lib/types";

const DEFAULT_SCRIPT = `Peter: Hey Stewie, check out this crazy app.
Stewie: [test-broll.jpg] What is this absolute madness?
Peter: It writes brainrot videos for you.`;

type UiState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; props: MainCompositionInputProps }
  | { kind: "error"; message: string };

export default function Home() {
  const [script, setScript] = useState(DEFAULT_SCRIPT);
  const [state, setState] = useState<UiState>({ kind: "idle" });

  const handleGenerate = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script }),
      });
      const data = await res.json();
      if (!res.ok) {
        setState({ kind: "error", message: data.error ?? `HTTP ${res.status}` });
        return;
      }
      const resp = data as GenerateResponse;
      const props = toFrameSegments(resp);
      setState({ kind: "ready", props });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setState({ kind: "error", message });
    }
  }, [script]);

  const totalFrames = useMemo(() => {
    if (state.kind !== "ready") return 150;
    return state.props.segments.reduce((s, seg) => s + seg.durationInFrames, 0) || 150;
  }, [state]);

  return (
    <main className="min-h-screen bg-zinc-950 text-white p-6">
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left column: controls */}
        <section className="flex flex-col gap-4">
          <h1 className="text-3xl font-bold">Brainrot Video Generator</h1>
          <p className="text-sm text-zinc-400">
            Format: <code className="bg-zinc-800 px-1 rounded">Name: line</code> or{" "}
            <code className="bg-zinc-800 px-1 rounded">Name: [image.jpg] line</code>. One per line.
          </p>
          <textarea
            className="w-full h-64 bg-zinc-900 border border-zinc-700 rounded p-3 font-mono text-sm"
            value={script}
            onChange={(e) => setScript(e.target.value)}
            spellCheck={false}
          />
          <button
            onClick={handleGenerate}
            disabled={state.kind === "loading"}
            className="bg-yellow-400 text-black font-bold py-3 px-6 rounded hover:bg-yellow-300 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {state.kind === "loading" ? "Generating…" : "Generate"}
          </button>

          {state.kind === "error" && (
            <div className="bg-red-950 border border-red-700 text-red-200 rounded p-3 text-sm whitespace-pre-wrap">
              {state.message}
            </div>
          )}

          <div className="text-xs text-zinc-500 mt-4 border-t border-zinc-800 pt-4">
            <p className="font-semibold text-zinc-400 mb-1">To export an MP4:</p>
            <p>
              After you&apos;re happy with the preview, open a terminal and run{" "}
              <code className="bg-zinc-800 px-1 rounded">npm run render</code>. The final video will
              be written to <code className="bg-zinc-800 px-1 rounded">out.mp4</code> in the project
              root.
            </p>
          </div>
        </section>

        {/* Right column: player */}
        <section className="flex flex-col gap-4">
          <h2 className="text-xl font-semibold">Preview</h2>
          <div className="bg-black rounded overflow-hidden" style={{ aspectRatio: "9 / 16" }}>
            {state.kind === "ready" ? (
              <Player
                component={MainComposition}
                durationInFrames={totalFrames}
                fps={30}
                compositionWidth={1080}
                compositionHeight={1920}
                inputProps={state.props}
                controls
                style={{ width: "100%", height: "100%" }}
              />
            ) : (
              <div className="h-full w-full flex items-center justify-center text-zinc-600 text-sm">
                {state.kind === "loading" ? "Generating audio and timings…" : "Click Generate to preview."}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
```

- [ ] **Step 2: Verify compilation**

```bash
npx tsc --noEmit
```
Expected: zero errors. If there are Next.js-specific type errors, make sure you installed the deps from Task 2 and the types from Task 4.

- [ ] **Step 3: End-to-end smoke test**

```bash
npm run dev
```

Open http://localhost:3000. You should see:
- A dark page with "Brainrot Video Generator" on the left
- A textarea pre-filled with the default 3-line sample script
- A yellow "Generate" button
- A 9:16 preview box on the right with "Click Generate to preview."

Click **Generate**.

Expected sequence (~10–30 seconds total):
1. Button changes to "Generating…"
2. Eventually the preview loads on the right
3. The preview auto-sizes to 9:16
4. Click play — you should hear both voices in sequence, see characters spring up from the bottom, see the test B-roll pop in during Stewie's line, and see yellow Impact captions flash word-by-word in the center

**If it fails:**
- **Red error box** → the message is verbatim from the server. Common causes: wrong API key (check `.env.local`), wrong voice ID (check `config/characters.ts`), ElevenLabs out of credits, network blocked.
- **Player loads but no audio** → browser autoplay policy. Click the play button manually. If still silent, check that `public/generated/seg-000.mp3` exists and plays in QuickTime.
- **Player loads but no background video** → check `public/assets/background.mp4` exists and is a valid mp4.
- **Characters upside-down or oversized** → the PNG's aspect ratio is unusual. Edit `CharacterLayer.tsx`'s `maxHeight` and `maxWidth`.

Stop the dev server.

---

## Task 13: Render the final MP4

**Files:**
- Reads: `public/generated/latest.json` (written automatically by `/api/generate`)
- Produces: `out.mp4` (gitignored)

Because the API route from Task 8 writes `public/generated/latest.json` every time you click Generate, this task is a single command. No manual frame counting, no JSON editing.

- [ ] **Step 1: Lock in the final preview**

Run the dev server, click Generate with your final script, and confirm the preview looks the way you want:

```bash
npm run dev
```

In your browser at http://localhost:3000: paste your script, click Generate, watch the preview, tweak and re-generate until you're happy. The last Generate click is the one that gets rendered. Stop the dev server (`Ctrl+C`).

- [ ] **Step 2: Confirm `latest.json` exists and is fresh**

```bash
ls -la public/generated/latest.json
```
Expected: the file exists with a modification time that matches your last Generate click.

- [ ] **Step 3: Render the MP4**

```bash
npm run render
```

This runs the `render` script you added in Task 2 Step 5, which expands to `remotion render remotion/index.ts Main out.mp4 --props=./public/generated/latest.json` — so it automatically picks up the props file the API route wrote on your last Generate click.

Expected: progress bars for bundling → rendering → encoding. Final line: `+ out.mp4 (X MB)`. Render time is roughly 1–3× the video's play length on a modern Mac.

- [ ] **Step 4: Play the result**

```bash
open out.mp4
```

Expected: a vertical 9:16 mp4 that matches what you saw in the browser preview — parkour background, characters talking, captions flashing, optional B-roll popping in.

**🎉 Done.** This is the minimum viable build from the spec.

---

## Post-build checklist

- [ ] Watch the final `out.mp4` at full size and check: caption timing matches the audio, characters appear for the right speaker, B-roll appears during the right line, background loops smoothly.
- [ ] Save your favorite smoke-test script somewhere outside `public/` so you can iterate on new videos without losing it.
- [ ] Resist the urge to add features. The spec's Section 12 lists the things you might add *later* (upload UI, export button, auth, deployment) — each one is its own spec and plan.

## Troubleshooting reference (collected from all tasks)

| Symptom | Likely cause | Fix |
|---|---|---|
| `Missing ELEVENLABS_API_KEY` error | `.env.local` missing or not loaded | Ensure file exists at project root, restart `npm run dev` |
| `401 Unauthorized` from ElevenLabs | Wrong or expired key | Regenerate at elevenlabs.io |
| `voice_not_found` from ElevenLabs | Wrong voice ID in `config/characters.ts` | Copy a fresh ID from the voice library |
| Whisper returns 0 words | Audio too short, silent, or corrupt | Test the mp3 in QuickTime first |
| Background video freezes midway through a long script | `<Video loop>` stopped respecting the loop attribute (rare; usually a Remotion version bug) | Verify Remotion version with `npm ls remotion`; if stuck, wrap in `<Loop durationInFrames={N}>` where N is the clip's length in frames |
| Background video renders slowly | `<Video>` holds the whole clip in memory, which is slower than `OffthreadVideo` for large backgrounds | If your script is always shorter than your background clip, you can swap `Video` → `OffthreadVideo` in `BackgroundLayer.tsx` and drop the `loop` prop |
| Captions render as plain text, no outline | Impact font not installed | Install Impact or accept the `Arial Black` fallback |
| `next dev` crashes with Remotion import errors | Turbopack enabled | Remove `--turbo` from `package.json`'s `dev` script |
| `public/generated/` not auto-served | Next.js serves `public/` statically; files appear at `/generated/...` at runtime | Hard-refresh the browser after generation |
