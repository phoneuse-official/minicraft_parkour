import "server-only";

import type { LinkedinMediaItem, LinkedinPost } from "./types";

const APIFY_ACTOR_ID = "Wpp1BZ6yGWjySadk3";
const APIFY_BASE_URL = "https://api.apify.com/v2";
const APIFY_RUN_TIMEOUT_SEC = 180;

type ApifyRunStatus = "READY" | "RUNNING" | "SUCCEEDED" | "FAILED" | "TIMED-OUT" | "ABORTED";

type ApifyRunResponse = {
  data?: {
    id?: string;
    defaultDatasetId?: string;
    status?: ApifyRunStatus;
    statusMessage?: string;
  };
};

type ApifyDatasetItem = Record<string, unknown>;

function getApifyToken(): string {
  const token = process.env.APIFY_API_TOKEN;
  if (!token) {
    throw new Error("Missing APIFY_API_TOKEN environment variable.");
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
    const normalized = value.replace(/[^0-9.-]+/g, "");
    if (normalized) {
      const parsed = Number(normalized);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return null;
}

function pickFirstString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = asString(record[key]);
    if (value) {
      return value;
    }
  }
  return null;
}

function normalizeMedia(raw: unknown): LinkedinMediaItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw
    .map((item) => {
      if (!item || typeof item !== "object") {
        return null;
      }
      const record = item as Record<string, unknown>;
      return {
        type: pickFirstString(record, ["type", "mediaType", "kind"]) ?? "unknown",
        url: pickFirstString(record, ["url", "src", "mediaUrl"]),
        thumbnailUrl: pickFirstString(record, ["thumbnailUrl", "thumbnail", "previewUrl"]),
      } satisfies LinkedinMediaItem;
    })
    .filter((item): item is LinkedinMediaItem => item !== null);
}

function normalizePost(sourceUrl: string, item: ApifyDatasetItem): LinkedinPost {
  const postText =
    pickFirstString(item, ["text", "postText", "content", "description"]) ?? "";

  if (!postText) {
    throw new Error("Apify returned a result without post text.");
  }

  return {
    sourceUrl,
    canonicalUrl: pickFirstString(item, ["url", "postUrl", "linkedinUrl"]),
    authorName: pickFirstString(item, ["authorName", "author", "fullName"]),
    authorHeadline: pickFirstString(item, ["authorHeadline", "headline", "authorTitle"]),
    companyName: pickFirstString(item, ["companyName", "company", "organizationName"]),
    postText,
    postDate: pickFirstString(item, ["postDate", "date", "timestamp"]),
    reactionCount: asNumber(item.reactionCount ?? item.likes ?? item.likeCount),
    commentCount: asNumber(item.commentCount ?? item.comments),
    shareCount: asNumber(item.shareCount ?? item.reposts),
    media: normalizeMedia(item.media ?? item.images ?? item.attachments),
    raw: item,
  };
}

function normalizeLinkedinUrl(input: string): string {
  const parsed = new URL(input.trim());
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString().replace(/\/$/, "");
}

function isLikelyLinkedinPostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return /\/posts?\//.test(parsed.pathname) || /\/activity-/.test(parsed.pathname);
  } catch {
    return false;
  }
}

async function runActor(sourceUrl: string): Promise<{ datasetId: string; runId: string }> {
  const token = getApifyToken();
  const response = await fetch(
    `${APIFY_BASE_URL}/acts/${APIFY_ACTOR_ID}/runs?token=${token}&waitForFinish=${APIFY_RUN_TIMEOUT_SEC}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        urls: [sourceUrl],
        limitPerSource: 1,
        deepScrape: true,
        rawData: false,
      }),
    },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Apify actor run failed (${response.status}): ${body}`);
  }

  const payload = (await response.json()) as ApifyRunResponse;
  const runId = payload.data?.id;
  const datasetId = payload.data?.defaultDatasetId;
  const status = payload.data?.status;

  if (!runId || !datasetId) {
    throw new Error("Apify actor run did not return a dataset id.");
  }

  if (status === "FAILED" || status === "ABORTED" || status === "TIMED-OUT") {
    throw new Error(
      payload.data?.statusMessage || `Apify actor did not succeed. Status: ${status}`,
    );
  }

  return { datasetId, runId };
}

async function waitForRunCompletion(runId: string): Promise<void> {
  const token = getApifyToken();
  const deadline = Date.now() + APIFY_RUN_TIMEOUT_SEC * 1000;

  while (Date.now() < deadline) {
    const response = await fetch(`${APIFY_BASE_URL}/actor-runs/${runId}?token=${token}`);

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Apify run status fetch failed (${response.status}): ${body}`);
    }

    const payload = (await response.json()) as ApifyRunResponse;
    const status = payload.data?.status;

    if (status === "SUCCEEDED") {
      return;
    }

    if (status === "FAILED" || status === "ABORTED" || status === "TIMED-OUT") {
      throw new Error(
        payload.data?.statusMessage || `Apify actor did not succeed. Status: ${status}`,
      );
    }

    await new Promise((resolve) => setTimeout(resolve, 2500));
  }

  throw new Error("Timed out waiting for Apify to finish scraping this LinkedIn post.");
}

async function loadDatasetItems(datasetId: string): Promise<ApifyDatasetItem[]> {
  const token = getApifyToken();
  const response = await fetch(
    `${APIFY_BASE_URL}/datasets/${datasetId}/items?token=${token}`,
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Apify dataset fetch failed (${response.status}): ${body}`);
  }

  const payload = (await response.json()) as unknown;
  if (!Array.isArray(payload)) {
    throw new Error("Apify dataset response was not an array.");
  }

  return payload as ApifyDatasetItem[];
}

export function isLinkedinUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname.includes("linkedin.com");
  } catch {
    return false;
  }
}

export async function extractLinkedinPost(sourceUrl: string): Promise<LinkedinPost> {
  if (!isLinkedinUrl(sourceUrl)) {
    throw new Error("Please provide a valid LinkedIn URL.");
  }

  const normalizedUrl = normalizeLinkedinUrl(sourceUrl);
  if (!isLikelyLinkedinPostUrl(normalizedUrl)) {
    throw new Error(
      "Please paste a LinkedIn post URL, not a profile, company page, or search results page.",
    );
  }

  const urlCandidates = Array.from(new Set([normalizedUrl]));
  let lastError: Error | null = null;

  for (const candidate of urlCandidates) {
    try {
      const { datasetId, runId } = await runActor(candidate);
      await waitForRunCompletion(runId);
      const items = await loadDatasetItems(datasetId);
      if (items.length === 0) {
        throw new Error("Apify returned no results.");
      }

      return normalizePost(candidate, items[0]);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }

  throw new Error(
    `${lastError?.message ?? "Apify returned no results for this LinkedIn post."} Try removing tracking params, using the direct post URL, or paste the post text manually.`,
  );
}
