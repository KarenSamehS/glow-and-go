import { formatTime } from '../../common/format.ts';
import { card, cardTitle } from '../../layout/styles.ts';
import { STATUS } from './order-words.ts';
import type { AdminOrder } from './orders-api.ts';

export function HistoryCard({ order }: { order: AdminOrder }) {
  return (
    <section aria-label="History" className={`${card} border-line bg-paper`}>
      <h2 className={cardTitle}>History</h2>
      <ol className="grid gap-3">
        {order.history.map((entry, index) => (
          <li key={index}>
            <strong>
              {entry.fromStatus === null
                ? 'Order received'
                : STATUS[entry.toStatus].label}
            </strong>
            <p className="text-sm text-quiet">{formatTime(entry.at)}</p>
            {entry.note && (
              <p className="text-sm wrap-anywhere">{entry.note}</p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
