import {
  AbsoluteFill,
  Img,
  interpolate,
  OffthreadVideo,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Gif } from "@remotion/gif";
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
  const introScale = 0.85 + enter * 0.15;
  const progress = interpolate(
    localFrame,
    [0, Math.max(1, broll.endFrame - broll.startFrame)],
    [0, 1],
    { extrapolateRight: "clamp" },
  );
  const kenBurnsScale = 1 + progress * 0.08;
  const translateX = progress * 15;
  const outroOpacity = interpolate(
    localFrame,
    [Math.max(0, broll.endFrame - broll.startFrame - 4), Math.max(1, broll.endFrame - broll.startFrame)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const scale = introScale * kenBurnsScale;

  const src = broll.url.startsWith("/") ? broll.url.slice(1) : broll.url;

  const mediaStyle = {
    width: "100%",
    maxWidth: "98%",
    maxHeight: "56%",
    objectFit: "contain" as const,
    borderRadius: 12,
  };

  const renderMedia = () => {
    switch (broll.mediaType) {
      case "video":
        return <OffthreadVideo src={staticFile(src)} muted style={mediaStyle} delayRenderTimeoutInMilliseconds={120000} delayRenderRetries={2} />;
      case "gif":
        return (
          <Gif
            src={staticFile(src)}
            width={Math.round(1080 * 0.94)}
            height={Math.round(1920 * 0.46)}
            fit="contain"
          />
        );
      default:
        return <Img src={staticFile(src)} delayRenderTimeoutInMilliseconds={120000} delayRenderRetries={2} style={mediaStyle} />;
    }
  };

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-start",
        alignItems: "center",
        paddingTop: 60,
      }}
    >
      <div
        style={{
          transform: `translateX(${translateX}px) scale(${scale})`,
          opacity: outroOpacity,
          borderRadius: 12,
          width: "98%",
          display: "flex",
          justifyContent: "center",
        }}
      >
        {renderMedia()}
      </div>
    </AbsoluteFill>
  );
};
