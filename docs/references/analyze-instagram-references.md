# Analyze Instagram References

This script reads extracted Instagram references and produces a simple report.

## Script

- `scripts/analyze-instagram-references.mjs:1`

## Input

- `docs/references/instagram-viral-video-references.json:1`

## Output

- `docs/references/viral-patterns-report.md:1`

## Command

```bash
node scripts/analyze-instagram-references.mjs
```

## What it gives you

- total extracted references
- extraction success rate
- average duration
- average hook line length
- common hook tokens
- common script tokens
- example strong hooks

This is the first layer of analysis before deeper pattern mining.
