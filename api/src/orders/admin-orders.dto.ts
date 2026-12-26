import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { IsId } from '../common/is-id';
import { IsShortText } from '../common/is-short-text';
import { IsEgyptianMobile } from '../common/phone';
import {
  City,
  DeliveryMethod,
  OrderStatus,
  PaymentStatus,
  PaymentType,
  RemovedReason,
} from '../generated/prisma/enums';
import { ConfirmedPriceDto } from './track-order.dto';

/** What an order waits for Karen to do. */
export enum OrderNeed {
  /** A price: a new request, or a quote that ran out. */
  price = 'price',
  /** A payment to be confirmed or rejected. */
  payment_check = 'payment_check',
  /** A batch, now that its deposit is paid. */
  batch = 'batch',
  /** To be ordered from SHEIN, in a batch or not. */
  shein_order = 'shein_order',
  /** To reach the customer, now that it is in Egypt. */
  delivery = 'delivery',
}

/** Filters that are left out are not applied. Together, all must match. */
export class ListOrdersDto {
  @ApiPropertyOptional({ enum: OrderStatus, enumName: 'OrderStatus' })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiPropertyOptional({ enum: OrderNeed, enumName: 'OrderNeed' })
  @IsOptional()
  @IsEnum(OrderNeed)
  need?: OrderNeed;

  /** Part of the customer's name, the order number or the phone. */
  @IsOptional()
  @IsShortText({ max: 100 })
  search?: string;

  /** A batch's id. */
  @IsOptional()
  @IsId()
  batch?: number;

  /** The whole number. 010... and +2010... are the same number. */
  @IsOptional()
  @IsEgyptianMobile()
  phone?: string;

  /**
   * True for orders whose deposit is confirmed or was skipped, false for the
   * others.
   */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  depositPaid?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page?: number = 1;
}

export class OrderIdDto {
  @IsId()
  id: number;
}

export class OrderBatchDto {
  id: number;
  name: string;
}

export class AdminOrderSummaryDto {
  id: number;
  orderNumber: string;

  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  status: OrderStatus;

  /** True if the deposit was not paid in time. The price must be confirmed again. */
  quoteExpired: boolean;

  /** True while a payment is waiting to be checked. */
  paymentInReview: boolean;

  contactName: string;
  /** Null if the order was added in the dashboard without one. */
  contactPhone: string | null;

  @ApiProperty({ enum: City, enumName: 'City' })
  city: City;

  /** Null until the customer chooses, once the order has arrived. */
  @ApiProperty({
    enum: DeliveryMethod,
    enumName: 'DeliveryMethod',
    nullable: true,
  })
  deliveryMethod: DeliveryMethod | null;

  /** Null until the order is put in a batch. */
  batch: OrderBatchDto | null;

  /** The SHEIN cart the customer sent, or null if they sent single items. */
  cartUrl: string | null;

  /**
   * The suggested price of the items, without delivery or anything extra for
   * heavy items. Null while a cart still needs its items, and for orders sent
   * as single items. Customers never see it.
   */
  estimatedItemsEgp: string | null;

  /** Null until the price is confirmed. */
  price: ConfirmedPriceDto | null;

  /** Confirmed payments only. */
  paidEgp: string;
  refundedEgp: string;

  /** Null until the price is confirmed. Below zero is money owed to the customer. */
  balanceEgp: string | null;

  createdAt: Date;
}

export class AdminOrderListDto {
  /** Newest first. */
  orders: AdminOrderSummaryDto[];
  page: number;
  pageSize: number;
  /** How many orders match the filters, on all pages. */
  total: number;
}

/** How many orders need each thing. One order can need more than one. */
export class OrderNeedsDto implements Record<OrderNeed, number> {
  price: number;
  payment_check: number;
  batch: number;
  shein_order: number;
  delivery: number;
}

export class AdminOrderItemDto {
  id: number;

  /** What it is. Only items that were entered from a cart have one. */
  description: string | null;

  /** Null for an item of a cart, unless its own link was added. */
  sheinUrl: string | null;
  size: string | null;
  color: string | null;
  quantity: number;

  /** Marked when confirming the price, which is then set by hand. */
  isHeavy: boolean;

  /** SHEIN's prices. Null until they are typed, because customers send none. */
  originalPriceAed: string | null;
  discountedPriceAed: string | null;

  /**
   * What one piece costs if it is not heavy. Null without SHEIN's price, and
   * once the price can no longer change. Customers never see it.
   */
  suggestedUnitPriceEgp: string | null;

  /** This and the EGP prices are null until the price is confirmed. */
  chargedPriceAed: string | null;
  unitPriceEgp: string | null;
  lineTotalEgp: string | null;

  /** Per piece. "0.00" if the item is not heavy. */
  heavySurchargeEgp: string;
  removedQuantity: number;

  @ApiProperty({
    enum: RemovedReason,
    enumName: 'RemovedReason',
    nullable: true,
  })
  removedReason: RemovedReason | null;
}

export class AdminOrderHistoryDto {
  /** Null for the first entry. */
  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus', nullable: true })
  fromStatus: OrderStatus | null;

  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  toStatus: OrderStatus;

  /** The admin's email. Null when the customer or the app made the change. */
  changedBy: string | null;
  note: string | null;
  at: Date;
}

export class OrderPaymentDto {
  id: number;

  @ApiProperty({ enum: PaymentType, enumName: 'PaymentType' })
  type: PaymentType;

  @ApiProperty({ enum: PaymentStatus, enumName: 'PaymentStatus' })
  status: PaymentStatus;

  /** What was due when the customer sent it. */
  expectedEgp: string;
  /** What really arrived. Null unless it is confirmed. */
  confirmedEgp: string | null;
  /** Null, except on payments from when customers still typed it. */
  instapayReference: string | null;
  /** False for a payment that was recorded in the dashboard. */
  hasScreenshot: boolean;
  rejectNote: string | null;
  submittedAt: Date;
  /** The admin's email. Null until the payment is confirmed or rejected. */
  reviewedBy: string | null;
  reviewedAt: Date | null;
}

export class OrderRefundDto {
  id: number;
  /** The item the money was for, if it was for one. */
  orderItemId: number | null;
  amountEgp: string;
  reason: string;
  instapayReference: string;
  /** The admin's email. */
  refundedBy: string;
  refundedAt: Date;
}

export class AdminOrderDto extends AdminOrderSummaryDto {
  /** Null unless the customer chose delivery. */
  address: string | null;

  /** The courier fee set for this order. Cairo needs one, by weight. */
  courierFeeEgp: string | null;

  /** The rate this order is priced at, which may not be today's. */
  aedToEgp: string;

  /** The most of SHEIN's discount passed on for this order, such as "20". */
  discountLimitPercent: string;
  deliveredAt: Date | null;
  items: AdminOrderItemDto[];

  /** Oldest first, as are the refunds and the history. */
  payments: OrderPaymentDto[];
  refunds: OrderRefundDto[];
  history: AdminOrderHistoryDto[];
}
