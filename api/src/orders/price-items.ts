import { BadRequestException } from '@nestjs/common';
import { Decimal } from '../common/money';
import type { PricingService } from '../pricing/pricing.service';
import type { ConfirmItemPriceDto, ConfirmPriceDto } from './change-order.dto';
import type { LockedOrder } from './lock-order';

/**
 * Works out what Karen's prices for an order come to, for the preview and for
 * confirming alike. It saves nothing.
 */
export function priceItems(
  order: Pick<LockedOrder, 'items' | 'discountLimitPercent'>,
  body: ConfirmPriceDto,
  aedToEgp: Decimal,
  depositPercent: Decimal,
  pricing: PricingService,
) {
  const discountLimitPercent = body.discountLimitPercent
    ? new Decimal(body.discountLimitPercent)
    : order.discountLimitPercent;

  const items = matchItems(order.items, body.items).map(([item, price]) => {
    const originalPriceAed = new Decimal(
      price.originalPriceAed ?? item.originalPriceAed,
    );
    const discountedPriceAed = new Decimal(
      price.discountedPriceAed ?? item.discountedPriceAed,
    );
    const calculated = pricing.itemPrice({
      originalPriceAed,
      discountedPriceAed,
      discountLimitPercent,
      aedToEgp,
    });
    const unitPriceEgp = price.unitPriceEgp
      ? new Decimal(price.unitPriceEgp)
      : calculated.unitPriceEgp;
    const heavySurchargeEgp = new Decimal(price.heavySurchargeEgp ?? 0);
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
          quantity: item.quantity - item.removedQuantity,
        }),
      },
    };
  });

  const itemsTotalEgp = pricing.itemsTotal(
    items.map(({ prices }) => prices.lineTotalEgp),
  );
  return {
    discountLimitPercent,
    items,
    itemsTotalEgp,
    depositEgp: pricing.deposit(itemsTotalEgp, depositPercent),
  };
}

/** Pairs each item with its price. Every item must have exactly one. */
function matchItems(
  items: LockedOrder['items'],
  prices: ConfirmItemPriceDto[],
): [LockedOrder['items'][number], ConfirmItemPriceDto][] {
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
