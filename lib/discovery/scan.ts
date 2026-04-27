import "server-only";

import { DISCOVERY_CONFIG } from "@/config/discoverySources";
import { redditProvider } from "./providers/redditProvider";
import { xProvider } from "./providers/xProvider";
import { linkedinProvider } from "./providers/linkedinProvider";
import { rawVelocity, scoreCandidates } from "./scoring";
import {
  DiscoveryLockError,
  appendBaselineSamples,
  expireQueueEntries,
  mergeCandidates,
  mergeSeenState,
  readLastSummary,
  readQueue,
  readSeenState,
  withDiscoveryLock,
  writeLastSummary,
  writeQueueAtomic,
  writeSeenState,
} from "./store";
import type {
  CandidatePost,
  DiscoveryConfig,
  DiscoveryPlatform,
  DiscoveryProvider,
  DiscoveryScanSummary,
  ProviderScanResult,
  QueueEntry,
} from "./types";

const PROVIDERS: Record<DiscoveryPlatform, DiscoveryProvider> = {
  reddit: redditProvider,
  x: xProvider,
  linkedin: linkedinProvider,
};

function emptyPlatformSummary() {
  return {
    fetched: 0,
    keptAfterFilters: 0,
    scored: 0,
    disabled: false,
    rateLimited: false,
    errors: [] as string[],
  };
}

function isFresh(candidate: CandidatePost, freshnessHours: number): boolean {
  const posted = new Date(candidate.postedAt ?? candidate.fetchedAt).getTime();
  return Date.now() - posted <= freshnessHours * 60 * 60 * 1000;
}

function isSpam(candidate: CandidatePost): boolean {
  const text = `${candidate.title ?? ""} ${candidate.text}`.toLowerCase();
  return /(giveaway|airdrop|promo code|nft mint|casino|betting|porn)/.test(text);
}

function recentBridgeRejected(entry: QueueEntry | undefined, candidateCompany?: string): boolean {
  if (!entry || !candidateCompany) {
    return false;
  }
  const status = entry.statusByCompany[candidateCompany as keyof typeof entry.statusByCompany];
  if (status !== "bridge-rejected") {
    return false;
  }
  return Date.now() - new Date(entry.updatedAt).getTime() < 7 * 24 * 60 * 60 * 1000;
}

function cheapFilter(candidates: CandidatePost[], queue: QueueEntry[], config: DiscoveryConfig): CandidatePost[] {
  const byId = new Map(queue.map((entry) => [entry.candidate.id, entry]));
  const seen = new Set<string>();
  const result: CandidatePost[] = [];

  for (const candidate of candidates) {
    const canonical = candidate.url || candidate.id;
    if (seen.has(candidate.id) || seen.has(canonical)) {
      continue;
    }
    seen.add(candidate.id);
    seen.add(canonical);

    const existing = byId.get(candidate.id);
    if (
      recentBridgeRejected(existing, "interviewcoder") &&
      recentBridgeRejected(existing, "cluely")
    ) {
      continue;
    }
    if (!isFresh(candidate, config.freshnessHours)) {
      continue;
    }
    if (candidate.flags.over18 || candidate.flags.stickied || candidate.flags.reply || candidate.flags.repost) {
      continue;
    }
    if (!candidate.text.trim()) {
      continue;
    }
    if (isSpam(candidate)) {
      continue;
    }
    result.push(candidate);
    if (result.length >= config.maxCandidatesPerScan) {
      break;
    }
  }

  return result;
}

async function runProvider(
  provider: DiscoveryProvider,
  config: DiscoveryConfig,
): Promise<ProviderScanResult> {
  const seenState = await readSeenState(provider.name);
  if (seenState.cooldownUntil && new Date(seenState.cooldownUntil).getTime() > Date.now()) {
    return {
      provider: provider.name,
      candidates: [],
      errors: [`cooldown until ${seenState.cooldownUntil}`],
      rateLimited: true,
      disabled: false,
    };
  }

  const controller = new AbortController();
  const deadlineAt = Date.now() + config.providerTimeoutMs;
  const timeout = setTimeout(() => controller.abort(), config.providerTimeoutMs);
  try {
    const result = await provider.scan(config, {
      signal: controller.signal,
      deadlineAt,
      seenState,
    });
    if (!controller.signal.aborted && result.seenStatePatch) {
      await writeSeenState(provider.name, mergeSeenState(seenState, result.seenStatePatch));
    }
    return result;
  } catch (error) {
    return {
      provider: provider.name,
      candidates: [],
      errors: [error instanceof Error ? error.message : String(error)],
      rateLimited: false,
      disabled: false,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function runDiscoveryScan(params: {
  config?: DiscoveryConfig;
  providers?: DiscoveryPlatform[];
  dryRun?: boolean;
} = {}): Promise<DiscoveryScanSummary> {
  const config = params.config ?? DISCOVERY_CONFIG;
  const startedAt = new Date().toISOString();
  const scanId = `scan-${Date.now().toString(36)}`;
  const providerNames = params.providers ?? ["reddit", "x", "linkedin"];

  try {
    return await withDiscoveryLock(async () => {
      const queue = expireQueueEntries(await readQueue(), config.freshnessHours);
      const summary: DiscoveryScanSummary = {
        startedAt,
        finishedAt: startedAt,
        durationMs: 0,
        locked: false,
        newCount: 0,
        totalQueued: queue.length,
        llmScoresUsed: 0,
        perPlatform: {
          reddit: emptyPlatformSummary(),
          x: emptyPlatformSummary(),
          linkedin: emptyPlatformSummary(),
        },
        perCompany: {
          interviewcoder: { newCount: 0, bridgeRejectedCount: 0 },
          cluely: { newCount: 0, bridgeRejectedCount: 0 },
        },
      };

      const allCandidates: CandidatePost[] = [];
      for (const name of providerNames) {
        const result = await runProvider(PROVIDERS[name], config);
        summary.perPlatform[name].fetched = result.candidates.length;
        summary.perPlatform[name].disabled = result.disabled;
        summary.perPlatform[name].rateLimited = result.rateLimited;
        summary.perPlatform[name].errors = result.errors;
        allCandidates.push(...result.candidates);
      }

      const filtered = cheapFilter(allCandidates, queue, config);
      await appendBaselineSamples(
        filtered.map((candidate) => ({
          platform: candidate.platform,
          rawVelocity: rawVelocity(candidate),
          sampledAt: new Date().toISOString(),
        })),
      );

      const scoredResult = await scoreCandidates(filtered, config, scanId);
      summary.llmScoresUsed = scoredResult.used;
      summary.budgetLimited = scoredResult.budgetLimited;
      for (const name of Object.keys(summary.perPlatform) as DiscoveryPlatform[]) {
        summary.perPlatform[name].keptAfterFilters = filtered.filter(
          (candidate) => candidate.platform === name,
        ).length;
        summary.perPlatform[name].scored = scoredResult.scored.filter(
          (item) => item.candidate.platform === name,
        ).length;
      }

      const kept = scoredResult.scored.filter((item) =>
        Object.values(item.scores.compositeScore).some(
          (score) => score >= config.minCompositeScore,
        ),
      );
      const merged = mergeCandidates(queue, kept, config.freshnessHours);
      summary.newCount = merged.newCount;
      summary.totalQueued = merged.entries.length;
      summary.perCompany.interviewcoder.newCount = merged.entries.filter(
        (entry) => entry.statusByCompany.interviewcoder === "new",
      ).length;
      summary.perCompany.cluely.newCount = merged.entries.filter(
        (entry) => entry.statusByCompany.cluely === "new",
      ).length;
      summary.perCompany.interviewcoder.bridgeRejectedCount = merged.entries.filter(
        (entry) => entry.statusByCompany.interviewcoder === "bridge-rejected",
      ).length;
      summary.perCompany.cluely.bridgeRejectedCount = merged.entries.filter(
        (entry) => entry.statusByCompany.cluely === "bridge-rejected",
      ).length;
      summary.finishedAt = new Date().toISOString();
      summary.durationMs = Date.now() - new Date(startedAt).getTime();

      if (!params.dryRun) {
        await writeQueueAtomic(merged.entries);
        await writeLastSummary(summary);
      }

      return summary;
    });
  } catch (error) {
    if (error instanceof DiscoveryLockError) {
      const last = await readLastSummary();
      return (
        last ?? {
          startedAt,
          finishedAt: new Date().toISOString(),
          durationMs: 0,
          locked: true,
          newCount: 0,
          totalQueued: 0,
          llmScoresUsed: 0,
          perPlatform: {
            reddit: emptyPlatformSummary(),
            x: emptyPlatformSummary(),
            linkedin: emptyPlatformSummary(),
          },
          perCompany: {
            interviewcoder: { newCount: 0, bridgeRejectedCount: 0 },
            cluely: { newCount: 0, bridgeRejectedCount: 0 },
          },
        }
      );
    }
    throw error;
  }
}
