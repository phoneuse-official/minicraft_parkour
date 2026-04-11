// lib/types.ts
// Shared types used by the API route, libraries, and Remotion components.

/**
 * A single word with its start and end time in seconds, relative to the
 * segment's audio file (not the whole composition). `highlighted` means the
 * author wrapped this word in `{curly braces}` in the original script to
 * flag it for emphasis (red instead of yellow, slightly larger).
 */
export type Word = {
  text: string;
  start: number; // seconds
  end: number; // seconds
  highlighted?: boolean;
};

/**
 * A parsed line from the user's script, before any API calls. `highlights`
 * is a lowercased list of words the author wrapped in `{...}` — after Whisper
 * transcribes the audio, any transcribed word matching an entry here (case-
 * insensitive, punctuation-stripped) gets `highlighted: true`.
 */
export type ParsedSegment = {
  speaker: string; // lowercased, validated against config/characters.ts
  text: string; // the line to speak, with {braces} already stripped
  broll: string | null; // filename in public/assets/, or null
  highlights: string[]; // lowercase words to highlight, or [] if none
};

/**
 * A fully rendered segment with audio and timings, ready for Remotion.
 */
export type RenderedSegment = {
  speaker: string; // "peter", "stewie", ...
  audioUrl: string; // "/generated/seg-001.mp3"
  durationSec: number; // derived: lastWord.end + 0.15s tail padding
  broll: string | null; // "/assets/test-broll.jpg" or null (full public path)
  words: Word[];
};

/**
 * The full response from POST /api/generate — exactly the shape the frontend
 * converts to frames before passing to <Player inputProps={...} />.
 */
export type GenerateResponse = {
  fps: 30;
  segments: RenderedSegment[];
};

/**
 * A frame-space segment used by Remotion (seconds converted to frames).
 * Built by lib/toFrameSegments from GenerateResponse.
 */
export type FrameSegment = {
  speaker: string;
  audioUrl: string;
  durationInFrames: number;
  broll: string | null;
  words: Array<{
    text: string;
    startFrame: number;
    endFrame: number;
    highlighted?: boolean;
  }>;
};

export type MainCompositionInputProps = {
  fps: 30;
  segments: FrameSegment[];
};
