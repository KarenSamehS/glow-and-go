import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { formatEgp } from '../../common/format.ts';
import { readNumber } from '../../common/read-number.ts';
import { Field } from '../../layout/Field.tsx';
import {
  card,
  cardTitle,
  lineButton,
  mainButton,
  textButton,
} from '../../layout/styles.ts';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { type AdminOrder, recordPayment } from './orders-api.ts';

/** For money that the customer paid without sending it on the site. */
export function RecordPayment({ order }: { order: AdminOrder }) {
  const [isOpen, setIsOpen] = useState(false);
  const owedEgp = Number(order.balanceEgp ?? 0);
  if (
    owedEgp <= 0 ||
    order.paymentInReview ||
    // The price was taken back, and has to be confirmed again first.
    order.status === 'requested'
  ) {
    return null;
  }
  if (!isOpen) {
    return (
      <div>
        <button
          type="button"
          className={lineButton}
          onClick={() => setIsOpen(true)}
        >
          Record a payment
        </button>
      </div>
    );
  }
  return (
    <RecordForm
      order={order}
      owedEgp={owedEgp}
      onDone={() => setIsOpen(false)}
    />
  );
}

function RecordForm({
  order,
  owedEgp,
  onDone,
}: {
  order: AdminOrder;
  owedEgp: number;
  onDone: () => void;
}) {
  // One for each time the form opens, so pressing twice counts once.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const { register, handleSubmit, formState } = useForm({
    defaultValues: { amount: '' },
  });
  const saving = useChange(
    (amountEgp: string) => recordPayment(order.id, amountEgp, idempotencyKey),
    onDone,
  );
  const readAmount = (typed: string) =>
    readNumber(typed, { max: owedEgp, decimals: 2 });
  return (
    <section
      aria-label="Record a payment"
      className={`${card} border-line bg-paper`}
    >
      <h2 className={cardTitle}>Record a payment</h2>
      <p>
        For money {order.contactName} already paid you. Nothing else is needed,
        no screenshot and no reference.
      </p>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (saving.isPending) return;
          void handleSubmit(({ amount }) =>
            saving.mutate(readAmount(amount)!),
          )();
        }}
      >
        <div className="max-w-80">
          <Field
            label="How much was paid, in EGP"
            note={`Up to the ${formatEgp(owedEgp)} still owed.`}
            autoFocus
            inputMode="decimal"
            autoComplete="off"
            error={formState.errors.amount?.message}
            {...register('amount', {
              validate: (typed) =>
                readAmount(typed) !== null ||
                `Type an amount up to ${formatEgp(owedEgp)}`,
            })}
          />
        </div>
        {order.status === 'quoted' && <DepositNote order={order} />}
        <Problem error={saving.error} />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <button
            type="submit"
            className={mainButton}
            disabled={saving.isPending}
          >
            Save payment
          </button>
          <button type="button" className={textButton} onClick={onDone}>
            Go back
          </button>
        </div>
      </form>
    </section>
  );
}

function DepositNote({ order }: { order: AdminOrder }) {
  return (
    <p className="text-sm">
      Any amount counts as the deposit.{' '}
      {order.batch
        ? 'The customer order then goes ahead.'
        : 'The customer order then goes into your next open order.'}
      {order.quoteExpired && ' It keeps the price that expired.'}
    </p>
  );
}
