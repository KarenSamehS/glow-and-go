import { createHash } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { GuideFile } from './guide-file';
import { splitGuide } from './guide-sections';
import { HelpAi } from './help-ai';
import {
  buildPrompt,
  citedNumbers,
  INSTRUCTIONS,
  NOT_COVERED,
} from './help-prompt';
import type { HelpAnswerDto } from './help.dto';
import { closest } from './similarity';

/** How many sections go to the model with each question. */
const MAX_SOURCES = 4;
/**
 * Sections less like the question than this are not sent. If none is left,
 * the model is not asked at all, so it cannot make up an answer. Measured with
 * gemini-embedding-001 on 2026-12-29: questions the guide answers scored 0.60
 * to 0.70 with their best section, and unrelated ones (the weather, football,
 * "write a poem") no more than 0.555. Measure again if the model changes.
 */
const MIN_SCORE = 0.58;
const EXCERPT_CHARS = 220;

export const NOT_IN_GUIDE =
  'I could not find this in the guide. Try asking with other words.';

/**
 * Answers the owner's questions about the app from docs/guide.md (retrieval-
 * augmented generation):
 *
 * 1. The guide is cut into sections, and each is embedded once and saved.
 * 2. The question is embedded, and the sections most like it are found.
 * 3. The model answers from those sections only, and names the ones it used.
 */
@Injectable()
export class HelpService {
  private readonly logger = new Logger(HelpService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(HelpAi) private readonly ai: HelpAi | null,
    private readonly guide: GuideFile,
  ) {}

  async ask(question: string): Promise<HelpAnswerDto> {
    const ai = this.ai;
    if (!ai) {
      throw new ServiceUnavailableException(
        'The help assistant is off. It needs GEMINI_API_KEY: see api/.env.example.',
      );
    }
    try {
      const sections = await this.sections(ai);
      const [embedding] = await ai.embed([question], 'question');
      const found = closest(sections, embedding, {
        count: MAX_SOURCES,
        minimum: MIN_SCORE,
      });
      if (!found.length) return { answer: NOT_IN_GUIDE, sources: [] };

      const answer = await ai.answer(
        INSTRUCTIONS,
        buildPrompt(
          question,
          found.map(({ item }) => item),
        ),
      );
      if (answer.trim().replace(/\W+$/, '') === NOT_COVERED) {
        return { answer: NOT_IN_GUIDE, sources: [] };
      }
      const cited = citedNumbers(answer, found.length);
      return {
        answer,
        sources: found.map(({ item }, index) => ({
          number: index + 1,
          heading: item.heading,
          excerpt: excerpt(item.content),
          cited: cited.includes(index + 1),
        })),
      };
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : error);
      throw new ServiceUnavailableException(
        'The assistant could not answer just now. Try again in a minute.',
      );
    }
  }

  /**
   * The guide's sections with their embeddings. Only new or changed sections
   * are embedded; sections no longer in the guide are deleted.
   */
  private async sections(ai: HelpAi) {
    const wanted = splitGuide(await this.guide.read()).map((section) => ({
      ...section,
      key: sectionKey(ai.embeddingModel, section.heading, section.content),
    }));
    const keys = wanted.map(({ key }) => key);

    await this.prisma.helpSection.deleteMany({
      where: { key: { notIn: keys } },
    });
    const saved = await this.prisma.helpSection.findMany({
      select: { heading: true, content: true, key: true, embedding: true },
    });
    const savedKeys = new Set(saved.map(({ key }) => key));
    const missing = wanted.filter(({ key }) => !savedKeys.has(key));
    if (!missing.length) return saved;

    const embeddings = await ai.embed(
      missing.map(({ heading, content }) => `${heading}\n\n${content}`),
      'section',
    );
    const added = missing.map((section, index) => ({
      ...section,
      embedding: embeddings[index],
    }));
    // Two questions at once may embed the same section; the key keeps one row.
    await this.prisma.helpSection.createMany({
      data: added,
      skipDuplicates: true,
    });
    return [...saved, ...added];
  }
}

/** Changes when the section or the embedding model changes. */
function sectionKey(model: string, heading: string, content: string): string {
  return createHash('sha256')
    .update(`${model}\n${heading}\n${content}`)
    .digest('hex');
}

function excerpt(content: string): string {
  const flat = content.replace(/\s+/g, ' ').trim();
  return flat.length <= EXCERPT_CHARS
    ? flat
    : `${flat.slice(0, EXCERPT_CHARS).trimEnd()}…`;
}
