import { closest, cosine } from './similarity';

describe('cosine', () => {
  it('is 1 for the same direction, 0 for none in common, -1 for opposite', () => {
    expect(cosine([1, 2], [2, 4])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 3])).toBeCloseTo(0);
    expect(cosine([1, 1], [-1, -1])).toBeCloseTo(-1);
  });

  it('is 0 for an empty embedding, and refuses different sizes', () => {
    expect(cosine([0, 0], [1, 1])).toBe(0);
    expect(() => cosine([1], [1, 2])).toThrow('different sizes');
  });
});

describe('closest', () => {
  const items = [
    { name: 'far', embedding: [0, 1] },
    { name: 'near', embedding: [1, 0.1] },
    { name: 'middle', embedding: [1, 1] },
  ];

  it('gives the best first, no more than asked for', () => {
    const found = closest(items, [1, 0], { count: 2, minimum: -1 });
    expect(found.map(({ item }) => item.name)).toEqual(['near', 'middle']);
  });

  it('leaves out what is not alike enough', () => {
    const found = closest(items, [1, 0], { count: 3, minimum: 0.5 });
    expect(found.map(({ item }) => item.name)).toEqual(['near', 'middle']);
  });
});
