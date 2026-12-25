import { formatEgp } from '../../common/format.ts';
import { card, cardTitle } from '../../layout/styles.ts';
import { AmountRow } from '../../track/AmountRow.tsx';
import type { BatchProfit } from './batches-api.ts';

/** What the batch earned. The API works out every amount. */
export function ProfitCard({ profit }: { profit: BatchProfit }) {
  const earned = Number(profit.profitEgp);
  const isLoss = earned < 0;
  const missing = missingCosts(profit.missing);
  return (
    <section aria-label="Profit" className={`${card} border-burgundy bg-blush`}>
      <h2 className={cardTitle}>What you earned</h2>
      <dl>
        <AmountRow
          label="Prices you told customers"
          amount={formatEgp(profit.toldEgp)}
        />
        <AmountRow
          label="Paid to SHEIN"
          amount={`− ${formatEgp(profit.paidEgp)}`}
        />
        <AmountRow
          label="Weight charges"
          amount={`− ${formatEgp(profit.weightEgp)}`}
        />
        <AmountRow
          label={`${isLoss ? 'Loss' : 'Profit'}${profit.isFinal ? '' : ' so far'}`}
          amount={formatEgp(Math.abs(earned))}
          isTotal
        />
      </dl>
      {missing.length > 0 && (
        <div>
          <p className="font-semibold">This will change, because:</p>
          <ul className="list-disc pl-5">
            {missing.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-sm">Delivery fees are not counted.</p>
    </section>
  );
}

function missingCosts(missing: BatchProfit['missing']): string[] {
  const { itemsWithoutSheinOrder, paidPrices, rates } = missing;
  const reasons = [];
  if (itemsWithoutSheinOrder > 0) {
    reasons.push(
      itemsWithoutSheinOrder === 1
        ? '1 item is not in a SHEIN order yet'
        : `${itemsWithoutSheinOrder} items are not in a SHEIN order yet`,
    );
  }
  if (paidPrices > 0) {
    reasons.push(
      paidPrices === 1
        ? '1 item has no AED price'
        : `${paidPrices} items have no AED price`,
    );
  }
  if (rates > 0) {
    reasons.push(
      rates === 1
        ? '1 SHEIN order has no rate'
        : `${rates} SHEIN orders have no rate`,
    );
  }
  return reasons;
}
