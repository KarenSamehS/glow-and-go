import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { minutes, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { AdminOnly } from './admin-only';
import { AuthService } from './auth.service';
import type { AdminRequest } from './jwt.strategy';
import { AccessTokenDto, LoginDto } from './login.dto';

const REFRESH_COOKIE = 'admin_refresh';

const COOKIE_OPTIONS: CookieOptions = {
  // Scripts on the page cannot read it, and other sites cannot send it.
  httpOnly: true,
  sameSite: 'strict',
  // Never over plain http. Chrome, Edge and Firefox allow it on localhost.
  secure: true,
  path: '/api/v1/admin/auth',
};

@Controller('admin/auth')
@UseGuards(ThrottlerGuard)
@ApiTooManyRequestsResponse({ description: 'Too many requests. Try later.' })
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Logs in. The refresh token comes back in a cookie, for 7 days. */
  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: minutes(15) } })
  @ApiUnauthorizedResponse({
    description: 'The email or the password is wrong. It does not say which.',
  })
  async login(
    @Body() body: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AccessTokenDto> {
    const { accessToken, refreshToken, expiresAt } =
      await this.auth.login(body);
    response.cookie(REFRESH_COOKIE, refreshToken, {
      ...COOKIE_OPTIONS,
      expires: expiresAt,
    });
    return { accessToken };
  }

  /** Gives a new access token, using the cookie from the login. */
  @Post('refresh')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: minutes(1) } })
  @ApiUnauthorizedResponse({ description: 'Log in again.' })
  async refresh(@Req() request: Request): Promise<AccessTokenDto> {
    const cookies = request.cookies as Record<string, unknown>;
    return { accessToken: await this.auth.refresh(cookies[REFRESH_COOKIE]) };
  }

  /** Logs out this device only. Other devices stay logged in. */
  @Post('logout')
  @HttpCode(204)
  @AdminOnly()
  async logout(
    @Req() request: AdminRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(request.user.sessionId);
    response.clearCookie(REFRESH_COOKIE, COOKIE_OPTIONS);
  }
}
