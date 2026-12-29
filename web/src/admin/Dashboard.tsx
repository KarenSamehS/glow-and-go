import { useQuery } from '@tanstack/react-query';
import { Route, Routes } from 'react-router';
import { mainButton, page, pageTitle } from '../layout/styles.ts';
import { BatchesPage } from './batches/BatchesPage.tsx';
import { BatchPage } from './batches/BatchPage.tsx';
import { DashboardLayout } from './DashboardLayout.tsx';
import { HelpPage } from './help/HelpPage.tsx';
import { LoginPage } from './LoginPage.tsx';
import { AddOrderPage } from './orders/AddOrderPage.tsx';
import { OrderPage } from './orders/OrderPage.tsx';
import { OrdersPage } from './orders/OrdersPage.tsx';
import { NoSuchPage } from './parts/NoSuchPage.tsx';
import { PaymentsPage } from './payments/PaymentsPage.tsx';
import { renewLogin, useLoginState } from './session.ts';
import { SettingsPage } from './settings/SettingsPage.tsx';

/** Everything under /admin. Nothing in it loads without a login. */
export default function Dashboard() {
  const login = useLoginState();
  if (login === 'unknown') return <CheckLogin />;
  if (login === 'out') return <LoginPage />;
  return (
    <Routes>
      <Route element={<DashboardLayout />}>
        <Route index element={<OrdersPage />} />
        <Route path="orders/new" element={<AddOrderPage />} />
        <Route path="orders/:id" element={<OrderPage />} />
        <Route path="payments" element={<PaymentsPage />} />
        <Route path="batches" element={<BatchesPage />} />
        <Route path="batches/:id" element={<BatchPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="*" element={<NoSuchPage />} />
      </Route>
    </Routes>
  );
}

/** Sees whether the login from an earlier visit still counts. */
function CheckLogin() {
  const { error, refetch, isFetching } = useQuery({
    queryKey: ['admin-login'],
    queryFn: async () => {
      await renewLogin();
      return true;
    },
    gcTime: 0,
  });
  return (
    <main className={page}>
      <title>Dashboard | Glow &amp; Go</title>
      {error && !isFetching ? (
        <>
          <h1 className={pageTitle}>The dashboard could not open</h1>
          <p className="my-4">Check your internet, then try again.</p>
          <button
            type="button"
            className={mainButton}
            onClick={() => void refetch()}
          >
            Try again
          </button>
        </>
      ) : (
        <p role="status">Opening your dashboard...</p>
      )}
    </main>
  );
}
