// Shared types used by the API route, libraries, and Remotion components.

import type { CompanyId } from "@/config/brand";

export type SpeakerSource = "manual" | "inferred";
export type HighlightSource = "manual" | "inferred" | "none";
export type BrollSource = "manual" | "brave" | "generated" | "klipy" | "giphy";
export type BrollMediaType = "image" | "gif" | "video";

/**
 * A single word with its start and end time in seconds, relative to the
 * segment audio file.
 */
export type Word = {
  text: string;
  start: number;
  end: number;
  highlighted?: boolean;
  highlightColor?: string;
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
  reactionQuery: string;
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
  mediaType: BrollMediaType;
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
  companyId: CompanyId;
  companyAssetFolder: string;
  segments: RenderedSegment[];
};

export type FrameWord = {
  text: string;
  startFrame: number;
  endFrame: number;
  highlighted?: boolean;
  highlightColor?: string;
};

export type FrameCaptionGroup = {
  text: string;
  startFrame: number;
  endFrame: number;
  words: FrameWord[];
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
  captionGroups: FrameCaptionGroup[];
};

export type MainCompositionInputProps = {
  fps: 30;
  companyId: CompanyId;
  companyAssetFolder: string;
  segments: FrameSegment[];
};

export type LinkedinExtractRequest = {
  url: string;
};

export type LinkedinMediaItem = {
  type: string;
  url: string | null;
  thumbnailUrl: string | null;
};

export type LinkedinPost = {
  sourceUrl: string;
  canonicalUrl: string | null;
  authorName: string | null;
  authorHeadline: string | null;
  companyName: string | null;
  postText: string;
  postDate: string | null;
  reactionCount: number | null;
  commentCount: number | null;
  shareCount: number | null;
  media: LinkedinMediaItem[];
  raw: unknown;
};

export type LinkedinExtractResponse = {
  post: LinkedinPost;
};

export type ViralScriptVariant = {
  id: string;
  angle: string;
  title: string;
  hook: string;
  script: string;
  caption: string;
  cta: string;
  visualBeats: string[];
  score: number;
};

export type ViralRewriteRequest = {
  companyId: CompanyId;
  post: LinkedinPost;
  mode?: "full" | "hooks-only";
  intensity?: "normal" | "aggressive";
};

export type ManualLinkedinPostInput = {
  sourceUrl?: string | null;
  authorName?: string | null;
  authorHeadline?: string | null;
  companyName?: string | null;
  postDate?: string | null;
  postText: string;
};

export type ViralRewriteResponse = {
  companyId: CompanyId;
  originalPost: LinkedinPost;
  recommendedVariantId: string;
  variants: ViralScriptVariant[];
};

export type HistoryEntry = {
  id: string;
  createdAt: string;
  companyId: CompanyId;
  sourceUrl: string | null;
  authorName: string | null;
  companyName: string | null;
  postText: string;
  recommendedVariantId: string | null;
  variants: ViralScriptVariant[];
  selectedScript: string | null;
  renderedAt: string | null;
  outputFile: string | null;
};
