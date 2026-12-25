import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsString,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { IsDecimalText } from '../common/is-decimal-text';

const MAX_FEE_EGP = '9999';

/** What every visitor may see. The exchange rate is never here. */
export class PublicSettingsDto {
  /** @example '30' */
  depositPercent: string;

  /** How long the deposit can be paid after the price is confirmed. */
  quoteHours: number;

  /** @example '70.00' */
  alexandriaFeeEgp: string;

  /** @example '140.00' */
  cairoUpTo2KgFeeEgp: string;

  /** @example '190.00' */
  cairoUpTo5KgFeeEgp: string;

  /**
   * The day the next SHEIN order is placed, or null if no open batch has one
   * from today on.
   * @example '2027-01-10'
   */
  nextBatchDate: string | null;
}

/** All of them, for reading and for saving. Changes apply to new quotes only. */
export class SettingsDto {
  /**
   * The part of the items total paid first, in whole percent.
   * @example '30'
   */
  @IsDecimalText({ decimals: 0, max: '100' })
  depositPercent: string;

  /**
   * The most of SHEIN's discount to pass on. An order can have its own.
   * @example '20'
   */
  @IsDecimalText({ decimals: 2, max: '100', allowZero: true })
  discountLimitPercent: string;

  /**
   * Hours to pay the deposit once the price is confirmed. A week at most.
   * @example 24
   */
  @IsInt()
  @Min(1)
  @Max(168)
  quoteHours: number;

  /**
   * In whole pounds, like the other fees.
   * @example '70'
   */
  @IsDecimalText({ decimals: 0, max: MAX_FEE_EGP, allowZero: true })
  alexandriaFeeEgp: string;

  /** @example '140' */
  @IsDecimalText({ decimals: 0, max: MAX_FEE_EGP, allowZero: true })
  cairoUpTo2KgFeeEgp: string;

  /** @example '190' */
  @IsDecimalText({ decimals: 0, max: MAX_FEE_EGP, allowZero: true })
  cairoUpTo5KgFeeEgp: string;

  /**
   * Where customers send their payments. Null means it is not set, and
   * customers are shown no address.
   * @example 'example@instapay'
   */
  @ApiProperty({ type: String, nullable: true })
  @ValidateIf((settings: SettingsDto) => settings.instapayAddress !== null)
  @IsString()
  // Refuses spaces and the invisible marks that come along when copying from
  // WhatsApp. Customers copy this address, and it must work.
  @Matches(/^[\x21-\x7e]{1,100}$/, {
    message:
      '$property must be up to 100 English letters, digits and signs, without spaces',
  })
  instapayAddress: string | null;
}
