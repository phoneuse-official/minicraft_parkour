// remotion/CharacterLayer.tsx
import {
  AbsoluteFill,
  Img,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { getCharacter } from "@/config/characters";

/**
 * Bottom-center character cutout. Springs in from below at segment start.
 * Reads the current frame *within the segment's <Sequence>*, so frame 0
 * here means "the first frame of this character's line".
 */
export const CharacterLayer: React.FC<{ speaker: string }> = ({ speaker }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const character = getCharacter(speaker);
  if (!character) {
    // Graceful fallback — shouldn't happen if the API validated the speaker.
    return null;
  }

  // Per-character scale: Peter needs to be much larger, Stewie slightly smaller.
  const characterScale = speaker === "peter" ? 2.5 : 0.8;

  // Spring in: translate from +200px (offscreen) to 0 over ~12 frames.
  const enter = spring({
    frame,
    fps,
    config: { damping: 12, stiffness: 180, mass: 0.6 },
  });
  const translateY = (1 - enter) * 200;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        paddingBottom: 80,
      }}
    >
      <Img
        src={staticFile(`assets/${character.imageFile}`)}
        delayRenderTimeoutInMilliseconds={120000}
        delayRenderRetries={2}
        style={{
          maxHeight: "65%",
          maxWidth: "65%",
          objectFit: "contain",
          transform: `translateY(${translateY}px) scale(${characterScale})`,
        }}
      />
    </AbsoluteFill>
  );
};
