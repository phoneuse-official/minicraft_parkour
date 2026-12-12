# Minicraft Parkour

Turn a text post into a vertical, short-form "brainrot" video: two characters
(Peter and Stewie) talk through the idea over a parkour gameplay background,
with word-level captions, reaction B-roll and sound effects.

Built with Next.js (App Router), [Remotion](https://www.remotion.dev) and
TypeScript.

## What it does

1. **Source** – paste a LinkedIn post URL or raw text, or pull candidates from
   the discovery queue (Reddit, X, LinkedIn and web search).
2. **Script** – an LLM rewrites the post into several short Peter/Stewie
   dialogue variants, scoped to a brand's facts, guardrails and call to action.
3. **Voice** – each line is voiced with Fish Audio (ElevenLabs as fallback) and
   transcribed with Whisper for word-level caption timing.
4. **B-roll** – each line gets a visual: manual asset, brand asset, local
   B-roll library, reaction GIF (Giphy/Klipy), image search (Brave/SerpAPI) or
   an AI-generated image.
5. **Render** – preview in the Remotion Player, then render a 1080×1920 MP4.

An optional production pipeline (`npm run auto:produce`, `npm run workers`)
runs discovery → script → render → Google Drive upload unattended. Both talk to
the running app (`http://127.0.0.1:3000` by default), so start `npm run dev`
first.

## Requirements

- Node.js 20+
- `ffmpeg` and `ffprobe` on your `PATH`
- API keys for the services you use (see below). At minimum: OpenAI, and Fish
  Audio or ElevenLabs.

## Quick start

```bash
git clone https://github.com/phoneuse-official/minicraft_parkour.git
cd minicraft_parkour
npm install
cp .env.example .env.local   # fill in your keys
npm run dev                  # http://localhost:3000
```

Pick a brand, paste a post, generate the script variants, then generate and
render a video from the main page. The discovery queue lives at `/discovery`.

## Configuration

All secrets go in `.env.local` (git-ignored); `.env.example` lists every
supported variable.

| Variable | Used for |
| --- | --- |
| `OPENAI_API_KEY` | Script rewrite, segment planning, B-roll selection, image generation, Whisper |
| `XAI_API_KEY`, `ANTHROPIC_API_KEY` | Optional alternative script models |
| `FISH_API_KEY`, `PETER_FISH_REFERENCE_ID`, `STEWIE_FISH_REFERENCE_ID` | Primary text-to-speech voices |
| `ELEVENLABS_API_KEY` | Text-to-speech fallback |
| `APIFY_API_TOKEN` | LinkedIn/X extraction and Instagram reference scripts |
| `BRAVE_SEARCH_API_KEY`, `SERPAPI_API_KEY` | Image search for B-roll |
| `GIPHY_API_KEY`, `KLIPY_API_KEY` | Reaction GIF/MP4 search |
| `GENERATED_DIR` | Output folder for audio, B-roll, props and renders (default `~/Movies/InterviewPeterTool`) |
| `NEXT_PUBLIC_SUPABASE_URL` | Optional Supabase project hosting the `Parkour_background_videos` bucket; without it the bundled `public/assets/background.mp4` is used |
| `GOOGLE_DRIVE_*` | Optional upload of finished renders to Google Drive |

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the app on port 3000 |
| `npm run build` | Production build and type-check |
| `npm run lint` | ESLint |
| `npm run studio` | Open Remotion Studio to debug the composition |
| `npm run render` | Render the default composition to `out.mp4` |
| `npm run auto:produce -- --company=<id>` | Run the unattended discovery-to-render pipeline once |
| `npm run workers` | Start the long-running production workers |
| `npm run probe:backgrounds` | Index videos in `public/assets/backgrounds/` into `config/backgroundVideos.generated.ts` |

## Project layout

```
app/          Next.js pages and API routes (generate, render, discovery, publishing)
config/       Brand registry, characters/voices, discovery sources, background videos
lib/          Script planning, TTS, B-roll resolution, discovery, production queue
remotion/     Video composition and layers (background, characters, captions, B-roll, audio)
scripts/      CLI tools: auto-produce, workers, scrapers, reference analysis
public/assets Static media: characters, brand assets, reactions, SFX, B-roll library
docs/         Design notes and research
```

## Adding your own brand

Brands are defined in `config/brand.ts` (facts, guardrails, CTA, B-roll style)
with discovery sources in `config/discoverySources.ts` and assets in
`public/assets/<brand-id>/`. See
[`docs/new-company-onboarding.md`](docs/new-company-onboarding.md) for the full
checklist.

## Contributing

Issues and pull requests are welcome. Before opening a PR, run:

```bash
npm run lint && npx tsc --noEmit && npm run build
```

`AGENTS.md` documents the architecture and conventions in more detail.

## License

The source code is released under the [MIT License](LICENSE).

Third-party media in `public/assets/` (character art, reaction GIFs and clips,
background footage) and the brand names in `config/brand.ts` belong to their
respective owners and are included for demonstration only; they are not covered
by the MIT License. Replace them with assets you have the rights to before
publishing videos.
