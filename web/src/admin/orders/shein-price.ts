import { readNumber } from '../../common/read-number.ts';

const LIMITS = { max: 9999.99, decimals: 2 };
const PRICE_MESSAGE = 'Type a price in AED, such as 49.90';

/** SHEIN's price of an item, as it is typed. Customers are never asked for it. */
export interface SheinPrice {
  originalPrice: string;
  /** Empty when there is no discount. */
  discountedPrice: string;
}

// These repeat the API's rules, so a mistake shows next to its field.
export const priceRules = {
  originalPrice: (typed: string) =>
    readNumber(typed, LIMITS) !== null || PRICE_MESSAGE,
  discountedPrice: (typed: string, originalPrice: string) => {
    if (typed.trim() === '') return true;
    const discounted = readNumber(typed, LIMITS);
    if (discounted === null) return PRICE_MESSAGE;
    const original = readNumber(originalPrice, LIMITS);
    return (
      original === null ||
      Number(discounted) <= Number(original) ||
      'This must not be more than the original price'
    );
  },
};

/** What to send to the API, or null while something is empty or wrong. */
export function readSheinPrice({ originalPrice, discountedPrice }: SheinPrice) {
  const originalPriceAed = readNumber(originalPrice, LIMITS);
  if (
    originalPriceAed === null ||
    priceRules.discountedPrice(discountedPrice, originalPrice) !== true
  ) {
    return null;
  }
  return {
    originalPriceAed,
    discountedPriceAed: readNumber(discountedPrice, LIMITS) ?? originalPriceAed,
  };
}
