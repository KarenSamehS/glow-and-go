import { Injectable } from '@nestjs/common';
import { cairoDay } from '../common/cairo-day';
import { Decimal, formatMoney } from '../common/money';
import { PrismaService } from '../prisma/prisma.service';
import type { PublicSettingsDto, SettingsDto } from './settings.dto';

const INSTAPAY_ADDRESS = 'instapay_address';
const QUOTE_HOURS = 'quote_hours';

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
      where: { key: INSTAPAY_ADDRESS },
    });
    return row?.value ?? null;
  }

  /** How long a customer has to pay the deposit once the price is confirmed. */
  async getQuoteHours(): Promise<number> {
    const read = await this.readNumbers([QUOTE_HOURS]);
    return read(QUOTE_HOURS).toNumber();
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

  async getPublic(): Promise<PublicSettingsDto> {
    const [pricing, quoteHours, nextBatch] = await Promise.all([
      this.getPricing(),
      this.getQuoteHours(),
      this.prisma.batch.findFirst({
        where: {
          status: 'open',
          orderDate: { gte: new Date(cairoDay(new Date())) },
        },
        orderBy: { orderDate: 'asc' },
        select: { orderDate: true },
      }),
    ]);
    return {
      depositPercent: pricing.depositPercent.toString(),
      quoteHours,
      alexandriaFeeEgp: formatMoney(pricing.alexandriaFeeEgp),
      cairoUpTo2KgFeeEgp: formatMoney(pricing.cairoUpTo2KgFeeEgp),
      cairoUpTo5KgFeeEgp: formatMoney(pricing.cairoUpTo5KgFeeEgp),
      nextBatchDate: nextBatch?.orderDate.toISOString().slice(0, 10) ?? null,
    };
  }

  async getAll(): Promise<SettingsDto> {
    const [pricing, quoteHours, instapayAddress] = await Promise.all([
      this.getPricing(),
      this.getQuoteHours(),
      this.getInstapayAddress(),
    ]);
    return {
      depositPercent: pricing.depositPercent.toString(),
      discountLimitPercent: pricing.discountLimitPercent.toString(),
      quoteHours,
      alexandriaFeeEgp: pricing.alexandriaFeeEgp.toString(),
      cairoUpTo2KgFeeEgp: pricing.cairoUpTo2KgFeeEgp.toString(),
      cairoUpTo5KgFeeEgp: pricing.cairoUpTo5KgFeeEgp.toString(),
      instapayAddress,
    };
  }

  /** Saves all of them or, if one fails, none. */
  async update(settings: SettingsDto): Promise<SettingsDto> {
    const { instapayAddress, quoteHours, ...pricing } = settings;
    const values: { key: string; value: string }[] = [
      ...Object.entries(PRICING_KEYS).map(([name, key]) => ({
        key,
        value: pricing[name as keyof typeof PRICING_KEYS],
      })),
      { key: QUOTE_HOURS, value: String(quoteHours) },
    ];
    if (instapayAddress !== null) {
      values.push({ key: INSTAPAY_ADDRESS, value: instapayAddress });
    }

    await this.prisma.$transaction([
      ...values.map(({ key, value }) =>
        this.prisma.setting.upsert({
          where: { key },
          create: { key, value },
          update: { value },
        }),
      ),
      ...(instapayAddress === null
        ? [this.prisma.setting.deleteMany({ where: { key: INSTAPAY_ADDRESS } })]
        : []),
    ]);
    return this.getAll();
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
