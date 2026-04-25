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
    discountCtaText: "Use interviewpeter20 for 20% discount.",
    defaultScript: `Peter: Coding interviews are just panic with a timer.
Stewie: Finally, a hiring process designed by a raccoon on espresso.
Peter: You blank once and suddenly binary search feels illegal.
Stewie: So what, you just stare at the interviewer until they pity you?
Peter: No. InterviewCoder helps structure the approach, edge cases, and tradeoffs.
Stewie: A backup brain for the live round. Disturbingly useful.
Peter: Use interviewpeter20 for 20% discount.`,
    defaultManualPost: `Most candidates do not fail coding interviews because they know nothing.

They fail because the timer starts, pressure hits, and their thoughts stop coming out in a clean order.

InterviewCoder helps turn coding interview panic into structured approaches, edge cases, complexity analysis, and clearer explanations.`,
    integrationExample: [
      "Peter: Coding interviews are not testing skill anymore. They are testing if your brain can survive a timer.",
      "Stewie: Wonderful. A panic attack with syntax highlighting.",
      "Peter: Exactly. You know the pattern, then the interviewer stares and suddenly arrays feel illegal.",
      "Stewie: So how do you not combust during the live round?",
      "Peter: InterviewCoder helps with the approach, edge cases, complexity, and tradeoffs while you explain.",
      "Stewie: A backup brain for interviews. Use interviewpeter20 for 20% discount.",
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
    discountCtaText: "Use cluelypeter20 for 20% discount.",
    defaultScript: `Peter: Meetings are just jump scares with calendars.
Stewie: Correct. One question from your boss and your brain becomes soup.
Peter: Exactly. You know the answer, but the call pressure deletes your personality.
Stewie: So how do you stop sounding like a broken printer?
Peter: Cluely helps understand the conversation and gives you better prompts in real time.
Stewie: A live backup brain for calls. Horrifying. Useful.
Peter: Use cluelypeter20 for 20% discount.`,
    defaultManualPost: `Most people do not freeze on calls because they are unprepared.

They freeze because the moment gets live, the pressure spikes, and they cannot turn thoughts into the right words fast enough.

Cluely helps during interviews, meetings, and calls by giving real-time context and prompts when your brain starts buffering.`,
    integrationExample: [
      "Peter: Your boss asks one serious question and suddenly your brain opens a loading screen.",
      "Stewie: A classic workplace concussion without the health benefits.",
      "Peter: Exactly. You know what you mean, but the call pressure makes you speak in broken printer.",
      "Stewie: So what saves you before everyone notices?",
      "Peter: Cluely helps understand the call context and gives you better prompts in real time.",
      "Stewie: A live backup brain for calls. Use cluelypeter20 for 20% discount.",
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
