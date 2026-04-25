"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Player } from "@remotion/player";
import {
  COMPANY_CONFIGS,
  DEFAULT_COMPANY_ID,
  type CompanyId,
} from "@/config/brand";
import { MainComposition } from "@/remotion/MainComposition";
import { toFrameSegments } from "@/lib/toFrameSegments";
import type { VideoVariant } from "@/lib/variant";
import type {
  GenerateResponse,
  LinkedinExtractResponse,
  LinkedinPost,
  MainCompositionInputProps,
  ViralRewriteResponse,
} from "@/lib/types";

const COMPANY_OPTIONS = Object.values(COMPANY_CONFIGS);
const SINGLE_PREVIEW_VARIANT_ID = "single-preview";
const DEFAULT_COMPANY = COMPANY_CONFIGS[DEFAULT_COMPANY_ID];

type UiState =
  | { kind: "idle" }
  | { kind: "loading"; progress: number; stage: string }
  | {
      kind: "ready";
      props: MainCompositionInputProps;
      response: GenerateResponse;
    }
  | { kind: "error"; message: string };

type RenderState =
  | { kind: "idle" }
  | { kind: "rendering"; progress: number; stage: string }
  | { kind: "rendered"; at: number }
  | { kind: "error"; message: string };

type PlayingAudioState = string | null;

type VariantPreviewState =
  | { kind: "idle" }
  | { kind: "loading"; progress: number; stage: string }
  | { kind: "ready"; props: MainCompositionInputProps; response: GenerateResponse }
  | { kind: "error"; message: string };

type VariantRenderState =
  | { kind: "idle" }
  | { kind: "queued" }
  | { kind: "rendering"; progress: number; stage: string }
  | { kind: "rendered"; at: number }
  | { kind: "error"; message: string };

type VariantCard = {
  variant: VideoVariant;
  preview: VariantPreviewState;
  render: VariantRenderState;
};

type ExtractState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; post: LinkedinPost }
  | { kind: "error"; message: string };

type RewriteState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; response: ViralRewriteResponse }
  | { kind: "error"; message: string };

type CopyState = {
  value: string | null;
};

export default function Home() {
  const [selectedCompanyId, setSelectedCompanyId] =
    useState<CompanyId>(DEFAULT_COMPANY_ID);
  const activeCompany = COMPANY_CONFIGS[selectedCompanyId];
  const [linkedinUrl, setLinkedinUrl] = useState(DEFAULT_COMPANY.defaultLinkedinUrl);
  const [manualPost, setManualPost] = useState(DEFAULT_COMPANY.defaultManualPost);
  const [manualAuthor, setManualAuthor] = useState(DEFAULT_COMPANY.defaultAuthor);
  const [manualCompany, setManualCompany] = useState(DEFAULT_COMPANY.defaultCompany);
  const [script, setScript] = useState(DEFAULT_COMPANY.defaultScript);
  const [state, setState] = useState<UiState>({ kind: "idle" });
  const [renderState, setRenderState] = useState<RenderState>({ kind: "idle" });
  const [playingAudio, setPlayingAudio] = useState<PlayingAudioState>(null);
  const [regeneratingSegmentId, setRegeneratingSegmentId] = useState<string | null>(null);
  const [extractState, setExtractState] = useState<ExtractState>({ kind: "idle" });
  const [rewriteState, setRewriteState] = useState<RewriteState>({ kind: "idle" });
  const [copyState, setCopyState] = useState<CopyState>({ value: null });
  const [hooksOnlyBusy, setHooksOnlyBusy] = useState(false);
  const [variantCards, setVariantCards] = useState<VariantCard[]>([]);
  const [renderQueue, setRenderQueue] = useState<string[]>([]);
  const [activeRenderVariantId, setActiveRenderVariantId] = useState<string | null>(null);

  useEffect(() => {
    const company = COMPANY_CONFIGS[selectedCompanyId];
    setLinkedinUrl(company.defaultLinkedinUrl);
    setManualPost(company.defaultManualPost);
    setManualAuthor(company.defaultAuthor);
    setManualCompany(company.defaultCompany);
    setScript(company.defaultScript);
    setState({ kind: "idle" });
    setRenderState({ kind: "idle" });
    setExtractState({ kind: "idle" });
    setRewriteState({ kind: "idle" });
    setVariantCards([]);
    setRenderQueue([]);
    setActiveRenderVariantId(null);
    setPlayingAudio(null);
    setRegeneratingSegmentId(null);
  }, [selectedCompanyId]);

  useEffect(() => {
    if (!copyState.value) {
      return;
    }

    const timeout = window.setTimeout(() => {
      setCopyState({ value: null });
    }, 2000);

    return () => window.clearTimeout(timeout);
  }, [copyState.value]);

  const handleExtract = useCallback(async () => {
    setExtractState({ kind: "loading" });
    setRewriteState({ kind: "idle" });
    try {
      const res = await fetch("/api/linkedin/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: linkedinUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        setExtractState({
          kind: "error",
          message: data.error ?? `HTTP ${res.status}`,
        });
        return;
      }
      const response = data as LinkedinExtractResponse;
      setExtractState({ kind: "ready", post: response.post });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setExtractState({ kind: "error", message });
    }
  }, [linkedinUrl]);

  const handleRegenerateHooks = useCallback(async () => {
    setHooksOnlyBusy(true);
    setRewriteState({ kind: "loading" });
    try {
      const post =
        extractState.kind === "ready"
          ? extractState.post
          : ({
              sourceUrl: linkedinUrl.trim() || "manual://linkedin-post",
              canonicalUrl: linkedinUrl.trim() || null,
              authorName: manualAuthor.trim() || null,
              authorHeadline: null,
              companyName: manualCompany.trim() || null,
              postText: manualPost,
              postDate: null,
              reactionCount: null,
              commentCount: null,
              shareCount: null,
              media: [],
              raw: { source: "manual" },
            } satisfies LinkedinPost);

      if (post.postText.trim() === "") {
        setRewriteState({
          kind: "error",
          message: "Paste LinkedIn post text before regenerating hooks.",
        });
        return;
      }

      const res = await fetch("/api/linkedin/transform", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: selectedCompanyId,
          post,
          mode: "hooks-only",
          intensity: "aggressive",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRewriteState({
          kind: "error",
          message: data.error ?? `HTTP ${res.status}`,
        });
        return;
      }

      setRewriteState({ kind: "ready", response: data as ViralRewriteResponse });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setRewriteState({ kind: "error", message });
    } finally {
      setHooksOnlyBusy(false);
    }
  }, [extractState, linkedinUrl, manualAuthor, manualCompany, manualPost, selectedCompanyId]);

  const handleUseVariant = useCallback((nextScript: string) => {
    setScript(nextScript);
    setState({ kind: "idle" });
    setRenderState({ kind: "idle" });
  }, []);

  const generateVariantPreview = useCallback(
    async (variant: VideoVariant, cardIndex: number) => {
      setVariantCards((current) => {
        const next = [...current];
        const existing = next[cardIndex];
        if (existing) {
          next[cardIndex] = {
            ...existing,
            preview: { kind: "loading", progress: 0, stage: "starting" },
          };
        }
        return next;
      });

      try {
        const res = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            companyId: selectedCompanyId,
            script: variant.script,
            sourceUrl: extractState.kind === "ready" ? extractState.post.sourceUrl : linkedinUrl,
            postText: extractState.kind === "ready" ? extractState.post.postText : manualPost,
            variantId: variant.id,
            enableBroll: variant.enableBroll,
          }),
        });

        if (!res.ok || !res.body) {
          const data = await res.json();
          setVariantCards((current) => {
            const next = [...current];
            const existing = next[cardIndex];
            if (existing) {
              next[cardIndex] = {
                ...existing,
                preview: { kind: "error", message: data.error ?? `HTTP ${res.status}` },
              };
            }
            return next;
          });
          return;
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
            let currentEvent = "message";
            let dataLine = "";
            for (const line of block.split("\n")) {
              if (line.startsWith("event: ")) currentEvent = line.slice(7).trim();
              else if (line.startsWith("data: ")) dataLine += line.slice(6);
            }
            if (!dataLine) continue;

            const payload = JSON.parse(dataLine) as unknown;

            if (currentEvent === "progress") {
              const { progress, stage } = payload as { progress: number; stage: string };
              setVariantCards((current) => {
                const next = [...current];
                const existing = next[cardIndex];
                if (existing) {
                  next[cardIndex] = {
                    ...existing,
                    preview: { kind: "loading", progress, stage },
                  };
                }
                return next;
              });
            } else if (currentEvent === "done") {
              finalResponse = payload as GenerateResponse;
            } else if (currentEvent === "error") {
              const { message } = payload as { message: string };
              setVariantCards((current) => {
                const next = [...current];
                const existing = next[cardIndex];
                if (existing) {
                  next[cardIndex] = {
                    ...existing,
                    preview: { kind: "error", message },
                  };
                }
                return next;
              });
              return;
            }
          }
        }

        if (!finalResponse) {
          setVariantCards((current) => {
            const next = [...current];
            const existing = next[cardIndex];
            if (existing) {
              next[cardIndex] = {
                ...existing,
                preview: { kind: "error", message: "Generation ended unexpectedly." },
              };
            }
            return next;
          });
          return;
        }

        setVariantCards((current) => {
          const next = [...current];
          const existing = next[cardIndex];
          if (existing) {
            next[cardIndex] = {
              ...existing,
              preview: {
                kind: "ready",
                props: toFrameSegments(finalResponse),
                response: finalResponse,
              },
            };
          }
          return next;
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setVariantCards((current) => {
          const next = [...current];
          const existing = next[cardIndex];
          if (existing) {
            next[cardIndex] = {
              ...existing,
              preview: { kind: "error", message },
            };
          }
          return next;
        });
      }
    },
    [extractState, linkedinUrl, manualPost, selectedCompanyId],
  );

  const handleRewrite = useCallback(async () => {
    setRewriteState({ kind: "loading" });
    try {
      const post =
        extractState.kind === "ready"
          ? extractState.post
          : ({
              sourceUrl: linkedinUrl.trim() || "manual://linkedin-post",
              canonicalUrl: linkedinUrl.trim() || null,
              authorName: manualAuthor.trim() || null,
              authorHeadline: null,
              companyName: manualCompany.trim() || null,
              postText: manualPost,
              postDate: null,
              reactionCount: null,
              commentCount: null,
              shareCount: null,
              media: [],
              raw: {
                source: "manual",
              },
            } satisfies LinkedinPost);

      if (post.postText.trim() === "") {
        setRewriteState({
          kind: "error",
          message: "Paste LinkedIn post text before generating scripts.",
        });
        return;
      }

      const res = await fetch("/api/linkedin/transform", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: selectedCompanyId,
          post,
          mode: "full",
          intensity: "aggressive",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRewriteState({
          kind: "error",
          message: data.error ?? `HTTP ${res.status}`,
        });
        return;
      }
      const rewrite = data as ViralRewriteResponse;
      setRewriteState({ kind: "ready", response: rewrite });

      const recommended =
        rewrite.variants.find((variant) => variant.id === rewrite.recommendedVariantId) ??
        rewrite.variants[0];

      const alternates = rewrite.variants.filter(
        (variant) => variant.id !== rewrite.recommendedVariantId,
      );

      const nextVariantCards: VariantCard[] = [
        {
          variant: {
            id: "variant-1",
            title: "Best script · no B-roll",
            script: recommended.script,
            enableBroll: false,
            recommended: true,
          },
          preview: { kind: "idle" },
          render: { kind: "idle" },
        },
        {
          variant: {
            id: "variant-2",
            title: "Best script · with B-roll",
            script: recommended.script,
            enableBroll: true,
            recommended: true,
          },
          preview: { kind: "idle" },
          render: { kind: "idle" },
        },
        {
          variant: {
            id: "variant-3",
            title: alternates[0]?.title ?? "Alternate script A",
            script: alternates[0]?.script ?? recommended.script,
            enableBroll: true,
          },
          preview: { kind: "idle" },
          render: { kind: "idle" },
        },
        {
          variant: {
            id: "variant-4",
            title: alternates[1]?.title ?? "Alternate script B",
            script: alternates[1]?.script ?? recommended.script,
            enableBroll: true,
          },
          preview: { kind: "idle" },
          render: { kind: "idle" },
        },
      ];

      setVariantCards(nextVariantCards);

      for (let index = 0; index < nextVariantCards.length; index++) {
        void generateVariantPreview(nextVariantCards[index].variant, index);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setRewriteState({ kind: "error", message });
    }
  }, [extractState, generateVariantPreview, linkedinUrl, manualAuthor, manualCompany, manualPost, selectedCompanyId]);

  const getRecommendedVariant = useCallback(() => {
    if (rewriteState.kind !== "ready") {
      return null;
    }

    return (
      rewriteState.response.variants.find(
        (variant) => variant.id === rewriteState.response.recommendedVariantId,
      ) ?? rewriteState.response.variants[0] ?? null
    );
  }, [rewriteState]);

  const handleCopyText = useCallback(async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState({ value: key });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setRewriteState({ kind: "error", message: `Copy failed: ${message}` });
    }
  }, []);

  const handleGenerate = useCallback(async () => {
    setState({ kind: "loading", progress: 0, stage: "starting" });
    setRenderState({ kind: "idle" });
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: selectedCompanyId,
          variantId: SINGLE_PREVIEW_VARIANT_ID,
          script,
          sourceUrl:
            extractState.kind === "ready" ? extractState.post.sourceUrl : linkedinUrl,
          postText:
            extractState.kind === "ready" ? extractState.post.postText : manualPost,
        }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json();
        setState({
          kind: "error",
          message: data.error ?? `HTTP ${res.status}`,
        });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let currentEvent = "message";
      let finalResponse: GenerateResponse | null = null;

      while (!finalResponse) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let eolIndex: number;
        while ((eolIndex = buffer.indexOf("\n\n")) !== -1) {
          const block = buffer.slice(0, eolIndex);
          buffer = buffer.slice(eolIndex + 2);
          currentEvent = "message";
          let dataLine = "";
          for (const line of block.split("\n")) {
            if (line.startsWith("event: ")) {
              currentEvent = line.slice(7).trim();
            } else if (line.startsWith("data: ")) {
              dataLine += line.slice(6);
            }
          }
          if (!dataLine) continue;
          const payload = JSON.parse(dataLine) as unknown;

          if (currentEvent === "progress") {
            const { progress, stage } = payload as { progress: number; stage: string };
            setState({ kind: "loading", progress, stage });
          } else if (currentEvent === "done") {
            finalResponse = payload as GenerateResponse;
          } else if (currentEvent === "error") {
            const { message } = payload as { message: string };
            setState({ kind: "error", message });
            return;
          }
        }
      }

      if (!finalResponse) {
        setState({ kind: "error", message: "Generation ended unexpectedly." });
        return;
      }

      const props = toFrameSegments(finalResponse);
      setState({ kind: "ready", props, response: finalResponse });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setState({ kind: "error", message });
    }
  }, [extractState, linkedinUrl, manualPost, script, selectedCompanyId]);

  const handleRegenerateSegment = useCallback(
    async (lineNumber: number, replacementText: string, segmentId: string) => {
      setRegeneratingSegmentId(segmentId);
      try {
        const res = await fetch("/api/generate/segment", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            companyId: selectedCompanyId,
            variantId: SINGLE_PREVIEW_VARIANT_ID,
            script,
            lineNumber,
            replacementText,
            sourceUrl: extractState.kind === "ready" ? extractState.post.sourceUrl : linkedinUrl,
            postText: extractState.kind === "ready" ? extractState.post.postText : manualPost,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setState({ kind: "error", message: data.error ?? `HTTP ${res.status}` });
          return;
        }

        const response = data.response as GenerateResponse;
        const props = toFrameSegments(response);
        setScript(data.script as string);
        setState({ kind: "ready", props, response });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setState({ kind: "error", message });
      } finally {
        setRegeneratingSegmentId(null);
      }
    },
    [extractState, linkedinUrl, manualPost, script, selectedCompanyId],
  );

  const handleRenderVariant = useCallback(
    async (variantId: string) => {
      if (activeRenderVariantId && activeRenderVariantId !== variantId) {
        setRenderQueue((current) =>
          current.includes(variantId) ? current : [...current, variantId],
        );
        setVariantCards((current) =>
          current.map((card) =>
            card.variant.id === variantId
              ? { ...card, render: { kind: "queued" } }
              : card,
          ),
        );
        return;
      }

      setActiveRenderVariantId(variantId);
      setVariantCards((current) =>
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
          body: JSON.stringify({ companyId: selectedCompanyId, variantId }),
        });

        if (!res.ok || !res.body) {
          const data = await res.json();
          setVariantCards((current) =>
            current.map((card) =>
              card.variant.id === variantId
                ? {
                    ...card,
                    render: { kind: "error", message: data.error ?? `HTTP ${res.status}` },
                  }
                : card,
            ),
          );
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let terminal: VariantRenderState | null = null;

        while (!terminal) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let eolIndex: number;
          while ((eolIndex = buffer.indexOf("\n\n")) !== -1) {
            const block = buffer.slice(0, eolIndex);
            buffer = buffer.slice(eolIndex + 2);
            let currentEvent = "message";
            let dataLine = "";
            for (const line of block.split("\n")) {
              if (line.startsWith("event: ")) currentEvent = line.slice(7).trim();
              else if (line.startsWith("data: ")) dataLine += line.slice(6);
            }
            if (!dataLine) continue;

            const payload = JSON.parse(dataLine) as unknown;
            if (currentEvent === "progress") {
              const { progress, stage } = payload as { progress: number; stage: string };
              setVariantCards((current) =>
                current.map((card) =>
                  card.variant.id === variantId
                    ? { ...card, render: { kind: "rendering", progress, stage } }
                    : card,
                ),
              );
            } else if (currentEvent === "done") {
              terminal = { kind: "rendered", at: Date.now() };
            } else if (currentEvent === "error") {
              const { message } = payload as { message: string };
              terminal = { kind: "error", message };
            }
          }
        }

        setVariantCards((current) =>
          current.map((card) =>
            card.variant.id === variantId
              ? { ...card, render: terminal ?? { kind: "error", message: "Render ended unexpectedly." } }
              : card,
          ),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setVariantCards((current) =>
          current.map((card) =>
            card.variant.id === variantId
              ? { ...card, render: { kind: "error", message } }
              : card,
          ),
        );
      } finally {
        setActiveRenderVariantId(null);
      }
    },
    [activeRenderVariantId, selectedCompanyId],
  );

  useEffect(() => {
    if (activeRenderVariantId || renderQueue.length === 0) {
      return;
    }

    const [next, ...rest] = renderQueue;
    setRenderQueue(rest);
    void handleRenderVariant(next);
  }, [activeRenderVariantId, handleRenderVariant, renderQueue]);

  const handleRender = useCallback(async () => {
    if (state.kind !== "ready") return;
    setRenderState({ kind: "rendering", progress: 0, stage: "starting" });

    try {
      const res = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: selectedCompanyId,
          variantId: SINGLE_PREVIEW_VARIANT_ID,
        }),
      });
      if (!res.ok || !res.body) {
        const ct = res.headers.get("content-type") ?? "";
        const message = ct.includes("application/json")
          ? ((await res.json()) as { error?: string }).error ?? `HTTP ${res.status}`
          : `HTTP ${res.status}`;
        setRenderState({ kind: "error", message });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let currentEvent = "message";
      let terminal: RenderState | null = null;

      while (!terminal) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let eolIndex: number;
        while ((eolIndex = buffer.indexOf("\n\n")) !== -1) {
          const block = buffer.slice(0, eolIndex);
          buffer = buffer.slice(eolIndex + 2);
          currentEvent = "message";
          let dataLine = "";
          for (const line of block.split("\n")) {
            if (line.startsWith("event: ")) {
              currentEvent = line.slice(7).trim();
            } else if (line.startsWith("data: ")) {
              dataLine += line.slice(6);
            }
          }
          if (!dataLine) continue;
          let payload: unknown;
          try {
            payload = JSON.parse(dataLine);
          } catch {
            continue;
          }
          if (currentEvent === "progress") {
            const { progress, stage } = payload as {
              progress: number;
              stage: string;
            };
            setRenderState({ kind: "rendering", progress, stage });
          } else if (currentEvent === "done") {
            terminal = { kind: "rendered", at: Date.now() };
          } else if (currentEvent === "error") {
            const { message } = payload as { message: string };
            terminal = { kind: "error", message };
          }
        }
      }

      setRenderState(
        terminal ?? { kind: "error", message: "Render ended unexpectedly." },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setRenderState({ kind: "error", message });
    }
  }, [selectedCompanyId, state]);

  const totalFrames = useMemo(() => {
    if (state.kind !== "ready") return 1;
    return state.props.segments.reduce(
      (sum, segment) => sum + segment.durationInFrames,
      0,
    );
  }, [state]);

  const recommendedVariant = useMemo(() => getRecommendedVariant(), [getRecommendedVariant]);

  const recommendedHookLines = useMemo(() => {
    if (!recommendedVariant) {
      return [] as string[];
    }

    return recommendedVariant.script
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 2);
  }, [recommendedVariant]);

  const recommendedHookScore = useMemo(() => {
    if (!recommendedVariant) {
      return null;
    }

    const opening = recommendedHookLines.join(" ").toLowerCase();
    let score = 5;
    const bonuses = [
      "wait",
      "what",
      "no way",
      "crazy",
      "insane",
      "wrong",
      "mistake",
      "underpaid",
      "truth",
      "bro",
      "ain't no way",
    ];
    for (const token of bonuses) {
      if (opening.includes(token)) {
        score += 1;
      }
    }

    return Math.min(score, 10);
  }, [recommendedHookLines, recommendedVariant]);

  return (
    <main className="min-h-screen bg-zinc-950 px-6 py-10 text-zinc-100">
      <section className="mx-auto mb-6 max-w-7xl rounded-3xl border border-zinc-800 bg-zinc-900/70 p-5 shadow-2xl shadow-black/30">
        <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.28em] text-yellow-400">
              Company Selector
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight">
              Choose the brand before generating.
            </h2>
          </div>
          <p className="max-w-xl text-sm leading-6 text-zinc-400">
            Scripts, CTA codes, generated audio, render files, and Peter&apos;s image
            are scoped to the selected company.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {COMPANY_OPTIONS.map((company) => {
            const selected = company.id === selectedCompanyId;
            return (
              <button
                key={company.id}
                type="button"
                onClick={() => setSelectedCompanyId(company.id)}
                className={`rounded-2xl border p-4 text-left transition ${
                  selected
                    ? "border-yellow-400 bg-yellow-400 text-black"
                    : "border-zinc-800 bg-zinc-950/80 text-zinc-100 hover:border-yellow-400/60"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-lg font-black">{company.name}</span>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                      selected
                        ? "bg-black text-yellow-300"
                        : "bg-zinc-800 text-yellow-300"
                    }`}
                  >
                    {company.discountCode}
                  </span>
                </div>
                <p
                  className={`mt-2 text-sm leading-5 ${
                    selected ? "text-black/75" : "text-zinc-400"
                  }`}
                >
                  Peter asset: /public/assets/{company.assetFolder}/peter.jpg
                </p>
              </button>
            );
          })}
        </div>
      </section>
      <div className="mx-auto grid max-w-7xl gap-8 lg:grid-cols-[1.15fr_0.85fr]">
        <section className="flex flex-col gap-6">
          <header className="space-y-3">
            <p className="text-sm uppercase tracking-[0.3em] text-yellow-400">
              LinkedIn Post to Video
            </p>
            <h1 className="text-4xl font-bold tracking-tight">
              Paste a post. Get a Peter and Stewie video.
            </h1>
            <p className="max-w-3xl text-sm leading-6 text-zinc-400">
              1. Paste a LinkedIn URL or post text. 2. Generate Peter and Stewie
              scripts. 3. Compare 4 video variants and render the winners.
            </p>
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-yellow-400/40 bg-yellow-400/10 px-4 py-2 text-xs font-medium text-yellow-100">
              <span className="uppercase tracking-[0.18em] text-yellow-300">
                Configured For
              </span>
              <span>{activeCompany.name}</span>
              <span className="text-yellow-200/70">
                Assets: /public/assets/{activeCompany.assetFolder}
              </span>
              <span className="text-yellow-200/70">
                CTA: {activeCompany.discountCode}
              </span>
            </div>
          </header>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Step 1: Add the post</h2>
              <span className="text-xs text-zinc-500">Apify-backed</span>
            </div>
            <div className="space-y-3">
              <input
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-zinc-100 outline-none transition focus:border-yellow-400"
                value={linkedinUrl}
                onChange={(event) => setLinkedinUrl(event.target.value)}
                placeholder="Paste a LinkedIn post URL"
              />
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={handleExtract}
                  disabled={extractState.kind === "loading"}
                  className="inline-flex items-center justify-center rounded-xl bg-yellow-400 px-5 py-2.5 text-sm font-bold text-black transition hover:bg-yellow-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {extractState.kind === "loading" ? "Extracting..." : "Extract post"}
                </button>
                <button
                  onClick={handleRewrite}
                  disabled={rewriteState.kind === "loading"}
                  className="inline-flex items-center justify-center rounded-xl border border-yellow-400 px-5 py-2.5 text-sm font-bold text-yellow-400 transition hover:bg-yellow-400 hover:text-black disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {rewriteState.kind === "loading"
                    ? "Generating scripts..."
                    : "Generate Peter & Stewie scripts"}
                </button>
              </div>

              {extractState.kind === "error" && (
                <div className="rounded-xl border border-red-700 bg-red-950 p-3 text-sm whitespace-pre-wrap text-red-200">
                  {extractState.message}
                </div>
              )}

              {extractState.kind === "ready" && (
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                    {extractState.post.authorName && (
                      <span className="rounded bg-zinc-800 px-2 py-1 text-zinc-100">
                        {extractState.post.authorName}
                      </span>
                    )}
                    {extractState.post.companyName && (
                      <span className="rounded bg-zinc-900 px-2 py-1">
                        {extractState.post.companyName}
                      </span>
                    )}
                    {extractState.post.postDate && (
                      <span className="rounded bg-zinc-900 px-2 py-1">
                        {extractState.post.postDate}
                      </span>
                    )}
                  </div>
                  <p className="text-sm leading-6 text-zinc-200 whitespace-pre-wrap">
                    {extractState.post.postText}
                  </p>
                </div>
              )}

              <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Paste post manually
                  </h3>
                  <span className="text-xs text-zinc-500">
                    If the scraper fails
                  </span>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <input
                    className="rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 outline-none transition focus:border-yellow-400"
                    value={manualAuthor}
                    onChange={(event) => setManualAuthor(event.target.value)}
                    placeholder="Author name"
                  />
                  <input
                    className="rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 outline-none transition focus:border-yellow-400"
                    value={manualCompany}
                    onChange={(event) => setManualCompany(event.target.value)}
                    placeholder="Company name"
                  />
                </div>
                <textarea
                  className="mt-3 h-48 w-full rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-sm leading-6 text-zinc-100 outline-none transition focus:border-yellow-400"
                  value={manualPost}
                  onChange={(event) => setManualPost(event.target.value)}
                  placeholder="Paste the original LinkedIn post text here if the scraper fails"
                />
                <p className="mt-2 text-xs text-zinc-500">
                  If scraping fails, paste the original post here and click
                  `Generate Peter & Stewie scripts`.
                </p>
              </div>

              {rewriteState.kind === "error" && (
                <div className="rounded-xl border border-red-700 bg-red-950 p-3 text-sm whitespace-pre-wrap text-red-200">
                  {rewriteState.message}
                </div>
              )}

              {rewriteState.kind === "ready" && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-zinc-100">
                        Hook battle
                      </h3>
                      <span className="text-xs text-zinc-500">
                        Compare the first two lines
                      </span>
                    </div>
                    <div className="grid gap-3 lg:grid-cols-3">
                      {rewriteState.response.variants.map((variant) => {
                        const openingLines = variant.script
                          .split(/\r?\n/)
                          .map((line) => line.trim())
                          .filter(Boolean)
                          .slice(0, 2);
                        const isRecommended =
                          variant.id === rewriteState.response.recommendedVariantId;

                        return (
                          <article
                            key={`hook-${variant.id}`}
                            className={`rounded-xl border p-3 ${
                              isRecommended
                                ? "border-yellow-400 bg-yellow-400/5"
                                : "border-zinc-800 bg-zinc-950/70"
                            }`}
                          >
                            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                              <span className="rounded bg-zinc-800 px-2 py-1 font-semibold text-zinc-100">
                                {variant.angle}
                              </span>
                              {isRecommended && (
                                <span className="rounded bg-yellow-400 px-2 py-1 font-semibold text-black">
                                  recommended
                                </span>
                              )}
                            </div>
                            <div className="space-y-2">
                              {openingLines.map((line) => (
                                <p
                                  key={`${variant.id}-${line}`}
                                  className="rounded-lg border border-zinc-800 bg-black/30 px-3 py-2 text-sm font-semibold text-zinc-100"
                                >
                                  {line}
                                </p>
                              ))}
                            </div>
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button
                                onClick={() => handleUseVariant(variant.script)}
                                className="rounded-lg bg-yellow-400 px-3 py-1.5 text-xs font-bold text-black hover:bg-yellow-300"
                              >
                                Use this
                              </button>
                              <button
                                onClick={() => void handleCopyText(openingLines.join("\n"), `${variant.id}-hook`)}
                                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-bold text-zinc-200 hover:bg-zinc-900"
                              >
                                {copyState.value === `${variant.id}-hook`
                                  ? "Copied"
                                  : "Copy hook"}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>

                  {recommendedVariant && (
                    <div className="rounded-xl border border-yellow-400/40 bg-yellow-400/5 p-4">
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <h3 className="text-sm font-semibold text-yellow-300">
                          Hook preview
                        </h3>
                        <span className="rounded bg-yellow-400 px-2 py-1 text-xs font-bold text-black">
                          {recommendedHookScore}/10
                        </span>
                      </div>
                      <p className="mb-2 text-xs text-zinc-400">
                        First two lines of the recommended script. This is the part
                        that needs to stop the scroll.
                      </p>
                      <div className="space-y-2">
                        {recommendedHookLines.map((line) => (
                          <p
                            key={line}
                            className="rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-sm font-semibold text-zinc-100"
                          >
                            {line}
                          </p>
                        ))}
                      </div>
                      <p className="mt-3 text-xs text-zinc-500">
                        Best when the opener feels surprising, emotional, and a bit
                        confrontational.
                      </p>
                      <div className="mt-4 flex flex-wrap gap-3">
                        <button
                          onClick={() => void handleRegenerateHooks()}
                          disabled={hooksOnlyBusy}
                          className="inline-flex items-center justify-center rounded-xl border border-yellow-400 px-4 py-2 text-sm font-bold text-yellow-400 transition hover:bg-yellow-400 hover:text-black disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {hooksOnlyBusy
                            ? "Regenerating hooks..."
                            : "Regenerate hooks only"}
                        </button>
                      </div>
                    </div>
                  )}

                  {rewriteState.response.variants.map((variant) => {
                    const isRecommended =
                      variant.id === rewriteState.response.recommendedVariantId;
                    return (
                      <article
                        key={variant.id}
                        className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4"
                      >
                        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded bg-zinc-800 px-2 py-1 font-semibold text-zinc-100">
                            {variant.angle}
                          </span>
                          <span className="rounded bg-zinc-900 px-2 py-1 text-zinc-400">
                            score: {variant.score}
                          </span>
                          {isRecommended && (
                            <span className="rounded bg-yellow-400 px-2 py-1 font-semibold text-black">
                              recommended
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-semibold text-zinc-100">
                          {variant.title}
                        </h3>
                        <p className="mt-1 text-xs text-zinc-500">
                          Peter and Stewie dialogue
                        </p>
                        <p className="mt-2 text-sm text-yellow-400">{variant.hook}</p>
                        <p className="mt-3 text-sm leading-6 whitespace-pre-wrap text-zinc-200">
                          {variant.script}
                        </p>
                        <p className="mt-3 text-xs text-zinc-400">
                          Caption: {variant.caption}
                        </p>
                        <p className="mt-1 text-xs text-zinc-500">
                          Visual beats: {variant.visualBeats.join(" • ")}
                        </p>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Single custom preview</h2>
              <span className="text-xs text-zinc-500">
                Optional legacy editor
              </span>
            </div>

            <p className="mb-4 text-xs leading-5 text-zinc-500">
              Format tips:
              <span className="ml-2 inline-block rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-200">
                Name: line
              </span>
              <span className="ml-2 inline-block rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-200">
                [image.jpg] line
              </span>
              <span className="ml-2 inline-block rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-200">
                {"{highlight phrase}"}
              </span>
            </p>

            <textarea
              className="h-72 w-full rounded-xl border border-zinc-700 bg-zinc-900 p-4 font-mono text-sm leading-6 text-zinc-100 outline-none transition focus:border-yellow-400"
              value={script}
              onChange={(event) => setScript(event.target.value)}
              spellCheck={false}
            />

            <div className="mt-4 flex flex-wrap gap-3">
              <button
                onClick={handleGenerate}
                disabled={state.kind === "loading"}
                className="inline-flex items-center justify-center rounded-xl bg-yellow-400 px-6 py-3 text-sm font-bold text-black transition hover:bg-yellow-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {state.kind === "loading"
                  ? `Generating… ${Math.round(state.progress * 100)}%`
                  : "Preview video"}
              </button>
            </div>

            {state.kind === "loading" && (
              <div className="mt-3 space-y-1">
                <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full bg-yellow-400 transition-[width] duration-200"
                    style={{ width: `${Math.round(state.progress * 100)}%` }}
                  />
                </div>
                <p className="text-xs capitalize text-zinc-500">{state.stage}</p>
              </div>
            )}

            {state.kind === "error" && (
              <div className="mt-4 rounded-xl border border-red-700 bg-red-950 p-3 text-sm whitespace-pre-wrap text-red-200">
                {state.message}
              </div>
            )}

            {state.kind === "ready" && (
              <div className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold text-zinc-100">
                    Automation decisions
                  </h2>
                  <span className="text-xs text-zinc-500">
                    {state.response.segments.length} segments
                  </span>
                </div>
                <div className="space-y-3">
                  {state.response.segments.map((segment) => (
                    <article
                      key={segment.id}
                      className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3"
                    >
                      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded bg-zinc-800 px-2 py-1 font-semibold capitalize text-zinc-100">
                          {segment.speaker}
                        </span>
                        <span className="rounded bg-zinc-900 px-2 py-1 text-zinc-400">
                          speaker: {segment.speakerSource}
                        </span>
                        <span className="rounded bg-zinc-900 px-2 py-1 text-zinc-400">
                          highlights: {segment.highlightSource}
                        </span>
                      </div>
                      <p className="text-sm text-zinc-200">{segment.text}</p>
                      <p className="mt-2 text-xs text-zinc-400">
                        Highlight phrases:{" "}
                        {segment.highlightPhrases.length > 0
                          ? segment.highlightPhrases.join(", ")
                          : "none"}
                      </p>
                      <p className="mt-1 text-xs text-zinc-400">
                        B-roll:{" "}
                        {segment.broll
                          ? `${segment.broll.source} (${segment.broll.start.toFixed(2)}s-${segment.broll.end.toFixed(2)}s)`
                          : "none"}
                      </p>
                      {segment.broll?.query && (
                        <p className="mt-1 text-xs text-zinc-500">
                          Query: {segment.broll.query}
                        </p>
                      )}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          onClick={() => {
                            const audio = new Audio(segment.audioUrl);
                            setPlayingAudio(segment.id);
                            audio.onended = () => setPlayingAudio(null);
                            void audio.play();
                          }}
                          className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-900"
                        >
                          {playingAudio === segment.id ? "Playing..." : "Play audio"}
                        </button>
                        <button
                          onClick={() =>
                            void handleRegenerateSegment(
                              segment.lineNumber,
                              `${segment.speaker}: ${segment.text}`,
                              segment.id,
                            )
                          }
                          className="rounded-lg border border-yellow-400 px-3 py-1.5 text-xs font-semibold text-yellow-400 hover:bg-yellow-400 hover:text-black"
                        >
                          {regeneratingSegmentId === segment.id ? "Regenerating..." : "Regenerate"}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-col gap-3 border-t border-zinc-800 pt-4">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={handleRender}
                  disabled={state.kind !== "ready" || renderState.kind === "rendering"}
                  className="inline-flex items-center justify-center rounded-xl bg-yellow-400 px-5 py-2.5 text-sm font-bold text-black transition hover:bg-yellow-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {renderState.kind === "rendering"
                    ? `Preparing… ${Math.round(renderState.progress * 100)}%`
                    : "Generate single preview output"}
                </button>
                {renderState.kind === "rendered" && (
                  <a
                    key={renderState.at}
                    href={`/api/render/file?companyId=${selectedCompanyId}&variantId=${SINGLE_PREVIEW_VARIANT_ID}&t=${renderState.at}`}
                    download
                    className="inline-flex items-center justify-center rounded-xl border border-yellow-400 bg-transparent px-5 py-2.5 text-sm font-bold text-yellow-400 transition hover:bg-yellow-400 hover:text-black"
                  >
                    Download MP4
                  </a>
                )}
                {state.kind !== "ready" && renderState.kind === "idle" && (
                  <span className="text-xs text-zinc-500">
                    Generate a preview first to enable rendering.
                  </span>
                )}
              </div>

              {renderState.kind === "rendering" && (
                <div className="space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full bg-yellow-400 transition-[width] duration-200"
                      style={{ width: `${Math.round(renderState.progress * 100)}%` }}
                    />
                  </div>
                  <p className="text-xs capitalize text-zinc-500">
                    {renderState.stage}
                  </p>
                </div>
              )}

              {renderState.kind === "error" && (
                <div className="rounded-xl border border-red-700 bg-red-950 p-3 text-sm whitespace-pre-wrap text-red-200">
                  {renderState.message}
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="flex flex-col gap-4">
          {variantCards.length > 0 && (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-xl font-semibold">Video Variants</h2>
                <span className="text-xs uppercase tracking-[0.2em] text-zinc-500">
                  4 outputs
                </span>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {variantCards.map((card) => {
                  const previewFrames =
                    card.preview.kind === "ready"
                      ? card.preview.props.segments.reduce(
                          (sum, segment) => sum + segment.durationInFrames,
                          0,
                        )
                      : 1;

                  return (
                    <article
                      key={card.variant.id}
                      className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4"
                    >
                      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded bg-zinc-800 px-2 py-1 font-semibold text-zinc-100">
                          {card.variant.title}
                        </span>
                        <span className="rounded bg-zinc-900 px-2 py-1 text-zinc-400">
                          B-roll: {card.variant.enableBroll ? "on" : "off"}
                        </span>
                        {card.variant.recommended && (
                          <span className="rounded bg-yellow-400 px-2 py-1 font-semibold text-black">
                            best script
                          </span>
                        )}
                      </div>

                      <p className="mb-3 text-sm leading-6 whitespace-pre-wrap text-zinc-300">
                        {card.variant.script.split(/\r?\n/).slice(0, 2).join("\n")}
                      </p>

                      <div
                        className="overflow-hidden rounded-2xl border border-zinc-800 bg-black"
                        style={{ aspectRatio: "9 / 16" }}
                      >
                        {card.preview.kind === "ready" ? (
                          <Player
                            component={MainComposition}
                            durationInFrames={previewFrames}
                            fps={30}
                            compositionWidth={1080}
                            compositionHeight={1920}
                            inputProps={card.preview.props}
                            controls
                            style={{ width: "100%", height: "100%" }}
                          />
                        ) : card.preview.kind === "loading" ? (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center text-sm text-zinc-500">
                            <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                              <div
                                className="h-full bg-yellow-400 transition-[width] duration-200"
                                style={{ width: `${Math.round(card.preview.progress * 100)}%` }}
                              />
                            </div>
                            <span>{card.preview.stage}</span>
                          </div>
                        ) : card.preview.kind === "error" ? (
                          <div className="flex h-full w-full items-center justify-center px-6 text-center text-sm text-red-300">
                            {card.preview.message}
                          </div>
                        ) : (
                          <div className="flex h-full w-full items-center justify-center px-6 text-center text-sm text-zinc-600">
                            Preview not generated yet.
                          </div>
                        )}
                      </div>

                      <div className="mt-4 flex flex-wrap gap-3">
                        <button
                          onClick={() => handleUseVariant(card.variant.script)}
                          className="inline-flex items-center justify-center rounded-xl bg-yellow-400 px-4 py-2 text-sm font-bold text-black transition hover:bg-yellow-300"
                        >
                          Use this script
                        </button>
                        <button
                          onClick={() => void handleCopyText(card.variant.script, card.variant.id)}
                          className="inline-flex items-center justify-center rounded-xl border border-zinc-700 px-4 py-2 text-sm font-bold text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-900"
                        >
                          {copyState.value === card.variant.id ? "Copied" : "Copy script"}
                        </button>
                        <button
                          onClick={() => void handleRenderVariant(card.variant.id)}
                          disabled={card.preview.kind !== "ready" || card.render.kind === "rendering"}
                          className="inline-flex items-center justify-center rounded-xl border border-yellow-400 px-4 py-2 text-sm font-bold text-yellow-400 transition hover:bg-yellow-400 hover:text-black disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {card.render.kind === "queued"
                            ? "Queued"
                            : card.render.kind === "rendering"
                              ? `Creating MP4… ${Math.round(card.render.progress * 100)}%`
                              : "Create MP4"}
                        </button>
                        {card.render.kind === "rendered" && (
                          <a
                            key={`${card.variant.id}-${card.render.at}`}
                            href={`/api/render/file?companyId=${selectedCompanyId}&variantId=${card.variant.id}&t=${card.render.at}`}
                            download
                            className="inline-flex items-center justify-center rounded-xl border border-green-400 px-4 py-2 text-sm font-bold text-green-400 transition hover:bg-green-400 hover:text-black"
                          >
                            Download video
                          </a>
                        )}
                      </div>

                      {card.render.kind === "idle" && card.preview.kind === "ready" && (
                        <p className="mt-3 text-xs text-zinc-500">
                          Click `Create MP4` to generate the final downloadable video.
                        </p>
                      )}

                      {card.render.kind === "rendered" && (
                        <p className="mt-3 text-xs text-green-400">
                          Your final video is ready. Click `Download video`.
                        </p>
                      )}

                      {card.render.kind === "error" && (
                        <div className="mt-3 rounded-xl border border-red-700 bg-red-950 p-3 text-sm whitespace-pre-wrap text-red-200">
                          {card.render.message}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold">Preview</h2>
            <span className="text-xs uppercase tracking-[0.2em] text-zinc-500">
              9:16
            </span>
          </div>
          <div
            className="overflow-hidden rounded-2xl border border-zinc-800 bg-black"
            style={{ aspectRatio: "9 / 16" }}
          >
            {state.kind === "ready" ? (
              <Player
                component={MainComposition}
                durationInFrames={totalFrames}
                fps={30}
                compositionWidth={1080}
                compositionHeight={1920}
                inputProps={state.props}
                controls
                style={{ width: "100%", height: "100%" }}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center px-8 text-center text-sm text-zinc-600">
                {state.kind === "loading"
                  ? "Generating audio, timing captions, and verifying B-roll..."
                  : "This is the legacy single-preview area. Use the Video Variants section above for the 4-output workflow."}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
