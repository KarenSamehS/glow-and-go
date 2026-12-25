import { Link } from 'react-router';
import { usePublicSettings } from '../api/settings.ts';
import logo from '../assets/logo.webp';
import { formatDay } from '../common/format.ts';
import { NumberDot } from '../layout/NumberDot.tsx';
import { mainButton, pinkButton } from '../layout/styles.ts';

const WIDE = 'px-[max(1rem,5vw)]';

export function HomePage() {
  const settings = usePublicSettings();
  const steps = [
    'Pick your SHEIN items',
    settings
      ? `Pay only ${settings.depositPercent}% deposit upfront`
      : 'Pay only a deposit upfront',
    'We order and handle delivery',
  ];

  return (
    <>
      <title>Glow &amp; Go</title>
      <section className="relative isolate overflow-clip">
        <div
          className={`mx-auto grid max-w-[1360px] items-center gap-6 pt-3 pb-10 sm:grid-cols-[1.1fr_1fr] sm:pb-14 ${WIDE}`}
        >
          <div>
            <h1 className="mb-7 origin-left -rotate-3 font-display text-[15vw] leading-none sm:text-[clamp(2.875rem,7.6vw,6.5rem)]">
              <span className="block">You choose...</span>
              <span className="block text-hotpink">We deliver.</span>
            </h1>
            <p className="mb-6 max-w-[31em] text-[19px]">
              Send us the SHEIN items you love. We order them from the UAE site
              and bring them to you in Alexandria and Cairo.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/order" className={mainButton}>
                Place order
              </Link>
              <Link to="/track" className={pinkButton}>
                Track order
              </Link>
            </div>
          </div>
          <img
            src={logo}
            alt=""
            width="840"
            height="840"
            className="mx-auto w-[78%] max-w-[560px] sm:w-full"
          />
        </div>
        <div className="absolute -bottom-[190px] -left-[190px] -z-10 size-[340px] rounded-[47%_53%_55%_45%/52%_46%_54%_48%] bg-mustard" />
      </section>

      <section
        aria-label="How it works"
        className={`bg-softpink py-11 ${WIDE}`}
      >
        <ol className="mx-auto grid max-w-[1240px] gap-6 sm:grid-cols-3">
          {steps.map((step, index) => (
            <li
              key={index}
              className="flex items-center gap-4 text-xl leading-snug font-semibold"
            >
              <NumberDot>{index + 1}</NumberDot>
              {step}
            </li>
          ))}
        </ol>
      </section>

      {settings && <NextBatch date={settings.nextBatchDate} />}
    </>
  );
}

function NextBatch({ date }: { date: string | null }) {
  return (
    <section className={`bg-burgundy py-10 text-cream ${WIDE}`}>
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-x-10 gap-y-4.5">
        {date ? (
          <p>
            We order from SHEIN for everyone together. We order next on
            <strong className="block font-display text-[clamp(1.75rem,4vw,2.5rem)] leading-tight font-normal">
              {formatDay(date)}
            </strong>
          </p>
        ) : (
          <p>
            We order from SHEIN for everyone together. The next date will be
            here soon.
          </p>
        )}
        <p>
          Once your order arrives in Egypt, you choose
          <br />
          delivery to your door or free pickup.
        </p>
      </div>
    </section>
  );
}
