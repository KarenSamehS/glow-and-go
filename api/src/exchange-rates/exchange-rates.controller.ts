import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { AdminGuard, type AdminRequest } from '../auth/admin.guard';
import type { ExchangeRate } from '../generated/prisma/client';
import { CreateExchangeRateDto } from './create-exchange-rate.dto';
import { ExchangeRatesService } from './exchange-rates.service';

@Controller('admin/exchange-rates')
@UseGuards(AdminGuard)
export class ExchangeRatesController {
  constructor(private readonly exchangeRates: ExchangeRatesService) {}

  @Get()
  async list() {
    return (await this.exchangeRates.list()).map(toResponse);
  }

  @Post()
  async create(
    @Body() body: CreateExchangeRateDto,
    @Req() request: AdminRequest,
  ) {
    return toResponse(
      await this.exchangeRates.create(body.aedToEgp, request.adminId),
    );
  }
}

function toResponse(rate: ExchangeRate) {
  return {
    id: rate.id,
    aedToEgp: rate.aedToEgp.toString(),
    effectiveFrom: rate.effectiveFrom,
  };
}
