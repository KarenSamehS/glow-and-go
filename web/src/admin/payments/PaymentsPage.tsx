import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router';
import { formatEgp, formatTime } from '../../common/format.ts';
import { readNumber, toTyped } from '../../common/read-number.ts';
import { Field } from '../../layout/Field.tsx';
import {
  card,
  cardTitle,
  lineButton,
  mainButton,
  pageTitle,
  textButton,
} from '../../layout/styles.ts';
import { Loaded } from '../parts/Loaded.tsx';
import { Pages } from '../parts/Pages.tsx';
import { Pill } from '../parts/Pill.tsx';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { PAYMENT_STATUS, PAYMENT_TYPE } from './payment-words.ts';
import {
  type AdminPayment,
  confirmPayment,
  paymentList,
  rejectPayment,
} from './payments-api.ts';
import { Screenshot } from './Screenshot.tsx';

const MAX_PAYMENT_EGP = 9999999.99;

export function PaymentsPage() {
  const [params, setParams] = useSearchParams();
  const page = params.get('page') ?? '1';
  const payments = useQuery(paymentList(page));
  return (
    <>
      <title>Payments | Glow &amp; Go</title>
      <h1 className={pageTitle}>Payments to check</h1>
      <p className="mt-2 mb-5">
        Find each one in your InstaPay app before you confirm it. Check that you
        have not already counted the same transfer for another payment, because
        this page cannot tell.
      </p>
      <Loaded query={payments}>
        {(list) => {
          const waiting = list.payments.filter(
            ({ status }) => status === 'pending',
          );
          const checked = list.payments.filter(
            ({ status }) => status !== 'pending',
          );
          return (
            <>
              <div className="grid gap-4.5">
                {waiting.map((payment) => (
                  <PaymentToCheck key={payment.id} payment={payment} />
                ))}
                {waiting.length === 0 && page === '1' && (
                  <section className={`${card} border-butter bg-butter`}>
                    <h2 className={cardTitle}>Nothing to check</h2>
                    <p>New payments show up here.</p>
                  </section>
                )}
              </div>
              {checked.length > 0 && (
                <>
                  <h2 className={`${cardTitle} mt-8 mb-2.5`}>Checked before</h2>
                  <ul className="border-t-[1.5px] border-line">
                    {checked.map((payment) => (
                      <CheckedPayment key={payment.id} payment={payment} />
                    ))}
                  </ul>
                </>
              )}
              <Pages
                list={list}
                onPage={(page) => setParams({ page: String(page) })}
              />
            </>
          );
        }}
      </Loaded>
    </>
  );
}

function PaymentToCheck({ payment }: { payment: AdminPayment }) {
  const [isRejecting, setIsRejecting] = useState(false);
  const { order } = payment;
  return (
    <section
      aria-label={`Payment from ${order.contactName}`}
      className={`${card} border-line bg-paper sm:grid-cols-[200px_minmax(0,1fr)]`}
    >
      {payment.hasScreenshot ? (
        <Screenshot paymentId={payment.id} />
      ) : (
        <p>Recorded in the dashboard, so it has no screenshot.</p>
      )}
      <div className="grid content-start gap-4">
        <div className="flex flex-wrap items-start justify-between gap-x-4">
          <div className="min-w-0 wrap-anywhere">
            <h2 className={cardTitle}>
              {order.contactName}, {PAYMENT_TYPE[payment.type].toLowerCase()}
            </h2>
            <Link
              to={`/admin/orders/${order.id}`}
              className="underline underline-offset-[3px]"
            >
              {order.orderNumber}
            </Link>
          </div>
          <p className="text-[30px] leading-tight font-bold">
            {formatEgp(payment.expectedEgp)}
          </p>
        </div>
        <p className="wrap-anywhere">
          {payment.instapayReference && (
            <>
              Reference{' '}
              <strong className="select-all">
                {payment.instapayReference}
              </strong>
            </>
          )}
          <span className="block text-sm text-quiet">
            Sent {formatTime(payment.submittedAt)}
          </span>
        </p>
        {isRejecting ? (
          <RejectForm payment={payment} onBack={() => setIsRejecting(false)} />
        ) : (
          <ConfirmForm
            payment={payment}
            onReject={() => setIsRejecting(true)}
          />
        )}
      </div>
    </section>
  );
}

function ConfirmForm({
  payment,
  onReject,
}: {
  payment: AdminPayment;
  onReject: () => void;
}) {
  const { register, handleSubmit, formState } = useForm({
    defaultValues: { amount: toTyped(payment.expectedEgp) },
  });
  const readAmount = (typed: string) =>
    readNumber(typed, { max: MAX_PAYMENT_EGP, decimals: 2 });
  const confirming = useChange((amount: string) =>
    confirmPayment(payment.id, amount),
  );
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (confirming.isPending) return;
        void handleSubmit(({ amount }) =>
          confirming.mutate(readAmount(amount)!),
        )();
      }}
    >
      <div className="max-w-60">
        <Field
          label="Amount you received, in EGP"
          inputMode="decimal"
          autoComplete="off"
          error={formState.errors.amount?.message}
          {...register('amount', {
            validate: (typed) =>
              readAmount(typed) !== null || 'Type the amount in EGP',
          })}
        />
      </div>
      <Problem error={confirming.error} />
      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          className={mainButton}
          disabled={confirming.isPending}
        >
          Confirm payment
        </button>
        <button
          type="button"
          className={lineButton}
          disabled={confirming.isPending}
          onClick={onReject}
        >
          Reject
        </button>
      </div>
    </form>
  );
}

function RejectForm({
  payment,
  onBack,
}: {
  payment: AdminPayment;
  onBack: () => void;
}) {
  const { register, handleSubmit, formState } = useForm({
    defaultValues: { note: "We can't find this transfer in InstaPay." },
  });
  const rejecting = useChange((note: string) =>
    rejectPayment(payment.id, note),
  );
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (rejecting.isPending) return;
        void handleSubmit(({ note }) => rejecting.mutate(note.trim()))();
      }}
    >
      <Field
        label="Why are you rejecting it? The customer sees this."
        autoFocus
        autoComplete="off"
        maxLength={500}
        error={formState.errors.note?.message}
        {...register('note', {
          validate: (typed) => typed.trim() !== '' || 'Type a reason',
        })}
      />
      <Problem error={rejecting.error} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <button
          type="submit"
          className={mainButton}
          disabled={rejecting.isPending}
        >
          Reject payment
        </button>
        <button type="button" className={textButton} onClick={onBack}>
          Go back
        </button>
      </div>
    </form>
  );
}

function CheckedPayment({ payment }: { payment: AdminPayment }) {
  const { label, look } = PAYMENT_STATUS[payment.status];
  return (
    <li className="border-b-[1.5px] border-line">
      <Link
        to={`/admin/orders/${payment.order.id}`}
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 py-3.5 hover:bg-paper sm:px-2.5"
      >
        <span className="min-w-0 wrap-anywhere">
          <strong className="block">
            {payment.order.contactName},{' '}
            {PAYMENT_TYPE[payment.type].toLowerCase()}
          </strong>
          <span className="text-sm text-quiet">
            {formatTime(payment.submittedAt)}
          </span>
        </span>
        <span className="flex items-center gap-3.5">
          <span className="tabular-nums">
            {formatEgp(payment.confirmedEgp ?? payment.expectedEgp)}
          </span>
          <Pill look={look}>{label}</Pill>
        </span>
      </Link>
    </li>
  );
}
