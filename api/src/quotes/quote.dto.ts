export class QuotedItemDto {
  /** The price of one piece. */
  unitPriceEgp: string;
  lineTotalEgp: string;
}

export class DeliveryOptionDto {
  /** The heaviest order this fee covers, or null if weight does not matter. */
  maxWeightKg: number | null;
  feeEgp: string;
  /** The items and this delivery fee together. */
  totalEgp: string;
}

/** An estimate. It leaves out surcharges for heavy items. */
export class QuoteDto {
  /** In the order they were sent. */
  items: QuotedItemDto[];
  itemsTotalEgp: string;
  depositEgp: string;
  /** Cairo has two, because the weight is only known later. */
  deliveryOptions: DeliveryOptionDto[];
}
