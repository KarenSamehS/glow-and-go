import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiError } from '../api/client.ts';
import {
  type OrderLogin,
  type PaymentDue,
  sendPayment,
  type TrackedOrder,
} from '../api/orders.ts';
import { formatEgp, formatTime } from '../common/format.ts';
import { Field } from '../layout/Field.tsx';
import { card, cardTitle, mainButton } from '../layout/styles.ts';
import { InstapayAddress } from './InstapayAddress.tsx';
import {
  paymentRules,
  type PaymentValues,
  SCREENSHOT_TYPES,
} from './payment-form.ts';
import { RejectedNote } from './RejectedNote.tsx';
import { trackedOrder } from './tracked-order.ts';

export function PaymentCard({
  order,
  due,
  login,
  onDone,
}: {
  order: TrackedOrder;
  due: PaymentDue;
  login: OrderLogin;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const { queryKey } = trackedOrder(login);
  // One key for each screenshot that is chosen. If the connection drops, the
  // same payment can be sent again, but a new one is never taken for it.
  const [idempotencyKey, setIdempotencyKey] = useState(newKey);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PaymentValues>({
    defaultValues: { screenshot: null },
  });
  const sending = useMutation({
    mutationFn: ({ screenshot }: PaymentValues) =>
      sendPayment(
        login,
        { type: due.type, screenshot: screenshot![0] },
        idempotencyKey,
      ),
    onSuccess: () => {
      // Shown at once, so nobody pays twice if asking again fails.
      queryClient.setQueryData<TrackedOrder>(
        queryKey,
        (shown) =>
          shown && {
            ...shown,
            paymentInReview: true,
            paymentDue: null,
            rejectedPayment: null,
          },
      );
      onDone();
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (error) => {
      // The order may have changed since it was opened, so show it as it is.
      if (isConflict(error)) void queryClient.invalidateQueries({ queryKey });
    },
  });
  const isDeposit = due.type === 'deposit';

  return (
    <section className={`${card} border-blush bg-blush`}>
      <div>
        <h2 className={cardTitle}>
          {isDeposit
            ? 'Pay your deposit'
            : Number(order.paidEgp) > 0
              ? 'Pay the rest'
              : 'Pay for your order'}
        </h2>
        <p className="mt-2 text-[34px] leading-tight font-bold">
          {formatEgp(due.amountEgp)}
        </p>
        {/* Once part of the deposit is confirmed, the price no longer expires. */}
        {isDeposit && order.price && Number(order.paidEgp) === 0 && (
          <p>
            Pay by <strong>{formatTime(order.price.expiresAt)}</strong> to keep
            this price.
          </p>
        )}
      </div>
      {order.rejectedPayment && (
        <div>
          <RejectedNote payment={order.rejectedPayment} />
          <p>If you did send it, you can send the same screenshot again.</p>
        </div>
      )}
      <InstapayAddress address={due.instapayAddress} />
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (sending.isPending) return;
          void handleSubmit((values) => sending.mutate(values))();
        }}
      >
        <p>2. Come back and tell us you paid</p>
        <Field
          label="Payment screenshot"
          type="file"
          accept={SCREENSHOT_TYPES.join(',')}
          error={errors.screenshot?.message}
          {...register('screenshot', {
            validate: paymentRules.screenshot,
            onChange: () => setIdempotencyKey(newKey()),
          })}
        />
        <div role="alert" className="font-semibold text-error empty:hidden">
          {sending.error && sendingProblem(sending.error)}
        </div>
        <div>
          <button
            type="submit"
            className={mainButton}
            disabled={sending.isPending}
          >
            {sending.isPending
              ? 'Sending your screenshot...'
              : `I've paid ${formatEgp(due.amountEgp)}`}
          </button>
        </div>
      </form>
      {isDeposit && (
        <div className="grid gap-2 text-sm">
          <p>
            Delivery isn't included in this price. You choose delivery or pickup
            after your order arrives.
          </p>
          <p>
            After the deposit, orders can't be cancelled or exchanged. If SHEIN
            runs out of an item, or it arrives wrong or damaged, you get your
            money back for it.
          </p>
        </div>
      )}
    </section>
  );
}

const newKey = () => crypto.randomUUID();

function isConflict(error: Error): boolean {
  return error instanceof ApiError && error.status === 409;
}

function sendingProblem(error: Error): string {
  // Asking for the order again usually replaces this form.
  if (isConflict(error)) {
    return 'Your order has changed since you opened this page. Check what it says now before you send this again.';
  }
  if (error instanceof ApiError) {
    switch (error.status) {
      case 400:
        return 'Your payment was not accepted. Check that the screenshot is a JPEG, PNG or WebP image.';
      case 413:
        return 'The screenshot is too large. Choose an image of 5 MB or less.';
      case 429:
        return 'Too many tries came from your connection. Wait 10 minutes, then send it again.';
    }
  }
  return 'Your screenshot may not have reached us. Check your internet, then send it again. Do not pay again: the same payment only counts once.';
}
