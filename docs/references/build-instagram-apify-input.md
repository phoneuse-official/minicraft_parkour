# Build Instagram Apify Input

Use this helper to convert:

- `docs/references/instagram-viral-video-urls.txt:1`

into a structured JSON file for your Apify actor.

## Command

```bash
node scripts/build-instagram-apify-input.mjs
```

## Default output

The script writes to:

- `docs/references/instagram-apify-input.json:1`

## Custom paths

You can also pass custom source and output paths:

```bash
node scripts/build-instagram-apify-input.mjs path/to/source.txt path/to/output.json
```

## What it does

- reads one Instagram URL per line
- ignores blank lines
- ignores `#` comments
- validates that the line looks like an Instagram URL
- creates one actor input object per URL

## Important note

This helper prepares the batch input file only.

It does not call Apify directly yet.

If you want, I can next add deeper classification on top of the extracted output.
