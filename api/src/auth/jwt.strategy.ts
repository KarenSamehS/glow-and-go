import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { AdminRole } from '../generated/prisma/enums';
import { AuthService, TOKEN_AUDIENCE, type TokenPayload } from './auth.service';
import { jwtSecret } from './jwt-secret';

/** The admin who sent a request, and the login they are using. */
export interface CurrentAdmin {
  id: number;
  role: AdminRole;
  sessionId: number;
}

/** A request that passed @AdminOnly(). */
export interface AdminRequest extends Request {
  user: CurrentAdmin;
}

/** Checks the access token. What it returns becomes `request.user`. */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly auth: AuthService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: jwtSecret(),
      algorithms: ['HS256'],
      audience: TOKEN_AUDIENCE,
    });
  }

  /** Runs only once the token's signature, audience and time are right. */
  async validate({ sessionId }: TokenPayload): Promise<CurrentAdmin> {
    // Asking the database each time makes a logout count at once, instead of
    // when the token runs out.
    const session = await this.auth.findActiveSession({ id: sessionId });
    if (!session) throw new UnauthorizedException();
    return { id: session.adminId, role: session.admin.role, sessionId };
  }
}
