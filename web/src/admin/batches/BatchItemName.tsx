import { Link } from 'react-router';
import { ItemName } from '../orders/ItemName.tsx';
import { itemDetails, REASON } from '../orders/order-words.ts';
import { piecesLeft } from './batch-words.ts';
import type { BatchItem } from './batches-api.ts';

/** An item with its link, what to pick on SHEIN, and whose it is. */
export function BatchItemName({
  item,
  number,
}: {
  item: BatchItem;
  number: number;
}) {
  const isGone = item.removedQuantity === item.quantity;
  return (
    <div className="min-w-0 wrap-anywhere">
      <ItemName item={item} cartUrl={item.cartUrl} number={number} />
      <p className="text-sm">{itemDetails(isGone ? item : piecesLeft(item))}</p>
      {item.removedReason && (
        <p className="text-sm font-semibold">
          {`${item.removedQuantity} of ${item.quantity} off: ${REASON[item.removedReason].toLowerCase()}`}
        </p>
      )}
      <Link
        to={`/admin/orders/${item.orderId}`}
        className="text-sm text-quiet underline underline-offset-[3px]"
      >
        {item.orderNumber}
      </Link>
    </div>
  );
}
