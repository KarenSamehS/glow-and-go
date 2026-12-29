/** A piece of docs/guide.md that the help assistant can find and quote. */
export interface GuideSection {
  /** Where it is in the guide, such as "Payments › Refunds". */
  heading: string;
  content: string;
}

/**
 * Longer sections are cut at blank lines into pieces of about this many
 * characters, so each piece is about one thing and fits easily in a prompt.
 */
const MAX_CHARS = 2000;

/**
 * Cuts the guide at its "##" and "###" headings. The "#" title is left out,
 * and so are headings inside code blocks, which are only examples.
 */
export function splitGuide(markdown: string): GuideSection[] {
  const sections: GuideSection[] = [];
  let chapter = '';
  let heading = '';
  let lines: string[] = [];
  let inCode = false;

  const finish = () => {
    const content = lines.join('\n').trim();
    if (heading && content) sections.push(...cut(heading, content));
    lines = [];
  };

  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    const match = inCode ? null : /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) {
      lines.push(line);
      continue;
    }
    finish();
    const [, level, title] = match;
    if (level === '#') {
      chapter = '';
      heading = '';
    } else if (level === '##') {
      chapter = title;
      heading = title;
    } else {
      heading = chapter ? `${chapter} › ${title}` : title;
    }
  }
  finish();
  return sections;
}

function cut(heading: string, content: string): GuideSection[] {
  if (content.length <= MAX_CHARS) return [{ heading, content }];
  // Blocks are joined back the way they were cut: paragraphs with a blank
  // line, and the lines of a paragraph too long by itself (such as a big
  // table) with a line end.
  const blocks = content.split(/\n\s*\n/).flatMap((paragraph) =>
    paragraph.length > MAX_CHARS
      ? paragraph.split('\n').map((line, index) => ({
          text: line,
          joiner: index === 0 ? '\n\n' : '\n',
        }))
      : [{ text: paragraph, joiner: '\n\n' }],
  );
  const pieces: string[] = [];
  let piece = '';
  for (const { text, joiner } of blocks) {
    if (piece && piece.length + joiner.length + text.length > MAX_CHARS) {
      pieces.push(piece);
      piece = '';
    }
    piece = piece ? `${piece}${joiner}${text}` : text;
  }
  if (piece) pieces.push(piece);
  return pieces.map((text, index) => ({
    heading: `${heading} (part ${index + 1} of ${pieces.length})`,
    content: text,
  }));
}
