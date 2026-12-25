import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import {
  card,
  cardTitle,
  lineButton,
  mainButton,
} from '../../layout/styles.ts';
import { batchList } from '../batches/batches-api.ts';
import { settings } from '../settings/settings-api.ts';
import { orderMessage, whatsappLink } from './messages.ts';
import type { AdminOrder } from './orders-api.ts';

/** The message for the order's status, ready to check and send. */
export function MessageCard({ order }: { order: AdminOrder }) {
  const { data: allSettings } = useQuery(settings());
  const { data: batches } = useQuery(batchList());
  const text = orderMessage(order, {
    trackUrl: `${window.location.origin}/track`,
    alexandriaFeeEgp: allSettings?.alexandriaFeeEgp ?? null,
    batchDate:
      batches?.find(({ id }) => id === order.batch?.id)?.orderDate ?? null,
  });
  return (
    <section
      aria-label="WhatsApp message"
      className={`${card} border-butter bg-butter`}
    >
      <h2 className={cardTitle}>Tell {order.contactName} on WhatsApp</h2>
      {/* The key replaces an edited text once the order moves on. */}
      <Message key={text} order={order} text={text} />
    </section>
  );
}

function Message({ order, text }: { order: AdminOrder; text: string }) {
  const id = useId();
  const [edited, setEdited] = useState(text);
  const [copied, setCopied] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(edited);
      setCopied('Copied');
    } catch {
      setCopied('Select the text to copy it');
    }
  };
  return (
    <>
      <div className="grid gap-1.5">
        <label htmlFor={id} className="text-[15px] font-semibold">
          Message
        </label>
        <textarea
          id={id}
          rows={7}
          className="field-sizing-content min-h-40 w-full resize-y rounded-xl border-[1.5px] border-edge bg-white px-3.5 py-2.5"
          value={edited}
          onChange={({ target }) => {
            setEdited(target.value);
            setCopied('');
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <a
          href={whatsappLink(order, edited)}
          target="_blank"
          rel="noopener noreferrer"
          className={mainButton}
        >
          Open WhatsApp
        </a>
        <button
          type="button"
          className={lineButton}
          onClick={() => void copy()}
        >
          Copy
        </button>
        <span role="status">{copied}</span>
      </div>
      <p className="text-sm">Nothing is sent until you press send there.</p>
    </>
  );
}
