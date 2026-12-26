import { useForm } from 'react-hook-form';
import { formatEgp } from '../../common/format.ts';
import { readNumber, toTyped } from '../../common/read-number.ts';
import { Field } from '../../layout/Field.tsx';
import { card, cardTitle, mainButton } from '../../layout/styles.ts';
import { Problem } from '../parts/Problem.tsx';
import { SAVED } from '../parts/saved-form.ts';
import { useChange } from '../queries.ts';
import { type AdminOrder, recordRefund } from './orders-api.ts';

/** Records money that was sent back in the InstaPay app. It moves no money. */
export function RefundForm({
  order,
  owedEgp,
}: {
  order: AdminOrder;
  owedEgp: number;
}) {
  const { register, handleSubmit, reset, formState } = useForm({
    values: {
      amount: toTyped(owedEgp.toFixed(2)),
      reason: '',
      reference: '',
    },
    resetOptions: { keepDirtyValues: true },
  });
  const saving = useChange(
    (refund: Parameters<typeof recordRefund>[1]) =>
      recordRefund(order.id, refund),
    () => reset(undefined, SAVED),
  );
  const readAmount = (typed: string) =>
    readNumber(typed, { max: owedEgp, decimals: 2 });
  const { errors } = formState;

  return (
    <section aria-label="Next step" className={`${card} border-blush bg-blush`}>
      <h2 className={cardTitle}>
        You owe {order.contactName} {formatEgp(owedEgp)}
      </h2>
      <p>Send it back in your InstaPay app first, then record it here.</p>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (saving.isPending) return;
          void handleSubmit((typed) =>
            saving.mutate({
              amountEgp: readAmount(typed.amount)!,
              reason: typed.reason.trim(),
              instapayReference: typed.reference.trim(),
            }),
          )();
        }}
      >
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field
            label="Amount in EGP"
            inputMode="decimal"
            autoComplete="off"
            error={errors.amount?.message}
            {...register('amount', {
              validate: (typed) =>
                readAmount(typed) !== null ||
                `Type an amount up to ${formatEgp(owedEgp)}`,
            })}
          />
          <Field
            label="InstaPay reference"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            error={errors.reference?.message}
            {...register('reference', {
              validate: checkReference,
            })}
          />
        </div>
        <Field
          label="Reason"
          maxLength={500}
          error={errors.reason?.message}
          {...register('reason', {
            validate: (typed) => typed.trim() !== '' || 'Type a reason',
          })}
        />
        <div>
          <button
            type="submit"
            className={mainButton}
            disabled={saving.isPending}
          >
            Record the refund
          </button>
        </div>
        <Problem error={saving.error} />
      </form>
    </section>
  );
}

/** This repeats the API's rule, so a mistake shows next to its field. */
function checkReference(typed: string): true | string {
  const reference = typed.replace(/[\s\p{Cf}]/gu, '');
  return (
    /^[A-Za-z0-9٠-٩-]{4,50}$/.test(reference) ||
    'Type the reference from your InstaPay app, with letters and numbers only'
  );
}
