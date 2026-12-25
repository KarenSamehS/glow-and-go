import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';
import { OrderStatus, PaymentType } from '../generated/prisma/enums';

export class TrackOrderDto {
  /** @example 'GG-7K4M2Q' */
  @IsString()
  orderNumber: string;

  /**
   * The phone number the order was placed with.
   * @example '01012345678'
   */
  @IsString()
  phone: string;
}

export class TimelineEntryDto {
  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  status: OrderStatus;
  at: Date;
}

export class ConfirmedPriceDto {
  itemsTotalEgp: string;
  deliveryFeeEgp: string;
  totalEgp: string;
  depositEgp: string;
  /** When the price stops being valid if no deposit is sent. */
  expiresAt: Date;
}

export class PaymentDueDto {
  @ApiProperty({ enum: PaymentType, enumName: 'PaymentType' })
  type: PaymentType;
  amountEgp: string;
  /** Null until Glow & Go has added its InstaPay address. */
  instapayAddress: string | null;
}

export class RejectedPaymentDto {
  @ApiProperty({ enum: PaymentType, enumName: 'PaymentType' })
  type: PaymentType;
  /** Why it was rejected. */
  note: string | null;
}

export class TrackedOrderDto {
  orderNumber: string;

  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  status: OrderStatus;

  /** True if the deposit was not paid in time. The price must be confirmed again. */
  quoteExpired: boolean;

  /** Every status the order has had, oldest first. */
  timeline: TimelineEntryDto[];

  /**
   * The first estimate of the items, without delivery or heavy items. Null if
   * every item is heavy.
   */
  estimatedItemsEgp: string | null;

  /** True while a heavy item waits for its price to be set by hand. */
  hasUnpricedItems: boolean;

  /** Null until the price is confirmed. */
  price: ConfirmedPriceDto | null;

  /** Confirmed payments only. */
  paidEgp: string;
  refundedEgp: string;

  /** Null until the price is confirmed. Below zero is money owed to the customer. */
  balanceEgp: string | null;

  /** True while a payment that was sent is waiting to be checked. */
  paymentInReview: boolean;

  /** The last payment that was sent, if it was rejected. */
  rejectedPayment: RejectedPaymentDto | null;

  /** Null when there is nothing to pay now. */
  paymentDue: PaymentDueDto | null;
}
