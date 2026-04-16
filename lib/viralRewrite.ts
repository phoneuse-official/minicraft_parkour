import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { openaiStructuredOutput } from "./openai";
import type { LinkedinPost, ViralRewriteResponse, ViralScriptVariant } from "./types";

type RewriteVariant = {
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

type RewriteModelResponse = {
  recommendedVariantId: string;
  variants: RewriteVariant[];
};

type HookEvaluation = {
  evaluations: Array<{
    id: string;
    scrollStoppingScore: number;
    curiosityGapScore: number;
    emotionalChargeScore: number;
    notes: string;
  }>;
};

type VariantQualityReport = {
  ok: boolean;
  score: number;
  issues: string[];
};

const MIN_DIALOGUE_LINES = 6;
const MAX_DIALOGUE_LINES = 12;
const MAX_WORDS_PER_LINE = 14;
const BRAINROT_HOOK_PATTERNS = [
  "Peter says something wildly confident and slightly wrong; Stewie instantly calls it out.",
  "Open with disbelief, shock, or a contrarian claim in the first line.",
  "Make the first two lines feel like the viewer walked into an argument halfway through.",
  "Use a curiosity gap: hint at a painful mistake, salary surprise, or hidden truth.",
  "The hook should feel scroll-stopping, emotionally loaded, and impossible to ignore.",
];

const LEVELSFYI_ANGLES = [
  "salary shock",
  "negotiation mistake",
  "promotion truth",
  "career myth",
  "FAANG compensation surprise",
  "job market reality check",
  "interview mistake",
  "hidden leveling insight",
];

const HOOK_TEMPLATES_PATH = path.join(
  process.cwd(),
  "docs",
  "references",
  "hook-templates.json",
);

const DIALOGUE_TEMPLATES_PATH = path.join(
  process.cwd(),
  "docs",
  "references",
  "dialogue-templates.json",
);

type HookTemplate = {
  id: string;
  pattern: string;
  lineCount: number;
  template: string[];
  notes: string[];
};

type DialogueTemplate = {
  id: string;
  pattern: string;
  lineCount: number;
  averageWordsPerLine: number;
  sequence: string[];
};

const rewriteSchema = {
  type: "object",
  additionalProperties: false,
  required: ["recommendedVariantId", "variants"],
  properties: {
    recommendedVariantId: { type: "string" },
    variants: {
      type: "array",
      minItems: 3,
      maxItems: 3,
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "id",
          "angle",
          "title",
          "hook",
          "script",
          "caption",
          "cta",
          "visualBeats",
          "score",
        ],
        properties: {
          id: { type: "string" },
          angle: { type: "string" },
          title: { type: "string" },
          hook: { type: "string" },
          script: { type: "string" },
          caption: { type: "string" },
          cta: { type: "string" },
          visualBeats: {
            type: "array",
            minItems: 3,
            maxItems: 6,
            items: { type: "string" },
          },
          score: { type: "number" },
        },
      },
    },
  },
} satisfies Record<string, unknown>;

function sanitizeVariant(variant: RewriteVariant): ViralScriptVariant {
  const speakerBrokenLines = variant.script
    .replace(/\|\s*(Peter|Stewie):/gi, "\n$1:")
    .replace(/\s+(Peter|Stewie):/gi, (match, speaker, offset, full) => {
      const before = full.slice(Math.max(0, offset - 2), offset);
      return /[.!?]\s*$/.test(before) ? `\n${speaker}:` : match;
    })
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const normalizedLines = speakerBrokenLines
    .map((line, index) => {
      if (/^(peter|stewie)\s*:/i.test(line)) {
        const [speaker, ...rest] = line.split(":");
        const normalizedSpeaker = speaker.toLowerCase().includes("stewie")
          ? "Stewie"
          : "Peter";
        return `${normalizedSpeaker}: ${rest.join(":").trim()}`;
      }

      const fallbackSpeaker = index % 2 === 0 ? "Peter" : "Stewie";
      return `${fallbackSpeaker}: ${line}`;
    });

  const splitLines = normalizedLines.flatMap((line) => {
    const speakerMatch = /^(Peter|Stewie):\s*(.*)$/i.exec(line);
    if (!speakerMatch) {
      return [line];
    }

    const speaker = speakerMatch[1] === "Stewie" ? "Stewie" : "Peter";
    const body = speakerMatch[2].trim();
    const parts = body
      .split(/(?<=[.!?])\s+|,\s+|\s+but\s+|\s+and\s+/)
      .map((part) => part.trim())
      .filter(Boolean);

    const chunks: string[] = [];
    let current = "";

    for (const part of parts) {
      const candidate = current ? `${current} ${part}` : part;
      const wordCount = candidate.split(/\s+/).filter(Boolean).length;

      if (wordCount > MAX_WORDS_PER_LINE && current) {
        chunks.push(current.trim());
        current = part;
      } else {
        current = candidate;
      }
    }

    if (current.trim()) {
      chunks.push(current.trim());
    }

    return chunks.map((chunk) => `${speaker}: ${chunk}`);
  });

  const speakerPreservedLines = splitLines.map((line, index) => {
    const currentMatch = /^(Peter|Stewie):\s*(.*)$/i.exec(line);
    if (!currentMatch) {
      return line;
    }

    const desiredSpeaker = index % 2 === 0 ? "Peter" : "Stewie";
    return `${desiredSpeaker}: ${currentMatch[2].trim()}`;
  });
  const nonEmptyLines = speakerPreservedLines.filter((line) => {
    const speakerMatch = /^(Peter|Stewie):\s*(.*)$/i.exec(line);
    if (!speakerMatch) {
      return false;
    }
    return speakerMatch[2].trim().length > 0;
  });

  const grammarCleanLines = nonEmptyLines.map((line) => {
    const speakerMatch = /^(Peter|Stewie):\s*(.*)$/i.exec(line);
    if (!speakerMatch) {
      return line;
    }

    const speaker = speakerMatch[1] === "Stewie" ? "Stewie" : "Peter";
    let body = speakerMatch[2].trim();
    body = body.replace(/\bi\b/g, "I");
    body = body.replace(/\s+([,.!?])/g, "$1");
    body = body.replace(/\s{2,}/g, " ");
    if (body.length > 0) {
      body = body.charAt(0).toUpperCase() + body.slice(1);
    }
    if (!/[.!?]$/.test(body)) {
      body = `${body}.`;
    }
    return `${speaker}: ${body}`;
  });

  return {
    id: variant.id.trim(),
    angle: variant.angle.trim(),
    title: variant.title.trim(),
    hook: variant.hook.trim(),
    script: grammarCleanLines.join("\n"),
    caption: variant.caption.trim(),
    cta: variant.cta.trim(),
    visualBeats: variant.visualBeats.map((beat) => beat.trim()).filter(Boolean),
    score: variant.score,
  };
}

function hasLevelsFyiMention(text: string): boolean {
  return /levels\.fyi|levelsfyi/i.test(text);
}

function enforceLevelsFyiCta(variant: ViralScriptVariant): ViralScriptVariant {
  if (hasLevelsFyiMention(variant.script)) {
    return variant;
  }

  const lines = variant.script
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const ctaLine = "Stewie: If you want the real numbers, go to Levels.fyi.";

  const nextLines = [...lines];
  if (nextLines.length >= MAX_DIALOGUE_LINES) {
    nextLines[nextLines.length - 1] = ctaLine;
  } else {
    nextLines.push(ctaLine);
  }

  const nextCta = hasLevelsFyiMention(variant.cta)
    ? variant.cta
    : `${variant.cta} Visit Levels.fyi for more.`.trim();

  return {
    ...variant,
    script: nextLines.join("\n"),
    cta: nextCta,
  };
}

function countMatches(text: string, regex: RegExp): number {
  return text.match(regex)?.length ?? 0;
}

function validateVariant(variant: ViralScriptVariant): VariantQualityReport {
  const issues: string[] = [];
  const lines = variant.script
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const peterLines = countMatches(variant.script, /^Peter:/gm);
  const stewieLines = countMatches(variant.script, /^Stewie:/gm);

  if (lines.length < MIN_DIALOGUE_LINES) {
    issues.push("too few lines");
  }

  if (lines.length > MAX_DIALOGUE_LINES) {
    issues.push("too many lines");
  }

  if (peterLines < 3) {
    issues.push("not enough Peter lines");
  }

  if (stewieLines < 3) {
    issues.push("not enough Stewie lines");
  }

  const tooLongLines = lines.filter((line) => {
    const body = line.replace(/^(Peter|Stewie):\s*/i, "");
    return body.split(/\s+/).filter(Boolean).length > MAX_WORDS_PER_LINE;
  });
  if (tooLongLines.length > 0) {
    issues.push("lines too long");
  }

  let repeatedSpeakerRuns = 0;
  for (let index = 1; index < Math.min(lines.length, 8); index++) {
    const prevSpeaker = /^([^:]+):/.exec(lines[index - 1])?.[1];
    const currentSpeaker = /^([^:]+):/.exec(lines[index])?.[1];
    if (prevSpeaker && currentSpeaker && prevSpeaker === currentSpeaker) {
      repeatedSpeakerRuns += 1;
    }
  }
  if (repeatedSpeakerRuns >= 2) {
    issues.push("weak speaker alternation");
  }

  const firstTwoLines = lines.slice(0, 2).join(" ").toLowerCase();
  const hookSignals = [
    "wait",
    "no way",
    "what",
    "imagine",
    "turns out",
    "here's",
    "this is",
    "the wild part",
    "crazy",
    "insane",
    "nobody",
    "most people",
    "bro",
    "ain't no way",
    "you are telling me",
    "hold on",
    "so you're saying",
    "that's actually insane",
  ];
  if (!hookSignals.some((signal) => firstTwoLines.includes(signal))) {
    issues.push("weak opening hook");
  }

  const weakPhrases = [
    "in today's video",
    "let's talk about",
    "this post discusses",
    "it's important to note",
    "there are several reasons",
    "one of the key takeaways",
    "on linkedin",
    "this is about",
    "we should discuss",
  ];
  if (weakPhrases.some((phrase) => variant.script.toLowerCase().includes(phrase))) {
    issues.push("generic phrasing");
  }

  const emotionalSignals = [
    "wrong",
    "mistake",
    "crazy",
    "insane",
    "wild",
    "broken",
    "lie",
    "truth",
    "shock",
    "fumbled",
    "cheated",
    "underpaid",
  ];
  if (!emotionalSignals.some((signal) => variant.script.toLowerCase().includes(signal))) {
    issues.push("not emotionally charged enough");
  }

  const score = Math.max(1, 10 - issues.length * 2);
  return {
    ok: issues.length === 0,
    score,
    issues,
  };
}

function extractKeywords(text: string): string[] {
  const stopWords = new Set([
    "the",
    "and",
    "that",
    "with",
    "from",
    "this",
    "have",
    "your",
    "about",
    "they",
    "them",
    "their",
    "there",
    "what",
    "when",
    "where",
    "which",
    "would",
    "could",
    "should",
    "into",
    "because",
    "while",
    "just",
    "like",
    "really",
    "more",
    "than",
    "then",
    "also",
    "been",
    "were",
    "will",
    "said",
    "says",
  ]);

  return Array.from(
    new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((token) => token.length >= 5)
        .filter((token) => !stopWords.has(token)),
    ),
  ).slice(0, 12);
}

function validateRelevance(post: LinkedinPost, variant: ViralScriptVariant): string[] {
  const issues: string[] = [];
  const keywords = extractKeywords(post.postText);
  const scriptLower = variant.script.toLowerCase();
  const matches = keywords.filter((keyword) => scriptLower.includes(keyword));

  if (keywords.length >= 4 && matches.length < 2) {
    issues.push("not grounded enough in the original post");
  }

  const companyName = post.companyName?.toLowerCase().trim();
  if (companyName && post.postText.toLowerCase().includes(companyName) && !scriptLower.includes(companyName)) {
    issues.push("missing important company context");
  }

  return issues;
}

function buildPrompt(post: LinkedinPost, extraGuidance?: string): string {
  return [
    "You are turning a LinkedIn post into a short-form viral video script for a Minecraft parkour style video.",
    "This must feel like brainrot content for TikTok and Instagram Reels, but still grounded in the original post.",
    "The goal is to stop the scroll in the first 2 seconds.",
    "The script must stay relevant to the original LinkedIn post.",
    "Do not drift into generic career advice if the source post is specific.",
    "Preserve the original topic, main claim, and most important takeaway.",
    "If the post contains a concrete insight, mistake, opinion, or lesson, make that the center of the script.",
    "The script must always be a dialogue between exactly two characters: Peter and Stewie.",
    "Peter should sound excited, exaggerated, and slightly dumb but confident.",
    "Stewie should sound sharp, skeptical, sarcastic, and witty.",
    "Every single script line must begin with either 'Peter:' or 'Stewie:'.",
    "Each variant must contain 6 to 12 total lines.",
    "Peter must speak at least 3 lines.",
    "Stewie must speak at least 3 lines.",
    "The first 2 lines must contain a strong scroll-stopping hook.",
    "Alternate speakers naturally so it feels like a conversation, not a monologue.",
    "Keep the script tight, punchy, conversational, and emotionally sticky.",
    "The viewer should instantly feel surprise, curiosity, tension, or strong opinion.",
    "Make it eye-catching, high-conflict, and impossible to ignore.",
    "Prefer conflict, disbelief, accusation, reversal, or salary/career shock over calm explanation.",
    "The company is Levels.fyi, so the voice should feel sharp, credible, career-focused, and social-friendly.",
    "Do not invent facts not grounded in the original post.",
    "Optimize for retention in a 20-45 second vertical video.",
    "Avoid long corporate phrasing, soft intros, and generic advice language.",
    "Do not write narration paragraphs. Write crisp back-and-forth dialogue.",
    "Brainrot hook patterns to emulate:",
    ...BRAINROT_HOOK_PATTERNS,
    "Strong Levels.fyi content angles to choose from:",
    ...LEVELSFYI_ANGLES,
    "Return exactly 3 variants:",
    "1. strongest viral hook",
    "2. strongest educational angle",
    "3. strongest contrarian or debate angle",
    extraGuidance ?? "",
    "Original post metadata:",
    JSON.stringify(
      {
        authorName: post.authorName,
        authorHeadline: post.authorHeadline,
        companyName: post.companyName,
        postDate: post.postDate,
        reactionCount: post.reactionCount,
        commentCount: post.commentCount,
        shareCount: post.shareCount,
        postText: post.postText,
      },
      null,
      2,
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
}

async function loadHookTemplates(): Promise<HookTemplate[]> {
  try {
    const raw = await readFile(HOOK_TEMPLATES_PATH, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as HookTemplate[]) : [];
  } catch {
    return [];
  }
}

async function loadDialogueTemplates(): Promise<DialogueTemplate[]> {
  try {
    const raw = await readFile(DIALOGUE_TEMPLATES_PATH, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as DialogueTemplate[]) : [];
  } catch {
    return [];
  }
}

async function evaluateHooks(
  variants: ViralScriptVariant[],
): Promise<Map<string, number>> {
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["evaluations"],
    properties: {
      evaluations: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: [
            "id",
            "scrollStoppingScore",
            "curiosityGapScore",
            "emotionalChargeScore",
            "notes",
          ],
          properties: {
            id: { type: "string" },
            scrollStoppingScore: { type: "number" },
            curiosityGapScore: { type: "number" },
            emotionalChargeScore: { type: "number" },
            notes: { type: "string" },
          },
        },
      },
    },
  } satisfies Record<string, unknown>;

  const prompt = [
    "Evaluate these hooks for short-form TikTok/Reels retention.",
    "Score each from 1-10 on:",
    "- scrollStoppingScore",
    "- curiosityGapScore",
    "- emotionalChargeScore",
    "Hooks:",
    JSON.stringify(
      variants.map((variant) => ({
        id: variant.id,
        firstTwoLines: variant.script.split(/\r?\n/).slice(0, 2),
      })),
      null,
      2,
    ),
  ].join("\n\n");

  try {
    const result = await openaiStructuredOutput<HookEvaluation>({
      prompt,
      schemaName: "hook_evaluation",
      schema,
      model: "gpt-4.1-mini",
      maxOutputTokens: 1200,
      temperature: 0.2,
    });

    return new Map(
      result.evaluations.map((item) => [
        item.id,
        (item.scrollStoppingScore + item.curiosityGapScore + item.emotionalChargeScore) / 3,
      ]),
    );
  } catch {
    return new Map();
  }
}

function selectRelevantHookTemplates(
  post: LinkedinPost,
  templates: HookTemplate[],
): HookTemplate[] {
  const keywords = extractKeywords(post.postText);

  const scored = templates.map((template) => {
    const haystack = `${template.pattern} ${template.template.join(" ")}`.toLowerCase();
    const score = keywords.reduce(
      (sum, keyword) => sum + (haystack.includes(keyword) ? 1 : 0),
      0,
    );
    return { template, score };
  });

  const relevant = scored
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score)
    .map((item) => item.template);

  if (relevant.length > 0) {
    return relevant.slice(0, 8);
  }

  return templates.slice(0, 8);
}

export async function rewriteLinkedinPostToViralScripts(
  post: LinkedinPost,
  mode: "full" | "hooks-only" = "full",
  intensity: "normal" | "aggressive" = "normal",
): Promise<ViralRewriteResponse> {
  let retryGuidance = "";
  let sanitizedVariants: ViralScriptVariant[] = [];
  let recommendedVariantId = "";

  const modeGuidance =
    mode === "hooks-only"
      ? [
          "Focus especially on making the first two lines much stronger.",
          "Push harder on shock, disbelief, argument, and curiosity gap.",
          "Do not make the opening polite or explanatory.",
        ].join("\n")
      : "";

  const intensityGuidance =
    intensity === "aggressive"
      ? [
          "Make the hooks more aggressive, more confrontational, and more impossible to ignore.",
          "Prefer stronger disbelief, sharper conflict, and more emotionally charged wording.",
          "Make it feel native to highly competitive TikTok and Instagram attention markets.",
        ].join("\n")
      : "";

  const hookTemplates = await loadHookTemplates();
  const selectedHookTemplates = selectRelevantHookTemplates(post, hookTemplates);
  const dialogueTemplates = await loadDialogueTemplates();
  const hookTemplateGuidance =
    selectedHookTemplates.length > 0
      ? [
          "Use these reference hook patterns as structure inspiration only. Keep the content specific to the LinkedIn post.",
          ...selectedHookTemplates.map(
            (template) =>
              `${template.id} (${template.pattern}): ${template.template.join(" | ")}`,
          ),
        ].join("\n")
      : "";

  const dialogueTemplateGuidance =
    dialogueTemplates.length > 0
      ? [
          "Use these dialogue pacing references for rhythm only. Do not copy content.",
          ...dialogueTemplates.slice(0, 5).map(
            (template) =>
              `${template.id} (${template.pattern}, avg ${template.averageWordsPerLine} words/line): ${template.sequence.join(" | ")}`,
          ),
        ].join("\n")
      : "";

  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await openaiStructuredOutput<RewriteModelResponse>({
      prompt: buildPrompt(
        post,
        [
          hookTemplateGuidance,
          dialogueTemplateGuidance,
          modeGuidance,
          intensityGuidance,
          retryGuidance,
        ]
          .filter(Boolean)
          .join("\n\n"),
      ),
      schemaName: "viral_linkedin_rewrite",
      schema: rewriteSchema,
      model: "gpt-4.1",
      maxOutputTokens: 2200,
      temperature: 0.8,
    });

    sanitizedVariants = result.variants
      .map(sanitizeVariant)
      .map(enforceLevelsFyiCta)
      .map((variant) => {
      const quality = validateVariant(variant);
      const relevanceIssues = validateRelevance(post, variant);
      return {
        ...variant,
        score: Math.max(1, Math.max(variant.score, quality.score) - relevanceIssues.length * 2),
      };
      });
    recommendedVariantId = result.recommendedVariantId;

    const reports = sanitizedVariants.map((variant) => ({
      variant,
      report: {
        ...validateVariant(variant),
        issues: [
          ...validateVariant(variant).issues,
          ...validateRelevance(post, variant),
        ],
      },
    }));

    if (reports.every(({ report }) => report.ok)) {
      break;
    }

    retryGuidance = [
      "Your previous output was not strong enough.",
      ...reports.map(
        ({ variant, report }) =>
          `Variant ${variant.id} issues: ${report.issues.join(", ") || "none"}.`,
      ),
      "Rewrite all variants with a much stronger hook, sharper Peter/Stewie contrast, and tighter dialogue.",
      "Make the opening feel more surprising, more aggressive, more emotionally charged, and more scroll-stopping.",
      "It should feel like brainrot social content, not polished corporate copy.",
    ].join("\n");
  }

  const hookScores = await evaluateHooks(sanitizedVariants);
  const rescoredVariants = sanitizedVariants.map((variant) => ({
    ...variant,
    score: Math.max(variant.score, hookScores.get(variant.id) ?? variant.score),
  }));

  const rankedVariants = [...rescoredVariants].sort((left, right) => right.score - left.score);
  const bestVariant =
    rankedVariants.find((variant) => variant.id === recommendedVariantId) ?? rankedVariants[0];

  return {
    originalPost: post,
    recommendedVariantId: bestVariant?.id ?? recommendedVariantId,
    variants: rescoredVariants,
  };
}
