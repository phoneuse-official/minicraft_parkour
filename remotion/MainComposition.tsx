// remotion/MainComposition.tsx
import { AbsoluteFill, Sequence } from "remotion";
import type { MainCompositionInputProps } from "@/lib/types";
import { BackgroundLayer } from "./BackgroundLayer";
import { AudioLayer } from "./AudioLayer";
import { CharacterLayer } from "./CharacterLayer";
import { BRollLayer } from "./BRollLayer";
import { CaptionLayer } from "./CaptionLayer";

export const MainComposition: React.FC<MainCompositionInputProps> = ({
  segments,
}) => {
  // Compute cumulative frame offsets so each segment's <Sequence> starts
  // exactly when the previous one ends.
  let cursor = 0;
  const placedSegments = segments.map((seg) => {
    const from = cursor;
    cursor += seg.durationInFrames;
    return { ...seg, from };
  });

  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {/* Full-composition background (plays once across the whole video). */}
      <BackgroundLayer />

      {/* Per-segment layers wrapped in <Sequence>. */}
      {placedSegments.map((seg, i) => (
        <Sequence
          key={i}
          from={seg.from}
          durationInFrames={seg.durationInFrames}
          name={`seg-${i}-${seg.speaker}`}
        >
          <AudioLayer audioUrl={seg.audioUrl} />
          {seg.broll && <BRollLayer brollUrl={seg.broll} />}
          <CharacterLayer speaker={seg.speaker} />
          <CaptionLayer words={seg.words} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
