import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { formatTime } from '../../common/format.ts';
import { readNumber } from '../../common/read-number.ts';
import { Field } from '../../layout/Field.tsx';
import { card, cardTitle, mainButton, pageTitle } from '../../layout/styles.ts';
import { Loaded } from '../parts/Loaded.tsx';
import { Problem } from '../parts/Problem.tsx';
import { SAVED } from '../parts/saved-form.ts';
import { useChange } from '../queries.ts';
import {
  addExchangeRate,
  type ExchangeRate,
  exchangeRates,
  saveSettings,
  type Settings,
  settings,
} from './settings-api.ts';

export function SettingsPage() {
  const saved = useQuery(settings());
  const rates = useQuery(exchangeRates());
  return (
    <>
      <title>Settings | Glow &amp; Go</title>
      <h1 className={pageTitle}>Settings</h1>
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
        <Loaded query={saved}>
          {(saved) => <SettingsForm saved={saved} />}
        </Loaded>
        <Loaded query={rates}>{(rates) => <RateCard rates={rates} />}</Loaded>
      </div>
    </>
  );
}

// The API has the same limits.
const FEE = { max: 9999, allowZero: true };
const NUMBERS = {
  alexandriaFeeEgp: FEE,
  cairoUpTo2KgFeeEgp: FEE,
  cairoUpTo5KgFeeEgp: FEE,
  depositPercent: { max: 100 },
  discountLimitPercent: { max: 100, decimals: 2, allowZero: true },
  quoteHours: { max: 168 },
};
type NumberName = keyof typeof NUMBERS;
type SettingsValues = Record<NumberName | 'instapayAddress', string>;

function SettingsForm({ saved }: { saved: Settings }) {
  const { register, handleSubmit, reset, formState } = useForm<SettingsValues>({
    values: {
      ...saved,
      quoteHours: String(saved.quoteHours),
      instapayAddress: saved.instapayAddress ?? '',
    },
    resetOptions: { keepDirtyValues: true },
  });
  const { errors, isDirty } = formState;
  const saving = useChange(async (typed: SettingsValues) => {
    const read = (name: NumberName) => readNumber(typed[name], NUMBERS[name])!;
    await saveSettings({
      depositPercent: read('depositPercent'),
      discountLimitPercent: read('discountLimitPercent'),
      quoteHours: Number(read('quoteHours')),
      alexandriaFeeEgp: read('alexandriaFeeEgp'),
      cairoUpTo2KgFeeEgp: read('cairoUpTo2KgFeeEgp'),
      cairoUpTo5KgFeeEgp: read('cairoUpTo5KgFeeEgp'),
      instapayAddress: typed.instapayAddress.trim() || null,
    });
    reset(typed, SAVED);
  });

  const number = (name: NumberName, label: string) => (
    <Field
      label={label}
      inputMode="decimal"
      autoComplete="off"
      error={errors[name]?.message}
      {...register(name, {
        validate: (typed) =>
          readNumber(typed, NUMBERS[name]) !== null ||
          `Type a number up to ${NUMBERS[name].max}`,
      })}
    />
  );

  return (
    <section
      aria-label="Fees and rules"
      className={`${card} border-line bg-paper`}
    >
      <div>
        <h2 className={cardTitle}>Fees and rules</h2>
        <p>
          They count from now on. Prices you already confirmed stay the same.
        </p>
      </div>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (saving.isPending) return;
          void handleSubmit((typed) => saving.mutate(typed))();
        }}
      >
        <div className="grid items-end gap-3.5 sm:grid-cols-3">
          {number('alexandriaFeeEgp', 'Alexandria delivery, EGP')}
          {number('cairoUpTo2KgFeeEgp', 'Cairo up to 2 kg, EGP')}
          {number('cairoUpTo5KgFeeEgp', 'Cairo 2 to 5 kg, EGP')}
        </div>
        <div className="grid items-end gap-3.5 sm:grid-cols-3">
          {number('depositPercent', 'Deposit, %')}
          {number('discountLimitPercent', 'Most discount passed on, %')}
          {number('quoteHours', 'Hours to pay the deposit')}
        </div>
        <Field
          label="InstaPay address"
          note={
            saved.instapayAddress === null
              ? 'Customers cannot pay until you add it.'
              : 'Customers send their payments here, so check every letter.'
          }
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={100}
          error={errors.instapayAddress?.message}
          {...register('instapayAddress', {
            validate: (typed) =>
              /^[\x21-\x7e]*$/.test(typed.trim()) ||
              'Use English letters, digits and signs, without spaces',
          })}
        />
        <Problem error={saving.error} />
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="submit"
            className={mainButton}
            disabled={saving.isPending}
          >
            Save settings
          </button>
          <span role="status">{saving.isSuccess && !isDirty && 'Saved'}</span>
        </div>
      </form>
    </section>
  );
}

const readRate = (typed: string) =>
  // Far below 165, to catch typing it for 16.5.
  readNumber(typed, { max: 100, decimals: 4 });

/** The rate customers are priced at. It is not what Karen pays for AED. */
function RateCard({ rates }: { rates: ExchangeRate[] }) {
  const { register, handleSubmit, reset, formState } = useForm({
    defaultValues: { rate: '' },
  });
  const adding = useChange(addExchangeRate, () => reset());
  const [current] = rates;
  return (
    <section
      aria-label="Exchange rate"
      className={`${card} border-blush bg-blush`}
    >
      <div>
        <h2 className={cardTitle}>Exchange rate for customers</h2>
        <p className="mt-2">1 AED is</p>
        <p className="text-[34px] leading-tight font-bold">
          {current ? `${current.aedToEgp} EGP` : 'Not set'}
        </p>
      </div>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (adding.isPending) return;
          void handleSubmit(({ rate }) => adding.mutate(readRate(rate)!))();
        }}
      >
        <Field
          label="New rate"
          inputMode="decimal"
          autoComplete="off"
          error={formState.errors.rate?.message}
          {...register('rate', {
            validate: (typed) =>
              readRate(typed) !== null || 'Type a rate such as 16.5',
          })}
        />
        <Problem error={adding.error} />
        <div>
          <button
            type="submit"
            className={mainButton}
            disabled={adding.isPending}
          >
            Set the rate
          </button>
        </div>
      </form>
      <p className="text-sm">
        Customer orders sent from now on use it. Older ones keep their rate,
        unless their price expired. What AED cost you is typed in each order.
      </p>
      <ul className="grid gap-1.5">
        {rates.slice(0, 10).map((rate) => (
          <li key={rate.id} className="flex justify-between gap-4">
            <span>From {formatTime(rate.effectiveFrom)}</span>
            <strong>{rate.aedToEgp}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}
