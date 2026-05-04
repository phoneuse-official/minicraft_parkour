import "server-only";

import { access, readdir } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { CHARACTERS } from "@/config/characters";
import type { CompanyConfig } from "@/config/brand";
import {
  cacheToDisk,
  fetchMedia as fetchNodeMedia,
  mimeTypeToExtension,
} from "./_node/mediaDownload";
import { searchBraveImages } from "./brave";
import { searchGiphyGifs } from "./giphy";
import { GENERATED_BROLL_DIR, generatedAssetUrl } from "./generatedPaths";
import { searchKlipyGifs } from "./klipy";
import { generateImageWithOpenAI, openaiStructuredOutput } from "./openai";
import { normalizeForMatch } from "./parseScript";
import { searchSerpApiImages } from "./serpapi";
import type { PlannedBroll, PlannedSegment, RenderedBroll, Word } from "./types";

const ASSETS_DIR = path.join(process.cwd(), "public", "assets");
const PRODUCT_IMAGES_DIR = path.join(ASSETS_DIR, "product-images");
const MAX_MEDIA_BYTES = 8_000_000;

type DownloadedImage = {
  bytes: Buffer;
  mimeType: string;
  dataUrl: string;
};

type VisionCandidate = SearchImageCandidate & {
  downloaded: DownloadedImage;
};

type SearchImageCandidate = {
  id: string;
  title: string;
  pageUrl: string;
  source: string;
  imageUrl: string;
  thumbnailUrl: string | null;
  width: number | null;
  height: number | null;
};

type VisionResult = {
  winnerId: string;
  analyses: Array<{
    id: string;
    usable: boolean;
    relevanceScore: number;
    visualQualityScore: number;
    watermarkRiskScore: number;
    notes: string;
  }>;
};

type CardBrollPayload = {
  kind: "data_card" | "source_receipt" | "playbook_card" | "reaction_card";
  eyebrow: string;
  title: string;
  lines: string[];
};

function hashValue(input: string): string {
  return createHash("sha1").update(input).digest("hex");
}

function encodeCardBroll(payload: CardBrollPayload): string {
  return `card://${Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")}`;
}

async function listBrandAssets(company: CompanyConfig): Promise<string[]> {
  try {
    const brandAssetsDir = path.join(ASSETS_DIR, company.assetFolder);
    const characterImageFiles = new Set(
      Object.values(CHARACTERS).map((character) => character.imageFile.toLowerCase()),
    );
    const entries = await readdir(brandAssetsDir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .filter((name) => !characterImageFiles.has(name.toLowerCase()))
      .filter((name) => /\.(png|jpg|jpeg|webp)$/i.test(name));
  } catch {
    return [];
  }
}

function scoreBrandAsset(assetName: string, segment: PlannedSegment): number {
  const haystack = `${assetName} ${segment.text} ${segment.brollPlan?.searchQuery ?? ""}`.toLowerCase();
  const keywords = segment.text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4);

  return keywords.reduce((sum, keyword) => sum + (haystack.includes(keyword) ? 1 : 0), 0);
}

async function listProductScreenshots(companyId: string): Promise<string[]> {
  try {
    const dir = path.join(PRODUCT_IMAGES_DIR, companyId);
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .filter((name) => /\.(png|jpg|jpeg|webp)$/i.test(name));
  } catch {
    return [];
  }
}

async function resolveProductScreenshotBroll(
  companyId: string,
  usedBrollUrls?: Set<string>,
): Promise<{ url: string; source: "manual"; mediaType: "image"; title?: string } | null> {
  const all = await listProductScreenshots(companyId);
  if (all.length === 0) return null;

  const toUrl = (name: string) => `/assets/product-images/${companyId}/${name}`;
  const unused = all.filter((name) => !usedBrollUrls?.has(toUrl(name)));
  const pool = unused.length > 0 ? unused : all;

  const pick = pool[Math.floor(Math.random() * pool.length)];
  return {
    url: toUrl(pick),
    source: "manual",
    mediaType: "image",
    title: pick,
  };
}

async function resolveBrandBroll(
  segment: PlannedSegment,
  company: CompanyConfig,
): Promise<{
  url: string;
  source: "manual";
  title?: string;
  query?: string;
} | null> {
  const assets = await listBrandAssets(company);
  if (assets.length === 0) {
    return null;
  }

  const winner = assets
    .map((assetName) => ({ assetName, score: scoreBrandAsset(assetName, segment) }))
    .sort((left, right) => right.score - left.score)[0];

  if (!winner || winner.score <= 0) {
    return null;
  }

  return {
    url: `/assets/${company.assetFolder}/${winner.assetName}`,
    source: "manual",
    title: winner.assetName,
    query: segment.brollPlan?.searchQuery ?? segment.text,
  };
}

async function fetchImage(url: string): Promise<DownloadedImage | null> {
  return fetchNodeMedia(url, {
    accept: "image/*,*/*;q=0.8",
    includeDataUrl: true,
    maxBytes: MAX_MEDIA_BYTES,
  });
}

async function fetchMedia(url: string): Promise<DownloadedImage | null> {
  return fetchNodeMedia(url, { maxBytes: MAX_MEDIA_BYTES });
}

async function cacheImageBytes(
  key: string,
  bytes: Buffer,
  mimeType: string,
): Promise<string> {
  const extension = mimeTypeToExtension(mimeType) ?? ".png";
  const fileName = `${hashValue(key)}${extension}`;
  await cacheToDisk({ bytes, dir: GENERATED_BROLL_DIR, filename: fileName });

  return generatedAssetUrl("broll", fileName);
}

function validateImageBytes(bytes: Buffer, mimeType: string): boolean {
  if (bytes.length === 0) return false;
  if (mimeType.includes("png")) {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType.includes("webp")) {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    );
  }
  return bytes.length > 100;
}

function looksLikeGenericStockCandidate(candidate: SearchImageCandidate): boolean {
  const text = `${candidate.title} ${candidate.pageUrl} ${candidate.source}`.toLowerCase();
  const genericStock =
    /\b(stock|istock|shutterstock|getty|alamy|dreamstime|freepik|vecteezy|depositphotos|123rf|canva|pexels|unsplash|pixabay)\b/.test(text);
  const genericPortrait =
    /\b(headache|stress|stressed|anxiety|worried|confused|frustrated|tired|businessman|office worker|man holding head|woman holding head)\b/.test(text);
  const isProofLike =
    /\b(github|repo|chart|graph|report|news|company|website|screenshot|ranking|salary|data|study|survey|market|linkedin|google|amazon|openai|microsoft|meta)\b/.test(text);

  return (genericStock && !isProofLike) || genericPortrait;
}

function mentionsProductUiOrPricing(text: string, company: CompanyConfig): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes(company.name.toLowerCase()) ||
    /\b(interviewcoder|interview coder|cluely|pricing table|choose plan|checkout|subscribe|subscription|basic plan|pro plan|premium plan|limited-time offer|discount code|plans?|monthly|per month)\b/.test(lower)
  );
}

function requiresRealScreenshot(text: string): boolean {
  return /\b(screenshot|website|site|pricing|plans?|dashboard|app|tool|platform|homepage|landing page|ui|interface|login|checkout)\b/i.test(text);
}

function explicitlyWantsProductScreenshot(segment: PlannedSegment, company: CompanyConfig): boolean {
  const text = [
    segment.text,
    segment.brollPlan?.searchQuery ?? "",
    segment.brollPlan?.visualReason ?? "",
  ].join(" ").toLowerCase();
  return (
    segment.brollPlan?.visualType === "screenshot" &&
    text.includes(company.name.toLowerCase()) &&
    requiresRealScreenshot(text)
  );
}

function canGenerateSyntheticBroll(segment: PlannedSegment, company: CompanyConfig): boolean {
  const text = [
    segment.text,
    segment.brollPlan?.searchQuery ?? "",
    segment.brollPlan?.generationPrompt ?? "",
  ].join(" ");

  if (mentionsProductUiOrPricing(text, company)) {
    return false;
  }
  return true;
}

function buildSyntheticBrollPrompt(segment: PlannedSegment): string {
  const plan = segment.brollPlan;
  const basePrompt = plan?.generationPrompt.trim();
  if (basePrompt) {
    return basePrompt;
  }

  const visualType = plan?.visualType ?? "generated";
  const subject = [
    plan?.searchQuery ?? "",
    segment.text,
  ].join(" ").replace(/\s+/g, " ").trim();

  const style =
    "balanced short-form B-roll still, comedic editorial style, realistic tech workplace mixed with adult animated sitcom energy, clean composition, natural colors with some punchy accents, funny but not surreal, not a corporate slide, not a stock photo, not horror, not doom, not psychedelic, not acid-trip, not emoji mascot, not giant smiley face, not demonic, avoid red and orange dominated palettes";

  if (visualType === "company_visual") {
    return `${style}. A tech-company scene inspired by: ${subject}. Use offices, laptops, recruiters, engineers, money, hiring boards, layoff notices, or city buildings. Keep it semi-realistic or adult animated sitcom style. No real logos and no readable text.`;
  }
  if (visualType === "person_visual") {
    return `${style}. A symbolic scene about a famous tech person or executive moment: ${subject}. Use an office, stage, interview, or press-conference vibe. Make it generic and caricature-like, not a photorealistic fake portrait. No readable text.`;
  }
  if (visualType === "data_visual") {
    return `${style}. A visual metaphor for shocking numbers and charts: ${subject}. Use dashboards, charts, money, job boards, screens, and worried workers. Keep numbers implied visually, not as readable text. No readable text.`;
  }
  if (visualType === "reaction_meme") {
    return `${style}. A reaction image for this line: ${segment.text}. Confused, shocked, panicking, or mind-blown adult animated sitcom expression. No readable text.`;
  }
  if (visualType === "playbook_visual") {
    return `${style}. A visual metaphor for a broken process or confusing playbook: ${subject}. Use flowcharts, doors, folders, checklists, waiting rooms, and mild absurdity. No readable text.`;
  }

  return `${style}. Visualize this spoken line as a comedic but grounded meme scene: ${segment.text}. No readable text.`;
}

const GENERIC_CARD_LINE_RE =
  /^(picture|it|this|that|there|here|peter|stewie|comment|wait|hold on|bro|dude|indeed|precisely|how quaint|pay attention|try not|source proof|data check|the proof|the data|202[0-9])$/i;

function normalizeVisualType(visualType: PlannedBroll["visualType"] | undefined): string {
  switch (visualType) {
    case "data_visual":
    case "chart":
      return "data_card";
    case "source_receipt":
    case "proof":
    case "proof_card":
    case "screenshot":
      return "source_receipt";
    case "playbook_visual":
      return "playbook_card";
    case "reaction_meme":
      return "reaction_card";
    default:
      return String(visualType ?? "none");
  }
}

function cleanCardLine(value: string): string | null {
  const line = value
    .replace(/^((Peter|Stewie):\s*)/i, "")
    .replace(/\s+/g, " ")
    .replace(/[“”"]/g, "")
    .trim()
    .replace(/[.!?]+$/g, "");

  if (line.length < 4 || GENERIC_CARD_LINE_RE.test(line)) {
    return null;
  }
  return line.length > 58 ? `${line.slice(0, 55).trim()}...` : line;
}

function extractSentences(text: string): string[] {
  return text
    .replace(/^((Peter|Stewie):\s*)/i, "")
    .split(/[.!?]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function numericTokens(text: string): string[] {
  return Array.from(text.matchAll(/\b\d+(?:\.\d+)?\b/g)).map((match) => match[0]);
}

function hasNonYearNumber(text: string): boolean {
  return numericTokens(text).some((token) => !/^20\d{2}$/.test(token) && !/^19\d{2}$/.test(token));
}

function extractDataCardLines(text: string): string[] {
  if (!hasNonYearNumber(text)) {
    return [];
  }

  const sentenceLines = extractSentences(text)
    .filter((sentence) => /\b\d+(?:\.\d+)?\b/.test(sentence))
    .map(cleanCardLine)
    .filter((line): line is string => Boolean(line));

  if (sentenceLines.length > 0) {
    return Array.from(new Set(sentenceLines)).slice(0, 3);
  }

  const phraseLines = Array.from(
    text.matchAll(/\b\d+(?:\.\d+)?\s*(?:thousand|million|billion|percent|dollars|jobs|people|employees|engineers|users|candidates|roles|offers|interviews|applications)?\b/gi),
  )
    .map((match) => cleanCardLine(match[0]))
    .filter((line): line is string => typeof line === "string" && hasNonYearNumber(line));

  return Array.from(new Set(phraseLines)).slice(0, 3);
}

function extractPlaybookCardLines(text: string): string[] {
  const lines = extractSentences(text)
    .filter((sentence) =>
      /\b(step\s*[1-5]|first|second|third|fourth|fifth|playbook|rule|sequence|process|stage|order|checklist|tracker|reminder|team matching|hiring committee|candidate packet|packet|limbo|matched|interview loop)\b/i.test(sentence),
    )
    .map(cleanCardLine)
    .filter((line): line is string => Boolean(line));

  return Array.from(new Set(lines)).slice(0, 4);
}

function extractReactionCardLines(text: string): string[] {
  const reactionLines = extractSentences(text)
    .filter((sentence) =>
      /\b(wait|hold on|bro|dude|what|wild|insane|diabolical|terrifying|brutal|stressful|hanging|forget|screwed|cooked|panic|brain|actually)\b/i.test(sentence),
    )
    .map(cleanCardLine)
    .filter((line): line is string => Boolean(line));

  return Array.from(new Set(reactionLines)).slice(0, 2);
}

function hasProcessSignal(text: string): boolean {
  return /\b(sequence|process|stage|order|checklist|tracker|reminder|team matching|hiring committee|candidate packet|packet|limbo|matched|interview loop|onsite|screen|rounds?)\b/i.test(text);
}

function hasCompanySignal(text: string): boolean {
  return /\b(microsoft|nvidia|amazon|google|meta|openai|anthropic|atlassian|apple|tesla|salesforce|oracle|bloomberg|visa|bny|github|linkedin|leetcode|faang)\b/i.test(text);
}

function extractSourceReceiptLines(text: string, query: string): string[] {
  const source = `${text} ${query}`;
  const hasReceiptSignal =
    /\b(github|repo|article|news|report|posting|posted|job posting|website|site|linkedin|glassdoor|reuters|bloomberg|axios|wsj|techcrunch|fortune|usatoday|usa today|microsoft|nvidia|amazon|google|meta|openai|anthropic|atlassian|sam altman|andrew ng|jensen huang|satya nadella)\b/i.test(source);

  if (!hasReceiptSignal) {
    return [];
  }

  const queryLine = cleanCardLine(query);
  const textLine = extractSentences(text)
    .map(cleanCardLine)
    .find((line): line is string => typeof line === "string" && !GENERIC_CARD_LINE_RE.test(line));
  const lines = [queryLine, textLine].filter((line): line is string => typeof line === "string");
  return Array.from(new Set(lines)).slice(0, 3);
}

function resolveCardBroll(segment: PlannedSegment, company: CompanyConfig): {
  url: string;
  source: "generated";
  mediaType: "image";
  title: string;
  query?: string;
} | null {
  const rawVisualType = segment.brollPlan?.visualType;
  const source = `${segment.text} ${segment.brollPlan?.searchQuery ?? ""} ${segment.brollPlan?.visualReason ?? ""}`;
  const visualType =
    (rawVisualType === "company_visual" || rawVisualType === "person_visual") && hasNonYearNumber(source)
      ? "data_card"
      : rawVisualType === "company_visual" || rawVisualType === "person_visual"
        ? "source_receipt"
      : rawVisualType === "source_receipt" && hasProcessSignal(source)
        ? "playbook_card"
      : normalizeVisualType(rawVisualType);
  if (
    visualType !== "data_card" &&
    visualType !== "source_receipt" &&
    visualType !== "playbook_card" &&
    visualType !== "reaction_card" &&
    visualType !== "chart"
  ) {
    return null;
  }

  if (mentionsProductUiOrPricing(source, company)) {
    return null;
  }

  const kind =
    visualType === "playbook_card"
      ? "playbook_card"
      : visualType === "reaction_card"
        ? "reaction_card"
      : visualType === "source_receipt"
        ? "source_receipt"
        : "data_card";
  const title =
    kind === "playbook_card"
      ? "THE PLAYBOOK"
      : kind === "reaction_card"
        ? "PETER.EXE"
      : kind === "source_receipt"
        ? "SOURCE RECEIPT"
        : "DATA SHOCK";
  const lines =
    kind === "playbook_card"
      ? extractPlaybookCardLines(segment.text)
      : kind === "reaction_card"
        ? extractReactionCardLines(segment.text)
      : kind === "source_receipt"
        ? extractSourceReceiptLines(segment.text, segment.brollPlan?.searchQuery ?? "")
        : extractDataCardLines(segment.text);
  const fallbackLines =
    lines.length > 0
      ? lines
      : kind === "playbook_card" && hasProcessSignal(source)
        ? extractSentences(segment.text).map(cleanCardLine).filter((line): line is string => Boolean(line)).slice(0, 3)
        : kind === "reaction_card"
          ? extractSentences(segment.text).map(cleanCardLine).filter((line): line is string => Boolean(line)).slice(0, 2)
        : kind === "source_receipt" && hasCompanySignal(source)
          ? [
              cleanCardLine(segment.brollPlan?.searchQuery ?? ""),
              cleanCardLine(segment.text),
            ].filter((line): line is string => Boolean(line)).slice(0, 3)
          : [];
  if (fallbackLines.length === 0) {
    return null;
  }

  return {
    url: encodeCardBroll({
      kind,
      eyebrow: "INTERVIEW PETER",
      title,
      lines: fallbackLines,
    }),
    source: "generated",
    mediaType: "image",
    title,
    query: segment.brollPlan?.searchQuery || segment.text,
  };
}

function unsafeGeneratedOrSearchVisual(
  resolved: {
    url: string;
    source: "manual" | "brave" | "generated" | "klipy" | "giphy";
    title?: string;
    query?: string;
  },
  segment: PlannedSegment,
  company: CompanyConfig,
): string | null {
  const visualText = [
    resolved.url,
    resolved.title ?? "",
    resolved.query ?? "",
    segment.text,
    segment.brollPlan?.searchQuery ?? "",
    segment.brollPlan?.generationPrompt ?? "",
  ].join(" ").toLowerCase();

  const fakeBrandOrDomain =
    /\binterviewcoder\.(it|com|ai|io|net)\b|\binterview\s+coder\b/.test(visualText);
  const fakePricing =
    /\$(9|12|15)\b|\b(9|12|15)\s*(dollars|per month|\/month|month)\b|\b(basic|premium|choose plan|pricing table|limited-time offer|50 percent off)\b/.test(
      visualText,
    );
  const wantsProductUi = mentionsProductUiOrPricing(visualText, company);

  if (fakeBrandOrDomain || fakePricing) {
    return "visual contains unsafe fake InterviewCoder branding or pricing";
  }
  if (resolved.source !== "manual" && wantsProductUi) {
    return "product UI or pricing visuals must use a real manual screenshot, not generated/search B-roll";
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function findPhraseBounds(
  words: Word[],
  phrase: string,
): { start: number; end: number } | null {
  const normalizedPhrase = phrase
    .split(/\s+/)
    .map((token) => normalizeForMatch(token))
    .filter(Boolean);
  if (normalizedPhrase.length === 0) {
    return null;
  }

  const normalizedWords = words.map((word) => normalizeForMatch(word.text));
  for (
    let startIndex = 0;
    startIndex <= normalizedWords.length - normalizedPhrase.length;
    startIndex++
  ) {
    let matches = true;
    for (let offset = 0; offset < normalizedPhrase.length; offset++) {
      if (normalizedWords[startIndex + offset] !== normalizedPhrase[offset]) {
        matches = false;
        break;
      }
    }

    if (matches) {
      const endIndex = startIndex + normalizedPhrase.length - 1;
      return {
        start: words[startIndex].start,
        end: words[endIndex].end,
      };
    }
  }

  if (normalizedPhrase.length === 1) {
    const matchIndex = normalizedWords.findIndex(
      (token) => token === normalizedPhrase[0],
    );
    if (matchIndex !== -1) {
      return {
        start: words[matchIndex].start,
        end: words[matchIndex].end,
      };
    }
  }

  return null;
}

function resolveBrollWindow(
  words: Word[],
  durationSec: number,
  anchorPhrase: string | null,
  isAnimated = false,
): { start: number; end: number } {
  const animatedBonus = isAnimated ? 0.5 : 0;

  if (durationSec <= 1.1) {
    return { start: 0, end: durationSec };
  }

  const phraseBounds =
    anchorPhrase && words.length > 0
      ? findPhraseBounds(words, anchorPhrase)
      : null;

  if (phraseBounds) {
    const start = clamp(phraseBounds.start - 0.15, 0, durationSec);
    const uncappedEnd = Math.max(phraseBounds.end + 1.2 + animatedBonus, start + 1.5);
    const end = clamp(
      uncappedEnd,
      start + 0.3,
      Math.min(durationSec, start + 4.0),
    );
    return { start, end };
  }

  const defaultStart = clamp(durationSec * 0.1, 0, durationSec - 1.5);
  const defaultEnd = clamp(
    Math.max(defaultStart + 1.5, durationSec * 0.88 + animatedBonus),
    defaultStart + 0.3,
    durationSec,
  );
  return { start: defaultStart, end: defaultEnd };
}

async function chooseBestImageCandidate(
  segment: PlannedSegment,
  candidates: SearchImageCandidate[],
  usedBrollUrls?: Set<string>,
): Promise<SearchImageCandidate | null> {
  const prepared: VisionCandidate[] = [];

  for (const candidate of candidates) {
    if (usedBrollUrls?.has(candidate.imageUrl)) {
      continue;
    }
    if (looksLikeGenericStockCandidate(candidate)) {
      continue;
    }

    const downloaded = await fetchImage(candidate.imageUrl);
    if (!downloaded) {
      continue;
    }

    prepared.push({ ...candidate, downloaded });
    if (prepared.length >= 3) {
      break;
    }
  }

  if (prepared.length === 0) {
    return null;
  }

  const prompt = [
    "Choose the single best B-roll image for this spoken line.",
    `Line text: ${segment.text}`,
    `Search query: ${segment.brollPlan?.searchQuery ?? ""}`,
    `Visual role: ${segment.brollPlan?.visualType ?? "none"}`,
    "The image will appear briefly in the top half of a vertical video.",
    "Accept screenshots only when the line is about apps, phones, websites, dashboards, messages, or charts.",
    "Reject blurry, low-quality, heavily watermarked, collaged, or unrelated images.",
    "Reject generic stock portraits, headache/stress photos, white-background square photos, fake UI, fake pricing, and anything that looks AI-generated.",
    "Prefer brainrot-native proof visuals: real company logos/headquarters/news photos, real person photos, webpage receipts, charts, GitHub pages, job postings, or concrete data visuals.",
    "If the visual role is company_visual, the winner must clearly relate to the named company.",
    "If the visual role is person_visual, the winner must clearly show or identify the named real person.",
    "If the visual role is data_visual, prefer charts, headline screenshots, or visuals with the relevant number context.",
    "If none are good enough, return an empty winnerId.",
  ].join("\n");

  try {
    const result = await openaiStructuredOutput<VisionResult>({
      prompt,
      schemaName: "broll_candidate_choice",
      maxOutputTokens: 1400,
      imageInputs: prepared.map((candidate) => ({
        label:
          `Candidate ${candidate.id}\n` +
          `Title: ${candidate.title}\n` +
          `Source: ${candidate.source}\n` +
          `Page URL: ${candidate.pageUrl}`,
        dataUrl: candidate.downloaded.dataUrl,
      })),
      schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          winnerId: { type: "string" },
          analyses: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                id: { type: "string" },
                usable: { type: "boolean" },
                relevanceScore: { type: "number" },
                visualQualityScore: { type: "number" },
                watermarkRiskScore: { type: "number" },
                notes: { type: "string" },
              },
              required: [
                "id",
                "usable",
                "relevanceScore",
                "visualQualityScore",
                "watermarkRiskScore",
                "notes",
              ],
            },
          },
        },
        required: ["winnerId", "analyses"],
      },
    });

    const winner = prepared.find((candidate) => candidate.id === result.winnerId);
    const winnerAnalysis = result.analyses.find(
      (analysis) => analysis.id === result.winnerId,
    );

    if (
      !winner ||
      !winnerAnalysis ||
      !winnerAnalysis.usable ||
      winnerAnalysis.relevanceScore < 72 ||
      winnerAnalysis.visualQualityScore < 62 ||
      winnerAnalysis.watermarkRiskScore > 35
    ) {
      return null;
    }

    return winner;
  } catch (error) {
    console.warn(
      "[broll] OpenAI verification failed, skipping image search candidate:",
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}

async function resolveManualBroll(
  fileName: string,
): Promise<{ url: string; source: "manual"; mediaType: "image" | "gif" | "video" }> {
  const assetPath = path.join(ASSETS_DIR, fileName);
  await access(assetPath);
  const mediaType = fileName.toLowerCase().endsWith(".mp4")
    ? "video"
    : fileName.toLowerCase().endsWith(".gif")
      ? "gif"
      : "image";
  return {
    url: `/assets/${fileName}`,
    source: "manual",
    mediaType,
  };
}

async function resolveReactionClipBroll(
  segment: PlannedSegment,
  usedBrollUrls?: Set<string>,
): Promise<{
  url: string;
  source: "klipy" | "giphy";
  mediaType: "video";
  title?: string;
  query?: string;
} | null> {
  const reactionQuery = segment.brollPlan?.reactionQuery?.trim();
  if (!reactionQuery) {
    return null;
  }

  const klipyCandidates = await searchKlipyGifs(reactionQuery, 8);
  for (const candidate of klipyCandidates.slice(0, 4)) {
    if (usedBrollUrls?.has(candidate.mp4Url)) continue;
    const aspectRatio = candidate.width > 0 && candidate.height > 0 ? candidate.width / candidate.height : 1;
    if (aspectRatio > 2.2 || aspectRatio < 0.35 || candidate.duration < 0.5) continue;
    const downloaded = await fetchMedia(candidate.mp4Url);
    if (!downloaded) continue;
    const url = await cacheImageBytes(candidate.mp4Url, downloaded.bytes, downloaded.mimeType);
    return {
      url,
      source: "klipy",
      mediaType: "video",
      title: candidate.title,
      query: reactionQuery,
    };
  }

  const giphyCandidates = await searchGiphyGifs(reactionQuery, 8);
  for (const candidate of giphyCandidates.slice(0, 4)) {
    if (usedBrollUrls?.has(candidate.mp4Url)) continue;
    const aspectRatio = candidate.width > 0 && candidate.height > 0 ? candidate.width / candidate.height : 1;
    if (aspectRatio > 2.2 || aspectRatio < 0.35) continue;
    const downloaded = await fetchMedia(candidate.mp4Url);
    if (!downloaded) continue;
    const url = await cacheImageBytes(candidate.mp4Url, downloaded.bytes, downloaded.mimeType);
    return {
      url,
      source: "giphy",
      mediaType: "video",
      title: candidate.title,
      query: reactionQuery,
    };
  }

  return null;
}

async function resolveAutoBroll(
  company: CompanyConfig,
  segment: PlannedSegment,
  usedBrollUrls?: Set<string>,
): Promise<{
  url: string;
  source: "brave" | "generated" | "klipy" | "giphy";
  mediaType: "image" | "video";
  title?: string;
  attributionUrl?: string;
  attributionSource?: string;
  query?: string;
} | null> {
  const plan = segment.brollPlan;
  if (!plan) {
    return null;
  }
  if (plan.confidence < 0.45 || plan.visualType === "none") {
    return null;
  }

  const normalizedVisualType = normalizeVisualType(plan.visualType);
  const isReactionVisual = normalizedVisualType === "reaction_card";
  const preferSearchFirst = !isReactionVisual && shouldPreferSearchBroll(segment);

  if (!preferSearchFirst) {
    const reactionClip = await resolveReactionClipBroll(segment, usedBrollUrls);
    if (reactionClip) {
      return reactionClip;
    }
  }

  if (plan.searchQuery.trim() !== "" && !isReactionVisual) {
    try {
      const serpCandidates = await searchSerpApiImages(plan.searchQuery, 6);
      const braveCandidates = await searchBraveImages(plan.searchQuery, 6);
      const candidates: SearchImageCandidate[] = [
        ...serpCandidates,
        ...braveCandidates,
      ];
      const winner = await chooseBestImageCandidate(segment, candidates, usedBrollUrls);
      if (winner) {
        const downloaded = await fetchImage(winner.imageUrl);
        if (downloaded && !validateImageBytes(downloaded.bytes, downloaded.mimeType)) {
          console.warn(`[broll] Brave image failed magic-byte validation (${downloaded.mimeType}, ${downloaded.bytes.length}B), skipping.`);
        } else if (downloaded) {
          const url = await cacheImageBytes(
            winner.imageUrl,
            downloaded.bytes,
            downloaded.mimeType,
          );
          return {
            url,
            source: "brave",
            mediaType: "image",
            title: winner.title,
            attributionUrl: winner.pageUrl || undefined,
            attributionSource: winner.source || undefined,
            query: plan.searchQuery,
          };
        }
      }
    } catch (error) {
    console.warn(
      "[broll] Search fallback failed:",
      error instanceof Error ? error.message : String(error),
    );
  }
  }

  if (preferSearchFirst) {
    const reactionClip = await resolveReactionClipBroll(segment, usedBrollUrls);
    if (reactionClip) {
      return reactionClip;
    }
  }

  if (!canGenerateSyntheticBroll(segment, company)) {
    return null;
  }

  try {
    const syntheticPrompt = buildSyntheticBrollPrompt(segment);
    const safePrompt = [
      syntheticPrompt,
      "Use balanced colors: realistic office neutrals with tasteful blues, greens, yellows, or pink accents. Avoid psychedelic backgrounds, hallucination visuals, poison gas vibes, toxic smoke, giant emoji characters, huge smiley faces, doom, horror, hell, gore, demonic imagery, nightmare expressions, and red/orange dominant palettes. Do not include readable text, real logos, brand offer graphics, product UI, pricing tables, website screenshots, or fake app screens.",
    ].join(" ");
    const bytes = await generateImageWithOpenAI(safePrompt);
    if (!validateImageBytes(bytes, "image/png")) {
      console.warn(`[broll] DALL-E image failed validation (${bytes.length}B), skipping B-roll for this segment.`);
      return null;
    }
    const url = await cacheImageBytes(safePrompt, bytes, "image/png");
    return {
      url,
      source: "generated",
      mediaType: "image",
      query: plan.searchQuery || undefined,
      title: "Generated B-roll",
    };
  } catch (error) {
    console.warn(
      "[broll] Generated-image fallback failed:",
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}

function shouldPreferSearchBroll(segment: PlannedSegment): boolean {
  const text = `${segment.text} ${segment.brollPlan?.searchQuery ?? ""}`.toLowerCase();
  return /\b(github|repo|roadmap|certification|certificate|resume|site|website|platform|tool|app|dashboard|leetcode|system design|algorithm|code|terminal|salary|ranking|market|growth|percent|job board|linkedin|google|openai|anthropic|claude|gemini|startup|crunchbase|angel list)\b/.test(text) ||
    /\b\d+(\.\d+)?\s*(x|%|percent|million|billion|k)\b/.test(text);
}

export async function resolveBrollForSegment(params: {
  company: CompanyConfig;
  segment: PlannedSegment;
  words: Word[];
  durationSec: number;
  usedBrollUrls?: Set<string>;
}): Promise<RenderedBroll | null> {
  const { company, segment, words, durationSec, usedBrollUrls } = params;

  let resolved:
    | {
        url: string;
        source: "manual" | "brave" | "generated" | "klipy" | "giphy";
        mediaType: "image" | "gif" | "video";
        title?: string;
        attributionUrl?: string;
        attributionSource?: string;
        query?: string;
      }
    | null = null;

  if (segment.manualBroll) {
    try {
      resolved = await resolveManualBroll(segment.manualBroll);
    } catch (error) {
      console.warn(
        `[broll] Manual asset missing for line ${segment.lineNumber}:`,
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  if (!resolved) {
    const candidate = await resolveBrandBroll(segment, company);
    if (candidate && !usedBrollUrls?.has(candidate.url)) {
      resolved = { ...candidate, mediaType: "image" };
    }
  }

  if (!resolved && segment.brollPlan && explicitlyWantsProductScreenshot(segment, company)) {
    const screenshot = await resolveProductScreenshotBroll(company.id, usedBrollUrls);
    if (screenshot) {
      resolved = screenshot;
    }
  }

  if (!resolved && segment.brollPlan) {
    resolved = await resolveAutoBroll(company, segment, usedBrollUrls);
  }

  if (!resolved && segment.brollPlan) {
    resolved = resolveCardBroll(segment, company);
  }

  if (!resolved) {
    return null;
  }

  const unsafeReason = unsafeGeneratedOrSearchVisual(resolved, segment, company);
  if (unsafeReason) {
    console.warn(`[broll] ${unsafeReason}; skipping B-roll for line ${segment.lineNumber}.`);
    return null;
  }

  const window = resolveBrollWindow(
    words,
    durationSec,
    segment.brollPlan?.anchorPhrase ?? null,
    resolved.mediaType === "video" || resolved.mediaType === "gif",
  );

  return {
    url: resolved.url,
    start: window.start,
    end: window.end,
    source: resolved.source,
    mediaType: resolved.mediaType,
    query: resolved.query,
    title: resolved.title,
    anchorPhrase: segment.brollPlan?.anchorPhrase ?? null,
    attributionUrl: resolved.attributionUrl,
    attributionSource: resolved.attributionSource,
  };
}
