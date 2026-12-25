import {
  applyDecorators,
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiHeader, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { isUUID } from 'class-validator';
import type { Request } from 'express';

const HEADER = 'Idempotency-Key';

/** The UUID that marks repeats of one request. Refuses a request without it. */
export const IdempotencyKey = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const key = context.switchToHttp().getRequest<Request>().get(HEADER);
    if (!isUUID(key)) {
      throw new BadRequestException(`The ${HEADER} header must be a UUID.`);
    }
    return key as string;
  },
);

export const ApiIdempotencyKey = () =>
  applyDecorators(
    ApiHeader({
      name: HEADER,
      required: true,
      description:
        'A new random UUID for each order, sent again unchanged if the request is repeated. A repeat returns the first order instead of making another.',
      example: '3f0c8a52-6d0b-4c1e-9b7a-2f5d8e1a4c63',
    }),
    ApiUnprocessableEntityResponse({
      description: 'This key was already used for a different order.',
    }),
  );
