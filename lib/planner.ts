import "server-only";

import { CHARACTERS, listCharacterNames } from "@/config/characters";
import type { CompanyConfig } from "@/config/brand";
import { openaiStructuredOutput } from "./openai";
import { normalizeForMatch } from "./parseScript";
import type {
  HighlightSource,
  InputSegment,
  PlannedBroll,
  PlannedSegment,
  SpeakerSource,
} from "./types";

type PlannerSegment = {
  id: string;
  speaker: string;
  highlightPhrases: string[];
  brollEnabled: boolean;
  brollSearchQuery: string;
  brollReactionQuery: string;
  brollGenerationPrompt: string;
  brollAnchorPhrase: string;
  brollConfidence: number;
  brollReason: string;
};

type PlannerResponse = {
  segments: PlannerSegment[];
};

function buildFallbackPlan(segments: InputSegment[]): PlannedSegment[] {
  const speakerNames = listCharacterNames();
  return segments.map((segment, index) => {
    const fallbackSpeaker =
      segment.manualSpeaker ??
      speakerNames[index % Math.max(1, speakerNames.length)] ??
      "peter";
    const speakerSource: SpeakerSource = segment.manualSpeaker
      ? "manual"
      : "inferred";
    const highlightSource: HighlightSource =
      segment.manualHighlightPhrases.length > 0 ? "manual" : "none";

    return {
      id: segment.id,
      lineNumber: segment.lineNumber,
      rawLine: segment.rawLine,
      text: segment.text,
      speaker: fallbackSpeaker,
      speakerSource,
      manualBroll: segment.manualBroll,
      highlightPhrases: segment.manualHighlightPhrases,
      highlightSource,
      brollPlan: segment.manualBroll
        ? {
            decisionSource: "manual",
            searchQuery: "",
            reactionQuery: "",
            generationPrompt: "",
            anchorPhrase: null,
            confidence: 1,
            visualReason: "Manual B-roll override.",
          }
        : null,
    };
  });
}

function sanitizeSpeaker(candidate: string | undefined, fallback: string): string {
  if (!candidate) {
    return fallback;
  }

  const normalized = candidate.toLowerCase().trim();
  return CHARACTERS[normalized] ? normalized : fallback;
}

function sanitizeHighlightPhrases(phrases: string[], text: string): string[] {
  const seen = new Set<string>();
  const normalizedText = text
    .split(/\s+/)
    .map((token) => normalizeForMatch(token))
    .filter(Boolean);

  return phrases
    .map((phrase) => phrase.trim())
    .filter((phrase) => phrase.length > 0)
    .filter((phrase) => {
      const normalizedTokens = phrase
        .split(/\s+/)
        .map((token) => normalizeForMatch(token))
        .filter(Boolean);
      if (normalizedTokens.length === 0) {
        return false;
      }
      return normalizedTokens.some((token) => normalizedText.includes(token));
    })
    .filter((phrase) => {
      const key = phrase.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .slice(0, 4);
}

function sanitizeAnchorPhrase(candidate: string, text: string): string | null {
  const phrase = candidate.trim();
  if (!phrase) {
    return null;
  }

  const phraseTokens = phrase
    .split(/\s+/)
    .map((token) => normalizeForMatch(token))
    .filter(Boolean);
  const textTokens = text
    .split(/\s+/)
    .map((token) => normalizeForMatch(token))
    .filter(Boolean);

  if (
    phraseTokens.length === 0 ||
    !phraseTokens.every((token) => textTokens.includes(token))
  ) {
    return null;
  }

  return phrase;
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(0, Math.min(1, value));
}

export async function planSegments(
  segments: InputSegment[],
  company?: CompanyConfig,
): Promise<PlannedSegment[]> {
  if (segments.length === 0) {
    return [];
  }

  const speakerNames = listCharacterNames();
  if (speakerNames.length === 0) {
    throw new Error("No characters are configured in config/characters.ts");
  }

  const plannerPrompt = [
    "You are planning a short-form vertical video made from dialogue lines.",
    "Return exactly one plan object for each segment id.",
    "Available speakers must only come from the provided character list.",
    "Rules:",
    "- If manualSpeaker is present, keep that speaker exactly.",
    "- If manualHighlightPhrases is non-empty, keep only those exact phrases and do not invent new ones.",
    "- If manualBroll is present, treat B-roll as enabled and focus on the best anchor phrase for timing.",
    "- Be aggressive with B-roll. The analyzed @interviewpeter reels use B-roll on more than half of sampled frames.",
    "- Enable B-roll for named tools, websites, GitHub repos, resources, stats, lists, job titles, interview panic, strong reactions, and punchlines.",
    "- Only skip B-roll for pure filler lines with no concrete visual or emotional reaction.",
    "- highlightPhrases must be short phrases copied from the line text, not summaries.",
    "- brollAnchorPhrase must be a short phrase from the line text. Use an empty string if no specific anchor is appropriate.",
    "- brollSearchQuery should be concise and visual, suitable for an image search engine.",
    "- Prefer screenshot_app or screenshot_text style search queries for concrete sites, repos, roadmaps, certifications, tool lists, and proof.",
    "- Prefer chart/data queries for growth, rankings, salary, market size, or percentages.",
    "- Prefer meme/reaction queries for panic, confusion, rejection, disbelief, unemployment, or punchlines.",
    "- brollReactionQuery should find a reaction GIF or short meme clip matching the emotional tone of the line, not the literal content.",
    "- Good brollReactionQuery examples: 'mind blown reaction', 'counting money celebration', 'shocked face meme', 'confused math lady', 'mic drop'.",
    "- Bad brollReactionQuery examples: 'salary comparison chart', 'enterprise SaaS office', 'pay cut concept'.",
    "- brollReactionQuery should be 2-4 words maximum, focused on reaction, emotion, or meme language.",
    "- brollGenerationPrompt should describe a clean still image with no text overlay, no watermark, and a simple readable subject.",
    "- Prefer alternating speakers across loose dialogue when it feels natural.",
    company
      ? `Active company: ${company.name}. Engagement strategy: ${company.engagementStrategy.join(" ")}`
      : "",
    company
      ? `Company B-roll strategy: ${company.brollStrategy.join(" ")}`
      : "",
    "",
    "Characters:",
    JSON.stringify(
      Object.entries(CHARACTERS).map(([name, character]) => ({
        name,
        displayName: character.displayName,
        persona: character.persona,
        visualDescription: character.visualDescription,
      })),
      null,
      2,
    ),
    "",
    "Segments:",
    JSON.stringify(
      segments.map((segment) => ({
        id: segment.id,
        lineNumber: segment.lineNumber,
        text: segment.text,
        manualSpeaker: segment.manualSpeaker,
        manualBroll: segment.manualBroll,
        manualHighlightPhrases: segment.manualHighlightPhrases,
      })),
      null,
      2,
    ),
  ].join("\n");

  try {
    const plan = await openaiStructuredOutput<PlannerResponse>({
      prompt: plannerPrompt,
      schemaName: "segment_plan",
      maxOutputTokens: 2200,
      schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          segments: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                id: { type: "string" },
                speaker: { type: "string", enum: speakerNames },
                highlightPhrases: {
                  type: "array",
                  items: { type: "string" },
                  maxItems: 2,
                },
                brollEnabled: { type: "boolean" },
                brollSearchQuery: { type: "string" },
                brollReactionQuery: { type: "string" },
                brollGenerationPrompt: { type: "string" },
                brollAnchorPhrase: { type: "string" },
                brollConfidence: { type: "number" },
                brollReason: { type: "string" },
              },
              required: [
                "id",
                "speaker",
                "highlightPhrases",
                "brollEnabled",
                "brollSearchQuery",
                "brollReactionQuery",
                "brollGenerationPrompt",
                "brollAnchorPhrase",
                "brollConfidence",
                "brollReason",
              ],
            },
          },
        },
        required: ["segments"],
      },
    });

    const planById = new Map(plan.segments.map((segment) => [segment.id, segment]));

    return segments.map((segment, index) => {
      const planned = planById.get(segment.id);
      const fallbackSpeaker =
        segment.manualSpeaker ??
        speakerNames[index % Math.max(1, speakerNames.length)] ??
        "peter";
      const speaker = sanitizeSpeaker(planned?.speaker, fallbackSpeaker);
      const speakerSource: SpeakerSource = segment.manualSpeaker
        ? "manual"
        : "inferred";

      const highlightPhrases =
        segment.manualHighlightPhrases.length > 0
          ? segment.manualHighlightPhrases
          : sanitizeHighlightPhrases(planned?.highlightPhrases ?? [], segment.text);
      const highlightSource: HighlightSource =
        segment.manualHighlightPhrases.length > 0
          ? "manual"
          : highlightPhrases.length > 0
            ? "inferred"
            : "none";

      let brollPlan: PlannedBroll | null = null;
      if (segment.manualBroll) {
        brollPlan = {
          decisionSource: "manual",
          searchQuery: "",
          reactionQuery: "",
          generationPrompt: "",
          anchorPhrase: sanitizeAnchorPhrase(
            planned?.brollAnchorPhrase ?? "",
            segment.text,
          ),
          confidence: 1,
          visualReason: "Manual B-roll override.",
        };
      } else if (
        planned?.brollEnabled &&
        clampConfidence(planned.brollConfidence) >= 0.1
      ) {
        brollPlan = {
          decisionSource: "inferred",
          searchQuery: planned.brollSearchQuery.trim() || segment.text,
          reactionQuery: planned.brollReactionQuery.trim(),
          generationPrompt:
            planned.brollGenerationPrompt.trim() ||
            `Create a clean still image of: ${segment.text}`,
          anchorPhrase: sanitizeAnchorPhrase(planned.brollAnchorPhrase, segment.text),
          confidence: clampConfidence(planned.brollConfidence),
          visualReason: planned.brollReason.trim() || "Model-selected B-roll.",
        };
      }

      return {
        id: segment.id,
        lineNumber: segment.lineNumber,
        rawLine: segment.rawLine,
        text: segment.text,
        speaker,
        speakerSource,
        manualBroll: segment.manualBroll,
        highlightPhrases,
        highlightSource,
        brollPlan,
      };
    });
  } catch (error) {
    console.warn(
      "[planner] Falling back to heuristic planning:",
      error instanceof Error ? error.message : String(error),
    );
    return buildFallbackPlan(segments);
  }
}
