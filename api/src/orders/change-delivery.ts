import { BadRequestException, ConflictException } from '@nestjs/common';
import { Decimal } from '../common/money';
import type {
  City,
  DeliveryMethod,
  OrderStatus,
} from '../generated/prisma/enums';
import type { PricingService } from '../pricing/pricing.service';

/** After these, the order is on its way, so its delivery is settled. */
const BEFORE_IT_GOES_OUT: OrderStatus[] = [
  'requested',
  'quoted',
  'deposit_paid',
  'ordered',
  'arrived',
];

interface Delivery {
  status: OrderStatus;
  city: City;
  /** The fee Karen set for this order, if any. */
  courierFeeEgp: Decimal | null;
  /** This, the address and the fee are empty until the customer chooses. */
  deliveryMethod: DeliveryMethod | null;
  address: string | null;
  itemsTotalEgp: Decimal | null;
}

interface DeliveryChange {
  city?: City;
  courierFeeEgp?: string;
  deliveryMethod?: DeliveryMethod;
  address?: string;
}

/**
 * What a courier costs for this order: the fee Karen set, or the fixed one in
 * Alexandria. Null in Cairo until Karen sets it, because it depends on the
 * weight.
 */
export function getCourierFee(
  order: Pick<Delivery, 'city' | 'courierFeeEgp'>,
  alexandriaFeeEgp: Decimal,
): Decimal | null {
  return (
    order.courierFeeEgp ??
    (order.city === 'alexandria' ? alexandriaFeeEgp : null)
  );
}

/**
 * Works out the fields to save when the delivery changes, for a customer's
 * choice and for Karen's corrections alike. The fee joins the total here. The
 * caller has locked the order.
 */
export function changeDelivery(
  order: Delivery,
  change: DeliveryChange,
  alexandriaFeeEgp: Decimal,
  pricing: PricingService,
) {
  const isNewCity = change.city !== undefined && change.city !== order.city;
  const isNewFee =
    change.courierFeeEgp !== undefined &&
    !order.courierFeeEgp?.eq(change.courierFeeEgp);
  const isNewMethod =
    change.deliveryMethod !== undefined &&
    change.deliveryMethod !== order.deliveryMethod;
  const feeMayChange = isNewCity || isNewFee || isNewMethod;

  if (feeMayChange && !BEFORE_IT_GOES_OUT.includes(order.status)) {
    throw new ConflictException(
      'The delivery can change only before the order goes out.',
    );
  }
  if (isNewMethod && order.status !== 'arrived') {
    throw new ConflictException(
      'Delivery or pickup is chosen once the order has arrived.',
    );
  }

  // Another city has another fee, so an earlier choice no longer holds.
  const before = isNewCity
    ? { courierFeeEgp: null, deliveryMethod: null, address: null }
    : order;
  const deliveryMethod = change.deliveryMethod ?? before.deliveryMethod;
  if (deliveryMethod !== 'courier' && change.address !== undefined) {
    throw new BadRequestException('Only a delivery by courier has an address.');
  }
  const address =
    deliveryMethod === 'courier' ? (change.address ?? before.address) : null;
  if (deliveryMethod === 'courier' && address === null) {
    throw new BadRequestException('A courier needs an address.');
  }
  // The fee is not worked out again, so new settings never change a fee that
  // the customer already saw.
  if (!feeMayChange) return { address };

  const city = change.city ?? order.city;
  const courierFeeEgp =
    change.courierFeeEgp === undefined
      ? before.courierFeeEgp
      : new Decimal(change.courierFeeEgp);
  let deliveryFeeEgp: Decimal | null = null;
  if (deliveryMethod === 'pickup') {
    deliveryFeeEgp = new Decimal(0);
  } else if (deliveryMethod === 'courier') {
    deliveryFeeEgp = getCourierFee({ city, courierFeeEgp }, alexandriaFeeEgp);
    if (deliveryFeeEgp === null) {
      throw new ConflictException('The delivery fee is not set yet.');
    }
  }
  return {
    city,
    courierFeeEgp,
    deliveryMethod,
    address,
    deliveryFeeEgp,
    totalEgp:
      order.itemsTotalEgp &&
      pricing.total(order.itemsTotalEgp, deliveryFeeEgp ?? new Decimal(0)),
  };
}
