import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import type { OrderLogin } from '../api/orders.ts';
import { Field } from '../layout/Field.tsx';
import { card, page, pageTitle, pinkButton } from '../layout/styles.ts';
import { rules } from '../order/order-form.ts';
import { trackedOrder, trackingProblem } from './tracked-order.ts';

export function TrackPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<OrderLogin>({
    defaultValues: { orderNumber: '', phone: '' },
  });
  const opening = useMutation({
    mutationFn: (login: OrderLogin) =>
      queryClient.fetchQuery(trackedOrder(login)),
    // The browser keeps the state with the page, so a reload still works, and
    // the phone never shows in the address.
    onSuccess: (_order, login) => navigate('/track/order', { state: login }),
  });

  return (
    <div className={`${page} max-w-[620px]!`}>
      <title>Track your order | Glow &amp; Go</title>
      <h1 className={pageTitle}>Track your order</h1>
      <form
        noValidate
        className={`${card} mt-5 border-line bg-paper`}
        onSubmit={(event) => {
          event.preventDefault();
          if (opening.isPending) return;
          void handleSubmit(({ orderNumber, phone }) =>
            opening.mutate({
              orderNumber: orderNumber.trim().toUpperCase(),
              phone: phone.trim(),
            }),
          )();
        }}
      >
        <Field
          label="Order number"
          placeholder="GG-7K4M2Q"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          error={errors.orderNumber?.message}
          {...register('orderNumber', {
            validate: (value) =>
              value.trim() !== '' ||
              'Type your order number. It starts with GG-',
          })}
        />
        <Field
          label="Mobile number"
          type="tel"
          autoComplete="tel"
          placeholder="01012345678"
          error={errors.phone?.message}
          {...register('phone', { validate: rules.phone })}
        />
        <div role="alert" className="font-semibold text-error empty:hidden">
          {opening.error && trackingProblem(opening.error)}
        </div>
        <div>
          <button
            type="submit"
            className={pinkButton}
            disabled={opening.isPending}
          >
            {opening.isPending ? 'Opening your order...' : 'Track order'}
          </button>
        </div>
      </form>
    </div>
  );
}
