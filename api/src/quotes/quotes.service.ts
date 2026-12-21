import { Injectable } from '@nestjs/common';
import { Decimal, formatMoney } from '../common/money';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { PricingService } from '../pricing/pricing.service';
import {
  type PricingSettings,
  SettingsService,
} from '../settings/settings.service';
import type { CreateQuoteDto } from './create-quote.dto';

interface DeliveryOption {
  /** The heaviest order this fee covers, or null if weight does not matter. */
  maxWeightKg: number | null;
  feeEgp: Decimal;
}

@Injectable()
export class QuotesService {
  constructor(
    private readonly pricing: PricingService,
    private readonly exchangeRates: ExchangeRatesService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * The first estimate a customer sees. Nothing is saved.
   *
   * It leaves out heavy surcharges, because Karen adds those by hand when
   * confirming the price. It never returns the exchange rate: customers see
   * EGP only.
   */
  async estimate(quote: CreateQuoteDto) {
    const [rate, settings] = await Promise.all([
      this.exchangeRates.getCurrent(),
      this.settings.getPricing(),
    ]);

    const items = quote.items.map((item) => {
      const { unitPriceEgp } = this.pricing.itemPrice({
        originalPriceAed: new Decimal(item.originalPriceAed),
        discountedPriceAed: new Decimal(item.discountedPriceAed),
        discountLimitPercent: settings.discountLimitPercent,
        aedToEgp: rate.aedToEgp,
      });
      const lineTotalEgp = this.pricing.lineTotal({
        unitPriceEgp,
        heavySurchargeEgp: new Decimal(0),
        quantity: item.quantity,
      });
      return { unitPriceEgp, lineTotalEgp };
    });
    const itemsTotalEgp = this.pricing.itemsTotal(
      items.map((item) => item.lineTotalEgp),
    );

    return {
      items: items.map((item) => ({
        unitPriceEgp: formatMoney(item.unitPriceEgp),
        lineTotalEgp: formatMoney(item.lineTotalEgp),
      })),
      itemsTotalEgp: formatMoney(itemsTotalEgp),
      depositEgp: formatMoney(
        this.pricing.deposit(itemsTotalEgp, settings.depositPercent),
      ),
      deliveryOptions: deliveryOptions(quote, settings).map((option) => ({
        maxWeightKg: option.maxWeightKg,
        feeEgp: formatMoney(option.feeEgp),
        totalEgp: formatMoney(this.pricing.total(itemsTotalEgp, option.feeEgp)),
      })),
    };
  }
}

/** Cairo has two, because Karen judges the weight later. */
function deliveryOptions(
  { city, deliveryMethod }: CreateQuoteDto,
  settings: PricingSettings,
): DeliveryOption[] {
  if (deliveryMethod === 'pickup') {
    return [{ maxWeightKg: null, feeEgp: new Decimal(0) }];
  }
  switch (city) {
    case 'alexandria':
      return [{ maxWeightKg: null, feeEgp: settings.alexandriaFeeEgp }];
    case 'cairo':
      return [
        { maxWeightKg: 2, feeEgp: settings.cairoUpTo2KgFeeEgp },
        { maxWeightKg: 5, feeEgp: settings.cairoUpTo5KgFeeEgp },
      ];
  }
}
