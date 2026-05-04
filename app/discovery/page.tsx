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

type RenderWarning = {
  code: string;
  message: string;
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
    keyword?: string;
    scriptScore?: number;
    scriptIssues?: string[];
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
    };
    captionCoverage?: {
      coveragePercent: number;
      gapFrames: number;
      emptyCaptionSegments: number;
    };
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

type RenderedVideoListItem = {
  variantId: string;
  renderUrl: string;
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
  keyword?: string;
  scriptScore?: number;
  scriptIssues?: string[];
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
  };
  captionCoverage?: {
    coveragePercent: number;
    gapFrames: number;
    emptyCaptionSegments: number;
  };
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
        title: "Best script - no B-roll",
        script: recommended?.script ?? "",
        caption: recommended?.caption,
        dmTemplate: recommended?.dmTemplate,
        enableBroll: false,
        recommended: true,
      },
      preview: { kind: "idle" },
      render: { kind: "idle" },
    },
    {
      variant: {
        id: `${runId}-variant-2`,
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
        id: `${runId}-variant-3`,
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
        id: `${runId}-variant-4`,
        title: alternates[1]?.title ?? "Alternate script B",
        script: alternates[1]?.script ?? recommended?.script ?? "",
        caption: alternates[1]?.caption ?? recommended?.caption,
        dmTemplate: alternates[1]?.dmTemplate ?? recommended?.dmTemplate,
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

  useEffect(() => {
    setState({ kind: "loading", message: "Loading queue" });
    loadQueue()
      .then(() => setState({ kind: "idle" }))
      .catch((error) =>
        setState({ kind: "error", message: error instanceof Error ? error.message : String(error) }),
      );
  }, [loadQueue]);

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
        const res = await fetch("/api/render", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ companyId, variantId }),
        });
        if (!res.ok || !res.body) {
          const data = (await res.json()) as { error?: string };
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
              const done = payload as { fps?: number | null; warnings?: RenderWarning[] };
              terminal = {
                kind: "rendered",
                at: Date.now(),
                fps: done.fps,
                warnings: done.warnings,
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
            title: renderedCard?.variant.title,
            caption: renderedCard?.variant.caption,
            dmTemplate: renderedCard?.variant.dmTemplate,
            renderedAt: new Date(terminal.at).toISOString(),
            renderFps: terminal.fps ?? null,
            renderWarnings: terminal.warnings,
            driveUploadStatus: "disabled",
            candidateId: selectedEntry.candidate.id,
            sourceUrl: selectedEntry.candidate.url,
            outputSource: "manual render",
          };
          setSelectedOutputVideo(localOutput);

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
    [activeRenderVariantId, cards, companyId, loadQueue, selectedEntry],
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

  return (
    <main className="h-screen overflow-hidden bg-[#050706] text-zinc-100">
      <div className="pointer-events-none fixed inset-0 bg-[linear-gradient(rgba(16,185,129,0.04)_1px,transparent_1px)] bg-[length:100%_4px]" />
      <div className="relative flex h-screen min-h-0 flex-col">
        <header className="shrink-0 border-b border-emerald-500/20 bg-black/70 px-5 py-3 shadow-[0_0_40px_rgba(16,185,129,0.08)]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <span className="rounded border border-emerald-400/40 bg-emerald-400/10 px-2 py-1 font-mono text-xs font-bold uppercase tracking-[0.28em] text-emerald-300">
                  STEWIE.SYS
                </span>
                <span className="font-mono text-xs uppercase tracking-[0.2em] text-zinc-500">
                  Discovery Console
                </span>
              </div>
              <h1 className="mt-2 truncate text-2xl font-black tracking-tight text-zinc-50">
                {activeCompany.name} video production
              </h1>
              <p className="mt-1 truncate font-mono text-xs text-zinc-500">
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
                      : "border-emerald-400/50 text-emerald-300"
                }`}
              >
                API {state.kind}
              </span>
              <span className="rounded-full border border-zinc-800 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-zinc-400">
                Queue {filteredCount}
              </span>
              <span className="rounded-full border border-zinc-800 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-zinc-400">
                Run {latestRunRendered}/{latestRunTarget}
              </span>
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
                className="h-10 rounded border border-zinc-800 bg-black px-3 font-mono text-xs text-zinc-100 outline-none transition focus:border-emerald-400"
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
                className="h-10 rounded border border-zinc-800 bg-black px-3 font-mono text-xs text-zinc-100 outline-none transition focus:border-emerald-400"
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
                className="h-10 rounded border border-emerald-400/40 bg-emerald-400/10 px-3 font-mono text-xs font-bold uppercase tracking-[0.12em] text-emerald-200 outline-none transition disabled:opacity-50"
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
                className="h-10 rounded bg-emerald-400 px-4 font-mono text-xs font-black uppercase tracking-[0.14em] text-black transition hover:bg-emerald-300 disabled:opacity-50"
              >
                Refresh Scan
              </button>
              <button
                onClick={() => void loadQueue()}
                className="h-10 rounded border border-zinc-800 px-4 font-mono text-xs font-bold uppercase tracking-[0.14em] text-zinc-300 transition hover:border-zinc-600 hover:bg-zinc-950"
              >
                Reload
              </button>
              <button
                onClick={() => void runAutoProduceBatch()}
                disabled={state.kind === "loading"}
                className="h-10 rounded border border-emerald-400 px-4 font-mono text-xs font-black uppercase tracking-[0.14em] text-emerald-300 transition hover:bg-emerald-400/10 disabled:opacity-50"
              >
                {autoProduceMode === "quality" ? "Quality5" : "Fast5"}
              </button>
              <Link
                href="/"
                className="h-10 rounded border border-zinc-800 px-4 py-3 font-mono text-xs font-bold uppercase tracking-[0.14em] text-zinc-300 transition hover:border-zinc-600 hover:bg-zinc-950"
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
        </header>

        <section className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-auto p-3 xl:grid-cols-[minmax(300px,0.85fr)_minmax(420px,1.15fr)_minmax(340px,0.9fr)] xl:overflow-hidden">
          <aside className="flex min-h-[520px] min-w-0 flex-col overflow-hidden rounded-xl border border-emerald-500/20 bg-black/65 xl:min-h-0">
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
              <div className="space-y-3">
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
                            void generateScripts(entry);
                          }}
                          className="rounded bg-emerald-400 px-3 py-2 font-mono text-[11px] font-black uppercase tracking-[0.12em] text-black"
                        >
                          Generate
                        </button>
                        {entry.statusByCompany[companyId] === "bridge-rejected" && (
                          <button
                            onClick={(event) => {
                              event.stopPropagation();
                              void generateScripts(entry, true);
                            }}
                            className="rounded border border-yellow-400/60 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-yellow-300"
                          >
                            Force
                          </button>
                        )}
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

          <section className="flex min-h-[520px] min-w-0 flex-col overflow-hidden rounded-xl border border-emerald-500/20 bg-black/65 xl:min-h-0">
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
                <div className="space-y-4">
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

          <aside className="flex min-h-[520px] min-w-0 flex-col overflow-hidden rounded-xl border border-emerald-500/20 bg-black/65 xl:min-h-0">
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
            <div className="min-h-0 flex-1 overflow-auto p-4">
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
                <div className="mt-4 space-y-3">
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
                      activeOutputVideo.captionCoverage) && (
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

              <div className="mt-4 grid gap-3">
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
                <section className="mt-4 rounded-lg border border-emerald-500/20 bg-emerald-400/5 p-3">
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
                            {typeof item.viralPotentialScore === "number" ? ` · viral ${item.viralPotentialScore}` : ""}
                            {item.visualBeats ? ` · visuals ${item.visualBeats.meaningfulVisualBeats ?? item.visualBeats.resolved}/${item.visualBeats.planned}` : ""}
                            {typeof item.visualBeats?.brollQualityScore === "number" ? ` · broll ${item.visualBeats.brollQualityScore}` : ""}
                            {item.captionCoverage ? ` · captions ${item.captionCoverage.coveragePercent}%` : ""}
                          </p>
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
                <section className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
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
        </section>

        <footer className="grid shrink-0 gap-2 border-t border-emerald-500/20 bg-black/70 px-5 py-3 font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-500 md:grid-cols-4">
          <span>Output: {outputDir}/renders</span>
          <span>Queue: {filteredCount} candidates</span>
          <span>Mode: {autoProduceMode === "quality" ? "Quality5" : "Fast5"}</span>
          <span>
            Selected: {selectedEntry ? truncateMiddle(selectedEntry.candidate.id, 30) : "none"}
          </span>
        </footer>
      </div>
    </main>
  );
}
