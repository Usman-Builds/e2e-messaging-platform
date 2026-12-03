import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { IoAdapter } from '@nestjs/platform-socket.io';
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
  app.enableCors({
    origin,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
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
