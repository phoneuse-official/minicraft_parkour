import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const APIFY_BASE_URL = "https://api.apify.com/v2";
const ACTOR_ID = "3C7L8IMQOkq3isV2Y";
const WAIT_FOR_FINISH_SEC = 180;

type InputItem = {
  instagramUrl: string;
  wordLevelTimestamps: boolean;
  fastProcessing: boolean;
  channelUsername: string;
  reelCount: number;
  onlyPostsNewerThan: string;
};

type InputPayload = {
  items: InputItem[];
};

type ActorRunResponse = {
  data?: {
    id?: string;
    defaultDatasetId?: string;
    status?: string;
    statusMessage?: string;
  };
};

type ExtractedReference = {
  id: string;
  url: string;
  account: string | null;
  durationSec: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  transcript: string[];
  hook: string[];
  pattern: string | null;
  whyItWorks: string[];
  adaptableToLevelsFyi: boolean;
  raw: unknown;
};

const DEFAULT_INPUT = path.join(
  process.cwd(),
  "docs",
  "references",
  "instagram-apify-input.json",
);

const DEFAULT_OUTPUT = path.join(
  process.cwd(),
  "docs",
  "references",
  "instagram-viral-video-references.json",
);

function getToken(): string {
  const token = process.env.APIFY_API_TOKEN;
  if (!token) {
    throw new Error("Missing APIFY_API_TOKEN in environment.");
  }
  return token;
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/[^0-9.-]+/g, "");
    if (!cleaned) {
      return null;
    }
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function makeId(index: number): string {
  return `ig-ref-${String(index + 1).padStart(3, "0")}`;
}

function splitTranscript(text: string | null): string[] {
  if (!text) {
    return [];
  }

  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function normalizeItem(item: Record<string, unknown>, index: number, url: string): ExtractedReference {
  const transcriptText =
    asString(item.transcript) ??
    asString(item.caption) ??
    asString(item.text) ??
    asString(item.description) ??
    "";

  const transcript = splitTranscript(transcriptText);

  return {
    id: makeId(index),
    url,
    account:
      asString(item.ownerUsername) ??
      asString(item.username) ??
      asString(item.owner) ??
      null,
    durationSec:
      asNumber(item.durationSec) ??
      asNumber(item.videoDuration) ??
      asNumber(item.duration) ??
      null,
    views: asNumber(item.views) ?? asNumber(item.playCount) ?? null,
    likes: asNumber(item.likes) ?? asNumber(item.likeCount) ?? null,
    comments: asNumber(item.comments) ?? asNumber(item.commentCount) ?? null,
    shares: asNumber(item.shares) ?? asNumber(item.shareCount) ?? null,
    transcript,
    hook: transcript.slice(0, 2),
    pattern: null,
    whyItWorks: [],
    adaptableToLevelsFyi: false,
    raw: item,
  };
}

async function runActor(item: InputItem): Promise<string> {
  const token = getToken();
  const response = await fetch(
    `${APIFY_BASE_URL}/acts/${ACTOR_ID}/runs?token=${token}&waitForFinish=${WAIT_FOR_FINISH_SEC}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(item),
    },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Apify actor run failed (${response.status}): ${body}`);
  }

  const payload = (await response.json()) as ActorRunResponse;
  const datasetId = payload.data?.defaultDatasetId;
  const status = payload.data?.status;

  if (!datasetId) {
    throw new Error("Apify actor run returned no dataset id.");
  }

  if (status && ["FAILED", "ABORTED", "TIMED-OUT"].includes(status)) {
    throw new Error(payload.data?.statusMessage || `Actor failed with status ${status}`);
  }

  return datasetId;
}

async function fetchDatasetItems(datasetId: string): Promise<Record<string, unknown>[]> {
  const token = getToken();
  const response = await fetch(
    `${APIFY_BASE_URL}/datasets/${datasetId}/items?token=${token}`,
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Apify dataset fetch failed (${response.status}): ${body}`);
  }

  const payload = (await response.json()) as unknown;
  if (!Array.isArray(payload)) {
    throw new Error("Dataset response was not an array.");
  }

  return payload as Record<string, unknown>[];
}

async function main() {
  const [inputArg, outputArg] = process.argv.slice(2);
  const inputPath = inputArg ? path.resolve(inputArg) : DEFAULT_INPUT;
  const outputPath = outputArg ? path.resolve(outputArg) : DEFAULT_OUTPUT;

  const rawInput = await readFile(inputPath, "utf8");
  const payload = JSON.parse(rawInput) as InputPayload;
  const items = Array.isArray(payload.items) ? payload.items : [];

  const references: ExtractedReference[] = [];

  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    console.log(`Processing ${index + 1}/${items.length}: ${item.instagramUrl}`);

    try {
      const datasetId = await runActor(item);
      const datasetItems = await fetchDatasetItems(datasetId);
      const first = datasetItems[0] ?? {};
      references.push(normalizeItem(first, index, item.instagramUrl));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      references.push({
        id: makeId(index),
        url: item.instagramUrl,
        account: null,
        durationSec: null,
        views: null,
        likes: null,
        comments: null,
        shares: null,
        transcript: [],
        hook: [],
        pattern: null,
        whyItWorks: [`Extraction failed: ${message}`],
        adaptableToLevelsFyi: false,
        raw: { error: message },
      });
    }
  }

  await writeFile(outputPath, JSON.stringify(references, null, 2));
  console.log(`Saved ${references.length} references to ${path.relative(process.cwd(), outputPath)}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
