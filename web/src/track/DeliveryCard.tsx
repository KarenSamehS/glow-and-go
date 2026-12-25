import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { ApiError } from '../api/client.ts';
import {
  chooseDelivery,
  type DeliveryMethod,
  type OrderLogin,
  type TrackedOrder,
} from '../api/orders.ts';
import { formatEgp } from '../common/format.ts';
import { ChoiceField } from '../layout/ChoiceField.tsx';
import { Field } from '../layout/Field.tsx';
import { card, cardTitle, mainButton, textButton } from '../layout/styles.ts';
import { AmountRow } from './AmountRow.tsx';
import { trackedOrder } from './tracked-order.ts';

interface DeliveryCardProps {
  order: TrackedOrder;
  /** Null until it is set, which depends on the weight in Cairo. */
  courierFeeEgp: string | null;
  login: OrderLogin;
  onDone: () => void;
}

/** Shown from when the order arrives in Egypt until it goes out. */
export function DeliveryCard(props: DeliveryCardProps) {
  const { order, onDone } = props;
  const [isChanging, setIsChanging] = useState(false);
  if (order.deliveryMethod === null || isChanging) {
    return (
      <DeliveryForm
        {...props}
        onDone={() => {
          setIsChanging(false);
          onDone();
        }}
        onKeep={order.deliveryMethod ? () => setIsChanging(false) : undefined}
      />
    );
  }

  const isPickup = order.deliveryMethod === 'pickup';
  const balance = Number(order.balanceEgp);
  return (
    <section className={`${card} border-butter bg-butter`}>
      <h2 className={cardTitle}>
        {isPickup ? 'You chose pickup' : 'You chose delivery'}
      </h2>
      <p>
        We're getting your order ready.
        {balance > 0 &&
          ` You pay the remaining ${formatEgp(balance)} when it's ${isPickup ? 'ready for pickup' : 'out for delivery'}.`}
      </p>
      <div>
        <button
          type="button"
          className={textButton}
          onClick={() => setIsChanging(true)}
        >
          Change my choice
        </button>
      </div>
    </section>
  );
}

interface DeliveryValues {
  /** Empty until chosen, so nobody agrees to a fee by accident. */
  method: DeliveryMethod | '';
  address: string;
}

function DeliveryForm({
  order,
  courierFeeEgp,
  login,
  onDone,
  onKeep,
}: DeliveryCardProps & { onKeep?: () => void }) {
  const queryClient = useQueryClient();
  const { queryKey } = trackedOrder(login);
  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<DeliveryValues>({ defaultValues: { method: '', address: '' } });
  const method = useWatch({ control, name: 'method' });

  const sending = useMutation({
    mutationFn: ({ method, address }: DeliveryValues) =>
      chooseDelivery(
        login,
        method === 'courier'
          ? { deliveryMethod: 'courier', address: address.trim() }
          : { deliveryMethod: 'pickup' },
      ),
    onSuccess: (changed) => {
      queryClient.setQueryData<TrackedOrder>(queryKey, changed);
      onDone();
    },
    onError: (error) => {
      // The order may have gone out since it was opened, so show it as it is.
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  });

  const forItems =
    Number(order.balanceEgp) - Number(order.price?.deliveryFeeEgp ?? 0);
  const fee = method === 'courier' ? Number(courierFeeEgp) : 0;
  const toPay = forItems + fee;

  return (
    <section className={`${card} border-blush bg-blush`}>
      <h2 className={cardTitle}>
        Your order arrived! How do you want to get it?
      </h2>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (sending.isPending) return;
          void handleSubmit((values) => sending.mutate(values))();
        }}
      >
        <ChoiceField
          label="Pickup or delivery"
          options={[
            { value: 'pickup', label: 'Pickup', note: 'Free' },
            {
              value: 'courier',
              label: 'Delivery',
              note:
                courierFeeEgp === null
                  ? 'Price coming soon'
                  : formatEgp(courierFeeEgp),
              disabled: courierFeeEgp === null,
            },
          ]}
          error={errors.method?.message}
          {...register('method', {
            validate: (value) => value !== '' || 'Choose pickup or delivery',
          })}
        />
        {courierFeeEgp === null && (
          <p className="text-sm">
            We're still working out what delivery costs for this order. Come
            back a little later if you want it delivered.
          </p>
        )}
        {method === 'courier' && (
          <Field
            label="Full address"
            placeholder="Street, building, floor and area"
            autoComplete="street-address"
            maxLength={500}
            error={errors.address?.message}
            {...register('address', {
              validate: (value) =>
                value.trim() !== '' || 'Type the address to deliver to',
            })}
          />
        )}
        {method && (
          <dl>
            <AmountRow
              label="Remaining for your items"
              amount={formatEgp(Math.max(forItems, 0))}
            />
            {forItems < 0 && (
              <AmountRow label="Already paid" amount={formatEgp(-forItems)} />
            )}
            <AmountRow
              label={method === 'pickup' ? 'Pickup' : 'Delivery'}
              amount={fee > 0 ? formatEgp(fee) : 'Free'}
            />
            <AmountRow
              label={toPay < 0 ? "We'll send you back" : "You'll pay"}
              amount={formatEgp(Math.abs(toPay))}
              isTotal
            />
          </dl>
        )}
        <div role="alert" className="font-semibold text-error empty:hidden">
          {sending.error && sendingProblem(sending.error)}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <button
            type="submit"
            className={mainButton}
            disabled={sending.isPending}
          >
            {sending.isPending ? 'Saving your choice...' : buttonText(method)}
          </button>
          {onKeep && (
            <button type="button" className={textButton} onClick={onKeep}>
              Keep my choice
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

function buttonText(method: DeliveryValues['method']): string {
  if (method === 'pickup') return 'Choose pickup';
  return method === 'courier' ? 'Choose delivery' : 'Continue';
}

function sendingProblem(error: Error): string {
  if (error instanceof ApiError && error.status === 409) {
    return 'This choice is not possible right now. Message us if you need help.';
  }
  if (error instanceof ApiError && error.status === 429) {
    return 'Too many tries came from your connection. Wait 10 minutes, then try again.';
  }
  return 'Your choice may not have reached us. Check your internet, then try again.';
}
