import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
} from '@nestjs/common';

const WINDOW_MS = 60_000;

/** Fixed-window, in-memory limit per client IP and route. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private hits = new Map<string, { count: number; resetAt: number }>();

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const limit = Number(process.env.AUTH_RATE_LIMIT) || 20;
    const key = `${req.ip}:${context.getHandler().name}`;
    const now = Date.now();
    if (this.hits.size > 10_000) {
      for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
    }
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
      return true;
    }
    if (++entry.count > limit) {
      throw new HttpException('Too many attempts, try again in a minute', 429);
    }
    return true;
  }
}
