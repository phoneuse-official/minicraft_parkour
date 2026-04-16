# Viral Script Reference Template

Use this file format to collect viral Minecraft parkour / brainrot-style scripts that we can use as style references.

Important:

- Use these as pacing and structure references, not for direct copying.
- The goal is to learn what makes videos retain attention.
- The best references are short, punchy, and easy to caption.

## What to collect

For each reference, try to include:

- source link
- hook
- full script or best-effort transcript
- topic pattern
- estimated duration
- why it works
- what specifically is strong about the hook
- whether it feels too generic, too slow, or too copyable

## Recommended categories

Use one of these values for `pattern` when possible:

- `shock`
- `argument`
- `mistake`
- `confession`
- `contrarian`
- `salary-surprise`
- `career-myth`
- `reveal`
- `story-loop`
- `rage-bait`

## JSON format

Store references in a JSON array like this:

```json
[
  {
    "id": "ref-001",
    "source": "https://example.com/video/123",
    "title": "Short internal title",
    "pattern": "shock",
    "durationSec": 28,
    "hook": [
      "Peter: Wait, you are telling me this guy fumbled a six-figure offer?",
      "Stewie: Yes, because apparently reading the compensation breakdown was too challenging."
    ],
    "script": [
      "Peter: Wait, you are telling me this guy fumbled a six-figure offer?",
      "Stewie: Yes, because apparently reading the compensation breakdown was too challenging.",
      "Peter: No, no, no, that cannot be the reason.",
      "Stewie: It is exactly the reason. He optimized for vibes instead of numbers.",
      "Peter: That is actually insane.",
      "Stewie: And that is why people stay underpaid."
    ],
    "whyItWorks": [
      "Immediate conflict in line one",
      "High curiosity gap",
      "Short lines that caption well",
      "Escalates quickly"
    ],
    "hookStrength": 9,
    "energy": 9,
    "clarity": 8,
    "relevanceNotes": "Good style for salary shock topics.",
    "avoidNotes": "Do not copy exact jokes or wording."
  }
]
```

## Markdown format

If JSON is annoying, use this Markdown structure:

```md
## ref-001

- Source: https://example.com/video/123
- Title: Short internal title
- Pattern: shock
- Duration: 28s
- Hook strength: 9/10
- Energy: 9/10
- Clarity: 8/10
- Relevance notes: Good style for salary shock topics.
- Avoid notes: Do not copy exact jokes or wording.

### Hook

Peter: Wait, you are telling me this guy fumbled a six-figure offer?
Stewie: Yes, because apparently reading the compensation breakdown was too challenging.

### Script

Peter: Wait, you are telling me this guy fumbled a six-figure offer?
Stewie: Yes, because apparently reading the compensation breakdown was too challenging.
Peter: No, no, no, that cannot be the reason.
Stewie: It is exactly the reason. He optimized for vibes instead of numbers.
Peter: That is actually insane.
Stewie: And that is why people stay underpaid.

### Why it works

- Immediate conflict in line one
- High curiosity gap
- Short lines that caption well
- Escalates quickly
```

## Best practices when collecting references

- Favor clips under 45 seconds.
- Favor scripts with a strong first two lines.
- Favor scripts with emotional contrast.
- Favor scripts with simple words and short sentences.
- Avoid scripts that ramble before the point.
- Avoid scripts that depend too much on one creator’s unique catchphrase.

## What you should label manually

Please add quick human labels like:

- `great opener`
- `too slow`
- `good escalation`
- `strong CTA`
- `good twist`
- `weak ending`
- `easy to adapt`
- `too derivative`

These labels will help much more than raw scripts alone.

## Best next file names

You can create either of these:

- `docs/references/viral-script-examples.json`
- `docs/references/viral-script-examples.md`

If you want, I can next create the empty JSON starter file too.
