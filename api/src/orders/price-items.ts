import { BadRequestException } from '@nestjs/common';
import { Decimal } from '../common/money';
import type { PricingService } from '../pricing/pricing.service';
import type { ConfirmItemPriceDto, ConfirmPriceDto } from './change-order.dto';
import type { LockedOrder } from './lock-order';

/** An item of a saved order, or of one that is still being added. */
type ItemToPrice = Pick<
  LockedOrder['items'][number],
  | 'id'
  | 'quantity'
  | 'removedQuantity'
  | 'originalPriceAed'
  | 'discountedPriceAed'
>;

/**
 * Works out what Karen's prices for an order come to, for the preview and for
 * confirming alike. It saves nothing.
 *
 * An item without SHEIN's price has no price yet, and neither has the order,
 * unless every piece of that item was taken off.
 */
export function priceItems(
  order: { items: ItemToPrice[]; discountLimitPercent: Decimal },
  body: ConfirmPriceDto,
  aedToEgp: Decimal,
  depositPercent: Decimal,
  pricing: PricingService,
) {
  const discountLimitPercent = body.discountLimitPercent
    ? new Decimal(body.discountLimitPercent)
    : order.discountLimitPercent;

  const items = matchItems(order.items, body.items).map(([item, price]) => {
    const quantity = item.quantity - item.removedQuantity;
    const heavySurchargeEgp = new Decimal(price.heavySurchargeEgp ?? 0);
    const original = price.originalPriceAed ?? item.originalPriceAed;
    const discounted = price.discountedPriceAed ?? item.discountedPriceAed;
    if (original === null || discounted === null) {
      return {
        id: item.id,
        suggestedUnitPriceEgp: null,
        prices: {
          isHeavy: price.isHeavy,
          heavySurchargeEgp,
          lineTotalEgp: quantity === 0 ? new Decimal(0) : null,
        },
      };
    }
    const originalPriceAed = new Decimal(original);
    const discountedPriceAed = new Decimal(discounted);
    const calculated = pricing.itemPrice({
      originalPriceAed,
      discountedPriceAed,
      discountLimitPercent,
      aedToEgp,
    });
    const unitPriceEgp = price.unitPriceEgp
      ? new Decimal(price.unitPriceEgp)
      : calculated.unitPriceEgp;
    return {
      id: item.id,
      suggestedUnitPriceEgp: calculated.unitPriceEgp,
      prices: {
        isHeavy: price.isHeavy,
        originalPriceAed,
        discountedPriceAed,
        chargedPriceAed: calculated.chargedPriceAed,
        unitPriceEgp,
        heavySurchargeEgp,
        lineTotalEgp: pricing.lineTotal({
          unitPriceEgp,
          heavySurchargeEgp,
          quantity,
        }),
      },
    };
  });

  const lineTotalsEgp = items.map(({ prices }) => prices.lineTotalEgp);
  if (!lineTotalsEgp.every((total) => total !== null)) {
    return { discountLimitPercent, items, totals: null };
  }
  const itemsTotalEgp = pricing.itemsTotal(lineTotalsEgp);
  return {
    discountLimitPercent,
    items,
    totals: {
      itemsTotalEgp,
      depositEgp: pricing.deposit(itemsTotalEgp, depositPercent),
    },
  };
}

/** Pairs each item with its price. Every item must have exactly one. */
function matchItems(
  items: ItemToPrice[],
  prices: ConfirmItemPriceDto[],
): [ItemToPrice, ConfirmItemPriceDto][] {
  const byId = new Map(prices.map((price) => [price.id, price]));
  if (prices.length !== items.length) {
    throw new BadRequestException('Send every item of the order, once.');
  }
  return items.map((item) => {
    const price = byId.get(item.id);
    if (!price) {
      throw new BadRequestException('Send every item of the order, once.');
    }
    const isPricedByHand =
      price.unitPriceEgp !== undefined || Number(price.heavySurchargeEgp) > 0;
    if (!price.isHeavy && isPricedByHand) {
      throw new BadRequestException(
        'Only heavy items take a typed price or a surcharge.',
      );
    }
    return [item, price];
  });
}
