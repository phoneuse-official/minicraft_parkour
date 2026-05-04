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
  layout: {
    fontSize: number;
    lines: string[];
    tooDense?: boolean;
    yPercent?: number;
  };
};

function wordsByRows(group: FrameCaptionGroup): FrameWord[][] {
  if (!group.layout?.lines?.length) {
    return [group.words];
  }

  const rows: FrameWord[][] = [];
  let cursor = 0;
  for (const line of group.layout.lines.slice(0, 2)) {
    const lineTokens = line.split(/\s+/).filter(Boolean);
    const row = group.words.slice(cursor, cursor + lineTokens.length);
    if (row.length > 0) {
      rows.push(row);
      cursor += row.length;
    }
  }

  if (cursor < group.words.length) {
    if (rows.length === 0) {
      rows.push(group.words.slice(cursor));
    } else {
      rows[rows.length - 1].push(...group.words.slice(cursor));
    }
  }

  return rows.slice(0, 2);
}

/**
 * Multi-word grouped captions in a TikTok/Reels-safe position.
 * Shows 2-4 word groups, with the currently active word highlighted inside
 * the group for a karaoke-style effect.
 */
export const CaptionLayer: React.FC<{ groups: FrameCaptionGroup[] }> = ({ groups }) => {
  const frame = useCurrentFrame();

  const activeGroup = groups.find(
    (group) => frame >= group.startFrame && frame < group.endFrame,
  ) ?? [...groups]
    .reverse()
    .find((group) => frame >= group.endFrame && frame - group.endFrame <= 18);
  if (!activeGroup) return null;

  const activeWordIndex = activeGroup.words.findIndex(
    (word) => frame >= word.startFrame && frame < word.endFrame,
  );
  const activeWord = activeGroup.words[activeWordIndex] ?? activeGroup.words[0];

  const localFrame = frame - activeWord.startFrame;
  const activeScale = activeWord.highlighted
    ? interpolate(localFrame, [0, 3, 6], [1.0, 1.22, 1.05], {
        extrapolateRight: "clamp",
      })
    : interpolate(localFrame, [0, 2, 4], [1.0, 1.1, 1.0], {
        extrapolateRight: "clamp",
      });

  // Highlighted: multi-color emphasis with the same thick black stroke.
  // Normal: bright yellow with the same stroke.
  const fontSize = activeGroup.layout?.fontSize ?? 96;
  const rows = wordsByRows(activeGroup);

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-start",
        alignItems: "center",
        paddingTop: `${activeGroup.layout?.yPercent ?? 52}%`,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          fontFamily: '"Impact", "Arial Black", "Helvetica Neue", sans-serif',
          fontSize,
          fontWeight: 900,
          color: "#FFFF00",
          WebkitTextStroke: `${Math.max(6, Math.round(fontSize * 0.08))}px black`,
          textShadow:
            "0 6px 12px rgba(0,0,0,0.65)",
          textTransform: "uppercase",
          letterSpacing: 0,
          padding: "0 44px",
          textAlign: "center",
          width: "100%",
          maxWidth: 1000,
          minHeight: 250,
          maxHeight: 340,
          lineHeight: 1.02,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignContent: "center",
          rowGap: Math.max(2, fontSize * 0.02),
          overflow: "hidden",
        }}
      >
        {rows.map((row, rowIndex) => (
          <div
            key={`row-${rowIndex}-${activeGroup.startFrame}`}
            style={{
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              columnGap: Math.max(14, fontSize * 0.14),
              minWidth: 0,
              width: "100%",
              overflow: "hidden",
            }}
          >
            {row.map((word) => {
              const index = activeGroup.words.indexOf(word);
              const isActive = index === activeWordIndex;
              const color = word.highlighted
                ? word.highlightColor ?? "#EF4444"
                : isActive
                  ? "#FFFFFF"
                  : "#FFFF00";

              return (
                <span
                  key={`${word.text}-${word.startFrame}`}
                  style={{
                    color,
                    display: "inline-block",
                    transform: isActive ? `scale(${activeScale})` : undefined,
                    transformOrigin: "center",
                    transition: "color 80ms linear",
                    whiteSpace: "nowrap",
                    maxWidth: "100%",
                  }}
                >
                  {word.text.trim()}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};
