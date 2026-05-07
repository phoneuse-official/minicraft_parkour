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
  brollVisualType:
    | "company_visual"
    | "person_visual"
    | "data_visual"
    | "source_receipt"
    | "reaction_meme"
    | "playbook_visual"
    | "proof"
    | "screenshot"
    | "reaction"
    | "chart"
    | "data_card"
    | "proof_card"
    | "playbook_card"
    | "generated"
    | "none";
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
            visualType: "screenshot",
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

function sanitizeVisualType(value: string | undefined): PlannedBroll["visualType"] {
  if (
    value === "company_visual" ||
    value === "person_visual" ||
    value === "data_visual" ||
    value === "source_receipt" ||
    value === "reaction_meme" ||
    value === "playbook_visual" ||
    value === "proof" ||
    value === "screenshot" ||
    value === "reaction" ||
    value === "chart" ||
    value === "data_card" ||
    value === "proof_card" ||
    value === "playbook_card" ||
    value === "generated" ||
    value === "none"
  ) {
    return value;
  }
  return "none";
}

function applyBrollBudget(segments: PlannedSegment[]): PlannedSegment[] {
  const targetAutoBroll = Math.min(
    segments.length,
    Math.max(6, Math.min(14, Math.ceil(segments.length / 1.8))),
  );
  const maxAutoBroll = Math.min(segments.length, Math.max(targetAutoBroll, 14));
  const manualCount = segments.filter((segment) => segment.manualBroll).length;
  const targetInferredBroll = Math.max(0, targetAutoBroll - manualCount);
  const scored = segments
    .map((segment, index) => ({ segment, index }))
    .filter(({ segment }) => segment.brollPlan && segment.brollPlan.decisionSource !== "manual")
    .map((item) => {
      const priority: Record<PlannedBroll["visualType"], number> = {
        company_visual: 5.5,
        person_visual: 5.25,
        data_visual: 5.5,
        source_receipt: 5,
        reaction_meme: 4.75,
        playbook_visual: 4.75,
        proof: 5,
        screenshot: 5,
        chart: 4,
        data_card: 4.5,
        proof_card: 2,
        playbook_card: 4,
        reaction: 3,
        generated: 1,
        none: 0,
      };
      return {
        ...item,
        score:
          (item.segment.brollPlan?.confidence ?? 0) +
          (priority[item.segment.brollPlan?.visualType ?? "none"] ?? 0),
      };
    });

  const keep = new Set<number>();
  const bucketCount = Math.max(1, Math.min(targetInferredBroll, scored.length));
  for (let bucket = 0; bucket < bucketCount; bucket++) {
    const start = Math.floor((bucket * segments.length) / bucketCount);
    const end = Math.max(start + 1, Math.floor(((bucket + 1) * segments.length) / bucketCount));
    const winner = scored
      .filter((item) => item.index >= start && item.index < end && !keep.has(item.index))
      .sort((left, right) => right.score - left.score)[0];
    if (winner) {
      keep.add(winner.index);
    }
  }

  for (const item of [...scored].sort((left, right) => right.score - left.score)) {
    if (keep.size >= maxAutoBroll || keep.size >= targetInferredBroll) {
      break;
    }
    keep.add(item.index);
  }

  return segments.map((segment, index) =>
    segment.brollPlan?.decisionSource === "inferred" && !keep.has(index)
      ? { ...segment, brollPlan: null }
      : segment,
  );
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
    "- B-roll should feel like imagination fuel, not a compliance board. Quality5 should be visually alive, but balanced: realistic tech workplace, news/editorial, or adult animated sitcom energy.",
    "- Across a 90-second script, plan B-roll roughly every 1-2 dialogue lines. A 15-19 line script should usually have 8-12 meaningful B-roll beats.",
    "- Spread B-roll across the whole script. Do not put most visuals in the first third. The middle and final third also need visual beats.",
    "- Enable B-roll only for concrete visual anchors: real companies, real people, websites, GitHub repos, stats, salary numbers, headcount deltas, source receipts, playbook steps, or strong Peter reaction beats.",
    "- Viral proof/tutorial overlay mode: the strongest B-roll often looks like a real screenshot, app screen, website receipt, settings panel, workflow step, source proof, task screen, payout screen, or camera-roll example. The viewer should feel they are seeing the exact thing being explained.",
    "- For how-to, resource, platform, tool, marketplace, payout, dataset, app, website, or step-by-step lines, prefer screenshot/source_receipt/company_visual/playbook_visual over generated metaphors.",
    "- For phone/data marketplace stories, show concrete user-side visuals: camera roll grid, upload task, video/audio recording prompt, task marketplace list, payout receipt, consent/license check, or source website receipt.",
    "- Do not use abstract generated charts unless the line contains sourced numbers or a real numeric comparison.",
    "- Skip B-roll for abstract emotional phrases, vague punchlines, filler, transition words, and weak lines like 'Picture it, 2026' or 'It is 2026'. These must be none.",
    "- brollVisualType must be one of: company_visual, person_visual, data_visual, source_receipt, reaction_meme, playbook_visual, generated, none.",
    "- Use company_visual when the line names a real company. The search query must include the company plus the concrete context, e.g. 'Microsoft layoffs news', 'NVIDIA new grad salary posting', 'Atlassian AI layoffs', 'Luel AI training data marketplace'.",
    "- Use person_visual when the line names a real person. The search query must include the real person and company/topic, e.g. 'Sam Altman OpenAI interview'. If search fails, generated metaphor/caricature energy is acceptable; avoid photorealistic fake portraits.",
    "- Use data_visual for clean numeric contradictions, salary/ranking/headcount/pay deltas, or two-number comparisons. The search query should include the key number and subject.",
    "- Use source_receipt only when the line points to a real article, post, filing, job posting, GitHub repo, or website with a concrete source-like query. Never use it for generic dialogue or weak sentences.",
    "- Use reaction_meme for Peter shock/confusion/panic/diabolical/money/rejection lines. Use a 2-4 word meme query. If no GIF exists, a cursed/generated reaction visual is acceptable.",
    "- Use playbook_visual for step-by-step mechanisms such as Step 1, Step 2, Step 3, rules, funnels, or process breakdowns.",
    "- Do not use proof_card as a generic fallback. A card with random words is worse than no B-roll.",
    "- Use generated prompts for grounded comedic metaphors: office chaos, hiring committee maze, job board confusion, resume pile, LeetCode arcade, recruiter ghost, money pressure, waiting room, etc.",
    "- Generated visuals should be either semi-realistic editorial or adult animated sitcom style. Avoid psychedelic hallucination, toxic gas, giant emoji mascots, huge smiley faces, hellscapes, gore, demonic imagery, nightmare faces, and red/orange dominated palettes.",
    "- Do not generate fake product UI, pricing pages, login pages, checkout screens, or offer graphics. InterviewCoder fake pricing remains forbidden.",
    "- highlightPhrases must be short phrases copied from the line text, not summaries.",
    "- brollAnchorPhrase must be a short phrase from the line text. Use an empty string if no specific anchor is appropriate.",
    "- brollSearchQuery should be concise and visual, suitable for an image search engine. It must name the company/person/data topic when present.",
    "- Prefer screenshot_app or screenshot_text style search queries for concrete sites, repos, roadmaps, certifications, tool lists, and proof.",
    "- Prefer chart/data queries for growth, rankings, salary, market size, or percentages.",
    "- Prefer meme/reaction queries for panic, confusion, rejection, disbelief, unemployment, or punchlines.",
    "- brollReactionQuery should find a reaction GIF or short meme clip matching the emotional tone of the line, not the literal content.",
    "- Good brollReactionQuery examples: 'mind blown reaction', 'counting money celebration', 'shocked face meme', 'confused math lady', 'mic drop'.",
    "- Bad brollReactionQuery examples: 'salary comparison chart', 'enterprise SaaS office', 'pay cut concept'.",
    "- brollReactionQuery should be 2-4 words maximum, focused on reaction, emotion, or meme language.",
    "- brollGenerationPrompt should be vivid when search/GIF might be weak. Make it funny, concrete, and visual, but not extreme, trippy, or acid-colored. Avoid plain stock-photo wording.",
    "- Never generate product screenshots, pricing pages, login pages, app UI, checkout screens, website mocks, logos, or branded offer graphics.",
    "- For brand/product/pricing/website lines, leave brollGenerationPrompt empty. Use search/manual assets only.",
    "- Prefer alternating speakers across loose dialogue when it feels natural.",
    company
      ? `Active company: ${company.name}. Engagement strategy: ${company.engagementStrategy.join(" ")}`
      : "",
    company
      ? `Company B-roll strategy: ${company.brollStrategy.join(" ")}`
      : "",
    company?.id === "luel"
      ? [
          "Luel-specific B-roll rules:",
          "- Prefer local/manual Luel assets for lines about Luel, rights-cleared datasets, verified contributors, multimodal data, enterprise procurement, creator uploads, or payouts.",
          "- Generated Luel visuals must look clean, editorial, and credible. No spammy money graphics, no neon doom, no psychedelic AI blobs, no fake website UI.",
          "- Best Luel visual anchors: creator recording a dataset, enterprise data buyer reviewing licensed data, multimodal image/audio/video/text tiles, clean license-check mark, data marketplace pipeline.",
          "- Best Luel overlay direction: phone camera roll, upload task, voice/video recording prompt, payout/Venmo-style receipt, 24-48 hour payout timeline, 15-30 dollars per hour pay range, 40+ countries contributor map, and luel.ai source receipt.",
        ].join("\n")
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
                brollVisualType: {
                  type: "string",
                enum: [
                  "company_visual",
                  "person_visual",
                  "data_visual",
                  "source_receipt",
                  "reaction_meme",
                  "playbook_visual",
                  "generated",
                  "none",
                ],
                },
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
                "brollVisualType",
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

    const plannedSegments = segments.map((segment, index) => {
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
          visualType: "screenshot",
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
        sanitizeVisualType(planned.brollVisualType) !== "none" &&
        clampConfidence(planned.brollConfidence) >= 0.45
      ) {
        const visualType = sanitizeVisualType(planned.brollVisualType);
        brollPlan = {
          decisionSource: "inferred",
          visualType,
          searchQuery: planned.brollSearchQuery.trim(),
          reactionQuery: planned.brollReactionQuery.trim(),
          generationPrompt:
            visualType === "generated"
              ? planned.brollGenerationPrompt.trim()
              : "",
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
    return applyBrollBudget(plannedSegments);
  } catch (error) {
    console.warn(
      "[planner] Falling back to heuristic planning:",
      error instanceof Error ? error.message : String(error),
    );
    return buildFallbackPlan(segments);
  }
}
