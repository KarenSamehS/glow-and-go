import type { TrackedItem, TrackedOrder } from '../api/orders.ts';
import { formatEgp } from '../common/format.ts';
import { card, cardTitle } from '../layout/styles.ts';
import { AmountRow } from './AmountRow.tsx';

export function ItemsCard({ order }: { order: TrackedOrder }) {
  // A price that ran out must not look like one that still counts.
  const hasPrice = order.price !== null && !order.quoteExpired;
  return (
    <section className={`${card} border-line bg-paper`}>
      <h2 className={cardTitle}>Your items</h2>
      {order.items.length === 0 && (
        <p>
          We got your SHEIN cart. Its items will be listed here once we have
          checked them.
        </p>
      )}
      <ul className="grid empty:hidden">
        {order.items.map((item, index) => (
          <ItemRow
            key={index}
            item={item}
            name={item.description ?? `Item ${index + 1}`}
            hasPrice={hasPrice}
          />
        ))}
      </ul>
      {hasPrice && <Amounts order={order} />}
    </section>
  );
}

const REASON = {
  out_of_stock: 'Out of stock',
  wrong: 'Wrong item',
  damaged: 'Damaged',
};

function ItemRow({
  item,
  name,
  hasPrice,
}: {
  item: TrackedItem;
  name: string;
  hasPrice: boolean;
}) {
  const details = [
    item.size,
    item.color,
    item.quantity === 1 ? '1 piece' : `${item.quantity} pieces`,
    item.quantity > 1 &&
      hasPrice &&
      item.priceEachEgp &&
      `${formatEgp(item.priceEachEgp)} each`,
  ].filter(Boolean);
  const isGone = item.removedQuantity === item.quantity;
  const reason = item.removedReason && REASON[item.removedReason];

  return (
    <li className="flex justify-between gap-4 border-b border-line py-3 first:pt-0">
      <div className="min-w-0 wrap-anywhere">
        {item.sheinUrl ? (
          <a
            href={item.sheinUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold underline underline-offset-[3px]"
          >
            {name} on SHEIN
          </a>
        ) : (
          <strong>{name}</strong>
        )}
        <p className="text-sm wrap-anywhere">{details.join(', ')}</p>
        {reason && !isGone && (
          <p className="text-sm font-semibold">
            {`${item.removedQuantity} of ${item.quantity} ${reason.toLowerCase()}`}
          </p>
        )}
      </div>
      <p className="text-right font-semibold">
        {isGone && reason
          ? reason
          : hasPrice && item.lineTotalEgp
            ? formatEgp(item.lineTotalEgp)
            : 'Waiting for price'}
      </p>
    </li>
  );
}

function Amounts({ order }: { order: TrackedOrder }) {
  const { price, balanceEgp } = order;
  if (!price || balanceEgp === null) return null;
  const balance = Number(balanceEgp);
  const isPickup = order.deliveryMethod === 'pickup';

  return (
    <dl>
      {/* Nothing is charged for a cancelled order. */}
      {order.status !== 'cancelled' && (
        <>
          <AmountRow label="Items" amount={formatEgp(price.itemsTotalEgp)} />
          <AmountRow
            label={
              order.deliveryMethod === null
                ? 'Delivery or pickup'
                : isPickup
                  ? 'Pickup'
                  : 'Delivery'
            }
            amount={
              price.deliveryFeeEgp === null
                ? 'Not included yet'
                : Number(price.deliveryFeeEgp) === 0
                  ? 'Free'
                  : formatEgp(price.deliveryFeeEgp)
            }
          />
          <AmountRow label="Total" amount={formatEgp(price.totalEgp)} />
        </>
      )}
      <AmountRow label="Paid" amount={formatEgp(order.paidEgp)} />
      {Number(order.refundedEgp) > 0 && (
        <AmountRow label="Sent back" amount={formatEgp(order.refundedEgp)} />
      )}
      <AmountRow
        label={balance < 0 ? 'To be sent back' : 'Still to pay'}
        amount={formatEgp(Math.abs(balance))}
        isTotal
      />
    </dl>
  );
}
