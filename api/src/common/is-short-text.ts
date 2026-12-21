import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, Length, Matches } from 'class-validator';

/** Accepts text that is not blank, and takes the spaces off both ends. */
export function IsShortText({ max }: { max: number }): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() : value,
    ),
    IsString(),
    Length(1, max),
    // PostgreSQL cannot store this character in text.
    Matches(/^[^\0]*$/, { message: '$property has a character not allowed' }),
  );
}
