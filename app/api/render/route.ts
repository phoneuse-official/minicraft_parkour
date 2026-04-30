import path from "node:path";
import os from "node:os";
import { cp, mkdir, readFile, stat } from "node:fs/promises";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import { getCompanyConfig } from "@/config/brand";
import {
  GENERATED_DIR,
  GENERATED_RENDERS_DIR,
  getGeneratedPropsPath,
  getGeneratedRenderPath,
} from "@/lib/generatedPaths";
import {
  isSelectedBackgroundVideo,
  type MainCompositionInputProps,
} from "@/lib/types";
import { isSafeVariantId } from "@/lib/variant";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 600;

const ENTRY_POINT = path.join(process.cwd(), "remotion", "index.ts");
const COMPOSITION_ID = "Main";
const RENDER_CONCURRENCY = Math.max(2, os.cpus().length - 1);

type G = typeof globalThis & {
  __remotionBundleUrl?: string;
  __remotionIsRendering?: boolean;
};

const g = globalThis as G;

function encodeSse(event: string, data: unknown): Uint8Array {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  return new TextEncoder().encode(payload);
}

async function loadInputProps(filePath: string): Promise<MainCompositionInputProps> {
  const raw = await readFile(filePath, "utf8");
  const props = JSON.parse(raw) as MainCompositionInputProps;
  const background = isSelectedBackgroundVideo(props.background)
    ? props.background
    : null;
  if (props.background != null && background === null) {
    console.warn(`Render: discarding malformed background in ${filePath}`);
  }
  return {
    ...props,
    background,
  };
}

export async function POST(req: Request) {
  let body: { companyId?: unknown; variantId?: unknown; quality?: "draft" | "final" } = {};
  try {
    body = (await req.json()) as {
      companyId?: unknown;
      variantId?: unknown;
      quality?: "draft" | "final";
    };
  } catch {
  }

  const company = getCompanyConfig(body.companyId);
  if (!company) {
    return Response.json(
      { error: "`companyId` must be one of: interviewcoder, cluely." },
      { status: 400 },
    );
  }

  if (!isSafeVariantId(body.variantId)) {
    return Response.json(
      { error: "`variantId` must be a lowercase slug." },
      { status: 400 },
    );
  }

  const quality = body.quality === "draft" ? "draft" : "final";
  const inputPropsPath = getGeneratedPropsPath(company.id, body.variantId);
  const outputPath = getGeneratedRenderPath(company.id, body.variantId);

  try {
    await stat(inputPropsPath);
  } catch {
    return Response.json(
      { error: `Generate variant ${body.variantId} first — no props found.` },
      { status: 400 },
    );
  }

  if (g.__remotionIsRendering) {
    return Response.json(
      { error: "A render is already in progress." },
      { status: 409 },
    );
  }

  g.__remotionIsRendering = true;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encodeSse(event, data));
      };

      try {
        const inputProps = await loadInputProps(inputPropsPath);
        if (inputProps.companyId !== company.id) {
          throw new Error(
            `Generated props belong to ${inputProps.companyId}, not ${company.id}.`,
          );
        }

        if (!g.__remotionBundleUrl) {
          send("progress", { progress: 0, stage: "bundling" });
          g.__remotionBundleUrl = await bundle({
            entryPoint: ENTRY_POINT,
            webpackOverride: (current) => ({
              ...current,
              resolve: {
                ...current.resolve,
                alias: {
                  ...(current.resolve?.alias ?? {}),
                  "@": process.cwd(),
                },
              },
            }),
          });
        }

        // Sync dynamically generated assets into the cached bundle so the
        // Remotion serve-handler can find b-roll, audio, and props at render time.
        send("progress", { progress: 0.01, stage: "syncing assets" });
        const dstGenDir = path.join(g.__remotionBundleUrl!, "public", "generated");
        await mkdir(GENERATED_DIR, { recursive: true });
        await cp(GENERATED_DIR, dstGenDir, {
          recursive: true,
          force: true,
          filter: (source) =>
            source !== GENERATED_RENDERS_DIR &&
            !source.startsWith(`${GENERATED_RENDERS_DIR}${path.sep}`),
        });

        const envVariables = {
          NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
        };

        send("progress", { progress: 0.02, stage: "selecting" });
        const composition = await selectComposition({
          serveUrl: g.__remotionBundleUrl,
          id: COMPOSITION_ID,
          inputProps,
          envVariables,
        });

        send("progress", { progress: 0.05, stage: "rendering" });
        await mkdir(path.dirname(outputPath), { recursive: true });
        await renderMedia({
          composition,
          serveUrl: g.__remotionBundleUrl,
          codec: "h264",
          pixelFormat: "yuv420p",
          imageFormat: "jpeg",
          outputLocation: outputPath,
          inputProps,
          envVariables,
          overwrite: true,
          jpegQuality: quality === "draft" ? 60 : 90,
          concurrency: RENDER_CONCURRENCY,
          timeoutInMilliseconds: 120_000,
          onProgress: ({ progress, stitchStage }) => {
            send("progress", {
              progress: 0.05 + progress * 0.95,
              stage: stitchStage === "muxing" ? "muxing" : "rendering",
            });
          },
        });

        const { size } = await stat(outputPath);
        send("done", { sizeBytes: size });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error);
        send("error", { message });
      } finally {
        g.__remotionIsRendering = false;
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
