import { NextResponse } from "next/server";

import { getCompanyConfig } from "@/config/brand";
import { fileExists, markDecision, withDiscoveryLock } from "@/lib/discovery/store";
import { getGeneratedRenderPath } from "@/lib/generatedPaths";
import { isSafeVariantId } from "@/lib/variant";
import type { QueueStatus } from "@/lib/discovery/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isDecision(value: unknown): value is Exclude<QueueStatus, "new" | "expired"> {
  return (
    value === "bridge-rejected" ||
    value === "generated" ||
    value === "rendered" ||
    value === "published" ||
    value === "rejected"
  );
}

export async function PATCH(req: Request) {
  let body: {
    candidateId?: unknown;
    companyId?: unknown;
    decision?: unknown;
    reason?: unknown;
    variantIds?: unknown;
    renderedVariantId?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Body must be JSON." }, { status: 400 });
  }

  if (typeof body.candidateId !== "string" || body.candidateId.trim() === "") {
    return NextResponse.json({ error: "`candidateId` is required." }, { status: 400 });
  }
  const company = getCompanyConfig(body.companyId);
  if (!company) {
    return NextResponse.json(
      { error: "`companyId` must be one of: interviewcoder, cluely." },
      { status: 400 },
    );
  }
  if (!isDecision(body.decision)) {
    return NextResponse.json({ error: "Invalid `decision`." }, { status: 400 });
  }

  const variantIds = Array.isArray(body.variantIds)
    ? body.variantIds.filter((value): value is string => isSafeVariantId(value))
    : undefined;
  let renderedFilePath: string | undefined;
  let renderedVariantId: string | undefined;
  if (body.decision === "rendered") {
    if (!isSafeVariantId(body.renderedVariantId)) {
      return NextResponse.json(
        { error: "`renderedVariantId` must be a lowercase slug." },
        { status: 400 },
      );
    }
    renderedVariantId = body.renderedVariantId;
    renderedFilePath = getGeneratedRenderPath(company.id, renderedVariantId);
    if (!(await fileExists(renderedFilePath))) {
      return NextResponse.json(
        { error: "Rendered file does not exist for that variant." },
        { status: 404 },
      );
    }
  }

  try {
    await withDiscoveryLock(async () => {
      await markDecision({
        candidateId: body.candidateId as string,
        companyId: company.id,
        decision: body.decision as Exclude<QueueStatus, "new" | "expired">,
        reason: typeof body.reason === "string" ? body.reason : undefined,
        variantIds,
        renderedVariantId,
        renderedFilePath,
      });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
