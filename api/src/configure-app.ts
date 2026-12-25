import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

/** Settings shared by the real server (main.ts) and the API tests. */
export function configureApp(app: NestExpressApplication): void {
  app.set('trust proxy', trustedProxies());
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // The owner's dashboard shows payment screenshots from Cloudinary, or
          // as data: when they are kept in a folder.
          imgSrc: ["'self'", 'data:', 'https://*.cloudinary.com'],
        },
      },
    }),
  );
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      // Refuse fields the endpoint does not know, instead of ignoring them.
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('Glow & Go API')
    .setDescription('Money is always text in EGP or AED, such as "1320.00".')
    .setVersion('1')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, () =>
    SwaggerModule.createDocument(app, config),
  );
}

/**
 * How many proxies stand between visitors and the API.
 *
 * Request limits count each visitor's address. Too low, and all visitors share
 * the proxy's address and one limit. Too high, and a visitor can make up an
 * address and escape the limit. So it is 0 unless the host's number is known.
 */
function trustedProxies(): number {
  const value = process.env.TRUSTED_PROXIES ?? '0';
  if (!/^[0-9]$/.test(value)) {
    throw new Error('TRUSTED_PROXIES must be a whole number from 0 to 9.');
  }
  return Number(value);
}
