// lib/elevenlabs.ts
// TTS wrapper supporting ElevenLabs and Fish Audio.

import { loadEnvFiles } from "./loadEnv";

const BASE_URL = "https://api.elevenlabs.io/v1/text-to-speech";
const FISH_BASE_URL = "https://api.fish.audio";

/**
 * Converts a line of text to an mp3 using a specific ElevenLabs voice.
 * Returns the raw mp3 bytes as a Buffer.
 * Throws on any non-2xx response, with the body text in the error message.
 */
export async function synthesizeSpeech(params: {
  text: string;
  voice:
    | {
        provider: "elevenlabs";
        voiceId: string;
      }
    | {
        provider: "fish";
        referenceEnvVar: string;
        speed?: number;
      };
}): Promise<Buffer> {
  await loadEnvFiles();

  if (params.voice.provider === "fish") {
    const apiKey = process.env.FISH_API_KEY;
    if (!apiKey) {
      throw new Error("Missing FISH_API_KEY in .env.local");
    }

    const referenceId = process.env[params.voice.referenceEnvVar];
    if (!referenceId) {
      throw new Error(`Missing ${params.voice.referenceEnvVar} in .env.local`);
    }

    const response = await fetch(`${FISH_BASE_URL}/v1/tts`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text: params.text,
        reference_id: referenceId,
        prosody: {
          speed: params.voice.speed ?? 1.0,
          volume: 0.0,
        },
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Fish Audio TTS failed (${response.status}): ${body}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    throw new Error("Missing ELEVENLABS_API_KEY in .env.local");
  }

  const response = await fetch(`${BASE_URL}/${params.voice.voiceId}`, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text: params.text,
      model_id: "eleven_multilingual_v2",
      voice_settings: {
        stability: 0.4,
        similarity_boost: 0.8,
        style: 0.3,
        use_speaker_boost: true,
      },
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`ElevenLabs TTS failed (${response.status}): ${body}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}
