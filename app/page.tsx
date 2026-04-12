"use client";

import { useCallback, useMemo, useState } from "react";
import { Player } from "@remotion/player";
import { MainComposition } from "@/remotion/MainComposition";
import { toFrameSegments } from "@/lib/toFrameSegments";
import type {
  GenerateResponse,
  MainCompositionInputProps,
} from "@/lib/types";

const DEFAULT_SCRIPT = `Hey Stewie, check out this crazy app.
What is this absolute madness?
It writes brainrot videos for you.
Now the phone screen turns bright red and everything melts down.`;

type UiState =
  | { kind: "idle" }
  | { kind: "loading" }
  | {
      kind: "ready";
      props: MainCompositionInputProps;
      response: GenerateResponse;
    }
  | { kind: "error"; message: string };

export default function Home() {
  const [script, setScript] = useState(DEFAULT_SCRIPT);
  const [state, setState] = useState<UiState>({ kind: "idle" });

  const handleGenerate = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script }),
      });
      const data = await res.json();
      if (!res.ok) {
        setState({
          kind: "error",
          message: data.error ?? `HTTP ${res.status}`,
        });
        return;
      }
      const response = data as GenerateResponse;
      const props = toFrameSegments(response);
      setState({ kind: "ready", props, response });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setState({ kind: "error", message });
    }
  }, [script]);

  const totalFrames = useMemo(() => {
    if (state.kind !== "ready") {
      return 150;
    }
    return (
      state.props.segments.reduce((sum, segment) => sum + segment.durationInFrames, 0) ||
      150
    );
  }, [state]);

  return (
    <main className="min-h-screen bg-zinc-950 px-6 py-8 text-white">
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(340px,0.95fr)]">
        <section className="flex flex-col gap-4">
          <div className="space-y-3">
            <p className="text-xs font-medium uppercase tracking-[0.28em] text-yellow-400">
              Automated Director
            </p>
            <h1 className="text-3xl font-bold tracking-tight">
              Brainrot Video Generator
            </h1>
            <p className="max-w-2xl text-sm text-zinc-400">
              Plain lines are fine. The app can infer speakers, highlight
              phrases, and timed B-roll. Optional overrides still work:
              <span className="mx-1 inline-block rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-200">
                Name: line
              </span>
              <span className="mr-1 inline-block rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-200">
                [image.jpg] line
              </span>
              <span className="inline-block rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-200">
                {"{highlight phrase}"}
              </span>
            </p>
          </div>

          <textarea
            className="h-72 w-full rounded-xl border border-zinc-700 bg-zinc-900 p-4 font-mono text-sm leading-6 text-zinc-100 outline-none transition focus:border-yellow-400"
            value={script}
            onChange={(event) => setScript(event.target.value)}
            spellCheck={false}
          />

          <button
            onClick={handleGenerate}
            disabled={state.kind === "loading"}
            className="inline-flex items-center justify-center rounded-xl bg-yellow-400 px-6 py-3 text-sm font-bold text-black transition hover:bg-yellow-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {state.kind === "loading" ? "Generating..." : "Generate"}
          </button>

          {state.kind === "error" && (
            <div className="rounded-xl border border-red-700 bg-red-950 p-3 text-sm text-red-200 whitespace-pre-wrap">
              {state.message}
            </div>
          )}

          {state.kind === "ready" && (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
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
                    {segment.broll?.attributionUrl && (
                      <a
                        className="mt-1 inline-block text-xs text-yellow-400 underline-offset-2 hover:underline"
                        href={segment.broll.attributionUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Source:{" "}
                        {segment.broll.attributionSource ??
                          segment.broll.attributionUrl}
                      </a>
                    )}
                  </article>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-zinc-800 pt-4 text-xs text-zinc-500">
            <p className="mb-1 font-semibold text-zinc-300">To export an MP4</p>
            <p>
              After the preview looks right, run
              <span className="mx-1 inline-block rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-zinc-200">
                npm run render
              </span>
              to write
              <span className="mx-1 inline-block rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-zinc-200">
                out.mp4
              </span>
              in the project root.
            </p>
          </div>
        </section>

        <section className="flex flex-col gap-4">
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
                  : "Click Generate to preview the automated version."}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
