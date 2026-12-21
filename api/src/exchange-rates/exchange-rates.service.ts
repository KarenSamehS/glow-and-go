import { Injectable } from '@nestjs/common';
import type { ExchangeRate } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Rates are only ever added, so orders keep the rate they were priced at. */
@Injectable()
export class ExchangeRatesService {
  constructor(private readonly prisma: PrismaService) {}

  /** The newest row is the current rate. */
  async getCurrent(): Promise<ExchangeRate> {
    const rate = await this.prisma.exchangeRate.findFirst({
      orderBy: { id: 'desc' },
    });
    if (!rate) throw new Error('There is no exchange rate. Run the seed.');
    return rate;
  }

  /** Every rate, newest first. */
  list(): Promise<ExchangeRate[]> {
    return this.prisma.exchangeRate.findMany({ orderBy: { id: 'desc' } });
  }

  create(aedToEgp: string, adminId: number): Promise<ExchangeRate> {
    return this.prisma.exchangeRate.create({
      data: { aedToEgp, setById: adminId },
    });
  }
}
