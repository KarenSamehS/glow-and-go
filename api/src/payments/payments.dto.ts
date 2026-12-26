import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { IsDecimalText } from '../common/is-decimal-text';
import { IsId } from '../common/is-id';
import { IsShortText } from '../common/is-short-text';
import { MayBeLeftOut } from '../common/may-be-left-out';
import {
  OrderStatus,
  PaymentStatus,
  PaymentType,
} from '../generated/prisma/enums';
import { OrderPaymentDto } from '../orders/admin-orders.dto';
import { IsInstapayReference } from './instapay-reference';

// Far above any real payment, to catch typing mistakes.
const MAX_PAYMENT_EGP = '9999999.99';

export class SubmitPaymentDto {
  /**
   * The phone number the order was placed with.
   * @example '01012345678'
   */
  @IsString()
  phone: string;

  /** What the order says is due now. */
  @ApiProperty({ enum: PaymentType, enumName: 'PaymentType' })
  @IsEnum(PaymentType)
  type: PaymentType;
}

/** The same, with the file, for Swagger. */
export class SubmitPaymentFormDto extends SubmitPaymentDto {
  /** A JPEG, PNG or WebP image of 5 MB or less. */
  @ApiProperty({ type: 'string', format: 'binary' })
  screenshot: unknown;
}

export class SubmittedPaymentDto {
  @ApiProperty({ enum: PaymentType, enumName: 'PaymentType' })
  type: PaymentType;

  @ApiProperty({ enum: PaymentStatus, enumName: 'PaymentStatus' })
  status: PaymentStatus;

  /** What the order asked for. */
  amountEgp: string;
}

export class ListPaymentsDto {
  @ApiPropertyOptional({ enum: PaymentStatus, enumName: 'PaymentStatus' })
  @IsOptional()
  @IsEnum(PaymentStatus)
  status?: PaymentStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page?: number = 1;
}

export class DeleteOrderDto {
  /** Delete it although the customer sent money that was not rejected. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  evenIfPaid?: boolean;
}

export class PaymentIdDto {
  @IsId()
  id: number;
}

export class ConfirmPaymentDto {
  /**
   * What really arrived in InstaPay, up to the balance of the order.
   * @example '723'
   */
  @IsDecimalText({ decimals: 2, max: MAX_PAYMENT_EGP })
  confirmedEgp: string;
}

export class RecordPaymentDto {
  /**
   * What the customer paid outside the site, up to the balance of the order.
   * @example '723'
   */
  @IsDecimalText({ decimals: 2, max: MAX_PAYMENT_EGP })
  amountEgp: string;
}

export class RejectPaymentDto {
  /**
   * Why. The customer sees this.
   * @example 'The transfer did not arrive.'
   */
  @IsShortText({ max: 500 })
  note: string;
}

export class ReopenPaymentDto {
  /** Kept in the payment's history. Customers never see it. */
  @MayBeLeftOut()
  @IsShortText({ max: 500 })
  note?: string;
}

export class CreateRefundDto {
  /**
   * Up to the money owed to the customer.
   * @example '1090'
   */
  @IsDecimalText({ decimals: 2, max: MAX_PAYMENT_EGP })
  amountEgp: string;

  /** @example 'The bag arrived damaged' */
  @IsShortText({ max: 500 })
  reason: string;

  /**
   * The transaction reference of the transfer to the customer.
   * @example 'TEST12345678'
   */
  @IsInstapayReference()
  instapayReference: string;

  /** The item the money is for, if it is for one. */
  @MayBeLeftOut()
  @IsId()
  orderItemId?: number;
}

export class PaymentOrderDto {
  id: number;
  orderNumber: string;

  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  status: OrderStatus;

  contactName: string;
  contactPhone: string | null;
  /** Money sent back on this order so far. */
  refundedEgp: string;
}

export class AdminPaymentDto extends OrderPaymentDto {
  order: PaymentOrderDto;
}

export class AdminPaymentListDto {
  /** The ones waiting to be checked first, then the newest first. */
  payments: AdminPaymentDto[];
  page: number;
  pageSize: number;
  /** How many payments match the filter, on all pages. */
  total: number;
}

export class ScreenshotDto {
  /** Opens the image for a few minutes. Ask again for a new link. */
  url: string;
}
