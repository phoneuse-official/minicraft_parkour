import { NextResponse } from "next/server";

import { getCompanyConfig } from "@/config/brand";
import { appendHistoryEntry } from "@/lib/history";
import { rewriteLinkedinPostToViralScripts } from "@/lib/viralRewrite";
import type { ViralRewriteRequest } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: ViralRewriteRequest;
  try {
    body = (await req.json()) as ViralRewriteRequest;
  } catch {
    return NextResponse.json(
      { error: "Body must be JSON with a `post` field." },
      { status: 400 },
    );
  }

  if (!body.post || typeof body.post.postText !== "string" || body.post.postText.trim() === "") {
    return NextResponse.json(
      { error: "`post.postText` must be a non-empty string." },
      { status: 400 },
    );
  }

  const company = getCompanyConfig(body.companyId);
  if (!company) {
    return NextResponse.json(
      { error: "`companyId` must be one of: interviewcoder, cluely." },
      { status: 400 },
    );
  }

  try {
    const response = await rewriteLinkedinPostToViralScripts(
      company,
      body.post,
      body.mode ?? "full",
      body.intensity ?? "normal",
    );
    await appendHistoryEntry(body.post, response);
    return NextResponse.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
