import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { IsShortText } from '../common/is-short-text';
import { IsEgyptianMobile } from '../common/phone';
import {
  DeliveryDto,
  MAX_ITEMS,
  QuoteItemDto,
} from '../quotes/create-quote.dto';
import { IsSheinLink } from './is-shein-link';

export class CreateOrderItemDto extends QuoteItemDto {
  /**
   * An https link on shein.com.
   * @example 'https://ar.shein.com/example-dress-p-12345.html'
   */
  @IsSheinLink()
  sheinUrl: string;

  /** @example 'M' */
  @IsOptional()
  @IsShortText({ max: 50 })
  size?: string;

  /** @example 'Pink' */
  @IsOptional()
  @IsShortText({ max: 50 })
  color?: string;
}

export class CreateOrderDto extends DeliveryDto {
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
   * Required for courier. For pickup it is not needed and never saved.
   * @example '1 Example Street, Smouha'
   */
  @ValidateIf((order: CreateOrderDto) => order.deliveryMethod !== 'pickup')
  @IsShortText({ max: 500 })
  address?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items: CreateOrderItemDto[];
}

export class CreatedOrderDto {
  /** @example 'GG-7K4M2Q' */
  orderNumber: string;
}
