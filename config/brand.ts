export type CompanyId = "interviewcoder" | "cluely";

export type CompanyConfig = {
  id: CompanyId;
  name: string;
  mentionAliases: string[];
  defaultAuthor: string;
  defaultCompany: string;
  defaultLinkedinUrl: string;
  followHandle: string;
  discountCode: string;
  assetFolder: string;
  voiceDescription: string;
  productDescription: string;
  contentAngles: string[];
  contentFocusInstruction: string;
  bridgeLines: string[];
  productSolutionLines: string[];
  productHookLine: string;
  engagementStrategy: string[];
  brollStrategy: string[];
  discountCtaText: string;
  defaultScript: string;
  defaultManualPost: string;
  integrationExample: string[];
};

export const DEFAULT_COMPANY_ID: CompanyId = "interviewcoder";

export const COMPANY_CONFIGS: Record<CompanyId, CompanyConfig> = {
  interviewcoder: {
    id: "interviewcoder",
    name: "InterviewCoder",
    mentionAliases: ["InterviewCoder", "Interview Coder"],
    defaultAuthor: "InterviewCoder",
    defaultCompany: "InterviewCoder",
    defaultLinkedinUrl: "",
    followHandle: "Interview Peter",
    discountCode: "interviewpeter20",
    assetFolder: "interviewcoder",
    voiceDescription:
      "sharp, practical, interview-focused, tactical, and slightly chaotic",
    productDescription:
      "InterviewCoder helps candidates handle coding interviews with real-time structure, solution reasoning, edge cases, complexity analysis, and tradeoff guidance.",
    contentAngles: [
      "coding interview panic",
      "LeetCode brain freeze",
      "system design pressure",
      "technical round cheat sheet",
      "interview confidence unlock",
      "edge case rescue",
      "algorithm explanation shortcut",
      "live coding survival",
    ],
    contentFocusInstruction:
      "Prefer interview pressure, blanking under stress, missed edge cases, recruiter screens, live coding panic, or system design confusion over calm product explanation.",
    bridgeLines: [
      "So InterviewCoder is what stops me from freezing in the live round",
      "So InterviewCoder helps me turn panic into an actual solution plan",
      "So InterviewCoder catches the edge cases before the interviewer does",
      "So InterviewCoder gives me the approach, tradeoffs, and complexity while I talk",
    ],
    productSolutionLines: [
      "Exactly. InterviewCoder gives you the structure while the clock is melting your brain",
      "Exactly. InterviewCoder helps with the approach, edge cases, and tradeoffs in real time",
      "Exactly. InterviewCoder turns the question into steps you can actually explain",
      "Exactly. InterviewCoder keeps you from rambling when the interviewer goes silent",
    ],
    productHookLine:
      "InterviewCoder is the backup brain for coding interviews.",
    engagementStrategy: [
      "Open with high-urgency job-market hooks like 'being unemployed in 2026 is a crime', 'nobody will tell you this', or 'this free resource can land you a job faster'.",
      "Use comment/save utility bait: underrated job sites, GitHub repos, free certifications, resume cheats, roadmaps, and tool lists.",
      "Turn free resources, GitHub repos, roadmaps, cheat sheets, AI hiring shifts, and tool comparisons into the middle proof.",
      "Use the payoff pattern: the resource gets you into the interview, InterviewCoder gets you through the live round.",
      "Frame InterviewCoder around live panic, explaining tradeoffs out loud, edge cases, and not going mute under pressure.",
    ],
    brollStrategy: [
      "Target B-roll on roughly 60% of lines; the 60 analyzed reels averaged 58% B-roll frames.",
      "Use meme/reaction visuals for panic, rejection, vibe checks, blanking, and punchlines.",
      "Use app screenshots, GitHub pages, roadmaps, job sites, certification pages, resume sheets, or tool UI for concrete resources and workflow steps.",
      "Use code, terminal, system-design diagrams, charts, and screenshot text when the line claims technical credibility or gives a list.",
      "Keep each B-roll flash short, around 2 seconds, and anchor it to the exact phrase being spoken.",
    ],
    discountCtaText: "Use interviewpeter20 for 20% discount.",
    defaultScript: `Peter: Bro, you can grind LeetCode all day and still get rejected.
Stewie: Wait, you solved the problem and still fumbled the interview?
Peter: Yeah. I knew the code, then went full mute explaining tradeoffs.
Stewie: So the cheat sheet gets you ready, but the live round still cooks you.
Peter: Exactly. InterviewCoder helps with the approach, edge cases, and complexity while I talk.
Stewie: A backup brain for the part where humans start judging you.
Peter: Use interviewpeter20 for 20% discount.`,
    defaultManualPost: `Most candidates do not fail coding interviews because they know nothing.

They fail because the timer starts, pressure hits, and their thoughts stop coming out in a clean order.

InterviewCoder helps turn coding interview panic into structured approaches, edge cases, complexity analysis, and clearer explanations.`,
    integrationExample: [
      "Peter: Being unemployed in 2026 is a crime because these underrated job sites are everywhere.",
      "Stewie: Wonderful. So LinkedIn is just a landfill with networking features.",
      "Peter: The sites get you interviews, but the live coding round is where people freeze.",
      "Stewie: So I finally get the call and forget what an array is.",
      "Peter: InterviewCoder helps with the approach, edge cases, and tradeoffs while you talk.",
      "Stewie: The resource gets you in. InterviewCoder gets you through it. Use interviewpeter20 for 20% discount.",
    ],
  },
  cluely: {
    id: "cluely",
    name: "Cluely",
    mentionAliases: ["Cluely"],
    defaultAuthor: "Cluely",
    defaultCompany: "Cluely",
    defaultLinkedinUrl: "",
    followHandle: "Interview Peter",
    discountCode: "cluelypeter20",
    assetFolder: "cluely",
    voiceDescription:
      "fast, mischievous, practical, call-focused, and socially native",
    productDescription:
      "Cluely is an AI overlay for calls, interviews, meetings, and screen-based work that helps users understand what is happening and respond with better prompts in real time.",
    contentAngles: [
      "live call panic",
      "interview answer rescue",
      "meeting brain freeze",
      "salary negotiation backup",
      "screen-aware AI help",
      "real-time response coach",
      "work call cheat code",
      "never freeze again",
    ],
    contentFocusInstruction:
      "Prefer live-call pressure, forgetting what to say, negotiation anxiety, interview nerves, meeting confusion, or screen-context help over calm product explanation.",
    bridgeLines: [
      "So Cluely is what saves me when my brain buffers on a call",
      "So Cluely helps me answer when the meeting suddenly gets serious",
      "So Cluely watches the context and feeds me the next smart move",
      "So Cluely is basically real-time backup for interviews and calls",
    ],
    productSolutionLines: [
      "Exactly. Cluely helps you understand the conversation and respond in real time",
      "Exactly. Cluely gives you prompts when the call pressure fries your brain",
      "Exactly. Cluely helps with interviews, meetings, and negotiations while they happen",
      "Exactly. Cluely keeps you from freezing when everyone is waiting",
    ],
    productHookLine:
      "Cluely is real-time help for interviews, meetings, and calls.",
    engagementStrategy: [
      "Open with job-market urgency, hidden opportunities, free certifications, resume cheats, or underrated sites.",
      "Use comment-bait utility framing: the viewer should feel they need to save, comment, or DM to get the list.",
      "Make the middle a fast list of concrete resources, roles, platforms, or career sectors.",
      "Use the payoff pattern: the opportunity gets attention, Cluely helps the viewer answer live when the call happens.",
      "Frame Cluely as a real-time learning guide and backup brain for interviews, meetings, and high-pressure calls.",
    ],
    brollStrategy: [
      "Target B-roll on more than half of lines; winning Cluely reels had about 56% B-roll frames.",
      "Use meme/reaction visuals for unemployment panic, confusion, and punchlines.",
      "Use screenshot text and app screenshots for job boards, certifications, resume sheets, GitHub repos, and lists.",
      "Use chart/data visuals when the line mentions growth, rankings, salary, or market size.",
      "Use generated images for futuristic AI or robot concepts; avoid generic stock unless no proof visual exists.",
    ],
    discountCtaText: "Use cluelypeter20 for 20% discount.",
    defaultScript: `Peter: Being unprepared on a live call in 2026 is a crime.
Stewie: Fantastic. My boss asks one question and I become a loading screen.
Peter: The opportunity is everywhere, but the call is where people freeze.
Stewie: So I find the job, then immediately forget how language works.
Peter: Cluely helps understand the conversation and gives prompts in real time.
Stewie: A live backup brain for interviews and meetings.
Peter: Use cluelypeter20 for 20% discount.`,
    defaultManualPost: `Most people do not freeze on calls because they are unprepared.

They freeze because the moment gets live, the pressure spikes, and they cannot turn thoughts into the right words fast enough.

Cluely helps during interviews, meetings, and calls by giving real-time context and prompts when your brain starts buffering.`,
    integrationExample: [
      "Peter: These underrated sites are full of job opportunities and nobody is looking there.",
      "Stewie: Wonderful. More tabs to open while unemployed.",
      "Peter: The sites get you interviews, but the live call is where people freeze.",
      "Stewie: So I finally get the call and instantly forget my own resume.",
      "Peter: Cluely gives real-time context and prompts while the conversation happens.",
      "Stewie: The opportunity gets you in. Cluely helps you answer. Use cluelypeter20 for 20% discount.",
    ],
  },
};

function normalizeCompanyText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function isCompanyId(value: unknown): value is CompanyId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(COMPANY_CONFIGS, value)
  );
}

export function getCompanyConfig(value: unknown): CompanyConfig | null {
  return isCompanyId(value) ? COMPANY_CONFIGS[value] : null;
}

export function textMentionsCompany(
  text: string,
  company: CompanyConfig,
): boolean {
  const normalizedText = normalizeCompanyText(text);
  return company.mentionAliases.some((alias) =>
    normalizedText.includes(normalizeCompanyText(alias)),
  );
}
