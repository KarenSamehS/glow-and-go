import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsString, ValidateIf } from 'class-validator';
import { IsShortText } from '../common/is-short-text';
import { DeliveryMethod } from '../generated/prisma/enums';

export class OrderNumberDto {
  /** @example 'GG-7K4M2Q' */
  @IsString()
  number: string;
}

export class ChooseDeliveryDto {
  /**
   * The phone number the order was placed with.
   * @example '01012345678'
   */
  @IsString()
  phone: string;

  @ApiProperty({ enum: DeliveryMethod, enumName: 'DeliveryMethod' })
  @IsEnum(DeliveryMethod)
  deliveryMethod: DeliveryMethod;

  /**
   * Required for courier. For pickup it is not needed and never saved.
   * @example '1 Example Street, Smouha'
   */
  @ValidateIf((choice: ChooseDeliveryDto) => choice.deliveryMethod !== 'pickup')
  @IsShortText({ max: 500 })
  address?: string;
}
