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
  type ConfirmPrice,
  confirmPrice,
  type OrderItem,
  previewPrice,
} from './orders-api.ts';
import { newPriceDraft, type PriceDraft } from './price-draft.ts';
import { priceRules, type SheinPrice } from './shein-price.ts';
import { usePricePreview } from './use-price-preview.ts';

/** Sets the price of every item. */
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
  const { prices, suggestions, isCurrent, isComplete, totals, ...preview } =
    usePricePreview({
      name: order.id,
      order,
      draft,
      ask: (prices) => previewPrice(order.id, prices),
    });
  const canConfirm = totals !== null;

  const saving = useChange(
    (confirmed: ConfirmPrice) => confirmPrice(order.id, confirmed),
    onDone,
  );
  const change = (id: number, part: Partial<PriceDraft['items'][number]>) =>
    setDraft((before) => ({
      ...before,
      items: { ...before.items, [id]: { ...before.items[id], ...part } },
    }));

  const total = (amount: string | undefined) =>
    amount === undefined ? '–' : formatEgp(amount);

  return (
    <section aria-label="Next step" className={`${card} border-blush bg-blush`}>
      <div>
        <h2 className={cardTitle}>Set the price</h2>
        {order.items.some((item) => item.originalPriceAed === null) && (
          <p>Open each item on SHEIN and type its price in AED.</p>
        )}
        <p>
          The suggested price is SHEIN's price at{' '}
          {preview.aedToEgp ?? order.aedToEgp} EGP for 1 AED. Type your own for
          bags, shoes and anything heavy.
        </p>
      </div>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (canConfirm && prices && !saving.isPending) saving.mutate(prices);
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
            amount={total(totals?.itemsTotalEgp)}
            isTotal
          />
          <AmountRow label="Deposit" amount={total(totals?.depositEgp)} />
        </dl>
        {!isComplete && (
          <p className="font-semibold">Fill in every price to see the total.</p>
        )}
        <Problem error={saving.error ?? preview.error} />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <button
            type="submit"
            className={mainButton}
            disabled={!canConfirm || saving.isPending}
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
          {item.originalPriceAed !== null &&
            item.discountedPriceAed !== null && (
              <p className="text-sm">
                SHEIN price {toTyped(item.originalPriceAed)} AED
                {isDiscounted &&
                  `, now ${toTyped(item.discountedPriceAed)} AED`}
              </p>
            )}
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
      {draft.sheinPrice ? (
        <SheinPriceFields
          price={draft.sheinPrice}
          onChange={(sheinPrice) => onChange({ sheinPrice })}
        />
      ) : (
        <div>
          <button
            type="button"
            className={textButton}
            onClick={() =>
              onChange({
                sheinPrice: {
                  originalPrice: toTyped(item.originalPriceAed ?? ''),
                  discountedPrice: isDiscounted
                    ? toTyped(item.discountedPriceAed ?? '')
                    : '',
                },
              })
            }
          >
            Correct SHEIN's price
          </button>
        </div>
      )}
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field
          label="Price in EGP"
          note={
            suggested === ''
              ? "Suggested once you type SHEIN's price."
              : `Suggested ${formatEgp(suggested)}${item.quantity > 1 ? ' for each piece' : ''}`
          }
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
    </fieldset>
  );
}

function SheinPriceFields({
  price,
  onChange,
}: {
  price: SheinPrice;
  onChange: (price: SheinPrice) => void;
}) {
  const { originalPrice, discountedPrice } = price;
  const original = priceRules.originalPrice(originalPrice);
  const discounted = priceRules.discountedPrice(discountedPrice, originalPrice);
  return (
    <div className="grid gap-3.5 sm:grid-cols-2">
      <Field
        label="Original price in AED"
        note="For one piece, before any discount."
        // An empty field is not a mistake yet: the form says what is missing.
        error={
          original === true || originalPrice.trim() === ''
            ? undefined
            : original
        }
        inputMode="decimal"
        autoComplete="off"
        value={originalPrice}
        onChange={({ target }) =>
          onChange({ ...price, originalPrice: target.value })
        }
      />
      <Field
        label="Price after discount in AED"
        note="Leave it empty if there is none."
        error={discounted === true ? undefined : discounted}
        inputMode="decimal"
        autoComplete="off"
        value={discountedPrice}
        onChange={({ target }) =>
          onChange({ ...price, discountedPrice: target.value })
        }
      />
    </div>
  );
}
