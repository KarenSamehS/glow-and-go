import { ValidateIf } from 'class-validator';

/**
 * For a field that changes only if it is sent. Unlike IsOptional, it refuses
 * null, which would empty a field that must have a value.
 */
export function MayBeLeftOut(): PropertyDecorator {
  return ValidateIf((_object, value) => value !== undefined);
}
