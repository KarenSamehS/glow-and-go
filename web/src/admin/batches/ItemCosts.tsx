import { useForm } from 'react-hook-form';
import { formatEgp } from '../../common/format.ts';
import { readNumber, toTyped } from '../../common/read-number.ts';
import { Field, FieldError } from '../../layout/Field.tsx';
import { card, cardTitle, mainButton } from '../../layout/styles.ts';
import { AmountRow } from '../../track/AmountRow.tsx';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { BatchItemName } from './BatchItemName.tsx';
import {
  type BatchItem,
  type BatchProfit,
  type CostsChange,
  saveCosts,
} from './batches-api.ts';

const MAX_RATE = 100;
const MAX_PAID_AED = 989999.01;

interface CostValues {
  rate: string;
  /** By item, as "i12", so that ids are not taken for places in a list. */
  paid: Record<string, string>;
}

const readRate = (typed: string) =>
  readNumber(typed, { max: MAX_RATE, decimals: 4 });
const readPaid = (typed: string) =>
  readNumber(typed, { max: MAX_PAID_AED, decimals: 2, allowZero: true });

const row =
  'grid gap-x-3.5 gap-y-1.5 grid-cols-3 sm:grid-cols-[minmax(0,1fr)_100px_110px_110px]';

/** Everything to buy in the batch: its link, the price told and the cost. */
export function ItemCosts({
  batchId,
  profit,
}: {
  batchId: number;
  profit: BatchProfit;
}) {
  const { items } = profit;
  const { register, handleSubmit, reset, formState } = useForm<CostValues>({
    values: toValues(profit),
    // Saving another part of the page must not undo what is typed here.
    resetOptions: { keepDirtyValues: true },
  });
  const { errors, isDirty, dirtyFields } = formState;

  const saving = useChange(async (typed: CostValues) => {
    const paid = items
      .filter(({ id }) => dirtyFields.paid?.[`i${id}`])
      .map(({ id }) => ({ id, paidAed: readPaid(typed.paid[`i${id}`]) }));
    const change: CostsChange = {
      ...(dirtyFields.rate && { aedToEgp: readRate(typed.rate) }),
      ...(paid.length > 0 && { items: paid }),
    };
    await saveCosts(batchId, change);
    // Now it is saved, so it is no longer "typed but not saved".
    reset(typed);
  });

  return (
    <section aria-label="Items" className={`${card} border-line bg-paper`}>
      <h2 className={cardTitle}>Items</h2>
      {items.length === 0 && (
        <p>The items of a customer order show here once its deposit is paid.</p>
      )}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!saving.isPending) {
            void handleSubmit((typed) => saving.mutate(typed))();
          }
        }}
      >
        <fieldset disabled={saving.isPending} className="grid gap-4">
          <div className="max-w-64">
            <Field
              label="1 AED cost you, in EGP"
              placeholder="Today's rate"
              inputMode="decimal"
              autoComplete="off"
              error={errors.rate?.message}
              {...register('rate', {
                validate: (typed) =>
                  typed.trim() === '' ||
                  readRate(typed) !== null ||
                  'Type a rate such as 14.25',
              })}
            />
          </div>
          {items.length > 0 && (
            <div>
              <div
                aria-hidden="true"
                className={`${row} hidden pb-2 text-sm font-semibold text-quiet sm:grid`}
              >
                <span>Item</span>
                <span className="text-right">Told customer</span>
                <span>You paid, AED</span>
                <span className="text-right">You paid, EGP</span>
              </div>
              <ul>
                {items.map((item, index) => (
                  <ItemCost
                    key={item.id}
                    item={item}
                    number={index + 1}
                    isChanged={
                      !!dirtyFields.rate || !!dirtyFields.paid?.[`i${item.id}`]
                    }
                    error={errors.paid?.[`i${item.id}`]?.message}
                    input={register(`paid.i${item.id}`, {
                      validate: (typed) =>
                        typed.trim() === '' ||
                        readPaid(typed) !== null ||
                        'Type an amount such as 49.90',
                    })}
                  />
                ))}
              </ul>
              <dl className="border-t-2 border-burgundy pt-2">
                <AmountRow
                  label="Told customers"
                  amount={formatEgp(profit.toldEgp)}
                />
                <AmountRow
                  label="You paid SHEIN"
                  amount={`${toTyped(profit.paidAed)} AED${
                    profit.paidEgp === null
                      ? ''
                      : ` = ${formatEgp(profit.paidEgp)}`
                  }`}
                />
              </dl>
            </div>
          )}
          <Problem error={saving.error} />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button type="submit" className={mainButton} disabled={!isDirty}>
              Save
            </button>
            {isDirty && !saving.isPending && (
              <span className="text-sm font-semibold">
                Not saved yet. The EGP you paid and the profit change when you
                save.
              </span>
            )}
          </div>
        </fieldset>
      </form>
    </section>
  );
}

function ItemCost({
  item,
  number,
  isChanged,
  error,
  input,
}: {
  item: BatchItem;
  number: number;
  /** Then the saved amount in EGP is not the right one any more. */
  isChanged: boolean;
  error?: string;
  input: object;
}) {
  const errorId = `paid-error-${item.id}`;
  return (
    <li className={`${row} border-t-[1.5px] border-line py-3`}>
      <div className="col-span-3 sm:col-span-1">
        <BatchItemName item={item} number={number} />
      </div>
      <div className="font-semibold tabular-nums sm:text-right">
        <p className="text-sm font-normal text-quiet sm:hidden">
          Told customer
        </p>
        <span>{formatEgp(item.toldEgp)}</span>
      </div>
      <div>
        <p aria-hidden="true" className="text-sm text-quiet sm:hidden">
          Paid, AED
        </p>
        <input
          aria-label={`Paid for ${item.description ?? `Item ${number}`}, in AED`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          inputMode="decimal"
          autoComplete="off"
          className="min-h-11 w-full min-w-0 rounded-xl border-[1.5px] border-edge bg-white px-3 py-2 tabular-nums aria-invalid:border-2 aria-invalid:border-error"
          {...input}
        />
        {error && <FieldError id={errorId}>{error}</FieldError>}
        {item.quantity > 1 && (
          <p className="text-sm text-quiet">for all pieces</p>
        )}
      </div>
      <div className="text-right font-semibold tabular-nums">
        <p className="text-sm font-normal text-quiet sm:hidden">Paid, EGP</p>
        <span>
          {item.paidEgp === null || isChanged ? '–' : formatEgp(item.paidEgp)}
        </span>
      </div>
    </li>
  );
}

function toValues({ aedToEgp, items }: BatchProfit): CostValues {
  return {
    rate: aedToEgp ?? '',
    paid: Object.fromEntries(
      items.map(({ id, paidAed }) => [`i${id}`, toTyped(paidAed ?? '')]),
    ),
  };
}
