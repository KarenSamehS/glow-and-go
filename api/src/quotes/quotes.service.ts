import { Injectable } from '@nestjs/common';
import { Decimal, formatMoney, moneyOrNull } from '../common/money';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { PricingService } from '../pricing/pricing.service';
import {
  type PricingSettings,
  SettingsService,
} from '../settings/settings.service';
import type {
  CreateQuoteDto,
  DeliveryDto,
  QuoteItemDto,
} from './create-quote.dto';
import type { QuoteDto } from './quote.dto';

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
   * Works out the first price of some items, for an estimate or a new order, so
   * the price a customer sees is the price that is saved.
   *
   * Heavy items get no price here, because Karen sets it by hand. The total is
   * for the other items, or null if there are none.
   */
  async priceItems(quoteItems: QuoteItemDto[]) {
    const [rate, settings] = await Promise.all([
      this.exchangeRates.getCurrent(),
      this.settings.getPricing(),
    ]);

    const items = quoteItems.map((item) => {
      if (item.isHeavy) return { unitPriceEgp: null, lineTotalEgp: null };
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
    const lineTotalsEgp = items
      .map((item) => item.lineTotalEgp)
      .filter((lineTotalEgp) => lineTotalEgp !== null);
    const itemsTotalEgp =
      lineTotalsEgp.length > 0 ? this.pricing.itemsTotal(lineTotalsEgp) : null;
    return { rate, settings, items, itemsTotalEgp };
  }

  /**
   * The first estimate a customer sees. Nothing is saved, and it never returns
   * the exchange rate: customers see EGP only.
   */
  async estimate(quote: CreateQuoteDto): Promise<QuoteDto> {
    const { settings, items, itemsTotalEgp } = await this.priceItems(
      quote.items,
    );
    const hasUnpricedItems = quote.items.some((item) => item.isHeavy);

    return {
      items: items.map((item) => ({
        unitPriceEgp: moneyOrNull(item.unitPriceEgp),
        lineTotalEgp: moneyOrNull(item.lineTotalEgp),
      })),
      hasUnpricedItems,
      itemsTotalEgp: moneyOrNull(itemsTotalEgp),
      depositEgp: moneyOrNull(
        itemsTotalEgp && !hasUnpricedItems
          ? this.pricing.deposit(itemsTotalEgp, settings.depositPercent)
          : null,
      ),
      deliveryOptions: deliveryOptions(quote, settings).map((option) => ({
        maxWeightKg: option.maxWeightKg,
        feeEgp: formatMoney(option.feeEgp),
        totalEgp: moneyOrNull(
          itemsTotalEgp && this.pricing.total(itemsTotalEgp, option.feeEgp),
        ),
      })),
    };
  }
}

/** Cairo has two, because Karen judges the weight later. */
function deliveryOptions(
  { city, deliveryMethod }: DeliveryDto,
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
