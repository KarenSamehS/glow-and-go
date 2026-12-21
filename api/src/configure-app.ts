import type { INestApplication } from '@nestjs/common';

/** Settings shared by the real server (main.ts) and the API tests. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api/v1');
}
