import { useState } from 'react';
import { lineButton } from '../layout/styles.ts';

export function InstapayAddress({ address }: { address: string | null }) {
  const [message, setMessage] = useState('');
  if (address === null) {
    return <p>1. Message us for our InstaPay address, then send it there</p>;
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setMessage('Copied');
    } catch {
      setMessage('Press and hold the address to copy it');
    }
  };
  return (
    <div className="grid gap-1.5">
      <p>1. Send it in your InstaPay app to</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <strong className="text-xl wrap-anywhere select-all">{address}</strong>
        <button
          type="button"
          className={lineButton}
          onClick={() => void copy()}
        >
          Copy
        </button>
        <span role="status">{message}</span>
      </div>
    </div>
  );
}
