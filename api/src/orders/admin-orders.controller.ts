import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiNotFoundResponse } from '@nestjs/swagger';
import { AdminOnly } from '../auth/admin-only';
import {
  AdminOrderDto,
  AdminOrderListDto,
  ListOrdersDto,
  OrderIdDto,
} from './admin-orders.dto';
import { AdminOrdersService } from './admin-orders.service';

@Controller('admin/orders')
@AdminOnly()
export class AdminOrdersController {
  constructor(private readonly orders: AdminOrdersService) {}

  /** Lists orders, newest first, 20 to a page. */
  @Get()
  list(@Query() filters: ListOrdersDto): Promise<AdminOrderListDto> {
    return this.orders.list(filters);
  }

  /** Opens one order, with its items and history. */
  @Get(':id')
  @ApiNotFoundResponse({ description: 'There is no order with this id.' })
  get(@Param() { id }: OrderIdDto): Promise<AdminOrderDto> {
    return this.orders.get(id);
  }
}
