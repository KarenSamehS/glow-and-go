import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { PricingModule } from '../pricing/pricing.module';
import { SettingsModule } from '../settings/settings.module';
import { AddOrdersService } from './add-orders.service';
import { AdminOrdersController } from './admin-orders.controller';
import { AdminOrdersService } from './admin-orders.service';
import { ChangeOrdersService } from './change-orders.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({
  imports: [AlertsModule, ExchangeRatesModule, PricingModule, SettingsModule],
  controllers: [OrdersController, AdminOrdersController],
  providers: [
    OrdersService,
    AdminOrdersService,
    AddOrdersService,
    ChangeOrdersService,
  ],
  exports: [AdminOrdersService],
})
export class OrdersModule {}
