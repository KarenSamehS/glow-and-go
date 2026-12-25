import { Route, Routes } from 'react-router';
import { HomePage } from './home/HomePage.tsx';
import { NotFoundPage } from './home/NotFoundPage.tsx';
import { SiteLayout } from './layout/SiteLayout.tsx';
import { OrderPage } from './order/OrderPage.tsx';
import { PlacedPage } from './order/PlacedPage.tsx';

export function App() {
  return (
    <Routes>
      <Route element={<SiteLayout />}>
        <Route index element={<HomePage />} />
        <Route path="order" element={<OrderPage />} />
        <Route path="order/placed" element={<PlacedPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
