// app/page.tsx
"use client";

import { useCallback, useMemo, useState } from "react";
import { Player } from "@remotion/player";
import { MainComposition } from "@/remotion/MainComposition";
import { toFrameSegments } from "@/lib/toFrameSegments";
import type {
  GenerateResponse,
  MainCompositionInputProps,
} from "@/lib/types";

const DEFAULT_SCRIPT = `Peter: Hey Stewie, check out this crazy app.
Stewie: [test-broll.jpg] What is this absolute madness?
Peter: It writes brainrot videos for you.`;

type UiState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; props: MainCompositionInputProps }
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
      const resp = data as GenerateResponse;
      const props = toFrameSegments(resp);
      setState({ kind: "ready", props });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setState({ kind: "error", message });
    }
  }, [script]);

  const totalFrames = useMemo(() => {
    if (state.kind !== "ready") return 150;
    return (
      state.props.segments.reduce((s, seg) => s + seg.durationInFrames, 0) ||
      150
    );
  }, [state]);

  return (
    <main className="min-h-screen bg-zinc-950 text-white p-6">
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left column: controls */}
        <section className="flex flex-col gap-4">
          <h1 className="text-3xl font-bold">Brainrot Video Generator</h1>
          <p className="text-sm text-zinc-400">
            Format:{" "}
            <code className="bg-zinc-800 px-1 rounded">Name: line</code> or{" "}
            <code className="bg-zinc-800 px-1 rounded">
              Name: [image.jpg] line
            </code>
            . One per line.
          </p>
          <textarea
            className="w-full h-64 bg-zinc-900 border border-zinc-700 rounded p-3 font-mono text-sm"
            value={script}
            onChange={(e) => setScript(e.target.value)}
            spellCheck={false}
          />
          <button
            onClick={handleGenerate}
            disabled={state.kind === "loading"}
            className="bg-yellow-400 text-black font-bold py-3 px-6 rounded hover:bg-yellow-300 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {state.kind === "loading" ? "Generating…" : "Generate"}
          </button>

          {state.kind === "error" && (
            <div className="bg-red-950 border border-red-700 text-red-200 rounded p-3 text-sm whitespace-pre-wrap">
              {state.message}
            </div>
          )}

          <div className="text-xs text-zinc-500 mt-4 border-t border-zinc-800 pt-4">
            <p className="font-semibold text-zinc-400 mb-1">To export an MP4:</p>
            <p>
              After you&apos;re happy with the preview, open a terminal and run{" "}
              <code className="bg-zinc-800 px-1 rounded">npm run render</code>.
              The final video will be written to{" "}
              <code className="bg-zinc-800 px-1 rounded">out.mp4</code> in the
              project root.
            </p>
          </div>
        </section>

        {/* Right column: player */}
        <section className="flex flex-col gap-4">
          <h2 className="text-xl font-semibold">Preview</h2>
          <div
            className="bg-black rounded overflow-hidden"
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
              <div className="h-full w-full flex items-center justify-center text-zinc-600 text-sm">
                {state.kind === "loading"
                  ? "Generating audio and timings…"
                  : "Click Generate to preview."}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
