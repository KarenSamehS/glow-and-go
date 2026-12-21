import { IsDecimalText } from '../common/is-decimal-text';

export class CreateExchangeRateDto {
  /** EGP for 1 AED. The top limit is there to catch typing 165 for 16.5. */
  @IsDecimalText({ decimals: 4, max: '100' })
  aedToEgp: string;
}
