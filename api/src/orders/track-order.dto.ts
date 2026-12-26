import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';
import {
  DeliveryMethod,
  OrderStatus,
  PaymentType,
  RemovedReason,
} from '../generated/prisma/enums';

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

export class TrackedItemDto {
  /** What it is. Only items that were entered from a cart have one. */
  description: string | null;
  /** Null for an item of a cart, unless its own link was added. */
  sheinUrl: string | null;
  size: string | null;
  color: string | null;
  /** How many were ordered. */
  quantity: number;
  /** How many of them were taken off the order. */
  removedQuantity: number;

  @ApiProperty({
    enum: RemovedReason,
    enumName: 'RemovedReason',
    nullable: true,
  })
  removedReason: RemovedReason | null;

  /**
   * One piece, with anything extra for a heavy item. Null until the price is
   * confirmed.
   */
  priceEachEgp: string | null;

  /** For the pieces still on the order. Null until the price is confirmed. */
  lineTotalEgp: string | null;
}

export class ConfirmedPriceDto {
  itemsTotalEgp: string;
  /** Null until delivery or pickup is chosen. "0.00" for pickup. */
  deliveryFeeEgp: string | null;
  /** The items, and the delivery fee once there is one. */
  totalEgp: string;
  /** "0.00" if this customer pays no deposit. */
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

export class DeliveryChoiceDto {
  /** What delivery costs. Null until it is set, so only pickup can be chosen. */
  courierFeeEgp: string | null;
}

export class TrackedOrderDto {
  orderNumber: string;

  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  status: OrderStatus;

  /** True if the deposit was not paid in time. The price must be confirmed again. */
  quoteExpired: boolean;

  /** Every status the order has had, oldest first. */
  timeline: TimelineEntryDto[];

  /** Empty while a cart still needs its items. */
  items: TrackedItemDto[];

  /** Null until the price is confirmed. There is no estimate before that. */
  price: ConfirmedPriceDto | null;

  /** Null until the customer chooses. */
  @ApiProperty({
    enum: DeliveryMethod,
    enumName: 'DeliveryMethod',
    nullable: true,
  })
  deliveryMethod: DeliveryMethod | null;

  /** Not null while the customer can choose, or change, delivery or pickup. */
  deliveryChoice: DeliveryChoiceDto | null;

  /** Confirmed payments only. */
  paidEgp: string;
  refundedEgp: string;

  /** Null until the price is confirmed. Below zero is money owed to the customer. */
  balanceEgp: string | null;

  /** True while a payment that was sent is waiting to be checked. */
  paymentInReview: boolean;

  /** The last payment that was sent, if it was rejected and is still due. */
  rejectedPayment: RejectedPaymentDto | null;

  /** Null when there is nothing to pay now. */
  paymentDue: PaymentDueDto | null;
}
