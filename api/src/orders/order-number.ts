import { randomInt } from 'node:crypto';

// No 0, O, 1, I or L, which are easy to mix up when read aloud or typed.
const CHARACTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LENGTH = 6;

/**
 * A random order number, such as "GG-7K4M2Q".
 *
 * There are about 887 million, so knowing one says nothing about the others.
 */
export function newOrderNumber(): string {
  const characters = Array.from(
    { length: LENGTH },
    () => CHARACTERS[randomInt(CHARACTERS.length)],
  );
  return `GG-${characters.join('')}`;
}
