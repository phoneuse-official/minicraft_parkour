// lib/toFrameSegments.ts
import type {
  FrameCaptionGroup,
  FrameSegment,
  GenerateResponse,
  MainCompositionInputProps,
} from "./types";

function groupWords(
  words: FrameSegment["words"],
  options: { hasBroll: boolean; segmentEndFrame: number },
): FrameCaptionGroup[] {
  const chunks: Array<FrameSegment["words"]> = [];
  let current: FrameSegment["words"] = [];
  const maxVisualWidth = 18.5;
  const maxWordsPerGroup = 5;
  const minWordsPerGroup = 2;
  const maxGapFrames = 9;

  const visualWidth = (items: FrameSegment["words"]) =>
    items.reduce((sum, item) => {
      const text = item.text.replace(/[.,!?;:]+$/g, "");
      const weight =
        /[MW@#%]/.test(text) ? 1.24 :
        /\d{4,}/.test(text) ? 1.08 :
        /\d/.test(text) ? 0.92 :
        /[A-Z]{2,}|\/|\./.test(text) ? 1.08 :
        1;
      return sum + Math.max(0.8, text.length * weight);
    }, Math.max(0, items.length - 1) * 0.75);

  const hasHardToken = (items: FrameSegment["words"]) =>
    items.some((item) => /(\d{4,}|\/|\.co\b|[A-Z]{2,})/.test(item.text));

  for (const word of words) {
    const prev = current[current.length - 1];
    const gap = prev ? word.startFrame - prev.endFrame : 0;
    const nextChunk = [...current, word];
    const shouldBreak =
      current.length >= maxWordsPerGroup ||
      visualWidth(nextChunk) > maxVisualWidth ||
      (current.length >= minWordsPerGroup &&
        (gap > maxGapFrames || /[.!?]$/.test(prev?.text ?? "")));

    if (current.length > 0 && shouldBreak) {
      chunks.push(current);
      current = [];
    }

    current.push(word);
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  // Avoid awkward one-word flashes like "62", "Good", or "the".
  for (let index = 0; index < chunks.length; index++) {
    if (chunks[index].length !== 1) {
      continue;
    }
    const next = chunks[index + 1];
    const previous = chunks[index - 1];
    if (next && visualWidth([...chunks[index], ...next]) <= maxVisualWidth + 5) {
      chunks[index] = [...chunks[index], ...next];
      chunks.splice(index + 1, 1);
      index -= 1;
    } else if (previous && visualWidth([...previous, chunks[index][0]]) <= maxVisualWidth + 5) {
      previous.push(chunks[index][0]);
      chunks.splice(index, 1);
      index -= 1;
    } else if (next) {
      chunks[index].push(next.shift()!);
      if (next.length === 0) {
        chunks.splice(index + 1, 1);
      }
    } else if (previous) {
      chunks[index].unshift(previous.pop()!);
    }
  }

  const minDisplayFrames = 22;
  for (let index = 0; index < chunks.length; index++) {
    const chunk = chunks[index];
    const naturalFrames = chunk[chunk.length - 1].endFrame - chunk[0].startFrame;
    if (naturalFrames >= (hasHardToken(chunk) ? 24 : 16)) {
      continue;
    }
    const next = chunks[index + 1];
    const previous = chunks[index - 1];
    if (next && visualWidth([...chunk, ...next]) <= maxVisualWidth + 5) {
      chunks[index] = [...chunk, ...next];
      chunks.splice(index + 1, 1);
      index -= 1;
    } else if (previous && visualWidth([...previous, ...chunk]) <= maxVisualWidth + 5) {
      previous.push(...chunk);
      chunks.splice(index, 1);
      index -= 1;
    }
  }

  const buildLayout = (chunk: FrameSegment["words"]): FrameCaptionGroup["layout"] => {
    const width = visualWidth(chunk);
    const longest = Math.max(...chunk.map((item) => item.text.length), 1);
    const hasExpandedToken = hasHardToken(chunk);
    const fontSize = Math.round(
      Math.max(
        58,
        Math.min(
          108,
          116 -
            Math.max(0, width - 9) * 4.8 -
            Math.max(0, longest - 10) * 4.1 -
            (hasExpandedToken ? 4 : 0),
        ),
      ),
    );

    const lines: string[] = [];
    let line = "";
    let lineWidth = 0;
    const maxLineWidth = Math.max(9.4, width / 2 + 1.0);
    for (const item of chunk) {
      const itemWidth = visualWidth([item]);
      if (line && lineWidth + itemWidth > maxLineWidth && lines.length < 1) {
        lines.push(line.trim());
        line = "";
        lineWidth = 0;
      }
      line += `${item.text} `;
      lineWidth += itemWidth + 0.75;
    }
    if (line.trim()) {
      lines.push(line.trim());
    }

    return {
      fontSize,
      lines: lines.slice(0, 2),
      tooDense: width > maxVisualWidth + 1.5 || longest > 18,
      yPercent: options.hasBroll ? 55 : 48,
    };
  };
  return chunks.map((chunk, index) => {
    const next = chunks[index + 1];
    const startFrame = chunk[0].startFrame;
    const naturalEndFrame = chunk[chunk.length - 1].endFrame;
    const readableEndFrame = Math.max(
      naturalEndFrame,
      startFrame + (hasHardToken(chunk) ? minDisplayFrames + 8 : minDisplayFrames),
    );
    const endFrame = next
      ? next[0].startFrame
      : Math.max(readableEndFrame, options.segmentEndFrame);

    return {
      text: chunk.map((item) => item.text).join(" "),
      startFrame,
      endFrame: Math.max(startFrame + 1, endFrame),
      words: chunk,
      layout: buildLayout(chunk),
    };
  });
}

export function captionCoverageReport(props: MainCompositionInputProps): {
  coveragePercent: number;
  gapFrames: number;
  emptyCaptionSegments: number;
} {
  let totalFrames = 0;
  let coveredFrames = 0;
  let emptyCaptionSegments = 0;

  for (const segment of props.segments) {
    totalFrames += segment.durationInFrames;
    if (segment.captionGroups.length === 0) {
      emptyCaptionSegments += 1;
      continue;
    }

    const covered = new Set<number>();
    for (const group of segment.captionGroups) {
      const start = Math.max(0, Math.min(segment.durationInFrames, group.startFrame));
      const end = Math.max(start, Math.min(segment.durationInFrames, group.endFrame));
      for (let frame = start; frame < end; frame++) {
        covered.add(frame);
      }
    }
    coveredFrames += covered.size;
  }

  const gapFrames = Math.max(0, totalFrames - coveredFrames);
  return {
    coveragePercent: totalFrames > 0 ? Math.round((coveredFrames / totalFrames) * 10000) / 100 : 100,
    gapFrames,
    emptyCaptionSegments,
  };
}

/**
 * Converts a server `GenerateResponse` (seconds-based) into Remotion
 * `MainCompositionInputProps` (frames-based). Used by both the API route
 * (to persist a render-ready props file) and the page (to feed <Player />),
 * so the conversion lives in one place.
 */
export function toFrameSegments(
  resp: GenerateResponse,
): MainCompositionInputProps {
  const fps = resp.fps;

  // Accumulate time in seconds before converting so per-segment rounding
  // errors don't stack across the timeline.
  let accSec = 0;
  const segments: FrameSegment[] = resp.segments.map((seg) => {
    const startFrame = Math.round(accSec * fps);
    accSec += seg.durationSec;
    const endFrame = Math.round(accSec * fps);
    const durationInFrames = Math.max(1, endFrame - startFrame);
    const broll = seg.broll
      ? (() => {
          const startFrame = Math.max(0, Math.round(seg.broll.start * fps));
          const endFrame = Math.min(
            durationInFrames,
            Math.max(startFrame + 1, Math.round(seg.broll.end * fps)),
          );
          return {
            ...seg.broll,
            startFrame,
            endFrame,
          };
        })()
      : null;
    const words = seg.words.map((w) => {
      const startFrame = Math.round(w.start * fps);
      const endFrame = Math.max(startFrame + 1, Math.round(w.end * fps));
      return {
        text: w.text,
        startFrame,
        endFrame,
        highlighted: w.highlighted,
        highlightColor: w.highlightColor,
      };
    });
    const captionGroups = groupWords(words, { hasBroll: broll !== null, segmentEndFrame: durationInFrames });
    return {
      id: seg.id,
      lineNumber: seg.lineNumber,
      text: seg.text,
      speaker: seg.speaker,
      audioUrl: seg.audioUrl,
      durationInFrames,
      broll,
      words,
      captionGroups,
    };
  });
  return {
    fps: 30,
    companyId: resp.companyId,
    companyAssetFolder: resp.companyAssetFolder,
    background: resp.background ?? null,
    segments,
  };
}
