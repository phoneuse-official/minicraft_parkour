// remotion/CaptionLayer.tsx
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";

type FrameWord = {
  text: string;
  startFrame: number;
  endFrame: number;
  highlighted?: boolean;
  highlightColor?: string;
};

type FrameCaptionGroup = {
  text: string;
  startFrame: number;
  endFrame: number;
  words: FrameWord[];
};

/**
 * Multi-word grouped captions in a TikTok/Reels-safe position.
 * Shows 2-4 word groups, with the currently active word highlighted inside
 * the group for a karaoke-style effect.
 */
export const CaptionLayer: React.FC<{ groups: FrameCaptionGroup[] }> = ({ groups }) => {
  const frame = useCurrentFrame();

  const activeGroup = groups.find(
    (group) => frame >= group.startFrame && frame < group.endFrame,
  );
  if (!activeGroup) return null;

  const activeWordIndex = activeGroup.words.findIndex(
    (word) => frame >= word.startFrame && frame < word.endFrame,
  );
  const activeWord = activeGroup.words[activeWordIndex] ?? activeGroup.words[0];

  const localFrame = frame - activeWord.startFrame;
  const scale = activeWord.highlighted
    ? interpolate(localFrame, [0, 3, 6], [1.0, 1.22, 1.05], {
        extrapolateRight: "clamp",
      })
    : interpolate(localFrame, [0, 2, 4], [1.0, 1.12, 1.0], {
        extrapolateRight: "clamp",
      });

  // Highlighted: multi-color emphasis with the same thick black stroke.
  // Normal: bright yellow with the same stroke.
  const fontSize = 120;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-start",
        alignItems: "center",
        paddingTop: "67%",
      }}
    >
      <div
        style={{
          fontFamily: '"Impact", "Arial Black", "Helvetica Neue", sans-serif',
          fontSize,
          fontWeight: 900,
          color: "#FFFF00",
          WebkitTextStroke: "10px black",
          textShadow:
            "0 6px 12px rgba(0,0,0,0.65)",
          textTransform: "uppercase",
          letterSpacing: 2,
          transform: `scale(${scale})`,
          padding: "0 40px",
          textAlign: "center",
          maxWidth: "92%",
          lineHeight: 1.1,
        }}
      >
        {activeGroup.words.map((word, index) => {
          const isActive = index === activeWordIndex;
          const color = word.highlighted
            ? word.highlightColor ?? "#EF4444"
            : isActive
              ? "#FFFFFF"
              : "#FFFF00";

          return (
            <span key={`${word.text}-${word.startFrame}`} style={{ color }}>
              {word.text.trim()}
              {index < activeGroup.words.length - 1 ? " " : ""}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
