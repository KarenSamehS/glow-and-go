import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { formatDay } from '../../common/format.ts';
import { Field } from '../../layout/Field.tsx';
import { card, cardTitle, mainButton, pageTitle } from '../../layout/styles.ts';
import { orderList } from '../orders/orders-api.ts';
import { Loaded } from '../parts/Loaded.tsx';
import { Pill } from '../parts/Pill.tsx';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { BATCH_STATUS } from './batch-words.ts';
import { type Batch, batchList, createBatch } from './batches-api.ts';
import { OrderName } from './OrderName.tsx';

export function BatchesPage() {
  const batches = useQuery(batchList());
  return (
    <>
      <title>Orders | Glow &amp; Go</title>
      <h1 className={pageTitle}>Orders</h1>
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
        <Loaded query={batches}>
          {(batches) =>
            batches.length === 0 ? (
              <p>There are no orders yet. Make the first one here.</p>
            ) : (
              <ul className="border-t-[1.5px] border-line">
                {batches.map((batch) => (
                  <BatchRow key={batch.id} batch={batch} />
                ))}
              </ul>
            )
          }
        </Loaded>
        <div className="order-first grid gap-4.5 lg:order-none">
          <WaitingOrders />
          <NewBatch />
        </div>
      </div>
    </>
  );
}

function BatchRow({ batch }: { batch: Batch }) {
  const { label, look } = BATCH_STATUS[batch.status];
  return (
    <li className="border-b-[1.5px] border-line">
      <Link
        to={`/admin/batches/${batch.id}`}
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 py-3.5 hover:bg-paper sm:px-2.5"
      >
        <span className="min-w-0 wrap-anywhere">
          <strong className="block">{batch.name}</strong>
          <span className="text-sm text-quiet">
            {formatDay(batch.orderDate)},{' '}
            {batch.orderCount === 1
              ? '1 customer order'
              : `${batch.orderCount} customer orders`}
          </span>
        </span>
        <Pill look={look}>{label}</Pill>
      </Link>
    </li>
  );
}

/** Paid orders join the next batch by themselves, unless there is none. */
function WaitingOrders() {
  const { data } = useQuery(orderList(new URLSearchParams({ need: 'batch' })));
  if (!data || data.total === 0) return null;
  return (
    <section
      aria-label="Customer orders waiting"
      className={`${card} border-blush bg-blush`}
    >
      <h2 className={cardTitle}>Customer orders waiting</h2>
      <p>
        These are paid but in no order yet. Make the next order, and they join
        it by themselves. To choose another one, open the customer order.
      </p>
      <ul className="grid gap-2">
        {data.orders.map((order) => (
          <li key={order.id}>
            <OrderName order={order} />
          </li>
        ))}
      </ul>
      {data.total > data.orders.length && (
        <p>And {data.total - data.orders.length} more.</p>
      )}
    </section>
  );
}

function NewBatch() {
  const { register, handleSubmit, reset, formState } = useForm({
    defaultValues: { name: '', orderDate: '' },
  });
  const { errors } = formState;
  const creating = useChange(createBatch, () => reset());
  return (
    <section aria-label="New order" className={`${card} border-line bg-paper`}>
      <div>
        <h2 className={cardTitle}>New order</h2>
        <p className="text-sm">
          It holds many customer orders. The site shows the day of the next one.
        </p>
      </div>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (creating.isPending) return;
          void handleSubmit(({ name, orderDate }) =>
            creating.mutate({ name: name.trim(), orderDate }),
          )();
        }}
      >
        <Field
          label="Name"
          placeholder="Order 3"
          autoComplete="off"
          maxLength={100}
          error={errors.name?.message}
          {...register('name', {
            validate: (typed) => typed.trim() !== '' || 'Type a name',
          })}
        />
        <Field
          label="Day you order from SHEIN"
          type="date"
          error={errors.orderDate?.message}
          {...register('orderDate', { required: 'Choose the day' })}
        />
        <Problem error={creating.error} />
        <div>
          <button
            type="submit"
            className={mainButton}
            disabled={creating.isPending}
          >
            Make order
          </button>
        </div>
      </form>
    </section>
  );
}
