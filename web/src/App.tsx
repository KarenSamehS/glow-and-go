import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { HomePage } from './home/HomePage.tsx';
import { NotFoundPage } from './home/NotFoundPage.tsx';
import { SiteLayout } from './layout/SiteLayout.tsx';
import { OrderPage } from './order/OrderPage.tsx';
import { PlacedPage } from './order/PlacedPage.tsx';
import { MyOrderPage } from './track/MyOrderPage.tsx';
import { TrackPage } from './track/TrackPage.tsx';

// Only the owner opens it, so customers do not download it.
const Dashboard = lazy(() => import('./admin/Dashboard.tsx'));

export function App() {
  return (
    <Routes>
      <Route
        path="admin/*"
        element={
          <Suspense>
            <Dashboard />
          </Suspense>
        }
      />
      <Route element={<SiteLayout />}>
        <Route index element={<HomePage />} />
        <Route path="order" element={<OrderPage />} />
        <Route path="order/placed" element={<PlacedPage />} />
        <Route path="track" element={<TrackPage />} />
        <Route path="track/order" element={<MyOrderPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
