import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  Max,
  Min,
  ValidateNested,
  registerDecorator,
  type ValidationArguments,
} from 'class-validator';
import { IsDecimalText } from '../common/is-decimal-text';
import { Decimal } from '../common/money';
import { City, DeliveryMethod } from '../generated/prisma/enums';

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

export class QuoteItemDto {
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

  /**
   * True for bags, shoes, coats, boots and other heavy items. They get no
   * estimate: Glow & Go sets their price by hand.
   * @example false
   */
  @IsBoolean()
  isHeavy: boolean;

  /** @example 1 */
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;
}

/** Where and how an order is delivered, for estimates and orders alike. */
export class DeliveryDto {
  @ApiProperty({ enum: City, enumName: 'City' })
  @IsEnum(City)
  city: City;

  @ApiProperty({ enum: DeliveryMethod, enumName: 'DeliveryMethod' })
  @IsEnum(DeliveryMethod)
  deliveryMethod: DeliveryMethod;
}

export class CreateQuoteDto extends DeliveryDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => QuoteItemDto)
  items: QuoteItemDto[];
}
