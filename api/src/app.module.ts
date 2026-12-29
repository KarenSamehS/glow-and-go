import { Module } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { minutes, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { BatchesModule } from './batches/batches.module';
import { ExchangeRatesModule } from './exchange-rates/exchange-rates.module';
import { HealthController } from './health/health.controller';
import { HelpModule } from './help/help.module';
import { OrdersModule } from './orders/orders.module';
import { PaymentsModule } from './payments/payments.module';
import { PrismaModule } from './prisma/prisma.module';
import { siteFiles } from './site-files';

@Module({
  imports: [
    // Controllers that need a limit use ThrottlerGuard and set one for each
    // endpoint. This one is the fallback. The counts are kept in memory, which
    // is enough while the API runs as one server.
    ThrottlerModule.forRoot([{ limit: 10, ttl: minutes(1) }]),
    ServeStaticModule.forRootAsync({ useFactory: siteFiles }),
    PrismaModule,
    AuthModule,
    ExchangeRatesModule,
    OrdersModule,
    BatchesModule,
    PaymentsModule,
    HelpModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
