import type { HelpAi, TextUse } from './help-ai';

const TIMEOUT_MS = 30_000;
/** Gemini takes at most 100 texts in one batch. */
const BATCH_SIZE = 100;
/** Shorter than the model's full 3072 numbers, and plenty for a few dozen sections. */
const DIMENSIONS = 768;
const TASK_TYPES: Record<TextUse, string> = {
  section: 'RETRIEVAL_DOCUMENT',
  question: 'RETRIEVAL_QUERY',
};

interface GeminiSettings {
  apiKey: string;
  chatModel: string;
  embeddingModel: string;
}

/** Google's Gemini API, called over HTTPS with fetch. No SDK is needed for two calls. */
export class GeminiAi implements HelpAi {
  readonly embeddingModel: string;

  /** `address` changes only in tests, which must not reach the real API. */
  constructor(
    private readonly settings: GeminiSettings,
    private readonly address = 'https://generativelanguage.googleapis.com/v1beta',
  ) {
    this.embeddingModel = `${settings.embeddingModel}@${DIMENSIONS}`;
  }

  async embed(texts: string[], use: TextUse): Promise<number[][]> {
    const model = `models/${this.settings.embeddingModel}`;
    const embeddings: number[][] = [];
    for (let start = 0; start < texts.length; start += BATCH_SIZE) {
      const batch = texts.slice(start, start + BATCH_SIZE);
      const answer = await this.call<{ embeddings?: { values?: number[] }[] }>(
        `${model}:batchEmbedContents`,
        {
          requests: batch.map((text) => ({
            model,
            content: { parts: [{ text }] },
            taskType: TASK_TYPES[use],
            outputDimensionality: DIMENSIONS,
          })),
        },
      );
      const values = (answer.embeddings ?? []).map((e) => e.values ?? []);
      if (values.length !== batch.length || values.some((v) => !v.length)) {
        throw new Error('Gemini did not return one embedding for each text.');
      }
      embeddings.push(...values);
    }
    return embeddings;
  }

  async answer(instructions: string, prompt: string): Promise<string> {
    const answer = await this.call<{
      candidates?: {
        finishReason?: string;
        content?: { parts?: { text?: string }[] };
      }[];
    }>(`models/${this.settings.chatModel}:generateContent`, {
      systemInstruction: { parts: [{ text: instructions }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      // Low, because it should repeat the guide, not be creative.
      generationConfig: { temperature: 0.2 },
    });
    const candidate = answer.candidates?.[0];
    const text = (candidate?.content?.parts ?? [])
      .map((part) => part.text ?? '')
      .join('')
      .trim();
    if (!text) {
      throw new Error(
        `Gemini gave no answer (${candidate?.finishReason ?? 'no candidate'}).`,
      );
    }
    return text;
  }

  private async call<T>(method: string, body: object): Promise<T> {
    const response = await fetch(`${this.address}/${method}`, {
      method: 'POST',
      headers: {
        // In a header, not the address, so it never shows in logs of addresses.
        'x-goog-api-key': this.settings.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      const reason = (await response.text()).slice(0, 500);
      throw new Error(`Gemini answered ${response.status}: ${reason}`);
    }
    return (await response.json()) as T;
  }
}
