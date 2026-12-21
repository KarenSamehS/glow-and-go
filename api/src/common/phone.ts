import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

/**
 * Turns an Egyptian mobile number into the one format it is saved in, such as
 * "+201012345678". Returns null if it is not an Egyptian mobile number.
 *
 * Accepts 010..., +2010... and 002010..., with spaces, dashes or brackets, and
 * in Arabic digits.
 */
export function normalisePhone(input: string): string | null {
  const digits = input
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    // \p{Cf} is invisible marks, which come along when copying from WhatsApp.
    .replace(/[\s\-().\p{Cf}]/gu, '');
  const match = /^(?:\+20|0020|20)?0?(1[0125][0-9]{8})$/.exec(digits);
  return match ? `+20${match[1]}` : null;
}

/** Accepts an Egyptian mobile number and puts it in the saved format. */
export function IsEgyptianMobile(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? (normalisePhone(value) ?? value) : value,
    ),
    Matches(/^\+201[0125][0-9]{8}$/, {
      message:
        '$property must be an Egyptian mobile number, such as 01012345678',
    }),
  );
}
