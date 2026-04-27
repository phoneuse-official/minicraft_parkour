import "server-only";

import type { CompanyId } from "@/config/brand";
import { COMPANY_CONFIGS } from "@/config/brand";
import { openaiStructuredOutput } from "@/lib/openai";
import { appendUsage, countDailyUsage, defaultScores, readBaselines } from "./store";
import type { CandidatePost, CandidateScores, DiscoveryConfig } from "./types";

type ScoreResponse = {
  hookQuality: number;
  perCompany: Array<{
    companyId: CompanyId;
    topicFit: number;
    bridgeable: number;
    reason: string;
  }>;
};

const scoreSchema = {
  type: "object",
  additionalProperties: false,
  required: ["hookQuality", "perCompany"],
  properties: {
    hookQuality: { type: "number" },
    perCompany: {
      type: "array",
      minItems: 2,
      maxItems: 2,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["companyId", "topicFit", "bridgeable", "reason"],
        properties: {
          companyId: { type: "string", enum: ["interviewcoder", "cluely"] },
          topicFit: { type: "number" },
          bridgeable: { type: "number" },
          reason: { type: "string" },
        },
      },
    },
  },
} satisfies Record<string, unknown>;

function metric(value: number | null): number {
  return value ?? 0;
}

export function rawVelocity(candidate: CandidatePost): number {
  const ageHours = Math.max(
    1,
    (Date.now() -
      new Date(candidate.postedAt ?? candidate.fetchedAt).getTime()) /
      (60 * 60 * 1000),
  );
  return (
    metric(candidate.metrics.likes) +
    metric(candidate.metrics.comments) * 3 +
    metric(candidate.metrics.shares) * 4 +
    metric(candidate.metrics.upvotes) +
    metric(candidate.metrics.views) * 0.01
  ) / ageHours;
}

export async function engagementVelocity(candidate: CandidatePost): Promise<number> {
  const velocity = rawVelocity(candidate);
  const baselines = await readBaselines();
  const samples = baselines.samples
    .filter((sample) => sample.platform === candidate.platform)
    .map((sample) => sample.rawVelocity)
    .sort((left, right) => left - right);

  if (samples.length < 100) {
    return Math.min(100, Math.log10(velocity + 1) * 25);
  }

  const below = samples.filter((sample) => sample <= velocity).length;
  return (below / samples.length) * 100;
}

function heuristicScores(candidate: CandidatePost, velocity: number): CandidateScores {
  const text = `${candidate.title ?? ""} ${candidate.text}`.toLowerCase();
  const scores = defaultScores();
  scores.engagementVelocity = velocity;
  scores.hookQuality = Math.min(
    100,
    35 +
      (/(failed|panic|mistake|wrong|crazy|insane|secret|nobody|free|stop|interview|leetcode|meeting|call|salary)/.test(text)
        ? 35
        : 0) +
      Math.min(30, text.length / 20),
  );

  for (const company of Object.values(COMPANY_CONFIGS)) {
    const companyText = [
      company.productDescription,
      company.contentAngles.join(" "),
      company.contentFocusInstruction,
    ].join(" ").toLowerCase();
    const tokens = companyText
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 5);
    const matches = tokens.filter((token) => text.includes(token)).length;
    const topicFit = Math.min(100, 20 + matches * 12);
    const bridgeable =
      company.id === "interviewcoder"
        ? /(interview|leetcode|coding|system design|edge case|algorithm|technical|onsite|faang|oa)/.test(text)
          ? 85
          : topicFit
        : /(call|meeting|interview|salary|negotia|prompt|answer|conversation|screen)/.test(text)
          ? 85
          : topicFit;
    scores.topicFit[company.id] = topicFit;
    scores.bridgeable[company.id] = bridgeable;
    scores.reasons[company.id] = `Heuristic match: topic ${Math.round(topicFit)}, bridge ${Math.round(bridgeable)}.`;
  }

  return scores;
}

function composite(scores: CandidateScores, config: DiscoveryConfig) {
  for (const companyId of Object.keys(scores.compositeScore) as CompanyId[]) {
    scores.compositeScore[companyId] =
      config.weights.engagementVelocity * scores.engagementVelocity +
      config.weights.hookQuality * scores.hookQuality +
      config.weights.bridgeable * scores.bridgeable[companyId] +
      config.weights.topicFit * scores.topicFit[companyId];
  }
  return scores;
}

export async function scoreCandidates(
  candidates: CandidatePost[],
  config: DiscoveryConfig,
  scanId: string,
): Promise<{ scored: Array<{ candidate: CandidatePost; scores: CandidateScores }>; used: number; budgetLimited: boolean }> {
  const dailyUsed = await countDailyUsage("score");
  const remaining = Math.max(0, config.maxLlmScoresPerDay - dailyUsed);
  const allowed = Math.min(config.maxLlmScoresPerScan, remaining);
  const selected = candidates
    .map((candidate) => ({ candidate, velocity: rawVelocity(candidate) }))
    .sort((left, right) => right.velocity - left.velocity)
    .slice(0, allowed);
  const selectedIds = new Set(selected.map((item) => item.candidate.id));

  const scored: Array<{ candidate: CandidatePost; scores: CandidateScores }> = [];
  for (const candidate of candidates) {
    const velocity = await engagementVelocity(candidate);
    if (!selectedIds.has(candidate.id)) {
      scored.push({ candidate, scores: composite(heuristicScores(candidate, velocity), config) });
      continue;
    }

    try {
      const result = await openaiStructuredOutput<ScoreResponse>({
        schemaName: "discovery_candidate_score",
        schema: scoreSchema,
        model: "gpt-4.1-mini",
        maxOutputTokens: 900,
        temperature: 0.2,
        prompt: [
          "Score this social post for short-form viral video potential and product fit.",
          "Scores are 0-100.",
          "Company context:",
          JSON.stringify(
            Object.values(COMPANY_CONFIGS).map((company) => ({
              companyId: company.id,
              name: company.name,
              product: company.productDescription,
              focus: company.contentFocusInstruction,
            })),
            null,
            2,
          ),
          "Candidate:",
          JSON.stringify(
            {
              platform: candidate.platform,
              title: candidate.title,
              text: candidate.text,
              metrics: candidate.metrics,
              sourceContext: candidate.sourceContext,
            },
            null,
            2,
          ),
        ].join("\n\n"),
      });

      const scores = defaultScores();
      scores.engagementVelocity = velocity;
      scores.hookQuality = result.hookQuality;
      for (const item of result.perCompany) {
        scores.topicFit[item.companyId] = item.topicFit;
        scores.bridgeable[item.companyId] = item.bridgeable;
        scores.reasons[item.companyId] = item.reason;
      }
      scored.push({ candidate, scores: composite(scores, config) });
    } catch {
      scored.push({ candidate, scores: composite(heuristicScores(candidate, velocity), config) });
    }
  }

  if (selected.length > 0) {
    await appendUsage({
      timestamp: new Date().toISOString(),
      kind: "score",
      count: selected.length,
      scanId,
    });
  }

  return {
    scored,
    used: selected.length,
    budgetLimited: candidates.length > allowed,
  };
}
