import { type Decimal, formatMoney, moneyOrNull } from '../common/money';
import type { Payment } from '../generated/prisma/client';
import type { OrderPaymentDto, OrderRefundDto } from './admin-orders.dto';

/** A payment as Karen sees it. */
export function toOrderPayment(
  payment: Payment & { reviewedBy: { email: string } | null },
): OrderPaymentDto {
  return {
    id: payment.id,
    type: payment.type,
    status: payment.status,
    expectedEgp: formatMoney(payment.expectedEgp),
    confirmedEgp: moneyOrNull(payment.confirmedEgp),
    instapayReference: payment.instapayReference,
    hasScreenshot: payment.screenshotId !== null,
    rejectNote: payment.rejectNote,
    submittedAt: payment.submittedAt,
    reviewedBy: payment.reviewedBy?.email ?? null,
    reviewedAt: payment.reviewedAt,
  };
}

export function toOrderRefund(refund: {
  id: number;
  orderItemId: number | null;
  amountEgp: Decimal;
  reason: string;
  instapayReference: string;
  refundedBy: { email: string };
  refundedAt: Date;
}): OrderRefundDto {
  return {
    id: refund.id,
    orderItemId: refund.orderItemId,
    amountEgp: formatMoney(refund.amountEgp),
    reason: refund.reason,
    instapayReference: refund.instapayReference,
    refundedBy: refund.refundedBy.email,
    refundedAt: refund.refundedAt,
  };
}
