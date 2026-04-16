import { NextResponse } from "next/server";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { getCharacter } from "@/config/characters";
import { resolveBrollForSegment } from "@/lib/broll";
import { synthesizeSpeech } from "@/lib/elevenlabs";
import { updateHistorySelection } from "@/lib/history";
import { planSegments } from "@/lib/planner";
import { normalizeForMatch, parseScript, ScriptParseError } from "@/lib/parseScript";
import { toFrameSegments } from "@/lib/toFrameSegments";
import type { GenerateResponse, InputSegment, RenderedSegment } from "@/lib/types";
import { transcribeWords } from "@/lib/whisper";

export const dynamic = "force-dynamic";

const GENERATED_DIR = path.join(process.cwd(), "public", "generated");
const TAIL_PADDING_SEC = 0.45;
const INTER_SEGMENT_PAUSE_SEC = 0.2;
const HIGHLIGHT_COLORS = ["#EF4444", "#22C55E", "#3B82F6", "#F59E0B", "#A855F7"];

function stripJunkTokens(text: string): string {
  return text
    .replace(/\bvertical\s*\|\s*(peter|stewie)\b/gi, "")
    .replace(/\b(peter|stewie)\s*\|\s*vertical\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function normalizeSpokenNumbers(text: string): string {
  return text
    .replace(/\$\s*(\d+)k\b/gi, "$1 thousand dollars")
    .replace(/\$\s*(\d+)m\b/gi, "$1 million dollars")
    .replace(/\b(\d+)k\b/gi, "$1 thousand")
    .replace(/\b(\d+)m\b/gi, "$1 million")
    .replace(/\bL\s*(\d+)\b/g, "level $1")
    .replace(/\b(\d+)%\b/g, "$1 percent")
    .trim();
}

function prepareSpokenText(text: string): string {
  return normalizeSpokenNumbers(stripJunkTokens(text));
}

function alignScriptWords(
  scriptText: string,
  whisperWords: Array<{ text: string; start: number; end: number }>,
): Array<{ text: string; start: number; end: number }> {
  const scriptTokens = scriptText.split(/\s+/).filter(Boolean);
  if (scriptTokens.length === whisperWords.length) {
    return whisperWords.map((word, index) => ({
      text: scriptTokens[index],
      start: word.start,
      end: word.end,
    }));
  }
  return whisperWords.map((word) => ({ ...word }));
}

function resolveHighlightIndices(
  rawWords: Array<{ text: string; start: number; end: number }>,
  phrases: string[],
): Map<number, string> {
  const highlighted = new Map<number, string>();
  const normalizedWords = rawWords.map((word) => normalizeForMatch(word.text));

  phrases.slice(0, HIGHLIGHT_COLORS.length).forEach((phrase, phraseIndex) => {
    const color = HIGHLIGHT_COLORS[phraseIndex];
    const tokens = phrase
      .split(/\s+/)
      .map((token) => normalizeForMatch(token))
      .filter(Boolean);

    if (tokens.length === 0) {
      return;
    }

    for (let startIndex = 0; startIndex <= normalizedWords.length - tokens.length; startIndex++) {
      let ok = true;
      for (let offset = 0; offset < tokens.length; offset++) {
        if (normalizedWords[startIndex + offset] !== tokens[offset]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        for (let offset = 0; offset < tokens.length; offset++) {
          highlighted.set(startIndex + offset, color);
        }
        return;
      }
    }
  });

  return highlighted;
}

export async function PATCH(req: Request) {
  let body: { script?: string; lineNumber?: number; replacementText?: string; sourceUrl?: string; postText?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON." }, { status: 400 });
  }

  if (!body.script || typeof body.lineNumber !== "number" || !body.replacementText) {
    return NextResponse.json({ error: "`script`, `lineNumber`, and `replacementText` are required." }, { status: 400 });
  }

  const lines = body.script.split(/\r?\n/);
  if (body.lineNumber < 1 || body.lineNumber > lines.length) {
    return NextResponse.json({ error: "Invalid lineNumber." }, { status: 400 });
  }

  lines[body.lineNumber - 1] = body.replacementText;
  const nextScript = lines.join("\n");

  let parsed: InputSegment[];
  try {
    parsed = parseScript(nextScript);
  } catch (error) {
    if (error instanceof ScriptParseError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }

  await mkdir(GENERATED_DIR, { recursive: true });
  const planned = await planSegments(parsed);
  const rendered: RenderedSegment[] = [];
  const usedBrollUrls = new Set<string>();

  for (let index = 0; index < planned.length; index++) {
    const segment = planned[index];
    const spokenText = prepareSpokenText(segment.text);
    const character = getCharacter(segment.speaker);
    if (!character) {
      throw new Error(`Unknown speaker "${segment.speaker}" slipped past planning.`);
    }

    const mp3 = await synthesizeSpeech({ text: spokenText, voice: character.voice });
    const fileName = `seg-${String(index).padStart(3, "0")}.mp3`;
    await writeFile(path.join(GENERATED_DIR, fileName), mp3);
    const audioUrl = `/generated/${fileName}`;

    const rawWords = await transcribeWords(mp3);
    const alignedWords = alignScriptWords(spokenText, rawWords);
    const highlightIndices = resolveHighlightIndices(alignedWords, segment.highlightPhrases);
    const words = alignedWords.map((word, wordIndex) => ({
      ...word,
      highlighted: highlightIndices.has(wordIndex) ? true : undefined,
      highlightColor: highlightIndices.get(wordIndex),
    }));

    const durationSec = words[words.length - 1].end + TAIL_PADDING_SEC + INTER_SEGMENT_PAUSE_SEC;
    const broll = await resolveBrollForSegment({ segment, words, durationSec, usedBrollUrls });
    if (broll?.url) {
      usedBrollUrls.add(broll.url);
    }

    rendered.push({
      id: segment.id,
      lineNumber: segment.lineNumber,
      text: spokenText,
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

  const response: GenerateResponse = { fps: 30, segments: rendered };
  await writeFile(path.join(GENERATED_DIR, "latest.json"), JSON.stringify(toFrameSegments(response), null, 2));
  await updateHistorySelection({
    sourceUrl: body.sourceUrl ?? null,
    postText: body.postText ?? null,
    selectedScript: nextScript,
  });

  return NextResponse.json({ script: nextScript, response });
}
