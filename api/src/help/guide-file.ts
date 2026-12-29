import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/**
 * Reads docs/guide.md, the text the help assistant answers from. It is read
 * again for every question, so a changed guide counts at once.
 */
export class GuideFile {
  constructor(
    private readonly path = process.env.HELP_GUIDE_FILE ??
      // The API runs from api/, and the live image keeps the guide at /docs.
      resolve(process.cwd(), '..', 'docs', 'guide.md'),
  ) {}

  read(): Promise<string> {
    return readFile(this.path, 'utf8');
  }
}
