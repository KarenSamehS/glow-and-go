import { Decimal } from '../common/money';

export interface CostedItem {
  /** Null until Karen puts it in a SHEIN order. */
  sheinOrderId: number | null;
  /** The confirmed price of the pieces still on the order. */
  toldEgp: Decimal;
  /** Null until Karen types it. */
  paidAed: Decimal | null;
  /** False if every piece was out of stock, so there is no price to wait for. */
  wasBought: boolean;
}

export interface BatchCosts {
  items: CostedItem[];
  sheinOrders: { id: number; aedToEgp: Decimal | null }[];
  weightChargesEgp: Decimal[];
}

/**
 * What a batch earned:
 *
 *   the prices told to customers
 *   - what was paid in each SHEIN order x that order's rate
 *   - every weight charge
 *
 * While something is missing, it is the profit from what is known so far, and
 * `isFinal` is false. Money SHEIN was paid still counts if the customer was
 * refunded, until Karen corrects the paid price.
 */
export function batchProfit({
  items,
  sheinOrders,
  weightChargesEgp,
}: BatchCosts) {
  const orders = sheinOrders.map(({ id, aedToEgp }) => {
    const own = items.filter((item) => item.sheinOrderId === id);
    const paidAed = sum(own.map((item) => item.paidAed ?? new Decimal(0)));
    return {
      id,
      toldEgp: sum(own.map((item) => item.toldEgp)),
      paidAed,
      /** Null until the rate is typed. Rounded here, so the orders add up. */
      paidEgp:
        aedToEgp &&
        paidAed.mul(aedToEgp).toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
      needsRate:
        !aedToEgp &&
        own.some((item) => item.paidAed !== null || item.wasBought),
    };
  });

  const missing = {
    itemsWithoutSheinOrder: items.filter(
      (item) => item.wasBought && item.sheinOrderId === null,
    ).length,
    paidPrices: items.filter(
      (item) =>
        item.wasBought && item.sheinOrderId !== null && item.paidAed === null,
    ).length,
    rates: orders.filter((order) => order.needsRate).length,
  };
  const toldEgp = sum(items.map((item) => item.toldEgp));
  const paidEgp = sum(orders.map((order) => order.paidEgp ?? new Decimal(0)));
  const weightEgp = sum(weightChargesEgp);
  return {
    sheinOrders: orders.map(({ id, toldEgp, paidAed, paidEgp }) => ({
      id,
      toldEgp,
      paidAed,
      paidEgp,
    })),
    toldEgp,
    paidEgp,
    weightEgp,
    profitEgp: toldEgp.sub(paidEgp).sub(weightEgp),
    missing,
    isFinal:
      items.length > 0 && Object.values(missing).every((count) => count === 0),
  };
}

const sum = (amounts: Decimal[]): Decimal => Decimal.sum(0, ...amounts);
