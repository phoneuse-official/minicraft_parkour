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
  const blob = new Blob([new Uint8Array(mp3)], { type: "audio/mpeg" });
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
    throw new Error(
      `Whisper transcription failed (${response.status}): ${body}`,
    );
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
