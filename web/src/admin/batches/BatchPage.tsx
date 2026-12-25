import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router';
import { formatDay } from '../../common/format.ts';
import { Field } from '../../layout/Field.tsx';
import {
  card,
  lineButton,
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
  createSheinOrder,
} from './batches-api.ts';
import { ItemsToBuy } from './ItemsToBuy.tsx';
import { ProfitCard } from './ProfitCard.tsx';
import { SheinOrderCard } from './SheinOrderCard.tsx';
import { WeightCharges } from './WeightCharges.tsx';

export function BatchPage() {
  const id = Number(useParams().id);
  const batches = useQuery(batchList());
  return (
    <>
      <title>Batch | Glow &amp; Go</title>
      <Link
        to="/admin/batches"
        className="font-semibold underline underline-offset-[3px]"
      >
        All batches
      </Link>
      <div className="mt-3">
        <Loaded query={batches}>
          {(batches) => {
            const batch = batches.find((batch) => batch.id === id);
            return batch ? (
              <OneBatch key={batch.id} batch={batch} />
            ) : (
              <p>There is no such batch.</p>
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
  const adding = useChange(() => createSheinOrder(batch.id));
  const { label, look } = BATCH_STATUS[batch.status];
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className={`${pageTitle} wrap-anywhere`}>{batch.name}</h1>
        <Pill look={look}>{label}</Pill>
      </div>
      <p className="mt-1.5">
        SHEIN order day {formatDay(batch.orderDate)}.{' '}
        {batch.orderCount === 1 ? '1 order' : `${batch.orderCount} orders`}.
      </p>
      {batch.notes && (
        <p className="mt-1 wrap-anywhere whitespace-pre-line">{batch.notes}</p>
      )}
      {isEditing ? (
        <BatchForm batch={batch} onDone={() => setIsEditing(false)} />
      ) : (
        <button
          type="button"
          className={textButton}
          onClick={() => setIsEditing(true)}
        >
          Change the batch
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
              </div>
              <div className="grid gap-4.5 xl:col-start-1 xl:row-start-1">
                <BatchOrders batch={batch} profit={profit} />
                {profit.itemsWithoutSheinOrder.length > 0 && (
                  <ItemsToBuy batchId={batch.id} profit={profit} />
                )}
                {profit.sheinOrders.map((sheinOrder, index) => (
                  <SheinOrderCard
                    key={sheinOrder.id}
                    batchId={batch.id}
                    sheinOrder={sheinOrder}
                    name={sheinOrder.reference ?? `SHEIN order ${index + 1}`}
                  />
                ))}
                <div>
                  <button
                    type="button"
                    className={lineButton}
                    disabled={adding.isPending}
                    onClick={() => adding.mutate()}
                  >
                    Add a SHEIN order
                  </button>
                  <Problem error={adding.error} />
                </div>
              </div>
            </div>
          )}
        </Loaded>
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
      notes: batch.notes ?? '',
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
        void handleSubmit(({ name, notes, ...rest }) =>
          saving.mutate({
            ...rest,
            name: name.trim(),
            notes: notes.trim() || null,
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
        Only an open batch takes new orders. This does not change the status of
        the orders in it.
      </p>
      <Field
        label="Notes, only for you"
        autoComplete="off"
        maxLength={1000}
        {...register('notes')}
      />
      <Problem error={saving.error} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <button
          type="submit"
          className={mainButton}
          disabled={saving.isPending}
        >
          Save batch
        </button>
        <button type="button" className={textButton} onClick={onDone}>
          Go back
        </button>
      </div>
    </form>
  );
}
