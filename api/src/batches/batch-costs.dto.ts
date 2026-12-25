import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  Max,
  Min,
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

export class SheinOrderIdDto extends BatchIdDto {
  @IsId()
  sheinOrderId: number;
}

export class SheinOrderItemIdDto extends SheinOrderIdDto {
  @IsId()
  itemId: number;
}

export class WeightChargeIdDto extends BatchIdDto {
  @IsId()
  chargeId: number;
}

/** What is left out stays as it is. Null empties it. */
export class SaveSheinOrderDto {
  /**
   * SHEIN's order number, or any name that helps to find it.
   * @example 'SHEIN order 1'
   */
  @IsOptional()
  @IsShortText({ max: 100 })
  reference?: string | null;

  /**
   * What 1 AED cost in EGP that day. It does not change what customers pay.
   * The top limit is there to catch typing 140 for 14.0.
   * @example '14'
   */
  @IsOptional()
  @IsDecimalText({ decimals: 4, max: '100' })
  aedToEgp?: string | null;
}

export class SheinOrderItemDto {
  /**
   * The id of an item on a customer's order.
   * @example 1
   */
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  id: number;

  /**
   * What SHEIN was paid for all the pieces of this item together. If it is left
   * out it stays as it is, and null empties it.
   * @example '80'
   */
  @IsOptional()
  @IsDecimalText({ decimals: 2, max: MAX_PAID_AED, allowZero: true })
  paidAed?: string | null;
}

export class SaveSheinOrderItemsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ITEMS)
  @ArrayUnique((item: SheinOrderItemDto | null) => item?.id)
  @ValidateNested({ each: true })
  @Type(() => SheinOrderItemDto)
  items: SheinOrderItemDto[];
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
}

export class SheinOrderDto {
  id: number;
  reference: string | null;
  /** Null until it is typed. */
  aedToEgp: string | null;
  items: BatchItemDto[];
  toldEgp: string;
  /** The paid prices typed so far. */
  paidAed: string;
  /** The same in EGP. Null until the rate is typed. */
  paidEgp: string | null;
}

export class WeightChargeDto {
  id: number;
  amountEgp: string;
  note: string | null;
  createdAt: Date;
}

/** How many of each are still missing before the profit is final. */
export class MissingCostsDto {
  itemsWithoutSheinOrder: number;
  paidPrices: number;
  rates: number;
}

export class BatchProfitDto {
  batch: OrderBatchDto;
  sheinOrders: SheinOrderDto[];
  /** Items with a paid deposit that still need to go in a SHEIN order. */
  itemsWithoutSheinOrder: BatchItemDto[];
  /** They belong to the whole batch, and all of them count. */
  weightCharges: WeightChargeDto[];

  toldEgp: string;
  paidEgp: string;
  weightEgp: string;
  /** toldEgp - paidEgp - weightEgp. Below zero is a loss. */
  profitEgp: string;

  /**
   * False while a paid price or a rate is missing, or if the batch has no items.
   * The profit then counts only what is known so far.
   */
  isFinal: boolean;
  missing: MissingCostsDto;
}
