import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { City, DeliveryMethod } from '../../api/orders.ts';
import { Field } from '../../layout/Field.tsx';
import {
  card,
  cardTitle,
  lineButton,
  textButton,
} from '../../layout/styles.ts';
import { rules } from '../../order/order-form.ts';
import { Problem } from '../parts/Problem.tsx';
import { SelectField } from '../parts/SelectField.tsx';
import { useChange } from '../queries.ts';
import { CITY, whereTo } from './order-words.ts';
import { type AdminOrder, changeOrder } from './orders-api.ts';

export function CustomerCard({ order }: { order: AdminOrder }) {
  const [isEditing, setIsEditing] = useState(false);
  return (
    <section aria-label="Customer" className={`${card} border-line bg-paper`}>
      <h2 className={cardTitle}>Customer</h2>
      {isEditing ? (
        <DetailsForm order={order} onDone={() => setIsEditing(false)} />
      ) : (
        <>
          <div className="wrap-anywhere">
            <p>{order.contactName}</p>
            <p>
              {order.contactPhone === null ? (
                'No mobile number'
              ) : (
                <a
                  href={`tel:${order.contactPhone}`}
                  className="underline underline-offset-[3px]"
                >
                  {order.contactPhone}
                </a>
              )}
            </p>
            <p>{whereTo(order)}</p>
            {order.address && <p>{order.address}</p>}
          </div>
          <div>
            <button
              type="button"
              className={textButton}
              onClick={() => setIsEditing(true)}
            >
              Change details
            </button>
          </div>
        </>
      )}
    </section>
  );
}

interface DetailsValues {
  name: string;
  phone: string;
  city: City;
  /** Empty until the customer chooses. */
  deliveryMethod: DeliveryMethod | '';
  address: string;
}

function DetailsForm({
  order,
  onDone,
}: {
  order: AdminOrder;
  onDone: () => void;
}) {
  const { register, handleSubmit, control, formState } = useForm<DetailsValues>(
    {
      defaultValues: {
        name: order.contactName,
        phone: order.contactPhone ?? '',
        city: order.city,
        deliveryMethod: order.deliveryMethod ?? '',
        address: order.address ?? '',
      },
    },
  );
  const { errors } = formState;
  const deliveryMethod = useWatch({ control, name: 'deliveryMethod' });
  const saving = useChange(
    (values: DetailsValues) => changeOrder(order.id, toChange(order, values)),
    onDone,
  );
  const isOut = [
    'out_for_delivery',
    'ready_for_pickup',
    'delivered',
    'cancelled',
  ].includes(order.status);

  return (
    <form
      noValidate
      className="grid gap-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (saving.isPending) return;
        void handleSubmit((values) => saving.mutate(values))();
      }}
    >
      <Field
        label="Name"
        maxLength={100}
        autoComplete="off"
        error={errors.name?.message}
        {...register('name', { validate: rules.name })}
      />
      <Field
        label="Mobile number"
        type="tel"
        autoComplete="off"
        error={errors.phone?.message}
        {...register('phone', {
          validate: (typed) =>
            (order.contactPhone === null && typed.trim() === '') ||
            rules.phone(typed),
        })}
      />
      {/* The fee follows from these, so they are settled once it goes out. */}
      {!isOut && (
        <SelectField
          label="City"
          options={Object.entries(CITY).map(([value, label]) => ({
            value,
            label,
          }))}
          {...register('city')}
        />
      )}
      {order.status === 'arrived' && (
        <SelectField
          label="Delivery or pickup"
          options={[
            ...(order.deliveryMethod === null
              ? [{ value: '', label: 'Not chosen yet' }]
              : []),
            { value: 'courier', label: 'Delivery' },
            { value: 'pickup', label: 'Pickup' },
          ]}
          {...register('deliveryMethod')}
        />
      )}
      {deliveryMethod === 'courier' && (
        <Field
          label="Address"
          maxLength={500}
          autoComplete="off"
          error={errors.address?.message}
          {...register('address', {
            validate: (typed) => typed.trim() !== '' || 'Type the address',
          })}
        />
      )}
      <Problem error={saving.error} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <button
          type="submit"
          className={lineButton}
          disabled={saving.isPending}
        >
          Save details
        </button>
        <button type="button" className={textButton} onClick={onDone}>
          Go back
        </button>
      </div>
    </form>
  );
}

/** Only what is different, so nothing else is touched. */
function toChange(
  order: AdminOrder,
  values: DetailsValues,
): Parameters<typeof changeOrder>[1] {
  const name = values.name.trim();
  const phone = values.phone.trim();
  const address = values.address.trim();
  const { city, deliveryMethod } = values;
  const isNewCity = city !== order.city;
  return {
    ...(name !== order.contactName && { contactName: name }),
    ...(phone !== (order.contactPhone ?? '') && { contactPhone: phone }),
    ...(isNewCity && { city }),
    // Another city empties the choice, so what is chosen here goes with it.
    ...(deliveryMethod !== '' &&
      (isNewCity || deliveryMethod !== order.deliveryMethod) && {
        deliveryMethod,
      }),
    ...(deliveryMethod === 'courier' &&
      (isNewCity || address !== order.address) && { address }),
  };
}
