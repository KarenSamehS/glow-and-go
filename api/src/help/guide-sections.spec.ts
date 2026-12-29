import { splitGuide } from './guide-sections';

describe('splitGuide', () => {
  it('cuts at ## and ### headings, and leaves out the # title', () => {
    const guide = [
      '# Glow & Go guide',
      'Intro under the title.',
      '## Prices',
      'How a price is worked out.',
      '### Deposits',
      'The deposit is a share of the price.',
      '## Payments',
      'Customers pay by InstaPay.',
    ].join('\n');
    expect(splitGuide(guide)).toEqual([
      { heading: 'Prices', content: 'How a price is worked out.' },
      {
        heading: 'Prices › Deposits',
        content: 'The deposit is a share of the price.',
      },
      { heading: 'Payments', content: 'Customers pay by InstaPay.' },
    ]);
  });

  it('keeps headings inside code blocks as text', () => {
    const guide = ['## Run it', '```sh', '# not a heading', '```'].join('\n');
    expect(splitGuide(guide)).toEqual([
      { heading: 'Run it', content: '```sh\n# not a heading\n```' },
    ]);
  });

  it('leaves out headings with nothing under them', () => {
    expect(splitGuide('## Empty\n\n## Full\nText')).toEqual([
      { heading: 'Full', content: 'Text' },
    ]);
  });

  it('cuts a long section at blank lines into numbered parts', () => {
    const paragraph = 'word '.repeat(300).trim();
    const sections = splitGuide(`## Long\n${paragraph}\n\n${paragraph}`);
    expect(sections.map(({ heading }) => heading)).toEqual([
      'Long (part 1 of 2)',
      'Long (part 2 of 2)',
    ]);
    expect(sections.every(({ content }) => content === paragraph)).toBe(true);
  });

  it('reads the real guide into sections that each have a heading', async () => {
    const { readFile } = await import('node:fs/promises');
    const guide = await readFile(`${__dirname}/../../../docs/guide.md`, 'utf8');
    const sections = splitGuide(guide);
    expect(sections.length).toBeGreaterThan(10);
    for (const { heading, content } of sections) {
      expect(heading).not.toBe('');
      expect(content.length).toBeLessThanOrEqual(2000);
    }
  });
});
