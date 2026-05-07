import {
  activeBacklogCount,
  appendProductionEvent,
  claimTask,
  completeTask,
  enqueueTask,
  failTask,
  getProductionJob,
  heartbeatTask,
  markVideoProduced,
  recoverStalledRunningJobs,
  skipTask,
  type ProductionStage,
  type ProductionTask,
} from "@/lib/productionQueue";

type CompanyId = "interviewcoder" | "cluely" | "luel";

type QueueEntryDto = {
  candidate: {
    id: string;
    platform: "linkedin" | "x" | "reddit" | "github" | "web";
    nativeId: string;
    url: string;
    authorHandle: string | null;
    authorDisplayName: string | null;
    postedAt: string | null;
    title: string | null;
    text: string;
    metrics: {
      likes: number | null;
      comments: number | null;
      shares: number | null;
      reposts: number | null;
      upvotes: number | null;
      upvoteRatio: number | null;
      views: number | null;
    };
  };
  scores: {
    compositeScore: Record<CompanyId, number>;
    materialGrade?: "A" | "B" | "C" | "D";
    placementTier?: "A" | "B" | "C" | "D";
    brandSafety?: "safe" | "review" | "blocked";
    brandSafetyReason?: string;
  };
};

type ViralRewriteResponse =
  | {
      kind: "accepted";
      recommendedVariantId: string;
      variants: Array<{
        id: string;
        script: string;
        title: string;
        caption?: string;
        dmTemplate?: string;
        keyword?: string;
        readyToRender?: boolean;
        rejectReason?: string;
        scriptQualityReport?: {
          score: number;
          readyToRender: boolean;
          issues: string[];
          viralPotentialScore?: number;
          viralCandidate?: boolean;
        };
        viralPotentialScore?: number;
        viralCandidate?: boolean;
      }>;
      sourceQuality?: {
        verificationLevel?: "verified" | "weakVerified" | "rejected";
      };
    }
  | {
      kind: "rejected";
      reason: string;
      bridgePlan?: { judgeReasoning?: string };
      sourceQuality?: {
        grade: "A" | "B" | "C" | "REJECT";
        issues: string[];
      };
    };

type ViralVariant = Extract<ViralRewriteResponse, { kind: "accepted" }>["variants"][number];

type GeneratePayload = {
  qualityReport?: {
    visualBeats?: {
      planned: number;
      resolved: number;
      fallbackCards: number;
      meaningfulVisualBeats?: number;
      genericCardCount?: number;
      brollQualityScore?: number;
      maxVisualGapSeconds?: number;
      brollStyleWarnings?: string[];
    };
    captionCoverage?: {
      coveragePercent: number;
      gapFrames: number;
      emptyCaptionSegments: number;
    };
    creativeDiversity?: {
      profileSlot: number;
      creativeFingerprint?: string;
      creativeDiversityScore?: number;
      duplicateRisk?: {
        level: "low" | "medium" | "high";
        reasons: string[];
      };
      backgroundId?: string | null;
      layout?: string;
      characterPreset?: string;
      brollStyle?: string;
    };
  };
  visualStyle?: {
    profileSlot: number;
    backgroundId?: string | null;
    creativeFingerprint?: string;
    creativeDiversityScore?: number;
    duplicateRisk?: {
      level: "low" | "medium" | "high";
      reasons: string[];
    };
    captionPreset?: string;
    characterPreset?: string;
    brollStyle?: string;
  };
};

type RenderDonePayload = {
  fps?: number | null;
  warnings?: Array<{ code: string; message: string }>;
  postTextUrl?: string;
  videoFilename?: string;
  keyword?: string;
};

type WorkerPayloads = {
  source: { round?: number; resetQueue?: boolean };
  script: { entry: QueueEntryDto };
  prepare: {
    entry: QueueEntryDto;
    variant: ViralVariant;
    variantId: string;
    enableBroll?: boolean;
    retriedNoBroll?: boolean;
  };
  render: {
    entry: QueueEntryDto;
    variant: ViralVariant;
    variantId: string;
    generatePayload: GeneratePayload;
    retriedNoBroll?: boolean;
  };
  upload: {
    entry: QueueEntryDto;
    variant: ViralVariant;
    variantId: string;
    generatePayload: GeneratePayload;
    renderPayload: RenderDonePayload;
  };
};

const BASE_URL =
  process.env.PRODUCTION_WORKER_BASE_URL ?? process.env.AUTO_PRODUCE_BASE_URL ?? "http://localhost:3000";
const WORKER_ID = `worker-${process.pid}-${Math.random().toString(36).slice(2, 7)}`;
const POLL_MS = Number(process.env.PRODUCTION_WORKER_POLL_MS ?? 1200);
const SOURCE_LOW_WATER = Number(process.env.PRODUCTION_SOURCE_LOW_WATER ?? 24);
const SOURCE_REFILL_MS = Number(process.env.PRODUCTION_SOURCE_REFILL_MS ?? 120000);
const CONCURRENCY: Record<ProductionStage, number> = {
  source: Number(process.env.PRODUCTION_SOURCE_WORKERS ?? 1),
  script: Number(process.env.PRODUCTION_SCRIPT_WORKERS ?? 3),
  prepare: Number(process.env.PRODUCTION_PREPARE_WORKERS ?? 2),
  render: Number(process.env.PRODUCTION_RENDER_WORKERS ?? 1),
  upload: Number(process.env.PRODUCTION_UPLOAD_WORKERS ?? 2),
};

function isTransientFetchFailure(message: string): boolean {
  return /\b(fetch failed|econnreset|econnrefused|socket|network)\b/i.test(message);
}

let stopping = false;

process.on("SIGINT", () => {
  stopping = true;
});
process.on("SIGTERM", () => {
  stopping = true;
});

function joinUrl(path: string): string {
  return new URL(path, BASE_URL).toString();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function jsonFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(joinUrl(path), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) as T & { error?: string } : {} as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error ?? `HTTP ${response.status}`);
  }
  return data;
}

async function readSseUntilDone<T>(
  path: string,
  body: unknown,
  onProgress?: (progress: { progress?: number; stage?: string }) => void,
): Promise<T> {
  const response = await fetch(joinUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => "");
    let error = `HTTP ${response.status}`;
    try {
      error = (JSON.parse(text) as { error?: string }).error ?? error;
    } catch {
      if (text) error = text;
    }
    throw new Error(error);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      throw new Error("SSE stream ended before done.");
    }
    buffer += decoder.decode(value, { stream: true });
    let eolIndex: number;
    while ((eolIndex = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, eolIndex);
      buffer = buffer.slice(eolIndex + 2);
      let event = "message";
      let dataLine = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event: ")) event = line.slice(7).trim();
        else if (line.startsWith("data: ")) dataLine += line.slice(6);
      }
      if (!dataLine) continue;
      const payload = JSON.parse(dataLine) as T & { message?: string; progress?: number; stage?: string };
      if (event === "progress") {
        onProgress?.(payload);
      }
      if (event === "done") {
        return payload;
      }
      if (event === "error") {
        throw new Error(payload.message ?? "SSE route failed.");
      }
    }
  }
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "item";
}

function autoVariantId(entry: QueueEntryDto, sourceVariantId: string): string {
  return `auto-${slug(entry.candidate.nativeId)}-${slug(sourceVariantId)}-1`;
}

function candidateToPost(entry: QueueEntryDto) {
  return {
    sourcePlatform: entry.candidate.platform,
    sourceUrl: entry.candidate.url,
    canonicalUrl: entry.candidate.url,
    authorName: entry.candidate.authorDisplayName ?? entry.candidate.authorHandle,
    authorHeadline: null,
    companyName: null,
    postText: [entry.candidate.title, entry.candidate.text].filter(Boolean).join("\n\n"),
    postDate: entry.candidate.postedAt,
    reactionCount: entry.candidate.metrics.likes ?? entry.candidate.metrics.upvotes ?? null,
    commentCount: entry.candidate.metrics.comments,
    shareCount: entry.candidate.metrics.shares ?? entry.candidate.metrics.reposts,
    media: [],
    raw: { candidateId: entry.candidate.id, productionWorker: true },
  };
}

function pickBestVariant(rewrite: Extract<ViralRewriteResponse, { kind: "accepted" }>): ViralVariant | null {
  const ready = rewrite.variants.filter(
    (variant) => variant.readyToRender === true && variant.scriptQualityReport?.readyToRender === true,
  );
  if (ready.length === 0) return null;
  return [...ready].sort(
    (left, right) =>
      Number(right.viralCandidate === true) - Number(left.viralCandidate === true) ||
      (right.viralPotentialScore ?? right.scriptQualityReport?.viralPotentialScore ?? 0) -
        (left.viralPotentialScore ?? left.scriptQualityReport?.viralPotentialScore ?? 0) ||
      (right.scriptQualityReport?.score ?? 0) - (left.scriptQualityReport?.score ?? 0),
  )[0];
}

function classifyRenderFailure(message: string): {
  recoverable: boolean;
  reason: string;
} {
  const normalized = message.toLowerCase();
  if (/no props found|enoent: no such file or directory.*props/i.test(message)) {
    return { recoverable: true, reason: "props-missing" };
  }
  if (
    /enoent: no such file or directory/i.test(message) ||
    normalized.includes("failed to fetch") ||
    normalized.includes("could not load") ||
    normalized.includes("media loading failed") ||
    normalized.includes("timeout") ||
    normalized.includes("background")
  ) {
    return { recoverable: true, reason: "asset-or-background" };
  }
  return { recoverable: false, reason: "unrecoverable-render" };
}

function qualityNotes(generatePayload: GeneratePayload, renderPayload: RenderDonePayload, variant: ViralVariant): string[] {
  const visualBeats = generatePayload.qualityReport?.visualBeats;
  const captionCoverage = generatePayload.qualityReport?.captionCoverage;
  const duplicateRisk = generatePayload.visualStyle?.duplicateRisk ?? generatePayload.qualityReport?.creativeDiversity?.duplicateRisk;
  return [
    visualBeats && (visualBeats.meaningfulVisualBeats ?? visualBeats.resolved) < 3
      ? `Quality meaningful visual warning: ${visualBeats.meaningfulVisualBeats ?? visualBeats.resolved}/3 meaningful`
      : "",
    visualBeats && (visualBeats.genericCardCount ?? 0) > 0
      ? `Generic B-roll card warning: ${visualBeats.genericCardCount} weak cards`
      : "",
    visualBeats && (visualBeats.brollQualityScore ?? 100) < 65
      ? `B-roll quality warning: score ${visualBeats.brollQualityScore}`
      : "",
    visualBeats && typeof visualBeats.maxVisualGapSeconds === "number" && visualBeats.maxVisualGapSeconds > 15
      ? `B-roll distribution warning: ${Math.round(visualBeats.maxVisualGapSeconds)}s max visual gap`
      : "",
    visualBeats?.brollStyleWarnings?.length
      ? `B-roll style warning: ${visualBeats.brollStyleWarnings.slice(0, 2).join(" ")}`
      : "",
    captionCoverage && (captionCoverage.coveragePercent < 99 || captionCoverage.emptyCaptionSegments > 0)
      ? `Caption coverage warning: ${captionCoverage.coveragePercent}% coverage, ${captionCoverage.gapFrames} gap frames`
      : "",
    duplicateRisk?.level === "high"
      ? `Creative duplicate risk: ${duplicateRisk.reasons.slice(0, 2).join("; ")}`
      : "",
    (renderPayload.warnings?.length ?? 0) > 0
      ? renderPayload.warnings?.map((warning) => warning.message).join(" ")
      : "",
    variant.viralCandidate !== true
      ? `Viral candidate gate: score ${variant.viralPotentialScore ?? variant.scriptQualityReport?.viralPotentialScore ?? "unknown"}`
      : "",
  ].filter(Boolean) as string[];
}

async function handleSource(task: ProductionTask<WorkerPayloads["source"]>): Promise<void> {
  const job = getProductionJob(task.jobId);
  if (!job || job.status !== "running") {
    completeTask(task.id);
    return;
  }
  if (activeBacklogCount(task.jobId) > SOURCE_LOW_WATER) {
    enqueueTask({
      jobId: task.jobId,
      stage: "source",
      payload: { round: (task.payload.round ?? 1) + 1, resetQueue: false },
      uniqueKey: `${task.jobId}:source:${(task.payload.round ?? 1) + 1}`,
      runAfter: new Date(Date.now() + SOURCE_REFILL_MS).toISOString(),
      maxAttempts: 50,
    });
    completeTask(task.id, { skippedScan: "backlog above low water" });
    return;
  }

  appendProductionEvent(task.jobId, {
    stage: "source",
    message: task.payload.resetQueue
      ? "Source worker scanning fresh candidates"
      : "Source worker refilling candidate pool",
  });
  await jsonFetch("/api/discovery/scan", {
    method: "POST",
    body: JSON.stringify({ resetQueue: task.payload.resetQueue === true }),
  });
  const queue = await jsonFetch<{ entries: QueueEntryDto[] }>(
    `/api/discovery/queue?company=${job.companyId}&status=new&limit=150`,
  );
  let enqueued = 0;
  for (const entry of queue.entries.slice(0, 100)) {
    if (enqueueTask({
      jobId: task.jobId,
      stage: "script",
      payload: { entry },
      uniqueKey: `${task.jobId}:script:${entry.candidate.id}`,
      maxAttempts: 2,
    })) {
      enqueued += 1;
    }
  }
  appendProductionEvent(task.jobId, {
    stage: "source",
    message: `Source worker enqueued ${enqueued} script candidates.`,
  });
  enqueueTask({
    jobId: task.jobId,
    stage: "source",
    payload: { round: (task.payload.round ?? 1) + 1, resetQueue: false },
    uniqueKey: `${task.jobId}:source:${(task.payload.round ?? 1) + 1}`,
    runAfter: new Date(Date.now() + SOURCE_REFILL_MS).toISOString(),
    maxAttempts: 50,
  });
  completeTask(task.id, { enqueued });
}

async function handleScript(task: ProductionTask<WorkerPayloads["script"]>): Promise<void> {
  const job = getProductionJob(task.jobId);
  const entry = task.payload.entry;
  if (!job || job.status !== "running") {
    completeTask(task.id);
    return;
  }
  appendProductionEvent(task.jobId, {
    stage: "script",
    candidateId: entry.candidate.id,
    title: entry.candidate.title,
    message: `Generating script: ${entry.candidate.title ?? entry.candidate.id}`,
  });
  const rewrite = await jsonFetch<ViralRewriteResponse>("/api/social/transform", {
    method: "POST",
    body: JSON.stringify({
      companyId: job.companyId,
      post: candidateToPost(entry),
      candidateId: entry.candidate.id,
      source: "discovery",
      mode: "full",
      intensity: "aggressive",
      allowWeakBridge: false,
    }),
  });
  if (rewrite.kind === "rejected") {
    const reason =
      rewrite.sourceQuality?.issues?.length
        ? `Source quality ${rewrite.sourceQuality.grade}: ${rewrite.sourceQuality.issues.join("; ")}`
        : rewrite.bridgePlan?.judgeReasoning || rewrite.reason;
    appendProductionEvent(task.jobId, {
      stage: "skip",
      candidateId: entry.candidate.id,
      title: entry.candidate.title,
      message: reason,
    });
    skipTask(task.id, reason);
    return;
  }
  const variant = pickBestVariant(rewrite);
  if (!variant) {
    const reason = "No ready-to-render script passed quality gate.";
    appendProductionEvent(task.jobId, {
      stage: "skip",
      candidateId: entry.candidate.id,
      title: entry.candidate.title,
      message: reason,
    });
    skipTask(task.id, reason);
    return;
  }
  const variantId = autoVariantId(entry, variant.id);
  enqueueTask({
    jobId: task.jobId,
    stage: "prepare",
    payload: { entry, variant, variantId, enableBroll: true },
    uniqueKey: `${task.jobId}:prepare:${variantId}`,
    maxAttempts: 8,
  });
  completeTask(task.id, { variantId, variant });
}

async function handlePrepare(task: ProductionTask<WorkerPayloads["prepare"]>): Promise<void> {
  const { entry, variant, variantId } = task.payload;
  const job = getProductionJob(task.jobId);
  if (!job || job.status !== "running") {
    completeTask(task.id);
    return;
  }
  appendProductionEvent(task.jobId, {
    stage: "prepare",
    candidateId: entry.candidate.id,
    title: entry.candidate.title,
    message: `${task.payload.enableBroll === false ? "Preparing no-B-roll props" : "Preparing TTS/B-roll/props"}: ${variantId}`,
  });
  const heartbeat = setInterval(() => heartbeatTask(task.id, WORKER_ID), 60_000);
  try {
    const generatePayload = await readSseUntilDone<GeneratePayload>("/api/generate", {
      companyId: job.companyId,
      script: variant.script,
      sourceUrl: entry.candidate.url,
      postText: [entry.candidate.title, entry.candidate.text].filter(Boolean).join("\n\n"),
      variantId,
      enableBroll: task.payload.enableBroll !== false,
      sourcePlatform: entry.candidate.platform,
      creativeMode: "diverse",
    });
    enqueueTask({
      jobId: task.jobId,
      stage: "render",
      payload: {
        entry,
        variant,
        variantId,
        generatePayload,
        retriedNoBroll: task.payload.retriedNoBroll === true,
      },
      uniqueKey: `${task.jobId}:render:${variantId}:${task.payload.retriedNoBroll ? "nobroll" : "main"}`,
      maxAttempts: 12,
    });
    completeTask(task.id, { variantId });
  } finally {
    clearInterval(heartbeat);
  }
}

async function handleRender(task: ProductionTask<WorkerPayloads["render"]>): Promise<void> {
  const { entry, variant, variantId, generatePayload } = task.payload;
  const job = getProductionJob(task.jobId);
  if (!job || job.status !== "running") {
    completeTask(task.id);
    return;
  }
  appendProductionEvent(task.jobId, {
    stage: "render",
    candidateId: entry.candidate.id,
    title: entry.candidate.title,
    message: `Rendering ${variantId}`,
  });
  const heartbeat = setInterval(() => heartbeatTask(task.id, WORKER_ID), 60_000);
  try {
    const renderPayload = await readSseUntilDone<RenderDonePayload>(
      "/api/render",
      {
        companyId: job.companyId,
        variantId,
        quality: job.renderQuality ?? "draft",
        title: variant.title,
        keyword: variant.keyword,
        script: variant.script,
        caption: variant.caption,
        dmTemplate: variant.dmTemplate,
        sourceUrl: entry.candidate.url,
      },
      (progress) => {
        if (typeof progress.progress === "number" && progress.progress > 0) {
          appendProductionEvent(task.jobId, {
            stage: "render",
            candidateId: entry.candidate.id,
            title: entry.candidate.title,
            progress: progress.progress,
            message: `Render ${variantId}: ${Math.round(progress.progress * 100)}%`,
          });
        }
      },
    );
    enqueueTask({
      jobId: task.jobId,
      stage: "upload",
      payload: { entry, variant, variantId, generatePayload, renderPayload },
      uniqueKey: `${task.jobId}:upload:${variantId}`,
      maxAttempts: 2,
    });
    completeTask(task.id, { variantId, renderPayload });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const classification = classifyRenderFailure(message);
    if (isTransientFetchFailure(message)) {
      throw error;
    }
    if (classification.recoverable && !task.payload.retriedNoBroll) {
      appendProductionEvent(task.jobId, {
        stage: "retrying",
        candidateId: entry.candidate.id,
        title: entry.candidate.title,
        message: `${variantId} render failed with ${classification.reason}. Re-preparing without B-roll.`,
      });
      enqueueTask({
        jobId: task.jobId,
        stage: "prepare",
        payload: {
          entry,
          variant,
          variantId: `${variantId}-retry`,
          enableBroll: false,
          retriedNoBroll: true,
        },
        uniqueKey: `${task.jobId}:prepare:${variantId}:retry`,
        maxAttempts: 3,
      });
      completeTask(task.id, { retryQueued: true, reason: classification.reason });
      return;
    }
    throw error;
  } finally {
    clearInterval(heartbeat);
  }
}

async function patchRenderedDecision(params: {
  jobId: string;
  job: NonNullable<ReturnType<typeof getProductionJob>>;
  entry: QueueEntryDto;
  variant: ViralVariant;
  variantId: string;
  generatePayload: GeneratePayload;
  renderPayload: RenderDonePayload;
  readyToPost: boolean;
  publishScore: number;
  publishNotes: string[];
  driveMetadata?: Record<string, unknown>;
  publishingQueuedStatus: "not_applicable" | "requested" | "failed";
}) {
  await jsonFetch("/api/discovery/decision", {
    method: "PATCH",
    body: JSON.stringify({
      candidateId: params.entry.candidate.id,
      companyId: params.job.companyId,
      decision: "rendered",
      renderedVariantId: params.variantId,
      renderedTitle: params.variant.title,
      renderedCaption: params.variant.caption,
      renderedDmTemplate: params.variant.dmTemplate,
      publishScore: params.publishScore,
      readyToPost: params.readyToPost,
      publishNotes: params.publishNotes,
      renderFps: params.renderPayload.fps ?? null,
      renderWarnings: params.renderPayload.warnings ?? [],
      keyword: params.variant.keyword,
      scriptScore: params.variant.scriptQualityReport?.score,
      scriptIssues: params.variant.scriptQualityReport?.issues,
      viralPotentialScore: params.variant.viralPotentialScore ?? params.variant.scriptQualityReport?.viralPotentialScore,
      viralCandidate: params.variant.viralCandidate,
      visualBeats: params.generatePayload.qualityReport?.visualBeats,
      captionCoverage: params.generatePayload.qualityReport?.captionCoverage,
      profileSlot: params.generatePayload.visualStyle?.profileSlot ?? params.generatePayload.qualityReport?.creativeDiversity?.profileSlot,
      backgroundId: params.generatePayload.visualStyle?.backgroundId ?? params.generatePayload.qualityReport?.creativeDiversity?.backgroundId,
      creativeFingerprint: params.generatePayload.visualStyle?.creativeFingerprint ?? params.generatePayload.qualityReport?.creativeDiversity?.creativeFingerprint,
      creativeDiversityScore: params.generatePayload.visualStyle?.creativeDiversityScore ?? params.generatePayload.qualityReport?.creativeDiversity?.creativeDiversityScore,
      duplicateRisk: params.generatePayload.visualStyle?.duplicateRisk ?? params.generatePayload.qualityReport?.creativeDiversity?.duplicateRisk,
      captionPreset: params.generatePayload.visualStyle?.captionPreset ?? params.generatePayload.qualityReport?.creativeDiversity?.layout,
      characterPreset: params.generatePayload.visualStyle?.characterPreset ?? params.generatePayload.qualityReport?.creativeDiversity?.characterPreset,
      brollStyle: params.generatePayload.visualStyle?.brollStyle ?? params.generatePayload.qualityReport?.creativeDiversity?.brollStyle,
      publishingQueuedStatus: params.publishingQueuedStatus,
      ...(params.driveMetadata ?? {}),
    }),
  });
}

async function handleUpload(task: ProductionTask<WorkerPayloads["upload"]>): Promise<void> {
  const { entry, variant, variantId, generatePayload, renderPayload } = task.payload;
  const job = getProductionJob(task.jobId);
  if (!job) {
    completeTask(task.id);
    return;
  }
  const notes = qualityNotes(generatePayload, renderPayload, variant);
  const readyToPost = notes.length === 0 && variant.viralCandidate === true;
  const publishScore = readyToPost ? 85 : 65;
  await patchRenderedDecision({
    jobId: task.jobId,
    job,
    entry,
    variant,
    variantId,
    generatePayload,
    renderPayload,
    readyToPost,
    publishScore,
    publishNotes: notes,
    publishingQueuedStatus: "not_applicable",
  });

  let driveMetadata: Record<string, unknown> = {};
  let publishingQueuedStatus: "not_applicable" | "requested" | "failed" = "not_applicable";
  try {
    const driveResult = await jsonFetch<{
      upload?: {
        status: "disabled" | "uploaded" | "failed";
        driveFileId?: string;
        driveWebViewLink?: string;
        driveFolderId?: string;
        driveUploadedAt?: string;
        reason?: string;
      };
    }>("/api/drive/upload", {
      method: "POST",
      body: JSON.stringify({
        companyId: job.companyId,
        variantId,
        candidateId: entry.candidate.id,
        sourceUrl: entry.candidate.url,
        title: variant.title,
        keyword: variant.keyword,
        caption: variant.caption,
        dmTemplate: variant.dmTemplate,
      }),
    });
    const upload = driveResult.upload;
    if (upload?.status === "uploaded") {
      driveMetadata = {
        driveUploadStatus: "uploaded",
        driveFileId: upload.driveFileId,
        driveWebViewLink: upload.driveWebViewLink,
        driveFolderId: upload.driveFolderId,
        driveUploadedAt: upload.driveUploadedAt,
      };
      if (readyToPost) {
        await jsonFetch("/api/publishing/iphone", {
          method: "POST",
          body: JSON.stringify({ action: "enqueue", companyId: job.companyId, limit: 15 }),
        });
        publishingQueuedStatus = "requested";
      }
    } else {
      driveMetadata = {
        driveUploadStatus: upload?.status ?? "failed",
        driveUploadError: upload?.reason ?? "Drive upload did not return a result.",
      };
    }
  } catch (error) {
    driveMetadata = {
      driveUploadStatus: "failed",
      driveUploadError: error instanceof Error ? error.message : String(error),
    };
  }

  await patchRenderedDecision({
    jobId: task.jobId,
    job,
    entry,
    variant,
    variantId,
    generatePayload,
    renderPayload,
    readyToPost,
    publishScore,
    publishNotes: notes,
    driveMetadata,
    publishingQueuedStatus,
  });
  markVideoProduced(task.jobId, {
    readyToPost,
    viralCandidate: variant.viralCandidate === true,
    variantId,
  });
  appendProductionEvent(task.jobId, {
    stage: publishingQueuedStatus === "requested" ? "uploaded" : "upload",
    candidateId: entry.candidate.id,
    title: entry.candidate.title,
    message: `${variantId} finished. readyToPost=${readyToPost}.`,
  });
  completeTask(task.id, { readyToPost, publishingQueuedStatus });
}

const handlers: {
  [K in ProductionStage]: (task: ProductionTask<WorkerPayloads[K]>) => Promise<void>;
} = {
  source: handleSource,
  script: handleScript,
  prepare: handlePrepare,
  render: handleRender,
  upload: handleUpload,
};

async function workerLoop(stage: ProductionStage, workerNumber: number): Promise<void> {
  const workerId = `${WORKER_ID}-${stage}-${workerNumber}`;
  while (!stopping) {
    const task = claimTask(stage, workerId);
    if (!task) {
      await sleep(POLL_MS);
      continue;
    }
    try {
      await handlers[stage](task as never);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      appendProductionEvent(task.jobId, {
        stage: "error",
        message: `${stage} worker failed: ${message}`,
      });
      failTask(task, message, {
        retryDelayMs: isTransientFetchFailure(message) ? 180_000 : 45_000,
      });
    }
  }
}

async function main() {
  if (process.argv.includes("--check")) {
    console.log(`[workers] check ok. sqlite queue loaded. baseUrl=${BASE_URL}`);
    return;
  }
  const recovered = recoverStalledRunningJobs();
  if (process.argv.includes("--recover")) {
    console.log(`[workers] recovered ${recovered} stalled/transient tasks.`);
    return;
  }
  if (recovered > 0) {
    console.log(`[workers] recovered ${recovered} stalled/transient tasks before starting loops.`);
  }

  const loops: Promise<void>[] = [];
  for (const stage of Object.keys(CONCURRENCY) as ProductionStage[]) {
    for (let index = 0; index < Math.max(0, CONCURRENCY[stage]); index += 1) {
      loops.push(workerLoop(stage, index + 1));
    }
  }
  console.log(
    `[workers] started ${loops.length} workers against ${BASE_URL}. ` +
      `source=${CONCURRENCY.source} script=${CONCURRENCY.script} prepare=${CONCURRENCY.prepare} render=${CONCURRENCY.render} upload=${CONCURRENCY.upload}`,
  );
  await Promise.all(loops);
  console.log("[workers] stopped.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
