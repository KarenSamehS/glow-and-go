import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import type { PrismaClient } from '../src/generated/prisma/client';
import { ADMIN, createAdmin, JWT_SECRET, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';

const AUTH = '/api/v1/admin/auth';
const ORDERS = '/api/v1/admin/orders';
const UNAUTHORIZED = { statusCode: 401, message: 'Unauthorized' };

describe('Admin login (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let url: string;
  let visitors = 0;

  beforeAll(async () => {
    ({ url, prisma } = await createTestDatabase('auth'));
    await createAdmin(prisma);
    process.env.TRUSTED_PROXIES = '1';
    app = await startTestApp(url);
  });

  beforeEach(async () => {
    await prisma.adminSession.deleteMany();
  });

  afterAll(async () => {
    delete process.env.TRUSTED_PROXIES;
    await app.close();
    await prisma.$disconnect();
  });

  /** Every request is a new visitor, unless the test names one. */
  function post(path: string, visitor = newVisitor()) {
    return request(app.getHttpServer())
      .post(`${AUTH}${path}`)
      .set('X-Forwarded-For', visitor);
  }
  function newVisitor() {
    visitors++;
    return `10.0.0.${visitors}`;
  }
  const openOrders = (token: string) =>
    request(app.getHttpServer())
      .get(ORDERS)
      .set('Authorization', `Bearer ${token}`);

  /** Logs in and returns both tokens, and the cookie as it was set. */
  async function login() {
    const response = await post('/login').send(ADMIN).expect(200);
    const setCookie = response.get('Set-Cookie')?.[0] ?? '';
    const { accessToken } = response.body as { accessToken: string };
    return { accessToken, setCookie, cookie: setCookie.split(';')[0] };
  }

  describe('login', () => {
    it('gives an access token that opens the admin endpoints', async () => {
      const { accessToken } = await login();
      await openOrders(accessToken).expect(200);
    });

    it('keeps the refresh token in a protected cookie for 7 days', async () => {
      const response = await post('/login').send(ADMIN).expect(200);
      expect(Object.keys(response.body as object)).toEqual(['accessToken']);
      const cookies = response.get('Set-Cookie') ?? [];
      expect(cookies).toHaveLength(1);
      expect(cookies[0]).toMatch(/^admin_refresh=[\w-]{43};/);
      expect(cookies[0]).toContain('; HttpOnly');
      expect(cookies[0]).toContain('; Secure');
      expect(cookies[0]).toContain('; SameSite=Strict');
      expect(cookies[0]).toContain(`; Path=${AUTH}`);
      const expires = Date.parse(/Expires=([^;]+)/.exec(cookies[0])?.[1] ?? '');
      const days = (expires - Date.now()) / (24 * 60 * 60 * 1000);
      expect(days).toBeGreaterThan(6.99);
      expect(days).toBeLessThanOrEqual(7);
    });

    it('saves the refresh token only as a hash', async () => {
      const { cookie } = await login();
      const session = await prisma.adminSession.findFirstOrThrow();
      expect(session.refreshTokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(cookie).not.toContain(session.refreshTokenHash);
    });

    it('accepts the email in capitals or with spaces around it', async () => {
      await post('/login')
        .send({ ...ADMIN, email: ' Owner@Example.com ' })
        .expect(200);
    });

    it('gives the same answer whether the email or password is wrong', async () => {
      for (const wrong of [
        { email: 'someone@example.com' },
        { password: 'wrong-password' },
        { password: ADMIN.password.toUpperCase() },
        { password: `${ADMIN.password} ` },
      ]) {
        const response = await post('/login')
          .send({ ...ADMIN, ...wrong })
          .expect(401, {
            statusCode: 401,
            error: 'Unauthorized',
            message: 'The email or the password is wrong.',
          });
        expect(response.get('Set-Cookie')).toBeUndefined();
      }
      expect(await prisma.adminSession.count()).toBe(0);
    });

    it.each([
      ['no body', {}],
      ['no password', { email: ADMIN.email }],
      ['an empty password', { ...ADMIN, password: '' }],
      ['a search instead of an email', { ...ADMIN, email: { not: '' } }],
      ['an email PostgreSQL cannot store', { ...ADMIN, email: 'a\0@b' }],
      ['an unknown field', { ...ADMIN, role: 'admin' }],
    ])('refuses %s', async (_name, body) => {
      await post('/login').send(body).expect(400);
    });
  });

  describe('access tokens', () => {
    const sign = async (
      options: { secret?: string; audience?: string; expiresIn?: number } = {},
    ) => {
      await login();
      const { id } = await prisma.adminSession.findFirstOrThrow();
      return new JwtService().signAsync(
        { sessionId: id },
        { secret: JWT_SECRET, audience: 'admin', expiresIn: 60, ...options },
      );
    };

    it('lasts 15 minutes', async () => {
      const { accessToken } = await login();
      const { iat, exp } = new JwtService().decode<{
        iat: number;
        exp: number;
      }>(accessToken);
      expect(exp - iat).toBe(15 * 60);
    });

    it('accepts one signed the right way', async () => {
      await openOrders(await sign()).expect(200);
    });

    it.each([
      ['signed with another secret', { secret: 'x'.repeat(32) }],
      ['for a customer', { audience: 'customer' }],
      ['that ran out', { expiresIn: -1 }],
    ])('refuses one %s', async (_name, options) => {
      await openOrders(await sign(options)).expect(401, UNAUTHORIZED);
    });

    it('refuses one that is not signed', async () => {
      const [, payload] = (await sign()).split('.');
      const header = Buffer.from('{"alg":"none","typ":"JWT"}');
      await openOrders(`${header.toString('base64url')}.${payload}.`).expect(
        401,
        UNAUTHORIZED,
      );
    });

    it('refuses the refresh token in its place', async () => {
      const { cookie } = await login();
      await openOrders(cookie.split('=')[1]).expect(401, UNAUTHORIZED);
    });
  });

  describe('refresh', () => {
    it('gives a new access token that works', async () => {
      const { cookie } = await login();
      const { body } = (await post('/refresh')
        .set('Cookie', cookie)
        .expect(200)) as { body: { accessToken: string } };
      await openOrders(body.accessToken).expect(200);
    });

    it('refuses a missing or made-up cookie', async () => {
      await login();
      await post('/refresh').expect(401, UNAUTHORIZED);
      for (const value of ['', 'made-up', 'j:{"not":""}']) {
        await post('/refresh')
          .set('Cookie', `admin_refresh=${encodeURIComponent(value)}`)
          .expect(401, UNAUTHORIZED);
      }
    });

    it('stops after the 7 days, for both tokens', async () => {
      const { accessToken, cookie } = await login();
      await prisma.adminSession.updateMany({
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await post('/refresh').set('Cookie', cookie).expect(401);
      await openOrders(accessToken).expect(401);
    });
  });

  describe('logout', () => {
    it('ends this login at once, and leaves other devices alone', async () => {
      const phone = await login();
      const laptop = await login();
      const response = await post('/logout')
        .set('Authorization', `Bearer ${phone.accessToken}`)
        .set('Cookie', phone.cookie)
        .expect(204);
      expect(response.get('Set-Cookie')?.[0]).toMatch(
        /^admin_refresh=; Path=\/api\/v1\/admin\/auth; Expires=Thu, 01 Jan 1970/,
      );

      await openOrders(phone.accessToken).expect(401);
      await post('/refresh').set('Cookie', phone.cookie).expect(401);
      await openOrders(laptop.accessToken).expect(200);
      await post('/refresh').set('Cookie', laptop.cookie).expect(200);
    });
  });

  describe('request limits', () => {
    it('stops one visitor after 10 logins, right or wrong', async () => {
      const visitor = newVisitor();
      for (let i = 0; i < 10; i++) {
        await post('/login', visitor)
          .send({ ...ADMIN, password: 'wrong-password' })
          .expect(401);
      }
      await post('/login', visitor).send(ADMIN).expect(429);
      await post('/login').send(ADMIN).expect(200);
    });
  });

  // Reads the endpoints from Swagger, so one added later is checked too.
  it('refuses every admin endpoint without a token', async () => {
    const { body } = (await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200)) as { body: { paths: Record<string, object> } };
    const endpoints = Object.entries(body.paths)
      .flatMap(([path, methods]) =>
        Object.keys(methods).map((method) => `${method} ${path}`),
      )
      .filter((endpoint) => endpoint.includes('/admin/'))
      .filter((endpoint) => !/\/auth\/(login|refresh)$/.test(endpoint));
    expect(endpoints).toEqual(
      expect.arrayContaining([
        `post ${AUTH}/logout`,
        `get ${ORDERS}`,
        `get ${ORDERS}/{id}`,
        'get /api/v1/admin/exchange-rates',
        'post /api/v1/admin/exchange-rates',
        `post ${ORDERS}/{id}/confirm-price`,
        'get /api/v1/admin/batches/{id}/shopping-list',
      ]),
    );
    for (const endpoint of endpoints) {
      const [method, path] = endpoint.split(' ');
      const response = await request(app.getHttpServer())
        [method as 'get' | 'post' | 'patch'](path.replace(/\{\w+\}/g, '1'))
        .set('X-Forwarded-For', newVisitor());
      expect([endpoint, response.status]).toEqual([endpoint, 401]);
    }
  });

  it.each([undefined, '', 'x'.repeat(31)])(
    'does not start with %p as its secret',
    async (secret) => {
      if (secret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = secret;
      try {
        await expect(
          Test.createTestingModule({ imports: [AppModule] }).compile(),
        ).rejects.toThrow('JWT_SECRET must be set');
      } finally {
        process.env.JWT_SECRET = JWT_SECRET;
      }
    },
  );
});
