// remotion/CaptionLayer.tsx
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";

type FrameWord = {
  text: string;
  startFrame: number;
  endFrame: number;
  highlighted?: boolean;
};

/**
 * Center-screen word-by-word captions in the classic "brainrot" style:
 * Impact font, bright yellow, thick black stroke, subtle scale pop on each word.
 * Reads the current frame relative to its segment's <Sequence> and renders
 * whichever word is currently active.
 *
 * Words marked `highlighted: true` (via `{word}` syntax in the original
 * script) render in bright red at a slightly larger size so they pop
 * harder than the regular yellow captions.
 */
export const CaptionLayer: React.FC<{ words: FrameWord[] }> = ({ words }) => {
  const frame = useCurrentFrame();

  // Find the word whose [startFrame, endFrame] window contains the current frame.
  const activeIndex = words.findIndex(
    (w) => frame >= w.startFrame && frame < w.endFrame,
  );
  if (activeIndex === -1) return null;
  const active = words[activeIndex];

  // Scale pop: 1.0 → 1.12 → 1.0 over the first 4 frames of this word.
  // Highlighted words pop harder (1.0 → 1.22 → 1.05) so they feel snappier.
  const localFrame = frame - active.startFrame;
  const scale = active.highlighted
    ? interpolate(localFrame, [0, 3, 6], [1.0, 1.22, 1.05], {
        extrapolateRight: "clamp",
      })
    : interpolate(localFrame, [0, 2, 4], [1.0, 1.12, 1.0], {
        extrapolateRight: "clamp",
      });

  // Highlighted: bright red with the same thick black stroke.
  // Normal: bright yellow with the same stroke.
  const fill = active.highlighted ? "#EF4444" : "#FFFF00";
  const fontSize = active.highlighted ? 170 : 140;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <div
        style={{
          fontFamily: '"Impact", "Arial Black", "Helvetica Neue", sans-serif',
          fontSize,
          fontWeight: 900,
          color: fill,
          WebkitTextStroke: "8px black",
          textShadow:
            "4px 4px 0 #000, -4px -4px 0 #000, 4px -4px 0 #000, -4px 4px 0 #000, 0 6px 0 #000",
          textTransform: "uppercase",
          letterSpacing: 2,
          transform: `scale(${scale})`,
          padding: "0 40px",
          textAlign: "center",
          maxWidth: "92%",
          lineHeight: 1.1,
        }}
      >
        {active.text.trim()}
      </div>
    </AbsoluteFill>
  );
};
