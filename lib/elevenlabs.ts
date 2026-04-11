// lib/elevenlabs.ts
// Thin wrapper around the ElevenLabs text-to-speech API.
// Reference: https://elevenlabs.io/docs/api-reference/text-to-speech

const BASE_URL = "https://api.elevenlabs.io/v1/text-to-speech";

/**
 * Converts a line of text to an mp3 using a specific ElevenLabs voice.
 * Returns the raw mp3 bytes as a Buffer.
 * Throws on any non-2xx response, with the body text in the error message.
 */
export async function synthesizeSpeech(params: {
  text: string;
  voiceId: string;
}): Promise<Buffer> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    throw new Error("Missing ELEVENLABS_API_KEY in .env.local");
  }

  const response = await fetch(`${BASE_URL}/${params.voiceId}`, {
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
