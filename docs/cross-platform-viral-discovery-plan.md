# Plan: Cross-platform viral discovery and natural video generation

## Context

Today the user manually finds source posts and pastes them into the video flow. That limits throughput. The other blocker is quality: some InterviewCoder scripts make the product mention feel forced instead of like the natural answer to the source post's tension.

Goal: scan Reddit, X, GitHub, and optionally web search for recent hot posts/resources by topic queries, score them for viral potential and company fit, show a ranked human-gated queue, and let the user generate videos from the best candidates.

Discovery must be topic/query based, not dependent on specific creator handles. Handles may be used later as an optional supplemental provider, but v1 should find candidates from broad platform/search queries like "coding interview", "leetcode", "system design interview", and "failed technical interview".

This plan assumes the current repo state:

- `config/brand.ts` already has company-scoped configs for `interviewcoder` and `cluely`.
- `lib/viralRewrite.ts` already uses request-scoped company config and `company.discountCtaText`.
- The rewrite model returns 3 script variants; `app/page.tsx` turns those into 4 video preview cards.
- `lib/socialExtract.ts` already understands LinkedIn, X/Twitter, Reddit, and GitHub URLs for manual single-post extraction.
- `lib/generatedPaths.ts` stores generated render/audio assets in `GENERATED_DIR`; discovery data must not be stored in any served asset path.
- `lib/_node/apifyRunner.ts` and `lib/_node/openaiClient.ts` already exist.

## Design Principles

- Human-gated first. Discovery can recommend and generate previews, but publishing and final rendering stay user-triggered.
- Natural bridge before script. If InterviewCoder cannot naturally solve the pain in the post, the candidate should be rejected before spending on audio or render.
- Provider boundary. Reddit, X, GitHub, web search, and LinkedIn access should be swappable between official APIs and approved paid providers.
- Private data. Queue, raw posts, scoring metadata, performance stats, and seen files are private server-side files, never public generated assets.
- Company partitioning. Discovery config, bridge examples, scoring, generated scripts, and performance analysis must stay company-scoped.

## Phase 0 - Private Discovery Storage and Shared Types

Deployment boundary: the JSON-file store and lock-file approach in this phase is local/single-instance only. It is safe for a local machine, a single long-lived VM, or a single local cron process. It is not safe for Vercel/serverless or multi-instance deployment because `os.tmpdir()` is per-instance/ephemeral, `os.homedir()` is not a durable application store, and lock files do not coordinate across instances. Before deploying discovery beyond a single persistent machine, replace this storage layer with durable infrastructure such as Postgres/Supabase for queue/performance/seen state and Postgres advisory locks or Redis locks for scan coordination.

Add `lib/discovery/types.ts`:

```ts
import type { CompanyId } from "@/config/brand";

export type DiscoveryPlatform = "reddit" | "x" | "github" | "web" | "linkedin";

export type CandidatePost = {
  id: string; // `${platform}:${nativeId}`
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
    repository?: string;
    domain?: string;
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
  renderedFiles?: Partial<Record<CompanyId, Record<string, string>>>; // variantId -> server file path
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
```

Add `lib/discovery/paths.ts`:

- `DISCOVERY_DATA_DIR = process.env.DISCOVERY_DATA_DIR || path.join(os.tmpdir(), "minicraft-parkour-discovery")`
- `DISCOVERY_PERFORMANCE_DIR = process.env.DISCOVERY_PERFORMANCE_DIR || path.join(os.homedir(), ".minicraft-parkour")`
- `queue.json`
- `seen/reddit.json`
- `seen/x.json`
- `seen/github.json`
- `seen/web.json`
- `seen/linkedin.json`
- `baselines.json`
- `performance.json` under `DISCOVERY_PERFORMANCE_DIR`
- `usage.log`

Do not put these files under `public/` or any route served by `app/generated/[...path]/route.ts`.

Rationale for local v1: queue, seen files, baselines, and usage logs are easy to rebuild and can live in the temp-backed discovery dir. If the OS age-cleans that directory, baselines rebuild from the next ~100 scanned candidates per platform and the queue starts fresh. Performance data is manually entered and slow to recreate, so it must default to a persistent home-directory path on local machines. This rationale does not apply to serverless deployment.

Add `lib/discovery/store.ts`:

- `readQueue()`
- `writeQueueAtomic()`
- `withDiscoveryLock()`
- `mergeCandidates()`
- `expireQueueEntries()`
- `markDecision()`

Use atomic writes: write to `file.tmp-${process.pid}-${Date.now()}` then rename. Guard scan and decision writes with a lock file so cron/manual refresh cannot corrupt the JSON.

When entries expire, drop the entry entirely unless its status is `published`; published entries can be stripped down to IDs, score summaries, and bridge/performance links. Do not keep large raw blobs longer than needed for debugging.

## Phase A - Naturalness Foundation

Current code already has `enforceBrandNarrative()` and deterministic `company.discountCtaText`. The problem is not suffix concatenation anymore. The remaining problem is that `enforceBrandNarrative()` can still append a company bridge after the model wrote a source story that does not really need InterviewCoder.

### A1. Bridge Planner Before Rewrite

Add `lib/bridgePlanner.ts` with two model calls:

```ts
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
```

Create `BridgePlan.id` before returning either accepted or rejected decisions. Keeping the ID on rejected responses lets later re-bridge attempts and queue updates link back to the original planner output.

Step 1: `planBridge(post, company)` creates:

- `sourcePain`: the exact pain, mistake, or tension in the source post.
- `productConnection`: the exact way the company solves that pain.
- `recommendedHook`: the opening claim for the Peter/Stewie script.
- `payoffLine`: the line that lands the company naturally.

Step 2: `judgeBridge(post, company, proposedPlan)` scores forcedness. The judge should not see the writer's self-assessment. Prompt it with examples:

- High forcedness: viral post is interesting, but InterviewCoder is unrelated.
- Low forcedness: source post is about coding interview panic, edge cases, blanking, time pressure, or explaining tradeoffs.

Gate:

- `forcedRiskScore >= 60`: reject for discovery candidates before script generation.
- `forcedRiskScore >= 60` with `source: "manual"`: do not hard-reject. Return `kind: "accepted"` with `bridgeWarning` so the user can override.
- `forcedRiskScore 40-59`: allow manual user input with `bridgeWarning`; reject discovery candidates unless the user explicitly retries with manual source.
- `< 40`: proceed normally.

This prevents discovery from generating bad videos while still letting a user manually force a source if they want.

### A2. API Contract For Bridge Rejection

Do not return an untyped `{ rejected: "forced-bridge" }` from an endpoint that the UI casts as `ViralRewriteResponse`.

Add a union:

```ts
export type SocialSourcePost = LinkedinPost;

export type ViralRewriteAcceptedResponse = {
  kind: "accepted";
  companyId: CompanyId;
  originalPost: SocialSourcePost;
  recommendedVariantId: string;
  variants: ViralScriptVariant[];
  bridgePlan: BridgePlan;
  bridgeWarning?: string;
};

export type ViralRewriteRejectedResponse = {
  kind: "rejected";
  companyId: CompanyId;
  originalPost: SocialSourcePost;
  reason: "forced-bridge";
  bridgePlan: BridgePlan;
};

export type ViralRewriteResponse =
  | ViralRewriteAcceptedResponse
  | ViralRewriteRejectedResponse;
```

Update UI callers to branch on `response.kind` before reading `variants`.

History compatibility: `app/api/linkedin/transform/route.ts` currently appends the transform response to history, and `appendHistoryEntry()` expects `recommendedVariantId` and `variants`. Do not pass a rejected union member into history. V1 should append history only for `kind: "accepted"` responses. Rejected bridge attempts can be reflected in `queue.json` when `candidateId` is present; if rejected manual attempts need history later, add a separate rejected-history entry type first.

Implementation note: use the transitional `SocialSourcePost = LinkedinPost` alias in the first commit so this union type-checks immediately. A full rename from `LinkedinPost` to `SocialSourcePost` can happen later as a mechanical cleanup.

Any `variantId` stored in `generatedVariantIds`, `renderedFiles`, or `VideoPerformance.variantId` must match `ViralRewriteResponse.variants[].id` from the existing rewrite path.

### A3. Generic Social Post Naming

The current route name `/api/linkedin/transform` can stay as a compatibility wrapper, but new discovery code should use a generic route:

- `app/api/social/transform/route.ts`

It should accept:

```ts
type SocialTransformRequest = {
  companyId: CompanyId;
  post: SocialSourcePost;
  candidateId?: string;
  source: "manual" | "discovery";
  mode?: "full" | "hooks-only";
  intensity?: "normal" | "aggressive";
  force?: boolean;
};
```

Call the same rewrite function and return the union above. Later, rename `LinkedinPost` to `SocialSourcePost` across the repo. Until then, use an adapter:

Validate `source` strictly. If it is missing or not `"manual" | "discovery"`, return `400` instead of defaulting silently.

Compatibility behavior: `/api/linkedin/transform` should call the same bridge-planned rewrite path with `source: "manual"`. This intentionally changes the existing single-page manual flow so it benefits from naturalness planning and can show `bridgeWarning`, but it must not hard-reject manual input. Preserve and forward the existing `mode` and `intensity` fields so hooks-only regeneration and aggressive hook regeneration do not regress.

```ts
function candidateToSocialPost(candidate: CandidatePost): LinkedinPost {
  return {
    sourcePlatform: candidate.platform,
    sourceUrl: candidate.url,
    canonicalUrl: candidate.url,
    authorName: candidate.authorDisplayName ?? candidate.authorHandle,
    authorHeadline: null,
    companyName: null,
    postText: [candidate.title, candidate.text].filter(Boolean).join("\n\n"),
    postDate: candidate.postedAt,
    reactionCount: candidate.metrics.likes,
    commentCount: candidate.metrics.comments,
    shareCount: candidate.metrics.shares ?? candidate.metrics.reposts,
    media: [],
    raw: candidate.raw,
  };
}
```

### A4. Rewrite Prompt Integration

Modify `rewriteLinkedinPostToViralScripts()` so it can receive an optional approved `BridgePlan`.

When a plan exists:

- Use `recommendedHook` as the required opening direction.
- Use `sourcePain` as the script's central conflict.
- Use `productConnection` as the only allowed product bridge.
- Use `payoffLine` before the final CTA.
- Keep final CTA exactly `company.discountCtaText`.

Keep `enforceBrandNarrative()` as a repair layer, but make it bridge-plan aware. It should not choose a generic bridge line if an approved `BridgePlan` exists.

Concrete repair behavior:

- If `BridgePlan` exists and `payoffLine` already appears in the script, do not add another bridge.
- If `BridgePlan` exists and `payoffLine` is missing, insert `payoffLine` immediately before the final CTA.
- If `BridgePlan` exists, never substitute generic company bridge lines from `company.bridgeLines` or `company.productSolutionLines`.
- If no `BridgePlan` exists, keep the existing company-config fallback behavior.

### A5. Naturalness Score After Rewrite

Add `naturalnessScore?: number` and `naturalnessReason?: string` to `ViralScriptVariant`.

Score the 3 script variants after rewrite. Do not assume the model returns 4 scripts; current rewrite returns 3 scripts and the UI creates 4 video cards by duplicating the recommended script with and without B-roll.

Recommended selection order:

1. Highest `naturalnessScore`.
2. Highest existing `score`.
3. Original model recommendation.

Retry only the rewrite step up to 2 times if all 3 variants score below 4/5. Retries must feed the naturalness judge's reasons back into the prompt, for example: "The previous attempt felt forced because {reason}; rewrite so the product appears only as the answer to {sourcePain}." Increase temperature slightly on retries, e.g. `0.8 -> 0.9`, so the model does not reproduce the same script.

Use `gpt-4.1-mini` for bridge judging, naturalness scoring, and candidate scoring unless quality is clearly insufficient. Keep `gpt-4.1` for final script rewriting if the existing output quality depends on it.

## Phase B - Discovery Providers

Provider strategy: query/topic discovery is primary. Do not build v1 around fixed people, creator handles, or watched accounts. A handle list can exist later as an optional supplemental source, but the first working system should discover broadly from platform searches and topic feeds.

Add a provider interface:

```ts
export type DiscoveryProviderName = "reddit" | "x" | "github" | "web" | "linkedin";

export type ProviderScanResult = {
  provider: DiscoveryProviderName;
  candidates: CandidatePost[];
  errors: string[];
  rateLimited: boolean;
  disabled: boolean;
  seenStatePatch?: unknown;
};

export type DiscoveryProviderContext = {
  signal: AbortSignal;
  deadlineAt: number;
  seenState: unknown;
};

export type DiscoveryProvider = {
  name: DiscoveryProviderName;
  scan(
    config: DiscoveryConfig,
    context: DiscoveryProviderContext
  ): Promise<ProviderScanResult>;
};
```

The scan route should continue if one provider fails. Provider errors should appear in the scan summary and UI.

Providers must be side-effect-free. They can return `seenStatePatch` with cursors, fetched IDs, or rate-limit cooldown state, but they must not write `seen/{platform}.json` directly. The scanner applies those patches only after the provider finishes before `providerTimeoutMs`, the abort signal has not fired, and the queue merge succeeds. This prevents timed-out provider work from continuing in the background and mutating cursor state after the scan has moved on.

Rate-limit recovery:

- If a provider returns `rateLimited: true`, the scanner persists a `cooldownUntil` timestamp in `seen/{platform}.json`.
- Skip that provider until `cooldownUntil`.
- Use `min(2 * scanCadenceMinutes, 6 hours)` for the cooldown window.
- Manual refresh should respect cooldown unless a future debug-only override is added.

### B1. Company-Scoped Discovery Config

Add `config/discoverySources.ts`:

```ts
import type { CompanyId } from "@/config/brand";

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
    searchQueries: Record<CompanyId, string[]>;
    minEngagement: number;
  };
  github: {
    searchQueries: Record<CompanyId, string[]>;
    limitPerQuery: number;
    includeIssues: boolean;
    includePullRequests: boolean;
    includeRepositories: boolean;
  };
  web: {
    mode: "brave" | "tavily" | "exa" | "serpapi" | "disabled";
    searchQueries: Record<CompanyId, string[]>;
    limitPerQuery: number;
    allowedDomains?: string[];
    blockedDomains?: string[];
  };
  linkedin: {
    mode: LinkedinProviderMode;
    searchQueries: Record<CompanyId, string[]>;
  };
};
```

Default cadence:

```ts
scanCadenceMinutes: 120,
manualRefreshEnabled: true,
providerTimeoutMs: 60_000,
maxCandidatesPerScan: 200,
maxLlmScoresPerScan: 50,
maxLlmScoresPerDay: 200,
minCompositeScore: 50,
weights: {
  engagementVelocity: 0.30,
  hookQuality: 0.30,
  bridgeable: 0.25,
  topicFit: 0.15,
},
```

Start with a scan every 2 hours. That is frequent enough to catch Reddit rising posts, recent X trends, GitHub resources, and web-search candidates without flooding the queue or doubling provider/LLM cost. Keep the manual Refresh button available for active work sessions.

Move to every 1 hour only if a week of usage shows that the best candidates are consistently stale by the time the user sees them. If the queue is noisy or daily cost is high, keep the 2-hour cadence and improve scoring/filtering before increasing scan frequency.

Initial InterviewCoder subreddits:

```ts
[
  "cscareerquestions",
  "leetcode",
  "csMajors",
  "ExperiencedDevs",
  "codinginterview",
  "programming",
  "webdev",
  "learnprogramming",
]
```

Initial InterviewCoder X queries:

```ts
[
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
]
```

Initial InterviewCoder GitHub queries:

```ts
[
  "coding interview preparation",
  "leetcode solutions",
  "system design interview",
  "technical interview guide",
  "algorithm interview patterns",
  "faang interview preparation",
  "resume interview prep",
  "coding interview roadmap",
]
```

Initial InterviewCoder web-search queries:

```ts
[
  "coding interview guide 2026",
  "system design interview guide",
  "leetcode interview patterns",
  "failed coding interview advice",
  "technical interview preparation resources",
  "best coding interview github repos",
  "software engineer interview trends",
]
```

LinkedIn broad discovery is disabled by default unless an approved provider supports public LinkedIn search. Do not block v1 on LinkedIn handles.

### B2. Reddit Provider

Create `lib/discovery/providers/redditProvider.ts`.

Supported modes:

- `official-json`: use public listing JSON with a clear user agent and conservative rate limits.
- `oauth`: future official OAuth client if needed.
- `disabled`.

Do not describe TLS impersonation as the preferred long-term design. Existing `scripts/reddit-scraper.ts` can be a reference, but discovery should keep the provider boundary clean so access can be swapped later.

Filters:

- Drop `over_18`.
- Drop `stickied`.
- Drop deleted/removed authors and empty text/title.
- Keep `subreddit` in `sourceContext`.

### B3. X Provider

Create `lib/discovery/providers/xProvider.ts`.

Supported modes:

- `apify`: use configured Apify actor through `runApifyActor()`.
- `official`: use X Recent Search with `X_BEARER_TOKEN`.

The plan should not depend on free X search. If neither `APIFY_API_TOKEN` nor `X_BEARER_TOKEN` is present, mark X as disabled and continue.

Cursoring:

- Track per-query cursors in `seen/x.json`.
- For official Recent Search, store the highest tweet ID as `since_id` and pass it on the next scan.
- For Apify actors that support cursors or since IDs, pass the stored cursor. If the actor does not support cursoring, keep the result window small and dedupe immediately, but treat this as a cost risk.
- Update cursors only after queue merge succeeds.

Filters:

- Drop reposts and replies.
- Drop posts below `x.minEngagement`.
- Drop posts with no usable text.
- Keep query in `sourceContext`.

### B4. GitHub Provider

Create `lib/discovery/providers/githubProvider.ts`.

GitHub is a broad resource-discovery source, not a watched-user source. Use repository, issue, and pull-request search queries from `config/discoverySources.ts`.

Supported modes:

- Official GitHub REST search with optional `GITHUB_TOKEN`.
- Disabled if GitHub API is unreachable or rate-limited.

Query behavior:

- Search repositories for evergreen resources: interview guides, roadmaps, LeetCode patterns, system-design prep, and high-star educational repos.
- Search issues and pull requests only when queries are likely to surface timely discussions, for example hiring/interview trend discussions or new prep-resource launches.
- Keep `query` and `repository` in `sourceContext`.

Filters:

- Drop archived repositories unless the score is very high.
- Drop empty descriptions and tiny repos with no README signal.
- Prefer recently updated repositories or high-velocity issue/PR discussions.
- Dedupe GitHub candidates against web-search results by canonical URL.

### B5. Web Search Provider

Create `lib/discovery/providers/webProvider.ts`.

Web search is the broadest "whole internet" layer. It should use query APIs only, not scraping arbitrary result pages manually.

Supported modes:

- `brave`: Brave Search API.
- `tavily`: Tavily Search API.
- `exa`: Exa Search API.
- `serpapi`: SerpAPI.
- `disabled`.

If no web-search API key is configured, mark web as disabled and continue. Do not block Reddit/X/GitHub scans.

Filters:

- Drop obvious SEO spam, thin affiliate pages, and pages without a usable title/snippet.
- Keep title, snippet, URL, domain, published date if available, and query in `sourceContext`.
- Prefer pages with concrete utility: repo lists, interview guides, new tools, market/news claims, salary/hiring trend posts, or resource roundups.
- Do not fetch full page content in v1 unless the search provider returns insufficient text; if full fetch is added later, cap body extraction and respect robots/terms.

### B6. LinkedIn Provider

Create `lib/discovery/providers/linkedinProvider.ts`.

LinkedIn v1 should be disabled by default. Broad LinkedIn keyword discovery is out of scope unless an approved provider exposes public-search results suitable for this use case.

Supported modes:

- `apify`: optional approved provider search if available.
- `disabled`.

If no approved LinkedIn search provider is configured, mark disabled. Do not fall back to watched handles in v1 and do not fail the scan.

## Phase C - Scoring and Queue

### C1. Cheap Filters Before LLM

Before any LLM scoring:

- Dedupe by candidate ID and canonical URL.
- Skip candidates marked `bridge-rejected` for that company within the last 7 days.
- Filter by `freshnessHours`.
- Filter unsafe flags.
- Filter empty text.
- Filter obvious spam/giveaways.
- Limit to `maxCandidatesPerScan`.

### C2. Engagement Velocity

Do not require a 7-day baseline on day one.

Cold-start formula:

```ts
rawVelocity =
  ((likes ?? 0) +
    (comments ?? 0) * 3 +
    (shares ?? 0) * 4 +
    (upvotes ?? 0) +
    (views ?? 0) * 0.01) /
  max(1, ageHours);
```

Normalize this per platform with a log scale until a rolling baseline exists. Once at least 100 candidates exist for a platform, compute percentile against the last 7 days in `baselines.json`.

Baseline maintenance is a side effect of every successful scan:

- Append `{platform, rawVelocity, sampledAt}` for every cheap-filtered candidate.
- Evict samples older than 7 days.
- Recompute percentile boundaries once a platform has at least 100 samples.
- If the file exceeds 5 MB, trim to the most recent 1000 samples per platform before recomputing.
- Write `baselines.json` atomically through the discovery store.

### C3. LLM Scoring

Use one structured scoring call per candidate, not 4 separate calls. It should return:

- `hookQuality`
- `topicFit` per company
- `bridgeable` per company
- short `reasons` per company

Only score candidates above the cheap velocity floor. Enforce `maxLlmScoresPerScan`.

When more candidates pass cheap filters than `maxLlmScoresPerScan`, sort by cold-start `rawVelocity` descending and score the top N. This keeps scans deterministic and prioritizes the posts most likely to be time-sensitive.

Also enforce `maxLlmScoresPerDay` using `usage.log`. If the daily budget is exhausted, skip LLM scoring for the scan and return a summary that says scoring was budget-limited.

`usage.log` is append-only JSONL:

```ts
type DiscoveryUsageLogLine = {
  timestamp: string;
  kind: "score" | "bridge" | "naturalness";
  count: number;
  scanId?: string;
  candidateId?: string;
  companyId?: CompanyId;
};
```

The daily budget gate sums `count` for `kind: "score"` since UTC midnight. Bridge and naturalness calls are logged for visibility but do not count toward `maxLlmScoresPerDay` unless the config later adds separate caps.

Rotate `usage.log` daily or when it exceeds 50 MB, using `usage.log.YYYY-MM-DD.gz` for archives.

Known budget gap: bridge and naturalness calls can become expensive if generation volume grows. Add `maxBridgePlansPerDay` and `maxNaturalnessCallsPerDay` after there is real usage data.

Composite:

```ts
composite =
  weights.engagementVelocity * engagementVelocity +
  weights.hookQuality * hookQuality +
  weights.bridgeable * bridgeable[companyId] +
  weights.topicFit * topicFit[companyId];
```

### C4. Queue Persistence

Queue lives in private `DISCOVERY_DATA_DIR/queue.json`.

Rules:

- A single candidate can have different statuses per company.
- Auto-expire entries older than `freshnessHours` if still `new`.
- Keep `bridge-rejected` entries for 7 days as a do-not-rebridge cache.
- Allow explicit re-bridge with `POST /api/social/transform` using `force: true`; this bypasses the 7-day do-not-rebridge cache after planner or prompt improvements.
- Keep rejected/published history for 7 days.
- Cap queue at 500 active entries.
- Preserve previous decisions when rescoring.

## Phase D - Scan API and Execution Model

The app does not need a full background worker in v1. Use a lock-protected synchronous scan with progress and strict limits.

Routes:

- `POST /api/discovery/scan`
  - `runtime = "nodejs"`
  - `dynamic = "force-dynamic"`
  - `maxDuration = 300`
  - Acquires `withDiscoveryLock()`.
  - Runs enabled providers with per-provider timeout.
  - Applies cheap filters.
  - Scores up to `maxLlmScoresPerScan`.
  - Respects `maxLlmScoresPerDay`.
  - Writes queue atomically.
  - Returns summary JSON.

Summary shape:

```ts
type DiscoveryScanSummary = {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  locked: boolean;
  newCount: number; // new queue entries created
  totalQueued: number; // active queue entries after merge/expiry
  llmScoresUsed: number;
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
```

If a provider exceeds `providerTimeoutMs`, mark that provider with `errors: ["timeout"]` and continue with the remaining providers.

If another scan already holds the lock, return `{locked: true}` with the last-run summary instead of starting a second scan.

- `GET /api/discovery/queue`
  - Query: `company`, `platform`, `status`, `limit`.
  - Returns sorted queue entries without `candidate.raw` by default.
  - Response shape: `DiscoveryQueueResponse`.
  - Do not expose `renderedFiles` server paths. Convert them to `renderedVariantIds` and, if needed, served `renderUrls` derived server-side.
  - Optional `includeRaw=true` should be server-only/debug protected or omitted.

- `PATCH /api/discovery/decision`
  - Body: `{candidateId, companyId, decision, reason?, variantIds?, renderedVariantId?}`.
  - `decision` type: `Exclude<QueueStatus, "new" | "expired">`.
  - Updates only that company status.
  - On `decision: "rendered"`, require `renderedVariantId`.
  - The route must derive the rendered server file path from `companyId` and `renderedVariantId` using the same generated-path helper used by `/api/render/route.ts`, verify the file exists, and then persist that path in `renderedFiles[companyId][renderedVariantId]`.
  - Do not accept rendered file paths from the client.

- `POST /api/social/transform`
  - Body: `{companyId, post, candidateId?, source, mode?, intensity?, force?}`.
  - Runs bridge planner and rewrite.
  - Returns accepted/rejected union.
  - If `force: true`, bypass the recent `bridge-rejected` cache for that candidate/company.
  - If `candidateId` is present, persist the resulting `bridgePlan` into `queue.json` under the discovery writer lock.
  - On `kind: "rejected"`, set `statusByCompany[companyId] = "bridge-rejected"`.
  - On `kind: "accepted"`, persist `generatedVariantIds[companyId] = variants.map((variant) => variant.id)` and set `statusByCompany[companyId] = "generated"` unless the status is already `"rendered"` or `"published"`.
  - If `candidateId` is absent, do not write to the queue.

Lock policy:

- Scan holds the discovery lock for the full scan and merge.
- Transform and decision routes acquire the same lock only for their short queue-write section.
- `GET /api/discovery/queue` reads without taking the lock; if it catches a transient parse error during atomic rename, retry once.

For cron, prefer a local script (`scripts/discovery-scan.ts`) that calls the same library functions directly. Hitting the HTTP route from cron is acceptable only for local development.

`scripts/discovery-scan.ts` spec:

- Calls the same scan library used by `POST /api/discovery/scan`.
- Prints `DiscoveryScanSummary` JSON to stdout.
- Exits `0` on successful scan or provider-partial scan.
- Exits `2` on lock contention.
- Exits `1` on fatal configuration/runtime errors.
- Supports `--company interviewcoder|cluely`, `--providers reddit,x,linkedin`, and `--dry-run`.
- `--providers` is an inclusion filter only. A provider must be both listed in the flag and enabled in config to run.

Recommended cron cadence:

- Default: every 2 hours.
- Optional active-hours mode: every 1 hour from roughly 8am-10pm if the user is actively producing videos.
- Overnight: every 4-6 hours, or disabled, unless the queue is proving time-sensitive.

## Phase E - Discovery UI

Prefer a new route:

- `app/discovery/page.tsx`

This keeps the already-large `app/page.tsx` focused on generation/rendering.

Before wiring the discovery page, extract the reusable script variant and preview UI from `app/page.tsx` into `app/_components/VariantCardGrid.tsx`. Both `app/page.tsx` and `app/discovery/page.tsx` should mount that shared component. Do not duplicate the variant grid in the discovery route, and do not rely on a fragile `/?candidateId=` handoff.

UI sections:

- Provider status row: Reddit/X/GitHub/Web/LinkedIn enabled, disabled, errored, rate-limited.
- Filter row: company, platform, status.
- Refresh button: calls `/api/discovery/scan`, shows summary and last run.
- Bridge warning banner: shown above script variants when `/api/social/transform` returns `kind: "accepted"` with `bridgeWarning`.
- Candidate cards:
  - platform badge
  - source context (`r/leetcode`, X query, GitHub query, web-search query/domain)
  - posted time
  - text/title with expand
  - score breakdown
  - bridge reason
  - Generate
  - Reject
  - Open original

Generate flow:

1. User clicks Generate on a candidate for a company.
2. UI calls `/api/social/transform`.
3. If rejected, show `forcedRiskScore` and mark `bridge-rejected`.
4. If accepted, store `bridgePlan` on the queue entry and show `VariantCardGrid` inline on the discovery page.
5. The frontend wraps the existing render call. On render success, call `/api/discovery/decision` with `decision: "rendered"` and `renderedVariantId`. The decision route derives and verifies the rendered file path server-side. Do not add discovery-specific hooks to `/api/render/route.ts` in v1.

## Phase F - Performance Feedback Loop

Ship this after discovery has been used manually for at least 30 days.

### F1. Performance Schema

Store in private `DISCOVERY_PERFORMANCE_DIR/performance.json`:

```ts
type VideoPerformance = {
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
```

Manual-entry first: the user pastes publish URL and stats. No TikTok/Instagram/YouTube API integration in v1.

Add `POST /api/discovery/performance`:

- Body: one `VideoPerformance` entry.
- Validates that `sourcePostId`, `bridgePlanId`, and `variantId` are present.
- Upserts by `(sourcePostId, variantId, publishedTo)` so entering updated stats for the same published video overwrites the previous row and refreshes `measuredAt`.
- Writes to `DISCOVERY_PERFORMANCE_DIR/performance.json` atomically.

UI: add either a small editable table on `/discovery` or a focused `/discovery/performance` sub-page. The table should let the user add/update one stats row per published video.

### F2. Analysis Script

Add `scripts/analyze-performance.ts`.

Output `docs/references/performance-report.md` with:

- top hook styles
- top platforms
- top subreddits/search queries/domains/repositories
- video length buckets
- Peter-first vs Stewie-first deltas
- B-roll type correlation
- CTA placement
- bridge style patterns

Do not auto-edit prompts or config. The report produces recommendations only.

### F3. Improve Bridge Few-Shots From Winners

After at least 50 published videos:

- Select top quartile videos by views and completion rate.
- Extract their `BridgePlan`s.
- Use those as positive few-shot examples for `judgeBridge`.
- Keep low-performing forced-feeling plans as negative examples.

Data floor: if there are fewer than 30 performance entries after 60 days, skip few-shot regeneration. Continue producing descriptive reports only; do not infer winners from a tiny sample.

## Files To Create

- `lib/discovery/types.ts`
- `lib/discovery/paths.ts`
- `lib/discovery/store.ts`
- `lib/discovery/scoring.ts`
- `lib/discovery/providers/redditProvider.ts`
- `lib/discovery/providers/xProvider.ts`
- `lib/discovery/providers/githubProvider.ts`
- `lib/discovery/providers/webProvider.ts`
- `lib/discovery/providers/linkedinProvider.ts`
- `lib/bridgePlanner.ts`
- `config/discoverySources.ts`
- `app/api/discovery/scan/route.ts`
- `app/api/discovery/queue/route.ts`
- `app/api/discovery/decision/route.ts`
- `app/api/discovery/performance/route.ts`
- `app/api/social/transform/route.ts`
- `app/_components/VariantCardGrid.tsx`
- `app/discovery/page.tsx`
- `app/discovery/performance/page.tsx` if performance entry does not fit cleanly on the main discovery page.
- `scripts/discovery-scan.ts`
- `scripts/analyze-performance.ts`

## Files To Edit

- `lib/types.ts`
  - Add accepted/rejected rewrite response union.
  - Add optional `naturalnessScore` and `naturalnessReason` to `ViralScriptVariant`.
  - Add `export type SocialSourcePost = LinkedinPost` as a transitional alias in the same change as the union.
  - Later rename `LinkedinPost` to `SocialSourcePost`.

- `lib/viralRewrite.ts`
  - Accept optional `BridgePlan`.
  - Use the plan in prompt construction.
  - Make `enforceBrandNarrative()` plan-aware.
  - Add post-generation naturalness scoring.

- `app/page.tsx`
  - Handle the accepted/rejected rewrite union.
  - Extract reusable variant/preview UI into `app/_components/VariantCardGrid.tsx`.
  - Keep existing generation behavior.

- `app/api/linkedin/transform/route.ts`
  - Wrap `/api/social/transform` behavior with `source: "manual"`.
  - Preserve `mode` and `intensity`.
  - Append history only for `kind: "accepted"` responses.

- `.gitignore`
  - Add a workspace-local private discovery dir only if `DISCOVERY_DATA_DIR` defaults inside the repo. Prefer OS temp dir by default.

- `scripts/reddit-scraper.ts`
  - Optional: keep as manual CLI wrapper; do not make app code depend on scraper-specific implementation details.

## Open Decisions

1. X provider: Apify first or official X Recent Search first.
2. Reddit provider: public JSON first or OAuth first.
3. Web-search provider choice: Brave, Tavily, Exa, or SerpAPI.
4. Daily spend ceiling. Recommendation: `maxLlmScoresPerDay = 200` until the queue proves useful.
5. Scan cadence. Recommendation: start at every 2 hours with manual refresh; move to hourly only if candidates are stale after a week of use.

## Verification

### Phase 0

- Treat file-backed discovery storage as local/single-instance only; deployment requires durable storage and distributed locks.
- Confirm discovery queue files are created under `DISCOVERY_DATA_DIR`, not `public/` and not `GENERATED_DIR`.
- Confirm queue writes are atomic by interrupting a scan and reading `queue.json`.
- Trigger manual refresh twice in parallel; one scan should acquire the lock and one should return a locked/in-progress response.
- Confirm `scripts/discovery-scan.ts --dry-run` prints summary JSON and exits `0`; confirm lock contention exits `2`.

### Phase A

- Bad-fit post for InterviewCoder: "my cat will not eat dry food" should be bridge-rejected for discovery.
- Good-fit post: coding interview panic, edge cases, system design pressure, or blanking on LeetCode should pass bridge planning.
- Manual pasted bad-fit post should show a warning but not crash the existing UI.
- Manual pasted bad-fit post with `forcedRiskScore >= 60` should still return `kind: "accepted"` with `bridgeWarning`.
- `ViralRewriteResponse` callers branch on `kind` before accessing `variants`.
- Rejected social transform responses do not call `appendHistoryEntry()`.
- `/api/linkedin/transform` forwards existing `mode` and `intensity` behavior.
- Generate with a `BridgePlan` whose `payoffLine` is missing from the model output; verify `enforceBrandNarrative()` inserts it before the CTA.
- Generate with a `BridgePlan`; verify generic `company.bridgeLines` and `company.productSolutionLines` do not appear unless they are part of the approved plan.
- At least one generated script variant for a good-fit post has `naturalnessScore >= 4`.

### Phase B

- Disable all provider env vars. Scan should complete with providers marked disabled, not throw.
- Enable Reddit only. Scan should populate queue entries with `platform: "reddit"`.
- Enable X only with query search. Scan should populate queue entries with `platform: "x"` and `sourceContext.query`.
- Enable GitHub only. Scan should populate queue entries with `platform: "github"` and no watched-user dependency.
- Enable web only. Scan should populate queue entries with `platform: "web"` and `sourceContext.query`.
- Re-run scan immediately. Dedupe should prevent duplicate queue entries.
- Provider failure should appear in scan summary while other providers continue.
- Provider rate-limit should write a cooldown deadline and the next scan should skip that provider until the deadline.
- Provider timeout should abort the provider and prevent its `seenStatePatch` from being written.

### Phase C

- On cold start, `engagementVelocity` should be nonzero for a recent active post without requiring a baseline.
- After enough candidates, baseline percentile normalization should be used.
- A coding-interview candidate should score higher for InterviewCoder than Cluely.
- A non-bridgeable viral candidate should have high hook quality but low bridgeable score.

### Phase D

- `GET /api/discovery/queue?company=interviewcoder&status=new` returns sorted entries without `candidate.raw`.
- `GET /api/discovery/queue` returns `{entries, total, sortKey}` and does not expose `renderedFiles` server paths.
- `PATCH /api/discovery/decision` updates only the selected company status.
- Scan respects `maxCandidatesPerScan` and `maxLlmScoresPerScan`.
- Force re-bridge on a bridge-rejected candidate bypasses the 7-day cache and writes a new `BridgePlan`.
- `decision: "rendered"` accepts `renderedVariantId`, rejects client-supplied file paths, derives the path server-side, and verifies the file exists.
- Accepted social transform with `candidateId` writes `generatedVariantIds` and moves the candidate to `generated` unless already `rendered` or `published`.

### Phase E

- Discovery page loads with an empty queue.
- Refresh shows provider status.
- Generate on a bridge-rejected candidate marks only that company as `bridge-rejected`.
- Generate on an accepted candidate enters the existing preview/render flow.
- Rendering a variant records the rendered file path on the queue entry when the frontend sends `decision: "rendered"` with `renderedVariantId` after render success.
- Main page and discovery page both use the shared `VariantCardGrid` component.

### Phase F

- Manual performance entry through `POST /api/discovery/performance` writes to private `performance.json`.
- Re-entering stats for the same `(sourcePostId, variantId, publishedTo)` updates the existing performance row instead of appending a duplicate.
- `scripts/analyze-performance.ts` produces a report after 30+ entries.
- Report claims can be traced back to raw performance entries.

## Non-goals

- No auto-publishing.
- No automatic prompt/config edits from performance analysis.
- No broad LinkedIn keyword search in v1.
- No database in v1. Use private JSON with locks and atomic writes.
- No render/composition refactor as part of discovery.

## Authorization And Compliance

- Use approved APIs or providers where possible.
- Treat Apify/scraper access as a provider choice, not a right to use or redistribute content.
- Respect platform terms, rate limits, removals, privacy requirements, and content owner restrictions.
- Use public posts only.
- Filter Reddit `over_18` by default.
- Do not store more raw data than needed for debugging.
- Do not expose raw source data through public routes.
