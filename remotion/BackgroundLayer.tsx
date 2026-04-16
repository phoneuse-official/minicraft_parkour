// remotion/BackgroundLayer.tsx
import { AbsoluteFill, Video, staticFile, useCurrentFrame } from "remotion";

/**
 * Looping Minecraft parkour background. Plays muted and covers the full frame.
 * Rendered once at the composition root (not per-segment) so it plays
 * continuously across every segment.
 *
 * We use <Video loop /> rather than <OffthreadVideo>. OffthreadVideo is faster
 * for rendering long videos but it does NOT natively restart a clip that ends
 * before the composition does — a 30-second parkour clip behind a 90-second
 * script would freeze on its last frame for the remaining 60 seconds. <Video>
 * loads the whole clip into an HTMLVideoElement, which means the native `loop`
 * attribute does the right thing automatically. For a 16 MB background clip
 * this tradeoff is fine; dev preview and final render both loop correctly.
 */
export const BackgroundLayer: React.FC = () => {
  const frame = useCurrentFrame();
  const scale = 1.05 + frame * 0.00003;

  return (
    <AbsoluteFill>
      <Video
        src={staticFile("assets/background.mp4")}
        muted
        loop
        delayRenderTimeoutInMilliseconds={120000}
        delayRenderRetries={2}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          filter: "blur(2px) brightness(0.8)",
          transform: `scale(${scale})`,
        }}
      />
    </AbsoluteFill>
  );
};
