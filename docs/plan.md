# Multi-Company Support Plan

## Scope

Implement top-level company selection for InterviewCoder and Cluely. The selector controls brand rewrite prompts, final CTA, Peter's image, generated preview props, render output, and UI defaults.

Do not implement until this plan is reviewed.

## Requirements

- Add a company selector section at the top of the page.
- Initial companies: `interviewcoder` and `cluely`.
- For InterviewCoder, Peter must use `public/assets/interviewcoder/peter.jpg`.
- For Cluely, Peter must use `public/assets/cluely/peter.jpg`.
- InterviewCoder final CTA must use `interviewpeter20` for 20% discount.
- Cluely final CTA must use `cluelypeter20` for 20% discount.
- Generated scripts, previews, and renders must consistently use the selected company.
- API calls must pass an explicit `companyId`; route handlers must return `400` for missing or invalid company IDs.
- Generated JSON, audio chunks, and MP4 files must be company-scoped so one company cannot overwrite another company's artifacts.
- Render calls must pass an explicit validated `variantId`; do not keep the old implicit `latest` fallback.

## Phase 1: Company Registry

Replace the singleton `BRAND_CONFIG` model with a company registry in `config/brand.ts`.

Planned changes:

- Add `CompanyId = "interviewcoder" | "cluely"`.
- Add `COMPANY_CONFIGS`.
- Add `DEFAULT_COMPANY_ID = "interviewcoder"`.
- Use `DEFAULT_COMPANY_ID` for UI initialization and tests only, not as an API fallback for missing request fields.
- Add validation and lookup helpers.
- Move UI defaults into each company config, including default script, default manual post, and default LinkedIn URL.
- Configure `discountCode` as required for both companies.
- Configure `assetFolder` as `interviewcoder` and `cluely`.
- Do not keep CodeWisp in the active registry unless explicitly requested later.
- Add company-specific bridge and solution language fields so the rewrite layer does not reuse CodeWisp/game-tool phrasing.
- Write fresh `integrationExample[]` dialogue for InterviewCoder and Cluely. Do not reuse the current CodeWisp game-pitch example lines.

Suggested fields:

```ts
bridgeLines: string[];
productSolutionLines: string[];
productHookLine: string;
discountCtaText: string;
```

CTA field decision:

- Remove `ctaLine`, `ctaSuffix`, `primaryCtaText`, and `followCtaText` from the active rewrite contract unless a later UI need requires them.
- Keep one authoritative `discountCtaText` per company for the final spoken CTA.
- The final generated script line must use `discountCtaText`.
- Do not append a generic suffix to model-provided CTAs. This replaces the current `variant.cta + ctaSuffix` behavior.
- Other action language can appear earlier in the script only if it is part of the company-specific bridge or solution examples.

Reasoning:

Request-scoped lookup avoids global mutable state and makes simultaneous requests for different companies safe. Keeping the union to `interviewcoder | cluely` also prevents dead CodeWisp defaults from leaking into the UI or prompts.

## Phase 2: Client Company Selector

Update `app/page.tsx` to own selected company state.

Planned changes:

- Add a top section above the current header with selectable company buttons or tabs.
- Default to `interviewcoder`.
- Derive `activeCompany` from `COMPANY_CONFIGS[selectedCompanyId]`.
- Replace hardcoded CodeWisp defaults with `activeCompany.defaultScript`, `activeCompany.defaultManualPost`, `activeCompany.defaultLinkedinUrl`, `activeCompany.defaultAuthor`, and `activeCompany.defaultCompany`.
- Show current company, asset folder, and discount code in the existing configured-for badge.
- Send `companyId` in requests to transform, generate, segment regeneration, render, and download links.
- On company switch, reset generated previews, render states, rewrite state, and the manual defaults so stale company output is not reused.

Reasoning:

The selector is interactive state, so keeping it inside the existing Client Component matches the installed Next.js Server/Client Component guidance.

## Phase 3: Rewrite API and Brand Prompting

Update rewrite request types and server code to use selected company.

Planned changes:

- Add required `companyId: CompanyId` to `ViralRewriteRequest`.
- In `app/api/linkedin/transform/route.ts`, validate `companyId` with `getCompanyConfig`.
- Return `400` if `companyId` is missing or invalid. Do not silently fall back to `DEFAULT_COMPANY_ID`.
- Change `rewriteLinkedinPostToViralScripts` to accept a `company` parameter.
- Replace `BRAND_CONFIG` references in `lib/viralRewrite.ts` with request-scoped company data.
- Remove module-load brand capture such as `const BRAND_ANGLES = BRAND_CONFIG.contentAngles`; derive angles from the request company inside the rewrite path.
- Rename `textMentionsBrand` to `textMentionsCompany` and update callers in `lib/viralRewrite.ts`.
- Change final CTA generation so both configured companies always end with `company.discountCtaText`.
- Remove the old conditional final CTA choice among discount, primary, and follow CTAs.
- Remove the old `ctaSuffix` append path so the model cannot produce mixed or duplicated CTAs.
- Update brand validation helpers to use company aliases and company-specific terms.
- Replace hardcoded CodeWisp/game-domain bridge logic with company-specific bridge and solution lines.
- Remove or parameterize prompt lines that mention engine pain, playable games, prompt-to-game, browser games, game creation, and YC unless the selected company config explicitly says to use them.
- Feed the model company-specific `integrationExample[]` lines for in-context examples.

Reasoning:

This is the highest-risk area because `lib/viralRewrite.ts` currently has many singleton references and several CodeWisp-specific game-building assumptions. A name swap is insufficient; InterviewCoder and Cluely need company-native bridge, solution, hook, and CTA language.

## Phase 4: Generate API, B-Roll, and Generated Props

Make generation company-aware.

Planned changes:

- Add required `companyId: CompanyId` to generate and segment regeneration request bodies.
- Validate company in both routes.
- Return `400` if `companyId` is missing or invalid.
- Include selected company in `GenerateResponse` or pass it into `toFrameSegments`.
- Update `MainCompositionInputProps` with `companyId` and `companyAssetFolder`.
- Update `lib/broll.ts` so brand asset directory is computed from the request company, not module-level `BRAND_CONFIG`.
- Update `resolveBrollForSegment` to receive company config.
- Exclude any filename matching `CHARACTERS[*].imageFile` from `listBrandAssets()` so character images cannot be selected as B-roll overlays.
- Store generated props using a company-aware key such as `interviewcoder-variant-1.json` and `cluely-variant-1.json`.
- Prefix generated audio chunks with company identity too, for example `seg-interviewcoder-variant-1-000.mp3`, or make the `variantId` itself company-scoped before deriving all filenames.
- Stop writing and consuming `latest.json`. The four-variant flow already has explicit variant IDs; the legacy single preview should use an explicit company-scoped variant ID such as `single-preview`.

Reasoning:

Company-aware generated files prevent one company selector state from overwriting another company's preview/render inputs. Audio files must be included in the namespace; otherwise Cluely `variant-1` can overwrite InterviewCoder `variant-1` audio even if the JSON filenames differ.

## Phase 5: Remotion Peter Asset Resolution

Update Remotion composition props and character rendering.

Planned changes:

- Pass `companyAssetFolder` from `MainComposition` to `CharacterLayer`.
- In `CharacterLayer`, use `assets/${companyAssetFolder}/peter.jpg` only for Peter.
- Keep non-Peter characters on the global character asset path, so Stewie remains `assets/stewie.png`.
- Update `remotion/Root.tsx` default props to include default company metadata.
- Set `DEFAULT_PROPS.companyId = DEFAULT_COMPANY_ID`.
- Set `DEFAULT_PROPS.companyAssetFolder = COMPANY_CONFIGS[DEFAULT_COMPANY_ID].assetFolder`.

Reasoning:

This directly satisfies the Peter image requirement without duplicating all character config per company. Adding default company metadata to `Root.tsx` prevents `MainCompositionInputProps` type errors and keeps Remotion Studio usable without calling the Next.js API first.

## Phase 6: Render and Download Routes

Make render routes read and write company-aware files.

Planned changes:

- Accept `companyId` in `/api/render`.
- Compute the generated props filename from `companyId` and `variantId`.
- Validate `companyId` against `COMPANY_CONFIGS`.
- Require `variantId`; do not default to `latest`.
- Validate `variantId` with a strict allowlist or `/^[a-z0-9-]+$/` before using it in filesystem paths.
- Write output to `public/generated/renders/${companyId}-${variantId}.mp4` instead of repo-root `out-*.mp4`.
- Before calling `renderMedia`, run `await mkdir(path.dirname(outputPath), { recursive: true })` so first render after a clean checkout does not fail.
- Accept `companyId` in `/api/render/file`.
- Validate both `companyId` and `variantId` in `/api/render/file` before reading from disk.
- Return validation failures with the existing JSON shape, for example `Response.json({ error: "..." }, { status: 400 })`.
- Download from the matching company-aware output path under `public/generated/renders/`.
- Update frontend render and download calls to include both `companyId` and `variantId`.
- Remove code paths that consume `latest.json`.
- Delete tracked repo-root render artifacts with `git rm out-variant-*.mp4 out.mp4` where present.
- Add `out-*.mp4` and `public/generated/renders/` to `.gitignore`.

Reasoning:

Without this, switching company can download or overwrite a render produced for a different company. Validating path inputs also fixes the existing query-param path traversal risk in `/api/render/file`.

## Phase 7: History

Persist selected company in generation history.

Planned changes:

- Add `companyId` to `HistoryEntry`.
- Pass company into `appendHistoryEntry` and `updateHistorySelection`.
- Match updates by `(companyId AND sourceUrl)` or `(companyId AND postText)`, not just source URL or post text.
- Implement matcher shape as `entry.companyId === companyId && ((sourceUrl && entry.sourceUrl === sourceUrl) || (postText && entry.postText === postText))`.

Reasoning:

The same LinkedIn post may be reused for both companies. History must preserve which brand each output was generated for.

## Phase 8: Assets

Validate required company assets.

Planned changes:

- Keep `public/assets/interviewcoder/peter.jpg`.
- Add `public/assets/cluely/`.
- Add or require `public/assets/cluely/peter.jpg`.
- Optionally add `.gitkeep` in `public/assets/cluely/` if the real image is not available yet, but preview/render for Cluely will need a real `peter.jpg`.

Current blocker:

- `public/assets/cluely/peter.jpg` is missing in the inspected tree.
- Cluely preview/render verification is blocked until the real `public/assets/cluely/peter.jpg` is provided.

## Phase 9: Verification

Run automated checks:

```bash
npm run lint
npx tsc --noEmit
npm run build
```

Manual checks:

- Load the page and confirm the company selector appears above the current header.
- Select InterviewCoder and generate scripts.
- Confirm generated final CTA includes `interviewpeter20`.
- Confirm preview Peter resolves from `public/assets/interviewcoder/peter.jpg`.
- Render and download an InterviewCoder variant.
- Select Cluely and generate scripts.
- Confirm generated final CTA includes `cluelypeter20`.
- Confirm preview Peter resolves from `public/assets/cluely/peter.jpg`.
- Render and download a Cluely variant.
- If `public/assets/cluely/peter.jpg` is still missing, mark Cluely preview/render verification as blocked and verify only the request-scoped config, CTA, and generated artifact naming.
- Confirm generated files and output videos do not overwrite the other company's files.
- Confirm generated audio files do not overwrite the other company's audio files.
- Confirm no render path consumes `latest.json`.
- Confirm `public/generated/renders/${otherCompany}-*.mp4` files are not consumed after switching company.
- Confirm character image filenames from `CHARACTERS[*].imageFile` are not selected as company B-roll.
- Confirm `/api/render/file` rejects invalid `companyId` and path-like `variantId` values.

## Proposed File Touch List

- `config/brand.ts`
- `lib/types.ts`
- `lib/viralRewrite.ts`
- `lib/broll.ts`
- `lib/toFrameSegments.ts`
- `lib/history.ts`
- `.gitignore`
- `app/page.tsx`
- `app/api/linkedin/transform/route.ts`
- `app/api/generate/route.ts`
- `app/api/generate/segment/route.ts`
- `app/api/render/route.ts`
- `app/api/render/file/route.ts`
- `remotion/MainComposition.tsx`
- `remotion/CharacterLayer.tsx`
- `remotion/Root.tsx`
- repo-root `out-variant-*.mp4` and `out.mp4` tracked artifacts, if present, for deletion
- `public/assets/cluely/peter.jpg` if provided

Checked likely no-op:

- `remotion/index.ts` only calls `registerRoot(RemotionRoot)` and does not reference props or defaults directly.

## Review Decisions Needed

- Provide or confirm the path for `public/assets/cluely/peter.jpg`.
- Confirm exact CTA wording:

```text
Use interviewpeter20 for 20% discount.
Use cluelypeter20 for 20% discount.
```

Alternative wording with company names:

```text
Use interviewpeter20 for 20% off on InterviewCoder.
Use cluelypeter20 for 20% off on Cluely.
```
