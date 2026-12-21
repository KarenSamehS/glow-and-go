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
  registerDecorator,
  type ValidationArguments,
} from 'class-validator';
import { IsDecimalText } from '../common/is-decimal-text';
import { Decimal } from '../common/money';
import { City, DeliveryMethod } from '../generated/prisma/enums';

// Far above any real order. Together with the limit on the exchange rate, they
// keep every total inside what the database can store.
const MAX_PRICE_AED = '9999.99';
const MAX_QUANTITY = 99;
const MAX_ITEMS = 50;

/** A discounted price above the original one is a typing mistake. */
function IsNotAboveOriginalPrice(): PropertyDecorator {
  return (target, property) =>
    registerDecorator({
      name: 'isNotAboveOriginalPrice',
      target: target.constructor,
      propertyName: property as string,
      validator: {
        validate(value: unknown, args?: ValidationArguments) {
          const { originalPriceAed } = args?.object as QuoteItemDto;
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
  /** SHEIN's price before any discount or coupon. */
  @IsDecimalText({ decimals: 2, max: MAX_PRICE_AED })
  originalPriceAed: string;

  /** The same as the original price when there is no discount. */
  @IsDecimalText({ decimals: 2, max: MAX_PRICE_AED })
  @IsNotAboveOriginalPrice()
  discountedPriceAed: string;

  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;
}

export class CreateQuoteDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => QuoteItemDto)
  items: QuoteItemDto[];

  @IsEnum(City)
  city: City;

  @IsEnum(DeliveryMethod)
  deliveryMethod: DeliveryMethod;
}
