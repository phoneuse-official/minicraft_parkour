import type { CompanyId } from "@/config/brand";

export type DiscoveryPlatform = "reddit" | "x" | "linkedin";
export type DiscoveryProviderName = DiscoveryPlatform;

export type CandidatePost = {
  id: string;
  platform: DiscoveryPlatform;
  nativeId: string;
  url: string;
  authorHandle: string | null;
  authorDisplayName: string | null;
  postedAt: string | null;
  fetchedAt: string;
  title: string | null;
  text: string;
  metrics: {
    likes: number | null;
    comments: number | null;
    shares: number | null;
    reposts: number | null;
    upvotes: number | null;
    upvoteRatio: number | null;
    views: number | null;
  };
  sourceContext: {
    subreddit?: string;
    query?: string;
    handle?: string;
  };
  flags: {
    over18?: boolean;
    stickied?: boolean;
    reply?: boolean;
    repost?: boolean;
  };
  raw: unknown;
};

export type BridgePlan = {
  id: string;
  companyId: CompanyId;
  candidateId: string;
  sourcePain: string;
  productConnection: string;
  recommendedHook: string;
  payoffLine: string;
  forcedRiskScore: number;
  judgeReasoning: string;
};

export type BridgeDecision =
  | {
      kind: "accepted";
      plan: BridgePlan;
      bridgeWarning?: string;
    }
  | {
      kind: "rejected";
      reason: "forced-bridge";
      plan: BridgePlan;
    };

export type CandidateScores = {
  engagementVelocity: number;
  hookQuality: number;
  topicFit: Record<CompanyId, number>;
  bridgeable: Record<CompanyId, number>;
  compositeScore: Record<CompanyId, number>;
  reasons: Record<CompanyId, string>;
};

export type QueueStatus =
  | "new"
  | "bridge-rejected"
  | "generated"
  | "rendered"
  | "published"
  | "rejected"
  | "expired";

export type QueueEntry = {
  candidate: CandidatePost;
  scores: CandidateScores;
  bridgePlans?: Partial<Record<CompanyId, BridgePlan>>;
  statusByCompany: Record<CompanyId, QueueStatus>;
  generatedVariantIds?: Partial<Record<CompanyId, string[]>>;
  renderedFiles?: Partial<Record<CompanyId, Record<string, string>>>;
  rejectedReason?: string;
  scoredAt: string;
  updatedAt: string;
};

export type QueueEntryDto = Omit<QueueEntry, "candidate" | "renderedFiles"> & {
  candidate: Omit<CandidatePost, "raw">;
  renderedVariantIds?: Partial<Record<CompanyId, string[]>>;
  renderUrls?: Partial<Record<CompanyId, Record<string, string>>>;
};

export type DiscoveryQueueResponse = {
  entries: QueueEntryDto[];
  total: number;
  sortKey: string;
};

export type ProviderSeenState = {
  cooldownUntil?: string;
  seenIds?: string[];
  cursors?: Record<string, string>;
  samples?: unknown[];
};

export type ProviderScanResult = {
  provider: DiscoveryProviderName;
  candidates: CandidatePost[];
  errors: string[];
  rateLimited: boolean;
  disabled: boolean;
  seenStatePatch?: Partial<ProviderSeenState>;
};

export type DiscoveryProviderContext = {
  signal: AbortSignal;
  deadlineAt: number;
  seenState: ProviderSeenState;
};

export type DiscoveryProvider = {
  name: DiscoveryProviderName;
  scan(config: DiscoveryConfig, context: DiscoveryProviderContext): Promise<ProviderScanResult>;
};

export type XProviderMode = "apify" | "official" | "disabled";
export type RedditProviderMode = "official-json" | "oauth" | "disabled";
export type LinkedinProviderMode = "apify" | "disabled";

export type DiscoveryConfig = {
  freshnessHours: number;
  scanCadenceMinutes: number;
  manualRefreshEnabled: boolean;
  providerTimeoutMs: number;
  maxCandidatesPerScan: number;
  maxLlmScoresPerScan: number;
  maxLlmScoresPerDay: number;
  minCompositeScore: number;
  weights: {
    engagementVelocity: number;
    hookQuality: number;
    bridgeable: number;
    topicFit: number;
  };
  reddit: {
    mode: RedditProviderMode;
    sorts: Array<"hot" | "rising" | "new">;
    limitPerSubredditSort: number;
    subreddits: Record<CompanyId, string[]>;
  };
  x: {
    mode: XProviderMode;
    handles: Record<CompanyId, string[]>;
    searchQueries: Record<CompanyId, string[]>;
    minEngagement: number;
  };
  linkedin: {
    mode: LinkedinProviderMode;
    handles: Record<CompanyId, string[]>;
  };
};

export type DiscoveryUsageLogLine = {
  timestamp: string;
  kind: "score" | "bridge" | "naturalness";
  count: number;
  scanId?: string;
  candidateId?: string;
  companyId?: CompanyId;
};

export type DiscoveryScanSummary = {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  locked: boolean;
  newCount: number;
  totalQueued: number;
  llmScoresUsed: number;
  budgetLimited?: boolean;
  perPlatform: Record<
    DiscoveryPlatform,
    {
      fetched: number;
      keptAfterFilters: number;
      scored: number;
      disabled: boolean;
      rateLimited: boolean;
      errors: string[];
    }
  >;
  perCompany: Record<
    CompanyId,
    {
      newCount: number;
      bridgeRejectedCount: number;
    }
  >;
};

export type VideoPerformance = {
  sourcePostId: string;
  bridgePlanId: string;
  variantId: string;
  companyId: CompanyId;
  publishedTo: "tiktok" | "instagram" | "youtube";
  publishedUrl: string;
  publishedAt: string;
  measuredAt: string;
  metrics: {
    views: number;
    avgWatchTimeSec?: number;
    completionRate?: number;
    likes: number;
    comments: number;
    shares: number;
    saves?: number;
  };
};
