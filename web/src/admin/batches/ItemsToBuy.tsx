import { useState } from 'react';
import { formatEgp } from '../../common/format.ts';
import { card, cardTitle, mainButton } from '../../layout/styles.ts';
import { Problem } from '../parts/Problem.tsx';
import { SelectField } from '../parts/SelectField.tsx';
import { useChange } from '../queries.ts';
import { BatchItemName } from './BatchItemName.tsx';
import {
  type BatchProfit,
  createSheinOrder,
  saveSheinItems,
} from './batches-api.ts';

const NEW = 'new';

/** The shopping list: what is paid for but not in a SHEIN order yet. */
export function ItemsToBuy({
  batchId,
  profit,
}: {
  batchId: number;
  profit: BatchProfit;
}) {
  const items = profit.itemsWithoutSheinOrder;
  const [ticked, setTicked] = useState<number[]>([]);
  // One that has gone from the list meanwhile must not be sent.
  const chosen = items.filter(({ id }) => ticked.includes(id));
  const latest = profit.sheinOrders.at(-1);
  const [target, setTarget] = useState(latest ? String(latest.id) : NEW);

  const putting = useChange(
    async () => {
      let sheinOrderId = Number(target);
      if (target === NEW) {
        const { sheinOrders } = await createSheinOrder(batchId);
        sheinOrderId = sheinOrders.at(-1)!.id;
        // If the next step fails, trying again uses this one.
        setTarget(String(sheinOrderId));
      }
      await saveSheinItems(
        batchId,
        sheinOrderId,
        chosen.map(({ id }) => ({ id })),
      );
    },
    () => setTicked([]),
  );

  return (
    <section
      aria-label="Still to buy"
      className={`${card} border-butter bg-butter`}
    >
      <div>
        <h2 className={cardTitle}>Still to buy</h2>
        <p>Tick what you bought together, then put it in a SHEIN order.</p>
      </div>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (chosen.length > 0 && !putting.isPending) putting.mutate();
        }}
      >
        <ul className="grid gap-2.5">
          {items.map((item, index) => (
            <li
              key={item.id}
              className="flex items-start gap-3.5 rounded-[14px] bg-paper p-3.5"
            >
              <input
                type="checkbox"
                aria-label={`Bought ${item.description ?? `item ${index + 1}`}, ${item.orderNumber}`}
                className="mt-0.5 size-6 flex-none accent-burgundy"
                checked={ticked.includes(item.id)}
                onChange={({ target }) =>
                  setTicked(
                    target.checked
                      ? [...ticked, item.id]
                      : ticked.filter((id) => id !== item.id),
                  )
                }
              />
              <div className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-4">
                <BatchItemName item={item} number={index + 1} />
                <span className="text-sm">Told {formatEgp(item.toldEgp)}</span>
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-52 flex-1">
            <SelectField
              label="SHEIN order"
              value={target}
              onChange={({ target }) => setTarget(target.value)}
              options={[
                ...profit.sheinOrders.map(({ id, reference }, index) => ({
                  value: String(id),
                  label: reference ?? `SHEIN order ${index + 1}`,
                })),
                { value: NEW, label: 'A new SHEIN order' },
              ]}
            />
          </div>
          <button
            type="submit"
            className={mainButton}
            disabled={chosen.length === 0 || putting.isPending}
          >
            {chosen.length > 1 ? `Put ${chosen.length} items in` : 'Put it in'}
          </button>
        </div>
        <Problem error={putting.error} />
      </form>
    </section>
  );
}
