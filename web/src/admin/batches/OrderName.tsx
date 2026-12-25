import { Link } from 'react-router';
import type { OrderSummary } from '../orders/orders-api.ts';

export function OrderName({ order }: { order: OrderSummary }) {
  return (
    <span className="min-w-0 wrap-anywhere">
      <strong>{order.contactName}</strong>{' '}
      <Link
        to={`/admin/orders/${order.id}`}
        className="underline underline-offset-[3px]"
      >
        {order.orderNumber}
      </Link>
    </span>
  );
}
