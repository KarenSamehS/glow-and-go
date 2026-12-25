import type { UseFormReturn } from 'react-hook-form';
import { Field } from '../layout/Field.tsx';
import { card, textButton } from '../layout/styles.ts';
import { type OrderValues, rules } from './order-form.ts';

const row =
  'grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-3.5';

export function ItemCard({
  form,
  index,
  onRemove,
}: {
  form: UseFormReturn<OrderValues>;
  index: number;
  /** Left out for the only item. */
  onRemove?: () => void;
}) {
  const { register, formState } = form;
  const errors = formState.errors.items?.[index];
  const title = `Item ${index + 1}`;

  return (
    <section aria-label={title} className={`${card} border-line bg-paper`}>
      <div className="flex min-h-11 items-center justify-between">
        <h2 className="text-[21px] font-bold">{title}</h2>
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
      <Field
        label="SHEIN link"
        type="url"
        placeholder="https://ar.shein.com/..."
        autoComplete="off"
        error={errors?.sheinUrl?.message}
        {...register(`items.${index}.sheinUrl`, { validate: rules.sheinUrl })}
      />
      <div className={row}>
        <Field
          label="Size"
          placeholder="If it has one"
          autoComplete="off"
          maxLength={50}
          {...register(`items.${index}.size`)}
        />
        <Field
          label="Color"
          placeholder="If it has one"
          autoComplete="off"
          maxLength={50}
          {...register(`items.${index}.color`)}
        />
        <Field
          label="Quantity"
          inputMode="numeric"
          autoComplete="off"
          error={errors?.quantity?.message}
          {...register(`items.${index}.quantity`, { validate: rules.quantity })}
        />
      </div>
      <div className={row}>
        <Field
          label="Original price in AED"
          inputMode="decimal"
          autoComplete="off"
          error={errors?.originalPrice?.message}
          {...register(`items.${index}.originalPrice`, {
            validate: rules.originalPrice,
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
            validate: (value, { items }) =>
              rules.discountedPrice(value, items[index].originalPrice),
          })}
        />
      </div>
    </section>
  );
}
