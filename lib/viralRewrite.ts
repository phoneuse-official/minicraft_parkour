import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { BRAND_CONFIG, textMentionsBrand } from "@/config/brand";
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

function splitScriptLines(script: string): string[] {
  return script
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function expectedSpeakerForIndex(index: number): "Peter" | "Stewie" {
  return index % 2 === 0 ? "Peter" : "Stewie";
}

function formatDialogueLine(index: number, body: string): string {
  const trimmed = body.trim().replace(/\s{2,}/g, " ");
  const normalizedBody = /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
  return `${expectedSpeakerForIndex(index)}: ${normalizedBody}`;
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function isBrandActionCtaLine(line: string): boolean {
  const lower = line.toLowerCase();
  const discountCode = BRAND_CONFIG.discountCode?.toLowerCase() ?? "";
  return (
    (hasBrandMention(line) ||
      lower.includes(BRAND_CONFIG.followHandle.toLowerCase()) ||
      (discountCode !== "" && lower.includes(discountCode))) &&
    /(follow|visit|learn|watch|more|comment|use|code|off|try|build|play)/.test(lower)
  );
}

function isBrandPayoffLine(line: string): boolean {
  return (
    hasBrandMention(line) &&
    /(exactly|playable|browser game|game fast|turns|builds|ships|prototype|engine|publishes|helps)/.test(
      line.toLowerCase(),
    )
  );
}

const MIN_DIALOGUE_LINES = 6;
const MAX_DIALOGUE_LINES = 12;
const MAX_WORDS_PER_LINE = 14;
const BRAINROT_HOOK_PATTERNS = [
  "Peter says something wildly confident and slightly wrong; Stewie instantly calls it out.",
  "Open with disbelief, shock, or a contrarian claim in the first line.",
  "Make the first two lines feel like the viewer walked into an argument halfway through.",
  "Use a curiosity gap: hint at a painful mistake, high-stakes failure, or hidden truth.",
  "The hook should feel scroll-stopping, emotionally loaded, and impossible to ignore.",
];

const BRAND_ANGLES = BRAND_CONFIG.contentAngles;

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

function hasBrandMention(text: string): boolean {
  return textMentionsBrand(text);
}

function sourceMentionsBrand(post: LinkedinPost): boolean {
  return [post.authorName, post.companyName, post.postText].some(
    (value) => typeof value === "string" && hasBrandMention(value),
  );
}

function buildBrandBridgeQuestion(
  post: LinkedinPost,
  variant: ViralScriptVariant,
): string {
  const haystack = `${post.postText} ${variant.script}`.toLowerCase();

  if (/(engine|unity|unreal|tooling|pipeline|asset|setup)/.test(haystack)) {
    return `So ${BRAND_CONFIG.name} kills the engine pain and ships faster`;
  }

  if (/(prompt|plain english|describe|text-to-game|text to game|generate)/.test(haystack)) {
    return `So I describe the game once and ${BRAND_CONFIG.name} builds it`;
  }

  if (/(game|games|browser|playable|level|enemy|mechanic|gamedev|game dev)/.test(haystack)) {
    return `So ${BRAND_CONFIG.name} turns the idea into a playable game fast`;
  }

  if (/(yc|y combinator|startup|devtech|batch|demo day|launch)/.test(haystack)) {
    return `So this is why ${BRAND_CONFIG.name} stood out in YC`;
  }

  return `So ${BRAND_CONFIG.name} lets me ship a game way faster`;
}

function buildBrandSolutionBody(
  post: LinkedinPost,
  variant: ViralScriptVariant,
): string {
  const haystack = `${post.postText} ${variant.script}`.toLowerCase();

  if (
    /(prompt|plain english|describe|text-to-game|text to game|generate)/.test(
      haystack,
    )
  ) {
    return `Exactly. ${BRAND_CONFIG.name} turns prompts into playable browser games`;
  }

  if (/(engine|unity|unreal|tooling|pipeline|asset|setup)/.test(haystack)) {
    return `Exactly. ${BRAND_CONFIG.name} removes setup and lets you iterate fast`;
  }

  if (/(game|games|browser|playable|level|enemy|mechanic|gamedev|game dev)/.test(haystack)) {
    return `Exactly. ${BRAND_CONFIG.name} gets you from idea to playable game fast`;
  }

  if (/(yc|y combinator|startup|devtech|batch|demo day|launch)/.test(haystack)) {
    return `Exactly. ${BRAND_CONFIG.name} makes game creation feel instant`;
  }

  return `Exactly. ${BRAND_CONFIG.name} helps you build and publish games faster`;
}

function chooseCommentKeyword(post: LinkedinPost, variant: ViralScriptVariant): string {
  const haystack = `${post.postText} ${variant.script}`.toLowerCase();

  if (/(game|games|gamedev|game dev|playable|browser)/.test(haystack)) {
    return "game";
  }

  if (/(prompt|prompts)/.test(haystack)) {
    return "prompt";
  }

  if (/(yc|y combinator|startup|devtech|batch|demo day)/.test(haystack)) {
    return "yc";
  }

  if (/(engine|unity|unreal|prototype|editor|tooling)/.test(haystack)) {
    return "build";
  }

  if (/(tool|tools|ai)/.test(haystack)) {
    return "tool";
  }

  return "game";
}

function buildBrandFinalCta(post: LinkedinPost, variant: ViralScriptVariant): string {
  const haystack = `${post.postText} ${variant.script}`.toLowerCase();

  if (/(guide|resource|repo|repository|thread|list|comment)/.test(haystack)) {
    return `Comment ${chooseCommentKeyword(post, variant)} and follow ${BRAND_CONFIG.followHandle} for more`;
  }

  if (
    BRAND_CONFIG.discountCode &&
    /(discount|coupon|price|pricing|sale|off)/.test(haystack)
  ) {
    return `Use ${BRAND_CONFIG.discountCode} for 20% off on ${BRAND_CONFIG.name}`;
  }

  if (/(game|games|browser|playable|engine|prompt|prototype|build|creator|gamedev|game dev)/.test(haystack)) {
    return BRAND_CONFIG.primaryCtaText;
  }

  return BRAND_CONFIG.followCtaText;
}

function stripTrailingActionCtaLines(lines: string[]): string[] {
  const nextLines = [...lines];
  while (nextLines.length > 0 && isBrandActionCtaLine(nextLines[nextLines.length - 1] ?? "")) {
    nextLines.pop();
  }
  while (nextLines.length > 0 && isBrandPayoffLine(nextLines[nextLines.length - 1] ?? "")) {
    nextLines.pop();
  }
  return nextLines;
}

function enforceBrandNarrative(
  post: LinkedinPost,
  variant: ViralScriptVariant,
): ViralScriptVariant {
  const lines = splitScriptLines(variant.script);
  if (lines.length === 0) {
    return variant;
  }

  const nextCta = hasBrandMention(variant.cta)
    ? variant.cta
    : `${variant.cta} ${BRAND_CONFIG.ctaSuffix}`.trim();
  const nextLines = stripTrailingActionCtaLines(lines);
  const bridgeQuestion = buildBrandBridgeQuestion(post, variant);
  const bridgeAnswer = buildBrandSolutionBody(post, variant);
  const finalCta = buildBrandFinalCta(post, variant);
  const tailLineCount = 3;
  const maxBaseLines = MAX_DIALOGUE_LINES - tailLineCount;
  const trimmedBaseLines =
    nextLines.length > maxBaseLines ? nextLines.slice(0, maxBaseLines) : nextLines;
  const rebuiltLines = [...trimmedBaseLines];

  rebuiltLines.push(formatDialogueLine(rebuiltLines.length, bridgeQuestion));
  rebuiltLines.push(formatDialogueLine(rebuiltLines.length, bridgeAnswer));
  rebuiltLines.push(formatDialogueLine(rebuiltLines.length, finalCta));

  return {
    ...variant,
    script: rebuiltLines.join("\n"),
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
    return countWords(body) > MAX_WORDS_PER_LINE;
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
    "nobody will tell you this",
    "nobody'll tell you this",
    "breaking news",
    "what if i tell you",
    "for research",
    "stop",
    "peter",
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

function validateBrandFit(post: LinkedinPost, variant: ViralScriptVariant): string[] {
  const issues: string[] = [];
  const lines = splitScriptLines(variant.script);
  const bodyLines = lines.slice(0, -1);
  const brandBodyLines = bodyLines.filter((line) => hasBrandMention(line));
  const lastLine = lines[lines.length - 1] ?? "";
  const openingLines = lines.slice(0, 2).join(" ");
  const bridgeWindow = lines.slice(-3, -1);
  const lowerScript = variant.script.toLowerCase();

  if (brandBodyLines.length === 0) {
    issues.push("brand is not woven into the body of the script");
  }

  if (hasBrandMention(lastLine) && brandBodyLines.length === 0) {
    issues.push("brand mention only appears in the final CTA");
  }

  if (
    brandBodyLines.length > 0 &&
    !brandBodyLines.some((line) =>
      /(use|using|turns|builds|gets|removes|ships|playable|browser|prototype|publish|helps|iterate)/.test(
        line.toLowerCase(),
      ),
    )
  ) {
    issues.push("brand mention does not feel like the payoff");
  }

  if (!sourceMentionsBrand(post) && hasBrandMention(openingLines)) {
    issues.push("brand appears too early in the opening hook");
  }

  if (
    !bridgeWindow.some((line) =>
      /(build|ship|prototype|playable|browser|game|creator|engine|startup|launch|iterate)/.test(
        line.toLowerCase(),
      ),
    )
  ) {
    issues.push("missing the bridge from the outside hook to the product payoff");
  }

  if (!bridgeWindow.some((line) => hasBrandMention(line))) {
    issues.push(`missing the ${BRAND_CONFIG.name} payoff before the CTA`);
  }

  if (!isBrandActionCtaLine(lastLine)) {
    issues.push("ending is missing a clean brand CTA");
  }

  if (countWords(lastLine.replace(/^(Peter|Stewie):\s*/i, "")) > 10) {
    issues.push("final CTA is too long");
  }

  if (
    /(game|games|gamedev|game dev|browser|engine|prompt|creator|prototype|startup|devtool|dev tech)/.test(
      post.postText.toLowerCase(),
    ) &&
    !hasBrandMention(lowerScript)
  ) {
    issues.push(`script misses the obvious ${BRAND_CONFIG.name} tie-in`);
  }

  return issues;
}

function buildValidationReport(
  post: LinkedinPost,
  variant: ViralScriptVariant,
): VariantQualityReport {
  const structural = validateVariant(variant);
  const issues = [
    ...structural.issues,
    ...validateRelevance(post, variant),
    ...validateBrandFit(post, variant),
  ];

  return {
    ok: issues.length === 0,
    score: Math.max(1, structural.score - (issues.length - structural.issues.length) * 2),
    issues,
  };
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
    BRAND_CONFIG.contentFocusInstruction,
    `The company is ${BRAND_CONFIG.name}, so the voice should feel ${BRAND_CONFIG.voiceDescription}.`,
    BRAND_CONFIG.productDescription,
    `${BRAND_CONFIG.name} must be part of the story, not a random sponsor mention.`,
    `Successful ${BRAND_CONFIG.name}-friendly reels usually follow this structure:`,
    "1. Open on an outside hook from the post: a startup ranking, product launch, creator pain, or tooling shift.",
    "2. The second line should be skepticism, confusion, or pushback.",
    "3. Use the middle to give 2 to 4 concrete details from the original post.",
    "4. Then connect those details to creator outcomes like building, shipping, prototyping, or publishing faster.",
    `5. Only after that should ${BRAND_CONFIG.name} appear as the payoff or unlock.`,
    "6. End with one short CTA, usually try, follow, or comment keyword, not all three.",
    `Do not open with ${BRAND_CONFIG.name} unless the original post is directly about ${BRAND_CONFIG.name}.`,
    `Mention ${BRAND_CONFIG.name} before the last line and make it the payoff for the exact problem raised by the post.`,
    `A strong bridge sounds like: "So ${BRAND_CONFIG.name} turns the idea into a playable game fast?"`,
    `The last line should be a short CTA like "${BRAND_CONFIG.primaryCtaText}" or "${BRAND_CONFIG.followCtaText}"`,
    "Do not bolt a generic CTA onto the end without teeing it up in the body of the script.",
    "Do not invent facts not grounded in the original post.",
    "Optimize for retention in a 20-45 second vertical video.",
    "Avoid long corporate phrasing, soft intros, and generic advice language.",
    "Do not write narration paragraphs. Write crisp back-and-forth dialogue.",
    "Brainrot hook patterns to emulate:",
    ...BRAINROT_HOOK_PATTERNS,
    `Strong ${BRAND_CONFIG.name} content angles to choose from:`,
    ...BRAND_ANGLES,
    "Example of smart brand integration:",
    ...BRAND_CONFIG.integrationExample,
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
      .map((variant) => enforceBrandNarrative(post, variant))
      .map((variant) => {
        const structural = validateVariant(variant);
        const contextIssues = [
          ...validateRelevance(post, variant),
          ...validateBrandFit(post, variant),
        ];
        return {
          ...variant,
          score: Math.max(1, Math.max(variant.score, structural.score) - contextIssues.length * 2),
        };
      });
    recommendedVariantId = result.recommendedVariantId;

    const reports = sanitizedVariants.map((variant) => ({
      variant,
      report: buildValidationReport(post, variant),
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
