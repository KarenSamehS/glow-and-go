import { Decimal } from '../common/money';

export interface CostedItem {
  /** The confirmed price of the pieces still on the order. */
  toldEgp: Decimal;
  /** Null until Karen types it. */
  paidAed: Decimal | null;
}

export interface BatchCosts {
  items: CostedItem[];
  /** What 1 AED cost Karen. Null until it is typed. */
  aedToEgp: Decimal | null;
  weightChargesEgp: Decimal[];
}

/**
 * What a batch earned:
 *
 *   the prices told to customers
 *   - what SHEIN was paid x the batch's rate
 *   - every weight charge
 *
 * While something is missing, it is the profit from what is known so far, and
 * `isFinal` is false. Money SHEIN was paid still counts if the customer was
 * refunded, until Karen corrects the paid price.
 */
export function batchProfit({ items, aedToEgp, weightChargesEgp }: BatchCosts) {
  /** In the order of `items`. Rounded here, so the shown amounts add up. */
  const itemsPaidEgp = items.map(
    ({ paidAed }) =>
      aedToEgp &&
      paidAed &&
      paidAed.mul(aedToEgp).toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
  );
  const missing = {
    paidPrices: items.filter(({ paidAed }) => paidAed === null).length,
    rate: items.length > 0 && aedToEgp === null,
  };
  const toldEgp = sum(items.map((item) => item.toldEgp));
  const knownPaidEgp = sum(itemsPaidEgp);
  const weightEgp = sum(weightChargesEgp);
  return {
    itemsPaidEgp,
    toldEgp,
    paidAed: sum(items.map((item) => item.paidAed)),
    paidEgp: aedToEgp && knownPaidEgp,
    weightEgp,
    profitEgp: toldEgp.sub(knownPaidEgp).sub(weightEgp),
    missing,
    isFinal: items.length > 0 && missing.paidPrices === 0 && !missing.rate,
  };
}

const sum = (amounts: (Decimal | null)[]): Decimal =>
  Decimal.sum(0, ...amounts.map((amount) => amount ?? 0));
