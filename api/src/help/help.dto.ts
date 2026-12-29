import { IsShortText } from '../common/is-short-text';

export const MAX_QUESTION_LENGTH = 500;

export class AskDto {
  /**
   * A question about how the app works, in English or Arabic.
   * @example 'When can an order be moved to Arrived?'
   */
  @IsShortText({ max: MAX_QUESTION_LENGTH })
  question: string;
}

export class HelpSourceDto {
  /** The number the answer uses for it, such as [1]. */
  number: number;

  /** @example 'Orders › Statuses' */
  heading: string;

  /** The start of the section, to show next to the answer. */
  excerpt: string;

  /** Whether the answer names it. The others were found, but not used. */
  cited: boolean;
}

export class HelpAnswerDto {
  /** Written by the AI model, from the sources only. Numbers in [ ] name them. */
  answer: string;

  sources: HelpSourceDto[];
}
