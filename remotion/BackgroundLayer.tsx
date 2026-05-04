import {
  AbsoluteFill,
  OffthreadVideo,
  Video,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { getBackgroundPublicUrl } from "@/config/backgroundVideos";
import type { SelectedBackgroundVideo } from "@/lib/types";

/**
 * Full-composition background. New generated props use an OffthreadVideo slice
 * from the remote Supabase bucket; legacy props fall back to the old looping
 * background.mp4 behavior bundled in /public.
 */
export const BackgroundLayer: React.FC<{
  background: SelectedBackgroundVideo | null;
}> = ({ background }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const scale = 1.05 + frame * 0.00003;
  const mediaStyle = {
    width: "100%",
    height: "100%",
    objectFit: "cover" as const,
    filter: "blur(2px) brightness(0.8)",
    transform: `scale(${scale})`,
  };

  const fallback = (
    <AbsoluteFill>
      <Video
        src={staticFile("assets/background.mp4")}
        muted
        loop
        delayRenderTimeoutInMilliseconds={180000}
        delayRenderRetries={2}
        style={mediaStyle}
      />
    </AbsoluteFill>
  );

  if (!background) {
    return fallback;
  }

  const remoteSrc = background.path.startsWith("/generated/")
    ? staticFile(background.path.replace(/^\/+/, ""))
    : getBackgroundPublicUrl(background.path);

  if (!remoteSrc) {
    return fallback;
  }

  return (
    <AbsoluteFill>
      <OffthreadVideo
        src={remoteSrc}
        startFrom={Math.round(background.startSec * fps)}
        muted
        delayRenderTimeoutInMilliseconds={180000}
        delayRenderRetries={2}
        style={mediaStyle}
      />
    </AbsoluteFill>
  );
};
