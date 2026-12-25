import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  Max,
  Min,
  registerDecorator,
  ValidateIf,
  ValidateNested,
  type ValidationArguments,
} from 'class-validator';
import { IsDecimalText } from '../common/is-decimal-text';
import { IsId } from '../common/is-id';
import { IsShortText } from '../common/is-short-text';
import { MayBeLeftOut } from '../common/may-be-left-out';
import { Decimal } from '../common/money';
import { IsEgyptianMobile } from '../common/phone';
import {
  City,
  DeliveryMethod,
  OrderStatus,
  RemovedReason,
} from '../generated/prisma/enums';
import { ItemDetailsDto, MAX_ITEMS, MAX_QUANTITY } from './create-order.dto';
import { IsSheinLink } from './is-shein-link';

// Far above any real price, to catch typing mistakes.
const MAX_PRICE_AED = '9999.99';
const MAX_PRICE_EGP = '999999';

/** A discounted price above the original one is a typing mistake. */
function IsNotAboveOriginalPrice(): PropertyDecorator {
  return (target, property) =>
    registerDecorator({
      name: 'isNotAboveOriginalPrice',
      target: target.constructor,
      propertyName: property as string,
      validator: {
        validate(value: unknown, args?: ValidationArguments) {
          const { originalPriceAed } = args?.object as {
            originalPriceAed: string;
          };
          try {
            return new Decimal(value as string).lte(originalPriceAed);
          } catch {
            return true; // Not numbers: IsDecimalText already refuses them.
          }
        },
        defaultMessage: () =>
          'discountedPriceAed must not be above originalPriceAed',
      },
    });
}

export class OrderItemParamsDto {
  @IsId()
  id: number;

  @IsId()
  itemId: number;
}

/** What is left out stays as it is. */
export class ChangeOrderDto {
  /** Another city clears the delivery choice and the courier fee. */
  @ApiPropertyOptional({ enum: City, enumName: 'City' })
  @MayBeLeftOut()
  @IsEnum(City)
  city?: City;

  /** For a customer who chose by message. Only once the order has arrived. */
  @ApiPropertyOptional({ enum: DeliveryMethod, enumName: 'DeliveryMethod' })
  @MayBeLeftOut()
  @IsEnum(DeliveryMethod)
  deliveryMethod?: DeliveryMethod;

  /** Only for courier. Changing to pickup removes the address. */
  @MayBeLeftOut()
  @IsShortText({ max: 500 })
  address?: string;

  /**
   * What a courier costs for this order, in whole pounds. Cairo needs it before
   * the customer can choose delivery, because it depends on the weight.
   * @example '140'
   */
  @MayBeLeftOut()
  @IsDecimalText({ decimals: 0, max: MAX_PRICE_EGP, allowZero: true })
  courierFeeEgp?: string;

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

export class CartItemDto extends ItemDetailsDto {
  /**
   * What the item is. The customer sees it next to its price.
   * @example 'Pink summer dress'
   */
  @IsShortText({ max: 200 })
  description: string;

  /**
   * SHEIN's price in AED for one piece, before any discount or coupon.
   * @example '100'
   */
  @IsDecimalText({ decimals: 2, max: MAX_PRICE_AED })
  originalPriceAed: string;

  /**
   * SHEIN's discounted price. The same as the original when there is no discount.
   * @example '50'
   */
  @IsDecimalText({ decimals: 2, max: MAX_PRICE_AED })
  @IsNotAboveOriginalPrice()
  discountedPriceAed: string;

  /** The item's own link, if there is one. Without it the cart's is shown. */
  @MayBeLeftOut()
  @IsSheinLink()
  sheinUrl?: string;
}

export class SaveCartItemsDto {
  /** Every item of the cart. It replaces the list that was saved before. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => CartItemDto)
  items: CartItemDto[];
}

export class ConfirmItemPriceDto {
  @IsId()
  id: number;

  /** True for bags, shoes, coats and so on. Customers are never asked. */
  @IsBoolean()
  isHeavy: boolean;

  /**
   * SHEIN's price. Required the first time, because the customer sends none.
   * Left out, the saved one stays. Send both prices or none.
   */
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
   * The most of SHEIN's discount to pass on for this order. Left out, it stays
   * as it is on the order.
   * @example '20'
   */
  @MayBeLeftOut()
  @IsDecimalText({ decimals: 2, max: '100', allowZero: true })
  discountLimitPercent?: string;

  /** Kept in the order's history. Customers never see it. */
  @MayBeLeftOut()
  @IsShortText({ max: 500 })
  note?: string;
}

export class PreviewedItemDto {
  id: number;
  /**
   * What one piece costs if its price is not typed by hand. Null without
   * SHEIN's price.
   */
  suggestedUnitPriceEgp: string | null;
  /**
   * For all the pieces that were not taken off, with any typed price. Null
   * without SHEIN's price.
   */
  lineTotalEgp: string | null;
}

export class PricePreviewDto {
  /** The rate that confirming now would use. */
  aedToEgp: string;
  items: PreviewedItemDto[];
  /** This and the deposit are null until every item has SHEIN's price. */
  itemsTotalEgp: string | null;
  depositEgp: string | null;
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
