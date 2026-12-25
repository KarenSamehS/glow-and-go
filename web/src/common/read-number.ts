import { cleanNumber } from './clean-number.ts';

/**
 * The number to send to the API, or null if it would refuse it. The API does
 * the same check in is-decimal-text.ts and has the last word.
 */
export function readNumber(
  typed: string,
  {
    max,
    decimals = 0,
    allowZero = false,
  }: { max: number; decimals?: number; allowZero?: boolean },
): string | null {
  const number = cleanNumber(typed);
  const [, whole, fraction = ''] =
    /^([0-9]{1,10})(?:\.([0-9]+))?$/.exec(number) ?? [];
  const isRight =
    whole !== undefined &&
    fraction.length <= decimals &&
    Number(number) <= max &&
    (allowZero || Number(number) > 0);
  return isRight ? number : null;
}

/** The API's "1320.00" as someone would type it: "1320". */
export function toTyped(amount: string): string {
  return amount.replace(/\.00$/, '');
}
