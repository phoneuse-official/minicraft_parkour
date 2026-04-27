import type { CompanyId } from "@/config/brand";
import type { DiscoveryConfig } from "@/lib/discovery/types";

const DEFAULT_X_HANDLES: Record<CompanyId, string[]> = {
  interviewcoder: [
    "InterviewCoder",
    "im_roy_lee",
    "abdullaababakre",
    "LeetCode",
    "hackerrank",
    "CodeSignalCom",
    "CoderPad",
    "HelloInterview",
    "interviewingio",
    "tryexponent",
    "pramp",
  ],
  cluely: ["cluely", "im_roy_lee", "otter_ai", "firefliesai", "ReadAI_"],
};

const DEFAULT_LINKEDIN_TARGET_URLS: Record<CompanyId, string[]> = {
  interviewcoder: [
    "https://www.linkedin.com/company/interviewcoder",
    "https://www.linkedin.com/company/leet-code",
    "https://www.linkedin.com/company/hello-interview",
    "https://www.linkedin.com/company/hackerrank",
    "https://www.linkedin.com/company/codesignal",
    "https://www.linkedin.com/company/coderpad",
    "https://www.linkedin.com/company/karat",
    "https://www.linkedin.com/company/interviewing-io",
    "https://www.linkedin.com/company/tryexponent",
    "https://www.linkedin.com/company/pramp",
  ],
  cluely: [
    "https://www.linkedin.com/company/cluely",
    "https://www.linkedin.com/company/otter-ai",
    "https://www.linkedin.com/company/fireflies-inc",
    "https://www.linkedin.com/company/fathom-video",
    "https://www.linkedin.com/company/readinc",
  ],
};

function csv(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function mergeTargets(defaultTargets: string[], extraTargets: string | undefined): string[] {
  return Array.from(new Set([...defaultTargets, ...csv(extraTargets)]));
}

export const DISCOVERY_CONFIG: DiscoveryConfig = {
  freshnessHours: 48,
  scanCadenceMinutes: 120,
  manualRefreshEnabled: true,
  providerTimeoutMs: 60_000,
  maxCandidatesPerScan: 200,
  maxLlmScoresPerScan: 50,
  maxLlmScoresPerDay: 200,
  minCompositeScore: 50,
  weights: {
    engagementVelocity: 0.3,
    hookQuality: 0.3,
    bridgeable: 0.25,
    topicFit: 0.15,
  },
  reddit: {
    mode: "official-json",
    sorts: ["hot", "rising"],
    limitPerSubredditSort: 25,
    subreddits: {
      interviewcoder: [
        "cscareerquestions",
        "leetcode",
        "csMajors",
        "ExperiencedDevs",
        "codinginterview",
        "programming",
        "webdev",
        "learnprogramming",
      ],
      cluely: [
        "cscareerquestions",
        "careerguidance",
        "jobs",
        "sales",
        "consulting",
        "productivity",
        "startups",
      ],
    },
  },
  x: {
    mode:
      process.env.APIFY_API_TOKEN || process.env.X_BEARER_TOKEN
        ? process.env.X_BEARER_TOKEN
          ? "official"
          : "apify"
        : "disabled",
    handles: {
      interviewcoder: mergeTargets(
        DEFAULT_X_HANDLES.interviewcoder,
        process.env.DISCOVERY_X_HANDLES_INTERVIEWCODER,
      ),
      cluely: mergeTargets(
        DEFAULT_X_HANDLES.cluely,
        process.env.DISCOVERY_X_HANDLES_CLUELY,
      ),
    },
    searchQueries: {
      interviewcoder: [
        "coding interview",
        "leetcode",
        "system design interview",
        "technical interview",
        "failed coding interview",
        "onsite interview",
        "interviewer asked",
        "edge cases",
        "time complexity",
        "blanked in interview",
        "OA coding test",
        "FAANG interview",
      ],
      cluely: [
        "job interview",
        "meeting anxiety",
        "sales call",
        "salary negotiation",
        "forgot what to say",
        "interview nerves",
        "AI meeting assistant",
      ],
    },
    minEngagement: 5,
  },
  linkedin: {
    mode: process.env.APIFY_API_TOKEN ? "apify" : "disabled",
    handles: {
      interviewcoder: mergeTargets(
        DEFAULT_LINKEDIN_TARGET_URLS.interviewcoder,
        process.env.DISCOVERY_LINKEDIN_HANDLES_INTERVIEWCODER,
      ),
      cluely: mergeTargets(
        DEFAULT_LINKEDIN_TARGET_URLS.cluely,
        process.env.DISCOVERY_LINKEDIN_HANDLES_CLUELY,
      ),
    },
  },
};
