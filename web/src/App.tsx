import { useEffect, useState } from 'react';

const messages = {
  checking: 'Checking the API...',
  connected: 'The API is connected.',
  unreachable: 'The API cannot be reached.',
};

/** Placeholder page that shows the site and the API are talking. */
export function App() {
  const [api, setApi] = useState<keyof typeof messages>('checking');

  useEffect(() => {
    const controller = new AbortController();

    fetch('/api/v1/health', { signal: controller.signal })
      .then((response) => setApi(response.ok ? 'connected' : 'unreachable'))
      .catch(() => {
        if (!controller.signal.aborted) setApi('unreachable');
      });

    return () => controller.abort();
  }, []);

  return (
    <main>
      <h1>Glow &amp; Go</h1>
      <p role="status">{messages[api]}</p>
    </main>
  );
}
