import { useForm } from 'react-hook-form';
import { formatEgp, formatTime } from '../../common/format.ts';
import { readNumber } from '../../common/read-number.ts';
import { Field } from '../../layout/Field.tsx';
import { card, cardTitle, lineButton } from '../../layout/styles.ts';
import { ConfirmButton } from '../parts/ConfirmButton.tsx';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import {
  addWeightCharge,
  type BatchProfit,
  deleteWeightCharge,
} from './batches-api.ts';

const readAmount = (typed: string) =>
  readNumber(typed, { max: 9999999.99, decimals: 2 });

/** Every weight charge counts, and together they come off the whole batch. */
export function WeightCharges({
  batchId,
  charges,
}: {
  batchId: number;
  charges: BatchProfit['weightCharges'];
}) {
  const { register, handleSubmit, reset, formState } = useForm({
    defaultValues: { amount: '', note: '' },
  });
  const adding = useChange(
    (charge: Parameters<typeof addWeightCharge>[1]) =>
      addWeightCharge(batchId, charge),
    () => reset(),
  );
  const deleting = useChange((id: number) => deleteWeightCharge(batchId, id));
  return (
    <section
      aria-label="Weight charges"
      className={`${card} border-line bg-paper`}
    >
      <div>
        <h2 className={cardTitle}>Weight charges</h2>
        <p>Add one each time you pay. They add up.</p>
      </div>
      {charges.length > 0 && (
        <ul className="grid gap-2">
          {charges.map((charge) => (
            <li key={charge.id} className="border-b-[1.5px] border-line pb-1">
              <strong>{formatEgp(charge.amountEgp)}</strong>
              <p className="text-sm wrap-anywhere">
                {charge.note && `${charge.note}. `}
                <span className="text-quiet">
                  {formatTime(charge.createdAt)}
                </span>
              </p>
              <ConfirmButton
                label="Delete"
                question={`Delete this ${formatEgp(charge.amountEgp)} charge?`}
                confirm="Yes, delete it"
                disabled={deleting.isPending}
                onConfirm={() => deleting.mutate(charge.id)}
              />
            </li>
          ))}
        </ul>
      )}
      <Problem error={deleting.error} />
      <form
        noValidate
        className="grid gap-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          // Each request adds one more, so it is never sent twice at once.
          if (adding.isPending) return;
          void handleSubmit(({ amount, note }) =>
            adding.mutate({
              amountEgp: readAmount(amount)!,
              note: note.trim() || null,
            }),
          )();
        }}
      >
        <Field
          label="Amount in EGP"
          inputMode="decimal"
          autoComplete="off"
          error={formState.errors.amount?.message}
          {...register('amount', {
            validate: (typed) =>
              readAmount(typed) !== null || 'Type the amount in EGP',
          })}
        />
        <Field
          label="Note"
          placeholder="If you want one"
          autoComplete="off"
          maxLength={500}
          {...register('note')}
        />
        <Problem error={adding.error} />
        <div>
          <button
            type="submit"
            className={lineButton}
            disabled={adding.isPending}
          >
            Add weight charge
          </button>
        </div>
      </form>
    </section>
  );
}
