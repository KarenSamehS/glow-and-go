import { type INestApplication, ValidationPipe } from '@nestjs/common';

/** Settings shared by the real server (main.ts) and the API tests. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      // Refuse fields the endpoint does not know, instead of ignoring them.
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
}
