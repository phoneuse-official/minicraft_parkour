# Extract Dialogue Templates

This script extracts reusable dialogue pacing templates from Instagram references.

## Script

- `scripts/extract-dialogue-templates.mjs:1`

## Input

- `docs/references/instagram-viral-video-references.json:1`

## Outputs

- `docs/references/dialogue-templates.json:1`
- `docs/references/dialogue-templates-report.md:1`

## Command

```bash
node scripts/extract-dialogue-templates.mjs
```

## What it does

- reads extracted transcripts
- takes strong short dialogue sequences
- records line count and average words per line
- creates reusable pacing references for the script generator
