import { ApiProperty, IntersectionType, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsDecimalText } from '../common/is-decimal-text';
import { IsShortText } from '../common/is-short-text';
import { MayBeLeftOut } from '../common/may-be-left-out';
import { IsEgyptianMobile } from '../common/phone';
import { City } from '../generated/prisma/enums';
import {
  ConfirmItemPriceDto,
  PreviewedItemDto,
  PricePreviewDto,
} from './change-order.dto';
import { ItemDetailsDto, MAX_ITEMS, MAX_QUANTITY } from './create-order.dto';
import { IsSheinLink } from './is-shein-link';

// Far above any real deposit, to catch typing mistakes.
const MAX_DEPOSIT_EGP = '9999999.99';

/** The same prices as for an item that is already saved, which has an id. */
class NewItemPriceDto extends OmitType(ConfirmItemPriceDto, ['id']) {}

export class AddOrderItemDto extends IntersectionType(
  ItemDetailsDto,
  NewItemPriceDto,
) {
  /** Required without a cart link. */
  @MayBeLeftOut()
  @IsSheinLink()
  sheinUrl?: string;

  /**
   * What the item is. Required with a cart link, because the customer sees it
   * next to its price.
   * @example 'Pink summer dress'
   */
  @MayBeLeftOut()
  @IsShortText({ max: 200 })
  description?: string;
}

/** An order as Karen adds it. Unlike an order from a customer, it has prices. */
export class AddOrderDto {
  @ApiProperty({ enum: City, enumName: 'City' })
  @IsEnum(City)
  city: City;

  /** @example 'Test Customer' */
  @IsShortText({ max: 100 })
  contactName: string;

  /**
   * An Egyptian mobile number. The customer tracks the order with it, so
   * without one they cannot. It can be added later.
   * @example '01012345678'
   */
  @MayBeLeftOut()
  @IsEgyptianMobile()
  contactPhone?: string;

  /** The link of the customer's SHEIN cart. Its items are still needed. */
  @MayBeLeftOut()
  @IsSheinLink()
  cartUrl?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => AddOrderItemDto)
  items: AddOrderItemDto[];

  /**
   * The most of SHEIN's discount to pass on for this order. Left out, it is the
   * one from the settings.
   * @example '20'
   */
  @MayBeLeftOut()
  @IsDecimalText({ decimals: 2, max: '100', allowZero: true })
  discountLimitPercent?: string;

  /**
   * The deposit the customer already paid, which can be any amount up to the
   * total, or 0 for a customer who pays no deposit. It is never left out,
   * because an order that waits for its deposit joins no batch.
   * @example '500'
   */
  @IsDecimalText({ decimals: 2, max: MAX_DEPOSIT_EGP, allowZero: true })
  depositPaidEgp: string;
}

export class PreviewAddedItemDto extends NewItemPriceDto {
  /** @example 1 */
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;
}

export class PreviewAddedPriceDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => PreviewAddedItemDto)
  items: PreviewAddedItemDto[];

  /** @example '20' */
  @MayBeLeftOut()
  @IsDecimalText({ decimals: 2, max: '100', allowZero: true })
  discountLimitPercent?: string;
}

export class PreviewedAddedItemDto extends OmitType(PreviewedItemDto, ['id']) {}

export class AddedPricePreviewDto extends OmitType(PricePreviewDto, ['items']) {
  /** In the order they were sent. */
  items: PreviewedAddedItemDto[];
}
