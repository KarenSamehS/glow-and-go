import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  type Control,
  useController,
  useFieldArray,
  useForm,
  type UseFormReturn,
  useWatch,
} from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { ApiError } from '../../api/client.ts';
import { formatEgp } from '../../common/format.ts';
import { readNumber } from '../../common/read-number.ts';
import { ChoiceField } from '../../layout/ChoiceField.tsx';
import { Field } from '../../layout/Field.tsx';
import {
  card,
  cardTitle,
  lineButton,
  mainButton,
  pageTitle,
  textButton,
} from '../../layout/styles.ts';
import { focusFirstError } from '../../order/focus-first-error.ts';
import { MAX_ITEMS, rules } from '../../order/order-form.ts';
import { AmountRow } from '../../track/AmountRow.tsx';
import { Loaded } from '../parts/Loaded.tsx';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { type Settings, settings } from '../settings/settings-api.ts';
import {
  type AddOrder,
  type AddOrderValues,
  emptyAddOrder,
  itemsToPrice,
  newAddedItem,
  readDeposit,
  toAddOrder,
  toPriceDraft,
} from './add-order-form.ts';
import { addOrder, previewAddedPrice } from './orders-api.ts';
import { MAX_PRICE_EGP } from './price-draft.ts';
import { priceRules } from './shein-price.ts';
import { usePricePreview } from './use-price-preview.ts';

/** For a customer who ordered by message instead of on the site. */
export function AddOrderPage() {
  const saved = useQuery(settings());
  return (
    <>
      <title>Add a customer order | Glow &amp; Go</title>
      <Link
        to="/admin"
        className="font-semibold underline underline-offset-[3px]"
      >
        All customer orders
      </Link>
      <h1 className={`${pageTitle} mt-3`}>Add a customer order</h1>
      <p className="mt-2 mb-5">
        For someone who ordered by message. They can follow it on the Track
        order page like any other order.
      </p>
      <Loaded query={saved}>
        {(settings) => <AddOrderForm settings={settings} />}
      </Loaded>
    </>
  );
}

function AddOrderForm({ settings }: { settings: Settings }) {
  const navigate = useNavigate();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const form = useForm<AddOrderValues>({
    defaultValues: emptyAddOrder(settings.discountLimitPercent),
    mode: 'onTouched',
    shouldFocusError: false,
  });
  const { control, formState, handleSubmit, register } = form;
  const { errors } = formState;
  const items = useFieldArray({ control, name: 'items' });
  const [sending, typedItems, discountLimit, deposit, depositPaid] = useWatch({
    control,
    name: ['sending', 'items', 'discountLimit', 'deposit', 'depositPaid'],
  });
  const toPrice = itemsToPrice(typedItems);
  const price = usePricePreview({
    name: 'new',
    order: { items: toPrice },
    draft: toPriceDraft({ discountLimit, items: typedItems }),
    ask: (prices) =>
      previewAddedPrice(
        prices,
        toPrice.map(({ quantity }) => quantity),
      ),
  });
  const { totals } = price;
  const adding = useChange(
    (order: AddOrder) => addOrder(order, idempotencyKey),
    ({ id }) => void navigate(`/admin/orders/${id}`, { replace: true }),
  );

  const amount = (egp: string | number | undefined) =>
    egp === undefined ? '–' : formatEgp(egp);
  const paidEgp = deposit === 'none' ? '0' : readDeposit(depositPaid ?? '');
  const leftEgp =
    totals && paidEgp !== null
      ? Number(totals.itemsTotalEgp) - Number(paidEgp)
      : null;

  return (
    <form
      noValidate
      className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]"
      onSubmit={(event) => {
        event.preventDefault();
        if (adding.isPending) return;
        void handleSubmit((values) => {
          // The total on the screen is what gets saved.
          if (totals && price.prices) {
            adding.mutate(toAddOrder(values, price.prices));
          }
        }, focusFirstError)();
      }}
    >
      <div className="grid gap-4.5">
        <section
          aria-label="Customer"
          className={`${card} border-line bg-paper`}
        >
          <h2 className={cardTitle}>Customer</h2>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Field
              label="Name"
              autoComplete="off"
              maxLength={100}
              error={errors.name?.message}
              {...register('name', {
                validate: (typed) =>
                  typed.trim() !== '' || "Type the customer's name",
              })}
            />
            <Field
              label="Mobile number"
              type="tel"
              note="You can leave it empty and add it later. Until then they can't track the order."
              autoComplete="off"
              placeholder="01012345678"
              error={errors.phone?.message}
              {...register('phone', {
                validate: (typed) => typed.trim() === '' || rules.phone(typed),
              })}
            />
          </div>
          <ChoiceField
            label="City"
            options={[
              { value: 'alexandria', label: 'Alexandria' },
              { value: 'cairo', label: 'Cairo' },
            ]}
            error={errors.city?.message}
            {...register('city', {
              validate: (value) => value !== '' || 'Choose a city',
            })}
          />
        </section>
        <section aria-label="Items" className={`${card} border-line bg-paper`}>
          <h2 className={cardTitle}>Items</h2>
          <ChoiceField
            label="What did they send you?"
            options={[
              { value: 'cart', label: 'A SHEIN cart' },
              { value: 'items', label: 'Single items' },
            ]}
            error={errors.sending?.message}
            {...register('sending', { validate: rules.sending })}
          />
          {sending === 'cart' && (
            <Field
              label="Cart link"
              type="url"
              placeholder="https://onelink.shein.com/..."
              autoComplete="off"
              error={errors.cartUrl?.message}
              {...register('cartUrl', { validate: rules.cartUrl })}
            />
          )}
          {sending !== '' && (
            <>
              {items.fields.map((field, index) => (
                <ItemFields
                  key={field.id}
                  form={form}
                  index={index}
                  isCart={sending === 'cart'}
                  suggested={price.suggestions.get(index) ?? ''}
                  onRemove={
                    items.fields.length > 1
                      ? () => items.remove(index)
                      : undefined
                  }
                />
              ))}
              {items.fields.length < MAX_ITEMS && (
                <div>
                  <button
                    type="button"
                    className={lineButton}
                    onClick={() => items.append(newAddedItem())}
                  >
                    Add another item
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
      <section
        aria-label="Price and deposit"
        className={`${card} border-blush bg-blush lg:sticky lg:top-6`}
      >
        <h2 className={cardTitle}>Price and deposit</h2>
        <Field
          label="Most discount you pass on, in %"
          note="For this customer order only."
          inputMode="decimal"
          autoComplete="off"
          error={errors.discountLimit?.message}
          {...register('discountLimit', {
            validate: (typed) =>
              readNumber(typed, { max: 100, decimals: 2, allowZero: true }) !==
                null || 'Type a number from 0 to 100',
          })}
        />
        <dl aria-busy={!price.isCurrent}>
          <AmountRow
            label="Total"
            amount={amount(totals?.itemsTotalEgp)}
            isTotal
          />
          {leftEgp !== null && leftEgp >= 0 && (
            <AmountRow label="Left to pay" amount={formatEgp(leftEgp)} />
          )}
        </dl>
        <ChoiceField
          label="Deposit"
          options={[
            { value: 'paid', label: 'Deposit paid' },
            { value: 'none', label: 'No deposit for this customer' },
          ]}
          error={errors.deposit?.message}
          {...register('deposit', {
            validate: (value) =>
              value !== '' || 'Choose if the deposit is paid',
          })}
        />
        {deposit === 'paid' && (
          <Field
            label="How much was paid, in EGP"
            note="It can be any amount up to the total."
            inputMode="decimal"
            autoComplete="off"
            error={errors.depositPaid?.message}
            {...register('depositPaid', {
              shouldUnregister: true,
              validate: (typed) => {
                const paid = readDeposit(typed);
                if (paid === null) return 'Type the amount in EGP';
                return (
                  totals === null ||
                  Number(paid) <= Number(totals.itemsTotalEgp) ||
                  'This must not be more than the total'
                );
              },
            })}
          />
        )}
        <p className="text-sm">
          It goes into your next open order as soon as you add it. If none is
          open, it goes into the next one you make.
        </p>
        <AddProblem error={adding.error ?? price.error} />
        <button
          type="submit"
          className={mainButton}
          // Without the total for what is typed now, there is nothing to agree
          // to yet. If something is missing, pressing it says what.
          disabled={adding.isPending || (price.isComplete && totals === null)}
        >
          Add customer order
        </button>
      </section>
    </form>
  );
}

function AddProblem({ error }: { error: Error | null }) {
  // The first try arrived, but its answer did not reach this page.
  if (error instanceof ApiError && error.status === 422) {
    return (
      <p role="alert" className="font-semibold text-error">
        This customer order was already added, without your latest changes. Open
        it from All customer orders.
      </p>
    );
  }
  return <Problem error={error} />;
}

function ItemFields({
  form: { register, control, formState },
  index,
  isCart,
  suggested,
  onRemove,
}: {
  form: UseFormReturn<AddOrderValues>;
  index: number;
  isCart: boolean;
  /** The suggested price of one piece, or empty without SHEIN's price. */
  suggested: string;
  /** Left out for the only item. */
  onRemove?: () => void;
}) {
  const errors = formState.errors.items?.[index];
  const link = (
    <Field
      label={isCart ? 'Its own SHEIN link' : 'SHEIN link'}
      placeholder={isCart ? 'Only if you have it' : 'https://ar.shein.com/...'}
      type="url"
      autoComplete="off"
      error={errors?.sheinUrl?.message}
      {...register(`items.${index}.sheinUrl`, {
        validate: (typed, { sending }) =>
          (sending === 'cart' && typed.trim() === '') || rules.sheinUrl(typed),
      })}
    />
  );
  return (
    <fieldset
      aria-label={`Item ${index + 1}`}
      className="grid gap-3.5 rounded-[14px] bg-cream p-3.5"
    >
      <div className="flex min-h-11 items-center justify-between">
        <strong>Item {index + 1}</strong>
        {onRemove && (
          <button
            type="button"
            className={textButton}
            aria-label={`Remove item ${index + 1}`}
            onClick={onRemove}
          >
            Remove
          </button>
        )}
      </div>
      {isCart ? (
        <Field
          label="What it is"
          placeholder="Pink summer dress"
          autoComplete="off"
          maxLength={200}
          error={errors?.description?.message}
          {...register(`items.${index}.description`, {
            validate: (typed, { sending }) =>
              sending !== 'cart' ||
              typed.trim() !== '' ||
              'Type a short name for the item',
          })}
        />
      ) : (
        link
      )}
      <div className="grid grid-cols-3 gap-3.5">
        <Field
          label="Size"
          autoComplete="off"
          maxLength={50}
          {...register(`items.${index}.size`)}
        />
        <Field
          label="Color"
          autoComplete="off"
          maxLength={50}
          {...register(`items.${index}.color`)}
        />
        <Field
          label="Quantity"
          inputMode="numeric"
          autoComplete="off"
          error={errors?.quantity?.message}
          {...register(`items.${index}.quantity`, {
            validate: rules.quantity,
          })}
        />
      </div>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field
          label="Original price in AED"
          inputMode="decimal"
          autoComplete="off"
          error={errors?.originalPrice?.message}
          {...register(`items.${index}.originalPrice`, {
            validate: priceRules.originalPrice,
            deps: `items.${index}.discountedPrice`,
          })}
        />
        <Field
          label="Price after discount"
          placeholder="If it has one"
          inputMode="decimal"
          autoComplete="off"
          error={errors?.discountedPrice?.message}
          {...register(`items.${index}.discountedPrice`, {
            validate: (typed, { items }) =>
              priceRules.discountedPrice(typed, items[index].originalPrice),
          })}
        />
      </div>
      <PriceInEgp control={control} index={index} suggested={suggested} />
      {isCart && link}
    </fieldset>
  );
}

/** The suggested price, until another one is typed. */
function PriceInEgp({
  control,
  index,
  suggested,
}: {
  control: Control<AddOrderValues>;
  index: number;
  suggested: string;
}) {
  const { field: heavy } = useController({
    control,
    name: `items.${index}.isHeavy`,
  });
  const {
    // Taken apart, because lint takes everything next to a ref for one.
    field: { ref, value: price, onChange: setPrice, onBlur },
    fieldState: priceState,
  } = useController({
    control,
    name: `items.${index}.price`,
    rules: {
      validate: (typed) =>
        typed === null ||
        readNumber(typed, { max: MAX_PRICE_EGP }) !== null ||
        'Type a price in whole EGP',
    },
  });
  const { field: surcharge, fieldState: surchargeState } = useController({
    control,
    name: `items.${index}.surcharge`,
    rules: {
      validate: (typed) =>
        typed.trim() === '' ||
        readNumber(typed, { max: MAX_PRICE_EGP, allowZero: true }) !== null ||
        'Type an amount in whole EGP',
    },
  });
  return (
    <>
      <label className="flex min-h-11 items-center gap-2.5 text-[15px]">
        <input
          type="checkbox"
          className="size-5.5 accent-burgundy"
          checked={heavy.value}
          onChange={({ target }) => {
            heavy.onChange(target.checked);
            if (!target.checked) {
              setPrice(null);
              surcharge.onChange('');
            }
          }}
        />
        Heavy item
      </label>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field
          label="Price in EGP"
          note={
            suggested === ''
              ? "Suggested once you type SHEIN's price."
              : `Suggested ${formatEgp(suggested)} for one piece`
          }
          inputMode="numeric"
          autoComplete="off"
          error={priceState.error?.message}
          ref={ref}
          onBlur={onBlur}
          value={price ?? suggested}
          onChange={({ target }) => {
            // The API takes a typed price only on a heavy item.
            setPrice(target.value);
            heavy.onChange(true);
          }}
        />
        {heavy.value && (
          <Field
            label="Heavy extra in EGP"
            note="Added to each piece. Leave it empty if there is none."
            inputMode="numeric"
            autoComplete="off"
            error={surchargeState.error?.message}
            {...surcharge}
          />
        )}
      </div>
    </>
  );
}
