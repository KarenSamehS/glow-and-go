import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { formatEgp } from '../../common/format.ts';
import { lineButton, pageTitle } from '../../layout/styles.ts';
import { batchList } from '../batches/batches-api.ts';
import { Loaded } from '../parts/Loaded.tsx';
import { Pages } from '../parts/Pages.tsx';
import { Pill } from '../parts/Pill.tsx';
import { SelectField } from '../parts/SelectField.tsx';
import { needsCartItems, STATUS, statusWords, whereTo } from './order-words.ts';
import {
  type OrderNeed,
  orderList,
  orderNeeds,
  type OrderSummary,
} from './orders-api.ts';

const NEEDS: { need: OrderNeed; label: string }[] = [
  { need: 'price', label: 'to price' },
  { need: 'payment_check', label: 'payments to check' },
  { need: 'shein_order', label: 'to order from SHEIN' },
  { need: 'delivery', label: 'on the way to customers' },
];
const FILTERS = ['need', 'search', 'status', 'batch', 'depositPaid'];

const row =
  'lg:grid lg:grid-cols-[1.25fr_1.3fr_1.35fr_.9fr_.9fr] lg:items-center lg:gap-3.5';

export function OrdersPage() {
  // The filters are in the address, so going back from an order keeps them.
  const [params, setParams] = useSearchParams();
  const asked = new URLSearchParams({ page: params.get('page') ?? '1' });
  for (const name of FILTERS) {
    const value = params.get(name)?.trim();
    if (value) asked.set(name, value);
  }
  const orders = useQuery({
    ...orderList(asked),
    placeholderData: keepPreviousData,
  });
  const { data: needs } = useQuery(orderNeeds());
  const { data: batches = [] } = useQuery(batchList());

  const set = (name: string, value: string, replace = false) =>
    setParams(
      (before) => {
        const after = new URLSearchParams(before);
        if (value) after.set(name, value);
        else after.delete(name);
        if (name !== 'page') after.delete('page');
        return after;
      },
      { replace },
    );
  const chosen = (name: string) => ({
    value: params.get(name) ?? '',
    onChange: ({ target }: { target: { value: string } }) =>
      set(name, target.value),
  });

  return (
    <>
      <title>Customer orders | Glow &amp; Go</title>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
        <h1 className={pageTitle}>Customer orders</h1>
        <Link to="/admin/orders/new" className={lineButton}>
          Add a customer order
        </Link>
      </div>
      <div className="mt-4.5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {NEEDS.map(({ need, label }) => {
          const isChosen = params.get('need') === need;
          return (
            <button
              key={need}
              type="button"
              aria-pressed={isChosen}
              onClick={() => set('need', isChosen ? '' : need)}
              className="rounded-2xl border-[1.5px] border-line bg-paper px-4 py-3.5 text-left text-[15px] leading-tight font-semibold hover:border-burgundy aria-pressed:border-burgundy aria-pressed:bg-burgundy aria-pressed:text-cream"
            >
              <span className="block text-[32px] leading-tight font-bold">
                {needs?.[need] ?? '–'}
              </span>{' '}
              {label}
            </button>
          );
        })}
      </div>
      <div className="mt-5 mb-4 grid grid-cols-2 gap-2.5 lg:grid-cols-[2fr_1fr_1fr_1fr]">
        <div className="col-span-2 grid content-start gap-1.5 lg:col-span-1">
          <label htmlFor="search" className="text-[15px] font-semibold">
            Search
          </label>
          <input
            id="search"
            type="search"
            autoComplete="off"
            maxLength={100}
            placeholder="Name, order number or phone"
            className="min-h-12 w-full min-w-0 rounded-xl border-[1.5px] border-edge bg-white px-3.5 py-2.5 placeholder:text-quiet"
            value={params.get('search') ?? ''}
            onChange={({ target }) => set('search', target.value, true)}
          />
        </div>
        <SelectField
          label="Status"
          options={[
            { value: '', label: 'Every status' },
            ...Object.entries(STATUS).map(([value, { label }]) => ({
              value,
              label,
            })),
          ]}
          {...chosen('status')}
        />
        <SelectField
          label="Order"
          options={[
            { value: '', label: 'Every order' },
            ...batches.map(({ id, name }) => ({
              value: String(id),
              label: name,
            })),
          ]}
          {...chosen('batch')}
        />
        <SelectField
          label="Deposit"
          options={[
            { value: '', label: 'Paid or not' },
            { value: 'true', label: 'Paid or not needed' },
            { value: 'false', label: 'Not paid' },
          ]}
          {...chosen('depositPaid')}
        />
      </div>
      <Loaded query={orders}>
        {(list) => (
          <>
            {list.orders.length === 0 ? (
              <p className="border-t-[1.5px] border-line py-6">
                No customer orders to show here.
              </p>
            ) : (
              <>
                <div
                  aria-hidden="true"
                  className={`${row} hidden px-2.5 py-2 text-sm font-semibold text-quiet`}
                >
                  <span>Customer</span>
                  <span>Order and city</span>
                  <span>Status</span>
                  <span className="text-right">Total</span>
                  <span className="text-right">Still owed</span>
                </div>
                <ul className="border-t-[1.5px] border-line">
                  {list.orders.map((order) => (
                    <OrderRow key={order.id} order={order} />
                  ))}
                </ul>
              </>
            )}
            <Pages list={list} onPage={(page) => set('page', String(page))} />
          </>
        )}
      </Loaded>
    </>
  );
}

function OrderRow({ order }: { order: OrderSummary }) {
  const { label, look } = statusWords(order);
  // An old price must not look like one that still counts.
  const hasPrice = order.price !== null && !order.quoteExpired;
  return (
    <li className="border-b-[1.5px] border-line">
      <Link
        to={`/admin/orders/${order.id}`}
        className={`${row} grid grid-cols-[minmax(0,1fr)_auto] gap-x-3.5 gap-y-1 px-1 py-3.5 hover:bg-paper lg:px-2.5`}
      >
        <span className="wrap-anywhere">
          <strong className="block">{order.contactName}</strong>
          <span className="text-sm text-quiet">{order.orderNumber}</span>
        </span>
        <span className="col-start-1 text-sm lg:col-start-auto lg:text-base">
          {order.batch?.name ?? 'In no order yet'}
          <span className="block text-sm text-quiet">{whereTo(order)}</span>
        </span>
        <span className="col-start-2 row-start-1 text-right lg:col-start-auto lg:row-start-auto lg:text-left">
          <Pill look={look}>{label}</Pill>
          {order.paymentInReview && (
            <span className="block text-sm font-semibold">
              Payment to check
            </span>
          )}
          {needsCartItems(order) && (
            <span className="block text-sm font-semibold">
              Enter the cart items
            </span>
          )}
        </span>
        <span className="hidden text-right tabular-nums lg:block">
          {hasPrice ? formatEgp(order.price!.totalEgp) : 'Not priced'}
        </span>
        <span className="col-start-2 text-right tabular-nums lg:col-start-auto">
          {hasPrice && order.balanceEgp !== null ? (
            <>
              <span className="block text-sm text-quiet lg:hidden">
                Still owed
              </span>
              {formatEgp(order.balanceEgp)}
            </>
          ) : (
            <span className="hidden lg:inline">–</span>
          )}
        </span>
      </Link>
    </li>
  );
}
