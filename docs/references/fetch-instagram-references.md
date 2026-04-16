# Fetch Instagram References

This script reads the prepared batch actor input and runs the Apify Instagram actor for each item.

## Script

- `scripts/fetch-instagram-references.ts:1`

## Inputs

- `docs/references/instagram-apify-input.json:1`

## Output

- `docs/references/instagram-viral-video-references.json:1`

## Required environment variable

- `APIFY_API_TOKEN`

The script now auto-loads from these files if present:

- `.env.local`
- `.env`

## Command

```bash
node scripts/fetch-instagram-references.mjs
```

If `docs/references/instagram-apify-input.json` is missing, the script falls back to reading:

- `docs/references/instagram-viral-video-urls.txt:1`

## What it does

- reads each prepared Instagram actor input
- runs the Apify actor `3C7L8IMQOkq3isV2Y`
- waits for completion
- fetches the dataset output
- normalizes transcript + metrics fields as best effort
- saves one JSON object per source URL

## Important note

The actor output fields may vary, so normalization is defensive.

If a run fails, the output file still gets an entry for that URL with an error in:

- `whyItWorks`
- `raw.error`

This makes batch runs easier to review.
