import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

const PATTERN = /^[A-Z0-9-]{4,50}$/;

/**
 * Turns an InstaPay reference into the one format it is saved in, so the same
 * transfer is noticed however it was typed. Returns null if it cannot be one.
 *
 * The limits are wide on purpose: InstaPay does not publish the exact format.
 */
export function cleanReference(input: string): string | null {
  const reference = input
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    // \p{Cf} is invisible marks, which come along when copying.
    .replace(/[\s\p{Cf}]/gu, '')
    .toUpperCase();
  return PATTERN.test(reference) ? reference : null;
}

/** Accepts an InstaPay reference and puts it in the saved format. */
export function IsInstapayReference(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? (cleanReference(value) ?? value) : value,
    ),
    Matches(PATTERN, {
      message: '$property must be 4 to 50 letters and numbers',
    }),
  );
}
