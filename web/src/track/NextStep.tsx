import { type ReactNode, useRef } from 'react';
import type { OrderLogin, TrackedOrder } from '../api/orders.ts';
import { formatEgp } from '../common/format.ts';
import { card, cardTitle } from '../layout/styles.ts';
import { DeliveryCard } from './DeliveryCard.tsx';
import { PaymentCard } from './PaymentCard.tsx';
import { RejectedNote } from './RejectedNote.tsx';

/** The one thing that matters now: what to do, or what we are doing. */
export function NextStep({
  order,
  login,
}: {
  order: TrackedOrder;
  login: OrderLogin;
}) {
  const box = useRef<HTMLDivElement>(null);
  // A form that was sent is replaced by its result. Moving the focus there
  // brings it into view and has screen readers read it.
  const showResult = () => box.current?.focus();

  return (
    <div ref={box} tabIndex={-1} className="outline-none">
      <Step order={order} login={login} onDone={showResult} />
    </div>
  );
}

function Step({
  order,
  login,
  onDone,
}: {
  order: TrackedOrder;
  login: OrderLogin;
  onDone: () => void;
}) {
  const balance = Number(order.balanceEgp ?? 0);

  if (order.paymentInReview) {
    return (
      <Note title="We're checking your payment">
        We compare it with our InstaPay account. You will see it here once it's
        confirmed.
      </Note>
    );
  }
  if (order.quoteExpired) {
    return (
      <Note title="This price has expired">
        <RejectedNote payment={order.rejectedPayment} />
        The deposit wasn't paid in time. Message us and we'll confirm a new
        price.
      </Note>
    );
  }
  if (order.paymentDue) {
    return (
      <PaymentCard
        // A new kind of payment starts with an empty form.
        key={order.paymentDue.type}
        order={order}
        due={order.paymentDue}
        login={login}
        onDone={onDone}
      />
    );
  }
  if (order.status === 'cancelled') {
    return (
      <Note title="This order was cancelled">
        {balance < 0
          ? `We owe you ${formatEgp(-balance)}. We send it back by InstaPay.`
          : 'There is nothing to pay.'}
      </Note>
    );
  }
  if (order.status === 'requested') {
    return (
      <Note title="We're confirming your price">
        There's nothing to pay yet. We'll message you when the full price is
        ready.
      </Note>
    );
  }
  // If every item was taken off, there is nothing left to deliver.
  if (order.deliveryChoice && Number(order.price?.itemsTotalEgp) > 0) {
    return (
      <DeliveryCard
        order={order}
        courierFeeEgp={order.deliveryChoice.courierFeeEgp}
        login={login}
        onDone={onDone}
      />
    );
  }
  if (balance < 0) {
    return (
      <Note title={`We owe you ${formatEgp(-balance)}`}>
        You paid more than your order costs now. We send the difference back by
        InstaPay.
      </Note>
    );
  }
  switch (order.status) {
    case 'delivered':
      return (
        <Note title="Enjoy your order!" isPink>
          Something wrong or damaged? Send us a photo on WhatsApp or Instagram
          within 24 hours of delivery.
        </Note>
      );
    case 'out_for_delivery':
      return (
        <Note title="Your order is on its way">
          It's fully paid. There's nothing left to do.
        </Note>
      );
    case 'ready_for_pickup':
      return (
        <Note title="Your order is ready for pickup">
          It's fully paid. Message us to agree on a time.
        </Note>
      );
    default:
      return (
        <Note title="Nothing to pay now">
          {balance > 0 &&
            `You pay ${Number(order.paidEgp) > 0 ? 'the remaining ' : ''}${formatEgp(balance)} when your order reaches you. `}
          You choose delivery or pickup once it arrives in Egypt.
        </Note>
      );
  }
}

function Note({
  title,
  isPink = false,
  children,
}: {
  title: string;
  isPink?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={`${card} ${isPink ? 'border-blush bg-blush' : 'border-butter bg-butter'}`}
    >
      <h2 className={cardTitle}>{title}</h2>
      <div className="grid gap-3">{children}</div>
    </section>
  );
}
