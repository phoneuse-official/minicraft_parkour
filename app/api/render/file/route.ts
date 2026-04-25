import path from "node:path";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { getCompanyConfig } from "@/config/brand";
import { getCompanyScopedVariantId, isSafeVariantId } from "@/lib/variant";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function formatMtimeStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const company = getCompanyConfig(searchParams.get("companyId"));
  if (!company) {
    return Response.json(
      { error: "`companyId` must be one of: interviewcoder, cluely." },
      { status: 400 },
    );
  }

  const variantId = searchParams.get("variantId");
  if (!isSafeVariantId(variantId)) {
    return Response.json(
      { error: "`variantId` must be a lowercase slug." },
      { status: 400 },
    );
  }

  const scopedVariantId = getCompanyScopedVariantId(company.id, variantId);
  const outputPath = path.join(
    process.cwd(),
    "public",
    "generated",
    "renders",
    `${scopedVariantId}.mp4`,
  );

  let stats;
  try {
    stats = await stat(outputPath);
  } catch {
    return Response.json(
      { error: "No rendered video found. Render first." },
      { status: 404 },
    );
  }

  const filename = `brainrot-${company.id}-${variantId}-${formatMtimeStamp(stats.mtime)}.mp4`;
  const nodeStream = createReadStream(outputPath);
  const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;

  return new Response(webStream, {
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(stats.size),
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
