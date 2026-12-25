import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module';
import { OrdersModule } from '../orders/orders.module';
import { PricingModule } from '../pricing/pricing.module';
import { AdminPaymentsController } from './admin-payments.controller';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { chooseStorage, ScreenshotStorage } from './screenshot-storage';

@Module({
  imports: [AlertsModule, OrdersModule, PricingModule],
  controllers: [PaymentsController, AdminPaymentsController],
  providers: [
    PaymentsService,
    {
      provide: ScreenshotStorage,
      useFactory: () => chooseStorage(process.env),
    },
  ],
})
export class PaymentsModule {}
