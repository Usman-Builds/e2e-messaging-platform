import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';

/** Logs method, path and timing only: bodies and query strings carry secrets. */
@Injectable()
export class ReqResLoggerInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const started = Date.now();
    const { method, path } = context.switchToHttp().getRequest();
    return next
      .handle()
      .pipe(
        tap(() =>
          this.logger.log(`${method} ${path} ${Date.now() - started}ms`),
        ),
      );
  }
}
