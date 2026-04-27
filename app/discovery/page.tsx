"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import {
  COMPANY_CONFIGS,
  DEFAULT_COMPANY_ID,
  type CompanyId,
} from "@/config/brand";
import {
  VariantCardGrid,
  type VariantCard,
} from "@/app/_components/VariantCardGrid";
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

function createVariantRunId() {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().split("-")[0]
      : Math.random().toString(36).slice(2, 10);
  return `run-${Date.now().toString(36)}-${random}`;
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
    postText: [entry.candidate.title, entry.candidate.text].filter(Boolean).join("\n\n"),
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
  const [queue, setQueue] = useState<QueueEntryDto[]>([]);
  const [selectedEntry, setSelectedEntry] = useState<QueueEntryDto | null>(null);
  const [state, setState] = useState<LoadState>({ kind: "idle" });
  const [scanSummary, setScanSummary] = useState<string>("");
  const [bridgeWarning, setBridgeWarning] = useState<string | null>(null);
  const [cards, setCards] = useState<VariantCard[]>([]);
  const [copyValue, setCopyValue] = useState<string | null>(null);
  const [activeRenderVariantId, setActiveRenderVariantId] = useState<string | null>(null);

  const activeCompany = COMPANY_CONFIGS[companyId];

  const loadQueue = useCallback(async () => {
    const res = await fetch(`/api/discovery/queue?company=${companyId}&status=${status}&limit=50`);
    const data = (await res.json()) as DiscoveryQueueResponse | { error?: string };
    if (!res.ok) {
      throw new Error("error" in data ? data.error ?? `HTTP ${res.status}` : `HTTP ${res.status}`);
    }
    setQueue((data as DiscoveryQueueResponse).entries);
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
          setState({ kind: "error", message: data.bridgePlan.judgeReasoning });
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
        let terminal: { kind: "rendered"; at: number } | { kind: "error"; message: string } | null = null;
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
              terminal = { kind: "rendered", at: Date.now() };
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
          await fetch("/api/discovery/decision", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              candidateId: selectedEntry.candidate.id,
              companyId,
              decision: "rendered",
              renderedVariantId: variantId,
            }),
          });
          await loadQueue();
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
    [activeRenderVariantId, companyId, loadQueue, selectedEntry],
  );

  const filteredCount = useMemo(() => queue.length, [queue]);

  return (
    <main className="min-h-screen bg-zinc-950 px-6 py-8 text-zinc-100">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col gap-4 border-b border-zinc-800 pb-5 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-sm uppercase tracking-[0.3em] text-yellow-400">
              Viral Discovery
            </p>
            <h1 className="mt-2 text-3xl font-bold">Hot posts to video candidates</h1>
          </div>
          <Link
            href="/"
            className="inline-flex rounded-xl border border-zinc-700 px-4 py-2 text-sm font-bold text-zinc-200 hover:bg-zinc-900"
          >
            Manual generator
          </Link>
        </header>

        <section className="grid gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 md:grid-cols-[1fr_1fr_auto_auto]">
          <select
            value={companyId}
            onChange={(event) => setCompanyId(event.target.value as CompanyId)}
            className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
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
            className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
          >
            {["new", "generated", "rendered", "bridge-rejected", "rejected", "published", "expired"].map(
              (item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ),
            )}
          </select>
          <button
            onClick={() => {
              setState({ kind: "loading", message: "Scanning providers" });
              fetch("/api/discovery/scan", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({}),
              })
                .then(async (res) => {
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
                  setScanSummary(JSON.stringify(data, null, 2));
                  await loadQueue();
                  setState({ kind: "idle" });
                })
                .catch((error) =>
                  setState({ kind: "error", message: error instanceof Error ? error.message : String(error) }),
                );
            }}
            disabled={state.kind === "loading"}
            className="rounded-xl bg-yellow-400 px-4 py-2 text-sm font-bold text-black disabled:opacity-50"
          >
            {state.kind === "loading" ? state.message : "Refresh scan"}
          </button>
          <button
            onClick={() => void loadQueue()}
            className="rounded-xl border border-zinc-700 px-4 py-2 text-sm font-bold text-zinc-200 hover:bg-zinc-900"
          >
            Reload queue
          </button>
        </section>

        {state.kind === "error" && (
          <div className="rounded-xl border border-red-700 bg-red-950 p-3 text-sm text-red-200">
            {state.message}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold">{activeCompany.name} queue</h2>
              <span className="text-xs text-zinc-500">{filteredCount} candidates</span>
            </div>
            {queue.map((entry) => {
              const score = Math.round(entry.scores.compositeScore[companyId] ?? 0);
              const selected = selectedEntry?.candidate.id === entry.candidate.id;
              return (
                <article
                  key={entry.candidate.id}
                  className={`rounded-2xl border p-4 ${
                    selected
                      ? "border-yellow-400 bg-yellow-400/5"
                      : "border-zinc-800 bg-zinc-900/60"
                  }`}
                >
                  <div className="mb-2 flex flex-wrap gap-2 text-xs">
                    <span className="rounded bg-zinc-800 px-2 py-1">{entry.candidate.platform}</span>
                    <span className="rounded bg-zinc-800 px-2 py-1">
                      {entry.statusByCompany[companyId]}
                    </span>
                    <span className="rounded bg-yellow-400 px-2 py-1 font-bold text-black">
                      {score}
                    </span>
                  </div>
                  <h3 className="font-semibold">{entry.candidate.title ?? "Untitled source"}</h3>
                  <p className="mt-2 line-clamp-6 whitespace-pre-wrap text-sm leading-6 text-zinc-300">
                    {entry.candidate.text}
                  </p>
                  <p className="mt-2 text-xs text-zinc-500">
                    {entry.scores.reasons[companyId]}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      onClick={() => void generateScripts(entry)}
                      className="rounded-xl bg-yellow-400 px-3 py-2 text-sm font-bold text-black"
                    >
                      Generate
                    </button>
                    {entry.statusByCompany[companyId] === "bridge-rejected" && (
                      <button
                        onClick={() => void generateScripts(entry, true)}
                        className="rounded-xl border border-yellow-400 px-3 py-2 text-sm font-bold text-yellow-400"
                      >
                        Force re-bridge
                      </button>
                    )}
                    <button
                      onClick={() =>
                        fetch("/api/discovery/decision", {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            candidateId: entry.candidate.id,
                            companyId,
                            decision: "rejected",
                            reason: "manual reject",
                          }),
                        }).then(() => loadQueue())
                      }
                      className="rounded-xl border border-zinc-700 px-3 py-2 text-sm font-bold text-zinc-300"
                    >
                      Reject
                    </button>
                    <a
                      href={entry.candidate.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-xl border border-zinc-700 px-3 py-2 text-sm font-bold text-zinc-300"
                    >
                      Open
                    </a>
                  </div>
                </article>
              );
            })}
          </section>

          <section className="space-y-4">
            {bridgeWarning && (
              <div className="rounded-xl border border-yellow-400/50 bg-yellow-400/10 p-3 text-sm text-yellow-100">
                {bridgeWarning}
              </div>
            )}
            <VariantCardGrid
              cards={cards}
              companyId={companyId}
              copyValue={copyValue}
              onEditScript={(variantId, script) =>
                setCards((current) =>
                  current.map((card) =>
                    card.variant.id === variantId
                      ? {
                          ...card,
                          variant: { ...card.variant, script },
                          preview: { kind: "idle" },
                          render: { kind: "idle" },
                        }
                      : card,
                  ),
                )
              }
              onGeneratePreview={(variant, index) => void generatePreview(variant, index)}
              onUseScript={() => undefined}
              onCopyScript={(script, key) => {
                void navigator.clipboard.writeText(script);
                setCopyValue(key);
              }}
              onRender={(variantId) => void renderVariant(variantId)}
            />
            {!selectedEntry && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-sm text-zinc-500">
                Select a candidate and generate scripts to preview variants.
              </div>
            )}
            {scanSummary && (
              <pre className="max-h-96 overflow-auto rounded-2xl border border-zinc-800 bg-black p-4 text-xs text-zinc-400">
                {scanSummary}
              </pre>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
