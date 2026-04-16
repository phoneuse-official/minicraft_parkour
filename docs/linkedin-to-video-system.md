# LinkedIn to Video System

## Implemented

### End-to-end flow

- LinkedIn extraction route exists at `app/api/linkedin/extract/route.ts:1`.
- Viral rewrite route exists at `app/api/linkedin/transform/route.ts:1`.
- Script-to-audio/B-roll generation exists at `app/api/generate/route.ts:1`.
- MP4 rendering exists at `app/api/render/route.ts:1`.
- MP4 download exists at `app/api/render/file/route.ts:1`.

### UI flow

- Main UI exists at `app/page.tsx:1`.
- URL input + manual fallback are handled in `app/page.tsx:89` and `app/page.tsx:544`.
- Hook preview is rendered in `app/page.tsx:612`.
- Hook battle is rendered in `app/page.tsx:560`.
- One-click best-variant preview/render actions exist in `app/page.tsx:656` and `app/page.tsx:668`.
- Aggressive hook toggle exists in `app/page.tsx:514`.

### Script generation behavior

- Rewritten variants are typed by `ViralScriptVariant` in `lib/types.ts:151`.
- The rewrite prompt and validator live in `lib/viralRewrite.ts:290`.
- Dialogue normalization into `Peter:` / `Stewie:` happens in `lib/viralRewrite.ts:95`.
- CTA field exists in `lib/types.ts:158`.
- `visualBeats` exists in `lib/types.ts:159` and is currently returned by rewrite generation but not yet surfaced as a major decision UI beyond card metadata in `app/page.tsx:723`.

### Hidden behavior that matters

#### Auto speaker alternation

- If explicit speaker labels are omitted downstream, fallback planning alternates speakers by segment index in `lib/planner.ts:30`.
- The default fallback order is based on `listCharacterNames()` from `config/characters.ts:40`.
- This means even loose scripts may still become alternating Peter/Stewie dialogue unless manually overridden.

#### Hook scoring formula

- Hook quality score is computed as `Math.max(1, 10 - issues.length * 2)` in `lib/viralRewrite.ts:214`.
- Any tuning work should treat this as the current hook score formula.

#### Retry-on-weak loop

- Rewrite generation retries up to 2 attempts in `lib/viralRewrite.ts:336`.
- This can cause variable latency when the first pass is judged weak.

#### Transform route side effect

- `app/api/linkedin/transform/route.ts:31` appends rewrite outputs into the local history log via `appendHistoryEntry`.
- Even though the history panel was removed from the UI, this side effect still exists.

#### CTA enforcement

- Final script variants are forced to mention `Levels.fyi` in `lib/viralRewrite.ts:126` and `lib/viralRewrite.ts:391`.
- If no `Levels.fyi` mention exists, the rewrite layer appends or replaces the last line with a Levels.fyi CTA.

### Voice behavior

- Peter’s current voice ID is in `config/characters.ts:23`.
- Stewie’s current voice ID is in `config/characters.ts:32`.
- ElevenLabs synthesis is called from `app/api/generate/route.ts:148`.
- TTS settings currently come from `lib/elevenlabs.ts:22` and are shared across characters.

### B-roll behavior right now

- B-roll resolution lives in `lib/broll.ts:1`.
- Manual B-roll override is supported through script syntax and preserved in planning at `lib/planner.ts:53`.
- Search/image generation fallback order is implemented in `lib/broll.ts:1` through Brave search and OpenAI image generation.
- B-roll is rendered as a still image popup in `remotion/BRollLayer.tsx:15`.
- The current animation is a spring scale-in at `remotion/BRollLayer.tsx:23`.
- The Minecraft background is a looping blurred video in `remotion/BackgroundLayer.tsx:16`.

### What is already true about B-roll

- It is image-first, not video-first: `remotion/BRollLayer.tsx:41`.
- It appears in the top region of the frame: `remotion/BRollLayer.tsx:35`.
- It is selected per spoken segment via planning + resolution: `lib/planner.ts:26`, `lib/broll.ts:1`.

## Proposed

### Highest-priority improvements

#### 1. Per-character TTS params

- Proposed mechanism: extend `CharacterConfig` in `config/characters.ts:7` with a `voiceSettings` object and pass it through `lib/elevenlabs.ts:22`.
- Success metric: Peter and Stewie are tuned independently; subjective audio review should show Peter sounding more animated and Stewie more controlled in 5/5 sample renders.
- Ticket shape:
  - add `voiceSettings` to `CharacterConfig`
  - pass settings from `app/api/generate/route.ts:148`
  - tune Peter with higher `style` / lower `stability`

#### 2. Animated B-roll (Ken Burns)

- Proposed mechanism: add slight zoom/pan interpolation in `remotion/BRollLayer.tsx:23`.
- Success metric: every B-roll image has subtle motion; visual QA should confirm no static stills remain during B-roll windows.

#### 3. Levels.fyi asset library with selector

- Proposed mechanism: store screenshots in `public/assets/levelsfyi/` plus per-asset metadata, e.g. `meta.json` tags.
- Matching logic should live in `lib/broll.ts:1` before Brave fallback.
- Success metric: for segments mentioning salary/level/company keywords, at least 80% of chosen B-rolls come from internal Levels.fyi assets instead of Brave.

#### 4. Variant feedback loop

- Proposed mechanism: write thumbs up/down on variants into the existing history log started via `app/api/linkedin/transform/route.ts:31`.
- Success metric: at least one feedback event per generated post on average; enough data to compare hook score vs human preference.

#### 5. B-roll preview in hook battle

- Proposed mechanism: show planned thumbnails beside each variant in the hook battle rendered at `app/page.tsx:560`.
- Success metric: users can compare opener + likely visual package without generating the full preview first.

### Script quality improvements that should be treated as tickets

#### Stronger Peter pacing rule

- Proposed mechanism: add a validator in `lib/viralRewrite.ts` that rejects Peter lines over 14 words.
- Success metric: no Peter line exceeds 14 words in final selected scripts.

#### Stronger source fidelity rule

- Proposed mechanism: increase `validateRelevance()` strictness in `lib/viralRewrite.ts:272`.
- Success metric: at least 3 source keywords from the LinkedIn post appear in every final script variant.

#### Better CTA placement rule

- Proposed mechanism: keep current post-hoc enforcement in `lib/viralRewrite.ts:126`, but also validate that the `Levels.fyi` mention appears in the last 1–2 lines.
- Success metric: 100% of final scripts contain a normalized `levels.fyi` token in the last two lines.

### CTA mechanism

Current mechanism is now explicit:

- Prompt asks for a CTA in `lib/viralRewrite.ts:321` through the structured output contract.
- Post-hoc enforcement happens in `lib/viralRewrite.ts:126`.
- The enforcement rule checks for a normalized `Levels.fyi` mention and appends/replaces the ending if missing.

This is not just a suggestion anymore; it is now an enforced rewrite layer behavior.

## B-roll improvement path

### Current handling summary

- Planner decides if B-roll is needed: `lib/planner.ts:26`
- Resolver finds or generates asset: `lib/broll.ts:1`
- Renderer displays still image in composition: `remotion/BRollLayer.tsx:15`

### Recommended order to ship

1. CTA enforcement — now implemented at `lib/viralRewrite.ts:126`
2. Animated B-roll in `remotion/BRollLayer.tsx:23`
3. Per-character TTS params via `config/characters.ts:7` and `lib/elevenlabs.ts:22`
4. Levels.fyi asset library + selector in `lib/broll.ts:1`
5. Feedback loop off the history log in `app/api/linkedin/transform/route.ts:31`
6. B-roll preview in hook battle at `app/page.tsx:560`

## Notes for future readers

- If generation latency is inconsistent, check the 2-attempt retry loop in `lib/viralRewrite.ts:336`.
- If speakers appear to “auto-correct,” check fallback speaker assignment in `lib/planner.ts:30`.
- If a CTA appears even though the model did not write one, that is expected behavior from `lib/viralRewrite.ts:126`.
