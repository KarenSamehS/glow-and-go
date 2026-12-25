import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import Dashboard from '../admin/Dashboard.tsx';
import { answerInstead } from '../api/client.ts';
import { demoApi } from './demo-api.ts';

// This happens before anything is shown, and only loading another page undoes
// it. So nothing here can reach the real API, even for someone logged in to it.
answerInstead(demoApi);

/** The owner's dashboard with made-up orders, for anyone to look around in. */
export default function Demo() {
  return (
    <BrowserRouter basename="/demo">
      <p className="bg-burgundy px-4 py-2.5 text-center text-[15px] font-semibold text-cream">
        This is a demo. Every customer, order and amount is made up, and nothing
        you do is saved.
      </p>
      <Routes>
        <Route path="admin/*" element={<Dashboard />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
