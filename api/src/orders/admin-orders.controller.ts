import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { AdminOnly } from '../auth/admin-only';
import type { AdminRequest } from '../auth/jwt.strategy';
import {
  AddedPricePreviewDto,
  AddOrderDto,
  PreviewAddedPriceDto,
} from './add-order.dto';
import { AddOrdersService } from './add-orders.service';
import {
  AdminOrderDto,
  AdminOrderListDto,
  ListOrdersDto,
  OrderIdDto,
  OrderNeedsDto,
} from './admin-orders.dto';
import { AdminOrdersService } from './admin-orders.service';
import {
  ChangeOrderDto,
  ChangeStatusDto,
  ConfirmPriceDto,
  OrderItemParamsDto,
  PricePreviewDto,
  RemoveItemDto,
  SaveCartItemsDto,
} from './change-order.dto';
import { ChangeOrdersService } from './change-orders.service';
import { ApiIdempotencyKey, IdempotencyKey } from './idempotency-key';

const NOT_FOUND = { description: 'There is no order with this id.' };

@Controller('admin/orders')
@AdminOnly()
export class AdminOrdersController {
  constructor(
    private readonly orders: AdminOrdersService,
    private readonly adding: AddOrdersService,
    private readonly changes: ChangeOrdersService,
  ) {}

  /** Lists orders, newest first, 20 to a page. */
  @Get()
  list(@Query() filters: ListOrdersDto): Promise<AdminOrderListDto> {
    return this.orders.list(filters);
  }

  /** Counts the orders that wait for Karen, by what they need. */
  @Get('needs')
  countNeeds(): Promise<OrderNeedsDto> {
    return this.orders.countNeeds();
  }

  /**
   * Adds an order for a customer who ordered by message, with its price and
   * any deposit they already paid.
   */
  @Post()
  @ApiIdempotencyKey('order')
  @ApiUnprocessableEntityResponse({
    description: 'This key was already used for a different order.',
  })
  @ApiConflictResponse({ description: 'The deposit is above the total.' })
  async add(
    @Body() body: AddOrderDto,
    @IdempotencyKey() idempotencyKey: string,
    @Req() request: AdminRequest,
  ): Promise<AdminOrderDto> {
    return this.orders.get(
      await this.adding.add(body, idempotencyKey, request.user.id),
    );
  }

  /** Works out the price of an order before it is added. It saves nothing. */
  @Post('preview-price')
  @HttpCode(200)
  previewAddedPrice(
    @Body() body: PreviewAddedPriceDto,
  ): Promise<AddedPricePreviewDto> {
    return this.adding.previewPrice(body);
  }

  /** Opens one order, with its items and history. */
  @Get(':id')
  @ApiNotFoundResponse(NOT_FOUND)
  get(@Param() { id }: OrderIdDto): Promise<AdminOrderDto> {
    return this.orders.get(id);
  }

  /** Corrects the contact details, the delivery or the batch. */
  @Patch(':id')
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({
    description:
      'The delivery or the batch cannot change now. The message says why.',
  })
  async update(
    @Param() { id }: OrderIdDto,
    @Body() body: ChangeOrderDto,
  ): Promise<AdminOrderDto> {
    await this.changes.update(id, body);
    return this.orders.get(id);
  }

  /**
   * Saves the items of an order that was sent as a cart link. If the price was
   * already confirmed, it has to be confirmed again.
   */
  @Put(':id/cart-items')
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({
    description:
      'The order was not sent as a cart, the customer already paid, or the order has moved on.',
  })
  async saveCartItems(
    @Param() { id }: OrderIdDto,
    @Body() { items }: SaveCartItemsDto,
    @Req() request: AdminRequest,
  ): Promise<AdminOrderDto> {
    await this.changes.saveCartItems(id, items, request.user.id);
    return this.orders.get(id);
  }

  /** Works out what these prices would come to. It saves nothing. */
  @Post(':id/preview-price')
  @HttpCode(200)
  @ApiNotFoundResponse(NOT_FOUND)
  previewPrice(
    @Param() { id }: OrderIdDto,
    @Body() body: ConfirmPriceDto,
  ): Promise<PricePreviewDto> {
    return this.changes.previewPrice(id, body);
  }

  /** Sets the final price and starts the customer's 24 hours to pay. */
  @Post(':id/confirm-price')
  @HttpCode(200)
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({
    description: 'The customer already paid, or the order has moved on.',
  })
  async confirmPrice(
    @Param() { id }: OrderIdDto,
    @Body() body: ConfirmPriceDto,
    @Req() request: AdminRequest,
  ): Promise<AdminOrderDto> {
    await this.changes.confirmPrice(id, body, request.user.id);
    return this.orders.get(id);
  }

  /**
   * Sends a priced order ahead without a deposit. The customer then pays
   * everything when it arrives.
   */
  @Post(':id/skip-deposit')
  @HttpCode(200)
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({
    description:
      'The price is not confirmed or has expired, or the customer already sent a payment.',
  })
  async skipDeposit(
    @Param() { id }: OrderIdDto,
    @Req() request: AdminRequest,
  ): Promise<AdminOrderDto> {
    await this.changes.skipDeposit(id, request.user.id);
    return this.orders.get(id);
  }

  /** Asks for a skipped deposit after all, until the order is with SHEIN. */
  @Post(':id/ask-deposit')
  @HttpCode(200)
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({
    description:
      'The deposit was not skipped, the order has moved on, or the customer already sent a payment.',
  })
  async askForDeposit(
    @Param() { id }: OrderIdDto,
    @Req() request: AdminRequest,
  ): Promise<AdminOrderDto> {
    await this.changes.askForDeposit(id, request.user.id);
    return this.orders.get(id);
  }

  /** Moves the order to its next status, or cancels it. */
  @Post(':id/status')
  @HttpCode(200)
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({
    description: 'This move is not allowed now. The message says why.',
  })
  async changeStatus(
    @Param() { id }: OrderIdDto,
    @Body() body: ChangeStatusDto,
    @Req() request: AdminRequest,
  ): Promise<AdminOrderDto> {
    await this.changes.changeStatus(id, body, request.user.id);
    return this.orders.get(id);
  }

  /** Takes pieces off as out of stock, wrong or damaged. */
  @Post(':id/items/:itemId/remove')
  @HttpCode(200)
  @ApiNotFoundResponse({ description: 'There is no such order or item.' })
  @ApiConflictResponse({
    description: 'This cannot be done now. The message says why.',
  })
  async removeItem(
    @Param() { id, itemId }: OrderItemParamsDto,
    @Body() body: RemoveItemDto,
    @Req() request: AdminRequest,
  ): Promise<AdminOrderDto> {
    await this.changes.removeItem(id, itemId, body, request.user.id);
    return this.orders.get(id);
  }
}
