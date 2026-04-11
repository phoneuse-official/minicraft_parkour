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
      speaker: seg.speaker,
      audioUrl: seg.audioUrl,
      durationInFrames,
      broll: seg.broll,
      words,
    };
  });
  return { fps: 30, segments };
}
