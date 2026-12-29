import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, Outlet } from 'react-router';
import { usePageStart } from '../layout/use-page-start.ts';
import { NewVersion } from './NewVersion.tsx';
import { orderNeeds } from './orders/orders-api.ts';
import { Problem } from './parts/Problem.tsx';
import { useChange } from './queries.ts';
import { logOut } from './session.ts';

const PAGES = [
  { to: '/admin', label: 'Customer orders', need: 'price' },
  { to: '/admin/payments', label: 'Payments', need: 'payment_check' },
  { to: '/admin/batches', label: 'Orders', need: 'batch' },
  { to: '/admin/settings', label: 'Settings', need: null },
  { to: '/admin/help', label: 'Help', need: null },
] as const;

const link =
  'flex min-h-11.5 flex-none items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[15px] font-semibold whitespace-nowrap hover:bg-blush aria-[current=page]:bg-burgundy aria-[current=page]:text-cream lg:px-3.5 lg:text-base';

/** The menu around every page of the dashboard. */
export function DashboardLayout() {
  const main = usePageStart();
  const queryClient = useQueryClient();
  const { data: needs } = useQuery(orderNeeds());
  // What was read is forgotten, so the next person here cannot see it.
  const leaving = useChange(logOut, () =>
    queryClient.removeQueries({ queryKey: ['admin'] }),
  );

  return (
    <div className="grid min-h-screen grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] lg:grid-cols-[232px_minmax(0,1fr)] lg:grid-rows-none">
      <header className="bg-softpink p-2 lg:px-3.5 lg:py-6">
        <div className="lg:sticky lg:top-6">
          <Link
            to="/"
            className="hidden px-3 pb-5 font-display text-[26px] leading-none lg:block"
          >
            glow &amp; go
          </Link>
          <nav
            aria-label="Dashboard"
            className="flex flex-wrap gap-1 p-1 lg:grid"
          >
            {PAGES.map(({ to, label, need }) => {
              const count = need ? needs?.[need] : 0;
              return (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/admin'}
                  className={link}
                >
                  {label}
                  {!!count && (
                    <span
                      aria-label={`${count} waiting`}
                      className="min-w-6 rounded-full bg-mustard px-2 text-center text-sm text-burgundy"
                    >
                      {count}
                    </span>
                  )}
                </NavLink>
              );
            })}
            <button
              type="button"
              className={link}
              disabled={leaving.isPending}
              onClick={() => leaving.mutate()}
            >
              Log out
            </button>
          </nav>
          <Problem error={leaving.error} />
        </div>
      </header>
      <main
        ref={main}
        tabIndex={-1}
        className="w-full max-w-[1240px] min-w-0 px-[max(1rem,3vw)] pt-7 pb-18 outline-none"
      >
        <Outlet />
      </main>
      <NewVersion />
    </div>
  );
}
