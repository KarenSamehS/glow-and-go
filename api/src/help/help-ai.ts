import { GeminiAi } from './gemini-ai';

/** What a text is embedded for: some models embed the two differently. */
export type TextUse = 'section' | 'question';

/** The AI service behind the help assistant. Tests use a stand-in. */
export abstract class HelpAi {
  /** Saved with each section, so a new model means embedding them again. */
  abstract readonly embeddingModel: string;

  /** One embedding for each text, in the same order. */
  abstract embed(texts: string[], use: TextUse): Promise<number[][]>;

  /** The model's answer to `prompt`, following `instructions`. */
  abstract answer(instructions: string, prompt: string): Promise<string>;
}

// Chosen for the free tier: Flash-Lite allows many more requests a day than Flash.
const DEFAULT_CHAT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001';

/** Null means the help assistant is off. */
export function chooseHelpAi(env: NodeJS.ProcessEnv): HelpAi | null {
  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GeminiAi({
    apiKey,
    chatModel: env.GEMINI_CHAT_MODEL || DEFAULT_CHAT_MODEL,
    embeddingModel: env.GEMINI_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL,
  });
}
