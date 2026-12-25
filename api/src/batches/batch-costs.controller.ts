import {
  Body,
  Controller,
  Delete,
  Get,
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
  SaveCostsDto,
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

  /**
   * Saves the batch's rate, what was paid for its items, or both: all that is
   * sent, or nothing if one item is refused.
   */
  @Patch('costs')
  @ApiConflictResponse({
    description: 'An item is in another batch, or its deposit is not paid.',
  })
  async saveCosts(
    @Param() { id }: BatchIdDto,
    @Body() body: SaveCostsDto,
  ): Promise<BatchProfitDto> {
    await this.costs.saveCosts(id, body);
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
