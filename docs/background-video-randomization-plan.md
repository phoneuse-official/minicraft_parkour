# Background Video Randomization Plan

## Goal

Store long background videos in Supabase Storage, randomly choose one compatible background during each full generation, and render only the slice needed for the final short-form video.

Example:

- Supabase object: `background-001.mp4`, 5-30 minutes long.
- Generated script video: 40-50 seconds long.
- App randomly chooses one background object and one `startSec`.
- Preview, segment edits, and final render keep using that same selected object and timestamp.

## Architecture Decision

Use Supabase Storage as the source of truth for the large background library. Do not commit background video files to Git or Git LFS.

Persist only the Supabase object key in props:

```ts
export type SelectedBackgroundVideo = {
  id: string;
  path: string;
  startSec: number;
};
```

`path` is the object key inside the bucket, for example `background-001.mp4` or `parkour/background-001.mp4`.

Do not persist full Supabase URLs in generated props. Resolve the URL at preview/render time with `getBackgroundPublicUrl(path)`. This keeps old props valid if the Supabase project URL or bucket routing changes later.

Keep `public/assets/background.mp4` as the bundled fallback for:

- old props without a `background` field
- missing Supabase configuration in development
- no eligible background in the manifest
- intentional local fallback testing

## Implementation Status

This is not greenfield work. The current branch has the application code in place; the remaining items are operational setup and repository cleanup.

| Area | Status | Notes |
| --- | --- | --- |
| `lib/types.ts` background props | Done | `SelectedBackgroundVideo` uses `{ id, path, startSec }`; both API and Remotion props allow `background: null`; shared runtime validation is available for persisted props. |
| `lib/compositionTiming.ts` | Done | Shared overlap-aware frame duration helper exists. |
| `lib/toFrameSegments.ts` | Done | Passes `background` through to frame props. |
| `remotion/Root.tsx` | Done | Default props include `background: null`; metadata uses shared duration helper. |
| `remotion/MainComposition.tsx` | Done | Passes `background` into `BackgroundLayer`. |
| `remotion/BackgroundLayer.tsx` | Done | Uses remote path resolution, `OffthreadVideo`, fallback `Video loop`, and preserves slow zoom. |
| `config/backgroundVideos.ts` | Done | Path-only type, manual override merge, bucket helper, and segment-safe URL encoding are in place. |
| `config/backgroundVideos.generated.ts` | Done | Generated manifest exports `GeneratedBackgroundVideo[]` with no fake tags. |
| `scripts/probe-backgrounds.mjs` | Done | Supports `BACKGROUND_SOURCE_DIR`, quality warnings, faststart checks, stable ids, and generated-only manifest output. |
| `lib/backgroundSelection.ts` | Done | Uses overlap-aware math, soft-fails to fallback, warns invalid ranges / empty company arrays, and logs selected picks. |
| `app/api/generate/route.ts` | Done | Calls selection, persists background, and avoids the old duplicate `toFrameSegments` conversion. |
| `app/api/generate/segment/route.ts` | Done | Reads and preserves existing `background` during segment regeneration. |
| `app/api/render/route.ts` | Done | Uses remote backgrounds instead of bundle-syncing the background folder, sanitizes malformed background props to `null`, and passes `NEXT_PUBLIC_SUPABASE_URL` through Remotion `envVariables` for preview/render alignment. |
| Repository cleanup | Pending | Remove abandoned LFS tracking and keep `public/assets/backgrounds/` ignored/local only. |
| Supabase bucket upload/CORS | Manual setup | Requires public bucket upload, CORS config, and range-request smoke checks. |

## Storage Model

Use this public Supabase bucket for v1:

```text
Parkour_background_videos
```

Recommended object names:

```text
background-001.mp4
background-002.mp4
background-003.mp4
```

The repo should contain only:

- manifest metadata
- selection logic
- Remotion wiring
- helper scripts
- the legacy fallback clip at `public/assets/background.mp4`

The repo should not contain:

- `public/assets/backgrounds/*.mp4`
- generated renders
- local upload staging files
- Git LFS pointers for the background library

## Required Environment

For the first implementation, use a public bucket and the public project URL:

```text
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
```

The public URL for an object is:

```text
${NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/Parkour_background_videos/background-001.mp4
```

Build object URLs by encoding each path segment separately so folder separators stay as `/`:

```ts
export function getBackgroundPublicUrl(path: string): string | null {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  if (!projectUrl) {
    return null;
  }

  const encodedPath = path
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");

  return `${projectUrl}/storage/v1/object/public/${BACKGROUND_BUCKET}/${encodedPath}`;
}
```

## CORS

Configure Supabase Storage CORS so browser preview can load remote videos.

Supabase path:

```text
Supabase -> Storage -> bucket settings -> CORS configuration
```

Suggested development and production config:

```json
[
  {
    "AllowedOrigins": ["http://localhost:3000", "https://your-prod-domain.com"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 3600
  }
]
```

Symptom of missing CORS: the Remotion Player preview shows a black background or console CORS errors, while server-side render may still work.

## Curation Criteria

Start with 10-20 strong clips instead of uploading every usable source. Quality and variety matter more than count.

Use this checklist:

- Single continuous scene with no hard jump cuts that interrupt visual flow.
- 5-30 minutes long so random offsets have room.
- Constant frame rate. Variable frame rate can cause seek and timing problems.
- At least 1080p source resolution for the 1080x1920 canvas.
- H.264 video codec for the most predictable Remotion/ffmpeg seeking.
- No visible watermarks, large text overlays, logos, or end cards.
- No foreground talent or distracting subject that competes with captions and B-roll.
- Visually compatible with the target company. Use `companies` in the manifest for brand-specific pools.

## Mandatory Faststart Requirement

Every remote MP4 should be remuxed with `+faststart` before upload.

This is the highest-risk storage setup step. If faststart is missing, a short render can pull a multi-GB object instead of the small slice it needs.

`<OffthreadVideo startFrom={...}>` asks ffmpeg to seek into the remote URL through HTTP range requests. ffmpeg needs the MP4 `moov` atom before it can seek efficiently. If `moov` is at the end of a large file, ffmpeg may need to download the whole object before rendering a short slice.

Remux without re-encoding:

```bash
mkdir -p ~/bg-faststart
for f in public/assets/backgrounds/*.mp4; do
  ffmpeg -i "$f" -c copy -movflags +faststart \
    "$HOME/bg-faststart/$(basename "$f")" -y
done
```

Verify a sample by checking that `moov` appears before `mdat`:

```bash
grep -aob "moov" ~/bg-faststart/background-001.mp4 | head -1
grep -aob "mdat" ~/bg-faststart/background-001.mp4 | head -1
```

After upload, verify range support:

```bash
curl -I -H "Range: bytes=0-1023" \
  "https://YOUR_PROJECT.supabase.co/storage/v1/object/public/Parkour_background_videos/background-001.mp4"
```

Expected response: `206 Partial Content` with a `Content-Range` header.

## Manifest

Generation should choose from a checked-in manifest instead of listing Supabase Storage at runtime.

Files:

```text
config/backgroundVideos.ts
config/backgroundVideos.generated.ts
config/backgroundVideos.manual.ts
```

Shape:

```ts
import type { CompanyId } from "@/config/brand";

// Generated by scripts/probe-backgrounds.mjs.
export type GeneratedBackgroundVideo = {
  id: string;
  path: string;
  durationSec: number;
};

// Hand-edited overrides keyed by stable id.
export type BackgroundVideoOverride = {
  usableStartSec?: number;
  usableEndSec?: number;
  companies?: CompanyId[];
  tags?: string[];
};

// Merged shape used everywhere downstream.
export type BackgroundVideo = GeneratedBackgroundVideo & BackgroundVideoOverride;

export const BACKGROUND_BUCKET = "Parkour_background_videos";
```

The generated file should export only probe-owned metadata:

```ts
import type { GeneratedBackgroundVideo } from "@/config/backgroundVideos";

export const GENERATED_BACKGROUND_VIDEOS: GeneratedBackgroundVideo[] = [
  {
    id: "background-001",
    path: "background-001.mp4",
    durationSec: 1851.609,
  },
];
```

Do not emit fake tags like `tags: ["background"]`. Every generated entry is already a background. Keep `tags?: string[]` optional for future manual annotations such as `parkour`, `subway`, or `low-motion`.

Use:

- `usableStartSec` / `usableEndSec` to skip intros, logos, dead air, or end cards.
- `companies` to avoid cross-brand mismatches, for example Minecraft/Subway footage for `interviewcoder` but not `cluely`.

`companies: undefined` means universal and eligible for every company. `companies: []` means excluded from every company; avoid committing that state.

## Manual Metadata

Do not hand-edit `config/backgroundVideos.generated.ts`. It is machine-owned and can be overwritten by `npm run probe:backgrounds`.

Use a split manifest:

- `config/backgroundVideos.generated.ts`: probe output only, containing `id`, `path`, and `durationSec`.
- `config/backgroundVideos.manual.ts`: hand-curated overrides keyed by stable `id`.
- `config/backgroundVideos.ts`: merges generated metadata with manual overrides and exports `BACKGROUND_VIDEOS`.

Example manual file:

```ts
import type { BackgroundVideoOverride } from "@/config/backgroundVideos";

export const BACKGROUND_VIDEO_OVERRIDES: Record<string, BackgroundVideoOverride> = {
  "background-042": {
    usableStartSec: 8,
    usableEndSec: 302,
    companies: ["interviewcoder"],
    tags: ["parkour"],
  },
};
```

Example merge:

```ts
export const BACKGROUND_VIDEOS: BackgroundVideo[] =
  GENERATED_BACKGROUND_VIDEOS.map((background) => ({
    ...background,
    ...BACKGROUND_VIDEO_OVERRIDES[background.id],
  }));
```

The probe script should derive stable ids from the file basename when possible. For `background-042.mp4`, the id should be `background-042`, not "the 42nd file in sort order". This prevents manual overrides from drifting when files are added or removed.

```js
const id = path.basename(file, path.extname(file)); // "background-042.mp4" -> "background-042"
```

## Probe Script

Use `scripts/probe-backgrounds.mjs` to generate `config/backgroundVideos.generated.ts` from a local mirror or staging folder.

Script responsibilities:

1. Read local videos from `public/assets/backgrounds/` or a configured source folder such as `BACKGROUND_SOURCE_DIR=~/bg-faststart`.
2. Run `ffprobe` for duration, codec, frame rate, and resolution.
3. Check faststart status.
4. Warn about quality issues.
5. Write `config/backgroundVideos.generated.ts` with `id`, `path`, and `durationSec`.

The script should keep this behavior as generated-only output. Manual curation belongs in `config/backgroundVideos.manual.ts`.

Quality checks:

- `WARN` when codec is not H.264.
- `WARN` when `r_frame_rate` and `avg_frame_rate` indicate likely variable frame rate.
- `WARN` when resolution is below 1080p.
- `ERROR` when faststart is absent.
- `WARN` when `usableStartSec >= usableEndSec` if manual metadata is merged later.

Faststart detection should be the programmatic equivalent of the manual `moov` before `mdat` check. Read the start of the file instead of the whole multi-GB object:

```js
import { closeSync, openSync, readSync } from "node:fs";

function hasFaststart(filePath) {
  const fd = openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(4 * 1024 * 1024);
    const bytesRead = readSync(fd, buf, 0, buf.length, 0);
    const head = buf.subarray(0, bytesRead);
    // Heuristic: literal 4-byte box-name search is sufficient for early-bytes detection.
    const moov = head.indexOf("moov");
    const mdat = head.indexOf("mdat");
    return moov >= 0 && mdat >= 0 && moov < mdat;
  } finally {
    closeSync(fd);
  }
}
```

If the probe cannot find both boxes in the sampled head, treat the file as missing faststart and report it as an error.

Desired summary output:

```text
[OK] background-001.mp4 1851.6s h264 1080x1920 faststart
[WARN] background-042.mp4 312.0s hevc 720x1280 faststart codec=hevc resolution<1080p
[ERROR] background-077.mp4 900.2s h264 1080x1920 missing-faststart
```

The local source folder is only an upload/probe workspace. It should be ignored by Git.

## Upload Flow

Recommended initial workflow:

1. Curate 10-20 strong clips using the curation checklist.
2. Rename files to ASCII slugs like `background-001.mp4`.
3. Remux with `+faststart`.
4. Probe locally:

   ```bash
   npm run probe:backgrounds
   ```

5. Upload remuxed files with rclone:

   ```bash
   set -a && source .env.local && set +a
   RCLONE_S3_PROVIDER=Other \
   RCLONE_S3_ACCESS_KEY_ID="$ACCESS_KEY_ID" \
   RCLONE_S3_SECRET_ACCESS_KEY="$SECRET_ACCESS_KEY" \
   RCLONE_S3_ENDPOINT="$S3_ENDPOINT" \
   RCLONE_S3_REGION="$S3_REGION" \
   RCLONE_S3_FORCE_PATH_STYLE=true \
   rclone copy ~/bg-faststart :s3:Parkour_background_videos \
     --transfers 8 --s3-chunk-size 32M \
     --stats 60s --stats-one-line \
     --log-file /tmp/rclone-bg-upload.log
   ```

6. Smoke-test one public URL in a browser.
7. Confirm CORS from the running app.
8. Commit only code, docs, and manifest changes.

After a failed or cancelled multipart upload, expect temporary orphan multipart artifacts in S3-compatible storage. They normally expire by storage lifecycle policy, but they can also be aborted manually through the S3 API if they appear to be consuming storage.

Required `.env.local` entries for upload tooling:

```text
ACCESS_KEY_ID=
SECRET_ACCESS_KEY=
S3_ENDPOINT=
S3_REGION=
```

Add this ignore rule:

```text
public/assets/backgrounds/
```

## Incremental Maintenance

Adding one new background after initial setup:

1. Drop the source file into the local staging folder.
2. Rename it to the next ASCII object key.
3. Remux:

   ```bash
   ffmpeg -i in.mp4 -c copy -movflags +faststart out.mp4
   ```

4. Upload:

   ```bash
   rclone copy out.mp4 :s3:Parkour_background_videos/
   ```

5. Re-probe:

   ```bash
   npm run probe:backgrounds
   ```

6. Commit the manifest change.

No Remotion bundle restart is needed because backgrounds are remote Supabase objects, not files copied into the bundle.

## Random Selection Logic

Randomness should happen once during `/api/generate`, not inside Remotion.

After `/api/generate` has created audio and knows each segment duration:

1. Compute final composition duration with the same overlap-aware math as Remotion.
2. Filter manifest entries by `companyId`.
3. Warn and skip entries with invalid usable ranges.
4. Filter out entries that cannot cover `compositionDurationSec + safetyMarginSec`.
5. Return `null` if no eligible entry exists.
6. Randomly choose one eligible background.
7. Randomly choose `startSec`.
8. Persist `{ id, path, startSec }` in `GenerateResponse` and generated frame props.

Use `safetyMarginSec = 1` to absorb floating-point rounding when converting seconds to frames:

```ts
const BACKGROUND_SAFETY_MARGIN_SEC = 1;
```

Do not throw when no background is eligible. At that point generation has already spent time and API money on TTS and B-roll planning.

Expected fallback:

```ts
if (eligibleBackgrounds.length === 0) {
  console.warn(
    `No background eligible for ${companyId} at ${requiredSec.toFixed(1)}s; falling back.`,
  );
  return null;
}
```

Log successful picks:

```text
Background pick: background-001 startSec=823.4 eligible=12/20 company=interviewcoder
```

Selection is uniform across eligible backgrounds. Duplicate picks across multiple variants in the same batch are allowed for v1. If duplicates become a product issue, add `excludeIds: string[]` to the selector and pass already-selected ids during batch generation.

## Duration Math

Use one shared helper for composition duration:

```ts
import { SEGMENT_OVERLAP_FRAMES } from "@/lib/audioTiming";

export function getCompositionDurationFrames(
  segments: Array<{ durationInFrames: number }>,
): number {
  return segments.reduce((sum, segment, index) => {
    return sum + segment.durationInFrames - (index > 0 ? SEGMENT_OVERLAP_FRAMES : 0);
  }, 0);
}
```

Use this helper from:

- background selection
- `remotion/Root.tsx` `calculateMetadata`
- browser preview duration calculations

Avoid calling `toFrameSegments` twice just to compute background duration. Prefer computing the total from the rendered segment durations, or convert once and reuse the result for persisted props.

## Props Model

Extend both API response and Remotion input props:

```ts
export type SelectedBackgroundVideo = {
  id: string;
  path: string;
  startSec: number;
};

export type GenerateResponse = {
  fps: 30;
  companyId: CompanyId;
  companyAssetFolder: string;
  background: SelectedBackgroundVideo | null;
  segments: RenderedSegment[];
};

export type MainCompositionInputProps = {
  fps: 30;
  companyId: CompanyId;
  companyAssetFolder: string;
  background: SelectedBackgroundVideo | null;
  segments: FrameSegment[];
};
```

Write the selected background into:

```text
GENERATED_DIR/{companyId}-{variantId}.json
```

This makes preview, segment regeneration, and final render use the same selected background.

## Remotion Rendering

`BackgroundLayer` should accept `background: SelectedBackgroundVideo | null`.

Resolve the remote URL from `background.path`:

```tsx
if (!background) {
  return fallback;
}

const remoteSrc = getBackgroundPublicUrl(background.path);
if (!remoteSrc) {
  return fallback;
}

const startFrom = Math.round(background.startSec * fps);
```

Use the remote URL when available:

```tsx
<OffthreadVideo
  src={remoteSrc}
  startFrom={startFrom}
  muted
  delayRenderTimeoutInMilliseconds={120000}
  delayRenderRetries={2}
  style={mediaStyle}
/>
```

When `background` is `null` or the URL cannot be resolved, preserve current fallback behavior:

```tsx
<Video
  src={staticFile("assets/background.mp4")}
  muted
  loop
  delayRenderTimeoutInMilliseconds={120000}
  delayRenderRetries={2}
  style={mediaStyle}
/>
```

Keep the existing slow zoom unless product/design explicitly removes it:

```ts
const scale = 1.05 + frame * 0.00003;
```

Store `startSec`, not `startFrame`, in props. Convert seconds to composition frames inside the layer with `useVideoConfig().fps`.

## Segment Regeneration

Segment regeneration must preserve the selected background.

`app/api/generate/segment/route.ts` currently rebuilds full props even though the route name implies one segment. It must:

1. Read existing props from `getGeneratedPropsPath(company.id, variantId)`.
2. Extract and validate existing `background`.
3. Rebuild segment data.
4. Write new props with the same `background`.

A copy edit should not change the base background. Only full `/api/generate` runs should randomize a new background unless the client explicitly sends a validated background override.

## Render Route

When backgrounds are remote Supabase URLs, `/api/render` does not need to copy `public/assets/backgrounds` into the cached Remotion bundle.

It should still copy `GENERATED_DIR` for:

- audio
- generated B-roll
- props JSON
- rendered output bookkeeping

Remote background failures should surface as render errors when a selected background points to a bad object. If `background` is `null`, the local fallback is used.

Because `BackgroundLayer` resolves Supabase URLs inside the Remotion browser context, `/api/render` must pass `NEXT_PUBLIC_SUPABASE_URL` through Remotion `envVariables` for both `selectComposition` and `renderMedia`. Without this, preview can show the Supabase clip while the rendered MP4 silently falls back to `assets/background.mp4`.

```ts
const remotionEnvVariables = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
};

const composition = await selectComposition({
  serveUrl: g.__remotionBundleUrl,
  id: COMPOSITION_ID,
  inputProps,
  envVariables: remotionEnvVariables,
});

await renderMedia({
  composition,
  serveUrl: g.__remotionBundleUrl,
  inputProps,
  envVariables: remotionEnvVariables,
  // other render options...
});
```

## Missing Object Recovery

If a manifest entry points to a deleted or renamed Supabase object, preview may show a failed video request and render may abort.

Manual recovery:

1. Re-upload the missing object with the same `path`, or remove the entry from the manifest.
2. Re-run:

   ```bash
   npm run probe:backgrounds
   ```

3. Commit the corrected manifest.
4. Regenerate affected variants if their props already selected the deleted object.

Future improvement: make the probe script optionally list the Supabase bucket through the S3 API and reconcile local manifest entries against remote objects.

## Bandwidth And Cost

Supabase Pro includes 250 GB monthly egress. With faststart and range requests working correctly, a render should pull only the needed slice plus seek overhead. A rough planning estimate is about 30 MB per render for a short background slice, which is around 8,000 renders per month before hitting 250 GB.

This is a worst-case estimate. Supabase public Storage is served through Cloudflare's CDN, so frequently selected hot files can be cached at the edge. Higher cache hit rates reduce origin egress and improve render startup time.

If range requests are broken and renders pull entire multi-GB sources, cost and render time will spike immediately. Treat `206 Partial Content` verification as mandatory.

## Private Bucket Future

This plan assumes a public bucket. If the bucket becomes private later:

- Do not persist signed URLs in generated props because they expire.
- Keep `path` in props.
- Resolve a fresh signed URL for preview/render whenever the selected background is used.
- Expect extra work in client preview because the browser also needs a valid signed URL.
- Replace the current public-URL helper with server-side signed URL generation using `@supabase/supabase-js` or equivalent S3 signing.
- Update `BackgroundLayer` wiring so it receives a signed URL or a preview/render-safe resolved source instead of composing a public URL directly.
- Old props remain usable because they store the object key, not a stale public URL.

## Cleanup Guidance

Before pushing, verify that the background library is not tracked by Git or Git LFS.

Rules:

- Keep `public/assets/backgrounds/` ignored if it remains a local staging folder.
- Remove `.gitattributes` rules that only exist for the abandoned background-video LFS approach.
- Do not run history-rewrite commands casually.
- Do not rewrite already-pushed history without coordination.
- If videos were only staged, unstage them.
- If videos are in an unpushed local commit, decide deliberately whether to rewrite that local commit.
- If videos were pushed, use a proper migration runbook instead of ad hoc cleanup.

Sanity checks:

```bash
git status --short
git lfs ls-files
git diff --cached --name-only
```

Expected result:

- No `public/assets/backgrounds/*.mp4` files staged.
- No background library videos listed by Git LFS.
- Only code, docs, scripts, and manifest metadata staged.

## Code Change Plan

Some steps below are new implementation work, and some are verification of wiring that already exists in the current branch. The status table above is the source of truth for what is already done.

### 1. Implement Manifest And Probe Script

Files:

- `config/backgroundVideos.ts`
- `config/backgroundVideos.generated.ts`
- `config/backgroundVideos.manual.ts`
- `scripts/probe-backgrounds.mjs`
- `lib/types.ts`

Changes:

- Keep `BackgroundVideo.path` as the Supabase object key.
- Keep `SelectedBackgroundVideo` as `{ id, path, startSec }`.
- Generate manifest entries with stable ids derived from filenames when possible.
- Generate manifest entries without fake tags.
- Move hand-curated `usableStartSec`, `usableEndSec`, `companies`, and `tags` into `config/backgroundVideos.manual.ts`.
- Merge generated metadata and manual overrides in `config/backgroundVideos.ts`.
- Add probe warnings for codec, VFR, low resolution, invalid ranges, and missing faststart.
- Support `BACKGROUND_SOURCE_DIR` for probing a remuxed folder such as `~/bg-faststart`.

Verification:

```bash
npm run probe:backgrounds
rg -n "objectName|background\\.url" \
  config/backgroundVideos.ts \
  config/backgroundVideos.generated.ts \
  config/backgroundVideos.manual.ts \
  lib/types.ts \
  lib/backgroundSelection.ts \
  remotion/BackgroundLayer.tsx \
  app/api/generate
```

Expected result: no required `objectName` or persisted background `url` fields.

### 2. Implement URL Resolution

Files:

- `config/backgroundVideos.ts`
- `remotion/BackgroundLayer.tsx`

Changes:

- Resolve public Supabase URLs from `path`.
- Encode each path segment safely.
- Return `null` when `NEXT_PUBLIC_SUPABASE_URL` is absent.
- Use local fallback when URL resolution returns `null`.

Verification:

```bash
npx tsc --noEmit
```

### 3. Fix Selection Logic

Files:

- `lib/backgroundSelection.ts`
- `lib/compositionTiming.ts`
- `app/api/generate/route.ts`

Changes:

- Use overlap-aware duration math.
- Do not throw when no background is eligible; warn and return `null`.
- Warn and skip invalid usable ranges.
- Log selected background id, `startSec`, and eligible count.
- Preserve company filtering.
- Avoid duplicate `toFrameSegments` work where practical.

Verification:

```bash
npx tsc --noEmit
npm run lint
```

### 4. Verify API Response And Props

Files:

- `lib/types.ts`
- `lib/toFrameSegments.ts`
- `app/api/generate/route.ts`
- `remotion/Root.tsx`

Changes:

- Add nullable `background` to both `GenerateResponse` and `MainCompositionInputProps`.
- Ensure `Root.tsx` `DEFAULT_PROPS` includes `background: null`.
- Ensure old props without `background` still render.

Verification:

```bash
npx tsc --noEmit
```

### 5. Verify Segment Regeneration

Files:

- `app/api/generate/segment/route.ts`

Changes:

- Read existing generated props before rewriting.
- Validate and preserve existing `background`.
- Do not re-randomize during segment edits.

Manual verification:

- Generate a preview.
- Edit one segment.
- Confirm generated props preserve the same `background.id`, `background.path`, and `background.startSec`.

### 6. Verify Render Route

Files:

- `app/api/render/route.ts`

Changes:

- Do not sync `public/assets/backgrounds` into the cached Remotion bundle.
- Keep `GENERATED_DIR` sync for generated audio/B-roll/props.
- Preserve nullable background compatibility for old props, and sanitize malformed background props to `null`.
- Pass `NEXT_PUBLIC_SUPABASE_URL` through Remotion `envVariables` in both `selectComposition` and `renderMedia`.

Most of this route shape is already in place. Keep the Remotion `envVariables` propagation when editing this route.

Use an explicit empty-string fallback so a missing env var clears any stale bundled value and triggers the legacy local fallback:

```ts
const envVariables = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
};

const composition = await selectComposition({
  // existing options...
  envVariables,
});

await renderMedia({
  // existing options...
  envVariables,
});
```

Verification:

```bash
npm run build
```

Then render a generated variant and confirm Remotion reads the remote Supabase object instead of falling back to `assets/background.mp4`.

If the rendered video shows the legacy `assets/background.mp4` looping while preview shows the Supabase clip, `envVariables` did not reach the render browser context. Check that it is passed to both `selectComposition` and `renderMedia`.

### 7. Final Repository Cleanup

Run this after the render-route step is verified against the Supabase bucket. Cleanup is safe to do earlier, but removing videos from Git tracking early leaves local files as untracked staging assets and makes test-time recovery through `git stash` less straightforward.

Files:

- `.gitignore`
- `.gitattributes`
- `public/assets/backgrounds/*`

Changes:

- Ignore `public/assets/backgrounds/` as a local-only upload/probe workspace.
- Remove background MP4s from Git tracking.
- Remove abandoned LFS rules for background videos.
- Keep `public/assets/background.mp4` committed as the fallback.

Verification:

```bash
git status --short
git lfs ls-files
```

### 8. Optional UI And Debug Visibility

Files:

- `app/page.tsx`
- `app/discovery/page.tsx`
- `app/_components/VariantCardGrid.tsx`

Changes:

- No UI is required for v1.
- Optional: display selected `background.id` in debug metadata.
- If UI controls are added, accept a manifest `id`, not an arbitrary URL or object path.
- Validate any client-provided background id against `BACKGROUND_VIDEOS`.

## Verification Plan

Run:

```bash
npm run probe:backgrounds
npx tsc --noEmit
npm run lint
npm run build
```

Manual checks:

1. Upload several remuxed videos to Supabase.
2. Confirm manifest `path` values match Supabase object keys.
3. Confirm Supabase CORS allows preview from `http://localhost:3000`.
4. Generate the same script multiple times and confirm different `background.id` / `startSec` values can appear.
5. Confirm preview and rendered MP4 use the same selected background.
6. Confirm the MP4 request returns `206 Partial Content` with `Content-Range`. Use the `curl -I -H "Range: bytes=0-1023"` command from the Mandatory Faststart Requirement section, or check the Network tab in DevTools during preview.
7. Temporarily remove `NEXT_PUBLIC_SUPABASE_URL` and confirm fallback to `assets/background.mp4`.
8. Test no eligible backgrounds and confirm generation still succeeds with `background: null`.
9. Regenerate one edited segment and confirm `background.id`, `path`, and `startSec` are preserved.
10. Confirm old generated props without `background` still render through the fallback.
11. Confirm no MP4 files are staged or committed.

## Required Code Touchpoints

Expected files for implementation:

- `.gitignore`
- `config/backgroundVideos.ts`
- `config/backgroundVideos.generated.ts`
- `config/backgroundVideos.manual.ts`
- `scripts/probe-backgrounds.mjs`
- `lib/backgroundSelection.ts`
- `lib/types.ts`
- `lib/toFrameSegments.ts`
- `lib/compositionTiming.ts`
- `app/api/generate/route.ts`
- `app/api/generate/segment/route.ts`
- `app/api/render/route.ts`
- `app/page.tsx`
- `remotion/BackgroundLayer.tsx`
- `remotion/MainComposition.tsx`
- `remotion/Root.tsx`

Optional UI/debug touchpoints:

- `app/discovery/page.tsx`
- `app/_components/VariantCardGrid.tsx`

## Implementation Notes

- Do not randomize inside Remotion components.
- Keep B-roll separate from the base background.
- Store `startSec`, not `startFrame`.
- Store `path`, not a full Supabase URL.
- Preserve the slow zoom in `BackgroundLayer`.
- Keep segment regeneration stable.
- Treat `public/assets/background.mp4` as the fallback path, not the main storage strategy.
- Do not commit Supabase background videos to Git.
