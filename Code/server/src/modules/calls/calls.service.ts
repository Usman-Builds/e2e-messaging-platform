import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Call, CallStatus, CallType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { MembershipService } from '../chats/membership.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';
import { ABANDON_TIMEOUT_MS, ACTIVE, RING_TIMEOUT_MS } from './call-rules';

export { ABANDON_TIMEOUT_MS, RING_TIMEOUT_MS };

type DirectCall = Call & { calleeId: number };

/** Call records, and signalling for one-to-one calls, whose media is direct. */
@Injectable()
export class CallsService {
  private readonly bootedAt = Date.now();
  /** When each side of a call last reported in, keyed by call and user. */
  private readonly seen = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly membership: MembershipService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
  ) {}

  async start(userId: number, conversationId: number, type: CallType) {
    const mine = await this.membership.require(userId, conversationId);
    if (mine.conversation.type !== 'DIRECT') {
      throw new BadRequestException('Calls are available in one-to-one chats');
    }
    await this.membership.assertCanPost(mine);
    const calleeId = (await this.membership.memberIds(conversationId)).find(
      (id) => id !== userId,
    )!;
    const busy = await this.prisma.call.count({
      where: {
        status: { in: ACTIVE },
        OR: [
          { group: false, callerId: { in: [userId, calleeId] } },
          { group: false, calleeId: { in: [userId, calleeId] } },
          {
            members: {
              some: {
                userId: { in: [userId, calleeId] },
                joinedAt: { not: null },
                leftAt: null,
              },
            },
          },
        ],
      },
    });
    if (busy) throw new BadRequestException('Line is busy');
    const call = await this.prisma.call.create({
      data: { conversationId, callerId: userId, calleeId, type },
    });
    this.realtime.emitToUser(calleeId, 'call:incoming', call);
    await this.notifications.notify(calleeId, 'CALL', {
      chatId: conversationId,
      callId: call.id,
      userId,
    });
    return call;
  }

  async history(userId: number) {
    const calls = await this.prisma.call.findMany({
      where: {
        OR: [
          { callerId: userId },
          { calleeId: userId },
          { members: { some: { userId } } },
        ],
      },
      orderBy: { startedAt: 'desc' },
      take: 100,
    });
    // a group call has no single other side: the client names it by its chat
    const other = (c: Call) =>
      c.group ? undefined : c.callerId === userId ? c.calleeId! : c.callerId;
    const views = await this.access.userViews(
      userId,
      calls.map(other).filter((id) => id !== undefined),
    );
    return calls.map((c) => ({
      ...c,
      direction: c.callerId === userId ? 'outgoing' : 'incoming',
      peer: views.get(other(c)!),
    }));
  }

  private async find(userId: number, callId: number) {
    const call = await this.prisma.call.findFirst({
      where: { id: callId, group: false },
    });
    if (!call || (call.callerId !== userId && call.calleeId !== userId)) {
      throw new NotFoundException('Call not found');
    }
    return call as DirectCall;
  }

  private async transition(
    call: DirectCall,
    from: CallStatus[],
    data: { status: CallStatus; answeredAt?: Date; endedAt?: Date },
  ) {
    const { count } = await this.prisma.call.updateMany({
      where: { id: call.id, status: { in: from } },
      data,
    });
    if (!count) throw new BadRequestException('The call has already changed');
    if (!ACTIVE.includes(data.status)) {
      this.seen.delete(`${call.id}:${call.callerId}`);
      this.seen.delete(`${call.id}:${call.calleeId}`);
    }
    const updated = { ...call, ...data };
    this.realtime.emitToUsers(
      [call.callerId, call.calleeId],
      'call:update',
      updated,
    );
    return updated;
  }

  async answer(userId: number, callId: number) {
    const call = await this.find(userId, callId);
    if (call.calleeId !== userId) {
      throw new ForbiddenException('Only the person called can answer');
    }
    return this.transition(call, ['RINGING'], {
      status: 'ONGOING',
      answeredAt: new Date(),
    });
  }

  async reject(userId: number, callId: number) {
    const call = await this.find(userId, callId);
    if (call.calleeId !== userId) {
      throw new ForbiddenException('Only the person called can reject');
    }
    return this.transition(call, ['RINGING'], {
      status: 'REJECTED',
      endedAt: new Date(),
    });
  }

  async end(userId: number, callId: number) {
    const call = await this.find(userId, callId);
    return this.transition(call, ACTIVE, {
      status: call.status === 'RINGING' ? 'MISSED' : 'ENDED',
      endedAt: new Date(),
    });
  }

  async expireUnanswered() {
    const calls = await this.prisma.call.findMany({
      where: {
        group: false,
        status: 'RINGING',
        startedAt: { lt: new Date(Date.now() - RING_TIMEOUT_MS) },
      },
    });
    for (const call of calls as DirectCall[]) {
      await this.transition(call, ['RINGING'], {
        status: 'MISSED',
        endedAt: new Date(),
      }).catch(() => undefined);
    }
  }

  async alive(userId: number, callId: number) {
    const call = await this.find(userId, callId);
    if (ACTIVE.includes(call.status)) {
      this.seen.set(`${callId}:${userId}`, Date.now());
    }
  }

  /**
   * Ends answered calls that a side has dropped without hanging up (closed tab,
   * crash, lost network), which would otherwise keep both lines busy for good.
   */
  async expireAbandoned(now = Date.now()) {
    const calls = await this.prisma.call.findMany({
      where: { group: false, status: 'ONGOING' },
    });
    for (const call of calls as DirectCall[]) {
      const keys = [call.callerId, call.calleeId].map(
        (id) => `${call.id}:${id}`,
      );
      // after a restart nothing has been seen yet, so allow a full timeout
      const since = Math.max(call.answeredAt?.getTime() ?? 0, this.bootedAt);
      if (
        keys.every(
          (k) => now - (this.seen.get(k) ?? since) < ABANDON_TIMEOUT_MS,
        )
      ) {
        continue;
      }
      await this.transition(call, ['ONGOING'], {
        status: 'ENDED',
        endedAt: new Date(),
      }).catch(() => undefined);
    }
  }

  /** Relays an (encrypted) WebRTC offer, answer or ICE candidate. */
  async signal(userId: number, callId: number, data: unknown) {
    const call = await this.find(userId, callId);
    if (!ACTIVE.includes(call.status)) {
      throw new BadRequestException('The call is over');
    }
    const peer = call.callerId === userId ? call.calleeId : call.callerId;
    this.realtime.emitToUser(peer, 'call:signal', {
      callId,
      from: userId,
      data,
    });
  }
}
