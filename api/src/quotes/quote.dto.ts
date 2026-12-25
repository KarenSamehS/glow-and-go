export class QuotedItemDto {
  /** The price of one piece. Null for a heavy item, which is priced by hand. */
  unitPriceEgp: string | null;
  lineTotalEgp: string | null;
}

export class DeliveryOptionDto {
  /** The heaviest order this fee covers, or null if weight does not matter. */
  maxWeightKg: number | null;
  feeEgp: string;
  /** The items and this delivery fee together. Null if itemsTotalEgp is. */
  totalEgp: string | null;
}

/** An estimate. The real price is confirmed later. */
export class QuoteDto {
  /** In the order they were sent. */
  items: QuotedItemDto[];
  /** True if there is a heavy item. The totals then leave it out. */
  hasUnpricedItems: boolean;
  /** Null if every item is heavy, so there is nothing to estimate. */
  itemsTotalEgp: string | null;
  /** Null if there is a heavy item, because 30% of part of an order misleads. */
  depositEgp: string | null;
  /** Cairo has two, because the weight is only known later. */
  deliveryOptions: DeliveryOptionDto[];
}
