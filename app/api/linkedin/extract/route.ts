import { NextResponse } from "next/server";

import { extractLinkedinPost } from "@/lib/apify";
import type { LinkedinExtractRequest, LinkedinExtractResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: LinkedinExtractRequest;
  try {
    body = (await req.json()) as LinkedinExtractRequest;
  } catch {
    return NextResponse.json(
      { error: "Body must be JSON with a `url` field." },
      { status: 400 },
    );
  }

  if (typeof body.url !== "string" || body.url.trim() === "") {
    return NextResponse.json(
      { error: "`url` must be a non-empty string." },
      { status: 400 },
    );
  }

  try {
    const post = await extractLinkedinPost(body.url.trim());
    const response: LinkedinExtractResponse = { post };
    return NextResponse.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const isUserInputIssue =
      message.includes("valid LinkedIn URL") ||
      message.includes("LinkedIn post URL") ||
      message.includes("paste the post text manually");

    return NextResponse.json(
      {
        error: message,
        fallback:
          "If extraction keeps failing, use the manual fallback box and paste the original LinkedIn post text.",
      },
      { status: isUserInputIssue ? 400 : 500 },
    );
  }
}
