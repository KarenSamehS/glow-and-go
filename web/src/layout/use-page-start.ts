import { type RefObject, useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

/** A new page starts at its top, for eyes and for screen readers. */
export function usePageStart(): RefObject<HTMLElement | null> {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const shownPath = useRef(pathname);

  useEffect(() => {
    if (shownPath.current === pathname) return;
    shownPath.current = pathname;
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [pathname]);
  return main;
}
