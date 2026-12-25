import { Link, Navigate, useLocation } from 'react-router';
import type { OrderLogin } from '../api/orders.ts';
import { usePublicSettings } from '../api/settings.ts';
import { NumberDot } from '../layout/NumberDot.tsx';
import { card, mainButton, page, pageTitle } from '../layout/styles.ts';

export function PlacedPage() {
  // Kept by the browser with this page, so a reload still shows the number.
  const state = useLocation().state as OrderLogin | null;
  const settings = usePublicSettings();
  if (!state?.orderNumber) return <Navigate to="/order" replace />;

  const steps = [
    'We check your items and confirm the full price.',
    settings
      ? `You pay the ${settings.depositPercent}% deposit by InstaPay within ${settings.quoteHours} hours.`
      : 'You pay the deposit by InstaPay.',
    'We order from SHEIN. When your order arrives, you choose delivery or pickup and pay the rest.',
  ];

  return (
    <div className={page}>
      <title>We got your order | Glow &amp; Go</title>
      <h1 className={pageTitle}>We got your order!</h1>
      <div className="mt-6 grid items-start gap-7 min-[860px]:grid-cols-[1.7fr_1fr]">
        <section className={`${card} border-line bg-paper`}>
          <div>
            <p>Your order number is</p>
            <p className="text-[34px] leading-tight font-bold select-all">
              {state.orderNumber}
            </p>
          </div>
          <p>
            Take a screenshot to keep it. You need it with your mobile number to
            follow the order and pay.
          </p>
          <div>
            <Link to="/track/order" state={state} className={mainButton}>
              See my order
            </Link>
          </div>
        </section>
        <section className={`${card} border-butter bg-butter`}>
          <h2 className="text-[21px] font-bold">What happens next</h2>
          <ol className="grid gap-4">
            {steps.map((step, index) => (
              <li key={index} className="flex items-center gap-3.5">
                <NumberDot>{index + 1}</NumberDot>
                {step}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
