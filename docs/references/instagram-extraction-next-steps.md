# Instagram Extraction Next Steps

You already added the source URLs in:

- `docs/references/instagram-viral-video-urls.txt:1`

The next step is to extract transcript + metrics for each one and save them in:

- `docs/references/instagram-viral-video-references.json:1`

## Recommended output fields

For each Instagram reference video, try to store:

- `id`
- `url`
- `account`
- `durationSec`
- `views`
- `likes`
- `comments`
- `shares` if available
- `transcript`
- `hook`
- `pattern`
- `whyItWorks`
- `adaptableToLevelsFyi`

## Suggested object shape

```json
{
  "id": "ig-ref-001",
  "url": "https://www.instagram.com/reel/DNsb-9WUkfq/",
  "account": "example_account",
  "durationSec": 25,
  "views": 1200000,
  "likes": 82000,
  "comments": 1900,
  "shares": null,
  "transcript": [
    "Peter: ...",
    "Stewie: ..."
  ],
  "hook": [
    "Peter: ...",
    "Stewie: ..."
  ],
  "pattern": "argument",
  "whyItWorks": [
    "strong conflict in line one",
    "clear curiosity gap",
    "fast pacing"
  ],
  "adaptableToLevelsFyi": true
}
```

## What you should do from your side

Use your Apify actor to extract each URL from:

- `docs/references/instagram-viral-video-urls.txt:1`

Then paste the results into:

- `docs/references/instagram-viral-video-references.json:1`

## What I can do next after that

Once the extracted references are in JSON, I can help you:

1. classify the strongest hook patterns
2. detect recurring viral script structures
3. build hook templates from the best references
4. improve Peter/Stewie script generation using those patterns
5. rank which references are best for Levels.fyi adaptation

## Best priority when labeling references

If you do not want to label everything, at least add:

- `hook`
- `pattern`
- `whyItWorks`

Those three are the most useful fields for improving script generation.
