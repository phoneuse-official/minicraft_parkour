<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This project uses Next.js 16.2.3. APIs, conventions, defaults, and file structure may differ from your training data. Before changing any Next.js code, read the relevant guide in `node_modules/next/dist/docs/` and heed deprecation notices.

Useful local docs for this repo:

- `node_modules/next/dist/docs/01-app/02-guides/ai-agents.md`
- `node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md`
- `node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md`
- `node_modules/next/dist/docs/01-app/02-guides/upgrading/version-16.md`
<!-- END:nextjs-agent-rules -->

# Project Guide

## What This Is

This is a Next.js App Router + Remotion app named `brainrot-video-generator`. It turns a LinkedIn post into a vertical short-form video by extracting or accepting post text, rewriting it into Peter/Stewie dialogue variants, generating TTS, selecting B-roll, previewing in a Remotion Player, and rendering an MP4.

The current supported companies are `interviewcoder` and `cluely`. Company selection controls UI defaults, rewrite prompt context, final CTA, Peter's image folder, generated props, audio filenames, and render output names.

## Commands

- `npm run dev` - Next.js dev server on port 3000.
- `npm run build` - production build and full Next type-check.
- `npm run lint` - ESLint.
- `npx tsc --noEmit` - type-check only.
- `npm run studio` - Remotion Studio for composition debugging.
- `npm run render` - renders the Remotion `Main` composition to `out.mp4` using `Root.tsx` default props.

There are no automated tests in this repo. For code changes, use `npm run lint`, `npx tsc --noEmit`, and `npm run build` as the standard verification set. For render or UI changes, also run the app and manually check the relevant flow.

## Stack

- Next.js 16.2.3, App Router.
- React 19.2.4.
- Remotion 4.0.447.
- TypeScript 5, strict mode.
- Tailwind CSS 4 through `@tailwindcss/postcss`.
- ESLint 9 with `eslint-config-next`.
- Path alias: `@/*` maps to the repo root.

## Layout

- `app/page.tsx` is the main Client Component. It owns company selection, LinkedIn/manual inputs, script variants, previews, render queue state, downloads, and the Remotion Player.
- `app/api/linkedin/extract/route.ts` extracts LinkedIn post data.
- `app/api/linkedin/transform/route.ts` rewrites a post into three viral script variants and appends history.
- `app/api/generate/route.ts` turns a full script into audio, captions, B-roll, and persisted frame-space props.
- `app/api/generate/segment/route.ts` regenerates one edited script by rebuilding the full variant.
- `app/api/render/route.ts` bundles Remotion, syncs generated assets into the bundle, and renders MP4 via SSE progress.
- `app/api/render/file/route.ts` downloads a rendered MP4.
- `app/api/history/route.ts` returns local generation history.
- `config/brand.ts` is the company registry and validation layer.
- `config/characters.ts` defines global speakers and TTS voice config.
- `lib/viralRewrite.ts` builds company-scoped rewrite prompts and enforces brand narrative/CTA.
- `lib/planner.ts`, `lib/broll.ts`, `lib/toFrameSegments.ts`, `lib/audioTiming.ts`, and `lib/parseScript.ts` handle generation planning and data conversion.
- `remotion/Root.tsx` registers the composition and default props for Studio/CLI rendering.
- `remotion/MainComposition.tsx` and `remotion/*Layer.tsx` render the video layers.
- `public/assets/` contains static media. `public/generated/` contains generated JSON, audio, B-roll cache, history, and rendered MP4s.

## Next.js Conventions

- Read the bundled Next docs before changing routing, route handlers, caching, runtime config, metadata, server/client boundaries, or Next config.
- `app/page.tsx` is intentionally a Client Component because it uses state, event handlers, browser APIs, fetch progress, and `@remotion/player`.
- Keep secret-bearing and filesystem logic out of Client Components. Server libraries that touch keys, filesystem, or external APIs should start with `import "server-only";`.
- Route handlers doing filesystem work, external API calls, or long-running work should stay dynamic. Render/download/history/extract/transform routes currently use `export const dynamic = "force-dynamic"`; routes that need Node APIs should use `export const runtime = "nodejs"`.
- Long-running render work belongs in `/api/render`, which already sets `runtime = "nodejs"` and `maxDuration = 600` and streams SSE.

## Company And Artifact Model

- Valid companies are the `CompanyId` union in `config/brand.ts`: `interviewcoder` and `cluely`.
- API routes must validate `companyId` with `getCompanyConfig`. Do not silently fall back to `DEFAULT_COMPANY_ID` for request bodies.
- Validate all variant identifiers with `isSafeVariantId`; current valid shape is lowercase slugs matching `^[a-z0-9-]+$`.
- Use `getCompanyScopedVariantId(companyId, variantId)` before deriving generated filenames.
- `/api/generate` writes props to `public/generated/${companyId}-${variantId}.json` and audio to `public/generated/seg-${companyId}-${variantId}-NNN.mp3`.
- `/api/render` writes MP4s to `public/generated/renders/${companyId}-${variantId}.mp4`.
- Do not reintroduce `latest.json` or repo-root `out-variant-*.mp4` as app render paths.
- Generated artifacts are ignored by git. Do not commit `public/generated/`, `out.mp4`, or `out-*.mp4`.

## Remotion Notes

- `MainCompositionInputProps` must include `fps`, `companyId`, `companyAssetFolder`, and frame-space `segments`.
- When changing `MainCompositionInputProps`, update `remotion/Root.tsx` `DEFAULT_PROPS` in the same change or TypeScript/Remotion Studio will break.
- `CharacterLayer` renders Peter from `assets/${companyAssetFolder}/peter.jpg`; other characters use `assets/${character.imageFile}`.
- `public/assets/interviewcoder/peter.jpg` exists. `public/assets/cluely/peter.jpg` is currently missing, so Cluely preview/render will be blocked until that real asset is added.
- The render route caches the Remotion bundle in `globalThis.__remotionBundleUrl`, then copies `public/generated/` into the bundle before each render so fresh audio, B-roll, and props are available.
- Rendering is single-flight through `globalThis.__remotionIsRendering`; concurrent render requests return `409`.

## Script And Generation Rules

- Supported script syntax per non-empty line:
  - `Peter: spoken text`
  - `Stewie: [asset.jpg] spoken text`
  - `[asset.jpg] spoken text`
  - `spoken text`
  - Wrap manual highlight phrases in `{braces}`.
- `parseScript` extracts manual speaker, manual B-roll, and manual highlights. `planner` infers missing speaker, highlights, and B-roll plan.
- `viralRewrite` enforces 6-12 total lines, Peter/Stewie dialogue, short lines, strong hooks, company payoff before the CTA, and final `company.discountCtaText`.
- B-roll resolution order is manual asset, company asset, reaction clip, image search, then generated image fallback.
- Manual B-roll paths are relative to `public/assets/`.
- Company asset B-roll is selected from `public/assets/${company.assetFolder}` and excludes configured character image filenames.

## External APIs And Env

Use `.env.local` for secrets; see `.env.example`.

- `OPENAI_API_KEY` - rewrite, segment planning, B-roll vision choice, image generation.
- `ELEVENLABS_API_KEY` - ElevenLabs TTS fallback.
- `FISH_API_KEY`, `PETER_FISH_REFERENCE_ID`, `STEWIE_FISH_REFERENCE_ID` - primary Fish Audio TTS voices.
- `APIFY_API_TOKEN` - LinkedIn extraction and Instagram reference scripts.
- `BRAVE_SEARCH_API_KEY`, `SERPAPI_API_KEY` - image search.
- `KLIPY_API_KEY`, `GIPHY_API_KEY` - reaction GIF/MP4 search.

`lib/loadEnv.ts` loads `.env.local` and `.env` for server-side code. Never expose these values to the client.

## Current Gotchas

- `CLAUDE.md`, `docs/research.md`, and `docs/linkedin-to-video-system.md` contain useful history but may describe older CodeWisp, Levels.fyi, `latest.json`, and repo-root render behavior. Verify against the current source before trusting them.
- `config/characters.ts` still lists Peter's `imageFile` as `peter.jpg`; actual Remotion Peter rendering is company-specific through `CharacterLayer`.
- Cluely needs `public/assets/cluely/peter.jpg` before full visual verification is possible.
- Segment regeneration currently rebuilds every segment for the variant, not just the edited line.
- `lib/history.ts` stores history in `public/generated/history.json` and matches updates by company plus source URL or post text.
- `npm run render` uses default props and may fail if referenced default audio files do not exist. The authoritative user flow is preview/render through the Next.js app.

## Editing Guidelines

- Prefer existing patterns and helpers over new abstractions.
- Keep generated output, large media, and local env files out of git.
- Do not import server-only libraries from `app/page.tsx` or other client code.
- Use `/assets/...` URLs in browser/client code. Use `staticFile("assets/...")` in Remotion components.
- Use `Response.json` or `NextResponse.json` consistently with nearby route code.
- Keep comments sparse and focused on non-obvious behavior.
