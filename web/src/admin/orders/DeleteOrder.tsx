import { useNavigate } from 'react-router';
import { formatEgp } from '../../common/format.ts';
import { ConfirmButton } from '../parts/ConfirmButton.tsx';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { type AdminOrder, deleteOrder } from './orders-api.ts';

/** Deletes the order for good, whatever its status. */
export function DeleteOrder({ order }: { order: AdminOrder }) {
  const navigate = useNavigate();
  const hasMoney =
    order.refunds.length > 0 ||
    order.payments.some(({ status }) => status !== 'rejected');
  const deleting = useChange(async () => {
    await deleteOrder(order.id, hasMoney);
    // Leave first, or this page would ask for an order that is gone.
    await navigate('/admin', { replace: true });
  });
  return (
    <div>
      <ConfirmButton
        label="Delete this customer order"
        question={warning(order)}
        confirm="Yes, delete it"
        disabled={deleting.isPending}
        onConfirm={() => deleting.mutate()}
      />
      <Problem error={deleting.error} />
    </div>
  );
}

function warning(order: AdminOrder): string {
  const paid = Number(order.paidEgp);
  return [
    paid > 0 &&
      `${order.contactName} paid ${formatEgp(paid)}, and you confirmed it. The record of that money is deleted too.`,
    order.paymentInReview &&
      `${order.contactName} sent a payment that you have not checked yet. It is deleted too.`,
    order.batch && `The profit of ${order.batch.name} changes.`,
    `Delete this customer order for good? You cannot get it back, and ${order.contactName} can no longer track it.`,
  ]
    .filter(Boolean)
    .join(' ');
}
