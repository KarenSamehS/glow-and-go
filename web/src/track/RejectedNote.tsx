import type { TrackedOrder } from '../api/orders.ts';

/** Tells the customer why their last payment was not accepted. */
export function RejectedNote({
  payment,
}: {
  payment: TrackedOrder['rejectedPayment'];
}) {
  if (!payment) return null;
  return (
    <p className="font-semibold text-error">
      Your last payment wasn't accepted.
      {payment.note && ` We wrote: “${payment.note}”`}
    </p>
  );
}
