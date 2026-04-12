import { NextResponse } from "next/server";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseScript, ScriptParseError, normalizeForMatch } from "@/lib/parseScript";
import { synthesizeSpeech } from "@/lib/elevenlabs";
import { transcribeWords } from "@/lib/whisper";
import { getCharacter } from "@/config/characters";
import { toFrameSegments } from "@/lib/toFrameSegments";
import { planSegments } from "@/lib/planner";
import { resolveBrollForSegment } from "@/lib/broll";
import type { GenerateResponse, InputSegment, RenderedSegment } from "@/lib/types";

export const dynamic = "force-dynamic";

const GENERATED_DIR = path.join(process.cwd(), "public", "generated");
const TAIL_PADDING_SEC = 0.15;

/**
 * Whisper often misrecognizes technical terms (e.g. "malloc" → "MALIK").
 * Instead of maintaining a brittle correction map, we use the original script
 * words as the caption text and only take Whisper's word-level *timings*.
 * This aligns script words to Whisper words 1:1 when counts match, and falls
 * back to Whisper text when they don't (e.g. Whisper splits/merges words).
 */
function alignScriptWords(
  scriptText: string,
  whisperWords: Array<{ text: string; start: number; end: number }>,
): Array<{ text: string; start: number; end: number }> {
  const scriptTokens = scriptText.split(/\s+/).filter(Boolean);

  if (scriptTokens.length === whisperWords.length) {
    // 1:1 match — use script text with Whisper timing.
    return whisperWords.map((w, i) => ({
      text: scriptTokens[i],
      start: w.start,
      end: w.end,
    }));
  }

  // Count mismatch — Whisper split or merged words. Fall back to Whisper text
  // but still try to replace obvious 1:1 segments where we can.
  return whisperWords.map((w) => ({ ...w }));
}

function resolveHighlightIndices(
  rawWords: Array<{ text: string; start: number; end: number }>,
  phrases: string[],
): Set<number> {
  const highlighted = new Set<number>();
  const normalizedWords = rawWords.map((word) => normalizeForMatch(word.text));

  for (const phrase of phrases) {
    const tokens = phrase
      .split(/\s+/)
      .map((token) => normalizeForMatch(token))
      .filter(Boolean);

    if (tokens.length === 0) {
      continue;
    }

    let matched = false;
    for (
      let startIndex = 0;
      startIndex <= normalizedWords.length - tokens.length;
      startIndex++
    ) {
      let ok = true;
      for (let offset = 0; offset < tokens.length; offset++) {
        if (normalizedWords[startIndex + offset] !== tokens[offset]) {
          ok = false;
          break;
        }
      }

      if (ok) {
        for (let offset = 0; offset < tokens.length; offset++) {
          highlighted.add(startIndex + offset);
        }
        matched = true;
        break;
      }
    }

    if (!matched && tokens.length === 1) {
      normalizedWords.forEach((word, index) => {
        if (word === tokens[0]) {
          highlighted.add(index);
        }
      });
    }
  }

  return highlighted;
}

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

  let parsed: InputSegment[];
  try {
    parsed = parseScript(body.script);
  } catch (error) {
    if (error instanceof ScriptParseError) {
      return NextResponse.json(
        {
          error: error.message,
          lineNumber: error.lineNumber,
          rawLine: error.rawLine,
        },
        { status: 400 },
      );
    }
    throw error;
  }

  if (parsed.length === 0) {
    return NextResponse.json(
      { error: "Script parsed to zero segments. Did you paste any lines?" },
      { status: 400 },
    );
  }

  await mkdir(GENERATED_DIR, { recursive: true });

  const planned = await planSegments(parsed);
  const rendered: RenderedSegment[] = [];

  try {
    for (let index = 0; index < planned.length; index++) {
      const segment = planned[index];
      const character = getCharacter(segment.speaker);
      if (!character) {
        throw new Error(`Unknown speaker "${segment.speaker}" slipped past planning.`);
      }

      const mp3 = await synthesizeSpeech({
        text: segment.text,
        voiceId: character.elevenLabsVoiceId,
      });

      const fileName = `seg-${String(index).padStart(3, "0")}.mp3`;
      const filePath = path.join(GENERATED_DIR, fileName);
      await writeFile(filePath, mp3);
      const audioUrl = `/generated/${fileName}`;

      const rawWords = await transcribeWords(mp3);
      // Use original script text for captions, Whisper only for timing.
      const alignedWords = alignScriptWords(segment.text, rawWords);
      const highlightIndices = resolveHighlightIndices(
        alignedWords,
        segment.highlightPhrases,
      );
      const words = alignedWords.map((word, wordIndex) => ({
        ...word,
        highlighted: highlightIndices.has(wordIndex) ? true : undefined,
      }));

      const durationSec = words[words.length - 1].end + TAIL_PADDING_SEC;
      const broll = await resolveBrollForSegment({
        segment,
        words,
        durationSec,
      });

      rendered.push({
        id: segment.id,
        lineNumber: segment.lineNumber,
        text: segment.text,
        speaker: segment.speaker,
        speakerSource: segment.speakerSource,
        highlightPhrases: segment.highlightPhrases,
        highlightSource: segment.highlightSource,
        audioUrl,
        durationSec,
        broll,
        words,
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }

  const response: GenerateResponse = {
    fps: 30,
    segments: rendered,
  };

  const frameProps = toFrameSegments(response);
  const latestPath = path.join(GENERATED_DIR, "latest.json");
  await writeFile(latestPath, JSON.stringify(frameProps, null, 2));

  return NextResponse.json(response);
}
