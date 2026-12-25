import { useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';

const navLink =
  'inline-block py-2.5 font-semibold decoration-hotpink decoration-3 underline-offset-[6px] hover:underline aria-[current=page]:underline';

/** The header around every customer page. */
export function SiteLayout() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const shownPath = useRef(pathname);

  // A new page starts at its top, for eyes and for screen readers.
  useEffect(() => {
    if (shownPath.current === pathname) return;
    shownPath.current = pathname;
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-x-6 px-[max(1rem,5vw)] py-4">
        <Link to="/" className="font-display text-[26px] leading-none">
          glow &amp; go
        </Link>
        <nav aria-label="Site" className="flex gap-x-6">
          <NavLink to="/order" end className={navLink}>
            Place order
          </NavLink>
          <NavLink to="/track" className={navLink}>
            Track order
          </NavLink>
        </nav>
      </header>
      <main ref={main} tabIndex={-1} className="outline-none">
        <Outlet />
      </main>
    </>
  );
}
