import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { ApiError } from '../api/client.ts';
import { type OrderLogin, placeOrder } from '../api/orders.ts';
import { usePublicSettings } from '../api/settings.ts';
import {
  card,
  lineButton,
  mainButton,
  page,
  pageTitle,
} from '../layout/styles.ts';
import { DetailsCard } from './DetailsCard.tsx';
import { ItemCard } from './ItemCard.tsx';
import {
  clearDraft,
  loadDraft,
  newDraft,
  type OrderDraft,
  saveDraft,
} from './order-draft.ts';
import {
  MAX_ITEMS,
  newItem,
  type OrderValues,
  toOrderRequest,
} from './order-form.ts';

export function OrderPage() {
  const [draft, setDraft] = useState(loadDraft);

  const startNewOrder = () => {
    clearDraft();
    setDraft(newDraft());
    window.scrollTo(0, 0);
  };

  return (
    <div className={page}>
      <title>Place your order | Glow &amp; Go</title>
      <h1 className={pageTitle}>Place your order</h1>
      <p className="mt-2">
        Copy each link from SHEIN UAE and add the price you see there. We check
        your items, then confirm the full price in EGP.
      </p>
      {/* The key makes a new order start with a new, empty form. */}
      <OrderForm
        key={draft.idempotencyKey}
        draft={draft}
        onStartNew={startNewOrder}
      />
    </div>
  );
}

function OrderForm({
  draft: { idempotencyKey, values: savedValues },
  onStartNew,
}: {
  draft: OrderDraft;
  onStartNew: () => void;
}) {
  const navigate = useNavigate();
  const form = useForm<OrderValues>({
    defaultValues: savedValues,
    mode: 'onTouched',
  });
  const { control, formState, handleSubmit, subscribe } = form;
  const items = useFieldArray({ control, name: 'items' });

  useEffect(
    () =>
      subscribe({
        formState: { values: true },
        callback: ({ values }) => saveDraft({ idempotencyKey, values }),
      }),
    [subscribe, idempotencyKey],
  );

  const sending = useMutation({
    mutationFn: (values: OrderValues) =>
      placeOrder(toOrderRequest(values), idempotencyKey),
    onSuccess: ({ orderNumber }, { phone }) => {
      clearDraft();
      const state: OrderLogin = { orderNumber, phone: phone.trim() };
      void navigate('/order/placed', { replace: true, state });
    },
  });
  const isBusy = sending.isPending || sending.isSuccess;

  return (
    <form
      noValidate
      className="mt-6 grid items-start gap-7 min-[860px]:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isBusy) void handleSubmit((values) => sending.mutate(values))();
      }}
    >
      <div className="grid gap-4.5">
        {items.fields.map((field, index) => (
          <ItemCard
            key={field.id}
            form={form}
            index={index}
            onRemove={
              items.fields.length > 1 ? () => items.remove(index) : undefined
            }
          />
        ))}
        {items.fields.length < MAX_ITEMS && (
          <div>
            <button
              type="button"
              className={lineButton}
              onClick={() => items.append(newItem())}
            >
              Add another item
            </button>
          </div>
        )}
        <DetailsCard form={form} />
      </div>
      <section
        aria-label="Your order"
        className={`${card} border-blush bg-blush min-[860px]:sticky min-[860px]:top-6`}
      >
        <h2 className="text-[21px] font-bold">Your order</h2>
        <SummaryText count={items.fields.length} />
        <div role="alert" className="font-semibold text-error empty:hidden">
          {sending.error
            ? sendingProblem(sending.error)
            : formState.isSubmitted &&
              !formState.isValid &&
              'Some details need fixing. They are marked above.'}
        </div>
        <button type="submit" className={mainButton} disabled={isBusy}>
          {isBusy ? 'Placing your order...' : 'Place order'}
        </button>
        {isAlreadyReceived(sending.error) && (
          <button type="button" className={lineButton} onClick={onStartNew}>
            Start a new order
          </button>
        )}
      </section>
    </form>
  );
}

function SummaryText({ count }: { count: number }) {
  const settings = usePublicSettings();
  return (
    <>
      <p className="flex justify-between gap-3.5">
        {count === 1 ? '1 item' : `${count} items`}
        <strong className="text-right">We'll confirm the price</strong>
      </p>
      <p className="text-sm">
        There is nothing to pay now. We check your items first, then confirm the
        full price
        {settings && ` and the ${settings.depositPercent}% deposit`}. You choose
        delivery or pickup when your order arrives.
      </p>
    </>
  );
}

/** The order arrived earlier, but its answer did not reach this page. */
function isAlreadyReceived(error: Error | null): boolean {
  return error instanceof ApiError && error.status === 422;
}

function sendingProblem(error: Error): string {
  if (isAlreadyReceived(error)) {
    return 'We already received this order, without your latest changes. Message us with your mobile number to change it.';
  }
  if (error instanceof ApiError && error.status === 429) {
    return 'Too many orders came from your connection. Wait 10 minutes, then place your order again.';
  }
  if (error instanceof ApiError && error.status === 400) {
    return 'Your order was not accepted. Check the links, the prices and your mobile number.';
  }
  return 'Your order may not have reached us. Check your internet, then place it again. You will not be charged or ordered for twice.';
}
