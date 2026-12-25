import { cleanNumber } from '../common/clean-number.ts';
import type { City, OrderRequest } from '../api/orders.ts';

export const MAX_ITEMS = 50;
const MAX_QUANTITY = 99;

/** What the customer types, as they typed it. */
export interface OrderItemValues {
  sheinUrl: string;
  size: string;
  color: string;
  quantity: string;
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
  return { sheinUrl: '', size: '', color: '', quantity: '1' };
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

/** The number to send to the API, or null if it would refuse it. */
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
      const quantity = readQuantity(item.quantity);
      if (quantity === null) throw new Error('The number was not checked.');
      return {
        quantity,
        sheinUrl: item.sheinUrl.trim(),
        size: item.size.trim() || undefined,
        color: item.color.trim() || undefined,
      };
    }),
  };
}
