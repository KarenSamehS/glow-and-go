import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiConflictResponse, ApiNotFoundResponse } from '@nestjs/swagger';
import { AdminOnly } from '../auth/admin-only';
import {
  AddOrdersDto,
  BatchDto,
  BatchIdDto,
  ChangeBatchDto,
  CreateBatchDto,
  ShoppingListDto,
} from './batches.dto';
import { BatchesService } from './batches.service';

const NOT_FOUND = { description: 'There is no batch with this id.' };

@Controller('admin/batches')
@AdminOnly()
export class BatchesController {
  constructor(private readonly batches: BatchesService) {}

  /** Lists every batch, the latest ordering date first. */
  @Get()
  list(): Promise<BatchDto[]> {
    return this.batches.list();
  }

  @Post()
  create(@Body() body: CreateBatchDto): Promise<BatchDto> {
    return this.batches.create(body);
  }

  @Patch(':id')
  @ApiNotFoundResponse(NOT_FOUND)
  update(
    @Param() { id }: BatchIdDto,
    @Body() body: ChangeBatchDto,
  ): Promise<BatchDto> {
    return this.batches.update(id, body);
  }

  /**
   * Deletes the batch with its costs and notes, but never its orders. Paid ones
   * that are not bought yet join the next open batch.
   */
  @Delete(':id')
  @HttpCode(204)
  @ApiNotFoundResponse(NOT_FOUND)
  async delete(@Param() { id }: BatchIdDto): Promise<void> {
    await this.batches.delete(id);
  }

  /** Puts orders in the batch: all of them, or none if one cannot move. */
  @Post(':id/orders')
  @HttpCode(200)
  @ApiNotFoundResponse({ description: 'There is no such batch or order.' })
  @ApiConflictResponse({
    description: 'The batch is not open, or SHEIN already has an order.',
  })
  addOrders(
    @Param() { id }: BatchIdDto,
    @Body() { orderIds }: AddOrdersDto,
  ): Promise<BatchDto> {
    return this.batches.addOrders(id, orderIds);
  }

  /** Everything to buy from SHEIN for this batch. */
  @Get(':id/shopping-list')
  @ApiNotFoundResponse(NOT_FOUND)
  shoppingList(@Param() { id }: BatchIdDto): Promise<ShoppingListDto> {
    return this.batches.shoppingList(id);
  }
}
