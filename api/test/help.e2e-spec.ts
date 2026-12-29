import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { PrismaClient } from '../src/generated/prisma/client';
import { GuideFile } from '../src/help/guide-file';
import { HelpAi, type TextUse } from '../src/help/help-ai';
import { NOT_IN_GUIDE } from '../src/help/help.service';
import { bodyOf, createAdmin, logIn, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';

const GUIDE = [
  '# Guide',
  '## Refunds',
  'Refunds go back to the customer by InstaPay.',
  '## Delivery',
  'Delivery to Alexandria costs a fixed fee.',
].join('\n');

/** A guide that a test can change while the API runs. */
class TestGuide extends GuideFile {
  text = GUIDE;
  override read(): Promise<string> {
    return Promise.resolve(this.text);
  }
}

const SIZE = 1024;

/**
 * Stands in for the AI service. Its embeddings count words, so texts that share
 * words are alike and texts that share none are not alike at all.
 */
class StandInAi extends HelpAi {
  readonly embeddingModel = 'stand-in@1024';
  embedded: { texts: string[]; use: TextUse }[] = [];
  prompts: string[] = [];
  reply = 'Refunds go back by InstaPay [1].';
  failure: Error | null = null;

  embed(texts: string[], use: TextUse): Promise<number[][]> {
    if (this.failure) return Promise.reject(this.failure);
    this.embedded.push({ texts, use });
    return Promise.resolve(texts.map(wordCounts));
  }

  answer(_instructions: string, prompt: string): Promise<string> {
    this.prompts.push(prompt);
    return Promise.resolve(this.reply);
  }

  sectionsEmbedded(): string[] {
    return this.embedded
      .filter(({ use }) => use === 'section')
      .flatMap(({ texts }) => texts);
  }
}

function wordCounts(text: string): number[] {
  const counts = new Array<number>(SIZE).fill(0);
  for (const word of text.toLowerCase().match(/[a-z]{4,}/g) ?? []) {
    let hash = 0;
    for (const char of word) hash = (hash * 31 + char.charCodeAt(0)) % SIZE;
    counts[hash] += 1;
  }
  return counts;
}

describe('Help assistant (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let token: string;
  let ai: StandInAi;
  let guide: TestGuide;
  let url: string;

  beforeAll(async () => {
    ({ url, prisma } = await createTestDatabase('help'));
    await createAdmin(prisma);
    ai = new StandInAi();
    guide = new TestGuide();
    app = await startTestApp(url, { helpAi: ai, guide });
    token = await logIn(app);
  });

  beforeEach(async () => {
    await prisma.helpSection.deleteMany();
    ai.embedded = [];
    ai.prompts = [];
    ai.failure = null;
    ai.reply = 'Refunds go back by InstaPay [1].';
    guide.text = GUIDE;
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const ask = (question: unknown, auth = token) =>
    request(app.getHttpServer())
      .post('/api/v1/admin/help/ask')
      .set('Authorization', auth)
      .send({ question });

  it('needs the login', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/admin/help/ask')
      .send({ question: 'Refunds?' })
      .expect(401);
  });

  it('answers from the closest sections and says which it used', async () => {
    const body = await bodyOf(
      ask('How do refunds reach the customer?').expect(200),
    );
    expect(body).toEqual({
      answer: 'Refunds go back by InstaPay [1].',
      sources: [
        {
          number: 1,
          heading: 'Refunds',
          excerpt: 'Refunds go back to the customer by InstaPay.',
          cited: true,
        },
      ],
    });
    expect(ai.prompts).toHaveLength(1);
    expect(ai.prompts[0]).toContain('heading="Refunds"');
    expect(ai.prompts[0]).not.toContain('Delivery');
  });

  it('marks sections that were found but not used', async () => {
    guide.text = [
      '## Refunds',
      'Refunds by InstaPay.',
      '## More refunds',
      'Refunds by InstaPay.',
    ].join('\n');
    ai.reply = 'The guide does not cover it.';
    const body = await bodyOf(ask('refunds instapay').expect(200));
    expect((body as { sources: { cited: boolean }[] }).sources).toEqual([
      expect.objectContaining({ cited: false }),
      expect.objectContaining({ cited: false }),
    ]);
  });

  it('embeds each section once, and again only when it changes', async () => {
    await ask('refunds').expect(200);
    await ask('refunds').expect(200);
    expect(ai.sectionsEmbedded()).toHaveLength(2);

    guide.text = GUIDE.replace('a fixed fee', 'a fee set in Settings');
    ai.embedded = [];
    await ask('refunds').expect(200);
    expect(ai.sectionsEmbedded()).toEqual([
      'Delivery\n\nDelivery to Alexandria costs a fee set in Settings.',
    ]);
    expect(await prisma.helpSection.count()).toBe(2);
  });

  it('deletes sections that left the guide', async () => {
    await ask('refunds').expect(200);
    guide.text = '## Refunds\nRefunds go back to the customer by InstaPay.';
    await ask('refunds').expect(200);
    const left = await prisma.helpSection.findMany({
      select: { heading: true },
    });
    expect(left).toEqual([{ heading: 'Refunds' }]);
  });

  it('lists no sources when the model finds no answer in them', async () => {
    ai.reply = 'NOT_COVERED';
    const body = await bodyOf(ask('refunds').expect(200));
    expect(body).toEqual({ answer: NOT_IN_GUIDE, sources: [] });
  });

  it('does not ask the model when nothing in the guide is close', async () => {
    const body = await bodyOf(ask('what weather tomorrow').expect(200));
    expect(body).toEqual({ answer: NOT_IN_GUIDE, sources: [] });
    expect(ai.prompts).toHaveLength(0);
  });

  it('refuses a blank or very long question', async () => {
    await ask('   ').expect(400);
    await ask('x'.repeat(501)).expect(400);
    await ask(42).expect(400);
  });

  it('says to try again when the AI service fails, without its details', async () => {
    ai.failure = new Error('Gemini answered 429: quota');
    const body = await bodyOf(ask('refunds').expect(503));
    expect(JSON.stringify(body)).not.toContain('quota');
  });

  it('is off without an AI service, and says what it needs', async () => {
    const off = await startTestApp(url, { helpAi: null, guide });
    try {
      const body = await bodyOf(
        request(off.getHttpServer())
          .post('/api/v1/admin/help/ask')
          .set('Authorization', await logIn(off))
          .send({ question: 'refunds' })
          .expect(503),
      );
      expect((body as { message: string }).message).toContain('GEMINI_API_KEY');
    } finally {
      await off.close();
    }
  });
});
