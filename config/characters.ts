// config/characters.ts
// Maps lowercase speaker names (as they appear in scripts) to their assets and voice.
// Add new characters by: (1) dropping a PNG into public/assets/,
// (2) finding a voice ID at https://elevenlabs.io/app/voice-library,
// (3) adding an entry here.

export type CharacterConfig = {
  imageFile: string; // filename in public/assets/, e.g. "peter.png"
  elevenLabsVoiceId: string; // 20-character ID from ElevenLabs voice library
};

export const CHARACTERS: Record<string, CharacterConfig> = {
  peter: {
    imageFile: "peter.png",
    elevenLabsVoiceId: "EapdDtSsMC291mjfSNe7",
  },
  stewie: {
    imageFile: "stewie.png",
    elevenLabsVoiceId: "IvUJKFyjVb5hItY9dJAT",
  },
};

export function getCharacter(name: string): CharacterConfig | null {
  return CHARACTERS[name.toLowerCase()] ?? null;
}

export function listCharacterNames(): string[] {
  return Object.keys(CHARACTERS);
}
