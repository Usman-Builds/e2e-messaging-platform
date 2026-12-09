import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Device } from '@prisma/client';

export interface AuthUser {
  id: number;
  email: string;
  sid: string;
  /** as read with the session for this request; never kept beyond it */
  device?: Device;
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser =>
    ctx.switchToHttp().getRequest().user,
);
