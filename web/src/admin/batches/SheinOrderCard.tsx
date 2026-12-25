import { useForm } from 'react-hook-form';
import { formatEgp } from '../../common/format.ts';
import { readNumber, toTyped } from '../../common/read-number.ts';
import { Field, FieldError } from '../../layout/Field.tsx';
import {
  card,
  cardTitle,
  mainButton,
  textButton,
} from '../../layout/styles.ts';
import { AmountRow } from '../../track/AmountRow.tsx';
import { ConfirmButton } from '../parts/ConfirmButton.tsx';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { BatchItemName } from './BatchItemName.tsx';
import {
  type BatchItem,
  changeSheinOrder,
  deleteSheinOrder,
  saveSheinItems,
  type SheinOrder,
  type SheinOrderDetails,
  takeSheinItemOut,
} from './batches-api.ts';

const MAX_RATE = 100;
const MAX_PAID_AED = 989999.01;

interface CostValues {
  reference: string;
  rate: string;
  /** By item, as "i12", so that ids are not taken for places in a list. */
  paid: Record<string, string>;
}

const readRate = (typed: string) =>
  readNumber(typed, { max: MAX_RATE, decimals: 4 });
const readPaid = (typed: string) =>
  readNumber(typed, { max: MAX_PAID_AED, decimals: 2, allowZero: true });

const row =
  'grid gap-x-3.5 gap-y-1.5 grid-cols-2 sm:grid-cols-[minmax(0,1fr)_110px_120px]';

/** One order placed with SHEIN: what is in it and what it cost. */
export function SheinOrderCard({
  batchId,
  sheinOrder,
  name,
}: {
  batchId: number;
  sheinOrder: SheinOrder;
  name: string;
}) {
  const { items } = sheinOrder;
  const { register, handleSubmit, reset, formState } = useForm<CostValues>({
    values: toValues(sheinOrder),
    // Saving another part of the page must not undo what is typed here.
    resetOptions: { keepDirtyValues: true },
  });
  const { errors, isDirty } = formState;

  const saving = useChange(async (typed: CostValues) => {
    const change = toDetails(sheinOrder, typed);
    if (Object.keys(change).length > 0) {
      await changeSheinOrder(batchId, sheinOrder.id, change);
    }
    const paid = items
      .map(({ id, paidAed }) => ({
        id,
        before: paidAed,
        paidAed: readPaid(typed.paid[`i${id}`] ?? ''),
      }))
      .filter(({ before, paidAed }) => !isSameNumber(before, paidAed));
    if (paid.length > 0) {
      await saveSheinItems(
        batchId,
        sheinOrder.id,
        paid.map(({ id, paidAed }) => ({ id, paidAed })),
      );
    }
    // Now it is saved, so it is no longer "typed but not saved".
    reset(typed);
  });
  const deleting = useChange(() => deleteSheinOrder(batchId, sheinOrder.id));

  return (
    <section aria-label={name} className={`${card} border-line bg-paper`}>
      <h2 className={`${cardTitle} wrap-anywhere`}>{name}</h2>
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
          <div className="grid grid-cols-2 items-start gap-3.5">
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
            <Field
              label="Name or SHEIN number"
              autoComplete="off"
              maxLength={100}
              {...register('reference')}
            />
          </div>
          {items.length === 0 ? (
            <p>Nothing is in this SHEIN order yet.</p>
          ) : (
            <div>
              <div
                aria-hidden="true"
                className={`${row} hidden pb-2 text-sm font-semibold text-quiet sm:grid`}
              >
                <span>Item</span>
                <span className="text-right">Told customer</span>
                <span>Paid, in AED</span>
              </div>
              <ul>
                {items.map((item, index) => (
                  <ItemCost
                    key={item.id}
                    batchId={batchId}
                    sheinOrderId={sheinOrder.id}
                    item={item}
                    number={index + 1}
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
                  amount={formatEgp(sheinOrder.toldEgp)}
                />
                <AmountRow
                  label="Paid to SHEIN"
                  amount={`${toTyped(sheinOrder.paidAed)} AED${
                    sheinOrder.paidEgp === null
                      ? ''
                      : ` = ${formatEgp(sheinOrder.paidEgp)}`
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
              <span className="text-sm font-semibold">Not saved yet</span>
            )}
          </div>
        </fieldset>
      </form>
      {items.length === 0 && (
        <div>
          <ConfirmButton
            label="Delete this SHEIN order"
            question="Delete this SHEIN order?"
            confirm="Yes, delete it"
            disabled={deleting.isPending}
            onConfirm={() => deleting.mutate()}
          />
        </div>
      )}
      <Problem error={deleting.error} />
    </section>
  );
}

function ItemCost({
  batchId,
  sheinOrderId,
  item,
  number,
  error,
  input,
}: {
  batchId: number;
  sheinOrderId: number;
  item: BatchItem;
  number: number;
  error?: string;
  input: object;
}) {
  const takingOut = useChange(() =>
    takeSheinItemOut(batchId, sheinOrderId, item.id),
  );
  const errorId = `paid-error-${item.id}`;
  return (
    <li className={`${row} border-t-[1.5px] border-line py-3`}>
      <div className="col-span-2 sm:col-span-1">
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
          Paid, in AED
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
      <div className="col-span-2 sm:col-span-3">
        <button
          type="button"
          className={textButton}
          disabled={takingOut.isPending}
          onClick={() => takingOut.mutate()}
        >
          Take out of this SHEIN order
        </button>
        <Problem error={takingOut.error} />
      </div>
    </li>
  );
}

function toValues({ reference, aedToEgp, items }: SheinOrder): CostValues {
  return {
    reference: reference ?? '',
    rate: aedToEgp ?? '',
    paid: Object.fromEntries(
      items.map(({ id, paidAed }) => [`i${id}`, toTyped(paidAed ?? '')]),
    ),
  };
}

/** The rate and the name, if they are different now. */
function toDetails(
  before: SheinOrder,
  typed: CostValues,
): Partial<SheinOrderDetails> {
  const rate = readRate(typed.rate);
  const reference = typed.reference.trim() || null;
  return {
    ...(!isSameNumber(before.aedToEgp, rate) && { aedToEgp: rate }),
    ...(reference !== before.reference && { reference }),
  };
}

/** "80" and "80.00" are the same amount. Nothing and "0" are not. */
function isSameNumber(a: string | null, b: string | null): boolean {
  return a === null || b === null ? a === b : Number(a) === Number(b);
}
