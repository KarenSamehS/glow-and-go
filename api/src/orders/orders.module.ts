import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { PricingModule } from '../pricing/pricing.module';
import { QuotesModule } from '../quotes/quotes.module';
import { SettingsModule } from '../settings/settings.module';
import { AdminOrdersController } from './admin-orders.controller';
import { AdminOrdersService } from './admin-orders.service';
import { ChangeOrdersService } from './change-orders.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({
  imports: [
    AlertsModule,
    ExchangeRatesModule,
    PricingModule,
    QuotesModule,
    SettingsModule,
  ],
  controllers: [OrdersController, AdminOrdersController],
  providers: [OrdersService, AdminOrdersService, ChangeOrdersService],
  exports: [AdminOrdersService],
})
export class OrdersModule {}
