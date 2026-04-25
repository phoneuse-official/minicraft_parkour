# Extract Hook Templates

This script converts extracted Instagram references into reusable hook templates.

## Script

- `scripts/extract-hook-templates.mjs:1`

## Input

- `docs/references/instagram-viral-video-references.json:1`

## Outputs

- `docs/references/hook-templates.json:1`
- `docs/references/hook-templates-report.md:1`

## Command

```bash
node scripts/extract-hook-templates.mjs
```

## What it does

- reads extracted reference hooks
- picks two-line opener patterns
- groups them into rough pattern categories
- writes reusable templates for future script tuning

This is the first step toward making the rewrite system learn from your viral references in a structured way.
