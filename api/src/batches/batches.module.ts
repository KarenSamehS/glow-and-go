import { Module } from '@nestjs/common';
import { BatchCostsController } from './batch-costs.controller';
import { BatchCostsService } from './batch-costs.service';
import { BatchesController } from './batches.controller';
import { BatchesService } from './batches.service';

@Module({
  controllers: [BatchesController, BatchCostsController],
  providers: [BatchesService, BatchCostsService],
})
export class BatchesModule {}
