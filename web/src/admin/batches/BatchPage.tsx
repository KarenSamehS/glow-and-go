import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router';
import { formatDay } from '../../common/format.ts';
import { Field } from '../../layout/Field.tsx';
import {
  card,
  mainButton,
  pageTitle,
  textButton,
} from '../../layout/styles.ts';
import { Loaded } from '../parts/Loaded.tsx';
import { Pill } from '../parts/Pill.tsx';
import { Problem } from '../parts/Problem.tsx';
import { SelectField } from '../parts/SelectField.tsx';
import { useChange } from '../queries.ts';
import { BATCH_STATUS } from './batch-words.ts';
import { BatchOrders } from './BatchOrders.tsx';
import {
  type Batch,
  batchList,
  batchProfit,
  type BatchStatus,
  changeBatch,
} from './batches-api.ts';
import { DeleteBatch } from './DeleteBatch.tsx';
import { ItemCosts } from './ItemCosts.tsx';
import { NotesCard } from './NotesCard.tsx';
import { ProfitCard } from './ProfitCard.tsx';
import { WeightCharges } from './WeightCharges.tsx';

export function BatchPage() {
  const id = Number(useParams().id);
  const batches = useQuery(batchList());
  return (
    <>
      <title>Order | Glow &amp; Go</title>
      <Link
        to="/admin/batches"
        className="font-semibold underline underline-offset-[3px]"
      >
        All orders
      </Link>
      <div className="mt-3">
        <Loaded query={batches}>
          {(batches) => {
            const batch = batches.find((batch) => batch.id === id);
            return batch ? (
              <OneBatch key={batch.id} batch={batch} />
            ) : (
              <p>There is no such order.</p>
            );
          }}
        </Loaded>
      </div>
    </>
  );
}

function OneBatch({ batch }: { batch: Batch }) {
  const [isEditing, setIsEditing] = useState(false);
  const profit = useQuery(batchProfit(batch.id));
  const { label, look } = BATCH_STATUS[batch.status];
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className={`${pageTitle} wrap-anywhere`}>{batch.name}</h1>
        <Pill look={look}>{label}</Pill>
      </div>
      <p className="mt-1.5">
        You order from SHEIN on {formatDay(batch.orderDate)}.{' '}
        {batch.orderCount === 1
          ? '1 customer order'
          : `${batch.orderCount} customer orders`}
        .
      </p>
      {isEditing ? (
        <BatchForm batch={batch} onDone={() => setIsEditing(false)} />
      ) : (
        <button
          type="button"
          className={textButton}
          onClick={() => setIsEditing(true)}
        >
          Change the order
        </button>
      )}
      <div className="mt-4">
        <Loaded query={profit}>
          {(profit) => (
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
              <div className="grid gap-4.5 xl:col-start-2 xl:row-start-1">
                <ProfitCard profit={profit} />
                <WeightCharges
                  batchId={batch.id}
                  charges={profit.weightCharges}
                />
                <NotesCard batch={batch} />
              </div>
              <div className="grid gap-4.5 xl:col-start-1 xl:row-start-1">
                <BatchOrders batchId={batch.id} />
                <ItemCosts batchId={batch.id} profit={profit} />
              </div>
            </div>
          )}
        </Loaded>
      </div>
      <div className="mt-6">
        <DeleteBatch batch={batch} />
      </div>
    </>
  );
}

function BatchForm({ batch, onDone }: { batch: Batch; onDone: () => void }) {
  const { register, handleSubmit, formState } = useForm({
    defaultValues: {
      name: batch.name,
      orderDate: batch.orderDate,
      status: batch.status as BatchStatus,
    },
  });
  const { errors } = formState;
  const saving = useChange(
    (change: Parameters<typeof changeBatch>[1]) =>
      changeBatch(batch.id, change),
    onDone,
  );
  return (
    <form
      noValidate
      className={`${card} mt-3 border-line bg-paper`}
      onSubmit={(event) => {
        event.preventDefault();
        if (saving.isPending) return;
        void handleSubmit(({ name, ...rest }) =>
          saving.mutate({
            ...rest,
            name: name.trim(),
          }),
        )();
      }}
    >
      <div className="grid gap-3.5 sm:grid-cols-3">
        <Field
          label="Name"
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
        <SelectField
          label="Status"
          options={Object.entries(BATCH_STATUS).map(([value, { label }]) => ({
            value,
            label,
          }))}
          {...register('status')}
        />
      </div>
      <p className="text-sm">
        Only an open order takes new customer orders. This does not change the
        status of the customer orders in it.
      </p>
      <Problem error={saving.error} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <button
          type="submit"
          className={mainButton}
          disabled={saving.isPending}
        >
          Save order
        </button>
        <button type="button" className={textButton} onClick={onDone}>
          Go back
        </button>
      </div>
    </form>
  );
}
