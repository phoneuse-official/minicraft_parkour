# What You Should Do Next

## Step 1

Make sure your Instagram URLs are in:

- `docs/references/instagram-viral-video-urls.txt:1`

## Step 2

Build the Apify input file:

```bash
node scripts/build-instagram-apify-input.mjs
```

## Step 3

Run the Instagram extractor. It auto-loads `APIFY_API_TOKEN` from `.env.local` or `.env` if present:

```bash
node scripts/fetch-instagram-references.mjs
```

## Step 4

Generate the analysis report:

```bash
node scripts/analyze-instagram-references.mjs
```

## Step 5

Review these files:

- `docs/references/instagram-viral-video-references.json:1`
- `docs/references/viral-patterns-report.md:1`

## Step 6

Extract reusable hook templates:

```bash
node scripts/extract-hook-templates.mjs
```

Then review:

- `docs/references/hook-templates.json:1`
- `docs/references/hook-templates-report.md:1`

## Step 7

Extract reusable dialogue pacing templates:

```bash
node scripts/extract-dialogue-templates.mjs
```

Then review:

- `docs/references/dialogue-templates.json:1`
- `docs/references/dialogue-templates-report.md:1`

## Step 8

From your side, keep collecting:

- more viral reference videos
- better Levels.fyi LinkedIn posts
- better Levels.fyi screenshots for B-roll
- examples of scripts you like vs dislike

## Step 9

Send me the extracted references or keep them in the repo, and I can help you:

- identify the best hook formats
- extract reusable viral patterns
- adapt those patterns into Levels.fyi Peter/Stewie scripts
- improve script relevance without losing retention

## Practical priority

If you only do three things now, do these:

1. run the extraction pipeline
2. review the viral patterns report
3. collect Levels.fyi screenshots for future B-roll improvements
