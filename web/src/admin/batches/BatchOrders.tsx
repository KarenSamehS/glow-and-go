import { useQuery } from '@tanstack/react-query';
import { card, cardTitle, lineButton } from '../../layout/styles.ts';
import { changeStatus, orderList } from '../orders/orders-api.ts';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { OrderName } from './OrderName.tsx';

/** The paid orders of the batch, to mark once they are bought from SHEIN. */
export function BatchOrders({ batchId }: { batchId: number }) {
  // It shows the newest 20. The others follow as these are marked.
  const { data } = useQuery(
    orderList(
      new URLSearchParams({ batch: String(batchId), status: 'deposit_paid' }),
    ),
  );
  const marking = useChange((orderId: number) =>
    changeStatus(orderId, 'ordered'),
  );
  const orders = data?.orders ?? [];
  if (orders.length === 0 && !marking.error) return null;
  return (
    <section
      aria-label="Customer orders to buy from SHEIN"
      className={`${card} border-blush bg-blush`}
    >
      <h2 className={cardTitle}>Customer orders to buy from SHEIN</h2>
      <ul className="grid gap-3">
        {orders.map((order) => (
          <li
            key={order.id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
          >
            <OrderName order={order} />
            <button
              type="button"
              className={lineButton}
              aria-label={`Mark ordered: ${order.orderNumber}`}
              disabled={marking.isPending}
              onClick={() => marking.mutate(order.id)}
            >
              Mark ordered
            </button>
          </li>
        ))}
      </ul>
      <Problem error={marking.error} />
    </section>
  );
}
