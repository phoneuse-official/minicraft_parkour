"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import {
  COMPANY_CONFIGS,
  DEFAULT_COMPANY_ID,
  type CompanyId,
} from "@/config/brand";
import type { VariantCard } from "@/app/_components/VariantCardGrid";
import { toFrameSegments } from "@/lib/toFrameSegments";
import type {
  DiscoveryQueueResponse,
  QueueEntryDto,
} from "@/lib/discovery/types";
import type {
  GenerateResponse,
  LinkedinPost,
  ViralRewriteResponse,
} from "@/lib/types";
import type { VideoVariant } from "@/lib/variant";

const COMPANY_OPTIONS = Object.values(COMPANY_CONFIGS);

type LoadState =
  | { kind: "idle" }
  | { kind: "loading"; message: string }
  | { kind: "error"; message: string };

type AutoProduceMode = "fast" | "quality";
type ConsoleView = "sources" | "scripts" | "output" | "daily" | "library" | "settings";

type RenderWarning = {
  code: string;
  message: string;
};

type RenderFrameQa = {
  qaScore: number;
  bestCoverFrameId?: string;
  bestCoverTimestampSec?: number;
  issues: string[];
  notes: string;
  sampledFrames?: Array<{
    frameId: string;
    timestampSec: number;
    url?: string;
  }>;
};

type AutoProduceSummary = {
  startedAt: string;
  finishedAt: string;
  companyId: CompanyId;
  scanned: boolean;
  targetRenders?: number;
  remainingRenders?: number;
  scanRounds?: number;
  weakVerifiedCount?: number;
  timeoutStage?: "script_pool" | "generate" | "render" | "scan" | "queue" | "unknown";
  preparedButNotRenderedCount?: number;
  timeBudget?: {
    runLimitMinutes: number;
    elapsedMinutes: number;
    scriptMinutes: number;
    generateMinutes: number;
    renderMinutes: number;
    remainingMinutes: number;
  };
  renderRetries?: Array<{
    candidateId?: string;
    variantId: string;
    attempt: number;
    reason: string;
    failureKind?: "recoverable" | "unrecoverable";
    failureReason?: string;
  }>;
  driveUploads?: {
    uploadedCount: number;
    failedCount: number;
    disabled: boolean;
  };
  considered: number;
  rendered: Array<{
    candidateId: string;
    sourceUrl: string;
    variantId: string;
    renderUrl: string;
    postTextUrl?: string;
    title?: string;
    caption?: string;
    dmTemplate?: string;
    driveUploadStatus?: "disabled" | "uploaded" | "failed";
    driveFileId?: string;
    driveWebViewLink?: string;
    driveFolderId?: string;
    driveUploadedAt?: string;
    driveUploadError?: string;
    publishScore?: number;
    readyToPost?: boolean;
    publishNotes?: string[];
    renderFps?: number | null;
    renderWarnings?: RenderWarning[];
    posterUrl?: string;
    renderFrameQa?: RenderFrameQa;
    keyword?: string;
    scriptScore?: number;
    scriptIssues?: string[];
    firstThreeSecondsScore?: number;
    socialResponseScore?: number;
    viralPotentialScore?: number;
    viralCandidate?: boolean;
    visualBeats?: {
      planned: number;
      resolved: number;
      fallbackCards: number;
      meaningfulVisualBeats?: number;
      genericCardCount?: number;
      entityVisualCount?: number;
      dataVisualCount?: number;
      reactionVisualCount?: number;
      brollQualityScore?: number;
      brollDistribution?: {
        totalDurationSec: number;
        beatStartsSec: number[];
        firstBeatSec?: number;
        lastBeatSec?: number;
        maxGapSeconds: number;
        frontLoaded: boolean;
      };
      maxVisualGapSeconds?: number;
      brollStyleWarnings?: string[];
      openingVisualScore?: number;
      openingVisualWarnings?: string[];
      visualDiversityScore?: number;
      visualDiversityWarnings?: string[];
    };
    captionCoverage?: {
      coveragePercent: number;
      gapFrames: number;
      emptyCaptionSegments: number;
    };
    publishingQueuedStatus?: "not_applicable" | "requested" | "failed";
    profileSlot?: number;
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
  }>;
  skipped: Array<{
    candidateId: string;
    reason: string;
    stage?: "source" | "script" | "brand_safety" | "render";
  }>;
  errors: Array<{
    candidateId?: string;
    stage: string;
    message: string;
  }>;
  nextCandidate?: {
    candidateId: string;
    title: string | null;
    sourceUrl: string;
    materialGrade?: "A" | "B" | "C" | "D";
    placementTier?: "A" | "B" | "C" | "D";
  };
};

type AutoProduceProgress = {
  stage:
    | "scan"
    | "queue"
    | "candidate"
    | "script"
    | "generate"
    | "render"
    | "uploading"
    | "uploaded"
    | "upload_failed"
    | "retrying"
    | "skip"
    | "rendered"
    | "error"
    | "done";
  message: string;
  candidateId?: string;
  title?: string | null;
  variantId?: string;
  index?: number;
  total?: number;
  progress?: number;
};

type DailyProductionJob = {
  id: string;
  status: "running" | "completed" | "failed" | "stopped";
  companyId: CompanyId;
  productionMode: AutoProduceMode;
  renderQuality?: "draft" | "final";
  targetVideos: number;
  batchSize: number;
  maxBatches: number;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  producedCount: number;
  readyToPostCount: number;
  viralCandidateCount: number;
  failedBatchCount: number;
  currentBatch: number;
  etaMinutes?: number | null;
  averageRenderMinutes?: number | null;
  bottleneckStage?: string;
  preparedQueueCount: number;
  renderQueueCount: number;
  queueDepths?: {
    source: number;
    script: number;
    prepare: number;
    render: number;
    upload: number;
  };
  failureSummary: Array<{
    stage: string;
    count: number;
    sample: string;
  }>;
  lastMessage?: string;
  stopRequested?: boolean;
  renderPaused?: boolean;
  batches: Array<{
    batch: number;
    startedAt: string;
    finishedAt?: string;
    targetRenders: number;
    renderedCount: number;
    readyToPostCount: number;
    viralCandidateCount: number;
    skippedCount: number;
    errorCount: number;
    timeoutStage?: AutoProduceSummary["timeoutStage"];
    remainingRenders?: number;
  }>;
  recentEvents: Array<{
    timestamp: string;
    stage: AutoProduceProgress["stage"] | "batch" | "job" | "source" | "prepare" | "upload";
    message: string;
    batch?: number;
    candidateId?: string;
    title?: string | null;
    progress?: number;
  }>;
  errors: Array<{
    timestamp: string;
    batch?: number;
    message: string;
  }>;
};

type RenderedVideoListItem = {
  variantId: string;
  renderUrl: string;
  postTextUrl?: string;
  title?: string;
  caption?: string;
  dmTemplate?: string;
  renderedAt?: string;
  driveUploadStatus?: "disabled" | "uploaded" | "failed";
  driveFileId?: string;
  driveWebViewLink?: string;
  driveFolderId?: string;
  driveUploadedAt?: string;
  driveUploadError?: string;
  publishScore?: number;
  readyToPost?: boolean;
  publishNotes?: string[];
  renderFps?: number | null;
  renderWarnings?: RenderWarning[];
  posterUrl?: string;
  renderFrameQa?: RenderFrameQa;
  keyword?: string;
  scriptScore?: number;
  scriptIssues?: string[];
  firstThreeSecondsScore?: number;
  socialResponseScore?: number;
  viralPotentialScore?: number;
  viralCandidate?: boolean;
  visualBeats?: {
    planned: number;
    resolved: number;
    fallbackCards: number;
    meaningfulVisualBeats?: number;
    genericCardCount?: number;
    entityVisualCount?: number;
    dataVisualCount?: number;
    reactionVisualCount?: number;
    brollQualityScore?: number;
    brollDistribution?: {
      totalDurationSec: number;
      beatStartsSec: number[];
      firstBeatSec?: number;
      lastBeatSec?: number;
      maxGapSeconds: number;
      frontLoaded: boolean;
    };
    maxVisualGapSeconds?: number;
    brollStyleWarnings?: string[];
    openingVisualScore?: number;
    openingVisualWarnings?: string[];
    visualDiversityScore?: number;
    visualDiversityWarnings?: string[];
  };
  captionCoverage?: {
    coveragePercent: number;
    gapFrames: number;
    emptyCaptionSegments: number;
  };
  publishingQueuedStatus?: "not_applicable" | "requested" | "failed";
  profileSlot?: number;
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

type OutputPreviewVideo = RenderedVideoListItem & {
  candidateId?: string;
  sourceUrl?: string;
  outputSource: "manual render" | "auto produce" | "video library";
  metadataWarning?: string;
};

function sourceLabel(entry: QueueEntryDto): string {
  if (entry.candidate.platform === "web") {
    try {
      return new URL(entry.candidate.url).hostname.replace(/^www\./, "");
    } catch {
      return "web";
    }
  }
  if (entry.candidate.platform === "reddit" && entry.candidate.sourceContext.subreddit) {
    return `r/${entry.candidate.sourceContext.subreddit}`;
  }
  if (entry.candidate.sourceContext.handle) {
    return entry.candidate.sourceContext.handle;
  }
  return entry.candidate.platform;
}

function driveStatusLabel(status?: "disabled" | "uploaded" | "failed"): string {
  if (status === "uploaded") return "Drive uploaded";
  if (status === "failed") return "Drive upload failed";
  if (status === "disabled") return "Drive disabled";
  return "Drive pending";
}

function driveStatusClass(status?: "disabled" | "uploaded" | "failed"): string {
  if (status === "uploaded") return "border-green-500/40 bg-green-500/10 text-green-200";
  if (status === "failed") return "border-red-500/40 bg-red-500/10 text-red-200";
  return "border-zinc-700 bg-zinc-900 text-zinc-300";
}

function publishStatusClass(readyToPost?: boolean, publishScore?: number): string {
  if (readyToPost) return "border-green-500/40 bg-green-500/10 text-green-200";
  if (typeof publishScore === "number" && publishScore < 65) {
    return "border-red-500/40 bg-red-500/10 text-red-200";
  }
  return "border-yellow-500/40 bg-yellow-500/10 text-yellow-200";
}

function publishStatusLabel(readyToPost?: boolean, publishScore?: number): string {
  const score = typeof publishScore === "number" ? ` ${publishScore}` : "";
  return `${readyToPost ? "Ready to post" : "Review first"}${score}`;
}

function publishingQueueLabel(status?: "not_applicable" | "requested" | "failed"): string {
  if (status === "requested") return "iPhone queue requested";
  if (status === "failed") return "iPhone queue failed";
  return "iPhone queue pending";
}

function publishingQueueClass(status?: "not_applicable" | "requested" | "failed"): string {
  if (status === "requested") return "border-cyan-400/40 bg-cyan-400/10 text-cyan-200";
  if (status === "failed") return "border-red-500/40 bg-red-500/10 text-red-200";
  return "border-zinc-700 bg-zinc-900 text-zinc-400";
}

function consoleGradeClass(grade?: "A" | "B" | "C" | "D"): string {
  if (grade === "A") return "border-emerald-400/50 bg-emerald-400/10 text-emerald-300";
  if (grade === "B") return "border-yellow-400/50 bg-yellow-400/10 text-yellow-300";
  if (grade === "C") return "border-orange-400/50 bg-orange-400/10 text-orange-300";
  if (grade === "D") return "border-red-400/50 bg-red-400/10 text-red-300";
  return "border-zinc-700 bg-zinc-900 text-zinc-400";
}

function consoleStageClass(stage: AutoProduceProgress["stage"]): string {
  if (stage === "rendered" || stage === "uploaded") return "border-emerald-400/40 text-emerald-300";
  if (stage === "error" || stage === "upload_failed") return "border-red-400/40 text-red-300";
  if (stage === "skip" || stage === "retrying") return "border-yellow-400/40 text-yellow-300";
  return "border-zinc-700 text-zinc-400";
}

function dailyStageClass(stage: DailyProductionJob["recentEvents"][number]["stage"]): string {
  if (stage === "batch" || stage === "job") return "border-cyan-400/40 text-cyan-300";
  if (stage === "source") return "border-emerald-400/40 text-emerald-300";
  if (stage === "prepare") return "border-sky-400/40 text-sky-300";
  if (stage === "upload") return "border-violet-400/40 text-violet-300";
  return consoleStageClass(stage);
}

function sourceVerificationClass(level?: "verified" | "weakVerified"): string {
  if (level === "verified") return "border-emerald-400/40 bg-emerald-400/10 text-emerald-300";
  if (level === "weakVerified") return "border-yellow-400/50 bg-yellow-400/10 text-yellow-200";
  return "border-zinc-700 bg-zinc-900 text-zinc-400";
}

function sourceVerificationLabel(level?: "verified" | "weakVerified"): string {
  if (level === "verified") return "verified";
  if (level === "weakVerified") return "weak verified";
  return "unverified";
}

function truncateMiddle(value: string, max = 34): string {
  if (value.length <= max) return value;
  const half = Math.floor((max - 1) / 2);
  return `${value.slice(0, half)}…${value.slice(-half)}`;
}

function cleanDisplayText(value: string | null | undefined): string {
  return (value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeDailyJob(job: DailyProductionJob | null | undefined): DailyProductionJob | null {
  if (!job) return null;
  return {
    ...job,
    renderQuality: job.renderQuality ?? "draft",
    etaMinutes: job.etaMinutes ?? null,
    averageRenderMinutes: job.averageRenderMinutes ?? null,
    bottleneckStage: job.bottleneckStage ?? "unknown",
    preparedQueueCount: job.preparedQueueCount ?? 0,
    renderQueueCount: job.renderQueueCount ?? 0,
    queueDepths: {
      source: job.queueDepths?.source ?? 0,
      script: job.queueDepths?.script ?? 0,
      prepare: job.queueDepths?.prepare ?? 0,
      render: job.queueDepths?.render ?? 0,
      upload: job.queueDepths?.upload ?? 0,
    },
    failureSummary: job.failureSummary ?? [],
    renderPaused: job.renderPaused ?? false,
    batches: job.batches ?? [],
    recentEvents: job.recentEvents ?? [],
    errors: job.errors ?? [],
  };
}

function humanizeSkippedSourceReason(reason: string): string {
  const normalized = reason.toLowerCase();
  if (normalized.includes("http 403")) {
    return "Source unavailable: this site blocks verification with HTTP 403, so I skipped it instead of letting the script invent facts. Pick another source.";
  }
  if (
    normalized.includes("removed") ||
    normalized.includes("unavailable") ||
    normalized.includes("deleted")
  ) {
    return "Source unavailable: the original page appears removed or empty, so I skipped it to avoid hallucinated numbers or claims. Pick another source.";
  }
  if (normalized.includes("no verified data point") || normalized.includes("no named entity")) {
    return "Source too thin: I could not find a verifiable number or named entity, so this would make a weak script. Pick a stronger source.";
  }
  if (normalized.includes("forced") || normalized.includes("bridge")) {
    return `Bridge rejected: ${reason}`;
  }
  return `Skipped this source: ${reason}`;
}

function createVariantRunId() {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().split("-")[0]
      : Math.random().toString(36).slice(2, 10);
  return `run-${Date.now().toString(36)}-${random}`;
}

function createRenderFileUrl(companyId: CompanyId, variantId: string): string {
  return `/api/render/file?companyId=${encodeURIComponent(companyId)}&variantId=${encodeURIComponent(
    variantId,
  )}`;
}

function createRenderPostTextFileUrl(companyId: CompanyId, variantId: string): string {
  return `${createRenderFileUrl(companyId, variantId)}&format=text`;
}

function updateCard(
  cards: VariantCard[],
  index: number,
  variantId: string,
  update: (card: VariantCard) => VariantCard,
) {
  const card = cards[index];
  if (!card || card.variant.id !== variantId) {
    return cards;
  }
  const next = [...cards];
  next[index] = update(card);
  return next;
}

function candidateToPost(entry: QueueEntryDto): LinkedinPost {
  return {
    sourcePlatform: entry.candidate.platform,
    sourceUrl: entry.candidate.url,
    canonicalUrl: entry.candidate.url,
    authorName: entry.candidate.authorDisplayName ?? entry.candidate.authorHandle,
    authorHeadline: null,
    companyName: null,
    postText: [
      cleanDisplayText(entry.candidate.title),
      cleanDisplayText(entry.candidate.text),
    ]
      .filter(Boolean)
      .join("\n\n"),
    postDate: entry.candidate.postedAt,
    reactionCount: entry.candidate.metrics.likes,
    commentCount: entry.candidate.metrics.comments,
    shareCount: entry.candidate.metrics.shares ?? entry.candidate.metrics.reposts,
    media: [],
    raw: { candidateId: entry.candidate.id },
  };
}

function buildVariantCards(response: Extract<ViralRewriteResponse, { kind: "accepted" }>): VariantCard[] {
  const recommended =
    response.variants.find((variant) => variant.id === response.recommendedVariantId) ??
    response.variants[0];
  const alternates = response.variants.filter(
    (variant) => variant.id !== response.recommendedVariantId,
  );
  const runId = createVariantRunId();
  return [
    {
      variant: {
        id: `${runId}-variant-1`,
        title: "Best script - with B-roll",
        script: recommended?.script ?? "",
        caption: recommended?.caption,
        dmTemplate: recommended?.dmTemplate,
        enableBroll: true,
        recommended: true,
      },
      preview: { kind: "idle" },
      render: { kind: "idle" },
    },
    {
      variant: {
        id: `${runId}-variant-2`,
        title: alternates[0]?.title ?? "Alternate script A",
        script: alternates[0]?.script ?? recommended?.script ?? "",
        caption: alternates[0]?.caption ?? recommended?.caption,
        dmTemplate: alternates[0]?.dmTemplate ?? recommended?.dmTemplate,
        enableBroll: true,
      },
      preview: { kind: "idle" },
      render: { kind: "idle" },
    },
    {
      variant: {
        id: `${runId}-variant-3`,
        title: alternates[1]?.title ?? "Alternate script B",
        script: alternates[1]?.script ?? recommended?.script ?? "",
        caption: alternates[1]?.caption ?? recommended?.caption,
        dmTemplate: alternates[1]?.dmTemplate ?? recommended?.dmTemplate,
        enableBroll: true,
      },
      preview: { kind: "idle" },
      render: { kind: "idle" },
    },
    {
      variant: {
        id: `${runId}-variant-4`,
        title: "Best script - backup B-roll",
        script: recommended?.script ?? "",
        caption: recommended?.caption,
        dmTemplate: recommended?.dmTemplate,
        enableBroll: true,
      },
      preview: { kind: "idle" },
      render: { kind: "idle" },
    },
  ];
}

export default function DiscoveryPage() {
  const [companyId, setCompanyId] = useState<CompanyId>(DEFAULT_COMPANY_ID);
  const [status, setStatus] = useState("new");
  const [autoProduceMode, setAutoProduceMode] = useState<AutoProduceMode>("fast");
  const [queue, setQueue] = useState<QueueEntryDto[]>([]);
  const [selectedEntry, setSelectedEntry] = useState<QueueEntryDto | null>(null);
  const [state, setState] = useState<LoadState>({ kind: "idle" });
  const [scanSummary, setScanSummary] = useState<string>("");
  const [autoProduceSummary, setAutoProduceSummary] = useState<AutoProduceSummary | null>(null);
  const [autoProduceProgress, setAutoProduceProgress] = useState<AutoProduceProgress[]>([]);
  const [bridgeWarning, setBridgeWarning] = useState<string | null>(null);
  const [cards, setCards] = useState<VariantCard[]>([]);
  const [copyValue, setCopyValue] = useState<string | null>(null);
  const [activeRenderVariantId, setActiveRenderVariantId] = useState<string | null>(null);
  const [selectedOutputVideo, setSelectedOutputVideo] = useState<OutputPreviewVideo | null>(null);
  const [outputDir, setOutputDir] = useState<string>("~/Movies/InterviewPeterTool");
  const [dailyJob, setDailyJob] = useState<DailyProductionJob | null>(null);
  const [dailyJobBusy, setDailyJobBusy] = useState(false);
  const [systemStarted, setSystemStarted] = useState(false);
  const [activeConsoleView, setActiveConsoleView] = useState<ConsoleView>("sources");

  const activeCompany = COMPANY_CONFIGS[companyId];

  const loadQueue = useCallback(async () => {
    const res = await fetch(`/api/discovery/queue?company=${companyId}&status=${status}&limit=50`);
    const data = (await res.json()) as DiscoveryQueueResponse | { error?: string };
    if (!res.ok) {
      throw new Error("error" in data ? data.error ?? `HTTP ${res.status}` : `HTTP ${res.status}`);
    }
    const response = data as DiscoveryQueueResponse;
    setQueue(response.entries);
    if (response.outputDir) {
      setOutputDir(response.outputDir);
    }
  }, [companyId, status]);

  const loadDailyJob = useCallback(async () => {
    const res = await fetch("/api/production/daily100", { cache: "no-store" });
    const data = (await res.json()) as { job?: DailyProductionJob | null; error?: string };
    if (!res.ok) {
      throw new Error(data.error ?? `HTTP ${res.status}`);
    }
    setDailyJob(normalizeDailyJob(data.job));
  }, []);

  useEffect(() => {
    setState({ kind: "loading", message: "Loading queue" });
    loadQueue()
      .then(() => setState({ kind: "idle" }))
      .catch((error) =>
        setState({ kind: "error", message: error instanceof Error ? error.message : String(error) }),
      );
  }, [loadQueue]);

  useEffect(() => {
    void loadDailyJob().catch(() => {
      // Daily100 status is auxiliary; the page should still load if history is missing.
    });
  }, [loadDailyJob]);

  useEffect(() => {
    if (dailyJob?.status !== "running") {
      return;
    }
    const interval = window.setInterval(() => {
      void loadDailyJob().catch(() => {
      });
    }, 5000);
    return () => window.clearInterval(interval);
  }, [dailyJob?.status, loadDailyJob]);

  useEffect(() => {
    if (!copyValue) {
      return;
    }
    const timeout = window.setTimeout(() => setCopyValue(null), 1500);
    return () => window.clearTimeout(timeout);
  }, [copyValue]);

  const generatePreview = useCallback(
    async (variant: VideoVariant, index: number) => {
      if (!selectedEntry) {
        return;
      }
      setCards((current) =>
        updateCard(current, index, variant.id, (card) => ({
          ...card,
          preview: { kind: "loading", progress: 0, stage: "starting" },
        })),
      );

      try {
        const res = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            companyId,
            script: variant.script,
            sourceUrl: selectedEntry.candidate.url,
            postText: selectedEntry.candidate.text,
            variantId: variant.id,
            enableBroll: variant.enableBroll,
            creativeMode: "diverse",
          }),
        });
        if (!res.ok || !res.body) {
          const data = (await res.json()) as { error?: string };
          throw new Error(data.error ?? `HTTP ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finalResponse: GenerateResponse | null = null;
        while (!finalResponse) {
          const { value, done } = await reader.read();
          if (done) break;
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
            const payload = JSON.parse(dataLine) as unknown;
            if (event === "progress") {
              const progress = payload as { progress: number; stage: string };
              setCards((current) =>
                updateCard(current, index, variant.id, (card) => ({
                  ...card,
                  preview: { kind: "loading", ...progress },
                })),
              );
            } else if (event === "done") {
              finalResponse = payload as GenerateResponse;
            } else if (event === "error") {
              throw new Error((payload as { message?: string }).message ?? "Generation failed.");
            }
          }
        }
        if (!finalResponse) {
          throw new Error("Generation ended unexpectedly.");
        }
        setCards((current) =>
          updateCard(current, index, variant.id, (card) => ({
            ...card,
            preview: {
              kind: "ready",
              props: toFrameSegments(finalResponse),
              response: finalResponse,
            },
          })),
        );
      } catch (error) {
        setCards((current) =>
          updateCard(current, index, variant.id, (card) => ({
            ...card,
            preview: {
              kind: "error",
              message: error instanceof Error ? error.message : String(error),
            },
          })),
        );
      }
    },
    [companyId, selectedEntry],
  );

  const generateScripts = useCallback(
    async (entry: QueueEntryDto, force = false) => {
      setSelectedEntry(entry);
      setSelectedOutputVideo(null);
      setBridgeWarning(null);
      setCards([]);
      setActiveConsoleView("scripts");
      setState({ kind: "loading", message: "Planning bridge and scripts" });
      try {
        const res = await fetch("/api/social/transform", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            companyId,
            post: candidateToPost(entry),
            candidateId: entry.candidate.id,
            source: force ? "manual" : "discovery",
            mode: "full",
            intensity: "aggressive",
            force,
            allowWeakBridge: force,
          }),
        });
        const data = (await res.json()) as ViralRewriteResponse | { error?: string };
        if (!res.ok) {
          throw new Error("error" in data ? data.error ?? `HTTP ${res.status}` : `HTTP ${res.status}`);
        }
        if ("kind" in data && data.kind === "rejected") {
          const reason =
            data.bridgePlan?.judgeReasoning ??
            data.sourceQuality?.issues.join("; ") ??
            data.reason;
          setBridgeWarning(humanizeSkippedSourceReason(reason));
          setState({ kind: "idle" });
          await loadQueue();
          return;
        }
        const accepted = data as Extract<ViralRewriteResponse, { kind: "accepted" }>;
        setBridgeWarning(accepted.bridgeWarning ?? null);
        const nextCards = buildVariantCards(accepted);
        setCards(nextCards);
        setState({ kind: "idle" });
        await loadQueue();
        for (let index = 0; index < nextCards.length; index++) {
          void generatePreview(nextCards[index].variant, index);
        }
      } catch (error) {
        setState({ kind: "error", message: error instanceof Error ? error.message : String(error) });
      }
    },
    [companyId, generatePreview, loadQueue],
  );

  const renderVariant = useCallback(
    async (variantId: string) => {
      if (!selectedEntry || activeRenderVariantId) {
        return;
      }
      const renderedCard = cards.find((card) => card.variant.id === variantId);
      setActiveRenderVariantId(variantId);
      setCards((current) =>
        current.map((card) =>
          card.variant.id === variantId
            ? { ...card, render: { kind: "rendering", progress: 0, stage: "starting" } }
            : card,
        ),
      );

      try {
        if (dailyJob?.status === "running" && !dailyJob.renderPaused) {
          const pauseRes = await fetch("/api/production/daily100", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "pause-render", jobId: dailyJob.id }),
          });
          const pauseData = (await pauseRes.json().catch(() => ({}))) as {
            job?: DailyProductionJob;
            error?: string;
          };
          if (!pauseRes.ok || !pauseData.job) {
            throw new Error(pauseData.error ?? `pause render HTTP ${pauseRes.status}`);
          }
          setDailyJob(normalizeDailyJob(pauseData.job));
        }
        const res = await fetch("/api/render", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            companyId,
            variantId,
            title: renderedCard?.variant.title,
            keyword: renderedCard?.variant.keyword,
            script: renderedCard?.variant.script,
            caption: renderedCard?.variant.caption,
            dmTemplate: renderedCard?.variant.dmTemplate,
            sourceUrl: selectedEntry.candidate.url,
          }),
        });
        if (!res.ok || !res.body) {
          const data = (await res.json()) as { error?: string };
          if (res.status === 409) {
            throw new Error(
              "Daily100 is finishing its current render. I paused the render worker, so try Render MP4 again in about a minute.",
            );
          }
          throw new Error(data.error ?? `HTTP ${res.status}`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let terminal:
          | {
              kind: "rendered";
              at: number;
              fps?: number | null;
              warnings?: RenderWarning[];
              postTextUrl?: string;
              posterUrl?: string;
              renderFrameQa?: RenderFrameQa;
              visualStyle?: {
                profileSlot?: number;
                backgroundId?: string | null;
                creativeFingerprint?: string;
                creativeDiversityScore?: number;
                duplicateRisk?: OutputPreviewVideo["duplicateRisk"];
                captionPreset?: string;
                characterPreset?: string;
                brollStyle?: string;
              };
            }
          | { kind: "error"; message: string }
          | null = null;
        while (!terminal) {
          const { value, done } = await reader.read();
          if (done) break;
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
            const payload = JSON.parse(dataLine) as unknown;
            if (event === "progress") {
              const progress = payload as { progress: number; stage: string };
              setCards((current) =>
                current.map((card) =>
                  card.variant.id === variantId
                    ? { ...card, render: { kind: "rendering", ...progress } }
                    : card,
                ),
              );
            } else if (event === "done") {
              const done = payload as {
                fps?: number | null;
                warnings?: RenderWarning[];
                postTextUrl?: string;
                posterUrl?: string;
                renderFrameQa?: RenderFrameQa;
                visualStyle?: {
                  profileSlot?: number;
                  backgroundId?: string | null;
                  creativeFingerprint?: string;
                  creativeDiversityScore?: number;
                  duplicateRisk?: OutputPreviewVideo["duplicateRisk"];
                  captionPreset?: string;
                  characterPreset?: string;
                  brollStyle?: string;
                };
              };
              terminal = {
                kind: "rendered",
                at: Date.now(),
                fps: done.fps,
                warnings: done.warnings,
                postTextUrl: done.postTextUrl,
                posterUrl: done.posterUrl,
                renderFrameQa: done.renderFrameQa,
                visualStyle: done.visualStyle,
              };
            } else if (event === "error") {
              terminal = {
                kind: "error",
                message: (payload as { message?: string }).message ?? "Render failed.",
              };
            }
          }
        }
        if (!terminal) {
          terminal = { kind: "error", message: "Render ended unexpectedly." };
        }
        if (terminal.kind === "rendered") {
          const localOutput: OutputPreviewVideo = {
            variantId,
            renderUrl: createRenderFileUrl(companyId, variantId),
            postTextUrl: terminal.postTextUrl ?? createRenderPostTextFileUrl(companyId, variantId),
            title: renderedCard?.variant.title,
            caption: renderedCard?.variant.caption,
            dmTemplate: renderedCard?.variant.dmTemplate,
            renderedAt: new Date(terminal.at).toISOString(),
            renderFps: terminal.fps ?? null,
            renderWarnings: terminal.warnings,
            posterUrl: terminal.posterUrl,
            renderFrameQa: terminal.renderFrameQa,
            profileSlot: terminal.visualStyle?.profileSlot,
            backgroundId: terminal.visualStyle?.backgroundId,
            creativeFingerprint: terminal.visualStyle?.creativeFingerprint,
            creativeDiversityScore: terminal.visualStyle?.creativeDiversityScore,
            duplicateRisk: terminal.visualStyle?.duplicateRisk,
            captionPreset: terminal.visualStyle?.captionPreset,
            characterPreset: terminal.visualStyle?.characterPreset,
            brollStyle: terminal.visualStyle?.brollStyle,
            driveUploadStatus: "disabled",
            candidateId: selectedEntry.candidate.id,
            sourceUrl: selectedEntry.candidate.url,
            outputSource: "manual render",
          };
          setSelectedOutputVideo(localOutput);
          setActiveConsoleView("output");

          let metadataWarning: string | null = null;
          try {
            const decisionRes = await fetch("/api/discovery/decision", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                candidateId: selectedEntry.candidate.id,
                companyId,
                decision: "rendered",
                renderedVariantId: variantId,
                renderedTitle: renderedCard?.variant.title,
                renderedCaption: renderedCard?.variant.caption,
                renderedDmTemplate: renderedCard?.variant.dmTemplate,
                posterUrl: terminal.posterUrl,
                renderFrameQa: terminal.renderFrameQa,
                profileSlot: terminal.visualStyle?.profileSlot,
                backgroundId: terminal.visualStyle?.backgroundId,
                creativeFingerprint: terminal.visualStyle?.creativeFingerprint,
                creativeDiversityScore: terminal.visualStyle?.creativeDiversityScore,
                duplicateRisk: terminal.visualStyle?.duplicateRisk,
                captionPreset: terminal.visualStyle?.captionPreset,
                characterPreset: terminal.visualStyle?.characterPreset,
                brollStyle: terminal.visualStyle?.brollStyle,
              }),
            });
            if (!decisionRes.ok) {
              const data = (await decisionRes.json().catch(() => ({}))) as { error?: string };
              throw new Error(data.error ?? `decision HTTP ${decisionRes.status}`);
            }
          } catch (error) {
            metadataWarning = `Metadata not saved yet: ${
              error instanceof Error ? error.message : String(error)
            }`;
          }

          try {
            await fetch("/api/drive/upload", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                candidateId: selectedEntry.candidate.id,
                companyId,
                variantId,
                sourceUrl: selectedEntry.candidate.url,
                title: renderedCard?.variant.title,
                caption: renderedCard?.variant.caption,
                dmTemplate: renderedCard?.variant.dmTemplate,
              }),
            });
          } catch {
            // Drive is an optional delivery layer; local render should remain previewable.
          }

          try {
            await loadQueue();
          } catch (error) {
            metadataWarning = `Queue reload failed: ${
              error instanceof Error ? error.message : String(error)
            }`;
          }

          if (metadataWarning) {
            setSelectedOutputVideo({ ...localOutput, metadataWarning });
          }
        }
        setCards((current) =>
          current.map((card) =>
            card.variant.id === variantId ? { ...card, render: terminal } : card,
          ),
        );
      } catch (error) {
        setCards((current) =>
          current.map((card) =>
            card.variant.id === variantId
              ? {
                  ...card,
                  render: {
                    kind: "error",
                    message: error instanceof Error ? error.message : String(error),
                  },
                }
              : card,
          ),
        );
      } finally {
        setActiveRenderVariantId(null);
      }
    },
    [activeRenderVariantId, cards, companyId, dailyJob?.id, dailyJob?.renderPaused, dailyJob?.status, loadQueue, selectedEntry],
  );

  const retryDriveUpload = useCallback(
    async (video: RenderedVideoListItem & { candidateId?: string; sourceUrl?: string }) => {
      setState({ kind: "loading", message: "Uploading to Drive" });
      try {
        const res = await fetch("/api/drive/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            companyId,
            variantId: video.variantId,
            candidateId: video.candidateId,
            sourceUrl: video.sourceUrl,
            title: video.title,
            keyword: video.keyword,
            caption: video.caption,
            dmTemplate: video.dmTemplate,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          upload?: { status?: string; reason?: string };
        };
        if (!res.ok) {
          throw new Error(data.error ?? `HTTP ${res.status}`);
        }
        if (data.upload?.status === "failed") {
          setState({
            kind: "error",
            message: data.upload.reason ?? "Google Drive upload failed.",
          });
        } else {
          setState({ kind: "idle" });
        }
        await loadQueue();
      } catch (error) {
        setState({
          kind: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [companyId, loadQueue],
  );

  const runAutoProduceBatch = useCallback(async () => {
    setState({ kind: "loading", message: "Starting auto produce" });
    setAutoProduceSummary(null);
    setAutoProduceProgress([]);
    setSelectedOutputVideo(null);
    setScanSummary("");
    setActiveConsoleView("output");

    try {
      const res = await fetch("/api/discovery/auto-produce", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          limit: 40,
          variantsPerCandidate: autoProduceMode === "quality" ? 2 : 1,
          maxRenders: 5,
          scanFirst: true,
          renderQuality: "final",
          productionMode: autoProduceMode,
        }),
      });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalSummary: AutoProduceSummary | null = null;
      while (!finalSummary) {
        const { value, done } = await reader.read();
        if (done) break;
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
          const payload = JSON.parse(dataLine) as unknown;
          if (event === "progress") {
            const progress = payload as AutoProduceProgress;
            setAutoProduceProgress((current) => [...current.slice(-19), progress]);
            setState({ kind: "loading", message: progress.message });
          } else if (event === "done") {
            finalSummary = payload as AutoProduceSummary;
          } else if (event === "error") {
            throw new Error((payload as { message?: string }).message ?? "Auto produce failed.");
          }
        }
      }

      if (!finalSummary) {
        throw new Error("Auto produce ended without a result.");
      }
      setAutoProduceSummary(finalSummary);
      setScanSummary(JSON.stringify(finalSummary, null, 2));
      await loadQueue();
      setState({ kind: "idle" });
    } catch (error) {
      setState({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    }
  }, [autoProduceMode, companyId, loadQueue]);

  const startDaily100 = useCallback(async () => {
    setDailyJobBusy(true);
    setActiveConsoleView("daily");
    try {
      const res = await fetch("/api/production/daily100", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          productionMode: "quality",
          renderQuality: "draft",
          targetVideos: 100,
          batchSize: 5,
          scanFirst: true,
        }),
      });
      const data = (await res.json()) as { job?: DailyProductionJob; error?: string };
      if (!res.ok || !data.job) {
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      setDailyJob(normalizeDailyJob(data.job));
      setState({ kind: "idle" });
    } catch (error) {
      setState({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setDailyJobBusy(false);
    }
  }, [companyId]);

  const stopDaily100 = useCallback(async () => {
    setDailyJobBusy(true);
    try {
      const res = await fetch("/api/production/daily100", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop", jobId: dailyJob?.id }),
      });
      const data = (await res.json()) as { job?: DailyProductionJob; error?: string };
      if (!res.ok || !data.job) {
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      setDailyJob(normalizeDailyJob(data.job));
    } catch (error) {
      setState({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setDailyJobBusy(false);
    }
  }, [dailyJob?.id]);

  const setDaily100RenderPaused = useCallback(async (paused: boolean) => {
    setDailyJobBusy(true);
    try {
      const res = await fetch("/api/production/daily100", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: paused ? "pause-render" : "resume-render",
          jobId: dailyJob?.id,
        }),
      });
      const data = (await res.json()) as { job?: DailyProductionJob; error?: string };
      if (!res.ok || !data.job) {
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      setDailyJob(normalizeDailyJob(data.job));
    } catch (error) {
      setState({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setDailyJobBusy(false);
    }
  }, [dailyJob?.id]);

  const filteredCount = useMemo(() => queue.length, [queue]);
  const latestProgress = autoProduceProgress[autoProduceProgress.length - 1] ?? null;
  const selectedRenderedVideos: RenderedVideoListItem[] =
    selectedEntry?.renderedVideos?.[companyId] ??
    Object.entries(selectedEntry?.renderUrls?.[companyId] ?? {}).map(([variantId, renderUrl]) => ({
      variantId,
      renderUrl,
    }));
  const selectedLibraryOutputVideo: OutputPreviewVideo | null =
    selectedRenderedVideos[0] && selectedEntry
      ? {
          ...selectedRenderedVideos[0],
          candidateId: selectedEntry.candidate.id,
          sourceUrl: selectedEntry.candidate.url,
          outputSource: "video library",
        }
      : null;
  const latestAutoProduceOutput: OutputPreviewVideo | null = autoProduceSummary?.rendered[0]
    ? { ...autoProduceSummary.rendered[0], outputSource: "auto produce" }
    : null;
  const activeOutputVideo =
    selectedOutputVideo ?? latestAutoProduceOutput ?? selectedLibraryOutputVideo;
  const selectedScore =
    selectedEntry !== null
      ? Math.round(selectedEntry.scores.compositeScore[companyId] ?? 0)
      : null;
  const selectedReason =
    selectedEntry?.scores.reasons[companyId] ??
    "Select a source from the pipeline, then generate scripts.";
  const firstCard = cards[0] ?? null;
  const activeScriptWords = firstCard
    ? firstCard.variant.script.split(/\s+/).filter(Boolean).length
    : 0;
  const activeCaption = activeOutputVideo?.caption ?? firstCard?.variant.caption ?? "";
  const activeDm = activeOutputVideo?.dmTemplate ?? firstCard?.variant.dmTemplate ?? "";
  const latestRunTarget = autoProduceSummary?.targetRenders ?? 5;
  const latestRunRendered = autoProduceSummary?.rendered.length ?? 0;
  const dailyJobRunning = dailyJob?.status === "running";
  const dailyJobPercent = dailyJob
    ? Math.min(100, Math.round((dailyJob.producedCount / Math.max(1, dailyJob.targetVideos)) * 100))
    : 0;
  const latestDailyEvent = dailyJob?.recentEvents[dailyJob.recentEvents.length - 1] ?? null;
  const recentRenderedVideos = queue
    .flatMap((entry) => entry.renderedVideos?.[companyId] ?? [])
    .slice(0, 40);
  const duplicateRiskCount = recentRenderedVideos.filter(
    (item) => item.duplicateRisk?.level === "high" || item.duplicateRisk?.level === "medium",
  ).length;
  const mostRepeatedBackground = (() => {
    const counts = new Map<string, number>();
    for (const item of recentRenderedVideos) {
      if (!item.backgroundId) continue;
      counts.set(item.backgroundId, (counts.get(item.backgroundId) ?? 0) + 1);
    }
    return [...counts.entries()].sort((left, right) => right[1] - left[1])[0] ?? null;
  })();
  const consoleViews: Array<{ id: ConsoleView; label: string; value: string | number }> = [
    { id: "sources", label: "Sources", value: filteredCount },
    { id: "scripts", label: "Scripts", value: cards.length },
    { id: "output", label: "Output", value: activeOutputVideo ? 1 : latestRunRendered },
    {
      id: "daily",
      label: "Daily100",
      value: dailyJob ? `${dailyJob.producedCount}/${dailyJob.targetVideos}` : "idle",
    },
    { id: "library", label: "Library", value: recentRenderedVideos.length },
    { id: "settings", label: "Settings", value: autoProduceMode === "quality" ? "Q5" : "F5" },
  ];

  return (
    <main className="soft-console h-screen overflow-hidden bg-[#fbfaf6] text-neutral-950">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_8%,rgba(13,148,136,0.10),transparent_34%),linear-gradient(rgba(15,23,42,0.045)_1px,transparent_1px)] bg-[length:100%_100%,100%_6px]" />
      <style jsx global>{`
        .soft-console [data-soft-panel] [class~="bg-zinc-950/70"],
        .soft-console [data-soft-panel] [class~="bg-zinc-950/50"],
        .soft-console [data-soft-panel] [class~="bg-black/50"],
        .soft-console [data-soft-panel] [class~="bg-black/40"],
        .soft-console [data-soft-panel] [class~="bg-zinc-900"],
        .soft-console [data-soft-panel] [class~="bg-emerald-400/5"],
        .soft-console [data-soft-panel] [class~="bg-cyan-400/5"] {
          background-color: rgba(255, 255, 255, 0.78) !important;
        }
        .soft-console [data-soft-panel] textarea[class~="bg-black"] {
          background-color: #ffffff !important;
          color: #171717 !important;
        }
        .soft-console [data-soft-panel] [class~="border-zinc-800"],
        .soft-console [data-soft-panel] [class~="border-zinc-900"],
        .soft-console [data-soft-panel] [class~="border-emerald-500/20"] {
          border-color: rgba(23, 23, 23, 0.12) !important;
        }
        .soft-console [data-soft-panel] [class~="text-zinc-100"],
        .soft-console [data-soft-panel] [class~="text-zinc-200"],
        .soft-console [data-soft-panel] [class~="text-zinc-300"] {
          color: #171717 !important;
        }
        .soft-console [data-soft-panel] [class~="text-zinc-400"],
        .soft-console [data-soft-panel] [class~="text-zinc-500"],
        .soft-console [data-soft-panel] [class~="text-zinc-600"] {
          color: #737373 !important;
        }
      `}</style>
      {!systemStarted && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#fbfaf6] px-6">
          <div className="pointer-events-none absolute inset-8 rounded-[2rem] border border-neutral-200" />
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-px w-[min(72vw,720px)] -translate-x-1/2 bg-neutral-200" />
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-[min(62vh,520px)] w-px -translate-y-1/2 bg-neutral-200" />
          <div className="relative max-w-2xl text-center">
            <p className="font-mono text-xs uppercase tracking-[0.32em] text-neutral-400">
              Production console
            </p>
            <h1 className="mt-5 text-5xl font-semibold tracking-[-0.04em] text-neutral-950 md:text-7xl">
              {activeCompany.name}
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-sm leading-6 text-neutral-500 md:text-base">
              A clean workspace for sourcing, scripting, rendering, and reviewing short-form videos.
            </p>
            <button
              onClick={() => setSystemStarted(true)}
              className="mt-10 rounded-full border border-neutral-950 bg-neutral-950 px-8 py-3 text-sm font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-neutral-800"
            >
              Start system
            </button>
          </div>
        </div>
      )}
      <div className="relative flex h-screen min-h-0 flex-col">
        <header className="shrink-0 border-b border-neutral-200 bg-[#fbfaf6]/90 px-5 py-3 shadow-[0_14px_40px_rgba(15,23,42,0.04)] backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <span className="rounded-full border border-neutral-300 bg-white px-3 py-1 font-mono text-xs font-bold uppercase tracking-[0.24em] text-neutral-800">
                  Creator OS
                </span>
                <span className="font-mono text-xs uppercase tracking-[0.2em] text-neutral-400">
                  Minimal console
                </span>
              </div>
              <h1 className="mt-2 truncate text-2xl font-semibold tracking-[-0.03em] text-neutral-950">
                {activeCompany.name} video production
              </h1>
              <p className="mt-1 truncate font-mono text-xs text-neutral-500">
                Saved in {outputDir}/renders
              </p>
            </div>

            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-center gap-2">
              <span
                className={`rounded-full border px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] ${
                  state.kind === "error"
                    ? "border-red-400/50 text-red-300"
                    : state.kind === "loading"
                      ? "border-yellow-400/50 text-yellow-300"
                    : "border-teal-500/50 text-teal-700"
                }`}
              >
                API {state.kind}
              </span>
              <span className="rounded-full border border-neutral-200 bg-white px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-neutral-500">
                Queue {filteredCount}
              </span>
              <span className="rounded-full border border-neutral-200 bg-white px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-neutral-500">
                Run {latestRunRendered}/{latestRunTarget}
              </span>
              {dailyJob && (
                <span
                  className={`rounded-full border px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] ${
                    dailyJob.status === "running"
                      ? "border-cyan-400/50 text-cyan-300"
                      : dailyJob.status === "completed"
                        ? "border-emerald-400/50 text-emerald-300"
                        : dailyJob.status === "failed"
                          ? "border-red-400/50 text-red-300"
                          : "border-yellow-400/50 text-yellow-300"
                  }`}
                >
                  Daily {dailyJob.producedCount}/{dailyJob.targetVideos}
                </span>
              )}
              {latestProgress && (
                <span
                  className={`max-w-md truncate rounded-full border px-3 py-1 font-mono text-[11px] uppercase tracking-[0.12em] ${consoleStageClass(
                    latestProgress.stage,
                  )}`}
                >
                  {latestProgress.stage}: {latestProgress.message}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <select
                value={companyId}
                onChange={(event) => setCompanyId(event.target.value as CompanyId)}
                className="h-10 rounded-full border border-neutral-200 bg-white px-4 font-mono text-xs text-neutral-900 outline-none transition focus:border-neutral-950"
              >
                {COMPANY_OPTIONS.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.name}
                  </option>
                ))}
              </select>
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className="h-10 rounded-full border border-neutral-200 bg-white px-4 font-mono text-xs text-neutral-900 outline-none transition focus:border-neutral-950"
              >
                {[
                  "new",
                  "generated",
                  "rendered",
                  "bridge-rejected",
                  "rejected",
                  "published",
                  "expired",
                ].map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              <select
                value={autoProduceMode}
                onChange={(event) => setAutoProduceMode(event.target.value as AutoProduceMode)}
                disabled={state.kind === "loading"}
                className="h-10 rounded-full border border-teal-500/30 bg-teal-50 px-4 font-mono text-xs font-bold uppercase tracking-[0.12em] text-teal-800 outline-none transition disabled:opacity-50"
                title="Fast5 renders at 30fps with B-roll off. Quality5 allows selected B-roll and more script backups."
              >
                <option value="fast">Fast5</option>
                <option value="quality">Quality5</option>
              </select>
              <button
                onClick={() => {
                  setState({ kind: "loading", message: "Scanning providers" });
                  fetch("/api/discovery/scan", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ resetQueue: true }),
                  })
                    .then(async (res) => {
                      const data = await res.json();
                      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
                      setAutoProduceSummary(null);
                      setScanSummary(JSON.stringify(data, null, 2));
                      await loadQueue();
                      setState({ kind: "idle" });
                    })
                    .catch((error) =>
                      setState({
                        kind: "error",
                        message: error instanceof Error ? error.message : String(error),
                      }),
                    );
                }}
                disabled={state.kind === "loading"}
                className="h-10 rounded-full bg-neutral-950 px-5 font-mono text-xs font-black uppercase tracking-[0.14em] text-white transition hover:bg-neutral-800 disabled:opacity-50"
              >
                Refresh Scan
              </button>
              <button
                onClick={() => void loadQueue()}
                className="h-10 rounded-full border border-neutral-200 bg-white px-4 font-mono text-xs font-bold uppercase tracking-[0.14em] text-neutral-700 transition hover:border-neutral-400"
              >
                Reload
              </button>
              <button
                onClick={() => void runAutoProduceBatch()}
                disabled={state.kind === "loading"}
                className="h-10 rounded-full border border-teal-500 px-4 font-mono text-xs font-black uppercase tracking-[0.14em] text-teal-700 transition hover:bg-teal-50 disabled:opacity-50"
              >
                {autoProduceMode === "quality" ? "Quality5" : "Fast5"}
              </button>
              <button
                onClick={() => void startDaily100()}
                disabled={dailyJobBusy || dailyJobRunning}
                className="h-10 rounded-full border border-sky-500 px-4 font-mono text-xs font-black uppercase tracking-[0.14em] text-sky-700 transition hover:bg-sky-50 disabled:opacity-50"
                title="Production100: compact 55-70s final renders with required B-roll and ready checks until 100 videos are produced."
              >
                Daily100
              </button>
              {dailyJobRunning && (
                <button
                  onClick={() => void setDaily100RenderPaused(!dailyJob?.renderPaused)}
                  disabled={dailyJobBusy}
                  className={`h-10 rounded border px-4 font-mono text-xs font-black uppercase tracking-[0.14em] transition disabled:opacity-50 ${
                    dailyJob?.renderPaused
                      ? "border-yellow-400/70 text-yellow-300 hover:bg-yellow-400/10"
                      : "border-cyan-400/60 text-cyan-300 hover:bg-cyan-400/10"
                  }`}
                  title={
                    dailyJob?.renderPaused
                      ? "Resume Daily100 render worker."
                      : "Pause only the Daily100 render worker so manual Render MP4 can use the render slot. Source/script/prepare workers keep running."
                  }
                >
                  {dailyJob?.renderPaused ? "Resume Render" : "Pause Render"}
                </button>
              )}
              {dailyJobRunning && (
                <button
                  onClick={() => void stopDaily100()}
                  disabled={dailyJobBusy}
                  className="h-10 rounded border border-red-400/60 px-4 font-mono text-xs font-black uppercase tracking-[0.14em] text-red-300 transition hover:bg-red-400/10 disabled:opacity-50"
                >
                  Stop
                </button>
              )}
              <Link
                href="/"
                className="h-10 rounded-full border border-neutral-200 bg-white px-4 py-3 font-mono text-xs font-bold uppercase tracking-[0.14em] text-neutral-700 transition hover:border-neutral-400"
              >
                Manual
              </Link>
            </div>
          </div>
          {state.kind === "error" && (
            <div className="mt-3 rounded border border-red-400/40 bg-red-500/10 px-3 py-2 font-mono text-xs text-red-200">
              {state.message}
            </div>
          )}
          {dailyJob && activeConsoleView !== "daily" && (
            <div className="mt-3 rounded border border-cyan-400/30 bg-cyan-400/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-cyan-400/40 px-2 py-1 font-mono text-[11px] font-black uppercase tracking-[0.18em] text-cyan-300">
                      Daily100 {dailyJob.status}
                    </span>
                    <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-500">
                      {dailyJob.productionMode === "quality" && dailyJob.renderQuality === "draft"
                        ? "Production100"
                        : dailyJob.productionMode === "quality"
                          ? "Quality5"
                          : "Fast5"}{" "}
                      · {dailyJob.renderQuality ?? "draft"} render · batch{" "}
                      {dailyJob.currentBatch}/{dailyJob.maxBatches}
                    </span>
                    {dailyJob.bottleneckStage && (
                      <span className="rounded border border-cyan-400/30 px-2 py-1 font-mono text-[11px] uppercase tracking-[0.14em] text-cyan-200">
                        bottleneck {dailyJob.bottleneckStage}
                      </span>
                    )}
                    {dailyJob.stopRequested && (
                      <span className="rounded border border-yellow-400/40 px-2 py-1 font-mono text-[11px] uppercase tracking-[0.14em] text-yellow-300">
                        stopping after current batch
                      </span>
                    )}
                    {dailyJob.renderPaused && (
                      <span className="rounded border border-yellow-400/40 px-2 py-1 font-mono text-[11px] uppercase tracking-[0.14em] text-yellow-300">
                        render paused
                      </span>
                    )}
                  </div>
                  <p className="mt-2 truncate font-mono text-xs text-zinc-400">
                    {dailyJob.lastMessage ?? latestDailyEvent?.message ?? "Waiting for next batch"}
                  </p>
                  {latestDailyEvent && (
                    <div className="mt-2 flex min-w-0 gap-2 text-[11px]">
                      <span
                        className={`shrink-0 rounded border px-2 py-1 font-mono uppercase tracking-[0.12em] ${dailyStageClass(
                          latestDailyEvent.stage,
                        )}`}
                      >
                        {latestDailyEvent.stage}
                      </span>
                      <span className="min-w-0 truncate text-zinc-500">
                        {latestDailyEvent.batch ? `batch ${latestDailyEvent.batch} · ` : ""}
                        {latestDailyEvent.title ? `${latestDailyEvent.title} · ` : ""}
                        {latestDailyEvent.message}
                      </span>
                    </div>
                  )}
                </div>
                <div className="grid min-w-[260px] gap-1 font-mono text-[11px] uppercase tracking-[0.12em] text-zinc-400">
                  <div className="flex justify-between gap-3">
                    <span>Produced</span>
                    <span className="text-cyan-200">
                      {dailyJob.producedCount}/{dailyJob.targetVideos} · {dailyJobPercent}%
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded bg-zinc-900">
                    <div
                      className="h-full rounded bg-cyan-400 transition-all"
                      style={{ width: `${dailyJobPercent}%` }}
                    />
                  </div>
                  <div className="flex justify-between gap-3 text-zinc-500">
                    <span>Ready {dailyJob.readyToPostCount}</span>
                    <span>Viral {dailyJob.viralCandidateCount}</span>
                    <span>Failed batches {dailyJob.failedBatchCount}</span>
                  </div>
                  <div className="flex justify-between gap-3 text-zinc-500">
                    <span>ETA {typeof dailyJob.etaMinutes === "number" ? `${dailyJob.etaMinutes}m` : "--"}</span>
                    <span>Avg {typeof dailyJob.averageRenderMinutes === "number" ? `${dailyJob.averageRenderMinutes}m` : "--"}</span>
                    <span>Prepared {dailyJob.preparedQueueCount}</span>
                    <span>RenderQ {dailyJob.renderQueueCount}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-[10px] text-zinc-600">
                    <span>S {dailyJob.queueDepths?.source ?? 0}</span>
                    <span>Script {dailyJob.queueDepths?.script ?? 0}</span>
                    <span>Prep {dailyJob.queueDepths?.prepare ?? 0}</span>
                    <span>Render {dailyJob.queueDepths?.render ?? 0}</span>
                    <span>Upload {dailyJob.queueDepths?.upload ?? 0}</span>
                  </div>
                  {dailyJob.failureSummary.length > 0 && (
                    <p className="truncate text-zinc-500">
                      Main issue: {dailyJob.failureSummary[0].stage} x{dailyJob.failureSummary[0].count} ·{" "}
                      {dailyJob.failureSummary[0].sample}
                    </p>
                  )}
                  {recentRenderedVideos.length > 0 && (
                    <p className="truncate text-cyan-500/80">
                      Diversity: {duplicateRiskCount} risk / {recentRenderedVideos.length} recent
                      {mostRepeatedBackground
                        ? ` · top bg ${mostRepeatedBackground[0]} x${mostRepeatedBackground[1]}`
                        : ""}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </header>

        <section className="min-h-0 flex-1 overflow-hidden px-4 py-4">
          <aside
            data-soft-panel
            className={`${activeConsoleView === "sources" ? "flex" : "hidden"} h-full w-full min-w-0 flex-col overflow-hidden rounded-[1.5rem] border border-neutral-200 bg-white/80 shadow-[0_20px_80px_rgba(15,23,42,0.06)]`}
          >
            <div className="border-b border-emerald-500/20 p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-mono text-xs font-black uppercase tracking-[0.24em] text-emerald-300">
                    Source Pipeline
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Live candidates from scan, web, Reddit, and future sources.
                  </p>
                </div>
                <span className="rounded border border-zinc-800 px-2 py-1 font-mono text-xs text-zinc-400">
                  {filteredCount}
                </span>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-3">
              <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                {queue.map((entry) => {
                  const score = Math.round(entry.scores.compositeScore[companyId] ?? 0);
                  const selected = selectedEntry?.candidate.id === entry.candidate.id;
                  const renderedCount =
                    entry.renderedVideos?.[companyId]?.length ??
                    Object.keys(entry.renderUrls?.[companyId] ?? {}).length;
                  return (
                    <article
                      key={entry.candidate.id}
                      onClick={() => setSelectedEntry(entry)}
                      className={`group cursor-pointer rounded-lg border p-3 transition ${
                        selected
                          ? "border-emerald-400/70 bg-emerald-400/10 shadow-[0_0_28px_rgba(16,185,129,0.12)]"
                          : "border-zinc-800 bg-zinc-950/70 hover:border-emerald-500/40"
                      }`}
                    >
                      <div className="mb-3 flex flex-wrap items-center gap-2">
                        <span className="rounded bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-300">
                          {sourceLabel(entry)}
                        </span>
                        <span className="rounded bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-400">
                          {entry.statusByCompany[companyId]}
                        </span>
                        <span className="rounded bg-emerald-400 px-2 py-1 font-mono text-[11px] font-black text-black">
                          {score}
                        </span>
                        <span
                          className={`rounded border px-2 py-1 font-mono text-[11px] ${consoleGradeClass(
                            entry.scores.materialGrade,
                          )}`}
                        >
                          {entry.scores.materialGrade ?? "?"} material
                        </span>
                        {entry.scores.placementTier && (
                          <span className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-300">
                            tier {entry.scores.placementTier}
                          </span>
                        )}
                        {entry.candidate.platform === "web" && (
                          <span
                            className={`rounded border px-2 py-1 font-mono text-[11px] ${sourceVerificationClass(
                              entry.candidate.sourceContext.verificationLevel,
                            )}`}
                            title={entry.candidate.sourceContext.verificationReason}
                          >
                            {sourceVerificationLabel(entry.candidate.sourceContext.verificationLevel)}
                          </span>
                        )}
                        {entry.scores.brandSafety && entry.scores.brandSafety !== "safe" && (
                          <span className="rounded border border-red-400/40 bg-red-500/20 px-2 py-1 font-mono text-[11px] font-bold text-red-200">
                            brand review
                          </span>
                        )}
                        {renderedCount > 0 && (
                          <span className="rounded border border-emerald-400/40 bg-emerald-400/10 px-2 py-1 font-mono text-[11px] text-emerald-300">
                            {renderedCount} video
                          </span>
                        )}
                      </div>
                      <h2 className="line-clamp-2 text-sm font-black leading-5 text-zinc-100">
                        {cleanDisplayText(entry.candidate.title) || "Untitled source"}
                      </h2>
                      {entry.candidate.sourceContext.query && (
                        <p className="mt-2 truncate font-mono text-[11px] text-zinc-600">
                          Query: {entry.candidate.sourceContext.query}
                        </p>
                      )}
                      <p className="mt-3 line-clamp-3 whitespace-pre-wrap text-xs leading-5 text-zinc-400">
                        {cleanDisplayText(entry.candidate.text)}
                      </p>
                      <p className="mt-3 line-clamp-2 text-[11px] leading-4 text-zinc-600">
                        {entry.scores.reasons[companyId]}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          onClick={(event) => {
                            event.stopPropagation();
                            void generateScripts(entry, true);
                          }}
                          className="rounded bg-emerald-400 px-3 py-2 font-mono text-[11px] font-black uppercase tracking-[0.12em] text-black"
                        >
                          Generate
                        </button>
                        <a
                          href={entry.candidate.url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(event) => event.stopPropagation()}
                          className="rounded border border-zinc-700 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-300"
                        >
                          Open
                        </a>
                        <button
                          onClick={(event) => {
                            event.stopPropagation();
                            void fetch("/api/discovery/decision", {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                candidateId: entry.candidate.id,
                                companyId,
                                decision: "rejected",
                                reason: "manual reject",
                              }),
                            }).then(() => loadQueue());
                          }}
                          className="rounded border border-zinc-800 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-500"
                        >
                          Reject
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </aside>

          <section
            data-soft-panel
            className={`${activeConsoleView === "scripts" ? "flex" : "hidden"} h-full w-full min-w-0 flex-col overflow-hidden rounded-[1.5rem] border border-neutral-200 bg-white/80 shadow-[0_20px_80px_rgba(15,23,42,0.06)]`}
          >
            <div className="border-b border-emerald-500/20 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-black uppercase tracking-[0.24em] text-emerald-300">
                    Script Workbench
                  </p>
                  <h2 className="mt-2 truncate text-lg font-black">
                    {cleanDisplayText(selectedEntry?.candidate.title) || "No candidate selected"}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-xs text-zinc-500">{selectedReason}</p>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-2">
                  <span className="rounded border border-zinc-800 px-2 py-1 font-mono text-[11px] text-zinc-400">
                    score {selectedScore ?? "--"}
                  </span>
                  <span
                    className={`rounded border px-2 py-1 font-mono text-[11px] ${consoleGradeClass(
                      selectedEntry?.scores.materialGrade,
                    )}`}
                  >
                    {selectedEntry?.scores.materialGrade ?? "?"} material
                  </span>
                  <span className="rounded border border-zinc-800 px-2 py-1 font-mono text-[11px] text-zinc-400">
                    words {activeScriptWords || "--"}
                  </span>
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-auto p-4">
              {bridgeWarning && (
                <div className="mb-4 rounded border border-yellow-400/40 bg-yellow-400/10 px-3 py-2 text-xs text-yellow-100">
                  {bridgeWarning}
                </div>
              )}
              {cards.length === 0 ? (
                <div className="flex min-h-[360px] flex-col items-center justify-center rounded-lg border border-dashed border-zinc-800 bg-zinc-950/50 p-8 text-center">
                  <p className="font-mono text-xs uppercase tracking-[0.24em] text-zinc-600">
                    {bridgeWarning ? "Source skipped" : "Waiting for script variants"}
                  </p>
                  <p className="mt-3 max-w-md text-sm leading-6 text-zinc-500">
                    {bridgeWarning
                      ? "This candidate did not enter script generation. Choose another source from the pipeline."
                      : "Select a source on the left, then generate. Auto Produce will also populate the output panel as videos finish."}
                  </p>
                </div>
              ) : (
                <div className="grid gap-4 xl:grid-cols-2">
                  {cards.map((card, index) => {
                    const previewLabel =
                      card.preview.kind === "loading"
                        ? `${card.preview.stage} ${Math.round(card.preview.progress * 100)}%`
                        : card.preview.kind;
                    const renderLabel =
                      card.render.kind === "rendering"
                        ? `${card.render.stage} ${Math.round(card.render.progress * 100)}%`
                        : card.render.kind;
                    const renderedAt = card.render.kind === "rendered" ? card.render.at : null;
                    return (
                      <article
                        key={card.variant.id}
                        className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-4"
                      >
                        <div className="mb-3 flex flex-wrap items-center gap-2">
                          <span className="rounded border border-emerald-400/40 bg-emerald-400/10 px-2 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-emerald-300">
                            {card.variant.title}
                          </span>
                          <span className="rounded bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-400">
                            B-roll {card.variant.enableBroll ? "on" : "off"}
                          </span>
                          {card.variant.recommended && (
                            <span className="rounded bg-emerald-400 px-2 py-1 font-mono text-[11px] font-black text-black">
                              best
                            </span>
                          )}
                          <span className="rounded bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-500">
                            preview {previewLabel}
                          </span>
                          <span className="rounded bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-500">
                            render {renderLabel}
                          </span>
                        </div>
                        <textarea
                          value={card.variant.script}
                          onChange={(event) =>
                            setCards((current) =>
                              current.map((item) =>
                                item.variant.id === card.variant.id
                                  ? {
                                      ...item,
                                      variant: { ...item.variant, script: event.target.value },
                                      preview: { kind: "idle" },
                                      render: { kind: "idle" },
                                    }
                                  : item,
                              ),
                            )
                          }
                          spellCheck={false}
                          className="h-52 w-full resize-y rounded border border-zinc-800 bg-black p-3 font-mono text-xs leading-5 text-zinc-100 outline-none transition focus:border-emerald-400"
                        />
                        {(card.variant.caption || card.variant.dmTemplate) && (
                          <div className="mt-3 grid gap-3 md:grid-cols-2">
                            {card.variant.caption && (
                              <div className="rounded border border-zinc-800 bg-black/50 p-3">
                                <div className="mb-2 flex items-center justify-between gap-2">
                                  <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-zinc-500">
                                    Caption
                                  </p>
                                  <button
                                    onClick={() => {
                                      void navigator.clipboard.writeText(card.variant.caption ?? "");
                                      setCopyValue(`${card.variant.id}-caption`);
                                    }}
                                    className="rounded border border-zinc-700 px-2 py-1 font-mono text-[11px] text-zinc-300"
                                  >
                                    {copyValue === `${card.variant.id}-caption` ? "Copied" : "Copy"}
                                  </button>
                                </div>
                                <pre className="max-h-28 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-zinc-400">
                                  {card.variant.caption}
                                </pre>
                              </div>
                            )}
                            {card.variant.dmTemplate && (
                              <div className="rounded border border-zinc-800 bg-black/50 p-3">
                                <div className="mb-2 flex items-center justify-between gap-2">
                                  <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-zinc-500">
                                    DM
                                  </p>
                                  <button
                                    onClick={() => {
                                      void navigator.clipboard.writeText(card.variant.dmTemplate ?? "");
                                      setCopyValue(`${card.variant.id}-dm`);
                                    }}
                                    className="rounded border border-zinc-700 px-2 py-1 font-mono text-[11px] text-zinc-300"
                                  >
                                    {copyValue === `${card.variant.id}-dm` ? "Copied" : "Copy"}
                                  </button>
                                </div>
                                <pre className="max-h-28 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-zinc-400">
                                  {card.variant.dmTemplate}
                                </pre>
                              </div>
                            )}
                          </div>
                        )}
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            onClick={() => void generatePreview(card.variant, index)}
                            disabled={card.preview.kind === "loading"}
                            className="rounded bg-emerald-400 px-3 py-2 font-mono text-[11px] font-black uppercase tracking-[0.12em] text-black disabled:opacity-50"
                          >
                            Preview
                          </button>
                          <button
                            onClick={() => void renderVariant(card.variant.id)}
                            disabled={
                              card.preview.kind !== "ready" ||
                              card.render.kind === "rendering" ||
                              activeRenderVariantId !== null
                            }
                            className="rounded border border-emerald-400/70 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-emerald-300 disabled:opacity-40"
                          >
                            Render MP4
                          </button>
                          {renderedAt !== null && selectedEntry && (
                            <>
                              <button
                                onClick={() =>
                                  setSelectedOutputVideo({
                                    variantId: card.variant.id,
                                    renderUrl: createRenderFileUrl(companyId, card.variant.id),
                                    postTextUrl: createRenderPostTextFileUrl(companyId, card.variant.id),
                                    title: card.variant.title,
                                    caption: card.variant.caption,
                                    dmTemplate: card.variant.dmTemplate,
                                    renderedAt: new Date(renderedAt).toISOString(),
                                    candidateId: selectedEntry.candidate.id,
                                    sourceUrl: selectedEntry.candidate.url,
                                    outputSource: "manual render",
                                  })
                                }
                                className="rounded border border-emerald-400/70 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-emerald-300"
                              >
                                Show in preview
                              </button>
                              <a
                                href={createRenderFileUrl(companyId, card.variant.id)}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded border border-zinc-700 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-300"
                              >
                                Open video
                              </a>
                              <a
                                href={createRenderPostTextFileUrl(companyId, card.variant.id)}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded border border-zinc-700 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-300"
                              >
                                Caption/DM file
                              </a>
                            </>
                          )}
                          <button
                            onClick={() => {
                              void navigator.clipboard.writeText(card.variant.script);
                              setCopyValue(`${card.variant.id}-script`);
                            }}
                            className="rounded border border-zinc-700 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-300"
                          >
                            {copyValue === `${card.variant.id}-script` ? "Copied" : "Copy script"}
                          </button>
                          {card.preview.kind === "error" && (
                            <span className="rounded border border-red-400/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                              {card.preview.message}
                            </span>
                          )}
                          {card.render.kind === "error" && (
                            <span className="rounded border border-red-400/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                              {card.render.message}
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
              {scanSummary && (
                <details className="mt-4 rounded-lg border border-zinc-800 bg-black/50 p-3">
                  <summary className="cursor-pointer font-mono text-xs font-bold uppercase tracking-[0.16em] text-zinc-500">
                    Debug JSON
                  </summary>
                  <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-zinc-500">
                    {scanSummary}
                  </pre>
                </details>
              )}
            </div>
          </section>

          <aside
            data-soft-panel
            className={`${activeConsoleView === "output" ? "flex" : "hidden"} h-full w-full min-w-0 flex-col overflow-hidden rounded-[1.5rem] border border-neutral-200 bg-white/80 shadow-[0_20px_80px_rgba(15,23,42,0.06)]`}
          >
            <div className="border-b border-emerald-500/20 p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-mono text-xs font-black uppercase tracking-[0.24em] text-emerald-300">
                    Output Preview
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Preview, caption, DM, Drive status, and post readiness.
                  </p>
                </div>
                {activeOutputVideo && (
                  <span
                    className={`rounded border px-2 py-1 font-mono text-[11px] ${publishStatusClass(
                      activeOutputVideo.readyToPost,
                      activeOutputVideo.publishScore,
                    )}`}
                  >
                    {publishStatusLabel(activeOutputVideo.readyToPost, activeOutputVideo.publishScore)}
                  </span>
                )}
              </div>
            </div>
            <div className="grid min-h-0 flex-1 content-start gap-4 overflow-auto p-4 lg:grid-cols-[320px_minmax(0,1fr)_minmax(360px,0.85fr)]">
              <div className="mx-auto max-w-[270px] overflow-hidden rounded-[2rem] border border-zinc-800 bg-zinc-950 p-2 shadow-[0_0_42px_rgba(16,185,129,0.12)]">
                <div className="aspect-[9/16] overflow-hidden rounded-[1.5rem] border border-zinc-900 bg-black">
                  {activeOutputVideo ? (
                    <video
                      src={activeOutputVideo.renderUrl}
                      controls
                      preload="metadata"
                      className="h-full w-full bg-black object-cover"
                    />
                  ) : firstCard?.preview.kind === "ready" ? (
                    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                      <p className="font-mono text-xs uppercase tracking-[0.22em] text-emerald-300">
                        Preview ready
                      </p>
                      <p className="mt-3 text-xs leading-5 text-zinc-500">
                        Render a variant to create a local MP4 for this output slot.
                      </p>
                    </div>
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                      <p className="font-mono text-xs uppercase tracking-[0.22em] text-zinc-600">
                        No video selected
                      </p>
                      <p className="mt-3 text-xs leading-5 text-zinc-600">
                        Auto Produce results and rendered source videos show here.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {activeOutputVideo && (
                <div className="space-y-3">
                  <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
                    <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-zinc-500">
                      Active file · {activeOutputVideo.outputSource}
                    </p>
                    <p className="mt-2 break-all font-mono text-xs text-zinc-300">
                      {truncateMiddle(activeOutputVideo.variantId, 52)}
                    </p>
                    {(activeOutputVideo.keyword ||
                      typeof activeOutputVideo.scriptScore === "number" ||
                      typeof activeOutputVideo.viralPotentialScore === "number" ||
                      activeOutputVideo.visualBeats ||
                      activeOutputVideo.captionCoverage ||
                      typeof activeOutputVideo.profileSlot === "number" ||
                      typeof activeOutputVideo.creativeDiversityScore === "number") && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {activeOutputVideo.keyword && (
                          <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 font-mono text-[10px] font-black uppercase tracking-[0.14em] text-emerald-200">
                            {activeOutputVideo.keyword}
                          </span>
                        )}
                        {typeof activeOutputVideo.scriptScore === "number" && (
                          <span className="rounded border border-zinc-700 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">
                            script {activeOutputVideo.scriptScore}
                          </span>
                        )}
                        {typeof activeOutputVideo.firstThreeSecondsScore === "number" && (
                          <span className="rounded border border-pink-500/30 bg-pink-500/10 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-pink-100">
                            first3 {activeOutputVideo.firstThreeSecondsScore}
                          </span>
                        )}
                        {typeof activeOutputVideo.socialResponseScore === "number" && (
                          <span className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-sky-100">
                            social {activeOutputVideo.socialResponseScore}
                          </span>
                        )}
                        {typeof activeOutputVideo.viralPotentialScore === "number" && (
                          <span
                            className={`rounded border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] ${
                              activeOutputVideo.viralCandidate
                                ? "border-green-500/40 bg-green-500/10 text-green-200"
                                : "border-yellow-500/40 bg-yellow-500/10 text-yellow-100"
                            }`}
                          >
                            viral {activeOutputVideo.viralPotentialScore}
                          </span>
                        )}
                        {activeOutputVideo.visualBeats && (
                          <span className="rounded border border-blue-500/30 bg-blue-500/10 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-blue-100">
                            visuals {activeOutputVideo.visualBeats.resolved}/{activeOutputVideo.visualBeats.planned}
                            {activeOutputVideo.visualBeats.fallbackCards > 0
                              ? ` · cards ${activeOutputVideo.visualBeats.fallbackCards}`
                              : ""}
                            {typeof activeOutputVideo.visualBeats.openingVisualScore === "number"
                              ? ` · open ${activeOutputVideo.visualBeats.openingVisualScore}`
                              : ""}
                            {typeof activeOutputVideo.visualBeats.visualDiversityScore === "number"
                              ? ` · div ${activeOutputVideo.visualBeats.visualDiversityScore}`
                              : ""}
                            {typeof activeOutputVideo.visualBeats.maxVisualGapSeconds === "number"
                              ? ` · gap ${Math.round(activeOutputVideo.visualBeats.maxVisualGapSeconds)}s`
                              : ""}
                          </span>
                        )}
                        {activeOutputVideo.renderFrameQa && (
                          <span className="rounded border border-violet-500/30 bg-violet-500/10 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-violet-100">
                            qa {activeOutputVideo.renderFrameQa.qaScore}
                          </span>
                        )}
                        {activeOutputVideo.captionCoverage && (
                          <span
                            className={`rounded border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] ${
                              activeOutputVideo.captionCoverage.coveragePercent >= 99
                                ? "border-green-500/30 bg-green-500/10 text-green-200"
                                : "border-red-500/40 bg-red-500/10 text-red-100"
                            }`}
                          >
                            captions {activeOutputVideo.captionCoverage.coveragePercent}%
                          </span>
                        )}
                        {typeof activeOutputVideo.profileSlot === "number" && (
                          <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-cyan-100">
                            skin {activeOutputVideo.profileSlot + 1}
                            {activeOutputVideo.captionPreset ? ` · ${activeOutputVideo.captionPreset}` : ""}
                          </span>
                        )}
                        {activeOutputVideo.backgroundId && (
                          <span className="rounded border border-zinc-700 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">
                            bg {activeOutputVideo.backgroundId}
                          </span>
                        )}
                        {typeof activeOutputVideo.creativeDiversityScore === "number" && (
                          <span
                            className={`rounded border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] ${
                              activeOutputVideo.duplicateRisk?.level === "high"
                                ? "border-red-500/40 bg-red-500/10 text-red-100"
                                : activeOutputVideo.duplicateRisk?.level === "medium"
                                  ? "border-yellow-500/40 bg-yellow-500/10 text-yellow-100"
                                  : "border-green-500/30 bg-green-500/10 text-green-200"
                            }`}
                          >
                            diversity {activeOutputVideo.creativeDiversityScore}
                            {activeOutputVideo.brollStyle ? ` · ${activeOutputVideo.brollStyle}` : ""}
                          </span>
                        )}
                        {activeOutputVideo.publishingQueuedStatus && (
                          <span
                            className={`rounded border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] ${publishingQueueClass(
                              activeOutputVideo.publishingQueuedStatus,
                            )}`}
                          >
                            {publishingQueueLabel(activeOutputVideo.publishingQueuedStatus)}
                          </span>
                        )}
                      </div>
                    )}
                    {(activeOutputVideo.visualBeats?.brollStyleWarnings?.length ?? 0) > 0 && (
                      <div className="mt-2 rounded border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-[11px] leading-4 text-yellow-100">
                        B-roll: {activeOutputVideo.visualBeats?.brollStyleWarnings?.slice(0, 3).join(" · ")}
                      </div>
                    )}
                    {(activeOutputVideo.visualBeats?.openingVisualWarnings?.length ?? 0) > 0 && (
                      <div className="mt-2 rounded border border-pink-500/30 bg-pink-500/10 px-3 py-2 text-[11px] leading-4 text-pink-100">
                        Opening visual: {activeOutputVideo.visualBeats?.openingVisualWarnings?.slice(0, 3).join(" · ")}
                      </div>
                    )}
                    {(activeOutputVideo.visualBeats?.visualDiversityWarnings?.length ?? 0) > 0 && (
                      <div className="mt-2 rounded border border-fuchsia-500/30 bg-fuchsia-500/10 px-3 py-2 text-[11px] leading-4 text-fuchsia-100">
                        Visual diversity: {activeOutputVideo.visualBeats?.visualDiversityWarnings?.slice(0, 3).join(" · ")}
                      </div>
                    )}
                    {(activeOutputVideo.renderFrameQa?.issues.length ?? 0) > 0 && (
                      <div className="mt-2 rounded border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-[11px] leading-4 text-violet-100">
                        Render QA: {activeOutputVideo.renderFrameQa?.issues.slice(0, 3).join(" · ")}
                      </div>
                    )}
                    {(activeOutputVideo.duplicateRisk?.reasons.length ?? 0) > 0 && (
                      <div className="mt-2 rounded border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-[11px] leading-4 text-cyan-100">
                        Creative: {activeOutputVideo.duplicateRisk?.reasons.slice(0, 3).join(" · ")}
                      </div>
                    )}
                    {(activeOutputVideo.scriptIssues?.length ?? 0) > 0 && (
                      <div className="mt-2 rounded border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-[11px] leading-4 text-yellow-100">
                        {activeOutputVideo.scriptIssues?.slice(0, 2).join(" ")}
                      </div>
                    )}
                    {activeOutputVideo.metadataWarning && (
                      <div className="mt-2 rounded border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-[11px] leading-4 text-yellow-100">
                        {activeOutputVideo.metadataWarning}
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <a
                        href={activeOutputVideo.renderUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded bg-emerald-400 px-3 py-2 font-mono text-[11px] font-black uppercase tracking-[0.12em] text-black"
                      >
                        Open video
                      </a>
                      <a
                        href={activeOutputVideo.postTextUrl ?? createRenderPostTextFileUrl(companyId, activeOutputVideo.variantId)}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded border border-zinc-700 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-300"
                      >
                        Caption/DM file
                      </a>
                      {activeOutputVideo.sourceUrl && (
                        <a
                          href={activeOutputVideo.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded border border-zinc-700 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-300"
                        >
                          Source
                        </a>
                      )}
                      {activeOutputVideo.driveWebViewLink && (
                        <a
                          href={activeOutputVideo.driveWebViewLink}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded border border-emerald-400/60 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-emerald-300"
                        >
                          Drive
                        </a>
                      )}
                      <button
                        onClick={() =>
                          void retryDriveUpload({
                            ...activeOutputVideo,
                            sourceUrl: activeOutputVideo.sourceUrl,
                          })
                        }
                        className="rounded border border-zinc-700 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-300"
                      >
                        Retry Drive
                      </button>
                    </div>
                    <div
                      className={`mt-3 rounded border px-3 py-2 text-xs ${driveStatusClass(
                        activeOutputVideo.driveUploadStatus,
                      )}`}
                    >
                      {driveStatusLabel(activeOutputVideo.driveUploadStatus)}
                      {activeOutputVideo.driveUploadError ? `: ${activeOutputVideo.driveUploadError}` : ""}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid gap-3">
                <section className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-zinc-500">
                      Caption
                    </p>
                    <button
                      onClick={() => {
                        void navigator.clipboard.writeText(activeCaption);
                        setCopyValue("output-caption");
                      }}
                      disabled={!activeCaption}
                      className="rounded border border-zinc-700 px-2 py-1 font-mono text-[11px] text-zinc-300 disabled:opacity-40"
                    >
                      {copyValue === "output-caption" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <pre className="max-h-44 min-h-24 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-zinc-400">
                    {activeCaption || "No caption yet."}
                  </pre>
                </section>
                <section className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-zinc-500">
                      DM Template
                    </p>
                    <button
                      onClick={() => {
                        void navigator.clipboard.writeText(activeDm);
                        setCopyValue("output-dm");
                      }}
                      disabled={!activeDm}
                      className="rounded border border-zinc-700 px-2 py-1 font-mono text-[11px] text-zinc-300 disabled:opacity-40"
                    >
                      {copyValue === "output-dm" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <pre className="max-h-56 min-h-28 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-zinc-400">
                    {activeDm || "No DM template yet."}
                  </pre>
                </section>
              </div>

              {autoProduceSummary && (
                <section className="rounded-lg border border-emerald-500/20 bg-emerald-400/5 p-3 lg:col-span-2">
                  <p className="font-mono text-[11px] font-black uppercase tracking-[0.22em] text-emerald-300">
                    Latest Auto Produce
                  </p>
                  <p className="mt-2 text-sm text-zinc-300">
                    {autoProduceSummary.rendered.length}/{autoProduceSummary.targetRenders ?? 5} videos.
                    {autoProduceSummary.remainingRenders
                      ? ` ${autoProduceSummary.remainingRenders} still need better sources or successful renders.`
                      : " Complete."}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-zinc-500">
                    Considered {autoProduceSummary.considered}. Scan rounds{" "}
                    {autoProduceSummary.scanRounds ?? (autoProduceSummary.scanned ? 1 : 0)}. Weak
                    verified {autoProduceSummary.weakVerifiedCount ?? 0}. Render retries{" "}
                    {autoProduceSummary.renderRetries?.length ?? 0}.
                    {autoProduceSummary.driveUploads
                      ? ` Drive uploaded ${autoProduceSummary.driveUploads.uploadedCount}/${autoProduceSummary.rendered.length}.`
                      : ""}
                    {autoProduceSummary.rendered.length > 0
                      ? ` Viral candidates ${autoProduceSummary.rendered.filter((item) => item.viralCandidate).length}/${autoProduceSummary.rendered.length}.`
                      : ""}
                    {autoProduceSummary.timeBudget
                      ? ` Time ${autoProduceSummary.timeBudget.elapsedMinutes}/${autoProduceSummary.timeBudget.runLimitMinutes} min. Script ${autoProduceSummary.timeBudget.scriptMinutes}m, generate ${autoProduceSummary.timeBudget.generateMinutes}m, render ${autoProduceSummary.timeBudget.renderMinutes}m.`
                      : ""}
                    {autoProduceSummary.timeoutStage
                      ? ` Timeout stage: ${autoProduceSummary.timeoutStage}.`
                      : ""}
                    {typeof autoProduceSummary.preparedButNotRenderedCount === "number"
                      ? ` Prepared not rendered ${autoProduceSummary.preparedButNotRenderedCount}.`
                      : ""}
                  </p>
                  {autoProduceSummary.rendered.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {autoProduceSummary.rendered.map((item) => (
                        <div
                          key={`${item.candidateId}-${item.variantId}`}
                          className="rounded border border-zinc-800 bg-black/40 p-2"
                        >
                          <p className="truncate text-xs font-bold text-zinc-200">
                            {item.title ?? item.variantId}
                          </p>
                          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-600">
                            {typeof item.renderFps === "number"
                              ? `${item.renderFps.toFixed(1)} fps`
                              : "fps unchecked"}
                            {item.keyword ? ` · ${item.keyword}` : ""}
                            {typeof item.scriptScore === "number" ? ` · script ${item.scriptScore}` : ""}
                            {typeof item.firstThreeSecondsScore === "number" ? ` · first3 ${item.firstThreeSecondsScore}` : ""}
                            {typeof item.socialResponseScore === "number" ? ` · social ${item.socialResponseScore}` : ""}
                            {typeof item.viralPotentialScore === "number" ? ` · viral ${item.viralPotentialScore}` : ""}
                            {item.visualBeats ? ` · visuals ${item.visualBeats.meaningfulVisualBeats ?? item.visualBeats.resolved}/${item.visualBeats.planned}` : ""}
                            {typeof item.visualBeats?.brollQualityScore === "number" ? ` · broll ${item.visualBeats.brollQualityScore}` : ""}
                            {typeof item.visualBeats?.openingVisualScore === "number" ? ` · open ${item.visualBeats.openingVisualScore}` : ""}
                            {typeof item.visualBeats?.visualDiversityScore === "number" ? ` · div ${item.visualBeats.visualDiversityScore}` : ""}
                            {typeof item.renderFrameQa?.qaScore === "number" ? ` · qa ${item.renderFrameQa.qaScore}` : ""}
                            {typeof item.visualBeats?.maxVisualGapSeconds === "number" ? ` · gap ${Math.round(item.visualBeats.maxVisualGapSeconds)}s` : ""}
                            {item.publishingQueuedStatus === "requested" ? " · iPhone queued" : ""}
                            {item.captionCoverage ? ` · captions ${item.captionCoverage.coveragePercent}%` : ""}
                            {typeof item.profileSlot === "number" ? ` · skin ${item.profileSlot + 1}` : ""}
                            {item.backgroundId ? ` · bg ${item.backgroundId}` : ""}
                            {typeof item.creativeDiversityScore === "number" ? ` · diversity ${item.creativeDiversityScore}` : ""}
                          </p>
                          {(item.duplicateRisk?.reasons.length ?? 0) > 0 && (
                            <div className="mt-2 rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] leading-4 text-cyan-100">
                              Creative: {item.duplicateRisk?.reasons.slice(0, 2).join(" · ")}
                            </div>
                          )}
                          {(item.visualBeats?.brollStyleWarnings?.length ?? 0) > 0 && (
                            <div className="mt-2 rounded border border-yellow-500/30 bg-yellow-500/10 px-2 py-1 text-[11px] leading-4 text-yellow-100">
                              B-roll: {item.visualBeats?.brollStyleWarnings?.slice(0, 3).join(" · ")}
                            </div>
                          )}
                          {(item.visualBeats?.openingVisualWarnings?.length ?? 0) > 0 && (
                            <div className="mt-2 rounded border border-pink-500/30 bg-pink-500/10 px-2 py-1 text-[11px] leading-4 text-pink-100">
                              Opening visual: {item.visualBeats?.openingVisualWarnings?.slice(0, 3).join(" · ")}
                            </div>
                          )}
                          {(item.visualBeats?.visualDiversityWarnings?.length ?? 0) > 0 && (
                            <div className="mt-2 rounded border border-fuchsia-500/30 bg-fuchsia-500/10 px-2 py-1 text-[11px] leading-4 text-fuchsia-100">
                              Visual diversity: {item.visualBeats?.visualDiversityWarnings?.slice(0, 3).join(" · ")}
                            </div>
                          )}
                          {(item.renderFrameQa?.issues.length ?? 0) > 0 && (
                            <div className="mt-2 rounded border border-violet-500/30 bg-violet-500/10 px-2 py-1 text-[11px] leading-4 text-violet-100">
                              Render QA: {item.renderFrameQa?.issues.slice(0, 3).join(" · ")}
                            </div>
                          )}
                          {(item.scriptIssues?.length ?? 0) > 0 && (
                            <div className="mt-2 rounded border border-yellow-500/30 bg-yellow-500/10 px-2 py-1 text-[11px] leading-4 text-yellow-100">
                              {item.scriptIssues?.slice(0, 2).join(" ")}
                            </div>
                          )}
                          {(item.renderWarnings?.length ?? 0) > 0 && (
                            <div className="mt-2 rounded border border-yellow-500/30 bg-yellow-500/10 px-2 py-1 text-[11px] leading-4 text-yellow-100">
                              {item.renderWarnings?.map((warning) => warning.message).join(" ")}
                            </div>
                          )}
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button
                              onClick={() =>
                                setSelectedOutputVideo({
                                  ...item,
                                  postTextUrl: item.postTextUrl ?? createRenderPostTextFileUrl(companyId, item.variantId),
                                  outputSource: "auto produce",
                                })
                              }
                              className="rounded border border-emerald-400/70 px-2 py-1 font-mono text-[11px] font-black text-emerald-300"
                            >
                              Show
                            </button>
                            <a
                              href={item.renderUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded bg-emerald-400 px-2 py-1 font-mono text-[11px] font-black text-black"
                            >
                              Open
                            </a>
                            <a
                              href={item.postTextUrl ?? createRenderPostTextFileUrl(companyId, item.variantId)}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded border border-zinc-700 px-2 py-1 font-mono text-[11px] text-zinc-300"
                            >
                              Text
                            </a>
                            <button
                              onClick={() => {
                                void navigator.clipboard.writeText(item.caption ?? "");
                                setCopyValue(`${item.variantId}-summary-caption`);
                              }}
                              disabled={!item.caption}
                              className="rounded border border-zinc-700 px-2 py-1 font-mono text-[11px] text-zinc-300 disabled:opacity-40"
                            >
                              Caption
                            </button>
                            <button
                              onClick={() => {
                                void navigator.clipboard.writeText(item.dmTemplate ?? "");
                                setCopyValue(`${item.variantId}-summary-dm`);
                              }}
                              disabled={!item.dmTemplate}
                              className="rounded border border-zinc-700 px-2 py-1 font-mono text-[11px] text-zinc-300 disabled:opacity-40"
                            >
                              DM
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {autoProduceSummary.nextCandidate && (
                    <div className="mt-3 rounded border border-zinc-800 bg-black/40 p-2">
                      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                        Next auto produce will try
                      </p>
                      <p className="mt-1 text-xs font-bold text-zinc-200">
                        {autoProduceSummary.nextCandidate.title ?? "Untitled source"}
                      </p>
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Material {autoProduceSummary.nextCandidate.materialGrade ?? "unknown"}.
                        Placement {autoProduceSummary.nextCandidate.placementTier ?? "unknown"}.
                      </p>
                    </div>
                  )}
                  {(autoProduceSummary.skipped.length > 0 ||
                    autoProduceSummary.errors.length > 0 ||
                    (autoProduceSummary.renderRetries?.length ?? 0) > 0) && (
                    <details className="mt-3 rounded border border-zinc-800 bg-black/40 p-2">
                      <summary className="cursor-pointer font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-zinc-500">
                        Failure log
                      </summary>
                      <div className="mt-2 max-h-64 space-y-2 overflow-auto text-[11px] leading-4 text-zinc-500">
                        {autoProduceSummary.skipped.slice(0, 8).map((item) => (
                          <p key={item.candidateId}>
                            skip {item.stage ? `${item.stage} ` : ""}
                            {item.candidateId}: {item.reason}
                          </p>
                        ))}
                        {autoProduceSummary.errors.map((error, index) => (
                          <p key={`${error.stage}-${index}`} className="text-red-300">
                            {error.stage}: {error.message}
                          </p>
                        ))}
                        {autoProduceSummary.renderRetries?.slice(0, 8).map((retry, index) => (
                          <p key={`${retry.variantId}-${retry.attempt}-${index}`}>
                            retry {retry.variantId}, attempt {retry.attempt}: {retry.reason}
                          </p>
                        ))}
                      </div>
                    </details>
                  )}
                </section>
              )}

              {autoProduceProgress.length > 0 && (
                <section className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 lg:col-span-3">
                  <p className="font-mono text-[11px] font-black uppercase tracking-[0.22em] text-zinc-500">
                    Progress Events
                  </p>
                  <div className="mt-3 max-h-52 space-y-2 overflow-auto">
                    {autoProduceProgress.slice(-14).map((item, index) => (
                      <div
                        key={`${item.stage}-${item.candidateId ?? ""}-${item.variantId ?? ""}-${index}`}
                        className="flex min-w-0 gap-2 text-[11px]"
                      >
                        <span
                          className={`shrink-0 rounded border px-2 py-1 font-mono uppercase tracking-[0.12em] ${consoleStageClass(
                            item.stage,
                          )}`}
                        >
                          {item.stage}
                        </span>
                        <span className="min-w-0 flex-1 break-words text-zinc-500">
                          {item.index && item.total ? `${item.index}/${item.total} · ` : ""}
                          {item.title ? `${item.title} · ` : ""}
                          {item.message}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </aside>

          <section
            data-soft-panel
            className={`${activeConsoleView === "daily" ? "flex" : "hidden"} h-full w-full min-w-0 flex-col overflow-hidden rounded-[1.5rem] border border-neutral-200 bg-white/80 shadow-[0_20px_80px_rgba(15,23,42,0.06)]`}
          >
            <div className="border-b border-neutral-200 p-6">
              <p className="font-mono text-xs font-black uppercase tracking-[0.24em] text-sky-700">
                Daily100
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-[-0.04em] text-neutral-950">
                Continuous production status
              </h2>
              <p className="mt-2 text-sm text-neutral-500">
                Workers keep preparing scripts, assets, renders, uploads, and publishing queue entries in the background.
              </p>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-6">
              {dailyJob ? (
                <div className="grid gap-4 lg:grid-cols-[1fr_0.8fr]">
                  <div className="rounded-3xl border border-neutral-200 bg-white p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 font-mono text-xs font-bold uppercase tracking-[0.16em] text-sky-700">
                        {dailyJob.status}
                      </span>
                      {dailyJob.bottleneckStage && (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-mono text-xs uppercase tracking-[0.16em] text-amber-700">
                          bottleneck {dailyJob.bottleneckStage}
                        </span>
                      )}
                      {dailyJob.renderPaused && (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-mono text-xs uppercase tracking-[0.16em] text-amber-700">
                          render paused
                        </span>
                      )}
                    </div>
                    <div className="mt-6 flex items-end justify-between gap-4">
                      <div>
                        <p className="font-mono text-xs uppercase tracking-[0.18em] text-neutral-400">
                          Produced
                        </p>
                        <p className="mt-2 text-5xl font-semibold tracking-[-0.06em] text-neutral-950">
                          {dailyJob.producedCount}
                          <span className="text-2xl text-neutral-400">/{dailyJob.targetVideos}</span>
                        </p>
                      </div>
                      <p className="font-mono text-sm text-neutral-500">{dailyJobPercent}%</p>
                    </div>
                    <div className="mt-5 h-2 overflow-hidden rounded-full bg-neutral-100">
                      <div className="h-full rounded-full bg-sky-500 transition-all" style={{ width: `${dailyJobPercent}%` }} />
                    </div>
                    <p className="mt-5 text-sm leading-6 text-neutral-600">
                      {dailyJob.lastMessage ?? latestDailyEvent?.message ?? "Waiting for worker activity."}
                    </p>
                    <div className="mt-5 grid gap-3 sm:grid-cols-4">
                      {[
                        ["Ready", dailyJob.readyToPostCount],
                        ["Viral", dailyJob.viralCandidateCount],
                        ["ETA", typeof dailyJob.etaMinutes === "number" ? `${dailyJob.etaMinutes}m` : "--"],
                        ["Avg", typeof dailyJob.averageRenderMinutes === "number" ? `${dailyJob.averageRenderMinutes}m` : "--"],
                      ].map(([label, value]) => (
                        <div key={label} className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4">
                          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-neutral-400">{label}</p>
                          <p className="mt-2 text-xl font-semibold text-neutral-950">{value}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-3xl border border-neutral-200 bg-white p-5">
                    <p className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-neutral-400">
                      Queue depths
                    </p>
                    <div className="mt-4 space-y-3">
                      {[
                        ["source", dailyJob.queueDepths?.source ?? 0],
                        ["script", dailyJob.queueDepths?.script ?? 0],
                        ["prepare", dailyJob.queueDepths?.prepare ?? 0],
                        ["render", dailyJob.queueDepths?.render ?? 0],
                        ["upload", dailyJob.queueDepths?.upload ?? 0],
                      ].map(([label, value]) => (
                        <div key={label} className="flex items-center justify-between rounded-2xl bg-neutral-50 px-4 py-3">
                          <span className="font-mono text-xs uppercase tracking-[0.16em] text-neutral-500">{label}</span>
                          <span className="font-mono text-sm font-bold text-neutral-950">{value}</span>
                        </div>
                      ))}
                    </div>
                    {dailyJob.failureSummary.length > 0 && (
                      <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                        {dailyJob.failureSummary[0].stage} x{dailyJob.failureSummary[0].count}:{" "}
                        {dailyJob.failureSummary[0].sample}
                      </div>
                    )}
                    <div className="mt-5 flex flex-wrap gap-2">
                      {dailyJobRunning && (
                        <>
                          <button
                            onClick={() => void setDaily100RenderPaused(!dailyJob?.renderPaused)}
                            disabled={dailyJobBusy}
                            className="rounded-full border border-neutral-300 px-4 py-2 text-sm font-semibold text-neutral-800 disabled:opacity-50"
                          >
                            {dailyJob.renderPaused ? "Resume render" : "Pause render"}
                          </button>
                          <button
                            onClick={() => void stopDaily100()}
                            disabled={dailyJobBusy}
                            className="rounded-full border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50"
                          >
                            Stop
                          </button>
                        </>
                      )}
                      {!dailyJobRunning && (
                        <button
                          onClick={() => void startDaily100()}
                          disabled={dailyJobBusy}
                          className="rounded-full bg-neutral-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          Start Daily100
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex min-h-[420px] flex-col items-center justify-center rounded-3xl border border-dashed border-neutral-200 bg-white text-center">
                  <p className="font-mono text-xs uppercase tracking-[0.24em] text-neutral-400">Daily100 idle</p>
                  <button
                    onClick={() => void startDaily100()}
                    disabled={dailyJobBusy}
                    className="mt-6 rounded-full bg-neutral-950 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Start Daily100
                  </button>
                </div>
              )}
            </div>
          </section>

          <section
            data-soft-panel
            className={`${activeConsoleView === "library" ? "flex" : "hidden"} h-full w-full min-w-0 flex-col overflow-hidden rounded-[1.5rem] border border-neutral-200 bg-white/80 shadow-[0_20px_80px_rgba(15,23,42,0.06)]`}
          >
            <div className="border-b border-neutral-200 p-6">
              <p className="font-mono text-xs font-black uppercase tracking-[0.24em] text-teal-700">
                Video library
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-[-0.04em] text-neutral-950">
                Recent rendered videos
              </h2>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-6">
              {recentRenderedVideos.length === 0 ? (
                <div className="flex min-h-[420px] items-center justify-center rounded-3xl border border-dashed border-neutral-200 bg-white text-center text-neutral-500">
                  No rendered videos in the current queue view.
                </div>
              ) : (
                <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                  {recentRenderedVideos.map((item) => (
                    <article key={item.variantId} className="rounded-3xl border border-neutral-200 bg-white p-4">
                      <p className="truncate text-sm font-semibold text-neutral-950">
                        {item.title ?? item.variantId}
                      </p>
                      <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-neutral-400">
                        {item.keyword ? `${item.keyword} · ` : ""}
                        {item.readyToPost ? "ready" : "review"} · {item.driveUploadStatus ?? "local"}
                      </p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          onClick={() => setSelectedOutputVideo({ ...item, outputSource: "video library" })}
                          className="rounded-full border border-teal-300 px-3 py-2 text-xs font-semibold text-teal-700"
                        >
                          Show
                        </button>
                        <a
                          href={item.renderUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-full bg-neutral-950 px-3 py-2 text-xs font-semibold text-white"
                        >
                          Open
                        </a>
                        <button
                          onClick={() => {
                            void navigator.clipboard.writeText(item.caption ?? "");
                            setCopyValue(`${item.variantId}-library-caption`);
                          }}
                          disabled={!item.caption}
                          className="rounded-full border border-neutral-200 px-3 py-2 text-xs font-semibold text-neutral-700 disabled:opacity-40"
                        >
                          Caption
                        </button>
                        <button
                          onClick={() => {
                            void navigator.clipboard.writeText(item.dmTemplate ?? "");
                            setCopyValue(`${item.variantId}-library-dm`);
                          }}
                          disabled={!item.dmTemplate}
                          className="rounded-full border border-neutral-200 px-3 py-2 text-xs font-semibold text-neutral-700 disabled:opacity-40"
                        >
                          DM
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section
            data-soft-panel
            className={`${activeConsoleView === "settings" ? "flex" : "hidden"} h-full w-full min-w-0 flex-col overflow-hidden rounded-[1.5rem] border border-neutral-200 bg-white/80 shadow-[0_20px_80px_rgba(15,23,42,0.06)]`}
          >
            <div className="border-b border-neutral-200 p-6">
              <p className="font-mono text-xs font-black uppercase tracking-[0.24em] text-neutral-500">
                Settings
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-[-0.04em] text-neutral-950">
                Run configuration
              </h2>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-6">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-3xl border border-neutral-200 bg-white p-5">
                  <p className="font-mono text-xs uppercase tracking-[0.18em] text-neutral-400">Output</p>
                  <p className="mt-3 break-all font-mono text-sm text-neutral-800">{outputDir}/renders</p>
                </div>
                <div className="rounded-3xl border border-neutral-200 bg-white p-5">
                  <p className="font-mono text-xs uppercase tracking-[0.18em] text-neutral-400">Mode</p>
                  <p className="mt-3 text-sm text-neutral-800">
                    {autoProduceMode === "quality" ? "Quality5" : "Fast5"} · {companyId} · {status}
                  </p>
                </div>
              </div>
              {scanSummary && (
                <pre className="mt-5 max-h-[420px] overflow-auto rounded-3xl border border-neutral-200 bg-white p-5 font-mono text-xs leading-5 text-neutral-500">
                  {scanSummary}
                </pre>
              )}
            </div>
          </section>
        </section>

        <footer className="shrink-0 border-t border-neutral-200 bg-[#fbfaf6]/90 px-5 py-3 backdrop-blur">
          <nav className="mx-auto grid max-w-5xl grid-cols-3 gap-2 rounded-full border border-neutral-200 bg-white/80 p-1 shadow-sm md:grid-cols-6">
            {consoleViews.map((view) => (
              <button
                key={view.id}
                onClick={() => setActiveConsoleView(view.id)}
                className={`rounded-full px-3 py-2 text-left transition ${
                  activeConsoleView === view.id
                    ? "bg-neutral-950 text-white shadow-sm"
                    : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-950"
                }`}
              >
                <span className="block text-xs font-semibold">{view.label}</span>
                <span
                  className={`mt-0.5 block font-mono text-[10px] uppercase tracking-[0.16em] ${
                    activeConsoleView === view.id ? "text-white/60" : "text-neutral-400"
                  }`}
                >
                  {view.value}
                </span>
              </button>
            ))}
          </nav>
        </footer>
      </div>
    </main>
  );
}
