import { AbsoluteFill, Audio, staticFile } from "remotion";
import type { FrameCaptionGroup } from "@/lib/types";

export const SfxLayer: React.FC<{ groups: FrameCaptionGroup[] }> = ({ groups }) => {
  const highlightedGroups = groups.filter((group) =>
    group.words.some((word) => word.highlighted),
  );

  return (
    <AbsoluteFill>
      {highlightedGroups.map((group) => (
        <Audio
          key={`sfx-${group.startFrame}`}
          src={staticFile("assets/sfx/pop.wav")}
          volume={0.2}
          startFrom={0}
          endAt={8}
        />
      ))}
    </AbsoluteFill>
  );
};
