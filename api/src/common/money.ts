import { Prisma } from '../generated/prisma/client';

/** Exact decimal numbers. Never do money sums with plain JavaScript numbers. */
export const Decimal = Prisma.Decimal;
export type Decimal = Prisma.Decimal;

/** How the API writes money: always text with two decimals, such as "1320.00". */
export function formatMoney(amount: Decimal): string {
  return amount.toFixed(2);
}

export function moneyOrNull(amount: Decimal | null): string | null {
  return amount && formatMoney(amount);
}
