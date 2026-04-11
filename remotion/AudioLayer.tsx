// remotion/AudioLayer.tsx
import { Audio, staticFile } from "remotion";

/**
 * Plays one segment's generated voice audio. Rendered inside a per-segment
 * <Sequence>, which time-aligns it to the segment's start frame automatically.
 */
export const AudioLayer: React.FC<{ audioUrl: string }> = ({ audioUrl }) => {
  // audioUrl starts with "/generated/..." — staticFile expects the path
  // relative to `public/`, so strip the leading slash.
  const src = audioUrl.startsWith("/") ? audioUrl.slice(1) : audioUrl;
  return <Audio src={staticFile(src)} />;
};
