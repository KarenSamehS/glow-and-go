import { ValidateBy, type ValidationOptions } from 'class-validator';
import { Decimal } from './money';

/**
 * Accepts a positive number written as text, such as "99.95". Zero passes only
 * with `allowZero`.
 *
 * Text, because JSON numbers become floating point. Only plain digits pass, so
 * "1e3", "-5", " 5" and "٥" are refused.
 */
export function IsDecimalText(
  {
    decimals,
    max,
    allowZero = false,
  }: { decimals: number; max: string; allowZero?: boolean },
  options?: ValidationOptions,
): PropertyDecorator {
  const pattern = new RegExp(
    decimals === 0
      ? '^[0-9]{1,10}$'
      : `^[0-9]{1,10}(\\.[0-9]{1,${decimals}})?$`,
  );
  return ValidateBy(
    {
      name: 'isDecimalText',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' &&
          pattern.test(value) &&
          (allowZero || new Decimal(value).gt(0)) &&
          new Decimal(value).lte(max),
        defaultMessage: (args) =>
          `${args?.property} must be text holding a number ${allowZero ? 'from 0' : 'above 0 and'} up to ${max}, with at most ${decimals} decimals`,
      },
    },
    options,
  );
}
