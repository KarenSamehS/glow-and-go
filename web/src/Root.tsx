import { lazy, Suspense } from 'react';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';

const Demo = lazy(() => import('./demo/Demo.tsx'));

/**
 * The app, or the demo at /demo. They are side by side, so going from one to
 * the other loads a new page: made-up answers and real ones never meet.
 */
export function Root() {
  return /^\/demo(\/|$)/.test(window.location.pathname) ? (
    <Suspense>
      <Demo />
    </Suspense>
  ) : (
    <BrowserRouter>
      <App />
    </BrowserRouter>
  );
}
