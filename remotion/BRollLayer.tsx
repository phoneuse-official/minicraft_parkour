// remotion/BRollLayer.tsx
import {
  AbsoluteFill,
  Img,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

/**
 * Top-half B-roll image popup. Springs to full scale over the first ~10 frames.
 */
export const BRollLayer: React.FC<{ brollUrl: string }> = ({ brollUrl }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 10, stiffness: 200, mass: 0.5 },
  });
  const scale = 0.85 + enter * 0.15; // 0.85 → 1.0 (smaller pop now that image is bigger)

  // brollUrl starts with "/assets/...". Strip leading slash for staticFile().
  const src = brollUrl.startsWith("/") ? brollUrl.slice(1) : brollUrl;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-start",
        alignItems: "center",
        paddingTop: 110,
      }}
    >
      <Img
        src={staticFile(src)}
        style={{
          maxWidth: "94%",
          maxHeight: "46%",
          objectFit: "contain",
          borderRadius: 20,
          boxShadow: "0 14px 50px rgba(0,0,0,0.7)",
          transform: `scale(${scale})`,
        }}
      />
    </AbsoluteFill>
  );
};
