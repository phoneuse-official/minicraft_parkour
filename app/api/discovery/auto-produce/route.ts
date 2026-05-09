import { isCompanyId, type CompanyId } from "@/config/brand";
import {
  runAutoProduce,
  type AutoProduceMode,
  type AutoProduceProgress,
} from "@/lib/autoProduceClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 5400;

function parseCompany(value: unknown): CompanyId {
  return isCompanyId(value) ? value : "interviewcoder";
}

function parsePositiveInt(value: unknown, fallback: number, max: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(1, Math.min(max, Math.floor(parsed)));
}

function parseProductionMode(value: unknown): AutoProduceMode {
  return value === "quality" ? "quality" : "fast";
}

export async function POST(req: Request) {
  let body: {
    companyId?: unknown;
    limit?: unknown;
    variantsPerCandidate?: unknown;
    maxRenders?: unknown;
    scanFirst?: unknown;
    scanResetFirst?: unknown;
    renderQuality?: unknown;
    productionMode?: unknown;
  } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, payload: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`),
        );
      };

      void runAutoProduce({
        baseUrl: new URL(req.url).origin,
        companyId: parseCompany(body.companyId),
        limit: parsePositiveInt(body.limit, 40, 40),
        variantsPerCandidate: parsePositiveInt(body.variantsPerCandidate, 1, 4),
        maxRenders: parsePositiveInt(body.maxRenders, 1, 5),
        scanFirst: body.scanFirst !== false,
        scanResetFirst: body.scanResetFirst !== false,
        renderQuality: body.renderQuality === "draft" ? "draft" : "final",
        productionMode: parseProductionMode(body.productionMode),
        onProgress: (event: AutoProduceProgress) => send("progress", event),
      })
        .then((result) => {
          send("done", result);
          controller.close();
        })
        .catch((error) => {
          send("error", {
            message: error instanceof Error ? error.message : String(error),
          });
          controller.close();
        });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
