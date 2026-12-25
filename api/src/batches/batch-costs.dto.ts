import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { IsDecimalText } from '../common/is-decimal-text';
import { IsId } from '../common/is-id';
import { IsShortText } from '../common/is-short-text';
import { MayBeLeftOut } from '../common/may-be-left-out';
import { RemovedReason } from '../generated/prisma/enums';
import { OrderBatchDto } from '../orders/admin-orders.dto';
import { BatchIdDto } from './batches.dto';

const MAX_ITEMS = 500;
// The most one line can cost: 99 pieces of 9,999.99 AED.
const MAX_PAID_AED = '989999.01';
// Far above any real charge, to catch typing mistakes.
const MAX_WEIGHT_CHARGE_EGP = '9999999.99';

export class WeightChargeIdDto extends BatchIdDto {
  @IsId()
  chargeId: number;
}

export class PaidPriceDto {
  /**
   * The id of an item on a customer's order.
   * @example 1
   */
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  id: number;

  /**
   * What SHEIN was paid for all the pieces of this item together. Null empties
   * it.
   * @example '80'
   */
  @ValidateIf((_, value) => value !== null)
  @IsDecimalText({ decimals: 2, max: MAX_PAID_AED, allowZero: true })
  paidAed: string | null;
}

/** What is left out stays as it is. */
export class SaveCostsDto {
  /**
   * What 1 AED cost in EGP. It does not change what customers pay. Null empties
   * it. The top limit is there to catch typing 140 for 14.0.
   * @example '14'
   */
  @IsOptional()
  @IsDecimalText({ decimals: 4, max: '100' })
  aedToEgp?: string | null;

  @MayBeLeftOut()
  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @ArrayUnique((item: PaidPriceDto | null) => item?.id)
  @ValidateNested({ each: true })
  @Type(() => PaidPriceDto)
  items?: PaidPriceDto[];
}

export class CreateWeightChargeDto {
  /** @example '300' */
  @IsDecimalText({ decimals: 2, max: MAX_WEIGHT_CHARGE_EGP })
  amountEgp: string;

  /** @example 'Second shipment' */
  @IsOptional()
  @IsShortText({ max: 500 })
  note?: string | null;
}

/** What is left out stays as it is. */
export class ChangeWeightChargeDto {
  /** @example '300' */
  @MayBeLeftOut()
  @IsDecimalText({ decimals: 2, max: MAX_WEIGHT_CHARGE_EGP })
  amountEgp?: string;

  /** Null removes the note. */
  @IsOptional()
  @IsShortText({ max: 500 })
  note?: string | null;
}

export class BatchItemDto {
  id: number;
  orderId: number;
  orderNumber: string;
  /** What it is. Only items that were entered from a cart have one. */
  description: string | null;
  /** Null for an item of a cart, unless its own link was added. */
  sheinUrl: string | null;
  /** The cart it is in, or null if the customer sent single items. */
  cartUrl: string | null;
  size: string | null;
  color: string | null;
  /** All the pieces ordered, with the ones that were taken off. */
  quantity: number;
  removedQuantity: number;

  @ApiProperty({
    enum: RemovedReason,
    enumName: 'RemovedReason',
    nullable: true,
  })
  removedReason: RemovedReason | null;

  /**
   * The price told to the customer, for all the pieces that were not taken off.
   * It has no delivery fee, and is 0 if the order was cancelled.
   */
  toldEgp: string;

  /** What SHEIN was paid for all the pieces. Null until it is typed. */
  paidAed: string | null;
  /** The same in EGP, at the batch's rate. Null until both are typed. */
  paidEgp: string | null;
}

export class WeightChargeDto {
  id: number;
  amountEgp: string;
  note: string | null;
  createdAt: Date;
}

/** What is still missing before the profit is final. */
export class MissingCostsDto {
  paidPrices: number;
  rate: boolean;
}

export class BatchProfitDto {
  batch: OrderBatchDto;
  /** What 1 AED cost. Null until it is typed. */
  aedToEgp: string | null;
  /** Items of orders whose deposit is paid, order by order. */
  items: BatchItemDto[];
  /** They belong to the whole batch, and all of them count. */
  weightCharges: WeightChargeDto[];

  toldEgp: string;
  /** The paid prices typed so far. */
  paidAed: string;
  /** The items' `paidEgp` added up. Null until the rate is typed. */
  paidEgp: string | null;
  weightEgp: string;
  /** toldEgp - paidEgp - weightEgp. Below zero is a loss. */
  profitEgp: string;

  /**
   * False while a paid price or the rate is missing, or if the batch has no items.
   * The profit then counts only what is known so far.
   */
  isFinal: boolean;
  missing: MissingCostsDto;
}
