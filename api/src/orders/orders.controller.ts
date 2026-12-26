import {
  Body,
  Controller,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { minutes, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ChooseDeliveryDto, OrderNumberDto } from './choose-delivery.dto';
import { CreatedOrderDto, CreateOrderDto } from './create-order.dto';
import { ApiIdempotencyKey, IdempotencyKey } from './idempotency-key';
import { OrdersService } from './orders.service';
import { TrackedOrderDto, TrackOrderDto } from './track-order.dto';

const CUSTOMER_EXAMPLE = {
  city: 'alexandria',
  contactName: 'Test Customer',
  contactPhone: '01012345678',
};
const ITEMS_EXAMPLE = {
  ...CUSTOMER_EXAMPLE,
  items: [
    {
      sheinUrl: 'https://ar.shein.com/example-dress-p-12345.html',
      size: 'M',
      color: 'Pink',
      quantity: 1,
    },
  ],
};
const CART_EXAMPLE = {
  ...CUSTOMER_EXAMPLE,
  cartUrl: 'https://onelink.shein.com/65/example-cart',
};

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
  @ApiIdempotencyKey('order')
  @ApiUnprocessableEntityResponse({
    description: 'This key was already used for a different order.',
  })
  // Swagger would otherwise fill in both the cart and the items.
  @ApiBody({
    type: CreateOrderDto,
    examples: {
      items: { summary: 'Single items', value: ITEMS_EXAMPLE },
      cart: { summary: 'A SHEIN cart', value: CART_EXAMPLE },
    },
  })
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

  /** Chooses delivery or pickup, once the order has arrived. */
  @Post(':number/delivery')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: minutes(10) } })
  @ApiNotFoundResponse({
    description:
      'The order number or the phone is wrong. It does not say which.',
  })
  @ApiConflictResponse({
    description: 'The order has not arrived, is on its way, or has no fee yet.',
  })
  chooseDelivery(
    @Param() { number }: OrderNumberDto,
    @Body() body: ChooseDeliveryDto,
  ): Promise<TrackedOrderDto> {
    return this.orders.chooseDelivery(number, body);
  }
}
