// remotion/CharacterLayer.tsx
import {
  AbsoluteFill,
  Img,
  interpolate,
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
export const CharacterLayer: React.FC<{
  speaker: string;
  companyAssetFolder: string;
}> = ({ speaker, companyAssetFolder }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const character = getCharacter(speaker);
  if (!character) {
    // Graceful fallback — shouldn't happen if the API validated the speaker.
    return null;
  }

  // Per-character scale: Peter needs to be much larger, Stewie slightly smaller.
  const characterScale = speaker === "peter" ? 1.2 : 0.8;
  const horizontalOffset = speaker === "peter" ? -160 : 160;

  // Spring in: translate from +200px (offscreen) to 0 over ~12 frames.
  const enter = spring({
    frame,
    fps,
    config: { damping: 12, stiffness: 180, mass: 0.6 },
  });
  const translateY = (1 - enter) * 200;
  const idleBob = Math.sin(frame * 0.22) * (speaker === "peter" ? 10 : 8);
  const secondaryBounce = Math.sin(frame * 0.45) * (speaker === "peter" ? 3 : 2);
  const idleScale = 1 + Math.sin(frame * 0.18) * 0.015;
  const fadeIn = interpolate(frame, [0, 4], [0, 1], {
    extrapolateRight: "clamp",
  });
  const imagePath =
    speaker === "peter"
      ? `assets/${companyAssetFolder}/peter.jpg`
      : `assets/${character.imageFile}`;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        paddingBottom: 80,
      }}
    >
      <Img
        src={staticFile(imagePath)}
        delayRenderTimeoutInMilliseconds={120000}
        delayRenderRetries={2}
        style={{
          maxHeight: speaker === "peter" ? "42%" : "65%",
          maxWidth: speaker === "peter" ? "42%" : "65%",
          objectFit: "contain",
          transform: `translateX(${horizontalOffset}px) translateY(${translateY + idleBob + secondaryBounce}px) scale(${characterScale * idleScale})`,
          opacity: fadeIn,
        }}
      />
    </AbsoluteFill>
  );
};
