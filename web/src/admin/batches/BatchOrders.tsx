import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { card, cardTitle, lineButton } from '../../layout/styles.ts';
import {
  changeStatus,
  orderList,
  type OrderSummary,
} from '../orders/orders-api.ts';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { addOrders, type Batch, type BatchProfit } from './batches-api.ts';

/** Paid orders that can join the batch, and bought ones to mark as ordered. */
export function BatchOrders({
  batch,
  profit,
}: {
  batch: Batch;
  profit: BatchProfit;
}) {
  // Each shows the newest 20. The others follow as these are dealt with.
  const { data: free } = useQuery({
    ...orderList(new URLSearchParams({ need: 'batch' })),
    enabled: batch.status === 'open',
  });
  const { data: paid } = useQuery(
    orderList(
      new URLSearchParams({ batch: String(batch.id), status: 'deposit_paid' }),
    ),
  );
  const adding = useChange((orderId: number) => addOrders(batch.id, [orderId]));
  const marking = useChange((orderId: number) =>
    changeStatus(orderId, 'ordered'),
  );

  const toBuy = new Set(
    profit.itemsWithoutSheinOrder.map(({ orderId }) => orderId),
  );
  const bought = new Set(
    profit.sheinOrders.flatMap(({ items }) =>
      items.map(({ orderId }) => orderId),
    ),
  );
  const ready =
    paid?.orders.filter(({ id }) => bought.has(id) && !toBuy.has(id)) ?? [];

  return (
    <>
      {batch.status === 'open' && (
        <OrdersToMove
          title="Paid, but in no batch"
          orders={free?.orders ?? []}
          button={`Add to ${batch.name}`}
          isBusy={adding.isPending}
          error={adding.error}
          onMove={adding.mutate}
        />
      )}
      <OrdersToMove
        title="Bought, not marked yet"
        orders={ready}
        button="Mark ordered"
        isBusy={marking.isPending}
        error={marking.error}
        onMove={marking.mutate}
      />
    </>
  );
}

function OrdersToMove({
  title,
  orders,
  button,
  isBusy,
  error,
  onMove,
}: {
  title: string;
  orders: OrderSummary[];
  button: string;
  isBusy: boolean;
  error: Error | null;
  onMove: (orderId: number) => void;
}) {
  if (orders.length === 0 && !error) return null;
  return (
    <section aria-label={title} className={`${card} border-blush bg-blush`}>
      <h2 className={cardTitle}>{title}</h2>
      <ul className="grid gap-3">
        {orders.map((order) => (
          <li
            key={order.id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
          >
            <span className="min-w-0 wrap-anywhere">
              <strong>{order.contactName}</strong>{' '}
              <Link
                to={`/admin/orders/${order.id}`}
                className="underline underline-offset-[3px]"
              >
                {order.orderNumber}
              </Link>
            </span>
            <button
              type="button"
              className={lineButton}
              aria-label={`${button}: ${order.orderNumber}`}
              disabled={isBusy}
              onClick={() => onMove(order.id)}
            >
              {button}
            </button>
          </li>
        ))}
      </ul>
      <Problem error={error} />
    </section>
  );
}
