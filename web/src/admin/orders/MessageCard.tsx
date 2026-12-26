import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  card,
  cardTitle,
  lineButton,
  mainButton,
} from '../../layout/styles.ts';
import { batchList } from '../batches/batches-api.ts';
import { TextArea } from '../parts/TextArea.tsx';
import { settings } from '../settings/settings-api.ts';
import { orderMessage, whatsappLink } from './messages.ts';
import type { AdminOrder } from './orders-api.ts';

/** The message for the order's status, ready to check and send. */
export function MessageCard({ order }: { order: AdminOrder }) {
  const { contactName, contactPhone } = order;
  return (
    <section
      aria-label="WhatsApp message"
      className={`${card} border-butter bg-butter`}
    >
      <h2 className={cardTitle}>Tell {contactName} on WhatsApp</h2>
      {contactPhone === null ? (
        <p>
          There is no mobile number, so {contactName} can't track this order
          either. Add it under Change details.
        </p>
      ) : (
        <SuggestedMessage order={order} phone={contactPhone} />
      )}
    </section>
  );
}

function SuggestedMessage({
  order,
  phone,
}: {
  order: AdminOrder;
  phone: string;
}) {
  const { data: allSettings } = useQuery(settings());
  const { data: batches } = useQuery(batchList());
  const text = orderMessage(order, {
    trackUrl: `${window.location.origin}/track`,
    alexandriaFeeEgp: allSettings?.alexandriaFeeEgp ?? null,
    batchDate:
      batches?.find(({ id }) => id === order.batch?.id)?.orderDate ?? null,
  });
  // The key replaces an edited text once the order moves on.
  return <Message key={text} phone={phone} text={text} />;
}

function Message({ phone, text }: { phone: string; text: string }) {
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
      <TextArea
        label="Message"
        rows={7}
        value={edited}
        onChange={({ target }) => {
          setEdited(target.value);
          setCopied('');
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <a
          href={whatsappLink(phone, edited)}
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
