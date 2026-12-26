import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AlertsService } from '../alerts/alerts.service';
import { Decimal, formatMoney } from '../common/money';
import { Prisma } from '../generated/prisma/client';
import type { PaymentStatus, PaymentType } from '../generated/prisma/enums';
import { changeStatus } from '../orders/change-status';
import { findCustomerOrder } from '../orders/find-customer-order';
import { type LockedOrder, lockOrder } from '../orders/lock-order';
import { markDepositPaid } from '../orders/mark-deposit-paid';
import { getOrderAmounts } from '../orders/order-amounts';
import { getPaymentDue } from '../orders/payment-due';
import { recordedPayment, setDeposit } from '../orders/recorded-payment';
import { toOrderPayment } from '../orders/to-order-payment';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { imageType } from './image-type';
import type {
  AdminPaymentDto,
  AdminPaymentListDto,
  CreateRefundDto,
  DeleteOrderDto,
  ListPaymentsDto,
  ScreenshotDto,
  SubmitPaymentDto,
  SubmittedPaymentDto,
} from './payments.dto';
import { ScreenshotStorage } from './screenshot-storage';

const PAGE_SIZE = 20;
const NO_PAYMENT = 'There is no payment with this id.';

const WITH_ORDER = {
  reviewedBy: { select: { email: true } },
  order: { include: { refunds: { select: { amountEgp: true } } } },
} satisfies Prisma.PaymentInclude;

/** Every rule about money that comes in or goes back. */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly screenshots: ScreenshotStorage,
    private readonly alerts: AlertsService,
  ) {}

  /**
   * Saves a customer's payment for Karen to check. A repeat with the same key
   * saves nothing and returns the first one, unless Karen rejected it.
   *
   * Nothing here notices one InstaPay transfer that is used for two payments.
   * Karen compares each payment with InstaPay before confirming it.
   */
  async submit(
    orderNumber: string,
    payment: SubmitPaymentDto,
    idempotencyKey: string,
    file: Buffer | undefined,
  ): Promise<SubmittedPaymentDto> {
    const type = file && imageType(file);
    if (!type) {
      throw new BadRequestException(
        'screenshot must be a JPEG, PNG or WebP image',
      );
    }
    const order = await findCustomerOrder(
      this.prisma,
      orderNumber,
      payment.phone,
    );
    // Checked first without the lock, so a refused payment uploads nothing.
    const repeated = this.checkSubmission(order, payment.type, idempotencyKey);
    if (repeated) return repeated;

    const screenshotId = await this.saveScreenshot(file, type);
    let isSaved = false;
    try {
      const submitted = await this.prisma.$transaction(async (tx) => {
        // The upload took time, so check again, now that nothing can change.
        const locked = await lockOrder(tx, order.id);
        const repeated = this.checkSubmission(
          locked,
          payment.type,
          idempotencyKey,
        );
        if (repeated) return repeated;
        const saved = await tx.payment.create({
          data: {
            orderId: order.id,
            type: payment.type,
            expectedEgp: this.amountDue(locked, payment.type),
            idempotencyKey,
            screenshotId,
            history: { create: { toStatus: 'pending' } },
          },
        });
        const alert = this.alerts.newAlert(
          `Payment to check for ${order.orderNumber}`,
          `A ${saved.type} of ${formatMoney(saved.expectedEgp)} EGP was sent for ${order.orderNumber}.\nCheck it in InstaPay, then confirm or reject it.`,
        );
        if (alert) {
          await tx.emailAlert.create({ data: { ...alert, orderId: order.id } });
        }
        isSaved = true;
        return toSubmitted(saved);
      });
      void this.alerts.wake();
      return submitted;
    } catch (error) {
      isSaved = false;
      throw error;
    } finally {
      if (!isSaved) await this.deleteScreenshot(screenshotId);
    }
  }

  async list({
    status,
    page = 1,
  }: ListPaymentsDto): Promise<AdminPaymentListDto> {
    const [payments, total] = await Promise.all([
      this.prisma.payment.findMany({
        where: { status },
        include: WITH_ORDER,
        // The database sorts statuses as they are listed in schema.prisma,
        // where pending is first.
        orderBy: [{ status: 'asc' }, { id: 'desc' }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.payment.count({ where: { status } }),
    ]);
    return {
      payments: payments.map(toAdminPayment),
      page,
      pageSize: PAGE_SIZE,
      total,
    };
  }

  async screenshot(id: number): Promise<ScreenshotDto> {
    const { screenshotId } = await this.find(id);
    if (screenshotId === null) {
      throw new NotFoundException('This payment has no screenshot.');
    }
    return { url: await this.screenshots.link(screenshotId) };
  }

  /** Counts the money that arrived. A paid deposit moves the order on. */
  async confirm(
    id: number,
    amount: string,
    adminId: number,
  ): Promise<AdminPaymentDto> {
    const confirmedEgp = new Decimal(amount);
    return this.review(id, async (tx, order, payment) => {
      refuseUnlessPending(payment.status);
      const { balanceEgp, paidEgp } = this.amounts(order);
      refuseAboveBalance(confirmedEgp, balanceEgp);
      await setStatus(tx, payment, 'confirmed', adminId, {
        confirmedEgp,
        historyNote: `Received ${formatMoney(confirmedEgp)} EGP`,
      });
      const nowPaidEgp = paidEgp.add(confirmedEgp);
      if (isRecordedDeposit(payment) && order.status === 'quoted') {
        await setDeposit(tx, order.id, nowPaidEgp);
        order.depositEgp = nowPaidEgp;
      }
      await markDepositPaid(tx, { ...order, paidEgp: nowPaidEgp }, adminId);
    });
  }

  /**
   * Counts money that came outside the site, as if the customer had sent it and
   * Karen had confirmed it. Before the order goes ahead it is the deposit,
   * whatever the amount and also after the time to pay it. Later it is part of
   * the balance. A repeat with the same key saves nothing.
   */
  async record(
    orderId: number,
    amount: string,
    idempotencyKey: string,
    adminId: number,
  ): Promise<void> {
    const amountEgp = new Decimal(amount);
    await this.prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, orderId);
      const first = order.payments.find(
        (payment) => payment.idempotencyKey === idempotencyKey,
      );
      if (first) {
        if (first.confirmedEgp?.eq(amountEgp)) return;
        throw new UnprocessableEntityException(
          'This Idempotency-Key was already used for a different payment.',
        );
      }
      if (order.status === 'requested') {
        throw new ConflictException('Confirm the price first.');
      }
      if (order.payments.some(({ status }) => status === 'pending')) {
        throw new ConflictException(
          'A payment on this customer order is waiting. Check it first.',
        );
      }
      const { balanceEgp, paidEgp } = this.amounts(order);
      refuseAboveBalance(amountEgp, balanceEgp);

      const isDeposit = order.status === 'quoted';
      await tx.payment.create({
        data: recordedPayment({
          orderId,
          type: isDeposit ? 'deposit' : 'balance',
          expectedEgp: isDeposit ? order.depositEgp!.sub(paidEgp) : balanceEgp!,
          amountEgp,
          idempotencyKey,
          adminId,
        }),
      });
      if (isDeposit) {
        const depositEgp = paidEgp.add(amountEgp);
        await setDeposit(tx, orderId, depositEgp);
        await markDepositPaid(
          tx,
          { ...order, depositEgp, paidEgp: depositEgp },
          adminId,
        );
      }
    });
  }

  async reject(
    id: number,
    note: string,
    adminId: number,
  ): Promise<AdminPaymentDto> {
    return this.review(id, async (tx, _order, payment) => {
      refuseUnlessPending(payment.status);
      await setStatus(tx, payment, 'rejected', adminId, {
        rejectNote: note,
        historyNote: note,
      });
    });
  }

  /** Undoes a mistaken confirm or reject, and any order status it made. */
  async reopen(
    id: number,
    note: string | undefined,
    adminId: number,
  ): Promise<AdminPaymentDto> {
    try {
      return await this.review(id, async (tx, order, payment) => {
        if (payment.status === 'pending') {
          throw new ConflictException('This payment is already open.');
        }
        if (order.payments.some(({ status }) => status === 'pending')) {
          throw new ConflictException(
            'Another payment on this customer order is waiting. Check it first.',
          );
        }
        const canReopen =
          payment.type === 'deposit'
            ? ['quoted', 'deposit_paid']
            : // Karen can record the rest before the customer is asked for it.
              [
                'deposit_paid',
                'ordered',
                'arrived',
                'out_for_delivery',
                'ready_for_pickup',
                'delivered',
              ];
        if (!canReopen.includes(order.status)) {
          throw new ConflictException(
            payment.type === 'deposit'
              ? 'A deposit can be reopened only before the customer order is placed with SHEIN.'
              : 'This balance can no longer be reopened.',
          );
        }

        const { balanceEgp, paidEgp, refundedEgp } = this.amounts(order);
        if (payment.status === 'rejected') {
          if (!balanceEgp?.gt(0)) {
            throw new ConflictException(
              'This customer order is already paid in full.',
            );
          }
        } else {
          const stillPaidEgp = paidEgp.sub(payment.confirmedEgp ?? 0);
          if (stillPaidEgp.lt(refundedEgp)) {
            throw new ConflictException(
              'Money from this payment was already sent back.',
            );
          }
          if (
            order.status === 'deposit_paid' &&
            order.depositEgp?.gt(stillPaidEgp)
          ) {
            await changeStatus(tx, order, 'quoted', { adminId, note });
            if (isRecordedDeposit(payment)) {
              // Back to the deposit that was asked for before.
              await setDeposit(
                tx,
                order.id,
                stillPaidEgp.add(payment.expectedEgp),
              );
            }
          } else if (order.status === 'delivered') {
            const before =
              order.deliveryMethod === 'pickup'
                ? 'ready_for_pickup'
                : 'out_for_delivery';
            await changeStatus(tx, order, before, { adminId, note });
          }
        }
        await setStatus(tx, payment, 'pending', adminId, { historyNote: note });
      });
    } catch (error) {
      // While it was rejected, the customer could send it again.
      throw isTaken(error)
        ? new ConflictException(
            'This payment was sent again, and the new one is confirmed.',
          )
        : error;
    }
  }

  /** Records money that Karen sent back by InstaPay. */
  async refund(
    orderId: number,
    { amountEgp, reason, instapayReference, orderItemId }: CreateRefundDto,
    adminId: number,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, orderId);
      if (
        orderItemId !== undefined &&
        !order.items.some(({ id }) => id === orderItemId)
      ) {
        throw new NotFoundException(
          'There is no such item on this customer order.',
        );
      }
      if (
        order.refunds.some(
          (refund) => refund.instapayReference === instapayReference,
        )
      ) {
        throw new ConflictException('This refund was already recorded.');
      }
      const { balanceEgp } = this.amounts(order);
      const owedEgp = Decimal.max(balanceEgp?.neg() ?? 0, 0);
      if (owedEgp.lt(amountEgp)) {
        throw new ConflictException(
          `No more than the money owed can be refunded: ${formatMoney(owedEgp)} EGP.`,
        );
      }
      await tx.refund.create({
        data: {
          orderId,
          orderItemId,
          amountEgp,
          reason,
          instapayReference,
          refundedById: adminId,
        },
      });
    });
  }

  /**
   * Deletes a customer order for good, with everything saved about it. This
   * also frees the InstaPay references of its payments.
   *
   * If money was sent, the caller must say that it knows. A payment can arrive
   * after Karen opened the page, and must not disappear unseen.
   */
  async deleteOrder(
    orderId: number,
    { evenIfPaid = false }: DeleteOrderDto,
  ): Promise<void> {
    const payments = await this.prisma.$transaction(async (tx) => {
      const { payments, refunds } = await lockOrder(tx, orderId);
      const hasMoney =
        refunds.length > 0 ||
        payments.some(({ status }) => status !== 'rejected');
      if (hasMoney && !evenIfPaid) {
        throw new ConflictException(
          'The customer sent a payment for this customer order. Check it before you delete.',
        );
      }
      const ofOrder = { where: { orderId } };
      await tx.refund.deleteMany(ofOrder);
      await tx.paymentHistory.deleteMany({ where: { payment: { orderId } } });
      await tx.payment.deleteMany(ofOrder);
      await tx.emailAlert.deleteMany(ofOrder);
      await tx.orderStatusHistory.deleteMany(ofOrder);
      await tx.orderItem.deleteMany(ofOrder);
      await tx.order.delete({ where: { id: orderId } });
      return payments;
    });
    // Only now, because a deletion that fails must keep its screenshots.
    for (const { screenshotId } of payments) {
      if (screenshotId !== null) await this.deleteScreenshot(screenshotId);
    }
  }

  /** Changes one payment while its order is locked. */
  private async review(
    id: number,
    change: (
      tx: Prisma.TransactionClient,
      order: LockedOrder,
      payment: LockedOrder['payments'][number],
    ) => Promise<void>,
  ): Promise<AdminPaymentDto> {
    const { orderId } = await this.find(id);
    await this.prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, orderId);
      const payment = order.payments.find((payment) => payment.id === id);
      if (!payment) throw new NotFoundException(NO_PAYMENT);
      await change(tx, order, payment);
    });
    return toAdminPayment(await this.find(id));
  }

  private async find(id: number) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: WITH_ORDER,
    });
    if (!payment) throw new NotFoundException(NO_PAYMENT);
    return payment;
  }

  private amounts(order: Parameters<typeof getOrderAmounts>[0]) {
    return getOrderAmounts(order, this.pricing, new Date());
  }

  private due(order: PayableOrder) {
    return getPaymentDue({ ...order, ...this.amounts(order) });
  }

  private amountDue(order: PayableOrder, type: PaymentType): Decimal {
    const due = this.due(order);
    if (due?.type !== type) {
      throw new ConflictException(`This order has no ${type} due now.`);
    }
    return due.amountEgp;
  }

  /**
   * Refuses a payment the order is not waiting for. Returns the payment that is
   * already saved if this is the same one again, or null if it is new.
   */
  private checkSubmission(
    order: PayableOrder,
    type: PaymentType,
    idempotencyKey: string,
  ): SubmittedPaymentDto | null {
    const first = order.payments.find(
      (payment) =>
        payment.idempotencyKey === idempotencyKey &&
        payment.status !== 'rejected',
    );
    if (first) return toSubmitted(first);
    if (order.payments.some(({ status }) => status === 'pending')) {
      throw new ConflictException('Your last payment is still being checked.');
    }
    if (this.amounts(order).quoteExpired) {
      throw new ConflictException(
        'This price has expired. Ask us to confirm it again before you pay.',
      );
    }
    this.amountDue(order, type);
    return null;
  }

  private async saveScreenshot(
    file: Buffer,
    type: NonNullable<ReturnType<typeof imageType>>,
  ): Promise<string> {
    try {
      return await this.screenshots.save(file, type);
    } catch (error) {
      this.logger.error('A screenshot could not be saved.', error);
      throw new ServiceUnavailableException(
        'The screenshot could not be saved. Try again in a few minutes.',
      );
    }
  }

  /** The rest is already done by now, so failing to delete one is only logged. */
  private async deleteScreenshot(id: string): Promise<void> {
    try {
      await this.screenshots.delete(id);
    } catch (error) {
      this.logger.warn(
        `Screenshot ${id} is not needed, but was not deleted.`,
        error,
      );
    }
  }
}

type PayableOrder = Pick<
  LockedOrder,
  | 'status'
  | 'quoteExpiresAt'
  | 'totalEgp'
  | 'depositEgp'
  | 'payments'
  | 'refunds'
>;

/** Saves a payment's new status and its line in the history. */
async function setStatus(
  tx: Prisma.TransactionClient,
  payment: { id: number; status: PaymentStatus },
  status: PaymentStatus,
  adminId: number,
  {
    confirmedEgp = null,
    rejectNote = null,
    historyNote,
  }: {
    confirmedEgp?: Decimal | null;
    rejectNote?: string | null;
    historyNote?: string;
  },
): Promise<void> {
  const isReviewed = status !== 'pending';
  await tx.payment.update({
    where: { id: payment.id },
    data: {
      status,
      confirmedEgp,
      rejectNote,
      reviewedById: isReviewed ? adminId : null,
      reviewedAt: isReviewed ? new Date() : null,
      history: {
        create: {
          fromStatus: payment.status,
          toStatus: status,
          changedById: adminId,
          note: historyNote,
        },
      },
    },
  });
}

function refuseUnlessPending(status: PaymentStatus): void {
  if (status !== 'pending') {
    throw new ConflictException(`This payment is already ${status}.`);
  }
}

function refuseAboveBalance(
  amountEgp: Decimal,
  balanceEgp: Decimal | null,
): void {
  if (!balanceEgp || amountEgp.gt(balanceEgp)) {
    const most = formatMoney(Decimal.max(balanceEgp ?? 0, 0));
    throw new ConflictException(
      `No more than the balance can be confirmed: ${most} EGP.`,
    );
  }
}

/** True for a deposit that Karen typed. A customer's has a screenshot. */
const isRecordedDeposit = (payment: LockedOrder['payments'][number]) =>
  payment.type === 'deposit' && payment.screenshotId === null;

/** True if the database refused a payment that is already there. */
function isTaken(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

function toSubmitted(payment: {
  type: PaymentType;
  status: PaymentStatus;
  expectedEgp: Decimal;
}): SubmittedPaymentDto {
  return {
    type: payment.type,
    status: payment.status,
    amountEgp: formatMoney(payment.expectedEgp),
  };
}

function toAdminPayment(
  payment: Prisma.PaymentGetPayload<{ include: typeof WITH_ORDER }>,
): AdminPaymentDto {
  const { order } = payment;
  return {
    ...toOrderPayment(payment),
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      contactName: order.contactName,
      contactPhone: order.contactPhone,
      refundedEgp: formatMoney(
        Decimal.sum(0, ...order.refunds.map(({ amountEgp }) => amountEgp)),
      ),
    },
  };
}
