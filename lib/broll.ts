import "server-only";

import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { searchBraveImages, type BraveImageCandidate } from "./brave";
import { generateImageWithOpenAI, openaiStructuredOutput } from "./openai";
import { normalizeForMatch } from "./parseScript";
import type { PlannedSegment, RenderedBroll, Word } from "./types";

const ASSETS_DIR = path.join(process.cwd(), "public", "assets");
const GENERATED_BROLL_DIR = path.join(
  process.cwd(),
  "public",
  "generated",
  "broll",
);
const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";
const MAX_IMAGE_BYTES = 2_000_000;

type DownloadedImage = {
  bytes: Buffer;
  mimeType: string;
  dataUrl: string;
};

type VisionCandidate = BraveImageCandidate & {
  downloaded: DownloadedImage;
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

function mimeTypeToExtension(mimeType: string): string | null {
  switch (mimeType) {
    case "image/jpeg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/webp":
      return ".webp";
    default:
      return null;
  }
}

function inferMimeType(url: string, contentType: string | null): string | null {
  const normalized = (contentType ?? "").split(";")[0].trim().toLowerCase();
  if (normalized === "image/jpeg" || normalized === "image/jpg") {
    return "image/jpeg";
  }
  if (normalized === "image/png") {
    return "image/png";
  }
  if (normalized === "image/webp") {
    return "image/webp";
  }

  const lowerUrl = url.toLowerCase();
  if (lowerUrl.endsWith(".jpg") || lowerUrl.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  if (lowerUrl.endsWith(".png")) {
    return "image/png";
  }
  if (lowerUrl.endsWith(".webp")) {
    return "image/webp";
  }

  return null;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function fetchImage(url: string): Promise<DownloadedImage | null> {
  try {
    const response = await fetch(url, {
      headers: {
        Accept: "image/*,*/*;q=0.8",
        "User-Agent": DEFAULT_USER_AGENT,
      },
      redirect: "follow",
    });

    if (!response.ok) {
      return null;
    }

    const mimeType = inferMimeType(url, response.headers.get("content-type"));
    if (!mimeType) {
      return null;
    }

    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
      return null;
    }

    return {
      bytes,
      mimeType,
      dataUrl: `data:${mimeType};base64,${bytes.toString("base64")}`,
    };
  } catch {
    return null;
  }
}

async function cacheImageBytes(
  key: string,
  bytes: Buffer,
  mimeType: string,
): Promise<string> {
  await mkdir(GENERATED_BROLL_DIR, { recursive: true });
  const extension = mimeTypeToExtension(mimeType) ?? ".png";
  const fileName = `${hashValue(key)}${extension}`;
  const filePath = path.join(GENERATED_BROLL_DIR, fileName);

  if (!(await fileExists(filePath))) {
    await writeFile(filePath, bytes);
  }

  return `/generated/broll/${fileName}`;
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
): { start: number; end: number } {
  if (durationSec <= 1.1) {
    return { start: 0, end: durationSec };
  }

  const phraseBounds =
    anchorPhrase && words.length > 0
      ? findPhraseBounds(words, anchorPhrase)
      : null;

  if (phraseBounds) {
    const start = clamp(phraseBounds.start - 0.12, 0, durationSec);
    const uncappedEnd = Math.max(phraseBounds.end + 0.65, start + 0.9);
    const end = clamp(
      uncappedEnd,
      start + 0.4,
      Math.min(durationSec, start + 2.4),
    );
    return { start, end };
  }

  const defaultStart = clamp(durationSec * 0.18, 0, durationSec - 0.9);
  const defaultEnd = clamp(
    Math.max(defaultStart + 1.0, durationSec * 0.72),
    defaultStart + 0.4,
    durationSec,
  );
  return { start: defaultStart, end: defaultEnd };
}

async function chooseBestBraveCandidate(
  segment: PlannedSegment,
  candidates: BraveImageCandidate[],
): Promise<BraveImageCandidate | null> {
  const prepared: VisionCandidate[] = [];

  for (const candidate of candidates) {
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
): Promise<{ url: string; source: "manual" }> {
  const assetPath = path.join(ASSETS_DIR, fileName);
  await access(assetPath);
  return {
    url: `/assets/${fileName}`,
    source: "manual",
  };
}

async function resolveAutoBroll(
  segment: PlannedSegment,
): Promise<{
  url: string;
  source: "brave" | "generated";
  title?: string;
  attributionUrl?: string;
  attributionSource?: string;
  query?: string;
} | null> {
  const plan = segment.brollPlan;
  if (!plan) {
    return null;
  }

  if (plan.searchQuery.trim() !== "") {
    try {
      const candidates = await searchBraveImages(plan.searchQuery, 6);
      const winner = await chooseBestBraveCandidate(segment, candidates);
      if (winner) {
        const downloaded = await fetchImage(winner.imageUrl);
        if (downloaded) {
          const url = await cacheImageBytes(
            winner.imageUrl,
            downloaded.bytes,
            downloaded.mimeType,
          );
          return {
            url,
            source: "brave",
            title: winner.title,
            attributionUrl: winner.pageUrl || undefined,
            attributionSource: winner.source || undefined,
            query: plan.searchQuery,
          };
        }
      }
    } catch (error) {
      console.warn(
        "[broll] Brave search failed:",
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  if (plan.generationPrompt.trim() === "") {
    return null;
  }

  try {
    const bytes = await generateImageWithOpenAI(plan.generationPrompt);
    const url = await cacheImageBytes(plan.generationPrompt, bytes, "image/png");
    return {
      url,
      source: "generated",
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

export async function resolveBrollForSegment(params: {
  segment: PlannedSegment;
  words: Word[];
  durationSec: number;
}): Promise<RenderedBroll | null> {
  const { segment, words, durationSec } = params;

  let resolved:
    | {
        url: string;
        source: "manual" | "brave" | "generated";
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

  if (!resolved && segment.brollPlan) {
    resolved = await resolveAutoBroll(segment);
  }

  if (!resolved) {
    return null;
  }

  const window = resolveBrollWindow(
    words,
    durationSec,
    segment.brollPlan?.anchorPhrase ?? null,
  );

  return {
    url: resolved.url,
    start: window.start,
    end: window.end,
    source: resolved.source,
    query: resolved.query,
    title: resolved.title,
    anchorPhrase: segment.brollPlan?.anchorPhrase ?? null,
    attributionUrl: resolved.attributionUrl,
    attributionSource: resolved.attributionSource,
  };
}
