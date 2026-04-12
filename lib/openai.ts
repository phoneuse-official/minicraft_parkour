import "server-only";

const OPENAI_API_BASE = "https://api.openai.com/v1";
const DEFAULT_STRUCTURED_MODEL =
  process.env.OPENAI_STRUCTURED_MODEL ?? "gpt-4.1-mini";
const DEFAULT_IMAGE_MODEL =
  process.env.OPENAI_IMAGE_GENERATION_MODEL ?? "gpt-image-1-mini";

type InputTextPart = {
  type: "input_text";
  text: string;
};

type InputImagePart = {
  type: "input_image";
  image_url: string;
};

type InputPart = InputTextPart | InputImagePart;

type ResponseOutput = {
  output?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      text?: string;
    }>;
  }>;
};

type StructuredOutputOptions = {
  prompt: string;
  schemaName: string;
  schema: Record<string, unknown>;
  imageInputs?: Array<{
    label: string;
    dataUrl: string;
  }>;
  model?: string;
  maxOutputTokens?: number;
  temperature?: number;
};

type ImageGenerationResponse = {
  data?: Array<{
    b64_json?: string;
  }>;
};

function getOpenAIApiKey(): string {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("Missing OPENAI_API_KEY in .env.local");
  }
  return apiKey;
}

function extractOutputText(payload: ResponseOutput): string {
  const texts =
    payload.output
      ?.flatMap((item) => item.content ?? [])
      .filter(
        (part) => part.type === "output_text" && typeof part.text === "string",
      )
      .map((part) => part.text ?? "") ?? [];

  return texts.join("").trim();
}

export async function openaiStructuredOutput<T>({
  prompt,
  schemaName,
  schema,
  imageInputs = [],
  model = DEFAULT_STRUCTURED_MODEL,
  maxOutputTokens = 1600,
  temperature = 0.2,
}: StructuredOutputOptions): Promise<T> {
  const content: InputPart[] = [{ type: "input_text", text: prompt }];
  for (const image of imageInputs) {
    content.push({ type: "input_text", text: image.label });
    content.push({ type: "input_image", image_url: image.dataUrl });
  }

  const response = await fetch(`${OPENAI_API_BASE}/responses`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getOpenAIApiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      input: [
        {
          role: "user",
          content,
        },
      ],
      max_output_tokens: maxOutputTokens,
      temperature,
      text: {
        format: {
          type: "json_schema",
          name: schemaName,
          strict: true,
          schema,
        },
      },
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`OpenAI Responses API failed (${response.status}): ${body}`);
  }

  const payload = (await response.json()) as ResponseOutput;
  const text = extractOutputText(payload);
  if (!text) {
    throw new Error("OpenAI Responses API returned no structured text output.");
  }

  return JSON.parse(text) as T;
}

export async function generateImageWithOpenAI(prompt: string): Promise<Buffer> {
  const response = await fetch(`${OPENAI_API_BASE}/images/generations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getOpenAIApiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: DEFAULT_IMAGE_MODEL,
      prompt,
      size: "1024x1024",
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`OpenAI image generation failed (${response.status}): ${body}`);
  }

  const payload = (await response.json()) as ImageGenerationResponse;
  const b64 = payload.data?.[0]?.b64_json;
  if (!b64) {
    throw new Error("OpenAI image generation returned no image payload.");
  }

  return Buffer.from(b64, "base64");
}
