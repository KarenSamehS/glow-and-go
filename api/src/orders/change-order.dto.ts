import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmptyObject,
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
import { IsEgyptianMobile } from '../common/phone';
import {
  City,
  DeliveryMethod,
  OrderStatus,
  RemovedReason,
} from '../generated/prisma/enums';
import {
  IsNotAboveOriginalPrice,
  MAX_ITEMS,
  MAX_PRICE_AED,
  MAX_QUANTITY,
} from '../quotes/create-quote.dto';

// Far above any real price, to catch typing mistakes.
const MAX_PRICE_EGP = '999999';

export class OrderItemParamsDto {
  @IsId()
  id: number;

  @IsId()
  itemId: number;
}

/** Where an order goes. What is left out stays as it is. */
export class ChangeDeliveryDto {
  @ApiPropertyOptional({ enum: City, enumName: 'City' })
  @MayBeLeftOut()
  @IsEnum(City)
  city?: City;

  @ApiPropertyOptional({ enum: DeliveryMethod, enumName: 'DeliveryMethod' })
  @MayBeLeftOut()
  @IsEnum(DeliveryMethod)
  deliveryMethod?: DeliveryMethod;

  /** Only for courier. Changing to pickup removes the address. */
  @MayBeLeftOut()
  @IsShortText({ max: 500 })
  address?: string;
}

/** What is left out stays as it is. */
export class ChangeOrderDto extends ChangeDeliveryDto {
  @MayBeLeftOut()
  @IsShortText({ max: 100 })
  contactName?: string;

  /** An Egyptian mobile number. */
  @MayBeLeftOut()
  @IsEgyptianMobile()
  contactPhone?: string;

  /** An open batch's id, or null to take the order out of its batch. */
  @ApiPropertyOptional({ type: 'integer', nullable: true })
  @IsOptional()
  @IsId()
  batchId?: number | null;
}

export class ConfirmItemPriceDto {
  @IsId()
  id: number;

  /** The customer's mark, corrected if it was wrong. */
  @IsBoolean()
  isHeavy: boolean;

  /** SHEIN's price, if the customer typed it wrong. Send both prices or none. */
  @ValidateIf(
    (item: ConfirmItemPriceDto) =>
      item.originalPriceAed !== undefined ||
      item.discountedPriceAed !== undefined,
  )
  @IsDecimalText({ decimals: 2, max: MAX_PRICE_AED })
  originalPriceAed?: string;

  /** The same as the original price when there is no discount. */
  @ValidateIf(
    (item: ConfirmItemPriceDto) =>
      item.originalPriceAed !== undefined ||
      item.discountedPriceAed !== undefined,
  )
  @IsDecimalText({ decimals: 2, max: MAX_PRICE_AED })
  @IsNotAboveOriginalPrice()
  discountedPriceAed?: string;

  /**
   * The price of one piece in whole pounds, typed by hand. Required for a heavy
   * item and refused for the others, whose price is calculated.
   */
  @ValidateIf(
    (item: ConfirmItemPriceDto) =>
      item.isHeavy || item.unitPriceEgp !== undefined,
  )
  @IsDecimalText({ decimals: 0, max: MAX_PRICE_EGP })
  unitPriceEgp?: string;

  /** Added to each piece of a heavy item, in whole pounds. 0 if left out. */
  @MayBeLeftOut()
  @IsDecimalText({ decimals: 0, max: MAX_PRICE_EGP, allowZero: true })
  heavySurchargeEgp?: string;
}

export class ConfirmPriceDto {
  /** Every item of the order, once. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => ConfirmItemPriceDto)
  items: ConfirmItemPriceDto[];

  /**
   * In whole pounds. Must be 0 for pickup.
   * @example '70'
   */
  @IsDecimalText({ decimals: 0, max: MAX_PRICE_EGP, allowZero: true })
  deliveryFeeEgp: string;

  /**
   * The most of SHEIN's discount to pass on for this order. Left out, it stays
   * as it is on the order.
   * @example '20'
   */
  @MayBeLeftOut()
  @IsDecimalText({ decimals: 2, max: '100', allowZero: true })
  discountLimitPercent?: string;

  /** To change the delivery together with its fee. */
  @MayBeLeftOut()
  @IsNotEmptyObject()
  @ValidateNested()
  @Type(() => ChangeDeliveryDto)
  delivery?: ChangeDeliveryDto;

  /** Kept in the order's history. Customers never see it. */
  @MayBeLeftOut()
  @IsShortText({ max: 500 })
  note?: string;
}

export class ChangeStatusDto {
  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  @IsEnum(OrderStatus)
  status: OrderStatus;

  /** Kept in the order's history. Customers never see it. */
  @MayBeLeftOut()
  @IsShortText({ max: 500 })
  note?: string;
}

export class RemoveItemDto {
  /**
   * How many pieces of this item are off the order in all, counting any taken
   * off before. Sending the same request twice then takes them off once.
   * @example 1
   */
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  removedQuantity: number;

  /** If pieces were taken off before for another reason, this replaces it. */
  @ApiProperty({ enum: RemovedReason, enumName: 'RemovedReason' })
  @IsEnum(RemovedReason)
  reason: RemovedReason;
}
