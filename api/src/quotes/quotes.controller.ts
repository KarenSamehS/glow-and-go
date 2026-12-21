import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { CreateQuoteDto } from './create-quote.dto';
import { QuotesService } from './quotes.service';

@Controller('quotes')
export class QuotesController {
  constructor(private readonly quotes: QuotesService) {}

  /** 200, not 201: nothing is created. */
  @Post()
  @HttpCode(200)
  estimate(@Body() body: CreateQuoteDto) {
    return this.quotes.estimate(body);
  }
}
