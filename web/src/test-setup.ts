import '@testing-library/jest-dom/vitest';
import { configure, cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

window.scrollTo = () => {}; // jsdom has no scrolling.

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

// The first test of a file also loads the page it opens, which took longer than
// the usual second on a busy computer.
configure({ asyncUtilTimeout: 4_000 });
