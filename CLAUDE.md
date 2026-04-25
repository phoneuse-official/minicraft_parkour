# Brainrot Video Generator

A Next.js + Remotion app that turns a LinkedIn post into a vertical short-form video: extract → viral-rewrite → TTS → B-roll → render. Output is a `1080x1920 @ 30fps` MP4 with Peter + Stewie character cutouts, captions, and reactive B-roll.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Next.js dev server on `:3000` |
| `npm run build` | Production build (also runs full type-check) |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | Type-check only |
| `npm run studio` | Remotion Studio for composition debugging |
| `npm run render` | CLI render of `latest.json` to `out.mp4` |

There are no tests in this repo. Treat `lint` + `tsc --noEmit` + `build` as the verification trio.

## Stack

- **Next.js 16.2.3** (App Router) — see `AGENTS.md`; this is *not* the Next.js in your training data. Read `node_modules/next/dist/docs/` before changing routing, caching, or runtimes.
- **React 19.2.4**
- **Remotion 4.0.447** — composition lives in `remotion/`. Renderer requires `runtime = "nodejs"`.
- **TypeScript 5**, **Tailwind 4** (PostCSS plugin), **ESLint 9**.
- Path alias: `@/*` → repo root (see `tsconfig.json`).

## Layout

```
app/
  page.tsx              client component, owns generation/render UI
  api/
    linkedin/extract    LinkedIn URL → structured post (Apify)
    linkedin/transform  post → viral script variants (OpenAI)
    generate            script → audio + B-roll + props JSON
    generate/segment    regenerate one segment
    render              SSE stream that bundles + renders MP4
    render/file         download finished MP4
    history             list previous generations
config/
  brand.ts              BRAND_CONFIG singleton (CodeWisp/InterviewCoder/Cluely context)
  characters.ts         CHARACTERS map (Peter, Stewie) — voices + image files
lib/
  viralRewrite.ts       LLM script rewrite + brand validation
  planner.ts            segment planning (speaker, highlights, B-roll plan)
  broll.ts              B-roll resolution (manual → brand → reaction → search → generated)
  toFrameSegments.ts    seconds → frames conversion for Remotion
  audioTiming.ts        TAIL_PADDING_SEC, INTER_SEGMENT_PAUSE_SEC, AUDIO_FADE_FRAMES
  parseScript.ts        "Speaker: line" parser, manual highlight extraction
  history.ts            history.json read/write
  variant.ts            VideoVariant type + variant config
  elevenlabs.ts | openai.ts | apify.ts | brave.ts | giphy.ts | klipy.ts | serpapi.ts | whisper.ts
                        external API wrappers (all `import "server-only"`)
remotion/
  Root.tsx              registers Composition + DEFAULT_PROPS for Studio
  MainComposition.tsx   layered Sequence per segment
  *Layer.tsx            Background, Audio, Character, BRoll, Caption, Sfx layers
public/
  assets/               static media (peter.png, stewie.png, sfx/, per-brand subfolders)
  generated/            JSON props, audio chunks, B-roll cache, history.json
docs/                   plans + Instagram reference pipeline (see docs/linkedin-to-video-system.md)
scripts/                .ts/.mjs CLIs for Instagram reference ingestion
```

## Conventions

- **Server-only modules**: every `lib/*.ts` that touches secrets, files, or external APIs starts with `import "server-only";`. Never import these from client components.
- **Route handlers**: set `export const runtime = "nodejs"` and `export const dynamic = "force-dynamic"` for any handler doing fs work or hitting the LLM. Long-running endpoints (`/api/render`) also set `export const maxDuration = 600` and stream SSE.
- **Static assets**: client uses `/assets/...`, Remotion uses `staticFile("assets/...")`. Never `import` images.
- **Generated artifacts** live under `public/generated/` and are written by `/api/generate`. The Remotion bundle copies this directory into its own `serveUrl` at render time (`app/api/render/route.ts:100-102`) — new files appear after a fresh render.
- **Comments**: avoid them unless the *why* is non-obvious. Existing code follows this.
- **No emojis** in code or copy unless explicitly requested.

## Gotchas (read before editing)

1. **`BRAND_CONFIG` is a module-level singleton** (`config/brand.ts`). `lib/viralRewrite.ts` and `lib/broll.ts` capture it at import time (e.g. `BRAND_ANGLES = BRAND_CONFIG.contentAngles`, `BRAND_ASSETS_DIR = path.join(...)`). Mutating it at runtime won't propagate. Multi-brand work needs request-scoped config.
2. **Peter currently 404s.** `config/characters.ts` sets Peter's `imageFile` to `"peter.jpg"`, but `public/assets/peter.jpg` doesn't exist (only `peter.png`). The fix is in flight — see `docs/plan.md`.
3. **Render output goes to repo root.** `/api/render` writes `out-${variantId}.mp4` next to `package.json`. These are tracked in git today and are large (50–70 MB each).
4. **`latest.json` is a global pointer.** Both `/api/generate` and `/api/render` use it as a fallback. Switching brand/variant without regenerating reuses stale props.
5. **Audio chunk filenames collide.** `seg-${variantId}-NNN.mp3` does not include any company/brand identity — same `variantId` across brands overwrites.
6. **`/api/render/file` has a path-traversal hole.** It joins `variantId` directly into a filesystem path with no validation. Validate against `^[a-z0-9-]+$` before touching the disk.
7. **Render is single-flight.** `globalThis.__remotionIsRendering` blocks concurrent renders with a `409`. The bundle is cached at `globalThis.__remotionBundleUrl` across requests.
8. **Remotion `DEFAULT_PROPS` in `Root.tsx`** must satisfy the full `MainCompositionInputProps` type. Adding required fields to that type is a tsc-blocking change unless `Root.tsx` is updated in the same commit.
9. **Speaker alternation is enforced.** `lib/viralRewrite.ts` expects Peter on even lines, Stewie on odd lines. The CTA suffix logic at line 415 mutates the model's CTA — be careful changing it.
10. **`docs/references/instagram-viral-video-references.json` is ~1.4 MB.** Don't load it casually.

## External APIs

All keys live in `.env.local` (see `.env.example`):

| Env var | Used by |
| --- | --- |
| `OPENAI_API_KEY` | `lib/openai.ts` — script rewrite, segment planning, B-roll vision pick, image generation |
| `ELEVENLABS_API_KEY` | `lib/elevenlabs.ts` — fallback TTS |
| `FISH_API_KEY` + `PETER_FISH_REFERENCE_ID` + `STEWIE_FISH_REFERENCE_ID` | Primary TTS with cloned voices |
| `APIFY_API_TOKEN` | `lib/apify.ts` — LinkedIn extraction, Instagram reels ingestion |
| `BRAVE_SEARCH_API_KEY` | `lib/brave.ts` — image search |
| `SERPAPI_API_KEY` | `lib/serpapi.ts` — image search fallback |
| `KLIPY_API_KEY` / `GIPHY_API_KEY` | `lib/klipy.ts`, `lib/giphy.ts` — reaction GIF/MP4 |

## Read first when stuck

- `app/page.tsx` — the only page; understands the full UI surface.
- `app/api/generate/route.ts` — orchestrates the pipeline end-to-end.
- `lib/types.ts` — every shape that crosses a boundary.
- `docs/linkedin-to-video-system.md` — current behavior + roadmap.
- `docs/plan.md` + `docs/research.md` — active multi-company refactor.
