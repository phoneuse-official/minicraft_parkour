import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { getCompanyConfig } from "@/config/brand";
import { selectRandomBackgroundVideo } from "@/lib/backgroundSelection";
import { parseScript, ScriptParseError, normalizeForMatch } from "@/lib/parseScript";
import { synthesizeSpeech } from "@/lib/elevenlabs";
import { transcribeWords } from "@/lib/whisper";
import { getCharacter } from "@/config/characters";
import { INTER_SEGMENT_PAUSE_SEC, resolveSegmentDurationSec } from "@/lib/audioTiming";
import { toFrameSegments } from "@/lib/toFrameSegments";
import { planSegments } from "@/lib/planner";
import { resolveBrollForSegment } from "@/lib/broll";
import {
  GENERATED_DIR,
  generatedAssetUrl,
  getGeneratedPropsPath,
} from "@/lib/generatedPaths";
import { updateHistorySelection } from "@/lib/history";
import { getCompanyScopedVariantId, isSafeVariantId } from "@/lib/variant";
import type {
  GenerateResponse,
  InputSegment,
  MainCompositionInputProps,
  RenderedSegment,
} from "@/lib/types";

export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);

function validateMp3Bytes(bytes: Buffer): boolean {
  if (bytes.length < 3) return false;
  // ID3-tagged MP3
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true;
  // Raw MP3 frame sync: 0xFF followed by 0xE0–0xFF
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return true;
  return false;
}

async function measureMp3DurationSec(filePath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      filePath,
    ]);
    const parsed = parseFloat(stdout.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

const HIGHLIGHT_COLORS = ["#EF4444", "#22C55E", "#3B82F6", "#F59E0B", "#A855F7"];
const GENERATE_CONCURRENCY = 3;

function stripJunkTokens(text: string): string {
  return text
    .replace(/\bvertical\s*\|\s*(peter|stewie)\b/gi, "")
    .replace(/\b(peter|stewie)\s*\|\s*vertical\b/gi, "")
    .replace(/\bcaption\s*\|\s*(peter|stewie)\b/gi, "")
    .replace(/\b(peter|stewie)\s*\|\s*caption\b/gi, "")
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
    .replace(/\b(\d+)\/(\d+)\b/g, "$1 out of $2")
    .replace(/\b(\d+)%\b/g, "$1 percent")
    .replace(/\$\s*(\d{1,3})(\d{3})\b/g, "$1 $2 dollars")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function prepareSpokenText(text: string): string {
  return normalizeSpokenNumbers(stripJunkTokens(text));
}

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
          highlighted.set(startIndex + offset, color);
        }
        matched = true;
        break;
      }
    }

    if (!matched && tokens.length === 1) {
      normalizedWords.forEach((word, index) => {
        if (word === tokens[0]) {
          highlighted.set(index, color);
        }
      });
    }
  });

  return highlighted;
}

function encodeSse(event: string, data: unknown): Uint8Array {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  return new TextEncoder().encode(payload);
}

export async function POST(req: Request) {
  let body: {
    companyId?: unknown;
    script?: string;
    sourceUrl?: string;
    postText?: string;
    variantId?: unknown;
    enableBroll?: boolean;
  };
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
  const script = body.script;

  const company = getCompanyConfig(body.companyId);
  if (!company) {
    return NextResponse.json(
      { error: "`companyId` must be one of: interviewcoder, cluely." },
      { status: 400 },
    );
  }

  if (!isSafeVariantId(body.variantId)) {
    return NextResponse.json(
      { error: "`variantId` must be a lowercase slug." },
      { status: 400 },
    );
  }
  const variantId = body.variantId;

  let parsed: InputSegment[];
  try {
    parsed = parseScript(script);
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

  const scopedVariantId = getCompanyScopedVariantId(company.id, variantId);

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encodeSse(event, data));
      };

      try {
        await mkdir(GENERATED_DIR, { recursive: true });
        send("progress", { stage: "planning", progress: 0.05 });

        const planned = await planSegments(parsed, company);
        const rendered: Array<RenderedSegment | null> = new Array(planned.length).fill(null);
        const usedBrollUrls = new Set<string>();

        for (let start = 0; start < planned.length; start += GENERATE_CONCURRENCY) {
          const batch = planned.slice(start, start + GENERATE_CONCURRENCY);
          const batchResults = await Promise.all(
            batch.map(async (segment, batchIndex) => {
              const index = start + batchIndex;
              const spokenText = prepareSpokenText(segment.text);
              const character = getCharacter(segment.speaker);
              if (!character) {
                throw new Error(`Unknown speaker "${segment.speaker}" slipped past planning.`);
              }

              send("progress", {
                stage: "audio",
                segment: index + 1,
                total: planned.length,
                progress: 0.1 + (index / planned.length) * 0.7,
              });

              const mp3 = await synthesizeSpeech({
                text: spokenText,
                voice: character.voice,
              });

              const fileName = `seg-${scopedVariantId}-${String(index).padStart(3, "0")}.mp3`;
              const filePath = path.join(GENERATED_DIR, fileName);
              await writeFile(filePath, mp3);
              const audioUrl = generatedAssetUrl(fileName);

              if (!validateMp3Bytes(mp3)) {
                console.warn(`[generate] TTS returned invalid audio for segment ${index + 1} (${mp3.length}B), skipping segment.`);
                return { index, result: null };
              }

              const measuredSec = await measureMp3DurationSec(filePath);
              if (measuredSec === null) {
                console.warn(`[generate] ffprobe unavailable for ${fileName}, falling back to Whisper-estimated duration`);
              }

              const rawWords = await transcribeWords(mp3);
              const alignedWords = alignScriptWords(spokenText, rawWords);
              const highlightIndices = resolveHighlightIndices(
                alignedWords,
                segment.highlightPhrases,
              );
              const words = alignedWords.map((word, wordIndex) => ({
                ...word,
                highlighted: highlightIndices.has(wordIndex) ? true : undefined,
                highlightColor: highlightIndices.get(wordIndex),
              }));

              const durationSec = measuredSec !== null
                ? measuredSec + INTER_SEGMENT_PAUSE_SEC
                : resolveSegmentDurationSec(words);

              send("progress", {
                stage: "broll",
                segment: index + 1,
                total: planned.length,
                progress: 0.15 + (index / planned.length) * 0.75,
              });

              const broll = body.enableBroll === false
                ? null
                : await resolveBrollForSegment({
                    segment,
                    words,
                    durationSec,
                    company,
                    usedBrollUrls: new Set(usedBrollUrls),
                  });

              return {
                index,
                result: {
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
                } satisfies RenderedSegment,
              };
            }),
          );

          for (const item of batchResults) {
            if (item.result !== null && item.result.broll?.url) {
              usedBrollUrls.add(item.result.broll.url);
            }
            rendered[item.index] = item.result;
          }
        }

        const response: GenerateResponse = {
          fps: 30,
          companyId: company.id,
          companyAssetFolder: company.assetFolder,
          background: null,
          segments: rendered.filter((segment): segment is RenderedSegment => segment !== null),
        };

        const frameProps = toFrameSegments(response);
        response.background = selectRandomBackgroundVideo({
          companyId: company.id,
          fps: response.fps,
          segments: frameProps.segments,
        });
        const renderProps: MainCompositionInputProps = {
          ...frameProps,
          background: response.background,
        };

        const variantPath = getGeneratedPropsPath(company.id, variantId);
        await writeFile(variantPath, JSON.stringify(renderProps, null, 2));
        await updateHistorySelection({
          companyId: company.id,
          sourceUrl: body.sourceUrl ?? null,
          postText: body.postText ?? null,
          selectedScript: script,
        });

        send("done", response);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        send("error", { message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
