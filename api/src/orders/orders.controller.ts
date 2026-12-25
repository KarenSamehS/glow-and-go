import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { minutes, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CreatedOrderDto, CreateOrderDto } from './create-order.dto';
import { ApiIdempotencyKey, IdempotencyKey } from './idempotency-key';
import { OrdersService } from './orders.service';
import { TrackedOrderDto, TrackOrderDto } from './track-order.dto';

// The limits are per visitor address. Egyptian mobile networks can put many
// people behind one address, so they leave room for more than one customer.
@Controller('orders')
@UseGuards(ThrottlerGuard)
@ApiTooManyRequestsResponse({ description: 'Too many requests. Try later.' })
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  /** Sends an order request and returns its order number. */
  @Post()
  @Throttle({ default: { limit: 10, ttl: minutes(10) } })
  @ApiIdempotencyKey()
  create(
    @IdempotencyKey() idempotencyKey: string,
    @Body() body: CreateOrderDto,
  ): Promise<CreatedOrderDto> {
    return this.orders.create(body, idempotencyKey);
  }

  /** Shows an order's status, amounts and any payment due. */
  // POST, so the phone number stays out of web addresses and server logs.
  @Post('track')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: minutes(1) } })
  @ApiNotFoundResponse({
    description:
      'The order number or the phone is wrong. It does not say which.',
  })
  track(@Body() body: TrackOrderDto): Promise<TrackedOrderDto> {
    return this.orders.track(body);
  }
}
