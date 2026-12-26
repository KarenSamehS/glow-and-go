import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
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
import { AdminOrderDto, OrderIdDto } from '../orders/admin-orders.dto';
import { AdminOrdersService } from '../orders/admin-orders.service';
import { ApiIdempotencyKey, IdempotencyKey } from '../orders/idempotency-key';
import {
  AdminPaymentDto,
  AdminPaymentListDto,
  ConfirmPaymentDto,
  CreateRefundDto,
  DeleteOrderDto,
  ListPaymentsDto,
  PaymentIdDto,
  RecordPaymentDto,
  RejectPaymentDto,
  ReopenPaymentDto,
  ScreenshotDto,
} from './payments.dto';
import { PaymentsService } from './payments.service';

const NOT_FOUND = { description: 'There is no payment with this id.' };
const CONFLICT = {
  description: 'This cannot be done now. The message says why.',
};

@Controller('admin')
@AdminOnly()
export class AdminPaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly orders: AdminOrdersService,
  ) {}

  /** Lists payments, the ones waiting to be checked first, 20 to a page. */
  @Get('payments')
  list(@Query() filters: ListPaymentsDto): Promise<AdminPaymentListDto> {
    return this.payments.list(filters);
  }

  /** Gives a link to the screenshot that works for a few minutes. */
  @Get('payments/:id/screenshot')
  @ApiNotFoundResponse({
    description: 'There is no payment with this id, or it has no screenshot.',
  })
  screenshot(@Param() { id }: PaymentIdDto): Promise<ScreenshotDto> {
    return this.payments.screenshot(id);
  }

  /** Confirms the amount that arrived in InstaPay. */
  @Post('payments/:id/confirm')
  @HttpCode(200)
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse(CONFLICT)
  confirm(
    @Param() { id }: PaymentIdDto,
    @Body() { confirmedEgp }: ConfirmPaymentDto,
    @Req() request: AdminRequest,
  ): Promise<AdminPaymentDto> {
    return this.payments.confirm(id, confirmedEgp, request.user.id);
  }

  /** Rejects a payment. The customer sees the note and can send it again. */
  @Post('payments/:id/reject')
  @HttpCode(200)
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse(CONFLICT)
  reject(
    @Param() { id }: PaymentIdDto,
    @Body() { note }: RejectPaymentDto,
    @Req() request: AdminRequest,
  ): Promise<AdminPaymentDto> {
    return this.payments.reject(id, note, request.user.id);
  }

  /** Undoes a mistaken confirm or reject. */
  @Post('payments/:id/reopen')
  @HttpCode(200)
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse(CONFLICT)
  reopen(
    @Param() { id }: PaymentIdDto,
    @Body() { note }: ReopenPaymentDto,
    @Req() request: AdminRequest,
  ): Promise<AdminPaymentDto> {
    return this.payments.reopen(id, note, request.user.id);
  }

  /**
   * Records a deposit or balance that was paid outside the site. It counts at
   * once, so a deposit also puts the order in the next batch.
   */
  @Post('orders/:id/payments')
  @ApiIdempotencyKey('payment')
  @ApiNotFoundResponse({ description: 'There is no order with this id.' })
  @ApiConflictResponse(CONFLICT)
  @ApiUnprocessableEntityResponse({
    description: 'This key was already used for a different payment.',
  })
  async record(
    @Param() { id }: OrderIdDto,
    @Body() { amountEgp }: RecordPaymentDto,
    @IdempotencyKey() idempotencyKey: string,
    @Req() request: AdminRequest,
  ): Promise<AdminOrderDto> {
    await this.payments.record(id, amountEgp, idempotencyKey, request.user.id);
    return this.orders.get(id);
  }

  /** Records money sent back to the customer by InstaPay. */
  @Post('orders/:id/refunds')
  @ApiNotFoundResponse({ description: 'There is no such order or item.' })
  @ApiConflictResponse(CONFLICT)
  async refund(
    @Param() { id }: OrderIdDto,
    @Body() body: CreateRefundDto,
    @Req() request: AdminRequest,
  ): Promise<AdminOrderDto> {
    await this.payments.refund(id, body, request.user.id);
    return this.orders.get(id);
  }

  /**
   * Deletes a customer order for good, with its items, payments, screenshots
   * and history.
   */
  @Delete('orders/:id')
  @HttpCode(204)
  @ApiNotFoundResponse({ description: 'There is no order with this id.' })
  @ApiConflictResponse({
    description: 'It has a payment or refund, and evenIfPaid was not sent.',
  })
  async deleteOrder(
    @Param() { id }: OrderIdDto,
    @Query() query: DeleteOrderDto,
  ): Promise<void> {
    await this.payments.deleteOrder(id, query);
  }
}
