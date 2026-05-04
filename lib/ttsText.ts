import type { Word } from "./types";

export type TtsTokenMapEntry = {
  captionToken: string;
  spokenTokens: string[];
  spokenStart: number;
  spokenEnd: number;
};

export type PreparedTtsText = {
  captionText: string;
  spokenText: string;
  changes: string[];
  tokenMap: TtsTokenMapEntry[];
};

const ACRONYM_PRONUNCIATIONS = new Map<string, string>([
  ["YOE", "years of experience"],
  ["SWE", "software engineer"],
  ["FAANG", "fang"],
  ["SQL", "sequel"],
  ["API", "A P I"],
  ["OA", "online assessment"],
  ["DSA", "data structures and algorithms"],
  ["CS", "computer science"],
  ["LLM", "L L M"],
  ["AI", "A I"],
]);

function stripJunkTokens(text: string): string {
  return text
    .replace(/\binterviewcoder\.co\b/gi, "interviewcoder__dot__co")
    .replace(/\[[^\]]+\]\(([^)]+)\)/g, "$1")
    .replace(/\bvertical\s*\|\s*(peter|stewie)\b/gi, "")
    .replace(/\b(peter|stewie)\s*\|\s*vertical\b/gi, "")
    .replace(/\b(peter|stewie)\s*\|\s*caption\b/gi, "")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, ", ")
    .replace(/([a-z])\.([A-Z])/g, "$1. $2")
    .replace(/([a-z])\.([a-z])/g, "$1. $2")
    .replace(/([.!?])(?=\S)/g, "$1 ")
    .replace(/[#*@]/g, " ")
    .replace(/&/g, " and ")
    .replace(/(?<=\d),(?=\d)/g, "")
    .replace(/\binterviewcoder__dot__co\b/gi, "interviewcoder.co")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function tokenize(text: string): string[] {
  return text.split(/\s+/).map((token) => token.trim()).filter(Boolean);
}

function normalizeToken(token: string): string {
  return token.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function addChange(changes: string[], label: string): void {
  if (!changes.includes(label)) {
    changes.push(label);
  }
}

function splitAffixes(token: string): { core: string; suffix: string } {
  const match = token.match(/^(.*?)([.,!?;:]*)$/);
  return {
    core: match?.[1] ?? token,
    suffix: match?.[2] ?? "",
  };
}

function withSuffix(words: string[], suffix: string): string[] {
  if (!suffix || words.length === 0) {
    return words;
  }
  const next = [...words];
  next[next.length - 1] = `${next[next.length - 1]}${suffix}`;
  return next;
}

function formatLargeNumber(value: number): string[] | null {
  if (!Number.isFinite(value)) {
    return null;
  }
  if (value >= 1_000_000_000 && value % 1_000_000_000 === 0) {
    return [String(value / 1_000_000_000), "billion"];
  }
  if (value >= 1_000_000 && value % 1_000_000 === 0) {
    return [String(value / 1_000_000), "million"];
  }
  if (value >= 10_000 && value % 1000 === 0) {
    return [String(value / 1000), "thousand"];
  }
  return null;
}

function expandNumericCore(core: string, changes: string[]): string[] | null {
  const moneyMatch = core.match(/^\$(\d+(?:\.\d+)?)([kmb])?$/i);
  if (moneyMatch) {
    addChange(changes, "expanded money");
    const amount = Number(moneyMatch[1]);
    const suffix = moneyMatch[2]?.toLowerCase();
    if (suffix === "k") return [moneyMatch[1], "thousand", "dollars"];
    if (suffix === "m") return [moneyMatch[1], "million", "dollars"];
    if (suffix === "b") return [moneyMatch[1], "billion", "dollars"];
    return [...(formatLargeNumber(amount) ?? [moneyMatch[1]]), "dollars"];
  }

  const percentMatch = core.match(/^(\d+(?:\.\d+)?)%$/);
  if (percentMatch) {
    addChange(changes, "expanded percent sign");
    return [percentMatch[1], "percent"];
  }

  const suffixMatch = core.match(/^(\d+(?:\.\d+)?)([kmb])$/i);
  if (suffixMatch) {
    const suffix = suffixMatch[2].toLowerCase();
    addChange(changes, `expanded ${suffix} suffix`);
    if (suffix === "k") return [suffixMatch[1], "thousand"];
    if (suffix === "m") return [suffixMatch[1], "million"];
    return [suffixMatch[1], "billion"];
  }

  if (/^\d+$/.test(core)) {
    const expanded = formatLargeNumber(Number(core));
    if (expanded) {
      addChange(changes, "expanded large number");
      return expanded;
    }
  }

  return null;
}

function expandCaptionTokenForSpeech(token: string, changes: string[]): string[] {
  const { core, suffix } = splitAffixes(token);
  if (!core) {
    return [token];
  }

  const numeric = expandNumericCore(core, changes);
  if (numeric) {
    return withSuffix(numeric, suffix);
  }

  const levelComparison = core.match(/^L(\d+)\/L(\d+)$/i);
  if (levelComparison) {
    addChange(changes, "expanded level comparison");
    return withSuffix(["level", levelComparison[1], "versus", "level", levelComparison[2]], suffix);
  }

  const numericSlash = core.match(/^(\d+)\/(\d+)$/);
  if (numericSlash) {
    addChange(changes, "expanded slash number");
    return withSuffix([numericSlash[1], "out", "of", numericSlash[2]], suffix);
  }

  const level = core.match(/^L(\d+)$/i);
  if (level) {
    addChange(changes, "expanded level shorthand");
    return withSuffix(["level", level[1]], suffix);
  }

  if (/^interviewcoder\.co$/i.test(core)) {
    addChange(changes, "expanded InterviewCoder domain");
    return withSuffix(["Interview", "Coder", "dot", "co"], suffix);
  }

  if (/^InterviewCoder$/i.test(core)) {
    addChange(changes, "expanded InterviewCoder pronunciation");
    return withSuffix(["Interview", "Coder"], suffix);
  }

  if (/^LeetCode$/i.test(core)) {
    addChange(changes, "expanded LeetCode pronunciation");
    return withSuffix(["leet", "code"], suffix);
  }

  const acronym = ACRONYM_PRONUNCIATIONS.get(core.toUpperCase());
  if (acronym && core.toUpperCase() === core) {
    addChange(changes, `expanded ${core.toUpperCase()}`);
    return withSuffix(acronym.split(/\s+/), suffix);
  }

  return [token];
}

export function prepareTtsText(text: string): PreparedTtsText {
  const changes: string[] = [];
  const captionText = stripJunkTokens(text);
  const captionTokens = tokenize(captionText);
  const spokenTokens: string[] = [];
  const tokenMap: TtsTokenMapEntry[] = [];

  for (const captionToken of captionTokens) {
    const expanded = expandCaptionTokenForSpeech(captionToken, changes);
    const spokenStart = spokenTokens.length;
    spokenTokens.push(...expanded);
    tokenMap.push({
      captionToken,
      spokenTokens: expanded,
      spokenStart,
      spokenEnd: spokenTokens.length,
    });
  }

  return {
    captionText,
    spokenText: spokenTokens.join(" ").replace(/\s+([.,!?;:])/g, "$1").trim(),
    changes,
    tokenMap,
  };
}

function mapCaptionTokensToSpokenTiming(
  captionTokens: string[],
  timedWords: Array<{ text: string; start: number; end: number }>,
  tokenMap: TtsTokenMapEntry[],
): Word[] | null {
  if (timedWords.length === 0) {
    return null;
  }

  const words: Word[] = [];
  const timedNormalized = timedWords.map((word) => normalizeToken(word.text));
  const totalStart = timedWords[0].start;
  const totalEnd = timedWords[timedWords.length - 1].end;
  const totalDuration = Math.max(0.15, totalEnd - totalStart);
  const perSpokenToken = totalDuration / Math.max(1, timedWords.length);
  let timedCursor = 0;

  const findSubsequence = (needles: string[], fromIndex: number): { start: number; end: number } | null => {
    const normalizedNeedles = needles.map(normalizeToken).filter(Boolean);
    if (normalizedNeedles.length === 0) {
      return null;
    }

    for (let start = fromIndex; start < timedNormalized.length; start++) {
      if (timedNormalized[start] !== normalizedNeedles[0]) {
        continue;
      }
      let searchIndex = start + 1;
      let matched = 1;
      while (matched < normalizedNeedles.length && searchIndex < timedNormalized.length) {
        if (timedNormalized[searchIndex] === normalizedNeedles[matched]) {
          matched += 1;
        }
        searchIndex += 1;
      }
      if (matched === normalizedNeedles.length) {
        return { start, end: searchIndex };
      }
    }

    return null;
  };

  for (let index = 0; index < tokenMap.length; index++) {
    const entry = tokenMap[index];
    const matched = findSubsequence(entry.spokenTokens, timedCursor);
    const fallbackStart = Math.min(timedWords.length - 1, entry.spokenStart);
    const fallbackEnd = Math.min(timedWords.length, Math.max(entry.spokenEnd, entry.spokenStart + 1));
    const startIndex = matched?.start ?? fallbackStart;
    const endExclusive = matched?.end ?? fallbackEnd;
    const endIndex = Math.max(startIndex, Math.min(timedWords.length, endExclusive) - 1);
    const estimatedStart = words[words.length - 1]?.end ?? totalStart + perSpokenToken * entry.spokenStart;
    const rawStart = timedWords[startIndex]?.start ?? estimatedStart;
    const previousEnd = words[words.length - 1]?.end ?? rawStart;
    const start = Math.max(rawStart, previousEnd);
    const rawEnd = timedWords[endIndex]?.end ?? start + perSpokenToken * Math.max(1, entry.spokenTokens.length);
    const end = Math.max(rawEnd, start + Math.min(0.18, perSpokenToken * Math.max(1, entry.spokenTokens.length)));
    timedCursor = Math.max(timedCursor, endIndex + 1);
    words.push({
      text: captionTokens[index] ?? entry.captionToken,
      start,
      end: Math.max(start + 0.04, end),
    });
  }

  return words;
}

export function alignCaptionWordsToTimings(
  captionText: string,
  timedWords: Array<{ text: string; start: number; end: number }>,
  tokenMap?: TtsTokenMapEntry[],
): Word[] {
  const captionTokens = tokenize(captionText);
  if (captionTokens.length === 0) {
    return timedWords.map((word) => ({ ...word }));
  }
  if (timedWords.length === 0) {
    return captionTokens.map((text, index) => ({
      text,
      start: index * 0.28,
      end: (index + 1) * 0.28,
    }));
  }

  if (tokenMap?.length === captionTokens.length) {
    const mapped = mapCaptionTokensToSpokenTiming(captionTokens, timedWords, tokenMap);
    if (mapped) {
      return mapped;
    }
  }

  if (captionTokens.length === timedWords.length) {
    return timedWords.map((word, index) => ({
      text: captionTokens[index],
      start: word.start,
      end: word.end,
    }));
  }

  const captionNormalized = captionTokens.map(normalizeToken);
  const timedNormalized = timedWords.map((word) => normalizeToken(word.text));
  const exactEnough =
    Math.abs(captionTokens.length - timedWords.length) <= 2 &&
    captionNormalized.filter((token) => timedNormalized.includes(token)).length >=
      Math.floor(captionTokens.length * 0.65);

  if (exactEnough) {
    let timedIndex = 0;
    return captionTokens.map((text, captionIndex) => {
      const normalized = captionNormalized[captionIndex];
      const matchIndex = timedNormalized.findIndex(
        (candidate, index) => index >= timedIndex && candidate === normalized,
      );
      if (matchIndex !== -1) {
        timedIndex = matchIndex + 1;
        return {
          text,
          start: timedWords[matchIndex].start,
          end: timedWords[matchIndex].end,
        };
      }
      const fallbackIndex = Math.min(timedWords.length - 1, timedIndex);
      timedIndex = Math.min(timedWords.length - 1, timedIndex + 1);
      return {
        text,
        start: timedWords[fallbackIndex].start,
        end: timedWords[fallbackIndex].end,
      };
    });
  }

  const totalStart = timedWords[0].start;
  const totalEnd = timedWords[timedWords.length - 1].end;
  const totalDuration = Math.max(0.15, totalEnd - totalStart);
  const perToken = totalDuration / captionTokens.length;

  return captionTokens.map((text, index) => ({
    text,
    start: totalStart + perToken * index,
    end: totalStart + perToken * (index + 1),
  }));
}

export function detectTtsCaptionWarnings(words: Word[]): string[] {
  const warnings: string[] = [];
  const digitRun = words
    .map((word) => word.text)
    .join(" ")
    .match(/\b(?:one|two|three|four|five|six|seven|eight|nine|\d)\s+(?:\d\s+){2,}\d\b/i);
  if (digitRun) {
    warnings.push(`digit-spelled-as-separate-tokens: "${digitRun[0]}"`);
  }

  for (const word of words) {
    const duration = word.end - word.start;
    const suspiciousExpandedToken =
      (/L\d+\/L\d+/i.test(word.text) && duration < 0.7) ||
      (/interviewcoder\.co/i.test(word.text) && duration < 0.75) ||
      (/\$?\d{5,}/.test(word.text) && duration < 0.35);
    if (suspiciousExpandedToken) {
      warnings.push(`expanded-token-too-short: "${word.text}" only ${duration.toFixed(2)}s`);
    }
  }

  for (let index = 1; index < words.length; index++) {
    const previous = words[index - 1];
    const current = words[index];
    if (current.start < previous.end - 0.08) {
      warnings.push(`caption-spoken-drift: "${current.text}" overlaps previous token`);
      break;
    }
  }

  return warnings;
}

export function wordsFromCharacterAlignment(
  text: string,
  characters: string[],
  starts: number[],
  ends: number[],
): Word[] {
  const tokens = tokenize(text);
  if (
    characters.length === 0 ||
    starts.length !== characters.length ||
    ends.length !== characters.length ||
    tokens.length === 0
  ) {
    return [];
  }

  const words: Word[] = [];
  let charIndex = 0;

  for (const token of tokens) {
    while (charIndex < characters.length && /\s/.test(characters[charIndex])) {
      charIndex += 1;
    }

    const startIndex = charIndex;
    let consumed = 0;
    while (charIndex < characters.length && consumed < token.length) {
      if (!/\s/.test(characters[charIndex])) {
        consumed += 1;
      }
      charIndex += 1;
    }
    const endIndex = Math.max(startIndex, charIndex - 1);
    const start = starts[startIndex] ?? ends[startIndex] ?? 0;
    const end = ends[endIndex] ?? starts[endIndex] ?? start + 0.2;
    words.push({
      text: token,
      start,
      end: Math.max(start + 0.04, end),
    });
  }

  return words;
}
