import "server-only";

import crypto from "node:crypto";

import type { CompanyConfig } from "@/config/brand";
import { openaiStructuredOutput } from "@/lib/openai";
import type { SocialSourcePost } from "@/lib/types";
import type { BridgeDecision, BridgePlan } from "@/lib/discovery/types";

type PlanBridgeResponse = {
  sourcePain: string;
  productConnection: string;
  recommendedHook: string;
  payoffLine: string;
};

type JudgeBridgeResponse = {
  forcedRiskScore: number;
  judgeReasoning: string;
};

const planSchema = {
  type: "object",
  additionalProperties: false,
  required: ["sourcePain", "productConnection", "recommendedHook", "payoffLine"],
  properties: {
    sourcePain: { type: "string" },
    productConnection: { type: "string" },
    recommendedHook: { type: "string" },
    payoffLine: { type: "string" },
  },
} satisfies Record<string, unknown>;

const judgeSchema = {
  type: "object",
  additionalProperties: false,
  required: ["forcedRiskScore", "judgeReasoning"],
  properties: {
    forcedRiskScore: { type: "number" },
    judgeReasoning: { type: "string" },
  },
} satisfies Record<string, unknown>;

function stableId(input: string): string {
  return crypto.createHash("sha1").update(input).digest("hex").slice(0, 16);
}

export function candidateIdForPost(post: SocialSourcePost): string {
  return stableId(`${post.sourcePlatform ?? "manual"}:${post.canonicalUrl ?? post.sourceUrl}:${post.postText}`);
}

function warningFor(plan: BridgePlan): string {
  return `This source may feel forced for ${plan.companyId}. ${plan.judgeReasoning}`;
}

export async function planBridge(params: {
  post: SocialSourcePost;
  company: CompanyConfig;
  source: "manual" | "discovery";
  candidateId?: string;
}): Promise<BridgeDecision> {
  const candidateId = params.candidateId ?? candidateIdForPost(params.post);
  const postSummary = {
    sourcePlatform: params.post.sourcePlatform ?? "manual",
    authorName: params.post.authorName,
    companyName: params.post.companyName,
    postDate: params.post.postDate,
    reactionCount: params.post.reactionCount,
    commentCount: params.post.commentCount,
    shareCount: params.post.shareCount,
    text: params.post.postText,
  };

  const bridge = await openaiStructuredOutput<PlanBridgeResponse>({
    schemaName: "bridge_plan",
    schema: planSchema,
    model: "gpt-4.1-mini",
    maxOutputTokens: 900,
    temperature: 0.3,
    prompt: [
      "Create a natural bridge plan from this source post to the product.",
      "The bridge must only use the actual pain, mistake, or tension in the source post.",
      `Company: ${params.company.name}`,
      `Product: ${params.company.productDescription}`,
      `Good bridge examples: ${params.company.productSolutionLines.join(" | ")}`,
      "Return concise strings. Do not invent facts not present in the source.",
      JSON.stringify(postSummary, null, 2),
    ].join("\n\n"),
  });

  const judge = await openaiStructuredOutput<JudgeBridgeResponse>({
    schemaName: "bridge_judge",
    schema: judgeSchema,
    model: "gpt-4.1-mini",
    maxOutputTokens: 700,
    temperature: 0.1,
    prompt: [
      "Judge whether this bridge feels forced.",
      "Score 0-100 where 0 is perfectly natural and 100 is completely forced.",
      "High forcedness: the source is interesting but the product is unrelated.",
      "Low forcedness: the source is about the exact pain the product solves.",
      `Company: ${params.company.name}`,
      `Product: ${params.company.productDescription}`,
      "Source post:",
      JSON.stringify(postSummary, null, 2),
      "Proposed bridge plan:",
      JSON.stringify(bridge, null, 2),
    ].join("\n\n"),
  });

  const plan: BridgePlan = {
    id: stableId(`${candidateId}:${params.company.id}:${JSON.stringify(bridge)}:${judge.forcedRiskScore}`),
    companyId: params.company.id,
    candidateId,
    sourcePain: bridge.sourcePain,
    productConnection: bridge.productConnection,
    recommendedHook: bridge.recommendedHook,
    payoffLine: bridge.payoffLine,
    forcedRiskScore: Math.max(0, Math.min(100, judge.forcedRiskScore)),
    judgeReasoning: judge.judgeReasoning,
  };

  if (plan.forcedRiskScore >= 60 && params.source === "discovery") {
    return { kind: "rejected", reason: "forced-bridge", plan };
  }

  if (plan.forcedRiskScore >= 40) {
    return { kind: "accepted", plan, bridgeWarning: warningFor(plan) };
  }

  return { kind: "accepted", plan };
}
