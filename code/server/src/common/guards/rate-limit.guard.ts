import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

const LIMIT = 'rateLimit';
const WINDOW_MS = 60_000;

/** How many calls a minute one client may make to a route; default 20. */
export const RateLimit = (perMinute: number) => SetMetadata(LIMIT, perMinute);

/**
 * Fixed-window, in-memory limit per route and per signed-in user, or per client
 * IP where there is none. It guards against bursts, and sits behind the
 * per-account failure counts that stop guessing.
 *
 * AUTH_RATE_LIMIT, if set, replaces every limit: tests raise it.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private hits = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const configured = Number(process.env.AUTH_RATE_LIMIT) || undefined;
    const limit =
      configured ??
      this.reflector.get<number | undefined>(LIMIT, context.getHandler()) ??
      20;
    const who = req.user?.id ? `user:${req.user.id}` : `ip:${req.ip}`;
    const key = `${who}:${context.getClass().name}.${context.getHandler().name}`;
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
