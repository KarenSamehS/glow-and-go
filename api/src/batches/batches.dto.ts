import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { IsDay } from '../common/is-day';
import { IsId } from '../common/is-id';
import { IsShortText } from '../common/is-short-text';
import { MayBeLeftOut } from '../common/may-be-left-out';
import { BatchStatus, OrderStatus } from '../generated/prisma/enums';
import { OrderBatchDto } from '../orders/admin-orders.dto';

const MAX_ORDERS = 200;

export class CreateBatchDto {
  /** @example 'January' */
  @IsShortText({ max: 100 })
  name: string;

  /**
   * The day the SHEIN order is placed.
   * @example '2027-01-10'
   */
  @IsDay()
  orderDate: string;

  @IsOptional()
  @IsShortText({ max: 1000 })
  notes?: string | null;
}

/** What is left out stays as it is. */
export class ChangeBatchDto {
  @MayBeLeftOut()
  @IsShortText({ max: 100 })
  name?: string;

  /** @example '2027-01-10' */
  @MayBeLeftOut()
  @IsDay()
  orderDate?: string;

  /**
   * Orders can join a batch only while it is open. The batch's status does not
   * change the status of its orders.
   */
  @ApiPropertyOptional({ enum: BatchStatus, enumName: 'BatchStatus' })
  @MayBeLeftOut()
  @IsEnum(BatchStatus)
  status?: BatchStatus;

  /** Null removes the notes. */
  @IsOptional()
  @IsShortText({ max: 1000 })
  notes?: string | null;
}

export class AddOrdersDto {
  /** Order ids. An order that is in another batch moves to this one. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ORDERS)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(2_147_483_647, { each: true })
  orderIds: number[];
}

export class BatchIdDto {
  @IsId()
  id: number;
}

export class BatchDto {
  id: number;
  name: string;
  /** @example '2027-01-10' */
  orderDate: string;

  @ApiProperty({ enum: BatchStatus, enumName: 'BatchStatus' })
  status: BatchStatus;

  notes: string | null;
  orderCount: number;
}

export class ShoppingListItemDto {
  orderNumber: string;

  /** Past "deposit_paid", the item was already ordered from SHEIN. */
  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  orderStatus: OrderStatus;

  /** What it is. Only items that were entered from a cart have one. */
  description: string | null;
  /** Null for an item of a cart, unless its own link was added. */
  sheinUrl: string | null;
  /** The cart it is in, or null if the customer sent single items. */
  cartUrl: string | null;
  size: string | null;
  color: string | null;
  /** Without the pieces that were taken off the order. */
  quantity: number;
}

export class ShoppingListDto {
  batch: OrderBatchDto;
  /** Items of the orders whose deposit is paid or skipped, order by order. */
  items: ShoppingListItemDto[];
  totalPieces: number;
  /** Order numbers left out of the list because their deposit is not paid. */
  ordersWithoutDeposit: string[];
}
