import { readNumber, toTyped } from '../../common/read-number.ts';
import type { AdminOrder, ConfirmPrice } from './orders-api.ts';

const MAX_PRICE_EGP = 999999;
const MAX_PRICE_AED = 9999.99;

/** The prices of an order as they are typed. */
export interface PriceDraft {
  discountLimit: string;
  /** By item id. */
  items: Record<
    number,
    {
      isHeavy: boolean;
      /** Null follows the suggestion. */
      price: string | null;
      surcharge: string;
      /** Null keeps the prices that the customer typed. */
      sheinPrices: { original: string; discounted: string } | null;
    }
  >;
}

/** Starts from the price that was confirmed before, if there is one. */
export function newPriceDraft(order: AdminOrder): PriceDraft {
  return {
    discountLimit: order.discountLimitPercent,
    items: Object.fromEntries(
      order.items.map((item) => [
        item.id,
        {
          isHeavy: item.isHeavy,
          price:
            item.isHeavy && item.unitPriceEgp !== null
              ? toTyped(item.unitPriceEgp)
              : null,
          surcharge:
            Number(item.heavySurchargeEgp) > 0
              ? toTyped(item.heavySurchargeEgp)
              : '',
          sheinPrices: null,
        },
      ]),
    ),
  };
}

/** What to send to the API, or null while something is empty or wrong. */
export function toPrices(
  order: AdminOrder,
  draft: PriceDraft,
  /** The suggested price of each item, as someone would type it. */
  suggestions: Map<number, string>,
): ConfirmPrice | null {
  const discountLimitPercent = readNumber(draft.discountLimit, {
    max: 100,
    decimals: 2,
    allowZero: true,
  });
  if (discountLimitPercent === null) return null;

  const items: ConfirmPrice['items'] = [];
  for (const item of order.items) {
    // The API wants every item, also the ones that are off the order.
    if (item.removedQuantity === item.quantity) {
      items.push({ id: item.id, isHeavy: false });
      continue;
    }
    const { isHeavy, price, surcharge, sheinPrices } = draft.items[item.id];
    const typed: ConfirmPrice['items'][number] = { id: item.id, isHeavy };
    if (isHeavy) {
      const unitPriceEgp = readNumber(price ?? suggestions.get(item.id) ?? '', {
        max: MAX_PRICE_EGP,
      });
      const heavySurchargeEgp = readNumber(surcharge.trim() || '0', {
        max: MAX_PRICE_EGP,
        allowZero: true,
      });
      if (unitPriceEgp === null || heavySurchargeEgp === null) return null;
      Object.assign(typed, { unitPriceEgp, heavySurchargeEgp });
    }
    if (sheinPrices) {
      const limits = { max: MAX_PRICE_AED, decimals: 2 };
      const originalPriceAed = readNumber(sheinPrices.original, limits);
      const discountedPriceAed = readNumber(sheinPrices.discounted, limits);
      if (
        originalPriceAed === null ||
        discountedPriceAed === null ||
        Number(discountedPriceAed) > Number(originalPriceAed)
      ) {
        return null;
      }
      Object.assign(typed, { originalPriceAed, discountedPriceAed });
    }
    items.push(typed);
  }
  return { items, discountLimitPercent };
}
