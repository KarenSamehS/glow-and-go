import { formatDay, formatEgp, formatTime } from '../../common/format.ts';
import { paysNoDeposit } from '../../api/orders.ts';
import type { AdminOrder } from './orders-api.ts';

/** What a message needs that is not on the order itself. */
export interface MessageFacts {
  trackUrl: string;
  alexandriaFeeEgp: string | null;
  /** The day the order's batch goes to SHEIN, such as "2027-01-10". */
  batchDate: string | null;
}

/** The message for a customer about their order, as it is now. */
export function orderMessage(order: AdminOrder, facts: MessageFacts): string {
  const name = `Glow & Go order ${order.orderNumber}`;
  return `Hi ${order.contactName}! ${body(order, name, facts)}`;
}

function body(order: AdminOrder, name: string, facts: MessageFacts): string {
  const howToPay = `Pay by InstaPay, then add the reference and a screenshot here: ${facts.trackUrl}`;
  if (order.paymentInReview) {
    return `We got the payment you sent for your ${name}, and we're checking it now.`;
  }
  const lastPayment = order.payments.at(-1);
  const problem =
    lastPayment?.status === 'rejected' &&
    // A rejected deposit no longer matters once the deposit was skipped.
    (lastPayment.type === 'balance' || order.status === 'quoted')
      ? `We couldn't accept your last payment: ${lastPayment.rejectNote}\n\n`
      : '';

  switch (order.status) {
    case 'requested':
      return `We got your ${name}. We're checking the items and will send you the full price soon.`;
    case 'quoted':
      return order.quoteExpired
        ? `The price for your ${name} has expired. Do you still want it? We can confirm a new price for you.`
        : quoted(order, name, problem, howToPay);
    case 'deposit_paid':
      return paysNoDeposit(order)
        ? `Your ${name} is confirmed, with no deposit to pay. ${whenOrdered(facts)}\n\n${itemsPrice(order.price!.itemsTotalEgp)}\n\nYou pay everything by InstaPay when your order reaches you.`
        : `We received your deposit for ${name}. ${whenOrdered(facts)}`;
    case 'ordered':
      return `Your ${name} is now ordered from SHEIN. We'll tell you when it arrives in Egypt.`;
    case 'arrived':
      return `Your ${name} arrived in Egypt. ${arrived(order, facts)}`;
    case 'out_for_delivery':
      return `Your ${name} is out for delivery. ${problem}${balance(order, howToPay)}`;
    case 'ready_for_pickup':
      return `Your ${name} is ready for pickup. ${problem}${balance(order, howToPay)}`;
    case 'delivered':
      return `Your ${name} is delivered. Enjoy it! If something is wrong or damaged, send us a photo within 24 hours.`;
    case 'cancelled':
      return Number(order.refundedEgp) > 0
        ? `Your ${name} is cancelled. We sent ${formatEgp(order.refundedEgp)} back to you by InstaPay.`
        : `Your ${name} is cancelled.`;
  }
}

function whenOrdered({ batchDate }: MessageFacts): string {
  return batchDate
    ? `We'll order it from SHEIN on ${formatDay(batchDate)}.`
    : "We'll order it from SHEIN soon.";
}

function itemsPrice(itemsTotalEgp: string): string {
  return `Items: ${formatEgp(itemsTotalEgp)}\nDelivery isn't included. You choose delivery or pickup when your order arrives.`;
}

function quoted(
  { price, paidEgp }: AdminOrder,
  name: string,
  problem: string,
  howToPay: string,
): string {
  if (!price) return `We're confirming the price of your ${name}.`;
  const isPartPaid = Number(paidEgp) > 0;
  const due = formatEgp(Number(price.depositEgp) - Number(paidEgp));
  const ask = isPartPaid
    ? `We received ${formatEgp(paidEgp)} of the deposit. The rest of it is ${due}.`
    : `To confirm it, pay the deposit of ${due} by ${formatTime(price.expiresAt)}.`;
  return `${problem}Your ${name} is priced.\n\n${itemsPrice(price.itemsTotalEgp)}\n\n${ask} ${howToPay}`;
}

function arrived(order: AdminOrder, facts: MessageFacts): string {
  if (order.deliveryMethod !== null) return "We're getting it ready for you.";
  const fee =
    order.courierFeeEgp ??
    (order.city === 'alexandria' ? facts.alexandriaFeeEgp : null);
  return fee === null
    ? `We'll send you the delivery fee soon. If you prefer free pickup, you can choose it here: ${facts.trackUrl}`
    : `Choose free pickup, or delivery for ${formatEgp(fee)}, here: ${facts.trackUrl}`;
}

function balance(
  { balanceEgp, paidEgp }: AdminOrder,
  howToPay: string,
): string {
  return Number(balanceEgp) > 0
    ? `The ${Number(paidEgp) > 0 ? 'remaining amount' : 'amount to pay'} is ${formatEgp(balanceEgp!)}. ${howToPay}`
    : 'It is fully paid.';
}

/** Opens a chat with the customer and writes the text. Nothing is sent. */
export function whatsappLink(
  { contactPhone }: Pick<AdminOrder, 'contactPhone'>,
  text: string,
): string {
  const number = contactPhone.replace(/\D/g, '');
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
