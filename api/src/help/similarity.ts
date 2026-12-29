/** How alike two embeddings are, from -1 to 1. The direction counts, not the length. */
export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(
      `Embeddings of different sizes: ${a.length} and ${b.length}.`,
    );
  }
  let dot = 0;
  let lengthA = 0;
  let lengthB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    lengthA += a[i] * a[i];
    lengthB += b[i] * b[i];
  }
  if (lengthA === 0 || lengthB === 0) return 0;
  return dot / Math.sqrt(lengthA * lengthB);
}

/**
 * The items most like the question, best first, leaving out any below
 * `minimum`. The guide has a few dozen sections, so comparing with every one
 * takes well under a millisecond: no vector index is needed at this size.
 */
export function closest<T extends { embedding: number[] }>(
  items: T[],
  question: number[],
  { count, minimum }: { count: number; minimum: number },
): { item: T; score: number }[] {
  return items
    .map((item) => ({ item, score: cosine(item.embedding, question) }))
    .filter(({ score }) => score >= minimum)
    .sort((a, b) => b.score - a.score)
    .slice(0, count);
}
