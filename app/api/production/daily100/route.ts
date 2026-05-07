import { isCompanyId, type CompanyId } from "@/config/brand";
import type { AutoProduceMode } from "@/lib/autoProduceClient";
import {
  createDaily100Job,
  getLatestProductionJob,
  getProductionJob,
  requestStopProductionJob,
  setProductionRenderPaused,
} from "@/lib/productionQueue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function parseCompany(value: unknown): CompanyId {
  return isCompanyId(value) ? value : "interviewcoder";
}

function parseProductionMode(value: unknown): AutoProduceMode {
  return value === "quality" ? "quality" : "fast";
}

function parseRenderQuality(value: unknown): "draft" | "final" {
  return value === "final" ? "final" : "draft";
}

function parsePositiveInt(value: unknown, fallback: number, max: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(1, Math.min(max, Math.floor(parsed)));
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const jobId = url.searchParams.get("jobId");
  const job = jobId ? getProductionJob(jobId) : getLatestProductionJob();
  return Response.json({ job });
}

export async function POST(req: Request) {
  let body: {
    action?: unknown;
    jobId?: unknown;
    companyId?: unknown;
    productionMode?: unknown;
    targetVideos?: unknown;
    batchSize?: unknown;
    maxBatches?: unknown;
    scanFirst?: unknown;
    renderQuality?: unknown;
  } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
  }

  if (body.action === "stop") {
    const job = requestStopProductionJob(
      typeof body.jobId === "string" ? body.jobId : undefined,
    );
    if (!job) {
      return Response.json({ error: "No production job found." }, { status: 404 });
    }
    return Response.json({ job });
  }

  if (body.action === "pause-render" || body.action === "resume-render") {
    const job = setProductionRenderPaused(
      typeof body.jobId === "string" ? body.jobId : undefined,
      body.action === "pause-render",
    );
    if (!job) {
      return Response.json({ error: "No production job found." }, { status: 404 });
    }
    return Response.json({ job });
  }

  const job = createDaily100Job({
    companyId: parseCompany(body.companyId),
    productionMode: parseProductionMode(body.productionMode),
    renderQuality: parseRenderQuality(body.renderQuality),
    targetVideos: parsePositiveInt(body.targetVideos, 100, 150),
    batchSize: parsePositiveInt(body.batchSize, 5, 5),
    maxBatches: parsePositiveInt(body.maxBatches, 28, 80),
    scanFirst: body.scanFirst !== false,
  });
  return Response.json({ job });
}
