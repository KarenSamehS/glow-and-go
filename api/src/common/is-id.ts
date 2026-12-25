import { applyDecorators } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

/** Accepts a database id from a web address, where everything is text. */
export function IsId(): PropertyDecorator {
  return applyDecorators(
    Type(() => Number),
    IsInt(),
    Min(1),
    // The largest PostgreSQL INTEGER.
    Max(2_147_483_647),
  );
}
