import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { NextFunction, Request, Response } from 'express';
import type { ServerOptions } from 'socket.io';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { ReqResLoggerInterceptor } from './common/interceptors/logger.interceptor';

class CorsIoAdapter extends IoAdapter {
  constructor(
    app: INestApplication,
    private readonly origin: string,
  ) {
    super(app);
  }

  createIOServer(port: number, options?: ServerOptions) {
    return super.createIOServer(port, {
      ...options,
      cors: { origin: this.origin, credentials: true },
    });
  }
}

/** Shared by `main.ts` and the end-to-end tests. */
export function setupApp(app: NestExpressApplication) {
  const origin = process.env.FRONTEND_URL || 'http://localhost:3000';
  const production = process.env.NODE_ENV === 'production';
  // behind the host's proxy the client address, used for rate limits, is forwarded
  app.set(
    'trust proxy',
    Number(process.env.TRUST_PROXY ?? (production ? 1 : 0)),
  );
  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'",
    );
    res.setHeader('Cache-Control', 'no-store');
    if (production) {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      );
    }
    next();
  });
  app.enableCors({
    origin,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    // the web app is on another origin: without this the browser asks leave
    // before nearly every request, which doubles the wait
    maxAge: 86400,
  });
  app.useBodyParser('json', { limit: '1mb' });
  app.useWebSocketAdapter(new CorsIoAdapter(app, origin));
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new ReqResLoggerInterceptor());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.enableShutdownHooks();
}
