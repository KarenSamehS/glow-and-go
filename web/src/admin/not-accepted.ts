/** The API's fields, by the names they have in the forms. */
const FIELDS: Record<string, string> = {
  address: 'address',
  aedToEgp: 'rate',
  amountEgp: 'amount',
  cartUrl: 'cart link',
  city: 'city',
  color: 'color',
  confirmedEgp: 'amount',
  contactName: 'name',
  contactPhone: 'mobile number',
  courierFeeEgp: 'delivery fee',
  depositPaidEgp: 'deposit',
  description: 'what it is',
  discountLimitPercent: 'discount',
  discountedPriceAed: 'price after discount',
  heavySurchargeEgp: 'heavy extra',
  instapayReference: 'InstaPay reference',
  name: 'name',
  note: 'note',
  notes: 'notes',
  orderDate: 'day',
  originalPriceAed: 'original price in AED',
  paidAed: 'price you paid in AED',
  quantity: 'quantity',
  reason: 'reason',
  sheinUrl: 'SHEIN link',
  size: 'size',
  unitPriceEgp: 'price in EGP',
};

/**
 * Says which fields the API refused. The forms check the same rules first, so
 * this is mostly seen when the page is older than the API.
 */
export function notAccepted(mistakes: string[]): string {
  const fields = new Set(mistakes.map(readField));
  fields.delete(null);
  return fields.size === 0
    ? 'This was not accepted. Refresh this page and try again.'
    : `This was not accepted. Check: ${[...fields].join('; ')}. If that is right, refresh this page and try again.`;
}

/** Reads "items.1.sheinUrl must be..." as "item 2, SHEIN link". */
function readField(mistake: string): string | null {
  const [path] = mistake.split(' ', 1);
  const [, index, field] = /^(?:items\.(\d+)\.)?(\w+)$/.exec(path) ?? [];
  if (!field || !Object.hasOwn(FIELDS, field)) return null;
  return index ? `item ${Number(index) + 1}, ${FIELDS[field]}` : FIELDS[field];
}
