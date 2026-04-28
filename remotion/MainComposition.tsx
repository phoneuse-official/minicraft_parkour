// remotion/MainComposition.tsx
import { AbsoluteFill, Sequence } from "remotion";
import type { MainCompositionInputProps } from "@/lib/types";
import { SEGMENT_OVERLAP_FRAMES } from "@/lib/audioTiming";
import { BackgroundLayer } from "./BackgroundLayer";
import { AudioLayer } from "./AudioLayer";
import { CharacterLayer } from "./CharacterLayer";
import { BRollLayer } from "./BRollLayer";
import { CaptionLayer } from "./CaptionLayer";
import { SfxLayer } from "./SfxLayer";

export const MainComposition: React.FC<MainCompositionInputProps> = ({
  background,
  companyAssetFolder,
  segments,
}) => {
  const placedSegments = segments.map((seg, index) => ({
    ...seg,
    from: segments
      .slice(0, index)
      .reduce(
        (sum, current) => sum + current.durationInFrames - SEGMENT_OVERLAP_FRAMES,
        0,
      ),
  }));

  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {/* Full-composition background (plays once across the whole video). */}
      <BackgroundLayer background={background ?? null} />

      {/* Per-segment layers wrapped in <Sequence>. */}
      {placedSegments.map((seg, i) => (
        <Sequence
          key={i}
          from={seg.from}
          durationInFrames={seg.durationInFrames}
          name={`seg-${i}-${seg.speaker}`}
        >
          <AudioLayer
            audioUrl={seg.audioUrl}
            durationInFrames={seg.durationInFrames}
          />
          <SfxLayer groups={seg.captionGroups} />
          {seg.broll && <BRollLayer broll={seg.broll} />}
          <CharacterLayer
            speaker={seg.speaker}
            companyAssetFolder={companyAssetFolder}
          />
          <CaptionLayer groups={seg.captionGroups} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
