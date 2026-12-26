import { useState } from 'react';
import { formatEgp, formatTime } from '../../common/format.ts';
import { card, cardTitle, textButton } from '../../layout/styles.ts';
import { ConfirmButton } from '../parts/ConfirmButton.tsx';
import { Pill } from '../parts/Pill.tsx';
import { Problem } from '../parts/Problem.tsx';
import { PAYMENT_STATUS, PAYMENT_TYPE } from '../payments/payment-words.ts';
import { reopenPayment } from '../payments/payments-api.ts';
import { Screenshot } from '../payments/Screenshot.tsx';
import { useChange } from '../queries.ts';
import type { AdminOrder, OrderPayment } from './orders-api.ts';

/** Every payment and refund of one order. */
export function PaymentsCard({ order }: { order: AdminOrder }) {
  return (
    <section aria-label="Payments" className={`${card} border-line bg-paper`}>
      <h2 className={cardTitle}>Payments</h2>
      {order.payments.length === 0 && <p>None yet.</p>}
      <ul className="grid gap-4">
        {order.payments.map((payment) => (
          <PaymentRow key={payment.id} order={order} payment={payment} />
        ))}
        {order.refunds.map((refund) => (
          <li key={`refund-${refund.id}`}>
            <strong>Sent back {formatEgp(refund.amountEgp)}</strong>
            <p className="text-sm wrap-anywhere">
              {refund.reason}. Reference {refund.instapayReference}
            </p>
            <p className="text-sm text-quiet">
              {formatTime(refund.refundedAt)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PaymentRow({
  order,
  payment,
}: {
  order: AdminOrder;
  payment: OrderPayment;
}) {
  const [showsImage, setShowsImage] = useState(false);
  const undoing = useChange(() => reopenPayment(payment.id));
  const { label, look } = PAYMENT_STATUS[payment.status];
  // The API has the full rules. These are the ones that can be seen here.
  const statuses =
    payment.type === 'deposit'
      ? ['quoted', 'deposit_paid']
      : [
          'deposit_paid',
          'ordered',
          'arrived',
          'out_for_delivery',
          'ready_for_pickup',
          'delivered',
        ];
  const canUndo =
    payment.status !== 'pending' &&
    !order.paymentInReview &&
    statuses.includes(order.status);

  return (
    <li className="grid gap-1.5">
      <div className="flex items-start justify-between gap-3">
        <strong>
          {PAYMENT_TYPE[payment.type]},{' '}
          {formatEgp(payment.confirmedEgp ?? payment.expectedEgp)}
        </strong>
        <Pill look={look}>{label}</Pill>
      </div>
      <p className="text-sm wrap-anywhere">
        {payment.instapayReference && `Reference ${payment.instapayReference}`}
        <span className="block text-quiet">
          {formatTime(payment.submittedAt)}
        </span>
        {!payment.hasScreenshot && (
          <span className="block">Recorded in the dashboard</span>
        )}
        {payment.rejectNote}
      </p>
      <div className="flex flex-wrap gap-x-5">
        {payment.hasScreenshot && (
          <button
            type="button"
            aria-expanded={showsImage}
            className={textButton}
            onClick={() => setShowsImage(!showsImage)}
          >
            {showsImage ? 'Hide the screenshot' : 'See the screenshot'}
          </button>
        )}
        {canUndo && (
          <ConfirmButton
            label={
              payment.status === 'confirmed' ? 'Undo confirm' : 'Undo reject'
            }
            question="Check this payment again?"
            confirm="Yes, undo it"
            disabled={undoing.isPending}
            onConfirm={() => undoing.mutate()}
          />
        )}
      </div>
      <Problem error={undoing.error} />
      {showsImage && <Screenshot paymentId={payment.id} />}
    </li>
  );
}
