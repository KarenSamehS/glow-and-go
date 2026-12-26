import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { type OrderStatus, paysNoDeposit } from '../../api/orders.ts';
import { formatEgp, formatTime } from '../../common/format.ts';
import {
  card,
  cardTitle,
  lineButton,
  mainButton,
  textButton,
} from '../../layout/styles.ts';
import { type Batch, batchList } from '../batches/batches-api.ts';
import { ConfirmButton } from '../parts/ConfirmButton.tsx';
import { Loaded } from '../parts/Loaded.tsx';
import { Problem } from '../parts/Problem.tsx';
import { SelectField } from '../parts/SelectField.tsx';
import { useChange } from '../queries.ts';
import { ArrivalForm } from './ArrivalForm.tsx';
import { CartItemsForm } from './CartItemsForm.tsx';
import { needsCartItems } from './order-words.ts';
import {
  type AdminOrder,
  askForDeposit,
  changeOrder,
  changeStatus,
  skipDeposit,
} from './orders-api.ts';
import { PriceForm } from './PriceForm.tsx';
import { RecordPayment } from './RecordPayment.tsx';
import { RefundForm } from './RefundForm.tsx';

/** What the order waits for now, with the button that does it. */
export function NextStep({ order }: { order: AdminOrder }) {
  const [editing, setEditing] = useState<'price' | 'cart' | null>(null);
  const stopEditing = () => setEditing(null);

  // Once the customer sends money, the items and prices are settled.
  const hasSentMoney = order.payments.some(
    ({ status }) => status !== 'rejected',
  );
  const canChangePrice =
    (order.status === 'requested' || order.status === 'quoted') &&
    !hasSentMoney;
  const canAskForDeposit =
    order.status === 'deposit_paid' && paysNoDeposit(order) && !hasSentMoney;

  if (canChangePrice && (needsCartItems(order) || editing === 'cart')) {
    return (
      <>
        <CartItemsForm
          order={order}
          onDone={stopEditing}
          onCancel={editing === 'cart' ? stopEditing : undefined}
        />
        <CancelOrder order={order} />
      </>
    );
  }
  const changeCart = canChangePrice && order.cartUrl !== null && (
    <button
      type="button"
      className={lineButton}
      onClick={() => setEditing('cart')}
    >
      Change the cart items
    </button>
  );
  if (
    canChangePrice &&
    (order.status === 'requested' || order.quoteExpired || editing === 'price')
  ) {
    return (
      <>
        <PriceForm
          order={order}
          onDone={stopEditing}
          onCancel={editing === 'price' ? stopEditing : undefined}
        />
        {changeCart && <div>{changeCart}</div>}
        <RecordPayment order={order} />
        <CancelOrder order={order} />
      </>
    );
  }
  return (
    <>
      <Waiting order={order}>
        {canChangePrice && (
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={lineButton}
              onClick={() => setEditing('price')}
            >
              Change the price
            </button>
            {changeCart}
          </div>
        )}
        {canChangePrice && <SkipDeposit order={order} />}
      </Waiting>
      <RecordPayment order={order} />
      {canAskForDeposit && <AskForDeposit order={order} />}
      {canChangePrice && <CancelOrder order={order} />}
    </>
  );
}

function Step({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section aria-label="Next step" className={`${card} border-blush bg-blush`}>
      <h2 className={cardTitle}>{title}</h2>
      {children}
    </section>
  );
}

function Waiting({
  order,
  children,
}: {
  order: AdminOrder;
  children: ReactNode;
}) {
  const { balanceEgp, price, status } = order;
  const balance = Number(balanceEgp ?? 0);

  if (order.paymentInReview) {
    return (
      <Step title="A payment waits to be checked">
        <div>
          <Link to="/admin/payments" className={mainButton}>
            Check the payment
          </Link>
        </div>
      </Step>
    );
  }
  if (balance < 0) return <RefundForm order={order} owedEgp={-balance} />;
  const isAllOutOfStock = order.items.every(
    (item) =>
      item.removedQuantity === item.quantity &&
      item.removedReason === 'out_of_stock',
  );
  if (isAllOutOfStock && ['deposit_paid', 'ordered'].includes(status)) {
    return (
      <Step title="Every item is out of stock">
        <p>Nothing is left to send, so you can close this customer order.</p>
        <Move order={order} to="cancelled" label="Cancel the customer order" />
      </Step>
    );
  }

  switch (status) {
    case 'requested':
    case 'quoted':
      return (
        <Step title="Waiting for the deposit">
          {price && (
            <p>
              {order.contactName} has a{' '}
              {formatEgp(Number(price.depositEgp) - Number(order.paidEgp))}{' '}
              deposit to pay
              {Number(order.paidEgp) === 0 &&
                ` by ${formatTime(price.expiresAt)}`}
              .{' '}
              {order.contactPhone === null
                ? 'Record it once they pay you.'
                : 'You get it to check once it is sent.'}
            </p>
          )}
          {order.batch === null && (
            <p>
              It is in no order yet. It goes into your next open order once the
              deposit is confirmed or recorded, or if you choose no deposit.
            </p>
          )}
          {children}
        </Step>
      );
    case 'deposit_paid':
      return order.batch === null ? (
        <ChooseBatch order={order} />
      ) : (
        <Step title="Buy it from SHEIN">
          <p>
            It is in {order.batch.name}. Once you have bought every item, mark
            it here or in that order.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Move order={order} to="ordered" label="Mark ordered from SHEIN" />
            <Link
              to={`/admin/batches/${order.batch.id}`}
              className={lineButton}
            >
              Open {order.batch.name}
            </Link>
          </div>
          <MoveBatch
            key={order.batch.id}
            order={order}
            batchId={order.batch.id}
          />
        </Step>
      );
    case 'ordered':
      return (
        <Step title="On its way to Egypt">
          <ArrivalForm order={order} />
        </Step>
      );
    case 'arrived':
      return <Arrived order={order} />;
    case 'out_for_delivery':
    case 'ready_for_pickup':
      return balance > 0 ? (
        <Step
          title={
            Number(order.paidEgp) > 0
              ? 'Waiting for the rest of the money'
              : 'Waiting for the money'
          }
        >
          <p>
            {order.contactName} pays{' '}
            {Number(order.paidEgp) > 0 && 'the remaining '}
            {formatEgp(balance)} now. Once you{' '}
            {order.contactPhone === null ? 'record' : 'confirm'} the payment,
            you can mark it delivered.
          </p>
        </Step>
      ) : (
        <Step title="Fully paid">
          <p>Mark it delivered once {order.contactName} has it.</p>
          <Move order={order} to="delivered" label="Mark delivered" />
        </Step>
      );
    case 'delivered':
      return (
        <Step title="Delivered">
          <p>
            Nothing left to do. If something arrived wrong or damaged, take it
            off the items below.
          </p>
        </Step>
      );
    case 'cancelled':
      return <Step title="This customer order is cancelled" />;
  }
}

function Arrived({ order }: { order: AdminOrder }) {
  if (order.deliveryMethod === null) {
    const needsFee = order.city === 'cairo' && order.courierFeeEgp === null;
    return (
      <Step
        title={
          needsFee ? 'Set the delivery fee' : 'Waiting for delivery or pickup'
        }
      >
        {needsFee ? (
          <ArrivalForm order={order} />
        ) : (
          <p>
            {order.contactPhone === null
              ? `Ask ${order.contactName}, then choose it for them under Change details.`
              : `${order.contactName} chooses on the Track order page. If they told you by message, choose it for them under Change details.`}
          </p>
        )}
      </Step>
    );
  }
  return order.deliveryMethod === 'pickup' ? (
    <Step title="Chose pickup">
      <Move order={order} to="ready_for_pickup" label="Mark ready for pickup" />
    </Step>
  ) : (
    <Step title="Chose delivery">
      <p className="wrap-anywhere">Send it to {order.address}.</p>
      <Move order={order} to="out_for_delivery" label="Mark out for delivery" />
    </Step>
  );
}

function Move({
  order,
  to,
  label,
}: {
  order: AdminOrder;
  to: OrderStatus;
  label: string;
}) {
  const moving = useChange(() => changeStatus(order.id, to));
  return (
    <>
      <div>
        <button
          type="button"
          className={mainButton}
          disabled={moving.isPending}
          onClick={() => moving.mutate()}
        >
          {label}
        </button>
      </div>
      <Problem error={moving.error} />
    </>
  );
}

function ChooseBatch({ order }: { order: AdminOrder }) {
  const batches = useQuery(batchList());
  return (
    <Step title="Put it in an order">
      <Loaded query={batches}>
        {(batches) => (
          <BatchForm
            order={order}
            open={batches.filter(({ status }) => status === 'open')}
            button="Add to order"
          />
        )}
      </Loaded>
    </Step>
  );
}

function MoveBatch({ order, batchId }: { order: AdminOrder; batchId: number }) {
  const [isOpen, setIsOpen] = useState(false);
  const { data: batches = [] } = useQuery(batchList());
  const others = batches.filter(
    ({ id, status }) => status === 'open' && id !== batchId,
  );
  if (others.length === 0) return null;
  if (isOpen) return <BatchForm order={order} open={others} button="Move it" />;
  return (
    <div>
      <button
        type="button"
        className={textButton}
        onClick={() => setIsOpen(true)}
      >
        Move to another order
      </button>
    </div>
  );
}

function BatchForm({
  order,
  open,
  button,
}: {
  order: AdminOrder;
  open: Batch[];
  button: string;
}) {
  const adding = useChange((batchId: number) =>
    changeOrder(order.id, { batchId }),
  );
  if (open.length === 0) {
    return (
      <>
        <p>There is no open order to put it in. Make one first.</p>
        <div>
          <Link to="/admin/batches" className={mainButton}>
            See your orders
          </Link>
        </div>
      </>
    );
  }
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const typed = new FormData(event.currentTarget);
        adding.mutate(Number(typed.get('batch')));
      }}
    >
      <SelectField
        label="Order"
        name="batch"
        options={open.map(({ id, name }) => ({
          value: String(id),
          label: name,
        }))}
      />
      <div>
        <button
          type="submit"
          className={mainButton}
          disabled={adding.isPending}
        >
          {button}
        </button>
      </div>
      <Problem error={adding.error} />
    </form>
  );
}

function SkipDeposit({ order }: { order: AdminOrder }) {
  const skipping = useChange(() => skipDeposit(order.id));
  return (
    <div>
      <ConfirmButton
        label="No deposit for this customer"
        question={`This customer order goes ahead now, without a deposit. ${order.contactName} pays all ${formatEgp(order.balanceEgp!)}, plus any delivery fee, when it arrives.`}
        confirm="Yes, no deposit"
        disabled={skipping.isPending}
        onConfirm={() => skipping.mutate()}
      />
      <Problem error={skipping.error} />
    </div>
  );
}

function AskForDeposit({ order }: { order: AdminOrder }) {
  const asking = useChange(() => askForDeposit(order.id));
  return (
    <div>
      <ConfirmButton
        label="Ask for the deposit after all"
        question={`Ask ${order.contactName} for the deposit? If the time to pay it has passed, you confirm the price again first.`}
        confirm="Yes, ask for it"
        disabled={asking.isPending}
        onConfirm={() => asking.mutate()}
      />
      <Problem error={asking.error} />
    </div>
  );
}

function CancelOrder({ order }: { order: AdminOrder }) {
  const cancelling = useChange(() => changeStatus(order.id, 'cancelled'));
  return (
    <div>
      <ConfirmButton
        label="Cancel this customer order"
        question="Cancel this customer order? It cannot be opened again."
        confirm="Yes, cancel it"
        disabled={cancelling.isPending}
        onConfirm={() => cancelling.mutate()}
      />
      <Problem error={cancelling.error} />
    </div>
  );
}
