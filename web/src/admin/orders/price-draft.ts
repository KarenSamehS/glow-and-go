import { readNumber, toTyped } from '../../common/read-number.ts';
import type { AdminOrder, ConfirmPrice, OrderItem } from './orders-api.ts';
import { readSheinPrice, type SheinPrice } from './shein-price.ts';

export const MAX_PRICE_EGP = 999999;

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
      /** Null keeps the one that is saved. */
      sheinPrice: SheinPrice | null;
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
          sheinPrice:
            item.originalPriceAed === null
              ? { originalPrice: '', discountedPrice: '' }
              : null,
        },
      ]),
    ),
  };
}

/**
 * What to send to the API, or null if the discount limit is wrong.
 *
 * A price that is empty or wrong is left out and makes `isComplete` false. The
 * API can then already suggest prices for the rest, but not confirm them.
 */
export function toPrices(
  order: {
    items: Pick<
      OrderItem,
      'id' | 'quantity' | 'removedQuantity' | 'suggestedUnitPriceEgp'
    >[];
  },
  draft: PriceDraft,
  /** The suggested price of each item, as someone would type it. */
  suggestions: Map<number, string>,
): { prices: ConfirmPrice; isComplete: boolean } | null {
  const discountLimitPercent = readNumber(draft.discountLimit, {
    max: 100,
    decimals: 2,
    allowZero: true,
  });
  if (discountLimitPercent === null) return null;

  let isComplete = true;
  const items: ConfirmPrice['items'] = [];
  for (const item of order.items) {
    // The API wants every item, also the ones that are off the order.
    if (item.removedQuantity === item.quantity) {
      items.push({ id: item.id, isHeavy: false });
      continue;
    }
    const { isHeavy, price, surcharge, sheinPrice } = draft.items[item.id];
    const typed: ConfirmPrice['items'][number] = {
      id: item.id,
      isHeavy: false,
    };
    if (isHeavy) {
      const unitPriceEgp = readNumber(price ?? suggestions.get(item.id) ?? '', {
        max: MAX_PRICE_EGP,
      });
      const heavySurchargeEgp = readNumber(surcharge.trim() || '0', {
        max: MAX_PRICE_EGP,
        allowZero: true,
      });
      if (unitPriceEgp === null || heavySurchargeEgp === null) {
        isComplete = false;
      } else {
        Object.assign(typed, {
          isHeavy: true,
          unitPriceEgp,
          heavySurchargeEgp,
        });
      }
    }
    if (sheinPrice) {
      const price = readSheinPrice(sheinPrice);
      if (price === null) isComplete = false;
      else Object.assign(typed, price);
    }
    items.push(typed);
  }
  return { prices: { items, discountLimitPercent }, isComplete };
}
