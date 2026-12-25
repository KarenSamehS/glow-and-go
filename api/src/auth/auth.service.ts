import { createHash, randomBytes } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from 'argon2';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { LoginDto } from './login.dto';

/** Admin tokens say so, so that a Phase 2 customer token can never pass. */
export const TOKEN_AUDIENCE = 'admin';

export interface TokenPayload {
  sessionId: number;
}

const SESSION_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface NewLogin {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
}

/** Each login is a row in admin_sessions, so one device can be logged out. */
@Injectable()
export class AuthService {
  /** The hash of a random password that nobody knows. See `login`. */
  private readonly unusableHash = hash(randomBytes(32));

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async login({ email, password }: LoginDto): Promise<NewLogin> {
    const admin = await this.prisma.adminUser.findUnique({
      where: { email: email.toLowerCase() },
    });
    // A password is always checked, even for an unknown email. Otherwise the
    // quicker answer would tell a stranger which email is right.
    const isRight = await verify(
      admin?.passwordHash ?? (await this.unusableHash),
      password,
    );
    if (!admin || !isRight) {
      throw new UnauthorizedException('The email or the password is wrong.');
    }

    const refreshToken = randomBytes(32).toString('base64url');
    const session = await this.prisma.adminSession.create({
      data: {
        adminId: admin.id,
        refreshTokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS),
      },
    });
    return {
      accessToken: await this.newAccessToken(session.id),
      refreshToken,
      expiresAt: session.expiresAt,
    };
  }

  /** Gives a new access token. The login still ends when it was going to. */
  async refresh(refreshToken: unknown): Promise<string> {
    const session =
      typeof refreshToken === 'string'
        ? await this.findActiveSession({
            refreshTokenHash: hashToken(refreshToken),
          })
        : null;
    if (!session) throw new UnauthorizedException();
    return this.newAccessToken(session.id);
  }

  /** Ends one login. Its access and refresh tokens stop working at once. */
  async logout(sessionId: number): Promise<void> {
    await this.prisma.adminSession.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });
  }

  findActiveSession(
    where: Pick<Prisma.AdminSessionWhereInput, 'id' | 'refreshTokenHash'>,
  ) {
    return this.prisma.adminSession.findFirst({
      where: { ...where, revokedAt: null, expiresAt: { gt: new Date() } },
      include: { admin: true },
    });
  }

  private newAccessToken(sessionId: number): Promise<string> {
    const payload: TokenPayload = { sessionId };
    return this.jwt.signAsync(payload);
  }
}

/**
 * Only the hash is saved, so a copy of the database cannot be used to log in.
 * The token is long and random, so it needs no slow hash like a password does.
 */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
