import { Injectable } from '@nestjs/common';
import { Decimal } from '../common/money';
import { PrismaService } from '../prisma/prisma.service';

/** The settings that prices depend on, and their keys in the database. */
const PRICING_KEYS = {
  depositPercent: 'deposit_percent',
  discountLimitPercent: 'discount_limit_percent',
  alexandriaFeeEgp: 'delivery_fee_alexandria_egp',
  cairoUpTo2KgFeeEgp: 'delivery_fee_cairo_up_to_2kg_egp',
  cairoUpTo5KgFeeEgp: 'delivery_fee_cairo_up_to_5kg_egp',
} as const;

export type PricingSettings = Record<keyof typeof PRICING_KEYS, Decimal>;

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Where customers send their payments, or null if it is not set yet. It is
   * never guessed, because money sent to a wrong address may be lost.
   */
  async getInstapayAddress(): Promise<string | null> {
    const row = await this.prisma.setting.findUnique({
      where: { key: 'instapay_address' },
    });
    return row?.value ?? null;
  }

  /** How long a customer has to pay the deposit once the price is confirmed. */
  async getQuoteHours(): Promise<number> {
    const read = await this.readNumbers(['quote_hours']);
    return read('quote_hours').toNumber();
  }

  async getPricing(): Promise<PricingSettings> {
    const read = await this.readNumbers(Object.values(PRICING_KEYS));
    return {
      depositPercent: read(PRICING_KEYS.depositPercent),
      discountLimitPercent: read(PRICING_KEYS.discountLimitPercent),
      alexandriaFeeEgp: read(PRICING_KEYS.alexandriaFeeEgp),
      cairoUpTo2KgFeeEgp: read(PRICING_KEYS.cairoUpTo2KgFeeEgp),
      cairoUpTo5KgFeeEgp: read(PRICING_KEYS.cairoUpTo5KgFeeEgp),
    };
  }

  /** Stops with an error if one is missing, so no price is ever a guess. */
  private async readNumbers(keys: string[]) {
    const rows = await this.prisma.setting.findMany({
      where: { key: { in: keys } },
    });
    const values = new Map(rows.map((row) => [row.key, row.value]));
    return (key: string): Decimal => {
      const value = values.get(key);
      if (value === undefined || !/^[0-9]+(\.[0-9]+)?$/.test(value)) {
        throw new Error(`The setting "${key}" is missing or not a number.`);
      }
      return new Decimal(value);
    };
  }
}
