import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { textMentionsCompany } from "@/config/brand";
import type { CompanyConfig } from "@/config/brand";
import type { BridgePlan } from "@/lib/discovery/types";
import { claudeText } from "@/lib/_node/anthropicClient";
import {
  buildScriptQualityV2Report,
  evaluateScriptQuality,
  hasHardSell,
  loadClaudeScriptExamples,
  selectClaudeStyleExamples,
  type ClaudeScriptExample,
  type ScriptQualityReport,
} from "@/lib/scriptQuality";
import { extractVariantKeyword, usedScriptKeywords } from "@/lib/keywordRegistry";
import { openaiStructuredOutput, openaiText } from "./openai";
import type {
  LinkedinPost,
  SourceQualityResult,
  ViralRewriteAcceptedResponse,
  ViralScriptVariant,
} from "./types";

type RewriteVariant = {
  id: string;
  angle: string;
  title: string;
  hook: string;
  script: string;
  caption: string;
  dmTemplate?: string;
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

type NaturalnessEvaluation = {
  evaluations: Array<{
    id: string;
    naturalnessScore: number;
    reason: string;
  }>;
};

type ClaudeCreativePlan = {
  sourceSummary: string;
  emotionalAngle: string;
  hookDirection: string;
  keyword: string;
  dataPoints: string[];
  productBridge: string;
  materialGrade?: "A" | "B" | "C" | "D";
  placementTier?: "A" | "B" | "C" | "D";
};

type ClaudeHookPlan = {
  hooks: Array<{
    id: string;
    hook: string;
    angle: string;
    keyword: string;
  }>;
};

type ClaudeDraftVariant = {
  id: string;
  title: string;
  angle: string;
  hook: string;
  script: unknown;
  caption: string;
  dmTemplate: string;
  visualBeats: string[];
};

type ClaudeDraftResponse = {
  variants: ClaudeDraftVariant[];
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

function isBrandActionCtaLine(line: string, company: CompanyConfig): boolean {
  const lower = line.toLowerCase();
  const discountCode = company.discountCode.toLowerCase();
  return (
    (hasBrandMention(line, company) ||
      lower.includes(company.followHandle.toLowerCase()) ||
      lower.includes(discountCode)) &&
    /(follow|visit|learn|watch|more|comment|use|code|off|try|discount)/.test(lower)
  );
}

function isBrandPayoffLine(line: string, company: CompanyConfig): boolean {
  return (
    hasBrandMention(line, company) &&
    /(exactly|helps|saves|stops|gives|turns|keeps|real time|backup|structure|prompts|answers|tradeoffs|calls|interviews|meetings)/.test(
      line.toLowerCase(),
    )
  );
}

const MIN_DIALOGUE_LINES = 6;
const MAX_DIALOGUE_LINES = 12;
const MAX_WORDS_PER_LINE = 14;
const BRAINROT_HOOK_PATTERNS = [
  "Nobody will tell you this, but a hidden tool, platform, or shift just changed the game.",
  "Being unemployed or underprepared in 2026 is framed as avoidable because of a specific resource.",
  "This free GitHub repo, certification, roadmap, or cheat sheet feels like something viewers must save.",
  "Stop doing the obvious thing; reveal a better site, workflow, or tool list immediately.",
  "Use a comparison ladder: this one is bad, this one is good, this one is great.",
  "Peter says something wildly confident and slightly wrong; Stewie instantly calls it out.",
  "Open with disbelief, shock, or a contrarian claim in the first line.",
  "Make the first two lines feel like the viewer walked into an argument halfway through.",
  "Use a curiosity gap: hint at a painful mistake, high-stakes failure, or hidden truth.",
  "The hook should feel scroll-stopping, emotionally loaded, and impossible to ignore.",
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
    dmTemplate: variant.dmTemplate?.trim(),
    cta: variant.cta.trim(),
    visualBeats: variant.visualBeats.map((beat) => beat.trim()).filter(Boolean),
    score: variant.score,
  };
}

function hasBrandMention(text: string, company: CompanyConfig): boolean {
  return textMentionsCompany(text, company);
}

function sourceMentionsBrand(post: LinkedinPost, company: CompanyConfig): boolean {
  return [post.authorName, post.companyName, post.postText].some(
    (value) => typeof value === "string" && hasBrandMention(value, company),
  );
}

function selectCompanyLine(
  lines: string[],
  post: LinkedinPost,
  variant: ViralScriptVariant,
): string {
  const haystack = `${post.postText} ${variant.script}`.toLowerCase();
  const keywords = haystack
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4);

  return (
    lines
      .map((line, index) => ({
        line,
        index,
        score: keywords.reduce(
          (sum, keyword) =>
            sum + (line.toLowerCase().includes(keyword) ? 1 : 0),
          0,
        ),
      }))
      .sort((left, right) => right.score - left.score || left.index - right.index)[0]
      ?.line ?? lines[0] ?? ""
  );
}

function stripTrailingActionCtaLines(
  lines: string[],
  company: CompanyConfig,
): string[] {
  const nextLines = [...lines];
  while (
    nextLines.length > 0 &&
    isBrandActionCtaLine(nextLines[nextLines.length - 1] ?? "", company)
  ) {
    nextLines.pop();
  }
  while (
    nextLines.length > 0 &&
    isBrandPayoffLine(nextLines[nextLines.length - 1] ?? "", company)
  ) {
    nextLines.pop();
  }
  return nextLines;
}

function enforceBrandNarrative(
  post: LinkedinPost,
  variant: ViralScriptVariant,
  company: CompanyConfig,
  bridgePlan?: BridgePlan,
): ViralScriptVariant {
  const lines = splitScriptLines(variant.script);
  if (lines.length === 0) {
    return variant;
  }

  const nextLines = stripTrailingActionCtaLines(lines, company);
  const finalCta = company.discountCtaText;

  if (bridgePlan) {
    const lowerScript = nextLines.join("\n").toLowerCase();
    const rebuiltLines = [...nextLines];
    if (!lowerScript.includes(bridgePlan.payoffLine.toLowerCase())) {
      rebuiltLines.push(formatDialogueLine(rebuiltLines.length, bridgePlan.payoffLine));
    }
    rebuiltLines.push(formatDialogueLine(rebuiltLines.length, finalCta));
    return {
      ...variant,
      script: rebuiltLines.join("\n"),
      cta: finalCta,
    };
  }

  const bridgeQuestion = selectCompanyLine(company.bridgeLines, post, variant);
  const bridgeAnswer = selectCompanyLine(company.productSolutionLines, post, variant);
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
    cta: company.discountCtaText,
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
    "being unemployed",
    "breaking news",
    "what if i tell you",
    "for research",
    "this github repo",
    "free",
    "stop paying",
    "stop watching",
    "underrated",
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
    "on x",
    "on twitter",
    "on reddit",
    "on github",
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

function validateBrandFit(
  post: LinkedinPost,
  variant: ViralScriptVariant,
  company: CompanyConfig,
): string[] {
  const issues: string[] = [];
  const lines = splitScriptLines(variant.script);
  const bodyLines = lines.slice(0, -1);
  const brandBodyLines = bodyLines.filter((line) => hasBrandMention(line, company));
  const lastLine = lines[lines.length - 1] ?? "";
  const openingLines = lines.slice(0, 2).join(" ");
  const bridgeWindow = lines.slice(-3, -1);
  const lowerScript = variant.script.toLowerCase();

  if (brandBodyLines.length === 0) {
    issues.push("brand is not woven into the body of the script");
  }

  if (hasBrandMention(lastLine, company) && brandBodyLines.length === 0) {
    issues.push("brand mention only appears in the final CTA");
  }

  if (
    brandBodyLines.length > 0 &&
    !brandBodyLines.some((line) =>
      /(use|using|helps|saves|stops|gives|keeps|answers|prompts|structures|real time|backup|tradeoffs|meetings|interviews|calls)/.test(
        line.toLowerCase(),
      ),
    )
  ) {
    issues.push("brand mention does not feel like the payoff");
  }

  if (!sourceMentionsBrand(post, company) && hasBrandMention(openingLines, company)) {
    issues.push("brand appears too early in the opening hook");
  }

  if (
    !bridgeWindow.some((line) =>
      /(help|helps|save|saves|stop|stops|answer|answers|structure|prompts|real time|live|call|calls|interview|interviews|meeting|meetings|edge|tradeoff|complexity|freeze|freezing|backup|brain)/.test(
        line.toLowerCase(),
      ),
    )
  ) {
    issues.push("missing the bridge from the outside hook to the product payoff");
  }

  if (!bridgeWindow.some((line) => hasBrandMention(line, company))) {
    issues.push(`missing the ${company.name} payoff before the CTA`);
  }

  if (!isBrandActionCtaLine(lastLine, company)) {
    issues.push("ending is missing a clean brand CTA");
  }

  if (!lastLine.toLowerCase().includes(company.discountCode.toLowerCase())) {
    issues.push("ending is missing the configured discount code");
  }

  if (countWords(lastLine.replace(/^(Peter|Stewie):\s*/i, "")) > 10) {
    issues.push("final CTA is too long");
  }

  if (sourceMentionsBrand(post, company) && !hasBrandMention(lowerScript, company)) {
    issues.push(`script misses the obvious ${company.name} tie-in`);
  }

  return issues;
}

function buildValidationReport(
  post: LinkedinPost,
  variant: ViralScriptVariant,
  company: CompanyConfig,
): VariantQualityReport {
  const structural = validateVariant(variant);
  const issues = [
    ...structural.issues,
    ...validateRelevance(post, variant),
    ...validateBrandFit(post, variant, company),
  ];

  return {
    ok: issues.length === 0,
    score: Math.max(1, structural.score - (issues.length - structural.issues.length) * 2),
    issues,
  };
}

function buildPrompt(
  post: LinkedinPost,
  company: CompanyConfig,
  bridgePlan?: BridgePlan,
  extraGuidance?: string,
): string {
  return [
    "You are turning a social post or technical source link into a short-form viral video script for a Minecraft parkour style video.",
    "This must feel like brainrot content for TikTok and Instagram Reels, but still grounded in the original source.",
    "The goal is to stop the scroll in the first 2 seconds.",
    "The script must stay relevant to the original source.",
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
    company.contentFocusInstruction,
    `The company is ${company.name}, so the voice should feel ${company.voiceDescription}.`,
    company.productDescription,
    `${company.name} must be part of the story, not a random sponsor mention.`,
    `Core product hook: ${company.productHookLine}`,
    `Successful ${company.name}-friendly reels usually follow this structure:`,
    "1. Open on an outside hook from the post: a painful moment, surprising claim, useful tactic, or high-pressure scenario.",
    "2. The second line should be skepticism, confusion, or pushback.",
    "3. Use the middle to give 2 to 4 concrete details from the original post.",
    `4. Then connect those details to the exact problem ${company.name} solves.`,
    `5. Only after that should ${company.name} appear as the payoff or unlock.`,
    `6. End with exactly this short CTA: "${company.discountCtaText}"`,
    `Do not open with ${company.name} unless the original post is directly about ${company.name}.`,
    `Mention ${company.name} before the last line and make it the payoff for the exact problem raised by the post.`,
    `Strong bridge examples: ${company.bridgeLines.join(" | ")}`,
    `Strong solution examples: ${company.productSolutionLines.join(" | ")}`,
    "Do not bolt a generic CTA onto the end without teeing it up in the body of the script.",
    "Do not invent facts not grounded in the original post.",
    "Optimize for retention in a 20-45 second vertical video.",
    "Avoid long corporate phrasing, soft intros, and generic advice language.",
    "Do not write narration paragraphs. Write crisp back-and-forth dialogue.",
    "Brainrot hook patterns to emulate:",
    ...BRAINROT_HOOK_PATTERNS,
    `Strong ${company.name} content angles to choose from:`,
    ...company.contentAngles,
    `Engagement strategy learned from @interviewpeter ${company.name} reels:`,
    ...company.engagementStrategy,
    `B-roll strategy learned from @interviewpeter ${company.name} reels:`,
    ...company.brollStrategy,
    bridgePlan
      ? [
          "Approved bridge plan for this source:",
          `Required source pain: ${bridgePlan.sourcePain}`,
          `Required product connection: ${bridgePlan.productConnection}`,
          `Required opening direction: ${bridgePlan.recommendedHook}`,
          `Required payoff line before CTA: ${bridgePlan.payoffLine}`,
          "Do not use any generic company bridge line unless it matches this approved plan.",
        ].join("\n")
      : "",
    "Write lines that create obvious B-roll anchors: named tools, websites, repos, stats, lists, screenshots, panic reactions, or visual metaphors.",
    "The highest-engagement pattern is not calm product explanation. It is useful internet-native bait first, then product payoff.",
    "Example of smart brand integration:",
    ...company.integrationExample,
    "Return exactly 3 variants:",
    "1. strongest viral hook",
    "2. strongest educational angle",
    "3. strongest contrarian or debate angle",
    extraGuidance ?? "",
    "Original post metadata:",
    JSON.stringify(
      {
        sourcePlatform: post.sourcePlatform ?? "manual",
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

async function evaluateNaturalness(params: {
  post: LinkedinPost;
  company: CompanyConfig;
  bridgePlan?: BridgePlan;
  variants: ViralScriptVariant[];
}): Promise<Map<string, { score: number; reason: string }>> {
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
          required: ["id", "naturalnessScore", "reason"],
          properties: {
            id: { type: "string" },
            naturalnessScore: { type: "number" },
            reason: { type: "string" },
          },
        },
      },
    },
  } satisfies Record<string, unknown>;

  try {
    const result = await openaiStructuredOutput<NaturalnessEvaluation>({
      prompt: [
        "Score whether the product mention feels like the natural payoff to the source post.",
        "Score each variant from 1-5. 5 means the product is the obvious answer to the source pain. 1 means the product feels bolted on.",
        `Company: ${params.company.name}`,
        `Product: ${params.company.productDescription}`,
        params.bridgePlan
          ? `Approved bridge plan: ${JSON.stringify(params.bridgePlan, null, 2)}`
          : "",
        "Source post:",
        params.post.postText,
        "Variants:",
        JSON.stringify(
          params.variants.map((variant) => ({
            id: variant.id,
            script: variant.script,
          })),
          null,
          2,
        ),
      ]
        .filter(Boolean)
        .join("\n\n"),
      schemaName: "naturalness_evaluation",
      schema,
      model: "gpt-4.1-mini",
      maxOutputTokens: 1200,
      temperature: 0.2,
    });

    return new Map(
      result.evaluations.map((item) => [
        item.id,
        {
          score: Math.max(1, Math.min(5, item.naturalnessScore)),
          reason: item.reason,
        },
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

type ScriptTextOptions = {
  prompt: string;
  system: string;
  maxTokens: number;
  temperature: number;
};

function hasInterviewScriptProvider(company: CompanyConfig): boolean {
  return (
    company.id === "interviewcoder" &&
    Boolean(process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY)
  );
}

async function scriptText({
  prompt,
  system,
  maxTokens,
  temperature,
}: ScriptTextOptions): Promise<string> {
  if (process.env.ANTHROPIC_API_KEY) {
    return claudeText({
      prompt,
      system,
      maxTokens,
      temperature,
    });
  }

  return openaiText({
    prompt,
    system,
    maxOutputTokens: maxTokens,
    temperature,
  });
}

function parseJsonFromText<T>(text: string): T | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end < start) {
    return null;
  }

  try {
    return JSON.parse(candidate.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

function countScriptWords(script: string): number {
  return script
    .split(/\r?\n/)
    .map((line) => line.replace(/^(Peter|Stewie):\s*/i, ""))
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;
}

function stripBannedTtsSymbols(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\bInterview\s+Coder\b/g, "InterviewCoder")
    .replace(/\binterviewcoder\.(it|com|ai|io|net)\b/gi, "interviewcoder.co")
    .replace(/[\[\]]/g, "")
    .replace(/—/g, ".")
    .replace(/–/g, ".")
    .replace(/\$/g, " dollars ")
    .replace(/%/g, " percent")
    .replace(/&/g, " and ")
    .replace(/@/g, " at ")
    .replace(/[/*#]/g, " ")
    .replace(/\b(\d{1,3}),(\d{3})\b/g, "$1$2")
    .replace(/\b(\d+(?:\.\d+)?)\s*K\b/g, "$1 thousand")
    .replace(/\b(\d+(?:\.\d+)?)\s*M\b/g, "$1 million")
    .replace(/\b(\d+(?:\.\d+)?)\s*B\b/g, "$1 billion")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function normalizeClaudeScript(script: string): string {
  const signatureCounts = new Map<string, number>();
  const peterBroLimit = { count: 0 };
  const repairBrokenSentenceCompounds = (value: string) =>
    value.replace(/\b([a-zA-Z]+)\.([a-zA-Z]{2,})\b/g, (match, before: string, after: string) => {
      if (/\.(co|com|io|ai|net|org|gov|edu|js|ts|tsx|jsx|json|css|html|py)$/i.test(match)) {
        return match;
      }
      return `${before}. ${after.charAt(0).toUpperCase()}${after.slice(1)}`;
    });

  const lines = script
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const match = /^(Peter|Stewie):\s*(.*)$/i.exec(line);
      const speaker = match
        ? match[1].toLowerCase() === "stewie"
          ? "Stewie"
          : "Peter"
        : index % 2 === 0
          ? "Stewie"
          : "Peter";
      let body = stripBannedTtsSymbols(match ? match[2] : line);

      if (speaker === "Peter") {
        body = body
          .replace(/\b(Pay attention, fat man|How quaint|Indeed|Precisely|Try not to embarrass yourself|Spare me|Riveting|Fascinating, truly)\b/gi, "")
          .replace(/\bfreakin'?/gi, "actually")
          .replace(/\s{2,}/g, " ")
          .trim();
        body = body.replace(/\bBro\b/gi, (value) => {
          peterBroLimit.count += 1;
          return peterBroLimit.count <= 2 ? value : "Dude";
        });
      } else {
        body = body
          .replace(/\bBro\b/gi, "")
          .replace(/\bDude\b/gi, "")
          .replace(/\bFreakin'?/gi, "")
          .replace(/\s{2,}/g, " ")
          .trim();
      }

      for (const phrase of [
        "Pay attention, fat man",
        "How quaint",
        "Indeed",
        "Precisely",
        "Try not to embarrass yourself",
      ]) {
        const regex = new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
        body = body.replace(regex, (value) => {
          const count = signatureCounts.get(phrase) ?? 0;
          signatureCounts.set(phrase, count + 1);
          return count === 0 ? value : "";
        });
      }

      body = repairBrokenSentenceCompounds(body)
        .replace(/\s+([,.!?])/g, "$1")
        .replace(/\s{2,}/g, " ")
        .trim();
      if (!/[.!?]$/.test(body)) {
        body = `${body}.`;
      }
      return `${speaker}: ${body}`;
    });

  return lines.join("\n");
}

function coerceClaudeScript(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") {
          return item;
        }
        if (item && typeof item === "object") {
          const record = item as Record<string, unknown>;
          const speaker = typeof record.speaker === "string" ? record.speaker : "";
          const text =
            typeof record.text === "string"
              ? record.text
              : typeof record.line === "string"
                ? record.line
                : typeof record.content === "string"
                  ? record.content
                  : "";
          return speaker && text ? `${speaker}: ${text}` : text;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.text === "string") return record.text;
    if (typeof record.content === "string") return record.content;
    if (typeof record.script === "string") return record.script;
  }
  return "";
}

function buildClaudeStyleGuide(examples: ClaudeScriptExample[]): string {
  if (examples.length === 0) {
    return "No user-approved Claude examples are loaded yet. Follow the production rules exactly.";
  }

  return [
    "User-approved Claude style examples. Use rhythm and structure only, do not copy exact claims:",
    ...examples.map((example, index) =>
      [
        `Example ${index + 1}: ${example.sourceTopic ?? example.id ?? "untitled"}`,
        example.whyItWorks ? `Why it works: ${example.whyItWorks}` : "",
        "Script:",
        example.finalScript,
      ]
        .filter(Boolean)
        .join("\n"),
    ),
  ].join("\n\n");
}

function buildInterviewWithPeterRules(company: CompanyConfig): string {
  return [
    'You are the script writer for the "Interview with Peter" series.',
    "[SYSTEM RULES. DO NOT INCLUDE THIS SECTION IN OUTPUT]",
    "The product being promoted is InterviewCoder from interviewcoder.co.",
    "Brand constants never change: Product name is InterviewCoder, domain is interviewcoder.co, discount code is interviewpeter20.",
    "The domain must never appear in the spoken video script. It may appear only in the DM template.",
    "Official product facts to use only when naturally relevant:",
    "- 150000+ candidates/users.",
    "- Free download; AI features require subscription.",
    "- Monthly Pro is 299 dollars per month.",
    "- Lifetime Pro is 799 dollars one-time.",
    "- 20+ undetectability features.",
    "- Zero documented detection cases.",
    "- Tested daily against interview platforms.",
    "- Supports audio for real-time guidance.",
    "",
    "[CHARACTER LOCK]",
    "Peter is the victim, dim-witted, and slow on the uptake. He asks audience questions and reacts emotionally. He never explains complex concepts, never gives action advice, and never sounds smart.",
    "Peter never summarizes, never analyzes cause and effect, never sounds poetic, and never uses abstract emotion words like hopeless, depressing, pointless, futile, or meaningful.",
    "Peter only does three things: repeats numbers in shock, self-references, or asks naive questions.",
    'Good Peter: "Bro that is actually insane." "Wait, 78 percent?" "So how do I not freeze?"',
    'Bad Peter: "That sounds actually hopeless." "So they liked honesty because it felt real." "It is like they see right through me."',
    "Stewie is the condescending fixer, evil genius, and fake British aristocrat. He drops data, exposes truths, gives action advice, and pushes the product only when the logic earns it.",
    "Stewie never reassures Peter. Forbidden Stewie phrases: this is not unique, don't worry, many people feel this way, you are not alone, lots of people struggle, it happens to everyone.",
    'Good Stewie correction: "How quaint. You think you are special, fat man? Every candidate does this."',
    "",
    "[FAMILY GUY GARNISH]",
    "Default to no Family Guy garnish. Only include a joke if it lands naturally. A cringe garnish is worse than no garnish.",
    "",
    "[STRICT PHRASE LIMITS]",
    'Stewie only: "Pay attention, fat man", "How quaint", "Indeed", "Precisely", "Try not to embarrass yourself", max 1 each.',
    'Peter only: "Bro" max 2 per script. Peter may use "Dude" or "Freakin" sparingly. Never use "HOLY CRAP".',
    "Never cross the libraries. Peter never says Stewie phrases. Stewie never says Peter phrases.",
    "",
    "[TARGET LENGTH]",
    "Write 330 to 390 spoken English words. This should land around 85 to 105 seconds at 160 to 170 words per minute. Absolute acceptable range is 300 to 430 words.",
    "",
    "[SCENE STRUCTURE, DEBATE LADDER]",
    "Write 15 to 19 dialogue lines total. Do not use the old 7-line template.",
    "The rhythm should feel like a debate, not a lecture: Stewie reveals one concrete fact, Peter interrupts, Stewie escalates, Peter reframes, Stewie exposes the playbook.",
    "Use this order: 1. Stewie hook. 2. Peter interruption. 3. Stewie source/data proof. 4. Peter disbelief. 5. Stewie contradiction. 6. Peter reframes it in plain language. 7. Stewie playbook/mechanism. 8. Peter self-applies. 9. Stewie consequence/action. 10. Peter asks where to see it. 11. Stewie CTA.",
    "Stewie may speak more lines than Peter, but never let Stewie lecture for more than 55 words in one line.",
    "Peter should interrupt every 1 to 2 Stewie information blocks. At least 40 percent of dialogue lines should be Peter lines.",
    "Include at least one Peter reframing line that compresses the thesis in plain language, such as: That's not retirement. That's a soft layoff.",
    "Include at least one short provocative punchline of 4 to 10 words in a Stewie line. It must be topic-specific, not generic practice, structure, or freeze framing.",
    "If the script uses industry jargon like L5, L4, IC6, OE, URA, PIP, TC, SWE, or DSA, define it in plain English before the audience needs it.",
    "",
    "[TTS FORMAT HARD RULES]",
    "No em dashes. No symbols: slash, at sign, ampersand, percent sign, dollar sign, hash, asterisk.",
    "Use Arabic numbers without commas: 1600 not 1,600.",
    "For data, keep digits as digits: write 145 hours, not one hundred forty five hours.",
    "Never invent new statistics, counts, percentages, timelines, or company claims. Use only numbers present in the input material or the official product facts listed above.",
    "If the source has no verified numbers, do not use vague statistical phrases like most candidates, average candidates, reports show, studies show, hundreds, or thousands.",
    "Spell money and percentages: 200 thousand dollars, 20 percent, 1.5 billion.",
    'Use comma after vocative: "Peter, listen..." not "Peter. Listen..."',
    "No one-word, two-word, or four-word Peter reactions. Peter reactions must be 5+ words.",
    "Never output markdown links or raw URLs in the script. Never output InterviewCoder.it. If a link belongs anywhere, it belongs only in the DM template as https://interviewcoder.co.",
    "Never output broken compound words like gatekeeper.internal. If a period ends a sentence, put a space before the next word.",
    "Output only dialogue lines starting with Stewie: or Peter: for the script. Do not output commentary, meta-instructions, formatting notes, or words like screenshottable, curious, punchline, hook, CTA, placement tier, or source material standards as dialogue.",
    "",
    "[CTA RULES]",
    'Use "He\'ll DM" in third person.',
    "KEYWORD must be one short, easy-to-comment ALL CAPS word, 3 to 8 letters, no numbers, no punctuation.",
    "Prefer low-friction keywords people can type instantly: FREEZE, GHOST, LEVEL, JOBS, HIRE, CASH, TIER, AGENT, TOKEN, SKILL, LOOP, BROKEN.",
    "Never use long keywords like BRAINFREEZE, INTERVIEW, REQUIREMENTS, BREAKDOWN, or anything over 8 letters.",
    "Deliverables must be 2 to 3 items, such as report, action plan, checklist, company list, or discount.",
    "",
    "[INTERVIEWCODER PLACEMENT]",
    "Do not hard sell. Derive InterviewCoder from the logical chain.",
    "Use the account strategy: audience growth matters more than pushing the product in every video.",
    "In a 10-video block, only 3 to 4 videos should directly mention InterviewCoder. The other 6 to 7 should feel like pure knowledge with the product quietly in the DM.",
    "Placement tiers:",
    "Tier A pure knowledge: do not mention InterviewCoder in the video. CTA: Comment KEYWORD below. He'll DM you the full breakdown. Try not to embarrass yourself.",
    "Tier B soft tie-in: one light mention only. CTA: Comment KEYWORD below. He'll DM you the data and the discount. Try not to embarrass yourself.",
    "Tier C direct fit: interviews, applications, AI interview tools, job search bottlenecks, candidate AI usage. Naturally mention the InterviewCoder discount.",
    "For Tier C, a middle-third Stewie line must conceptually preview the product without naming it. Mention a system, structure, tool, background recall, live support, or catching the candidate before they fall. Then the CTA may name the InterviewCoder discount.",
    "Tier D dedicated push: only for feature launches, promos, or product milestones.",
    "If the topic promotes authenticity, honesty, no AI, or avoiding AI assistance, force Tier A no matter what.",
    "If the source is mostly industry philosophy, capital flows, salary rankings, layoffs mechanics, or broad AI trend analysis, use Tier A or B. Do not name InterviewCoder in the video.",
    `Use "${company.discountCode}" only as the discount code when it is needed.`,
    'Allowed frames: "the InterviewCoder discount", "Lifetime access", "150000+ users", "zero documented detection cases", "tested daily against every interview platform", "20+ undetectability features".',
    'Forbidden frames: "cheap AI tool", "20 dollars a month", "the cheapest one", "white-collar price".',
    "If the product bridge feels forced, keep the script strong and make the brand fit soft instead of stuffing the CTA.",
    "",
    "[CAPTION RULES]",
    "Caption must be all lowercase. First line is the hook. Use 1 to 2 emojis max. Include 10 hashtags across broad, mid, niche, and brand tags. Never include the CTA keyword in the caption.",
    "",
    "[DM TEMPLATE RULES]",
    "DM template must be about 15 lines max. Use data, action, tool sections. Include https://interviewcoder.co.",
    "[END SYSTEM RULES]",
  ].join("\n");
}

async function claudeCreativePlan(params: {
  post: LinkedinPost;
  company: CompanyConfig;
  bridgePlan?: BridgePlan;
  sourceQuality?: SourceQualityResult;
  usedKeywords?: string[];
}): Promise<ClaudeCreativePlan> {
  const prompt = [
    "Analyze this input for a short-form Peter and Stewie video.",
    "Return only JSON with keys: sourceSummary, emotionalAngle, hookDirection, keyword, dataPoints, productBridge.",
    "Also return materialGrade and placementTier.",
    "Choose hookDirection from: number contradiction, celebrity quote, counter-intuitive, real person story, prediction/trend, leak/exposure, capital flow.",
    "Material grading: A means recent + named entity + contradiction + shareable punchline + lens upgrade. B means recent + named entity + contradiction. C means only data/recency. D means skip.",
    "Placement tier: A pure knowledge no video product mention. B soft tie-in says the discount but not InterviewCoder. C direct fit naturally mentions InterviewCoder. D dedicated product push.",
    "If the topic promotes authenticity, honesty, no AI, avoiding AI assistance, or anything that conceptually conflicts with InterviewCoder, force placementTier A.",
    "Pick one short ALL CAPS keyword that viewers can comment easily. It must be 3 to 8 letters, one word, no numbers, no punctuation. Prefer words like FREEZE, GHOST, LEVEL, JOBS, HIRE, CASH, TIER, AGENT, TOKEN, SKILL, LOOP, or BROKEN. Never pick long keywords like BRAINFREEZE or REQUIREMENTS.",
    params.usedKeywords?.length ? `Used keywords that cannot be reused: ${params.usedKeywords.join(", ")}` : "",
    "Do not invent facts. If the source lacks a hard number, make dataPoints about concrete named entities or claims.",
    "If the source has no hard number and no named entity, mark materialGrade D unless the personal story is unusually concrete.",
    "Use verified facts only. The hardFacts object is the boundary for numbers, named entities, time anchors, and source URLs.",
    params.sourceQuality
      ? `Source verification: ${params.sourceQuality.verificationLevel}. Source grade: ${params.sourceQuality.grade}. Warnings: ${params.sourceQuality.warnings.join("; ") || "none"}.`
      : "",
    params.sourceQuality
      ? `Verified hardFacts: ${JSON.stringify(params.sourceQuality.hardFacts, null, 2)}`
      : "",
    `Company: ${params.company.name}`,
    params.bridgePlan ? `Approved bridge plan: ${JSON.stringify(params.bridgePlan, null, 2)}` : "",
    "Input material:",
    params.post.postText,
  ]
    .filter(Boolean)
    .join("\n\n");

  const text = await scriptText({
    prompt,
    system: "You are a concise creative strategist. Return valid JSON only.",
    maxTokens: 1200,
    temperature: 0.3,
  });
  const parsed = parseJsonFromText<ClaudeCreativePlan>(text);
  if (!parsed) {
    throw new Error("Claude creative plan was not valid JSON.");
  }
  return parsed;
}

async function claudeHookPlan(params: {
  post: LinkedinPost;
  company: CompanyConfig;
  plan: ClaudeCreativePlan;
  sourceQuality?: SourceQualityResult;
  usedKeywords?: string[];
}): Promise<ClaudeHookPlan> {
  const prompt = [
    buildInterviewWithPeterRules(params.company),
    "Generate 3 possible Stewie opening hooks for this plan.",
    "Each hook must be 13 to 18 words and must not use banned TTS symbols.",
    "Use only facts and numbers from the input material or official product facts. Do not invent supporting statistics.",
    params.sourceQuality
      ? `Verified hardFacts: ${JSON.stringify(params.sourceQuality.hardFacts, null, 2)}`
      : "",
    params.sourceQuality?.verificationLevel === "weakVerified"
      ? "This is weakVerified source material. Do not add any number or named claim unless it appears literally in the verified hardFacts or source snippet."
      : "",
    "Return only JSON with key hooks, each item: id, hook, angle, keyword.",
    "Each keyword must be one easy-to-comment ALL CAPS word, 3 to 8 letters, no numbers or punctuation.",
    params.usedKeywords?.length ? `Used keywords that cannot be reused: ${params.usedKeywords.join(", ")}` : "",
    "Creative plan:",
    JSON.stringify(params.plan, null, 2),
    "Input material:",
    params.post.postText,
  ].join("\n\n");

  const text = await scriptText({
    prompt,
    system: "You write aggressive but clean short-form hooks. Return valid JSON only.",
    maxTokens: 1400,
    temperature: 0.8,
  });
  const parsed = parseJsonFromText<ClaudeHookPlan>(text);
  if (!parsed?.hooks?.length) {
    throw new Error("Claude hook plan was not valid JSON.");
  }
  return parsed;
}

async function claudeDraftScripts(params: {
  post: LinkedinPost;
  company: CompanyConfig;
  plan: ClaudeCreativePlan;
  hooks: ClaudeHookPlan;
  examples: ClaudeScriptExample[];
  bridgePlan?: BridgePlan;
  sourceQuality?: SourceQualityResult;
  usedKeywords?: string[];
}): Promise<ClaudeDraftResponse> {
  const prompt = [
    buildInterviewWithPeterRules(params.company),
    buildClaudeStyleGuide(params.examples),
    "Write exactly 3 variants.",
    "Each variant must follow the 1:30 debate ladder in 15 to 19 dialogue lines.",
    "The script field must contain ONLY dialogue lines beginning with Stewie: or Peter:. No commentary and no tier labels inside the script.",
    "Line 5 must be a memorable truth reveal, not product copy. For example: 'The modern coding interview is not a skill test. It is a pressure test.'",
    "Each variant must include script, caption, and DM template.",
    "The CTA keyword must be short and comment-friendly: one ALL CAPS word, 3 to 8 letters. Use FREEZE instead of BRAINFREEZE, GHOST instead of GHOSTING, JOBS instead of REQUIREMENTS.",
    params.usedKeywords?.length ? `Used keywords that cannot be reused: ${params.usedKeywords.join(", ")}` : "",
    "Keep the script at 330 to 390 spoken words for an 85 to 105 second target. Absolute acceptable range is 300 to 430.",
    "Use the longer format to build a source-backed argument with multiple Peter interruptions, not to add Peter filler.",
    "Keep data as Arabic numerals. Write 145, 62, and 9 months, not one hundred forty five, sixty two, or nine months when they are data.",
    "Never invent stats. If the input has no verified percentage or count, write a story-driven hook using the source's real concrete details instead of making one up.",
    params.sourceQuality
      ? `Verified hardFacts: ${JSON.stringify(params.sourceQuality.hardFacts, null, 2)}`
      : "",
    params.sourceQuality?.verificationLevel === "weakVerified"
      ? "This source is weakVerified. Treat the search snippet as the full evidence boundary. Do not infer extra context from the URL title or your memory."
      : "",
    "Do not use pseudo-data phrases like most candidates, average candidates, reports show, studies show, hundreds, or thousands unless those exact facts appear in the input.",
    "Do not output instruction words like screenshottable, punchline, hook direction, CTA, placement tier, or source material standards inside the script.",
    "Hook requirement: line 1 must include at least two of these three concrete elements: a number, a named person/company/school, or a time anchor.",
    "A bare year like 2024 is not a strong time anchor and does not count as a specific data number by itself.",
    "Never use Peter as the third-person hook example. Peter is a character in the dialogue, not the source story.",
    "At least one Stewie line in the middle third must contain a short provocative punchline of 4 to 10 words.",
    "For Tier C, a middle-third Stewie line must preview why an external structure or tool is logically needed, but do not name InterviewCoder until the CTA.",
    "If you use internal jargon like L5, L4, IC6, OE, URA, PIP, TC, or DSA, define it briefly before relying on it.",
    "The punchline must match this episode's thesis. Example for leveling: One answer. Two brackets. Different paycheck.",
    `Use placement tier ${params.plan.placementTier ?? "A"} from the creative plan.`,
    "Do not force InterviewCoder if it sounds bolted on. A pure knowledge script is better than an obvious ad.",
    "For Tier A, the video CTA must not name InterviewCoder or say discount. For Tier B, it may say 'the discount' but not InterviewCoder. For Tier C, mention InterviewCoder only if the logic earns it.",
    "Even for Tier C, do not insert product feature copy in the middle of the script. The product belongs in the CTA or the DM unless the source itself is about interview tools.",
    "Never say 150000 users/candidates in the spoken script unless the entire source is directly about InterviewCoder. Never include raw domains or markdown links in the spoken script.",
    "Return only JSON with key variants. Each variant must contain id, title, angle, hook, script, caption, dmTemplate, visualBeats.",
    "Creative plan:",
    JSON.stringify(params.plan, null, 2),
    "Approved hooks:",
    JSON.stringify(params.hooks, null, 2),
    params.bridgePlan ? `Approved bridge plan: ${JSON.stringify(params.bridgePlan, null, 2)}` : "",
    "Input material:",
    params.post.postText,
  ]
    .filter(Boolean)
    .join("\n\n");

  const text = await scriptText({
    prompt,
    system: "You are the Claude chatbot-style writer for Interview with Peter. Return valid JSON only.",
    maxTokens: 4200,
    temperature: 0.85,
  });
  const parsed = parseJsonFromText<ClaudeDraftResponse>(text);
  if (!parsed?.variants?.length) {
    throw new Error("Claude script draft was not valid JSON.");
  }
  return parsed;
}

async function punchUpClaudeVariant(params: {
  post: LinkedinPost;
  company: CompanyConfig;
  plan: ClaudeCreativePlan;
  variant: ViralScriptVariant;
  report: ScriptQualityReport;
  sourceQuality?: SourceQualityResult;
  usedKeywords?: string[];
}): Promise<ViralScriptVariant> {
  const prompt = [
    buildInterviewWithPeterRules(params.company),
    "Rewrite this single variant to fix the judge issues.",
    "Keep 15 to 19 dialogue lines. Target 330 to 390 spoken words, acceptable 300 to 430.",
    "Make the hook sharper, Peter dumber, Stewie more aristocratic and condescending, and the brand less hard-sell.",
    "If the issue is hard sell, move product copy out of the middle and make the middle third a memorable truth reveal.",
    "Never output markdown links, URLs, InterviewCoder.it, or product-user-count claims in the spoken script.",
    "Keep data as Arabic numerals and do not introduce any number that is not in the input material or official product facts.",
    params.sourceQuality
      ? `Verified hardFacts: ${JSON.stringify(params.sourceQuality.hardFacts, null, 2)}`
      : "",
    "Fix broken compound words by adding sentence spaces, for example gatekeeper. Internal, not gatekeeper.internal.",
    "Remove any leaked instruction words such as screenshottable, punchline, hook direction, CTA, placement tier, or source material standards.",
    "If Peter sounds analytical, poetic, or abstract, rewrite him into shock, self-reference, or a naive question.",
    "If Stewie reassures Peter, rewrite him into snarky condescension.",
    "If the hook lacks concrete elements, rewrite line 1 with at least two of: number, named entity, time anchor.",
    "If Tier C lacks product setup before the CTA, rewrite a middle-third Stewie line to preview the structure/tool logic without naming InterviewCoder.",
    "If the script has no short punchline, add one short provocative line of 4 to 10 words.",
    "If the punchline is generic or from another topic, replace it with a punchline specific to this source.",
    "If the script uses unexplained industry jargon, define it early in plain language.",
    "If the CTA keyword is longer than 8 letters, contains numbers, or is hard to type, replace it with a shorter topic word.",
    params.usedKeywords?.length ? `Used keywords that cannot be reused: ${params.usedKeywords.join(", ")}` : "",
    "Return only JSON with id, title, angle, hook, script, caption, dmTemplate, visualBeats.",
    "Creative plan:",
    JSON.stringify(params.plan, null, 2),
    "Judge report:",
    JSON.stringify(params.report, null, 2),
    "Current variant:",
    JSON.stringify(params.variant, null, 2),
    "Input material:",
    params.post.postText,
  ].join("\n\n");

  const text = await scriptText({
    prompt,
    system: "You are a ruthless short-form rewrite editor. Return valid JSON only.",
    maxTokens: 2600,
    temperature: 0.75,
  });
  const parsed = parseJsonFromText<ClaudeDraftVariant>(text);
  if (!parsed) {
    return params.variant;
  }
  return claudeDraftToVariant(parsed, params.variant.id);
}

function claudeDraftToVariant(draft: ClaudeDraftVariant, fallbackId: string): ViralScriptVariant {
  const rawScript = coerceClaudeScript(draft.script);
  if (!rawScript.trim()) {
    throw new Error(`Claude variant ${draft.id || fallbackId} did not contain a script string.`);
  }
  const script = normalizeClaudeScript(rawScript);
  const cta = script.split(/\r?\n/).slice(-1)[0]?.replace(/^Stewie:\s*/i, "").trim() ?? "";
  return {
    id: /^[a-z0-9-]+$/.test(draft.id) ? draft.id : fallbackId,
    angle: draft.angle?.trim() || "Claude viral angle",
    title: draft.title?.trim() || "Claude script",
    hook:
      draft.hook?.trim() ||
      script.split(/\r?\n/)[0]?.replace(/^Stewie:\s*/i, "") ||
      "",
    script,
    caption: draft.caption?.trim() || "",
    dmTemplate: draft.dmTemplate?.trim() || "",
    cta,
    visualBeats: Array.isArray(draft.visualBeats)
      ? draft.visualBeats.map((beat) => beat.trim()).filter(Boolean).slice(0, 6)
      : [],
    score: 8,
  };
}

async function rewriteWithClaudeScripts(params: {
  company: CompanyConfig;
  post: LinkedinPost;
  bridgePlan?: BridgePlan;
  sourceQuality?: SourceQualityResult;
}): Promise<ViralRewriteAcceptedResponse> {
  const usedKeywords = await usedScriptKeywords();
  const examples = selectClaudeStyleExamples({
    post: params.post,
    company: params.company,
    examples: await loadClaudeScriptExamples(),
  });
  const plan = await claudeCreativePlan({ ...params, usedKeywords });
  const hooks = await claudeHookPlan({
    post: params.post,
    company: params.company,
    plan,
    sourceQuality: params.sourceQuality,
    usedKeywords,
  });
  const drafts = await claudeDraftScripts({
    ...params,
    plan,
    hooks,
    examples,
    sourceQuality: params.sourceQuality,
    usedKeywords,
  });

  const variants: ViralScriptVariant[] = [];
  for (let index = 0; index < drafts.variants.slice(0, 3).length; index++) {
    let variant = claudeDraftToVariant(drafts.variants[index], `claude-variant-${index + 1}`);
    let report = await evaluateScriptQuality({
      post: params.post,
      company: params.company,
      bridgePlan: params.bridgePlan,
      variant,
      placementTier: plan.placementTier,
      sourceQuality: params.sourceQuality,
      usedKeywords,
    });

    for (let attempt = 0; attempt < 2 && !report.ok; attempt++) {
      variant = await punchUpClaudeVariant({
        post: params.post,
        company: params.company,
        plan,
        variant,
        report,
        sourceQuality: params.sourceQuality,
        usedKeywords,
      });
      report = await evaluateScriptQuality({
        post: params.post,
        company: params.company,
        bridgePlan: params.bridgePlan,
        variant,
        placementTier: plan.placementTier,
        sourceQuality: params.sourceQuality,
        usedKeywords,
      });
    }

    const wordCount = countScriptWords(variant.script);
    const hardSellPenalty = hasHardSell(variant.script, params.company) ? 2 : 0;
    const keyword = extractVariantKeyword(variant);
    const v2Report = buildScriptQualityV2Report({
      post: params.post,
      company: params.company,
      variant: { ...variant, keyword: keyword ?? undefined, placementTier: plan.placementTier },
      placementTier: plan.placementTier,
      sourceQuality: params.sourceQuality,
      usedKeywords,
    });
    const mergedIssues = Array.from(new Set([...v2Report.issues, ...report.issues]));
    const readyToRender =
      v2Report.readyToRender &&
      report.brandHardSellScore <= 8;
    variants.push({
      ...variant,
      keyword: keyword ?? undefined,
      placementTier: plan.placementTier,
      scriptQualityReport: {
        ...v2Report,
        readyToRender,
        issues: mergedIssues,
        notes: [
          v2Report.notes,
          report.notes ? `Creative judge: ${report.notes}` : "",
          report.brandFit === "weak" ? "Brand fit is weak; script quality was prioritized over hard selling." : "",
        ]
          .filter(Boolean)
          .join(" "),
      },
      readyToRender,
      viralPotentialScore: v2Report.viralPotentialScore,
      viralCandidate: readyToRender && (v2Report.viralPotentialScore ?? 0) >= 80,
      rejectReason: readyToRender
        ? undefined
        : mergedIssues.slice(0, 4).join("; ") || "script quality score below ready-to-render threshold",
      score: Math.max(1, Math.min(10, Math.round(v2Report.score / 10) - hardSellPenalty)),
      naturalnessScore: Math.max(1, Math.min(5, Math.round(report.naturalnessScore / 2))),
      naturalnessReason: [
        report.notes,
        report.brandFit === "weak" ? "Brand fit is weak; script quality was prioritized over hard selling." : "",
        `Word count: ${wordCount}.`,
        mergedIssues.length ? `Issues: ${mergedIssues.join(", ")}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    });
  }

  const ranked = [...variants].sort(
    (left, right) =>
      Number(right.readyToRender === true) - Number(left.readyToRender === true) ||
      Number(right.viralCandidate === true) - Number(left.viralCandidate === true) ||
      (right.viralPotentialScore ?? 0) - (left.viralPotentialScore ?? 0) ||
      (right.scriptQualityReport?.score ?? 0) - (left.scriptQualityReport?.score ?? 0) ||
      right.score - left.score,
  );
  return {
    kind: "accepted",
    companyId: params.company.id,
    originalPost: params.post,
    recommendedVariantId: ranked[0]?.id ?? variants[0]?.id ?? "claude-variant-1",
    variants,
    bridgePlan: params.bridgePlan,
    sourceQuality: params.sourceQuality,
  };
}

export async function rewriteLinkedinPostToViralScripts(
  company: CompanyConfig,
  post: LinkedinPost,
  mode: "full" | "hooks-only" = "full",
  intensity: "normal" | "aggressive" = "normal",
  bridgePlan?: BridgePlan,
  sourceQuality?: SourceQualityResult,
): Promise<ViralRewriteAcceptedResponse> {
  if (mode === "full" && hasInterviewScriptProvider(company)) {
    try {
      return await rewriteWithClaudeScripts({ company, post, bridgePlan, sourceQuality });
    } catch (error) {
      console.warn(
        "[viralRewrite] Interview with Peter script pipeline failed, falling back to legacy pipeline:",
        error instanceof Error ? error.message : String(error),
      );
    }
  }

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
          "Use these reference hook patterns as structure inspiration only. Keep the content specific to the source.",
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

  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await openaiStructuredOutput<RewriteModelResponse>({
      prompt: buildPrompt(
        post,
        company,
        bridgePlan,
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
      schemaName: "viral_social_rewrite",
      schema: rewriteSchema,
      model: "gpt-4.1",
      maxOutputTokens: 2200,
      temperature: 0.8,
    });

    sanitizedVariants = result.variants
      .map(sanitizeVariant)
      .map((variant) => enforceBrandNarrative(post, variant, company, bridgePlan))
      .map((variant) => {
        const structural = validateVariant(variant);
        const contextIssues = [
          ...validateRelevance(post, variant),
          ...validateBrandFit(post, variant, company),
        ];
        return {
          ...variant,
          score: Math.max(1, Math.max(variant.score, structural.score) - contextIssues.length * 2),
        };
      });
    recommendedVariantId = result.recommendedVariantId;
    const naturalness = await evaluateNaturalness({
      post,
      company,
      bridgePlan,
      variants: sanitizedVariants,
    });
    sanitizedVariants = sanitizedVariants.map((variant) => {
      const evaluation = naturalness.get(variant.id);
      return evaluation
        ? {
            ...variant,
            naturalnessScore: evaluation.score,
            naturalnessReason: evaluation.reason,
          }
        : variant;
    });

    const reports = sanitizedVariants.map((variant) => ({
      variant,
      report: buildValidationReport(post, variant, company),
    }));

    const naturalEnough = sanitizedVariants.some(
      (variant) => (variant.naturalnessScore ?? 5) >= 4,
    );
    if (reports.every(({ report }) => report.ok) && naturalEnough) {
      break;
    }

    retryGuidance = [
      "Your previous output was not strong enough.",
      ...reports.map(
        ({ variant, report }) =>
          `Variant ${variant.id} issues: ${report.issues.join(", ") || "none"}. Naturalness: ${variant.naturalnessScore ?? "unknown"} (${variant.naturalnessReason ?? "not scored"}).`,
      ),
      "Rewrite all variants with a much stronger hook, sharper Peter/Stewie contrast, and tighter dialogue.",
      bridgePlan
        ? `The product must appear only as the answer to this source pain: ${bridgePlan.sourcePain}. Avoid a forced bridge.`
        : "",
      "Make the opening feel more surprising, more aggressive, more emotionally charged, and more scroll-stopping.",
      "It should feel like brainrot social content, not polished corporate copy.",
    ]
      .filter(Boolean)
      .join("\n");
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
    kind: "accepted",
    companyId: company.id,
    originalPost: post,
    recommendedVariantId: bestVariant?.id ?? recommendedVariantId,
    variants: rescoredVariants,
    bridgePlan,
  };
}
