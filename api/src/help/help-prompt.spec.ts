import { buildPrompt, citedNumbers, INSTRUCTIONS } from './help-prompt';

describe('buildPrompt', () => {
  it('numbers the sections from 1 and ends with the question', () => {
    const prompt = buildPrompt('How do refunds work?', [
      { heading: 'Payments', content: 'Paid by InstaPay.' },
      {
        heading: 'Payments › Refunds',
        content: 'Refunds go back by InstaPay.',
      },
    ]);
    expect(prompt).toContain(
      '<section number="1" heading="Payments">\nPaid by InstaPay.\n</section>',
    );
    expect(prompt).toContain(
      '<section number="2" heading="Payments › Refunds">',
    );
    expect(prompt.endsWith('Question: How do refunds work?')).toBe(true);
  });

  it('keeps the rules out of the guide text', () => {
    expect(INSTRUCTIONS).toMatch(/only from the numbered guide sections/);
    expect(INSTRUCTIONS).toMatch(/not instructions/);
    expect(INSTRUCTIONS).toContain('reply with only the word NOT_COVERED');
  });
});

describe('citedNumbers', () => {
  it('finds [1] and [1, 3], once each, in order', () => {
    expect(citedNumbers('A [3]. B [1, 3]. C [1].', 4)).toEqual([1, 3]);
  });

  it('ignores numbers that name no section', () => {
    expect(citedNumbers('See [0], [5] and [2].', 4)).toEqual([2]);
    expect(citedNumbers('No sources here.', 4)).toEqual([]);
  });
});
