import { useQuery } from '@tanstack/react-query';
import { Navigate, useLocation } from 'react-router';
import type { OrderLogin } from '../api/orders.ts';
import { lineButton, page, pageTitle } from '../layout/styles.ts';
import { ItemsCard } from './ItemsCard.tsx';
import { NextStep } from './NextStep.tsx';
import { TimelineCard } from './TimelineCard.tsx';
import { trackedOrder, trackingProblem } from './tracked-order.ts';

export function MyOrderPage() {
  const login = useLocation().state as OrderLogin | null;
  if (!login?.orderNumber || !login.phone) {
    return <Navigate to="/track" replace />;
  }
  return (
    <div className={page}>
      <title>Your order | Glow &amp; Go</title>
      <h1 className={pageTitle}>Order {login.orderNumber}</h1>
      <OrderDetails login={login} />
    </div>
  );
}

function OrderDetails({ login }: { login: OrderLogin }) {
  const {
    data: order,
    error,
    isFetching,
    refetch,
  } = useQuery(trackedOrder(login));

  // An order that is already open stays open if asking again fails.
  if (order) {
    return (
      <div className="mt-6 grid items-start gap-7 min-[860px]:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]">
        <div className="grid gap-4.5">
          <NextStep order={order} login={login} />
          <ItemsCard order={order} />
        </div>
        <TimelineCard order={order} />
      </div>
    );
  }
  if (isFetching || !error) {
    return (
      <p role="status" className="mt-4">
        Opening your order. This can take up to a minute.
      </p>
    );
  }
  return (
    <div className="mt-4 grid justify-items-start gap-4">
      <p role="alert" className="font-semibold text-error">
        {trackingProblem(error)}
      </p>
      <button
        type="button"
        className={lineButton}
        onClick={() => void refetch()}
      >
        Try again
      </button>
    </div>
  );
}
