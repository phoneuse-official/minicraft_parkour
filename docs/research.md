# Multi-Company Support Research

## Goal

Make the video generator support multiple companies from a top-of-page selector. The requested initial companies are:

- `interviewcoder`
- `cluely`

Company selection must control:

- Script rewrite brand context.
- Final CTA discount code.
- Peter's default image asset.
- UI defaults and displayed configured company.
- Generated preview and render props.

## Installed Framework Notes

This project uses `next@16.2.3` and React 19. I checked the installed docs in `node_modules/next/dist/docs/` before planning changes, per `AGENTS.md`.

Relevant docs reviewed:

- `01-app/01-getting-started/05-server-and-client-components.md`
- `01-app/01-getting-started/15-route-handlers.md`
- `01-app/01-getting-started/02-project-structure.md`
- `01-app/02-guides/multi-tenant.md`

Key implications:

- `app/page.tsx` is already a Client Component via `"use client"`, which is appropriate for a company selector because the page uses React state, event handlers, browser APIs, and the Remotion `Player`.
- API endpoints are App Router Route Handlers under `app/api/**/route.ts`. `POST` and `PATCH` handlers are not cached by default, and the current `export const dynamic = "force-dynamic"` usage is compatible with per-request company selection.
- Filesystem work in route handlers and Remotion rendering require the Node.js runtime. Existing render routes already set `runtime = "nodejs"`.
- `public/` is the correct top-level folder for static assets. Remotion resolves those assets through `staticFile("assets/...")`.

## Current Brand Model

The codebase is currently single-brand at runtime.

Important files:

- `config/brand.ts`
- `app/page.tsx`
- `app/api/linkedin/transform/route.ts`
- `app/api/generate/route.ts`
- `app/api/generate/segment/route.ts`
- `lib/viralRewrite.ts`
- `lib/broll.ts`
- `lib/types.ts`
- `remotion/MainComposition.tsx`
- `remotion/CharacterLayer.tsx`
- `app/api/render/route.ts`
- `app/api/render/file/route.ts`

Current behavior:

- `config/brand.ts` exports one singleton `BRAND_CONFIG`.
- The singleton currently describes `CodeWisp`, not `InterviewCoder` or `Cluely`.
- `app/page.tsx` imports the singleton and uses it for default manual author/company and header display.
- `lib/viralRewrite.ts` imports the singleton and uses it throughout prompt construction, validation, brand payoff insertion, and CTA generation.
- `lib/viralRewrite.ts` also captures `BRAND_CONFIG.contentAngles` into `BRAND_ANGLES` at module load time, so this must be removed from the import-time path.
- Several rewrite helpers contain CodeWisp/game-domain wording beyond simple brand-name substitution, including engine pain, prompt-to-game, playable browser games, and YC/game-creation bridge language.
- `lib/broll.ts` imports the singleton and computes `BRAND_ASSETS_DIR` once at module load time.
- API request bodies do not carry a `companyId`.
- Generated Remotion props do not include selected company or brand asset folder.

Conclusion: multi-company support should not be added by mutating the singleton. It should be request-scoped so concurrent requests for different companies do not cross-contaminate prompts, b-roll, generated props, or prompt examples. The rewrite refactor must replace CodeWisp-specific bridge and solution ladders, not only swap names.

## Current Asset Model

Tracked company-relevant assets found:

- `public/assets/interviewcoder/peter.jpg`
- `public/assets/codewisp/peter.jpg`
- `public/assets/stewie.png`
- `public/assets/peter.png`

Missing asset:

- `public/assets/cluely/peter.jpg` does not exist in the current tree.

Peter rendering issue:

- `config/characters.ts` sets Peter's `imageFile` to `peter.jpg`.
- `remotion/CharacterLayer.tsx` resolves all character images as `assets/${character.imageFile}`.
- There is no tracked `public/assets/peter.jpg`.
- This means Peter currently resolves to `assets/peter.jpg`, not `assets/interviewcoder/peter.jpg` or `assets/cluely/peter.jpg`.

Conclusion: Peter's asset path needs to become company-aware, while Stewie can remain globally resolved from `public/assets/stewie.png`. The missing top-level `peter.jpg` is also a current live render/preview bug.

## Current Rewrite Flow

`app/page.tsx` calls `/api/linkedin/transform` with:

- `post`
- `mode`
- `intensity`

`app/api/linkedin/transform/route.ts` calls `rewriteLinkedinPostToViralScripts(post, mode, intensity)`.

`lib/viralRewrite.ts` uses `BRAND_CONFIG` in:

- Brand mention detection.
- Brand payoff validation.
- Brand bridge lines.
- Product solution lines.
- Final CTA creation.
- Prompt construction.
- Retry guidance.
- Content angles and examples.

Current CTA logic:

- If `BRAND_CONFIG.discountCode` is present and the haystack contains discount-related terms, it returns `Use ${discountCode} for 20% off on ${brandName}`.
- Otherwise, it may return primary CTA or follow CTA.

Requested CTA behavior:

- InterviewCoder last CTA must use `interviewpeter20` for 20% discount.
- Cluely last CTA must use `cluelypeter20` for 20% discount.

Conclusion: for these two companies, final CTA should be deterministic and brand-config-driven, not conditional on whether the source post mentions pricing or discount.

## Current Generate and Render Flow

Generate flow:

- `app/page.tsx` calls `/api/generate`.
- `/api/generate` parses script, plans segments, creates speech, transcribes timings, resolves b-roll, writes `public/generated/{variantId}.json` and `public/generated/latest.json`.
- The client receives a `GenerateResponse` and converts it to frame props via `toFrameSegments`.

Render flow:

- `app/page.tsx` calls `/api/render` with optional `variantId`.
- `/api/render` loads `public/generated/${variantId}.json`.
- It renders `out-${variantId}.mp4`.
- `/api/render/file` downloads `out-${variantId}.mp4`.

Risks for multi-company:

- `variant-1.json`, `latest.json`, and `out-variant-1.mp4` are shared across all companies.
- `seg-${variantId}-NNN.mp3` audio files are also shared across all companies.
- Switching company and rendering without regeneration can use stale props.
- Generated props do not currently carry company metadata, so Remotion cannot know which Peter image to use.
- `/api/render/file` currently uses an unvalidated `variantId` query parameter in a filesystem path; adding company-scoped render paths should also validate `companyId` and `variantId`.

Conclusion: generated props, audio files, and render output storage need a company-aware key, or at minimum props must embed company asset folder and UI must reset state on company switch. A company-aware storage key is safer and should apply to every generated artifact, not just JSON and MP4 files.

## History Model

`lib/history.ts` stores generated rewrite history in `public/generated/history.json`.

Current `HistoryEntry` does not include company identity.

Conclusion: history should store `companyId` so later review or resume behavior can distinguish InterviewCoder and Cluely outputs.

## Recommended Architecture

Add a request-scoped company registry:

```ts
export type CompanyId = "interviewcoder" | "cluely";

export type CompanyConfig = {
  id: CompanyId;
  name: string;
  mentionAliases: string[];
  defaultAuthor: string;
  defaultCompany: string;
  followHandle: string;
  discountCode: string;
  assetFolder: string;
  defaultLinkedinUrl: string;
  defaultScript: string;
  defaultManualPost: string;
  productDescription: string;
  voiceDescription: string;
  contentAngles: string[];
  contentFocusInstruction: string;
  bridgeLines: string[];
  productSolutionLines: string[];
  productHookLine: string;
  discountCtaText: string;
  integrationExample: string[];
};
```

Add helpers:

```ts
export const COMPANY_CONFIGS: Record<CompanyId, CompanyConfig>;
export const DEFAULT_COMPANY_ID: CompanyId = "interviewcoder";
export function isCompanyId(value: unknown): value is CompanyId;
export function getCompanyConfig(value: unknown): CompanyConfig;
export function textMentionsCompany(text: string, company: CompanyConfig): boolean;
```

Request bodies should include `companyId` for:

- `/api/linkedin/transform`
- `/api/generate`
- `/api/generate/segment`
- `/api/render`
- `/api/render/file`

`companyId` should be required in internal request types. Route handlers should return `400` for missing or invalid values instead of silently falling back to the default company.

Render requests should also require an explicit, validated `variantId`. The old implicit `latest` render fallback should be removed instead of kept as a partially-supported convenience path.

Generated props should include enough company data for Remotion:

```ts
export type MainCompositionInputProps = {
  fps: 30;
  companyId: CompanyId;
  companyAssetFolder: string;
  segments: FrameSegment[];
};
```

Remotion should pass company asset folder into `CharacterLayer`:

```tsx
<CharacterLayer
  speaker={seg.speaker}
  companyAssetFolder={companyAssetFolder}
/>
```

Peter image path:

```ts
speaker === "peter"
  ? `assets/${companyAssetFolder}/peter.jpg`
  : `assets/${character.imageFile}`
```

## Open Questions

- The current repo does not contain `public/assets/cluely/peter.jpg`. Should implementation create the folder with a placeholder, or will the real image be added before coding?

Resolved planning decision:

- Do not keep CodeWisp in the active company registry unless the user explicitly re-adds it.
