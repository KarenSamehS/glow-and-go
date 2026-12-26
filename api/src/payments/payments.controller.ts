import {
  Body,
  Controller,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiNotFoundResponse,
  ApiPayloadTooLargeResponse,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { minutes, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiIdempotencyKey, IdempotencyKey } from '../orders/idempotency-key';
import {
  SubmitPaymentDto,
  SubmitPaymentFormDto,
  SubmittedPaymentDto,
} from './payments.dto';
import { PaymentsService } from './payments.service';

const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;

@Controller('orders/:number/payments')
@UseGuards(ThrottlerGuard)
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** Sends an InstaPay transfer to be checked. */
  @Post()
  @Throttle({ default: { limit: 10, ttl: minutes(10) } })
  // The file stays in memory and is never written to the server's disk.
  @UseInterceptors(
    FileInterceptor('screenshot', {
      limits: {
        fileSize: MAX_SCREENSHOT_BYTES,
        files: 1,
        fields: 10,
        fieldSize: 1024,
      },
    }),
  )
  @ApiIdempotencyKey('payment')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: SubmitPaymentFormDto })
  @ApiNotFoundResponse({
    description:
      'The order number or the phone is wrong. It does not say which.',
  })
  @ApiConflictResponse({
    description:
      'Nothing is due now, or another payment is already waiting. The message says which.',
  })
  @ApiPayloadTooLargeResponse({ description: 'The image is above 5 MB.' })
  @ApiTooManyRequestsResponse({ description: 'Too many requests. Try later.' })
  submit(
    @Param('number') orderNumber: string,
    @IdempotencyKey() idempotencyKey: string,
    @Body() body: SubmitPaymentDto,
    @UploadedFile() screenshot?: { buffer: Buffer },
  ): Promise<SubmittedPaymentDto> {
    return this.payments.submit(
      orderNumber,
      body,
      idempotencyKey,
      screenshot?.buffer,
    );
  }
}
