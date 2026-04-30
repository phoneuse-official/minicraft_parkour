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
import type { PlannedSegment, RenderedBroll, Word } from "./types";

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

function hashValue(input: string): string {
  return createHash("sha1").update(input).digest("hex");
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
    "The image will appear briefly in the top half of a vertical video.",
    "Accept screenshots only when the line is about apps, phones, websites, dashboards, messages, or charts.",
    "Reject blurry, low-quality, heavily watermarked, collaged, or unrelated images.",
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
      winnerAnalysis.relevanceScore < 60 ||
      winnerAnalysis.visualQualityScore < 45 ||
      winnerAnalysis.watermarkRiskScore > 55
    ) {
      return null;
    }

    return winner;
  } catch (error) {
    console.warn(
      "[broll] OpenAI verification failed, skipping Brave verification:",
      error instanceof Error ? error.message : String(error),
    );
    return prepared[0] ?? null;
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

  const preferSearchFirst = shouldPreferSearchBroll(segment);

  if (!preferSearchFirst) {
    const reactionClip = await resolveReactionClipBroll(segment, usedBrollUrls);
    if (reactionClip) {
      return reactionClip;
    }
  }

  if (plan.searchQuery.trim() !== "") {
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

  if (plan.generationPrompt.trim() === "") {
    return null;
  }

  try {
    const bytes = await generateImageWithOpenAI(plan.generationPrompt);
    if (!validateImageBytes(bytes, "image/png")) {
      console.warn(`[broll] DALL-E image failed validation (${bytes.length}B), skipping B-roll for this segment.`);
      return null;
    }
    const url = await cacheImageBytes(plan.generationPrompt, bytes, "image/png");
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

  if (!resolved) {
    const screenshot = await resolveProductScreenshotBroll(company.id, usedBrollUrls);
    if (screenshot) {
      resolved = screenshot;
    }
  }

  if (!resolved && segment.brollPlan) {
    resolved = await resolveAutoBroll(segment, usedBrollUrls);
  }

  if (!resolved) {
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
