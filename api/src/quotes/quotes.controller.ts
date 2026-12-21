import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { CreateQuoteDto } from './create-quote.dto';
import { QuoteDto } from './quote.dto';
import { QuotesService } from './quotes.service';

@Controller('quotes')
export class QuotesController {
  constructor(private readonly quotes: QuotesService) {}

  /** Estimates a price in EGP. Nothing is saved. */
  @Post()
  @HttpCode(200) // Not 201: nothing is created.
  estimate(@Body() body: CreateQuoteDto): Promise<QuoteDto> {
    return this.quotes.estimate(body);
  }
}
