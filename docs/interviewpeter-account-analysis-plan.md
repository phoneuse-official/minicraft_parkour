# Plan: Scrape @interviewpeter reels, analyze B-rolls, produce per-company script plans

## Context

Goal: point at `https://www.instagram.com/interviewpeter/reels`, scrape every reel, download the MP4s, analyze each video — **especially the B-roll overlays** — then produce a viral script plan tailored for **InterviewCoder** and **Cluely**.

**Account history (user-provided constraint):** The @interviewpeter account first promoted **Cluely**, then switched to **InterviewCoder** roughly 2 months ago. Each reel must be tagged with the company it was originally for, and the two companies' outputs must remain **strictly partitioned** — no reel, hook, B-roll recipe, or CTA may appear in both companies' reports. With today = 2026-04-25, the default cutoff is 2026-02-25: reels posted on or after the cutoff are tagged `interviewcoder`, earlier reels are `cluely`. Cutoff is overridable; manual per-shortcode overrides are also supported for edge cases near the transition.

**Feasibility: yes**, but the existing pipeline cannot be naively reused. The first version of this plan claimed that `lib/apify.ts`, `lib/broll.ts`, `lib/openai.ts`, and helpers from `scripts/fetch-instagram-references.ts` are reusable as-is. Code review confirmed they are not:

- Most `lib/*.ts` server modules start with `import "server-only"` (`apify.ts`, `openai.ts`, `broll.ts`, plus 9 others). `server-only` is not installed as an npm dependency — Next aliases it during bundling — so a plain Node CLI run via `tsx` fails with `MODULE_NOT_FOUND` on the first such import. The CLI blocker is therefore **unresolved-module at import time**, not a runtime throw. (`lib/whisper.ts` is the one exception: it has no `server-only` guard and is already Node-safe today.)
- `lib/apify.ts` is hardcoded to a LinkedIn actor (`APIFY_ACTOR_ID = "Wpp1BZ6yGWjySadk3"`), not the Instagram actor.
- `asString`/`asNumber` in `scripts/fetch-instagram-references.ts:69-95` are file-private; `main()` at line 240 runs unconditionally on import, so the file cannot be imported as a library.
- The Apify input fixture (`docs/references/instagram-apify-input.json`) explicitly sets `wordLevelTimestamps: false`, so word timings are not in the existing dataset.
- Instagram CDN `videoUrl` values are short-lived; capturing them in one phase and downloading in a later phase will fail.
- `tsx` is not in `package.json` devDependencies; existing `.ts` scripts have hand-maintained `.mjs` siblings.

This revision fixes all of the above before any implementation.

## Phase 0 — Refactor: Node-safe helper layer

Create a Node-safe core that both Next route handlers and CLI scripts can import, without breaking the existing `server-only` guarantee for app code.

**New files (no `server-only` import):**

- `lib/_node/coerce.ts` — exports `asString`, `asNumber`, `asArray`, `asRecord`. Move from `scripts/fetch-instagram-references.ts:69-95`.
- `lib/_node/apifyRunner.ts` — generic Apify run-and-poll: `runApifyActor({ actorId, input, timeoutSec })`. Extract the run/poll loop from `lib/apify.ts` and `scripts/fetch-instagram-references.ts`.
- `lib/_node/openaiClient.ts` — exports `openaiStructuredOutput<T>({...})`, `openaiVisionStructuredOutput<T>({frames, prompt, schema})`, **and `generateImageWithOpenAI(prompt)`**. Move the bodies of both `openaiStructuredOutput` (line 70) and `generateImageWithOpenAI` (line 126) from `lib/openai.ts`. Pure Node, no `server-only`. `lib/openai.ts` re-exports both so `lib/broll.ts:12` (which imports both) keeps working.
- `lib/_node/whisperClient.ts` — exports `transcribeAudioFile({filePath}) → {text, words: [{text,start,end}]}`. Move the body of `lib/whisper.ts:transcribeWords` here (it's already Node-safe, with no `server-only` guard). Must preserve the existing `lib/whisper.ts` behaviors: `model: "whisper-1"`, `response_format: "verbose_json"`, **`timestamp_granularities[] = "word"` AND `"segment"`** (both, so the response carries word timings under whichever shape the API revision uses), and the dual-shape extractor that reads `data.words` first then falls back to flattening `segments[].words`. Add a `transcribeAudioFile({filePath})` overload that streams an `.mp3` file from disk (Phase 2 writes to disk anyway), in addition to the existing `transcribeWords(buffer)` signature.
- `lib/_node/mediaDownload.ts` — exports `fetchMedia(url, { maxBytes })` and `cacheToDisk(bytes, dir, filename)`. Move from `lib/broll.ts:212` and `:246`.

**Edited files (preserve `server-only` for app code):**

- `lib/openai.ts` — keep `import "server-only"`, re-export from `lib/_node/openaiClient.ts`. App code unchanged.
- `lib/apify.ts` — keep `server-only`, refactor to call `runApifyActor` from `lib/_node/apifyRunner.ts`. LinkedIn-specific normalization stays here.
- `lib/broll.ts` — keep `server-only`, replace inline `fetchMedia`/`cacheImageBytes` with delegations to `lib/_node/mediaDownload.ts`.
- `lib/whisper.ts` — keep file as the canonical app-side import path. Replace the body of `transcribeWords(buffer)` with a delegation to `lib/_node/whisperClient.ts`. App and CLI then share one transcription implementation. (No `server-only` guard added — file currently has none.)
- `scripts/fetch-instagram-references.ts` — wrap `main()` in an ESM-safe entry-point guard so the file is safely importable:
  ```ts
  import { pathToFileURL } from "node:url";
  if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((error) => { console.error(error); process.exit(1); });
  }
  ```
  Also replace inline `asString`/`asNumber` with imports from `lib/_node/coerce.ts`. The same guard pattern applies to all new scripts in `scripts/`.

**New dev dependency:** `tsx` (`^4`). Add to `package.json` devDependencies and an `npm run` script:
```json
"scripts": {
  "x": "tsx"
}
```
So we can run `npm run x scripts/scrape-and-download.ts -- --handle interviewpeter --limit 5`.

## Phase 1 — Account scrape AND video download (combined)

`scripts/scrape-and-download-instagram-account.ts`

Phases 1 and 2 of the original plan are merged: Instagram CDN URLs expire, so the MP4 must be downloaded in the same run that produced the URL.

**Behavior:**

- Build Apify input from CLI args:
  ```ts
  {
    channelUsername: "interviewpeter",
    reelCount: limit,           // CLI flag, default 60
    wordLevelTimestamps: true,  // REQUIRED for Phase 3 anchor-phrase mapping
    fastProcessing: false,
  }
  ```
- Call `runApifyActor({ actorId: "3C7L8IMQOkq3isV2Y", input })`.
- For each returned item:
  1. Normalize via `lib/_node/coerce.ts` into `{shortcode, captionText, transcriptText, words: [{text,start,end}], metrics, durationSec, postedAt: ISO string | null, videoUrl}`.
  2. **Resolve `postedAt`** with a fallback chain (the existing curated JSON proves Apify's field naming is inconsistent):
     ```ts
     postedAt =
       isoFromUnix(asNumber(item.timestamp)) ??           // most common
       isoFromUnix(asNumber(item.takenAtTimestamp)) ??
       isoFromUnix(asNumber(item.taken_at_timestamp)) ??
       asString(item.publishedAt) ??
       asString(item.postedAt) ??
       asString(item.createdAt) ??
       asString(item.time) ??
       null;
     ```
     `isoFromUnix` accepts seconds OR milliseconds (heuristic: value > `1e12` → ms). Persist as ISO 8601 UTC.
  3. **Immediately** download `videoUrl` via `fetchMedia` (raise byte cap to `30_000_000`) to `public/generated/instagram-videos/{shortcode}.mp4`. If download fails, re-fetch shortcode metadata once via Apify (single-URL mode) and retry.
  4. Drop `videoUrl` from the persisted record (it's stale by the time anyone reads the JSON). Replace with `videoFile: "public/generated/instagram-videos/{shortcode}.mp4"`.
  5. **Tag the company**:
     - If `shortcode` is in `docs/references/interviewpeter-company-overrides.json` → use that, set `companySource: "manual"`.
     - Else if `postedAt` resolved → `inferredCompany = postedAt >= cutoff ? "interviewcoder" : "cluely"`, `companySource: "date"`.
     - Else → `inferredCompany: null`, `companySource: "missing"`. The reel is **quarantined**: kept in the records JSON but excluded from Phase 4 unless a manual override is added. Phase 1 prints these shortcodes at the end so the user can hand-tag them.
     - Default cutoff `2026-02-25` (CLI flag `--cutoff YYYY-MM-DD`).
     - Persist `{postedAt, inferredCompany, companySource, cutoffDate}` on every record.
- Idempotency: skip the MP4 download if the file already exists; otherwise process every reel returned by Apify (do not skip a reel just because a stripped-down copy lives in the curated set).
- **Merge with the curated 17-reel set** in `docs/references/instagram-viral-video-references.json` by `shortcode`: if the curated set has additional fields (e.g. `pattern`, `whyItWorks`, `adaptableToLevelsFyi`) for a shortcode, fold them into the new record under a `curatedAnnotations` key. Never drop an account-scrape reel just because it overlaps the curated set — Phase 4 needs every reel from the account.
- Output: `docs/references/interviewpeter-account-references.json`. Keep curated 17-reel set untouched.
- Add `public/generated/instagram-videos/` to `.gitignore`.
- **Print a per-company tally at the end**: e.g. `cluely: 38 reels (2025-08-04 → 2026-02-22), interviewcoder: 22 reels (2026-02-26 → 2026-04-23)`. If the split looks wrong (e.g. `interviewcoder: 0`), abort and prompt for a `--cutoff` override before any downstream phase runs.

**Word-timing fallback:** if a reel's Apify response lacks `words[]` despite `wordLevelTimestamps: true`, log a warning and mark the record `needsWhisper: true`. Phase 2 fills it in via the local Whisper fallback (see Phase 2's "Whisper fallback hook"). Do not silently drop.

## Phase 2 — Frame extraction with timestamps

`lib/_node/videoFrames.ts` (Node-safe, no `server-only`):

**Doctor check:** `hasFFmpeg(): Promise<boolean>` — runs `ffmpeg -version`. Fail Phase 2/3 fast with install instructions if missing.

**Two-pass extraction** (scene-change alone misses popup overlays on a held background; uniform alone misses cuts; combine):

1. **Scene-change pass** — use ffprobe with JSON output (CSV column positions and `pkt_pts_time` are not stable across ffmpeg builds):
   ```
   ffprobe -v error -show_frames -of json -f lavfi "movie=input.mp4,select=gt(scene\,0.30)"
   ```
   Parse `frames[].best_effort_timestamp_time` (seconds, float) and `frames[].tags["lavfi.scene_score"]` for the scene score. Returns `[{timestampSec, sceneScore}]`. Skip frames missing `best_effort_timestamp_time`.
2. **Uniform pass** — generate timestamps at 1.0s intervals across the reel duration.
3. **Merge + dedupe** — combine both lists, sort, drop any timestamp within 0.4s of an earlier one.
4. **Extract** — for each surviving timestamp `t`:
   ```
   ffmpeg -ss <t> -i input.mp4 -frames:v 1 -q:v 2 frames/<NNNN>_<ts_ms>.jpg
   ```
   The `<ts_ms>` in the filename makes timestamp recovery trivial (no stderr parsing needed).
5. **Write** `frames/index.json` with `[{frameFile, timestampSec}]`.

Stored under `public/generated/instagram-videos/{shortcode}/frames/`.

**Whisper fallback hook:** if Phase 1 marked a reel as needing local transcription (Apify returned no `words[]` despite `wordLevelTimestamps: true`, and the record carries `needsWhisper: true`), run `ffmpeg -i input.mp4 -vn -ac 1 -ar 16000 -acodec libmp3lame public/generated/instagram-videos/{shortcode}.mp3`, then call `transcribeAudioFile` from `lib/_node/whisperClient.ts` (multipart upload, `model: "whisper-1"`, `response_format: "verbose_json"`, `timestamp_granularities[] = "word"` AND `"segment"`). Merge the returned `words[]` into the reel record and clear `needsWhisper` before Phase 3 runs.

## Phase 3 — Per-frame B-roll classification

`scripts/analyze-broll-segments.ts`

For each reel:

1. Load `frames/index.json` and the reel record.
2. Batch frames in groups of 4. For each batch, call `openaiVisionStructuredOutput` with the schema:
   ```ts
   {
     frames: [
       {
         frameId: string;             // matches the input order
         timestampSec: number;        // echoed back for safety
         isTalkingHead: boolean;
         isBroll: boolean;
         brollType: "screenshot_app" | "screenshot_text" | "meme_image"
                  | "stock_photo" | "chart_or_data" | "news_headline"
                  | "code_or_terminal" | "video_clip" | "generated_image" | "other";
         subject: string;             // 1-line description
         hasTextOverlay: boolean;
         overlayText: string | null;
         confidence: number;
       }
     ]
   }
   ```
   Note the array-keyed shape — the per-frame schema in the prior plan revision did not work for batched calls.
3. Validate that the model returned exactly N entries with matching `frameId`s. Re-call individually for any missing frame.
4. **Collapse into B-roll segments** with explicit gap and end semantics:
   - Group consecutive same-`(isBroll, brollType)` frames in timestamp order.
   - **Break the group** if the gap between successive frame timestamps exceeds `MAX_GROUP_GAP_SEC = 1.5` (longer than that and we can't assume continuity through the unsampled middle).
   - **Segment start** = first frame's `timestampSec`.
   - **Segment end** = `min(lastFrameTs + (nextSampleTs - lastFrameTs) / 2, lastFrameTs + 0.75)`. Falls back to `lastFrameTs + 0.5` if there is no next sample (end of reel).
   - Drop singleton segments shorter than 0.4s.
5. Compute **anchor phrase**: walk the reel's `words[]` (from Phase 1 / Whisper fallback) and join all word texts whose `[start, end]` **overlaps** `[startSec, endSec]` (i.e. `word.end > segment.startSec && word.start < segment.endSec`). Using only `start inside` would miss words spoken across a B-roll cut.
6. Carry `inferredCompany` and `companySource` from the Phase 1 record into the analysis record so Phase 4 never has to reconcile them.
7. Output: `docs/references/interviewpeter-broll-analysis.json`, one record per reel.

**Cost guardrail:** model = `gpt-4.1-mini` to match `lib/broll.ts` usage. Estimated ~$0.02 per reel at 30–40 frames batched 4-up, ~$1.20 for 60 reels. Cheap enough to not need budget instrumentation.

## Phase 4 — Per-company script plan generation (strict partitioning)

`scripts/build-company-script-plans.ts`

**Partitioning rule (load-bearing):** each reel is assigned to exactly one company by Phase 1's `inferredCompany`. The two company reports are built from disjoint reel sets — no shortcode, hook, B-roll example, or CTA quote may appear in both. This implements the user constraint that "generated videos should not mix the two companies."

- Load: `interviewpeter-broll-analysis.json` + `config/brand.ts` `COMPANY_CONFIGS["interviewcoder"]` and `["cluely"]`.
- Group reels by `inferredCompany`. **Treat the date-based tag as authoritative**; don't second-guess it from transcript content (InterviewCoder ads can pitch indirectly without saying "interview", "leetcode", or "coding"). Quarantine a reel only when:
  1. `inferredCompany` is `null` (no `postedAt` and no manual override), OR
  2. The transcript or caption explicitly mentions the **other** company's `mentionAliases` from `COMPANY_CONFIGS` (e.g. an `interviewcoder`-tagged reel whose transcript says "Cluely"), OR
  3. A manual override in `interviewpeter-company-overrides.json` directly contradicts the date inference — in this case the manual override wins and the reel is **not** quarantined; the contradiction is logged as a note.
  
  Log all quarantined reels to a `quarantine: [{shortcode, reason}]` block in each report rather than silently dropping. Default behavior is to keep the reel in its date-tagged company.
- For each company, run `openaiStructuredOutput` over **only that company's reels**. Pass the prompt the company's `productDescription`, `contentAngles`, `mentionAliases`, `discountCtaText` from `COMPANY_CONFIGS` so the model's recommendations are voice-matched.
- Schema per company:
  - `topHooks: [{transcript, shortcode, scrollStoppingScore}]` (top 5, must all be from this company's reels)
  - `brollCadence: {framesWithBrollPct, avgBrollDurationSec, dominantTypes: [...]}`
  - `brollRecipes: [{lineType, recommendedBrollType, examples: [shortcode]}]` (every `shortcode` example must be in this company's set)
  - `ctaPatterns: [{transcript, shortcode}]` plus a fit check against the company's `discountCtaText`
  - `recommendedScriptTemplate` — full Peter/Stewie alternating script, brand-mention-clean (uses only the active company's name and discount code)
  - `quarantine: [{shortcode, reason}]` — reels excluded after the suspicion check
- **Citation-set assertions** before writing either report (run all three; abort and dump offending shortcodes on any failure — these are bugs, not warnings):
  1. **No unknown shortcodes**: every shortcode the model cited (in `topHooks`, `brollRecipes.examples`, `ctaPatterns`, etc.) must appear in `interviewpeter-broll-analysis.json`. Catches LLM hallucinations.
  2. **Subset of company input**: every cited shortcode must belong to that report's company input set (i.e. its `inferredCompany` matches the report's company, accounting for manual overrides). Catches the model citing a Cluely reel inside the InterviewCoder report even when there is no cross-report overlap.
  3. **No cross-report overlap**: the intersection of cited shortcodes across the two reports must be empty.
- Output one markdown report per company:
  - `docs/references/company-plans/interviewcoder-script-plan.md`
  - `docs/references/company-plans/cluely-script-plan.md`

These reports become input for the next iteration of the multi-company refactor (`docs/plan.md`'s `integrationExample[]`, `bridgeLines`, `productSolutionLines`). Because each report is built from a disjoint reel pool, the downstream rewrite pipeline cannot accidentally cross-pollinate Cluely material into an InterviewCoder render or vice versa.

## Files to create

- `lib/_node/coerce.ts`
- `lib/_node/apifyRunner.ts`
- `lib/_node/openaiClient.ts`
- `lib/_node/mediaDownload.ts`
- `lib/_node/videoFrames.ts`
- `lib/_node/whisperClient.ts`
- `scripts/scrape-and-download-instagram-account.ts`
- `scripts/analyze-broll-segments.ts`
- `scripts/build-company-script-plans.ts`
- `docs/references/company-plans/.gitkeep`
- `docs/references/interviewpeter-company-overrides.json` (optional, hand-edited; created with `{}` on first run if absent)

## Files to edit

- `lib/openai.ts` — re-export from `_node/openaiClient.ts` while keeping `server-only`. Includes both `openaiStructuredOutput` and `generateImageWithOpenAI` (the latter is consumed by `lib/broll.ts:12`).
- `lib/apify.ts` — delegate run/poll to `_node/apifyRunner.ts`.
- `lib/broll.ts` — delegate `fetchMedia`/`cacheImageBytes` to `_node/mediaDownload.ts`.
- `lib/whisper.ts` — replace `transcribeWords(buffer)` body with a delegation to `_node/whisperClient.ts`. Keep the existing exported signature so `app/api/generate/route.ts` and other callers don't have to change.
- `scripts/fetch-instagram-references.ts` — see Phase 0 spec for the entry-point guard and `_node/coerce.ts` import swap.
- `package.json` — add `"tsx": "^4"` to devDependencies, add `"x": "tsx"` script.
- `.gitignore` — add `public/generated/instagram-videos/`.

## Files to read (no edits)

- `docs/references/instagram-apify-input.json` — reference for actor input shape
- `docs/references/instagram-viral-video-references.json` — existing 17 references; merged by shortcode (annotations folded into new records, never used to skip a reel)
- `config/brand.ts` — `COMPANY_CONFIGS`

## Open decisions (sensible defaults; flag if you want different)

1. **Reel cap:** default `60`. Override via `--limit`.
2. **Apify actor execution mode:** one handle-level run per scrape (`channelUsername` + `reelCount`), not one Apify run per shortcode. Per-shortcode retries (Phase 1 step 3 fallback) use a single-URL Apify run only on download failure. The "sequential per-shortcode" wording from the prior revision was wrong.
3. **Frame sampling:** scene-change (threshold 0.30) ∪ uniform 1.0s, deduped at 0.4s gap.
4. **Vision model:** `gpt-4.1-mini`. Whisper fallback uses `whisper-1`.
5. **Output JSON locations:** `docs/references/interviewpeter-account-references.json` (records) and `docs/references/interviewpeter-broll-analysis.json` (analysis). Keep curated `instagram-viral-video-references.json` untouched.
6. **Same-run download:** Phase 1 always downloads MP4s in the same process as the Apify scrape because CDN URLs expire.
7. **CLI runner:** `tsx` (added in Phase 0). Hand-maintained `.mjs` siblings are not created for the new scripts.
8. **Company-tag cutoff:** default `2026-02-25` (≈ 2 months before today, 2026-04-25). Override via `--cutoff YYYY-MM-DD`. Per-shortcode manual overrides via `docs/references/interviewpeter-company-overrides.json`.
9. **Strict no-mix:** Phase 4 partitions reels by `inferredCompany` and asserts shortcodes do not overlap between the two reports. Same-reel-informs-both-companies behavior from the prior plan revision is removed.

## Verification

1. **Phase 0** — After helper extraction:
   - `npx tsc --noEmit` passes (no `server-only` regressions).
   - `npm run dev` still serves; existing Next API routes that import `lib/openai.ts` work.
   - `npm run x scripts/fetch-instagram-references.ts` still runs (proves `main()` guard works for the existing script too).
2. **Phase 1** — `npm run x scripts/scrape-and-download-instagram-account.ts -- --handle interviewpeter --limit 3`. Expect 3 records in `interviewpeter-account-references.json` with `videoFile` (not `videoUrl`), `metrics`, `shortcode`, `postedAt`, `inferredCompany`, `companySource`. Each record has either `words[]` populated OR `needsWhisper: true` (the latter is fine — Phase 2's Whisper fallback will fill it in). Verify the 3 MP4s exist and play in QuickTime. Run twice; second run downloads zero new files. At full `--limit 60`, verify the printed tally shows reasonable counts for both `cluely` (older) and `interviewcoder` (last ~2 months), plus the count of `needsWhisper: true` records and the count of quarantined records.
3. **Phase 2** — `which ffmpeg` returns a path. `npm run x lib/_node/videoFrames.ts <shortcode>` (or a tiny smoke harness) produces `frames/*.jpg` and a parseable `frames/index.json`. Spot-check timestamps against the MP4 by scrubbing in QuickTime.
4. **Phase 3** — `npm run x scripts/analyze-broll-segments.ts -- --shortcode <one-real-shortcode>`. Open the resulting JSON; B-roll segment timestamps should align with visible cuts in the MP4. `anchorPhrase` should make sense for each segment.
5. **Phase 4** — `npm run x scripts/build-company-script-plans.ts`. Both reports must:
   - Cite ≥3 specific reels by shortcode for hook patterns.
   - Have a B-roll recipe table mapping line types to B-roll types.
   - End with a complete Peter/Stewie alternating example script that matches the recipe and mentions ONLY the active company's brand and discount code.
   - **Citation-set assertions** (mirror the three Phase 4 in-code checks; programmatic, not regex). Each report writes a sidecar `*-script-plan.shortcodes.json` listing every shortcode it cites. Run a single verifier:
     ```bash
     node -e '
       const ic = require("./docs/references/company-plans/interviewcoder-script-plan.shortcodes.json");
       const cl = require("./docs/references/company-plans/cluely-script-plan.shortcodes.json");
       const analysis = require("./docs/references/interviewpeter-broll-analysis.json");
       const known = new Set(analysis.map(r => r.shortcode));
       const icSet = new Set(analysis.filter(r => r.inferredCompany === "interviewcoder").map(r => r.shortcode));
       const clSet = new Set(analysis.filter(r => r.inferredCompany === "cluely").map(r => r.shortcode));
       const fail = (label, items) => { console.error(label, items); process.exit(1); };
       const unknownIc = ic.filter(x => !known.has(x));
       const unknownCl = cl.filter(x => !known.has(x));
       if (unknownIc.length) fail("hallucinated in interviewcoder report:", unknownIc);
       if (unknownCl.length) fail("hallucinated in cluely report:", unknownCl);
       const offIc = ic.filter(x => !icSet.has(x));
       const offCl = cl.filter(x => !clSet.has(x));
       if (offIc.length) fail("interviewcoder report cites non-interviewcoder reels:", offIc);
       if (offCl.length) fail("cluely report cites non-cluely reels:", offCl);
       const overlap = ic.filter(x => cl.includes(x));
       if (overlap.length) fail("cross-report overlap:", overlap);
       console.log("OK", { interviewcoder: ic.length, cluely: cl.length });
     '
     ```
     Covers (1) no hallucinated shortcodes, (2) subset of company's input reels, (3) no cross-report overlap.
   - **Brand-mention check**: grep each report for the *other* company's `mentionAliases` from `COMPANY_CONFIGS`; both should return zero matches.
6. **End-to-end** — bump `--limit` to 60, rerun all phases. Watch Apify usage and OpenAI usage to confirm cost is within ~$5 (most cost is Apify, not OpenAI).

## Non-goals

- Not editing `lib/viralRewrite.ts` or wiring the reports into the live rewrite path — that belongs to the multi-company refactor in `docs/plan.md`.
- Not building UI for the pipeline — CLI only.
- Not real-time monitoring — one-shot runs, rerun manually for fresh data.

## Authorization & compliance

Use only content the user is authorized to analyze and download. Apify handles the mechanics of fetching public reels; rights, attribution, and TOS compliance remain the user's responsibility. Do not redistribute downloaded MP4s; treat them as local analysis inputs only.
