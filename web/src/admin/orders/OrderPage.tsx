import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { formatTime } from '../../common/format.ts';
import { pageTitle } from '../../layout/styles.ts';
import { Loaded } from '../parts/Loaded.tsx';
import { Pill } from '../parts/Pill.tsx';
import { CustomerCard } from './CustomerCard.tsx';
import { DeleteOrder } from './DeleteOrder.tsx';
import { HistoryCard } from './HistoryCard.tsx';
import { ItemsCard } from './ItemsCard.tsx';
import { MessageCard } from './MessageCard.tsx';
import { NextStep } from './NextStep.tsx';
import { STATUS } from './order-words.ts';
import { type AdminOrder, oneOrder } from './orders-api.ts';
import { PaymentsCard } from './PaymentsCard.tsx';

export function OrderPage() {
  const { id = '' } = useParams();
  const order = useQuery(oneOrder(id));
  return (
    <>
      <title>Customer order | Glow &amp; Go</title>
      <Link
        to="/admin"
        className="font-semibold underline underline-offset-[3px]"
      >
        All customer orders
      </Link>
      <div className="mt-3">
        {/* The key empties every form when another order opens. */}
        <Loaded query={order}>
          {(order) => <Order key={order.id} order={order} />}
        </Loaded>
      </div>
    </>
  );
}

function Order({ order }: { order: AdminOrder }) {
  const { label, look } = STATUS[order.status];
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className={`${pageTitle} wrap-anywhere`}>{order.contactName}</h1>
        <Pill look={order.quoteExpired ? 'over' : look}>
          {order.quoteExpired ? 'Price expired' : label}
        </Pill>
      </div>
      <p className="mt-1.5">
        Customer order {order.orderNumber}, sent {formatTime(order.createdAt)}
        {order.batch && (
          <>
            , in{' '}
            <Link
              to={`/admin/batches/${order.batch.id}`}
              className="underline underline-offset-[3px]"
            >
              {order.batch.name}
            </Link>
          </>
        )}
      </p>
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
        <div className="grid gap-4.5">
          <NextStep order={order} />
          <ItemsCard order={order} />
        </div>
        <div className="grid gap-4.5">
          <MessageCard order={order} />
          <CustomerCard order={order} />
          <PaymentsCard order={order} />
          <HistoryCard order={order} />
          <DeleteOrder order={order} />
        </div>
      </div>
    </>
  );
}
