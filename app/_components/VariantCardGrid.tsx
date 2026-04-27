"use client";

import { Player } from "@remotion/player";

import { MainComposition } from "@/remotion/MainComposition";
import type { GenerateResponse, MainCompositionInputProps } from "@/lib/types";
import type { VideoVariant } from "@/lib/variant";
import type { CompanyId } from "@/config/brand";

export type VariantPreviewState =
  | { kind: "idle" }
  | { kind: "loading"; progress: number; stage: string }
  | { kind: "ready"; props: MainCompositionInputProps; response: GenerateResponse }
  | { kind: "error"; message: string };

export type VariantRenderState =
  | { kind: "idle" }
  | { kind: "queued" }
  | { kind: "rendering"; progress: number; stage: string }
  | { kind: "rendered"; at: number }
  | { kind: "error"; message: string };

export type VariantCard = {
  variant: VideoVariant;
  preview: VariantPreviewState;
  render: VariantRenderState;
};

type VariantCardGridProps = {
  cards: VariantCard[];
  companyId: CompanyId;
  copyValue: string | null;
  onEditScript: (variantId: string, script: string) => void;
  onGeneratePreview: (variant: VideoVariant, index: number) => void;
  onUseScript: (script: string) => void;
  onCopyScript: (script: string, key: string) => void;
  onRender: (variantId: string) => void;
};

export function VariantCardGrid({
  cards,
  companyId,
  copyValue,
  onEditScript,
  onGeneratePreview,
  onUseScript,
  onCopyScript,
  onRender,
}: VariantCardGridProps) {
  if (cards.length === 0) {
    return null;
  }

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-semibold">Video Variants</h2>
        <span className="text-xs uppercase tracking-[0.2em] text-zinc-500">
          {cards.length} outputs
        </span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {cards.map((card, index) => {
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

              <label
                htmlFor={`${card.variant.id}-script`}
                className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500"
              >
                Editable script
              </label>
              <textarea
                id={`${card.variant.id}-script`}
                className="mb-3 h-52 w-full rounded-xl border border-zinc-800 bg-zinc-900 p-3 font-mono text-xs leading-5 text-zinc-100 outline-none transition focus:border-yellow-400 disabled:cursor-not-allowed disabled:opacity-60"
                value={card.variant.script}
                onChange={(event) => onEditScript(card.variant.id, event.target.value)}
                disabled={
                  card.preview.kind === "loading" ||
                  card.render.kind === "queued" ||
                  card.render.kind === "rendering"
                }
                spellCheck={false}
              />

              {card.preview.kind === "idle" && (
                <p className="mb-3 text-xs text-yellow-300">
                  Script changed or not generated yet. Generate preview before
                  creating the MP4.
                </p>
              )}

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
                  onClick={() => onGeneratePreview(card.variant, index)}
                  disabled={
                    card.preview.kind === "loading" ||
                    card.render.kind === "queued" ||
                    card.render.kind === "rendering" ||
                    card.variant.script.trim() === ""
                  }
                  className="inline-flex items-center justify-center rounded-xl bg-yellow-400 px-4 py-2 text-sm font-bold text-black transition hover:bg-yellow-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {card.preview.kind === "loading"
                    ? `Generating... ${Math.round(card.preview.progress * 100)}%`
                    : card.preview.kind === "ready"
                      ? "Regenerate preview"
                      : "Generate preview"}
                </button>
                <button
                  onClick={() => onUseScript(card.variant.script)}
                  className="inline-flex items-center justify-center rounded-xl bg-yellow-400 px-4 py-2 text-sm font-bold text-black transition hover:bg-yellow-300"
                >
                  Use this script
                </button>
                <button
                  onClick={() => onCopyScript(card.variant.script, card.variant.id)}
                  className="inline-flex items-center justify-center rounded-xl border border-zinc-700 px-4 py-2 text-sm font-bold text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-900"
                >
                  {copyValue === card.variant.id ? "Copied" : "Copy script"}
                </button>
                <button
                  onClick={() => onRender(card.variant.id)}
                  disabled={card.preview.kind !== "ready" || card.render.kind === "rendering"}
                  className="inline-flex items-center justify-center rounded-xl border border-yellow-400 px-4 py-2 text-sm font-bold text-yellow-400 transition hover:bg-yellow-400 hover:text-black disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {card.render.kind === "queued"
                    ? "Queued"
                    : card.render.kind === "rendering"
                      ? `Creating MP4... ${Math.round(card.render.progress * 100)}%`
                      : "Create MP4"}
                </button>
                {card.render.kind === "rendered" && (
                  <a
                    key={`${card.variant.id}-${card.render.at}`}
                    href={`/api/render/file?companyId=${companyId}&variantId=${card.variant.id}&t=${card.render.at}`}
                    download
                    className="inline-flex items-center justify-center rounded-xl border border-green-400 px-4 py-2 text-sm font-bold text-green-400 transition hover:bg-green-400 hover:text-black"
                  >
                    Download video
                  </a>
                )}
              </div>

              {card.render.kind === "idle" && card.preview.kind === "ready" && (
                <p className="mt-3 text-xs text-zinc-500">
                  Click Create MP4 to generate the final downloadable video.
                </p>
              )}

              {card.render.kind === "rendered" && (
                <p className="mt-3 text-xs text-green-400">
                  Your final video is ready. Click Download video.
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
  );
}
