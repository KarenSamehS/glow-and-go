import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { GeminiAi } from './gemini-ai';
import { chooseHelpAi } from './help-ai';

const SETTINGS = {
  apiKey: 'test-key',
  chatModel: 'chat-model',
  embeddingModel: 'embed-model',
};

interface SentBody {
  requests: { taskType: string }[];
}

/** Checked against a stand-in on this computer, never the real Gemini API. */
describe('GeminiAi', () => {
  let server: Server;
  let ai: GeminiAi;
  let requests: { url?: string; key: unknown; body: SentBody }[];
  let reply: { status: number; body: unknown };

  beforeEach(async () => {
    requests = [];
    reply = { status: 200, body: {} };
    server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => (body += String(chunk)));
      request.on('end', () => {
        requests.push({
          url: request.url,
          key: request.headers['x-goog-api-key'],
          body: JSON.parse(body) as SentBody,
        });
        response.writeHead(reply.status, {
          'Content-Type': 'application/json',
        });
        response.end(JSON.stringify(reply.body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    ai = new GeminiAi(SETTINGS, `http://127.0.0.1:${port}`);
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('embeds sections in one batch, with the key in a header', async () => {
    reply.body = { embeddings: [{ values: [1, 2] }, { values: [3, 4] }] };
    expect(await ai.embed(['a', 'b'], 'section')).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('/models/embed-model:batchEmbedContents');
    expect(requests[0].key).toBe('test-key');
    expect(requests[0].body.requests[0]).toEqual({
      model: 'models/embed-model',
      content: { parts: [{ text: 'a' }] },
      taskType: 'RETRIEVAL_DOCUMENT',
      outputDimensionality: 768,
    });
  });

  it('embeds a question as a query, and sends at most 100 texts a batch', async () => {
    reply.body = { embeddings: [{ values: [1] }] };
    await ai.embed(['q'], 'question');
    expect(requests[0].body.requests[0].taskType).toBe('RETRIEVAL_QUERY');

    requests = [];
    const texts = Array.from({ length: 150 }, (_, i) => `t${i}`);
    reply.body = {
      embeddings: texts.slice(0, 100).map(() => ({ values: [1] })),
    };
    await expect(ai.embed(texts, 'section')).rejects.toThrow(
      'one embedding for each text',
    );
    expect(requests[0].body.requests).toHaveLength(100);
  });

  it('asks the chat model with the instructions kept apart', async () => {
    reply.body = {
      candidates: [{ content: { parts: [{ text: 'Yes [1].' }] } }],
    };
    expect(await ai.answer('Rules', 'Prompt')).toBe('Yes [1].');
    expect(requests[0].url).toBe('/models/chat-model:generateContent');
    expect(requests[0].body).toEqual({
      systemInstruction: { parts: [{ text: 'Rules' }] },
      contents: [{ role: 'user', parts: [{ text: 'Prompt' }] }],
      generationConfig: { temperature: 0.2 },
    });
  });

  it('fails clearly on an empty answer or a refusal', async () => {
    reply.body = { candidates: [{ finishReason: 'SAFETY' }] };
    await expect(ai.answer('Rules', 'Prompt')).rejects.toThrow('SAFETY');
    reply = { status: 429, body: { error: { message: 'Quota exceeded' } } };
    await expect(ai.answer('Rules', 'Prompt')).rejects.toThrow(
      /429.*Quota exceeded/,
    );
  });

  it('names its embedding model with the size', () => {
    expect(ai.embeddingModel).toBe('embed-model@768');
  });
});

describe('chooseHelpAi', () => {
  it('is off without a key, and on with one', () => {
    expect(chooseHelpAi({})).toBeNull();
    expect(chooseHelpAi({ GEMINI_API_KEY: 'k' })).toBeInstanceOf(GeminiAi);
  });
});
