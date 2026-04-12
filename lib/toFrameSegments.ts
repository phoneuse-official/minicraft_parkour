// lib/toFrameSegments.ts
import type {
  FrameSegment,
  GenerateResponse,
  MainCompositionInputProps,
} from "./types";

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
  const segments: FrameSegment[] = resp.segments.map((seg) => {
    const durationInFrames = Math.max(1, Math.round(seg.durationSec * fps));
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
      };
    });
    return {
      id: seg.id,
      lineNumber: seg.lineNumber,
      text: seg.text,
      speaker: seg.speaker,
      audioUrl: seg.audioUrl,
      durationInFrames,
      broll,
      words,
    };
  });
  return { fps: 30, segments };
}
