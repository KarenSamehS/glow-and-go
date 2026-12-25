import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  Max,
  Min,
  registerDecorator,
  ValidateBy,
  ValidateIf,
  ValidateNested,
  type ValidationArguments,
} from 'class-validator';
import { IsDecimalText } from '../common/is-decimal-text';
import { IsShortText } from '../common/is-short-text';
import { MayBeLeftOut } from '../common/may-be-left-out';
import { Decimal } from '../common/money';
import { IsEgyptianMobile } from '../common/phone';
import { City } from '../generated/prisma/enums';
import { IsSheinLink } from './is-shein-link';

// Far above any real order. Together with the limit on the exchange rate, they
// keep every total inside what the database can store.
export const MAX_PRICE_AED = '9999.99';
export const MAX_QUANTITY = 99;
export const MAX_ITEMS = 50;

/** A discounted price above the original one is a typing mistake. */
export function IsNotAboveOriginalPrice(): PropertyDecorator {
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

/** With both, nobody could tell whether the items are also in the cart. */
function IsInsteadOfItems(): PropertyDecorator {
  return ValidateBy({
    name: 'isInsteadOfItems',
    validator: {
      validate: (_value, args) =>
        (args?.object as CreateOrderDto).items === undefined,
      defaultMessage: () => 'send either cartUrl or items, not both',
    },
  });
}

/** What an item is ordered with, whoever types it. */
export class ItemDetailsDto {
  /** @example 'M' */
  @IsOptional()
  @IsShortText({ max: 50 })
  size?: string;

  /** @example 'Pink' */
  @IsOptional()
  @IsShortText({ max: 50 })
  color?: string;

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

  /** @example 1 */
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;
}

export class CreateOrderItemDto extends ItemDetailsDto {
  /**
   * An https link on shein.com.
   * @example 'https://ar.shein.com/example-dress-p-12345.html'
   */
  @IsSheinLink()
  sheinUrl: string;
}

/** Send either `cartUrl` or `items`, never both. */
export class CreateOrderDto {
  @ApiProperty({ enum: City, enumName: 'City' })
  @IsEnum(City)
  city: City;

  /** @example 'Test Customer' */
  @IsShortText({ max: 100 })
  contactName: string;

  /**
   * An Egyptian mobile number. 010... and +2010... are the same number.
   * @example '01012345678'
   */
  @IsEgyptianMobile()
  contactPhone: string;

  /**
   * The link of a whole SHEIN cart, instead of items. It looks the same as the
   * link of one item, so the customer has to say which one it is.
   */
  @MayBeLeftOut()
  @IsSheinLink()
  @IsInsteadOfItems()
  cartUrl?: string;

  /** Required without a cart link. */
  @ValidateIf(
    ({ cartUrl, items }: CreateOrderDto) =>
      cartUrl === undefined || items !== undefined,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items?: CreateOrderItemDto[];
}

export class CreatedOrderDto {
  /** @example 'GG-7K4M2Q' */
  orderNumber: string;
}
