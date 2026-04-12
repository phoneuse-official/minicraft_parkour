// Shared types used by the API route, libraries, and Remotion components.

export type SpeakerSource = "manual" | "inferred";
export type HighlightSource = "manual" | "inferred" | "none";
export type BrollSource = "manual" | "brave" | "generated";

/**
 * A single word with its start and end time in seconds, relative to the
 * segment audio file.
 */
export type Word = {
  text: string;
  start: number;
  end: number;
  highlighted?: boolean;
};

/**
 * A single line from the user's input before any model planning happens.
 * Manual overrides can be mixed into otherwise loose text.
 */
export type InputSegment = {
  id: string;
  lineNumber: number;
  rawLine: string;
  text: string;
  manualSpeaker: string | null;
  manualBroll: string | null;
  manualHighlightPhrases: string[];
};

export type PlannedBroll = {
  decisionSource: "manual" | "inferred";
  searchQuery: string;
  generationPrompt: string;
  anchorPhrase: string | null;
  confidence: number;
  visualReason: string;
};

export type PlannedSegment = {
  id: string;
  lineNumber: number;
  rawLine: string;
  text: string;
  speaker: string;
  speakerSource: SpeakerSource;
  manualBroll: string | null;
  highlightPhrases: string[];
  highlightSource: HighlightSource;
  brollPlan: PlannedBroll | null;
};

export type RenderedBroll = {
  url: string;
  start: number;
  end: number;
  source: BrollSource;
  query?: string;
  title?: string;
  anchorPhrase?: string | null;
  attributionUrl?: string;
  attributionSource?: string;
};

/**
 * A fully rendered segment with audio, timings, and optional B-roll.
 */
export type RenderedSegment = {
  id: string;
  lineNumber: number;
  text: string;
  speaker: string;
  speakerSource: SpeakerSource;
  highlightPhrases: string[];
  highlightSource: HighlightSource;
  audioUrl: string;
  durationSec: number;
  broll: RenderedBroll | null;
  words: Word[];
};

/**
 * The full response from POST /api/generate.
 */
export type GenerateResponse = {
  fps: 30;
  segments: RenderedSegment[];
};

export type FrameWord = {
  text: string;
  startFrame: number;
  endFrame: number;
  highlighted?: boolean;
};

export type FrameBroll = Omit<RenderedBroll, "start" | "end"> & {
  startFrame: number;
  endFrame: number;
};

/**
 * A frame-space segment used by Remotion.
 */
export type FrameSegment = {
  id: string;
  lineNumber: number;
  text: string;
  speaker: string;
  audioUrl: string;
  durationInFrames: number;
  broll: FrameBroll | null;
  words: FrameWord[];
};

export type MainCompositionInputProps = {
  fps: 30;
  segments: FrameSegment[];
};
