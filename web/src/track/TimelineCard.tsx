import {
  type OrderStatus,
  paysNoDeposit,
  type TrackedOrder,
} from '../api/orders.ts';
import { formatTime } from '../common/format.ts';
import { card, cardTitle } from '../layout/styles.ts';

const LABELS: Record<OrderStatus, string> = {
  requested: 'Order received',
  quoted: 'Price confirmed',
  deposit_paid: 'Deposit paid',
  ordered: 'Ordered from SHEIN',
  arrived: 'Arrived in Egypt',
  out_for_delivery: 'Out for delivery',
  ready_for_pickup: 'Ready for pickup',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export function TimelineCard({ order }: { order: TrackedOrder }) {
  const lastStep =
    order.deliveryMethod === 'pickup' ? 'ready_for_pickup' : 'out_for_delivery';
  const steps: OrderStatus[] =
    order.status === 'cancelled'
      ? // Only what happened, because the rest never will.
        [...new Set(order.timeline.map(({ status }) => status))]
      : [
          'requested',
          'quoted',
          'deposit_paid',
          'ordered',
          'arrived',
          lastStep,
          'delivered',
        ];
  const now = steps.indexOf(order.status);

  return (
    <section className={`${card} border-line bg-paper`}>
      <h2 className={cardTitle}>Where it is</h2>
      <ol>
        {steps.map((status, index) => (
          <Step
            key={status}
            number={index + 1}
            label={
              status === 'out_for_delivery' && order.deliveryMethod === null
                ? 'Delivery or pickup'
                : status === 'deposit_paid' && paysNoDeposit(order)
                  ? 'No deposit needed'
                  : LABELS[status]
            }
            state={index < now ? 'done' : index === now ? 'now' : 'later'}
            // A step can happen twice, such as a price confirmed again.
            at={order.timeline.findLast((entry) => entry.status === status)?.at}
          />
        ))}
      </ol>
    </section>
  );
}

const DOT = {
  done: 'border-burgundy bg-burgundy text-cream',
  now: 'border-hotpink bg-hotpink text-white',
  later: 'border-line bg-paper text-quiet',
};

function Step({
  number,
  label,
  state,
  at,
}: {
  number: number;
  label: string;
  state: keyof typeof DOT;
  at?: string;
}) {
  return (
    <li
      aria-current={state === 'now' ? 'step' : undefined}
      className={`group relative flex gap-3.5 pb-4.5 last:pb-0 ${state === 'later' ? 'text-quiet' : ''}`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-8 bottom-0 left-4 w-0.5 group-last:hidden ${state === 'done' ? 'bg-burgundy' : 'bg-line'}`}
      />
      <span
        aria-hidden="true"
        className={`grid size-8.5 flex-none place-items-center rounded-full border-2 text-[15px] font-bold ${DOT[state]}`}
      >
        {number}
      </span>
      <div className="pt-1">
        <strong className={state === 'now' ? 'text-lg' : ''}>{label}</strong>
        {state !== 'later' && at && <p className="text-sm">{formatTime(at)}</p>}
      </div>
    </li>
  );
}
