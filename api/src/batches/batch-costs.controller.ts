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
  BatchProfitDto,
  ChangeWeightChargeDto,
  CreateWeightChargeDto,
  SaveSheinOrderDto,
  SaveSheinOrderItemsDto,
  SheinOrderIdDto,
  SheinOrderItemIdDto,
  WeightChargeIdDto,
} from './batch-costs.dto';
import { BatchCostsService } from './batch-costs.service';
import { BatchIdDto } from './batches.dto';

/**
 * What a batch cost and earned, for Karen only. Every change answers with the
 * whole batch worked out again.
 */
@Controller('admin/batches/:id')
@AdminOnly()
@ApiNotFoundResponse({ description: 'The batch does not have this.' })
export class BatchCostsController {
  constructor(private readonly costs: BatchCostsService) {}

  /** Shows every item with its prices, the weight charges and the profit. */
  @Get('profit')
  profit(@Param() { id }: BatchIdDto): Promise<BatchProfitDto> {
    return this.costs.profit(id);
  }

  /** Adds an empty SHEIN order. The rate can be typed later. */
  @Post('shein-orders')
  async createSheinOrder(
    @Param() { id }: BatchIdDto,
    @Body() body: SaveSheinOrderDto,
  ): Promise<BatchProfitDto> {
    await this.costs.createSheinOrder(id, body);
    return this.costs.profit(id);
  }

  @Patch('shein-orders/:sheinOrderId')
  async updateSheinOrder(
    @Param() { id, sheinOrderId }: SheinOrderIdDto,
    @Body() body: SaveSheinOrderDto,
  ): Promise<BatchProfitDto> {
    await this.costs.updateSheinOrder(id, sheinOrderId, body);
    return this.costs.profit(id);
  }

  @Delete('shein-orders/:sheinOrderId')
  @ApiConflictResponse({ description: 'It still has items.' })
  async deleteSheinOrder(
    @Param() { id, sheinOrderId }: SheinOrderIdDto,
  ): Promise<BatchProfitDto> {
    await this.costs.deleteSheinOrder(id, sheinOrderId);
    return this.costs.profit(id);
  }

  /**
   * Puts items in the SHEIN order, sets what was paid for them, or both: all of
   * them, or none if one is refused. An item in another one moves here.
   */
  @Post('shein-orders/:sheinOrderId/items')
  @HttpCode(200)
  @ApiConflictResponse({
    description: 'An item is in another batch, or its deposit is not paid.',
  })
  async saveItems(
    @Param() { id, sheinOrderId }: SheinOrderIdDto,
    @Body() { items }: SaveSheinOrderItemsDto,
  ): Promise<BatchProfitDto> {
    await this.costs.saveItems(id, sheinOrderId, items);
    return this.costs.profit(id);
  }

  /** Takes an item out of the SHEIN order and empties what was paid for it. */
  @Delete('shein-orders/:sheinOrderId/items/:itemId')
  async takeItemOut(
    @Param() { id, sheinOrderId, itemId }: SheinOrderItemIdDto,
  ): Promise<BatchProfitDto> {
    await this.costs.takeItemOut(id, sheinOrderId, itemId);
    return this.costs.profit(id);
  }

  /** Adds a weight charge to the ones the batch already has. */
  @Post('weight-charges')
  async addWeightCharge(
    @Param() { id }: BatchIdDto,
    @Body() body: CreateWeightChargeDto,
  ): Promise<BatchProfitDto> {
    await this.costs.addWeightCharge(id, body);
    return this.costs.profit(id);
  }

  @Patch('weight-charges/:chargeId')
  async updateWeightCharge(
    @Param() { id, chargeId }: WeightChargeIdDto,
    @Body() body: ChangeWeightChargeDto,
  ): Promise<BatchProfitDto> {
    await this.costs.updateWeightCharge(id, chargeId, body);
    return this.costs.profit(id);
  }

  /** Deletes a weight charge that was added by mistake. */
  @Delete('weight-charges/:chargeId')
  async deleteWeightCharge(
    @Param() { id, chargeId }: WeightChargeIdDto,
  ): Promise<BatchProfitDto> {
    await this.costs.deleteWeightCharge(id, chargeId);
    return this.costs.profit(id);
  }
}
