import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { textButton } from '../../layout/styles.ts';
import { Loaded } from '../parts/Loaded.tsx';
import { screenshot } from './payments-api.ts';

/** The customer's screenshot. Pressing it shows it larger. */
export function Screenshot({ paymentId }: { paymentId: number }) {
  const link = useQuery(screenshot(paymentId));
  const [isLarge, setIsLarge] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return (
    <Loaded query={link}>
      {({ url }) =>
        url === failedUrl ? (
          <div>
            <p>The screenshot did not load.</p>
            <button
              type="button"
              className={textButton}
              onClick={() => {
                setFailedUrl(null);
                void link.refetch();
              }}
            >
              Try again
            </button>
          </div>
        ) : (
          <button
            type="button"
            aria-label={
              isLarge ? 'Show the screenshot smaller' : 'Show it larger'
            }
            className="w-full self-start"
            onClick={() => setIsLarge(!isLarge)}
          >
            <img
              src={url}
              alt="Payment screenshot"
              className={`mx-auto w-full rounded-xl border-[1.5px] border-line bg-white object-contain ${isLarge ? '' : 'max-h-72'}`}
              onError={() => setFailedUrl(url)}
            />
          </button>
        )
      }
    </Loaded>
  );
}
