import {
  AbsoluteFill,
  Img,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { FrameBroll } from "@/lib/types";

/**
 * Top-half B-roll image popup. It only renders during the configured
 * sub-window inside the current segment.
 */
export const BRollLayer: React.FC<{ broll: FrameBroll }> = ({ broll }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (frame < broll.startFrame || frame >= broll.endFrame) {
    return null;
  }

  const localFrame = frame - broll.startFrame;
  const enter = spring({
    frame: localFrame,
    fps,
    config: { damping: 10, stiffness: 200, mass: 0.5 },
  });
  const scale = 0.85 + enter * 0.15;

  const src = broll.url.startsWith("/") ? broll.url.slice(1) : broll.url;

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
        delayRenderTimeoutInMilliseconds={120000}
        delayRenderRetries={2}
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
