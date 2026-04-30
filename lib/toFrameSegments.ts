// lib/toFrameSegments.ts
import type {
  FrameCaptionGroup,
  FrameSegment,
  GenerateResponse,
  MainCompositionInputProps,
} from "./types";

function groupWords(words: FrameSegment["words"]): FrameCaptionGroup[] {
  const groups: FrameCaptionGroup[] = [];
  let current: FrameSegment["words"] = [];

  for (const word of words) {
    const prev = current[current.length - 1];
    const gap = prev ? word.startFrame - prev.endFrame : 0;
    const shouldBreak =
      current.length >= 3 ||
      gap > 5 ||
      /[.!?]$/.test(prev?.text ?? "");

    if (current.length > 0 && shouldBreak) {
      groups.push({
        text: current.map((item) => item.text).join(" "),
        startFrame: current[0].startFrame,
        endFrame: current[current.length - 1].endFrame,
        words: current,
      });
      current = [];
    }

    current.push(word);
  }

  if (current.length > 0) {
    groups.push({
      text: current.map((item) => item.text).join(" "),
      startFrame: current[0].startFrame,
      endFrame: current[current.length - 1].endFrame,
      words: current,
    });
  }

  return groups;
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
    const captionGroups = groupWords(words);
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
