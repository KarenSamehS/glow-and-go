import type { Decimal } from '../common/money';

/** True while a heavy item waits for Karen to set its price by hand. */
export function hasUnpricedItems(
  items: { isHeavy: boolean; unitPriceEgp: Decimal | null }[],
): boolean {
  return items.some((item) => item.isHeavy && item.unitPriceEgp === null);
}
