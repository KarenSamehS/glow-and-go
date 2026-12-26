import type { City } from '../../api/orders.ts';
import { readNumber } from '../../common/read-number.ts';
import {
  newItem,
  type OrderItemValues,
  readQuantity,
} from '../../order/order-form.ts';
import type { ConfirmPrice } from './orders-api.ts';
import type { PriceDraft } from './price-draft.ts';
import type { SheinPrice } from './shein-price.ts';

/** The same limit as the API's, in add-order.dto.ts. */
const MAX_DEPOSIT_EGP = 9999999.99;

export interface AddItemValues extends OrderItemValues, SheinPrice {
  description: string;
  isHeavy: boolean;
  /** Null follows the suggestion. */
  price: string | null;
  surcharge: string;
}

/** What the owner types, as it is typed. */
export interface AddOrderValues {
  /** Empty until chosen. */
  sending: 'cart' | 'items' | '';
  cartUrl: string;
  items: AddItemValues[];
  name: string;
  phone: string;
  city: City | '';
  discountLimit: string;
  /** Empty until chosen. */
  deposit: 'paid' | 'none' | '';
  depositPaid: string;
}

/** The API's AddOrderDto, where each field is explained. */
export interface AddOrder {
  contactName: string;
  contactPhone?: string;
  city: City;
  cartUrl?: string;
  items: (Omit<ConfirmPrice['items'][number], 'id'> & {
    sheinUrl?: string;
    description?: string;
    size?: string;
    color?: string;
    quantity: number;
  })[];
  discountLimitPercent: string;
  depositPaidEgp: string;
}

export const newAddedItem = (): AddItemValues => ({
  ...newItem(),
  description: '',
  originalPrice: '',
  discountedPrice: '',
  isHeavy: false,
  price: null,
  surcharge: '',
});

export const emptyAddOrder = (discountLimit: string): AddOrderValues => ({
  sending: '',
  cartUrl: '',
  items: [newAddedItem()],
  name: '',
  phone: '',
  city: '',
  discountLimit,
  deposit: '',
  depositPaid: '',
});

export const readDeposit = (typed: string) =>
  readNumber(typed, { max: MAX_DEPOSIT_EGP, decimals: 2 });

/**
 * The items as the price preview takes them. They have no ids yet, so their
 * places in the list stand in for them.
 */
export const itemsToPrice = (items: AddItemValues[]) =>
  items.map(({ quantity }, id) => ({
    id,
    // A wrong quantity is marked at its field, and is not sent.
    quantity: readQuantity(quantity) ?? 1,
    removedQuantity: 0,
    suggestedUnitPriceEgp: null,
  }));

export const toPriceDraft = ({
  discountLimit,
  items,
}: Pick<AddOrderValues, 'discountLimit' | 'items'>): PriceDraft => ({
  discountLimit,
  items: Object.fromEntries(
    items.map(({ isHeavy, price, surcharge, ...item }, id) => [
      id,
      { isHeavy, price, surcharge, sheinPrice: item },
    ]),
  ),
});

/** Turns checked values, and the prices that were previewed, into a request. */
export function toAddOrder(
  values: AddOrderValues,
  prices: ConfirmPrice,
): AddOrder {
  const depositPaidEgp =
    values.deposit === 'none' ? '0' : readDeposit(values.depositPaid);
  if (values.city === '' || depositPaidEgp === null) {
    throw new Error('The form was not checked.');
  }
  const isCart = values.sending === 'cart';
  return {
    contactName: values.name.trim(),
    contactPhone: values.phone.trim() || undefined,
    city: values.city,
    cartUrl: isCart ? values.cartUrl.trim() : undefined,
    items: prices.items.map(({ id, ...price }) => {
      const item = values.items[id];
      const quantity = readQuantity(item.quantity);
      if (quantity === null) throw new Error('The number was not checked.');
      return {
        ...price,
        quantity,
        sheinUrl: item.sheinUrl.trim() || undefined,
        // Its field is only shown for a cart.
        description: (isCart && item.description.trim()) || undefined,
        size: item.size.trim() || undefined,
        color: item.color.trim() || undefined,
      };
    }),
    discountLimitPercent: prices.discountLimitPercent,
    depositPaidEgp,
  };
}
