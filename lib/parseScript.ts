// lib/parseScript.ts
import { getCharacter, listCharacterNames } from "@/config/characters";
import type { ParsedSegment } from "./types";

export class ScriptParseError extends Error {
  constructor(
    public lineNumber: number,
    public rawLine: string,
    message: string,
  ) {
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

    // Extract {keyword} highlights: strip the braces from the spoken text
    // (so TTS doesn't say "brace"), and collect the words for later matching
    // against Whisper's transcribed output.
    const highlights: string[] = [];
    const cleanedText = text
      .trim()
      .replace(/\{([^}]+)\}/g, (_full, phrase: string) => {
        // A single {marker} can contain multiple words ("{galaxy brain}") —
        // split on whitespace so each individual word can be highlighted.
        for (const w of phrase.trim().split(/\s+/)) {
          highlights.push(normalizeForMatch(w));
        }
        return phrase;
      });

    segments.push({
      speaker,
      text: cleanedText,
      broll: brollRaw ? brollRaw.trim() : null,
      highlights,
    });
  }

  return segments;
}

/**
 * Lowercases and strips common punctuation so that `"beat!"` in the script
 * matches `"beat"` from Whisper.
 */
export function normalizeForMatch(word: string): string {
  return word.toLowerCase().replace(/[.,!?;:"'\u2018\u2019\u201C\u201D]/g, "");
}
