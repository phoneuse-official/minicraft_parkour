# Instagram Reference Ingestion Plan

## Goal

Use viral Instagram reel URLs as style references.

For each reference video, we want to extract:

- transcript
- hook structure
- pacing clues
- engagement metrics
- retention-relevant style patterns

Then we will use those references to improve:

- hook generation
- dialogue pacing
- Peter/Stewie contrast
- CTA placement
- overall short-form script quality

## URL input file

Put all Instagram URLs here:

- `docs/references/instagram-viral-video-urls.txt:1`

Use one URL per line.

## Your Apify actor

You shared this actor setup:

- Actor ID: `3C7L8IMQOkq3isV2Y`

It appears to support:

- single Instagram post / reel URL via `instagramUrl`
- channel/reels scraping via `channelUsername`
- transcript-related fields
- metrics and video metadata

## Recommended workflow

### Phase 1: collect references

You gather a list of the most viral Peter/Stewie-style or similar short-form videos and place them in:

- `docs/references/instagram-viral-video-urls.txt:1`

### Phase 2: extract transcripts + metrics

For each URL, run the Apify actor and save:

- URL
- transcript
- likes / comments / views if available
- duration
- posting account
- date

### Phase 3: label why each one worked

For each extracted reference, we should add labels like:

- strongest hook pattern
- conflict type
- pacing speed
- emotional tone
- CTA presence
- whether it is adaptable to Levels.fyi content

### Phase 4: use references in generation

Once enough references exist, we can:

- build a style library
- derive hook templates from top-performing reels
- tune Peter/Stewie dialogue rhythm using real viral examples
- improve script scoring using patterns seen in strong reference videos

## Best way to store extracted references

Once we start extracting them, I recommend saving them in a structured file like:

- `docs/references/instagram-viral-video-references.json`

Suggested shape:

```json
[
  {
    "id": "ig-ref-001",
    "url": "https://www.instagram.com/p/DS46KJNjva9/",
    "account": "example_account",
    "durationSec": 28,
    "views": 1200000,
    "likes": 89000,
    "comments": 2100,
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
      "high conflict immediately",
      "clean curiosity gap",
      "short lines"
    ],
    "adaptableToLevelsFyi": true
  }
]
```

## My recommendation

Yes — I think this is a very good idea.

It will help if we use the viral videos as:

- style references
- pacing references
- hook references
- structure references

It should not be used to directly copy specific creators.

## Best kind of reference videos to collect

Prefer videos that have:

- strong first 2 lines
- fast emotional conflict
- short, caption-friendly lines
- very obvious pacing
- clear escalation
- endings with payoff or CTA

## What you should do next

1. Fill `docs/references/instagram-viral-video-urls.txt:1`
2. Send me the list or keep adding to it
3. I can then help you build the extraction + analysis pipeline around your Apify actor

If you want, I can next create the JSON schema file for extracted Instagram references too.
