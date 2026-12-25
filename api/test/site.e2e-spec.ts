import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { JWT_SECRET } from './test-app';

const PAGE = '<!doctype html><title>Glow &amp; Go</title>';

describe('The built site (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let folder: string;

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), 'glow-and-go-site-'));
    mkdirSync(join(folder, 'assets'));
    writeFileSync(join(folder, 'index.html'), PAGE);
    writeFileSync(join(folder, 'assets', 'index-abc123.js'), 'let a;');
    process.env.WEB_FOLDER = folder;
    // None of this may need the database, so nothing answers here.
    process.env.DATABASE_URL = 'postgresql://nobody@127.0.0.1:1/none';
    process.env.JWT_SECRET = JWT_SECRET;
    process.env.SCREENSHOT_FOLDER = folder;
    // Made like in main.ts, because @nestjs/serve-static does nothing in an app
    // from @nestjs/testing.
    app = await NestFactory.create<NestExpressApplication<Server>>(AppModule, {
      logger: false,
    });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    delete process.env.WEB_FOLDER;
    await app.close();
    rmSync(folder, { recursive: true });
  });

  const get = (path: string) => request(app.getHttpServer()).get(path);

  it.each([
    '/',
    '/demo',
    '/demo/admin/orders/2',
    '/order',
    '/track/order',
    '/admin/batches/3?tab=profit',
  ])(
    'opens the site at %s, and asks for the newest one each time',
    async (path) => {
      const response = await get(path).expect(200, PAGE);
      expect(response.get('Content-Type')).toMatch('text/html');
      expect(response.get('Cache-Control')).toBe('no-cache');
    },
  );

  it('lets browsers keep the files that change name when they change', async () => {
    const response = await get('/assets/index-abc123.js').expect(200);
    expect(response.get('Cache-Control')).toBe(
      'public, max-age=31536000, immutable',
    );
  });

  it.each(['/assets/index-old.js', '/api/v1/nothing-here', '/api'])(
    'does not answer %s with the site',
    async (path) => {
      const response = await get(path).expect(404);
      expect(response.text).not.toContain('<title>Glow');
    },
  );

  it('still answers as the API', async () => {
    await get('/api/v1/health').expect(200, { status: 'ok' });
  });

  it('sends the security headers with pages and API answers', async () => {
    for (const path of ['/', '/api/v1/health']) {
      const response = await get(path);
      const policy = response.get('Content-Security-Policy');
      expect(policy).toContain("script-src 'self';");
      expect(policy).toContain("frame-ancestors 'self';");
      // Payment screenshots are opened from there, or as data: locally.
      expect(policy).toContain(
        "img-src 'self' data: https://*.cloudinary.com;",
      );
      expect(response.get('Strict-Transport-Security')).toBeDefined();
      expect(response.get('X-Powered-By')).toBeUndefined();
    }
  });
});
