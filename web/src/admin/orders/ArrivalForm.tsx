import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { formatEgp } from '../../common/format.ts';
import { readNumber } from '../../common/read-number.ts';
import { ChoiceField } from '../../layout/ChoiceField.tsx';
import { Field } from '../../layout/Field.tsx';
import { mainButton } from '../../layout/styles.ts';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { settings } from '../settings/settings-api.ts';
import { type AdminOrder, changeOrder, changeStatus } from './orders-api.ts';

const MAX_FEE_EGP = 999999;

/**
 * Marks an order arrived. In Cairo the delivery fee depends on the weight, and
 * the customer can choose delivery only once it is set, so it is asked for
 * here. The same form sets a fee that is still missing after that.
 */
export function ArrivalForm({ order }: { order: AdminOrder }) {
  const [weight, setWeight] = useState('');
  const [typedFee, setTypedFee] = useState('');
  const needsFee = order.city === 'cairo' && order.courierFeeEgp === null;
  const { data } = useQuery({ ...settings(), enabled: needsFee });

  const fee =
    weight === 'up to 2'
      ? data?.cairoUpTo2KgFeeEgp
      : weight === 'up to 5'
        ? data?.cairoUpTo5KgFeeEgp
        : readNumber(typedFee, { max: MAX_FEE_EGP, allowZero: true });
  const isReady = !needsFee || (weight !== '' && !!fee);

  const saving = useChange(async () => {
    // The fee first: if the second step fails, doing both again is harmless.
    if (needsFee && fee) await changeOrder(order.id, { courierFeeEgp: fee });
    if (order.status === 'ordered') await changeStatus(order.id, 'arrived');
  });

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (isReady && !saving.isPending) saving.mutate();
      }}
    >
      {needsFee && data && (
        <ChoiceField
          label="How heavy is it? The customer sees the fee."
          name="weight"
          onChange={({ target }) => setWeight(target.value)}
          options={[
            {
              value: 'up to 2',
              label: 'Up to 2 kg',
              note: formatEgp(data.cairoUpTo2KgFeeEgp),
            },
            {
              value: 'up to 5',
              label: '2 to 5 kg',
              note: formatEgp(data.cairoUpTo5KgFeeEgp),
            },
            { value: 'above', label: 'Above 5 kg', note: 'You type the fee' },
          ]}
        />
      )}
      {needsFee && weight === 'above' && (
        <Field
          label="Delivery fee in EGP"
          inputMode="numeric"
          autoComplete="off"
          value={typedFee}
          onChange={({ target }) => setTypedFee(target.value)}
        />
      )}
      <div>
        <button
          type="submit"
          className={mainButton}
          disabled={!isReady || saving.isPending}
        >
          {order.status === 'ordered' ? 'Mark arrived' : 'Set the fee'}
        </button>
      </div>
      <Problem error={saving.error} />
    </form>
  );
}
