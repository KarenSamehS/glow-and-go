import { IsNotEmpty, IsString } from 'class-validator';
import { IsShortText } from '../common/is-short-text';

export class LoginDto {
  /** @example 'admin@example.com' */
  @IsShortText({ max: 320 })
  email: string;

  /** @example 'glow_local_only' */
  @IsString()
  @IsNotEmpty()
  password: string;
}

export class AccessTokenDto {
  /**
   * Send it with every admin request, as "Authorization: Bearer ...". It works
   * for 15 minutes; then ask /admin/auth/refresh for a new one.
   */
  accessToken: string;
}
