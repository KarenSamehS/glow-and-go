import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { AdminOnly } from '../auth/admin-only';
import type { AdminRequest } from '../auth/jwt.strategy';
import type { ExchangeRate } from '../generated/prisma/client';
import { CreateExchangeRateDto } from './create-exchange-rate.dto';
import { ExchangeRatesService } from './exchange-rates.service';

@Controller('admin/exchange-rates')
@AdminOnly()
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
      await this.exchangeRates.create(body.aedToEgp, request.user.id),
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
