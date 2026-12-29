import { sendToAdmin } from '../session.ts';

export interface HelpSource {
  /** The number the answer uses for it, such as [1]. */
  number: number;
  heading: string;
  excerpt: string;
  /** Whether the answer names it. */
  cited: boolean;
}

export interface HelpAnswer {
  answer: string;
  sources: HelpSource[];
}

/** The API has the same limit. */
export const MAX_QUESTION_LENGTH = 500;

export const askHelp = (question: string) =>
  sendToAdmin<HelpAnswer>('POST', '/admin/help/ask', { question });
