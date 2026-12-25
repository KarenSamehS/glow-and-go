import { useFieldArray, useForm } from 'react-hook-form';
import { toTyped } from '../../common/read-number.ts';
import { Field } from '../../layout/Field.tsx';
import {
  card,
  cardTitle,
  lineButton,
  mainButton,
  textButton,
} from '../../layout/styles.ts';
import {
  MAX_ITEMS,
  newItem,
  type OrderItemValues,
  readQuantity,
  rules,
} from '../../order/order-form.ts';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { type AdminOrder, type CartItem, saveCartItems } from './orders-api.ts';
import { priceRules, readSheinPrice, type SheinPrice } from './shein-price.ts';

interface CartValues {
  items: (OrderItemValues & SheinPrice & { description: string })[];
}

const emptyItem = () => ({
  ...newItem(),
  description: '',
  originalPrice: '',
  discountedPrice: '',
});

/**
 * Types in what is in the customer's SHEIN cart, because the app cannot read
 * it. It saves the whole list each time.
 */
export function CartItemsForm({
  order,
  onDone,
  onCancel,
}: {
  order: AdminOrder;
  onDone: () => void;
  /** Left out while the cart has no items yet. */
  onCancel?: () => void;
}) {
  const { register, control, handleSubmit, formState } = useForm<CartValues>({
    mode: 'onTouched',
    defaultValues: {
      items: order.items.length > 0 ? order.items.map(toValues) : [emptyItem()],
    },
  });
  const items = useFieldArray({ control, name: 'items' });
  const saving = useChange(
    ({ items }: CartValues) => saveCartItems(order.id, items.map(toCartItem)),
    onDone,
  );

  return (
    <section aria-label="Next step" className={`${card} border-blush bg-blush`}>
      <h2 className={cardTitle}>Enter the cart items</h2>
      <div className="grid justify-items-start gap-3">
        <p>
          Open the cart and type every item in it. The customer sees each name
          next to its price.
        </p>
        {order.cartUrl && (
          <a
            href={order.cartUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={lineButton}
          >
            Open the cart
          </a>
        )}
        {order.status === 'quoted' && (
          <p className="font-semibold">
            {order.contactName} already has a price. If you save changes,{' '}
            {order.contactName} loses this price until you confirm it again.
          </p>
        )}
      </div>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (saving.isPending) return;
          void handleSubmit((values) => saving.mutate(values))();
        }}
      >
        {items.fields.map((field, index) => {
          const errors = formState.errors.items?.[index];
          return (
            <fieldset
              key={field.id}
              aria-label={`Item ${index + 1}`}
              className="grid gap-3.5 rounded-[14px] bg-paper p-3.5"
            >
              <div className="flex min-h-11 items-center justify-between">
                <strong>Item {index + 1}</strong>
                {items.fields.length > 1 && (
                  <button
                    type="button"
                    className={textButton}
                    aria-label={`Remove item ${index + 1}`}
                    onClick={() => items.remove(index)}
                  >
                    Remove
                  </button>
                )}
              </div>
              <Field
                label="What it is"
                placeholder="Pink summer dress"
                autoComplete="off"
                maxLength={200}
                error={errors?.description?.message}
                {...register(`items.${index}.description`, {
                  validate: (typed) =>
                    typed.trim() !== '' || 'Type a short name for the item',
                })}
              />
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
                      priceRules.discountedPrice(
                        typed,
                        items[index].originalPrice,
                      ),
                  })}
                />
              </div>
              <Field
                label="Its own SHEIN link"
                placeholder="Only if you have it"
                type="url"
                autoComplete="off"
                error={errors?.sheinUrl?.message}
                {...register(`items.${index}.sheinUrl`, {
                  validate: (typed) =>
                    typed.trim() === '' || rules.sheinUrl(typed),
                })}
              />
            </fieldset>
          );
        })}
        {items.fields.length < MAX_ITEMS && (
          <div>
            <button
              type="button"
              className={lineButton}
              onClick={() => items.append(emptyItem())}
            >
              Add another item
            </button>
          </div>
        )}
        <Problem error={saving.error} />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <button
            type="submit"
            className={mainButton}
            disabled={saving.isPending}
          >
            Save the items
          </button>
          {onCancel && (
            <button type="button" className={textButton} onClick={onCancel}>
              Keep them as they are
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

function toValues(item: AdminOrder['items'][number]) {
  return {
    description: item.description ?? '',
    sheinUrl: item.sheinUrl ?? '',
    size: item.size ?? '',
    color: item.color ?? '',
    quantity: String(item.quantity),
    originalPrice: toTyped(item.originalPriceAed ?? ''),
    discountedPrice:
      item.discountedPriceAed === item.originalPriceAed
        ? ''
        : toTyped(item.discountedPriceAed ?? ''),
  };
}

/** Turns checked values into what the API expects. */
function toCartItem(item: CartValues['items'][number]): CartItem {
  const price = readSheinPrice(item);
  const quantity = readQuantity(item.quantity);
  if (price === null || quantity === null) {
    throw new Error('The numbers were not checked.');
  }
  return {
    description: item.description.trim(),
    sheinUrl: item.sheinUrl.trim() || undefined,
    size: item.size.trim() || undefined,
    color: item.color.trim() || undefined,
    quantity,
    ...price,
  };
}
