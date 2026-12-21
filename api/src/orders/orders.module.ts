import { Module } from '@nestjs/common';
import { minutes, ThrottlerModule } from '@nestjs/throttler';
import { PricingModule } from '../pricing/pricing.module';
import { QuotesModule } from '../quotes/quotes.module';
import { SettingsModule } from '../settings/settings.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({
  imports: [
    PricingModule,
    QuotesModule,
    SettingsModule,
    // The controller sets a limit for each endpoint. This one is the fallback.
    // The counts are kept in memory, which is enough while the API runs as one
    // server.
    ThrottlerModule.forRoot([{ limit: 10, ttl: minutes(1) }]),
  ],
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
