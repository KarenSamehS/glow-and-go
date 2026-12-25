import type { City, OrderRequest } from '../api/orders.ts';

export const MAX_ITEMS = 50;
const MAX_QUANTITY = 99;
const MAX_PRICE_AED = 9999.99;

/** What the customer types, as they typed it. */
export interface OrderItemValues {
  sheinUrl: string;
  size: string;
  color: string;
  quantity: string;
  originalPrice: string;
  /** Empty when there is no discount. */
  discountedPrice: string;
}

export interface OrderValues {
  /** Empty until chosen. Only the fields of this choice are shown and sent. */
  sending: 'cart' | 'items' | '';
  cartUrl: string;
  items: OrderItemValues[];
  name: string;
  phone: string;
  /** Empty until chosen, so nobody orders to a city by accident. */
  city: City | '';
}

export function newItem(): OrderItemValues {
  return {
    sheinUrl: '',
    size: '',
    color: '',
    quantity: '1',
    originalPrice: '',
    discountedPrice: '',
  };
}

export function emptyOrder(): OrderValues {
  return {
    sending: '',
    cartUrl: '',
    items: [newItem()],
    name: '',
    phone: '',
    city: '',
  };
}

/** Arabic keyboards type ٤٩٫٩٠ and some people type 49,90. Both mean 49.90. */
function cleanNumber(typed: string): string {
  return typed
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[٫,]/g, '.')
    .trim();
}

/** The number to send to the API, or null if it would refuse it. */
export function readPrice(typed: string): string | null {
  const price = cleanNumber(typed);
  const isPrice =
    /^[0-9]{1,4}(\.[0-9]{1,2})?$/.test(price) &&
    Number(price) > 0 &&
    Number(price) <= MAX_PRICE_AED;
  return isPrice ? price : null;
}

export function readQuantity(typed: string): number | null {
  const quantity = cleanNumber(typed);
  const isQuantity =
    /^[0-9]{1,2}$/.test(quantity) &&
    Number(quantity) >= 1 &&
    Number(quantity) <= MAX_QUANTITY;
  return isQuantity ? Number(quantity) : null;
}

// These repeat the API's rules, so a mistake shows next to its field. The API
// checks everything again and has the last word.
const PRICE_MESSAGE = 'Type a price in AED, such as 49.90';

export const rules = {
  sending: (value: string) => value !== '' || 'Choose a cart or single items',
  cartUrl: (value: string) =>
    isSheinLink(value.trim()) ||
    'Paste the link of your cart. It starts with https:// and is on shein.com',
  sheinUrl: (value: string) =>
    isSheinLink(value.trim()) ||
    'Paste the link of one item. It starts with https:// and is on shein.com',
  quantity: (value: string) =>
    readQuantity(value) !== null || `Type a number from 1 to ${MAX_QUANTITY}`,
  originalPrice: (value: string) => readPrice(value) !== null || PRICE_MESSAGE,
  discountedPrice: (value: string, originalPrice: string) => {
    if (value.trim() === '') return true;
    const discounted = readPrice(value);
    if (discounted === null) return PRICE_MESSAGE;
    const original = readPrice(originalPrice);
    return (
      original === null ||
      Number(discounted) <= Number(original) ||
      'This must not be more than the original price'
    );
  },
  name: (value: string) => value.trim() !== '' || 'Type your name',
  phone: (value: string) =>
    isEgyptianMobile(value) ||
    'Type an Egyptian mobile number, such as 01012345678',
  city: (value: string) => value !== '' || 'Choose your city',
};

function isSheinLink(value: string): boolean {
  if (value.length > 2048 || /[\s\\]/.test(value) || !URL.canParse(value)) {
    return false;
  }
  const { protocol, hostname } = new URL(value);
  return (
    protocol === 'https:' &&
    (hostname === 'shein.com' || hostname.endsWith('.shein.com'))
  );
}

function isEgyptianMobile(value: string): boolean {
  const digits = cleanNumber(value).replace(/[\s\-().\p{Cf}]/gu, '');
  return /^(\+20|0020|20)?0?1[0125][0-9]{8}$/.test(digits);
}

/** Turns checked values into what the API expects. */
export function toOrderRequest(values: OrderValues): OrderRequest {
  if (values.city === '') throw new Error('The city was not checked.');
  const customer = {
    contactName: values.name.trim(),
    contactPhone: values.phone.trim(),
    city: values.city,
  };
  if (values.sending === 'cart') {
    return { ...customer, cartUrl: values.cartUrl.trim() };
  }
  return {
    ...customer,
    items: values.items.map((item) => {
      const originalPriceAed = readPrice(item.originalPrice);
      const quantity = readQuantity(item.quantity);
      if (originalPriceAed === null || quantity === null) {
        throw new Error('The numbers were not checked.');
      }
      return {
        originalPriceAed,
        discountedPriceAed: readPrice(item.discountedPrice) ?? originalPriceAed,
        quantity,
        sheinUrl: item.sheinUrl.trim(),
        size: item.size.trim() || undefined,
        color: item.color.trim() || undefined,
      };
    }),
  };
}
