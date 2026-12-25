import { Injectable } from '@nestjs/common';
import { Decimal } from '../common/money';

export interface ItemPriceInput {
  /** SHEIN's price before any discount or coupon. */
  originalPriceAed: Decimal;
  /** The same as the original price when there is no discount. */
  discountedPriceAed: Decimal;
  /** The most of SHEIN's discount that is passed on, such as 20. */
  discountLimitPercent: Decimal;
  aedToEgp: Decimal;
}

export interface ItemPrice {
  chargedPriceAed: Decimal;
  unitPriceEgp: Decimal;
}

/**
 * Every price calculation in the app, for suggested and confirmed prices.
 *
 * It only does sums. The caller passes in the rate and the settings, so an
 * order is always priced at its own saved rate, not today's.
 */
@Injectable()
export class PricingService {
  /** The price of one piece, before any heavy surcharge. */
  itemPrice(input: ItemPriceInput): ItemPrice {
    const lowestPriceAed = input.originalPriceAed
      .mul(new Decimal(100).sub(input.discountLimitPercent))
      .div(100);
    // Rounded to two decimals because that is how it is saved. The EGP price
    // can then always be worked out again from the saved AED price.
    const chargedPriceAed = roundHalfUp(
      Decimal.max(input.discountedPriceAed, lowestPriceAed),
      2,
    );
    return {
      chargedPriceAed,
      unitPriceEgp: roundHalfUp(chargedPriceAed.mul(input.aedToEgp), 0),
    };
  }

  /** `quantity` leaves out pieces that were taken off the order. */
  lineTotal(line: {
    unitPriceEgp: Decimal;
    heavySurchargeEgp: Decimal;
    quantity: number;
  }): Decimal {
    return line.unitPriceEgp.add(line.heavySurchargeEgp).mul(line.quantity);
  }

  /**
   * What items cost before Karen has looked at them, with nothing extra for
   * heavy ones.
   */
  suggestedItemsTotal(
    items: {
      originalPriceAed: string;
      discountedPriceAed: string;
      quantity: number;
    }[],
    terms: Pick<ItemPriceInput, 'discountLimitPercent' | 'aedToEgp'>,
  ): Decimal {
    return this.itemsTotal(
      items.map((item) =>
        this.lineTotal({
          unitPriceEgp: this.itemPrice({
            ...terms,
            originalPriceAed: new Decimal(item.originalPriceAed),
            discountedPriceAed: new Decimal(item.discountedPriceAed),
          }).unitPriceEgp,
          heavySurchargeEgp: new Decimal(0),
          quantity: item.quantity,
        }),
      ),
    );
  }

  itemsTotal(lineTotalsEgp: Decimal[]): Decimal {
    return sum(lineTotalsEgp);
  }

  /** Taken from the items total, so delivery is never part of it. */
  deposit(itemsTotalEgp: Decimal, depositPercent: Decimal): Decimal {
    return roundHalfUp(itemsTotalEgp.mul(depositPercent).div(100), 0);
  }

  total(itemsTotalEgp: Decimal, deliveryFeeEgp: Decimal): Decimal {
    return itemsTotalEgp.add(deliveryFeeEgp);
  }

  /** Below zero means Glow & Go owes the customer. */
  balance(order: {
    totalEgp: Decimal;
    confirmedPaymentsEgp: Decimal[];
    refundsEgp: Decimal[];
  }): Decimal {
    return order.totalEgp
      .sub(sum(order.confirmedPaymentsEgp))
      .add(sum(order.refundsEgp));
  }
}

function sum(amounts: Decimal[]): Decimal {
  return amounts.reduce((total, amount) => total.add(amount), new Decimal(0));
}

function roundHalfUp(amount: Decimal, decimals: number): Decimal {
  return amount.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
}
