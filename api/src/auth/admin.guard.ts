import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

/** A request that passed AdminGuard. */
export interface AdminRequest extends Request {
  adminId: number;
}

/**
 * Protects the admin endpoints.
 *
 * There is no login until week 5, so for now it refuses everyone. Week 5
 * replaces the body with the real token check, which must set `adminId`.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  canActivate(_context: ExecutionContext): boolean {
    throw new UnauthorizedException();
  }
}
