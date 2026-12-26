import { useState } from 'react';
import { paysNoDeposit } from '../../api/orders.ts';
import { formatEgp } from '../../common/format.ts';
import { toTyped } from '../../common/read-number.ts';
import {
  card,
  cardTitle,
  lineButton,
  textButton,
} from '../../layout/styles.ts';
import { AmountRow } from '../../track/AmountRow.tsx';
import { Problem } from '../parts/Problem.tsx';
import { SelectField } from '../parts/SelectField.tsx';
import { useChange } from '../queries.ts';
import { ItemName } from './ItemName.tsx';
import { itemDetails, REASON } from './order-words.ts';
import {
  type AdminOrder,
  type OrderItem,
  type RemovedReason,
  removeItem,
} from './orders-api.ts';

export function ItemsCard({ order }: { order: AdminOrder }) {
  const hasPrice = order.price !== null && !order.quoteExpired;
  return (
    <section aria-label="Items" className={`${card} border-line bg-paper`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 className={cardTitle}>Items</h2>
        {order.cartUrl && (
          <a
            href={order.cartUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline underline-offset-[3px]"
          >
            Open the customer's cart
          </a>
        )}
      </div>
      {order.items.length === 0 ? (
        <p>Nothing is entered from the cart yet.</p>
      ) : (
        <ul>
          {order.items.map((item, index) => (
            <ItemRow
              key={item.id}
              order={order}
              item={item}
              number={index + 1}
              hasPrice={hasPrice}
            />
          ))}
        </ul>
      )}
      {hasPrice && <Amounts order={order} />}
    </section>
  );
}

function ItemRow({
  order,
  item,
  number,
  hasPrice,
}: {
  order: AdminOrder;
  item: OrderItem;
  number: number;
  hasPrice: boolean;
}) {
  const reason = item.removedReason && REASON[item.removedReason];
  const isGone = item.removedQuantity === item.quantity;
  return (
    <li className="grid gap-2 border-t-[1.5px] border-line py-3 first:border-t-0 first:pt-0">
      <div className="flex justify-between gap-4">
        <div className="min-w-0">
          <ItemName item={item} cartUrl={order.cartUrl} number={number} />
          <p className="text-sm wrap-anywhere">
            {itemDetails(item)}
            {item.isHeavy && ', heavy'}
          </p>
          {reason && (
            <p className="text-sm font-semibold">
              {isGone
                ? reason
                : `${item.removedQuantity} of ${item.quantity} off: ${reason.toLowerCase()}`}
            </p>
          )}
        </div>
        <p className="flex-none text-right font-semibold tabular-nums">
          {hasPrice && item.lineTotalEgp !== null
            ? formatEgp(item.lineTotalEgp)
            : item.discountedPriceAed === null
              ? 'No price yet'
              : `${toTyped(item.discountedPriceAed)} AED each`}
        </p>
      </div>
      {!isGone && <TakeOff order={order} item={item} number={number} />}
    </li>
  );
}

/** The reasons the API accepts for an order with this status. */
function possibleReasons({ status }: AdminOrder): RemovedReason[] {
  switch (status) {
    case 'cancelled':
      return [];
    case 'delivered':
      return ['wrong', 'damaged'];
    case 'arrived':
    case 'out_for_delivery':
    case 'ready_for_pickup':
      return ['out_of_stock', 'wrong', 'damaged'];
    default:
      return ['out_of_stock'];
  }
}

function TakeOff({
  order,
  item,
  number,
}: {
  order: AdminOrder;
  item: OrderItem;
  number: number;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const removing = useChange(
    (removal: Parameters<typeof removeItem>[2]) =>
      removeItem(order.id, item.id, removal),
    () => setIsOpen(false),
  );
  const reasons = possibleReasons(order);
  // The API refuses it while a payment waits, because the amount would change.
  if (reasons.length === 0 || order.paymentInReview) return null;
  if (!isOpen) {
    return (
      <div>
        <button
          type="button"
          className={textButton}
          aria-label={`Take item ${number} off`}
          onClick={() => setIsOpen(true)}
        >
          {reasons.includes('damaged') ? 'Wrong or damaged' : 'Out of stock'}
        </button>
      </div>
    );
  }
  const left = item.quantity - item.removedQuantity;
  return (
    <form
      className="grid gap-3 rounded-[14px] bg-blush p-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (removing.isPending) return;
        const typed = new FormData(event.currentTarget);
        removing.mutate({
          reason: typed.get('reason') as RemovedReason,
          removedQuantity:
            item.removedQuantity + Number(typed.get('pieces') ?? 1),
        });
      }}
    >
      <p>
        This cannot be undone. The price of what you take off comes off the
        order.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Reason"
          name="reason"
          options={reasons.map((value) => ({ value, label: REASON[value] }))}
        />
        {left > 1 && (
          <SelectField
            label="Pieces"
            name="pieces"
            options={Array.from({ length: left }, (_, index) => ({
              value: String(index + 1),
              label: String(index + 1),
            }))}
          />
        )}
      </div>
      <Problem error={removing.error} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <button
          type="submit"
          className={lineButton}
          disabled={removing.isPending}
        >
          Take off
        </button>
        <button
          type="button"
          className={textButton}
          onClick={() => setIsOpen(false)}
        >
          Go back
        </button>
      </div>
    </form>
  );
}

function Amounts({ order }: { order: AdminOrder }) {
  const { price, balanceEgp } = order;
  if (!price || balanceEgp === null) return null;
  const balance = Number(balanceEgp);
  return (
    <dl className="border-t-[1.5px] border-line pt-2">
      {/* Nothing is charged for a cancelled order. */}
      {order.status !== 'cancelled' && (
        <>
          <AmountRow label="Items" amount={formatEgp(price.itemsTotalEgp)} />
          <AmountRow
            label={
              order.deliveryMethod === null
                ? 'Delivery or pickup'
                : order.deliveryMethod === 'pickup'
                  ? 'Pickup'
                  : 'Delivery'
            }
            amount={
              price.deliveryFeeEgp === null
                ? 'Not chosen yet'
                : Number(price.deliveryFeeEgp) === 0
                  ? 'Free'
                  : formatEgp(price.deliveryFeeEgp)
            }
          />
          <AmountRow label="Total" amount={formatEgp(price.totalEgp)} />
          <AmountRow
            label="Deposit"
            amount={
              paysNoDeposit(order) ? 'Not needed' : formatEgp(price.depositEgp)
            }
          />
        </>
      )}
      <AmountRow label="Paid" amount={formatEgp(order.paidEgp)} />
      {Number(order.refundedEgp) > 0 && (
        <AmountRow label="Sent back" amount={formatEgp(order.refundedEgp)} />
      )}
      <AmountRow
        label={balance < 0 ? 'You owe the customer' : 'Still owed to you'}
        amount={formatEgp(Math.abs(balance))}
        isTotal
      />
    </dl>
  );
}
