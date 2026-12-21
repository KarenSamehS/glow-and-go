import type { Server } from 'node:http';
import type { ExecutionContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { AdminGuard, type AdminRequest } from '../src/auth/admin.guard';
import { configureApp } from '../src/configure-app';

/**
 * Starts the API against one database.
 *
 * With `adminId`, every request counts as that admin. Without it, the real
 * AdminGuard is used.
 */
export async function startTestApp(
  databaseUrl: string,
  { adminId }: { adminId?: number } = {},
): Promise<NestExpressApplication<Server>> {
  process.env.DATABASE_URL = databaseUrl;
  const builder = Test.createTestingModule({ imports: [AppModule] });
  if (adminId !== undefined) {
    builder.overrideGuard(AdminGuard).useValue({
      canActivate(context: ExecutionContext) {
        context.switchToHttp().getRequest<AdminRequest>().adminId = adminId;
        return true;
      },
    });
  }
  const module = await builder.compile();
  const app = module.createNestApplication<NestExpressApplication<Server>>();
  configureApp(app);
  await app.init();
  return app;
}
