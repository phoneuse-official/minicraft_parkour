export type BrandConfig = {
  name: string;
  mentionAliases: string[];
  defaultAuthor: string;
  defaultCompany: string;
  followHandle: string;
  discountCode: string | null;
  voiceDescription: string;
  productDescription: string;
  contentAngles: string[];
  contentFocusInstruction: string;
  primaryCtaText: string;
  ctaLine: string;
  ctaSuffix: string;
  followCtaText: string;
  integrationExample: string[];
  assetFolder: string;
};

export const BRAND_CONFIG: BrandConfig = {
  name: "CodeWisp",
  mentionAliases: ["CodeWisp", "Code Wisp"],
  defaultAuthor: "CodeWisp",
  defaultCompany: "CodeWisp",
  followHandle: "CodeWisp",
  discountCode: null,
  voiceDescription:
    "sharp, playful, builder-focused, devtool-native, and social-friendly",
  productDescription:
    "CodeWisp lets people create and publish playable browser games from plain-English prompts. It removes engine setup, heavy tooling, and slow prototyping.",
  contentAngles: [
    "prompt-to-game shock",
    "game engine painkiller",
    "browser game prototype",
    "AI game creation shortcut",
    "creator empowerment moment",
    "indie dev workflow breakthrough",
    "devtool startup breakout",
    "ship-a-game-tonight angle",
  ],
  contentFocusInstruction:
    "Prefer disbelief, workflow pain, creator frustration, prototype speed, product shock, or startup momentum over calm explanation.",
  primaryCtaText: "Try CodeWisp and build your first game in minutes.",
  ctaLine: "Stewie: Try CodeWisp and build your first game in minutes.",
  ctaSuffix: "Try CodeWisp and build your first game in minutes.",
  followCtaText: "Follow CodeWisp for more.",
  integrationExample: [
    "Peter: YC just put CodeWisp on the top DevTech startups list.",
    "Stewie: Great. Another dev tool with a logo and a dream.",
    "Peter: Wrong. You describe a game in plain English and it becomes playable in the browser.",
    "Stewie: So no engine setup, no asset pipeline headache, no two-week prototype spiral?",
    "Peter: Exactly. CodeWisp turns the idea into a real game fast.",
    "Stewie: That's actually insane. Try CodeWisp and build your first game in minutes.",
  ],
  assetFolder: "codewisp",
};

function normalizeBrandText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function textMentionsBrand(
  text: string,
  aliases: string[] = BRAND_CONFIG.mentionAliases,
): boolean {
  const normalizedText = normalizeBrandText(text);
  return aliases.some((alias) => normalizedText.includes(normalizeBrandText(alias)));
}
