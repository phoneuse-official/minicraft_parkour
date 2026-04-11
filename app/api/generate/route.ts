// app/api/generate/route.ts
import { NextResponse } from "next/server";
import { writeFile, mkdir, access } from "node:fs/promises";
import path from "node:path";
import {
  parseScript,
  ScriptParseError,
  normalizeForMatch,
} from "@/lib/parseScript";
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
    return NextResponse.json(
      { error: "Body must be JSON with a `script` field." },
      { status: 400 },
    );
  }

  if (typeof body.script !== "string" || body.script.trim() === "") {
    return NextResponse.json(
      { error: "`script` must be a non-empty string." },
      { status: 400 },
    );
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
    return NextResponse.json(
      { error: "Script parsed to zero segments — did you paste it?" },
      { status: 400 },
    );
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
        throw new Error(
          `Unknown speaker "${seg.speaker}" slipped past the parser.`,
        );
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
      const rawWords = await transcribeWords(mp3);

      // Mark any word whose normalized form matches an entry in this
      // segment's `highlights` list. Matching is case-insensitive and
      // punctuation-insensitive, so "{beat}" in the script matches "beat,"
      // from Whisper.
      const highlightSet = new Set(seg.highlights);
      const words = rawWords.map((w) => ({
        ...w,
        highlighted: highlightSet.has(normalizeForMatch(w.text))
          ? true
          : undefined,
      }));

      // Duration = last word's end + tail padding (see spec §6).
      const durationSec = words[words.length - 1].end + TAIL_PADDING_SEC;

      // Handle B-roll: check that the referenced file exists; degrade gracefully.
      let brollUrl: string | null = null;
      if (seg.broll) {
        const brollPath = path.join(ASSETS_DIR, seg.broll);
        try {
          await access(brollPath);
          brollUrl = `/assets/${seg.broll}`;
        } catch {
          console.warn(
            `[generate] B-roll file missing, segment ${i} will render without it: ${seg.broll}`,
          );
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
