import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { formatEgp } from '../../common/format.ts';
import { toTyped } from '../../common/read-number.ts';
import { Field } from '../../layout/Field.tsx';
import {
  card,
  cardTitle,
  mainButton,
  textButton,
} from '../../layout/styles.ts';
import { AmountRow } from '../../track/AmountRow.tsx';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { ItemName } from './ItemName.tsx';
import { itemDetails } from './order-words.ts';
import {
  type AdminOrder,
  confirmPrice,
  type OrderItem,
  previewPrice,
} from './orders-api.ts';
import { newPriceDraft, type PriceDraft, toPrices } from './price-draft.ts';

/**
 * Sets the price of every item. The API works out every suggestion and total,
 * with the same code that confirms them, so this form does no sums.
 */
export function PriceForm({
  order,
  onDone,
  onCancel,
}: {
  order: AdminOrder;
  onDone: () => void;
  /** Left out when the order has no price to go back to. */
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState(() => newPriceDraft(order));
  const [suggestions, setSuggestions] = useState(
    () =>
      new Map(
        order.items.map(({ id, suggestedUnitPriceEgp }) => [
          id,
          toTyped(suggestedUnitPriceEgp ?? ''),
        ]),
      ),
  );
  const prices = toPrices(order, draft, suggestions);
  const preview = useQuery({
    queryKey: ['admin', 'price-preview', order.id, prices],
    queryFn: () => previewPrice(order.id, prices!),
    enabled: prices !== null,
    placeholderData: keepPreviousData,
    staleTime: 5_000,
  });
  // The total on the screen must be for what is typed now.
  const isCurrent =
    prices !== null && preview.data !== undefined && !preview.isPlaceholderData;

  // Another discount limit or SHEIN price brings other suggestions. A price
  // that was not typed follows them.
  if (isCurrent) {
    const isNew = preview.data.items.some(
      ({ id, suggestedUnitPriceEgp }) =>
        suggestions.get(id) !== toTyped(suggestedUnitPriceEgp),
    );
    if (isNew) {
      setSuggestions(
        new Map(
          preview.data.items.map(({ id, suggestedUnitPriceEgp }) => [
            id,
            toTyped(suggestedUnitPriceEgp),
          ]),
        ),
      );
    }
  }

  const saving = useChange(
    (confirmed: NonNullable<typeof prices>) =>
      confirmPrice(order.id, confirmed),
    onDone,
  );
  const change = (id: number, part: Partial<PriceDraft['items'][number]>) =>
    setDraft((before) => ({
      ...before,
      items: { ...before.items, [id]: { ...before.items[id], ...part } },
    }));

  return (
    <section aria-label="Next step" className={`${card} border-blush bg-blush`}>
      <div>
        <h2 className={cardTitle}>Set the price</h2>
        <p>
          The suggested price is SHEIN's price at{' '}
          {preview.data?.aedToEgp ?? order.aedToEgp} EGP for 1 AED. Type your
          own for bags, shoes and anything heavy.
        </p>
      </div>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (isCurrent && !saving.isPending) saving.mutate(prices);
        }}
      >
        {order.items.map((item, index) =>
          item.removedQuantity === item.quantity ? null : (
            <ItemPrice
              key={item.id}
              item={item}
              cartUrl={order.cartUrl}
              number={index + 1}
              draft={draft.items[item.id]}
              suggested={suggestions.get(item.id) ?? ''}
              onChange={(part) => change(item.id, part)}
            />
          ),
        )}
        <Field
          label="Most discount you pass on, in %"
          note="For this customer order only."
          inputMode="decimal"
          autoComplete="off"
          value={draft.discountLimit}
          onChange={({ target }) =>
            setDraft((before) => ({ ...before, discountLimit: target.value }))
          }
        />
        <dl aria-busy={!isCurrent}>
          <AmountRow
            label="Total"
            amount={isCurrent ? formatEgp(preview.data.itemsTotalEgp) : '–'}
            isTotal
          />
          <AmountRow
            label="Deposit"
            amount={isCurrent ? formatEgp(preview.data.depositEgp) : '–'}
          />
        </dl>
        {prices === null && (
          <p className="font-semibold">Fill in every price to see the total.</p>
        )}
        <Problem error={saving.error ?? preview.error} />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <button
            type="submit"
            className={mainButton}
            disabled={!isCurrent || saving.isPending}
          >
            Confirm price
          </button>
          {onCancel && (
            <button type="button" className={textButton} onClick={onCancel}>
              Keep the old price
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

function ItemPrice({
  item,
  cartUrl,
  number,
  draft,
  suggested,
  onChange,
}: {
  item: OrderItem;
  cartUrl: string | null;
  number: number;
  draft: PriceDraft['items'][number];
  suggested: string;
  onChange: (part: Partial<PriceDraft['items'][number]>) => void;
}) {
  const isDiscounted = item.discountedPriceAed !== item.originalPriceAed;
  return (
    <fieldset
      aria-label={`Item ${number}`}
      className="grid gap-3 rounded-[14px] bg-paper p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <ItemName item={item} cartUrl={cartUrl} number={number} />
          <p className="text-sm wrap-anywhere">{itemDetails(item)}</p>
          <p className="text-sm">
            SHEIN price {toTyped(item.originalPriceAed)} AED
            {isDiscounted && `, now ${toTyped(item.discountedPriceAed)} AED`}
          </p>
        </div>
        <label className="flex min-h-11 items-center gap-2.5 text-[15px]">
          <input
            type="checkbox"
            className="size-5.5 accent-burgundy"
            checked={draft.isHeavy}
            onChange={({ target }) =>
              onChange(
                target.checked
                  ? { isHeavy: true }
                  : { isHeavy: false, price: null, surcharge: '' },
              )
            }
          />
          Heavy item
        </label>
      </div>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field
          label="Price in EGP"
          note={`Suggested ${formatEgp(suggested)}${item.quantity > 1 ? ' for each piece' : ''}`}
          inputMode="numeric"
          autoComplete="off"
          value={draft.price ?? suggested}
          onChange={({ target }) =>
            // The API takes a typed price only on a heavy item.
            onChange({ price: target.value, isHeavy: true })
          }
        />
        {draft.isHeavy && (
          <Field
            label="Heavy extra in EGP"
            note="Added to each piece. Leave it empty if there is none."
            inputMode="numeric"
            autoComplete="off"
            value={draft.surcharge}
            onChange={({ target }) => onChange({ surcharge: target.value })}
          />
        )}
      </div>
      {draft.sheinPrices ? (
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field
            label="Original price in AED"
            inputMode="decimal"
            autoComplete="off"
            value={draft.sheinPrices.original}
            onChange={({ target }) =>
              onChange({
                sheinPrices: { ...draft.sheinPrices!, original: target.value },
              })
            }
          />
          <Field
            label="Price after discount in AED"
            note="The same as the original if there is no discount."
            inputMode="decimal"
            autoComplete="off"
            value={draft.sheinPrices.discounted}
            onChange={({ target }) =>
              onChange({
                sheinPrices: {
                  ...draft.sheinPrices!,
                  discounted: target.value,
                },
              })
            }
          />
        </div>
      ) : (
        <div>
          <button
            type="button"
            className={textButton}
            onClick={() =>
              onChange({
                sheinPrices: {
                  original: item.originalPriceAed,
                  discounted: item.discountedPriceAed,
                },
              })
            }
          >
            Correct SHEIN's price
          </button>
        </div>
      )}
    </fieldset>
  );
}
