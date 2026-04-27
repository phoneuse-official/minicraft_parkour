import "server-only";

import { getCompanyConfig } from "@/config/brand";
import { planBridge } from "@/lib/bridgePlanner";
import {
  DiscoveryLockError,
  readQueue,
  withDiscoveryLock,
  writeQueueAtomic,
} from "@/lib/discovery/store";
import { appendHistoryEntry } from "@/lib/history";
import { rewriteLinkedinPostToViralScripts } from "@/lib/viralRewrite";
import type {
  SocialSourcePost,
  ViralRewriteAcceptedResponse,
  ViralRewriteRejectedResponse,
  ViralRewriteResponse,
} from "@/lib/types";
import type { CompanyId } from "@/config/brand";

export type SocialTransformRequest = {
  companyId: CompanyId;
  post: SocialSourcePost;
  candidateId?: string;
  source: "manual" | "discovery";
  mode?: "full" | "hooks-only";
  intensity?: "normal" | "aggressive";
  force?: boolean;
};

export function validateSocialTransformRequest(value: unknown): SocialTransformRequest {
  const body = value as Partial<SocialTransformRequest>;
  if (!body.post || typeof body.post.postText !== "string" || body.post.postText.trim() === "") {
    throw new Error("`post.postText` must be a non-empty string.");
  }
  if (body.source !== "manual" && body.source !== "discovery") {
    throw new Error('`source` must be "manual" or "discovery".');
  }
  if (body.mode && body.mode !== "full" && body.mode !== "hooks-only") {
    throw new Error('`mode` must be "full" or "hooks-only".');
  }
  if (body.intensity && body.intensity !== "normal" && body.intensity !== "aggressive") {
    throw new Error('`intensity` must be "normal" or "aggressive".');
  }
  const company = getCompanyConfig(body.companyId);
  if (!company) {
    throw new Error("`companyId` must be one of: interviewcoder, cluely.");
  }
  return {
    companyId: company.id,
    post: body.post,
    candidateId: typeof body.candidateId === "string" ? body.candidateId : undefined,
    source: body.source,
    mode: body.mode,
    intensity: body.intensity,
    force: body.force === true,
  };
}

async function persistTransformResult(
  request: SocialTransformRequest,
  response: ViralRewriteAcceptedResponse | ViralRewriteRejectedResponse,
) {
  if (!request.candidateId) {
    return;
  }

  await withDiscoveryLock(async () => {
    const entries = await readQueue();
    const entry = entries.find((item) => item.candidate.id === request.candidateId);
    if (!entry) {
      return;
    }

    entry.bridgePlans = {
      ...(entry.bridgePlans ?? {}),
      [request.companyId]: response.bridgePlan,
    };
    entry.updatedAt = new Date().toISOString();

    if (response.kind === "rejected") {
      entry.statusByCompany[request.companyId] = "bridge-rejected";
    } else {
      entry.generatedVariantIds = {
        ...(entry.generatedVariantIds ?? {}),
        [request.companyId]: response.variants.map((variant) => variant.id),
      };
      const current = entry.statusByCompany[request.companyId];
      if (current !== "rendered" && current !== "published") {
        entry.statusByCompany[request.companyId] = "generated";
      }
    }

    await writeQueueAtomic(entries);
  });
}

export async function transformSocialPost(
  request: SocialTransformRequest,
  options: { appendHistoryOnAccepted?: boolean } = {},
): Promise<ViralRewriteResponse> {
  const company = getCompanyConfig(request.companyId);
  if (!company) {
    throw new Error("`companyId` must be one of: interviewcoder, cluely.");
  }

  const decision = await planBridge({
    post: request.post,
    company,
    source: request.source,
    candidateId: request.candidateId,
  });

  if (decision.kind === "rejected") {
    const rejected: ViralRewriteRejectedResponse = {
      kind: "rejected",
      companyId: company.id,
      originalPost: request.post,
      reason: "forced-bridge",
      bridgePlan: decision.plan,
    };
    await persistTransformResult(request, rejected);
    return rejected;
  }

  const accepted = await rewriteLinkedinPostToViralScripts(
    company,
    request.post,
    request.mode ?? "full",
    request.intensity ?? "normal",
    decision.plan,
  );
  const response: ViralRewriteAcceptedResponse = {
    ...accepted,
    bridgePlan: decision.plan,
    bridgeWarning: decision.bridgeWarning,
  };

  await persistTransformResult(request, response);
  if (options.appendHistoryOnAccepted) {
    await appendHistoryEntry(request.post, response);
  }

  return response;
}

export function isDiscoveryLockError(error: unknown): error is DiscoveryLockError {
  return error instanceof DiscoveryLockError;
}
