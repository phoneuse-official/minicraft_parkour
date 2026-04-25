# Four-Variant Video Workflow Plan

## Goal

Generate **4 video variants at the same time** from one Levels.fyi LinkedIn post.

### Required behavior

- `Variant 1`
  - uses the **best script**
  - has **no B-roll**
- `Variant 2`
  - uses the **same best script**
  - has **B-roll enabled**
  - acts as the direct B-roll comparison version of Variant 1
- `Variant 3`
  - has **B-roll enabled**
  - uses a different script
- `Variant 4`
  - has **B-roll enabled**
  - uses a different script

Each variant must have:

- its own preview
- its own render button
- its own downloadable MP4

## Why this feature matters

Right now the product is still mentally built around one active script and one active video.

That is limiting because:

- you can only compare one result at a time
- the best script and B-roll tradeoffs are hard to see side by side
- iteration is slower than it needs to be

The 4-variant workflow makes the system feel more like a real content production tool.

## Product behavior

### Input

The user still starts with:

- a LinkedIn URL, or
- pasted LinkedIn post text

### Script generation

The rewrite system still generates 3 viral Peter/Stewie script variants.

From those variants, the app builds 4 video variants:

1. `Best script · no B-roll`
2. `Best script · with B-roll`
3. `Alternate script A · B-roll on`
4. `Alternate script B · B-roll on`

### Preview behavior

After rewrite completes, the app should construct all 4 variant cards immediately.

Preview generation should then be user-driven or controlled by a dedicated `Generate all previews` action, rather than implicitly forcing all 4 previews at once.

Each variant card should display:

- variant title
- first 2 hook lines
- whether B-roll is on/off
- preview player
- render button
- download button (once rendered)
- optional copy/use-script controls

## UI plan

## Current UI issue

The current page in `app/page.tsx` mixes:

- LinkedIn extraction
- script editing
- single preview
- render flow
- hook battle

This works for one video, but it becomes confusing for four simultaneous outputs.

## New UI structure

### Step 1: Add the post

Keep existing:

- LinkedIn URL extraction
- manual paste fallback

### Step 2: Generate scripts

Keep existing:

- `Generate Peter & Stewie scripts`
- `Hook battle`
- `Hook preview`

### Step 3: Generate 4 videos

Add a dedicated section called:

- `Video Variants`

This section will render 4 cards.

Each card should include:

- `title`
- `hook`
- `B-roll: on/off`
- `preview`
- `Render MP4`
- `Download MP4`

Optional card actions:

- `Copy script`
- `Open in editor`

## State model plan

### Problem with current model

The current page state assumes:

- one active `script`
- one active `UiState`
- one active `RenderState`

That model does not scale to 4 simultaneous previews/renders.

### Proposed state model

Introduce a variant card state shape like:

```ts
type VariantCard = {
  variant: {
    id: string;
    title: string;
    script: string;
    enableBroll: boolean;
    recommended?: boolean;
  };
  preview:
    | { kind: "idle" }
    | { kind: "loading"; progress: number; stage: string }
    | { kind: "ready"; props: MainCompositionInputProps; response: GenerateResponse }
    | { kind: "error"; message: string };
  render:
    | { kind: "idle" }
    | { kind: "rendering"; progress: number; stage: string }
    | { kind: "rendered"; at: number }
    | { kind: "error"; message: string };
};
```

The page then maintains:

```ts
const [variantCards, setVariantCards] = useState<VariantCard[]>([]);
```

### Per-card SSE preview handling

Each variant preview request owns its own `/api/generate` SSE stream.

That means:

- each card gets its own async preview-generation function
- each function reads its own `ReadableStream`
- each function updates only its own card state

Use functional updates for `setVariantCards` so concurrent progress updates do not overwrite other cards.

## Backend plan

## Generate route

`app/api/generate/route.ts` already partially supports:

- `variantId`
- `enableBroll`

This route should be the preview-generation endpoint for each card.

For each variant:

- save props to `public/generated/{variantId}.json`
- still write `latest.json` for backward compatibility

### Required backend correction: variant-scoped audio files

The generate route must not write shared audio filenames like:

- `seg-000.mp3`
- `seg-001.mp3`

because generating later variants would overwrite earlier variant audio.

Audio files must be variant-scoped, for example:

- `seg-variant-1-000.mp3`
- `seg-variant-2-000.mp3`

or by using per-variant folders such as:

- `public/generated/variant-1/seg-000.mp3`
- `public/generated/variant-2/seg-000.mp3`

Without this, variant preview props will point at audio files that are later overwritten by another variant generation.

## Render route

`app/api/render/route.ts` already partially supports:

- `variantId`
- `quality`

For each variant it should:

- load `public/generated/{variantId}.json`
- render to `out-{variantId}.mp4`

### Important render constraint

`app/api/render/route.ts` currently uses a global render mutex, which means only one render can run at a time.

This feature should **keep** that mutex.

Frontend behavior should therefore use a **render queue**, not parallel rendering.

When one card is rendering:

- that card shows live render progress
- other cards show `Queued` or `Waiting`
- clicking another card’s render button should enqueue it, not start a second simultaneous render

### Client-side render queue

The frontend should maintain:

```ts
const [renderQueue, setRenderQueue] = useState<string[]>([]);
const [activeRenderVariantId, setActiveRenderVariantId] = useState<string | null>(null);
```

Behavior:

- if no render is active, the clicked variant renders immediately
- if a render is active, the clicked variant is queued
- after a render finishes, the next queued variant starts automatically

First version scope:

- no cancel support
- if the user leaves the page mid-render, the server render may continue but the client queue state is lost
- `Render all` is optional and should enqueue all variants in order

## Download route

`app/api/render/file/route.ts` already partially supports:

- `variantId`

Each card should download from:

- `/api/render/file?variantId=variant-1`
- `/api/render/file?variantId=variant-2`
- etc.

## Variant construction rules

When rewrite returns 3 script variants:

### Variant 1

- id: `variant-1`
- title: `Best script · no B-roll`
- script: recommended variant script
- enableBroll: `false`

### Variant 2

- id: `variant-2`
- title: `Best script · with B-roll`
- script: recommended variant script
- enableBroll: `true`

### Variant 3

- id: `variant-3`
- title: first non-recommended rewrite variant title
- script: first non-recommended rewrite variant script
- enableBroll: `true`

### Variant 4

- id: `variant-4`
- title: second non-recommended rewrite variant title
- script: second non-recommended rewrite variant script
- enableBroll: `true`

This is **Option A**:

- compare the same best script with and without B-roll
- still keep two additional alternate scripts with B-roll

## UX behavior details

### Preview generation strategy

Do **not** generate all 4 previews in parallel immediately by default.

The safer default is:

- construct all 4 variants immediately
- show all 4 cards immediately
- allow either:
  - `Generate all previews`, or
  - per-card `Generate preview`

If an automatic path is used, preview generation should run **sequentially or in low concurrency**, not all 4 at once.

Reason:

- 4 concurrent `/api/generate` calls are expensive
- 4 concurrent TTS + Whisper + B-roll chains can hit API rate limits
- wall-clock time may not improve meaningfully if external APIs throttle

### Existing blocker to refactor first

Any helper that still assumes `/api/generate` returns JSON must be rewritten first.

`/api/generate` now returns SSE, not a plain JSON response.

This is a blocker for the 4-variant frontend flow.

### If one preview fails

- only that card should fail
- the other three should still render if they succeed

### Rendering

Each card’s render button should only affect that card.

However, actual render execution is still globally serialized because of the backend mutex.

### Downloading

Each card’s download button should only download that variant’s output.

## Validation plan

## Prerequisite step 0

Before implementing this feature, fix any existing TypeScript/runtime drift introduced by earlier changes.

`npm run lint` is required, and if `tsc --noEmit` is used in the repo workflow, it should also pass before the multi-variant refactor is considered stable.

### Code validation

- run `npm run lint`

### Functional validation

Using one test post:

1. Generate rewrite variants
2. Confirm 4 cards appear
3. Confirm Variant 1 has no B-roll in preview
4. Confirm Variants 2-4 have B-roll enabled
5. Confirm Variant 1 and Variant 2 share the same script
6. Confirm Variant 3 and Variant 4 differ from Variant 1/2 and from each other
7. Render each card independently
8. Confirm each card downloads its own MP4

Also verify:

9. Only one render runs at a time
10. Later render clicks become queued, not rejected silently

## Risks

### Main risk

`app/page.tsx` is already very state-heavy.

If this feature is added without restructuring the page state, the UI will become fragile and hard to debug.

### Mitigation

Refactor the page state first around `variantCards`, then wire actions.

### Additional risk: latest.json ambiguity

`app/api/generate/route.ts` currently writes both:

- `public/generated/{variantId}.json`
- `public/generated/latest.json`

With 4 variants, the last completed preview generation wins `latest.json`.

Therefore:

- multi-variant UI must rely on `variantId` files, not `latest.json`
- `latest.json` should be treated as backward-compat only
- the CLI `npm run render` command that reads `latest.json` is non-authoritative for this feature

### Additional risk: variant regeneration mismatch

The per-segment regeneration route must become variant-aware before variant-card inline editing is considered reliable.

First version recommendation:

- keep regeneration tied to the main editor flow only
- do not expose per-card inline regeneration until the route supports `variantId`

## Recommended implementation order

0. Fix any single-stream assumptions and existing TypeScript/runtime drift
1. Refactor client state model
2. Create variant construction logic
3. Implement per-card SSE preview generation
4. Implement client-side render queue
5. Render per-variant cards in UI
6. Add per-variant render/download buttons
7. Validate

## Success criteria

The feature is done when:

- one LinkedIn post creates 4 video variants at once
- variant 1 is best-script/no-B-roll
- variant 2 is the same best script with B-roll on
- variants 3 and 4 are B-roll-on and script-distinct from Variant 1/2 and from each other
- each variant has its own preview
- each variant renders independently
- each variant downloads independently
