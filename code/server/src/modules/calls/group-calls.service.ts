import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Call, CallMember, CallStatus, CallType, Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { MembershipService } from '../chats/membership.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';
import { ABANDON_TIMEOUT_MS, ACTIVE, RING_TIMEOUT_MS } from './call-rules';
import { Sfu } from './sfu';

export type TrackKind = 'audio' | 'video';

interface Published {
  kind: TrackKind;
  mid: string;
  trackName: string;
}

/** A track this person receives: where it arrives, and whose it is. */
interface Pulled {
  mid: string;
  userId: number;
  deviceId: string;
  joinKey: string;
  kind: TrackKind;
  sessionId: string;
  trackName: string;
}

type GroupCall = Call & { members: CallMember[] };

const published = (m: CallMember) => m.published as unknown as Published[];
const pulled = (m: CallMember) => m.pulled as unknown as Pulled[];
const json = (value: unknown) => value as Prisma.InputJsonValue;
const present = (m: CallMember) => !!m.joinedAt && !m.leftAt;

/** What someone's place in a call looks like before and after taking part. */
const vacant = {
  deviceId: null,
  joinKey: null,
  sfuSession: null,
  published: [],
  pulled: [],
  ready: false,
};

/**
 * Calls with more than two people. Media goes through the SFU; this keeps track
 * of who is taking part and arranges for them to receive each other.
 */
@Injectable()
export class GroupCallsService {
  private readonly bootedAt = Date.now();
  private readonly seen = new Map<string, number>();
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly membership: MembershipService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly sfu: Sfu,
    private readonly config: ConfigService,
  ) {}

  get limits() {
    const read = (name: string, fallback: number) =>
      Number(this.config.get(name)) || fallback;
    return {
      participants: read('GROUP_CALL_MAX_PARTICIPANTS', 8),
      minutes: read('GROUP_CALL_MAX_MINUTES', 120),
    };
  }

  settings() {
    return {
      group: this.sfu.configured,
      maxParticipants: this.limits.participants,
      maxMinutes: this.limits.minutes,
    };
  }

  /**
   * Changes to one call happen one at a time. This assumes a single server
   * instance, as the scheduler does.
   */
  private serially<T>(key: string, work: () => Promise<T>): Promise<T> {
    const result = (this.queues.get(key) ?? Promise.resolve()).then(work);
    const settled = result.catch(() => undefined);
    this.queues.set(key, settled);
    void settled.then(() => {
      if (this.queues.get(key) === settled) this.queues.delete(key);
    });
    return result;
  }

  private load(callId: number) {
    return this.prisma.call.findFirst({
      where: { id: callId, group: true },
      include: { members: true },
    });
  }

  private async find(userId: number, callId: number) {
    const call = await this.load(callId);
    if (!call) throw new NotFoundException('Call not found');
    // only present members of the chat may see or take part
    await this.membership.require(userId, call.conversationId);
    return call;
  }

  private view(call: GroupCall) {
    const { members, ...record } = call;
    return {
      ...record,
      participants: members.filter(present).map((m) => ({
        userId: m.userId,
        deviceId: m.deviceId!,
        joinKey: m.joinKey!,
        ready: m.ready,
        kinds: published(m).map((t) => t.kind),
      })),
      declined: members.filter((m) => m.declined).map((m) => m.userId),
    };
  }

  private async broadcast(callId: number, also: number[] = []) {
    const call = await this.load(callId);
    if (!call) return undefined;
    const view = this.view(call);
    const ids = await this.membership.memberIds(call.conversationId);
    this.realtime.emitToUsers([...ids, ...also], 'call:group', view);
    return view;
  }

  /** Rings everyone in a group, or returns the call already going on there. */
  async start(userId: number, conversationId: number, type: CallType) {
    const mine = await this.membership.require(userId, conversationId);
    if (mine.conversation.type !== 'GROUP') {
      throw new BadRequestException('Use an ordinary call in one-to-one chats');
    }
    if (!this.sfu.configured) {
      throw new BadRequestException('Group calls are not set up');
    }
    return this.serially(`chat:${conversationId}`, async () => {
      const ongoing = () =>
        this.prisma.call.findFirst({
          where: { conversationId, group: true, status: { in: ACTIVE } },
          include: { members: true },
        });
      let current = await ongoing();
      if (current) {
        // someone may be in the middle of hanging up the last place in it
        await this.serially(`call:${current.id}`, () => Promise.resolve());
        current = await ongoing();
      }
      if (current) return this.view(current);
      const ids = await this.membership.memberIds(conversationId);
      if (ids.length < 2) {
        throw new BadRequestException('There is nobody else to call');
      }
      const call = await this.prisma.call.create({
        data: {
          conversationId,
          callerId: userId,
          type,
          group: true,
          members: { create: ids.map((id) => ({ userId: id })) },
        },
        include: { members: true },
      });
      const view = this.view(call);
      this.realtime.emitToUsers(ids, 'call:group', view);
      for (const id of ids.filter((id) => id !== userId)) {
        await this.notifications.notify(id, 'CALL', {
          chatId: conversationId,
          callId: call.id,
          userId,
        });
      }
      return view;
    });
  }

  /** Calls going on in any of this person's groups. */
  async active(userId: number) {
    const calls = await this.prisma.call.findMany({
      where: {
        group: true,
        status: { in: ACTIVE },
        conversation: { participants: { some: { userId } } },
      },
      include: { members: true },
    });
    return calls.map((c) => this.view(c));
  }

  private async deviceOf(user: AuthUser) {
    const session = await this.prisma.session.findUnique({
      where: { id: user.sid },
      include: { device: true },
    });
    if (!session?.device || session.device.revokedAt) {
      throw new BadRequestException('This device cannot join calls');
    }
    return session.device.id;
  }

  join(user: AuthUser, callId: number) {
    return this.serially(`call:${callId}`, async () => {
      const call = await this.find(user.id, callId);
      if (!ACTIVE.includes(call.status)) {
        throw new BadRequestException('The call is over');
      }
      const deviceId = await this.deviceOf(user);
      const elsewhere = await this.prisma.call.count({
        where: {
          id: { not: callId },
          status: { in: ACTIVE },
          OR: [
            { group: false, callerId: user.id },
            { group: false, calleeId: user.id },
            {
              members: {
                some: {
                  userId: user.id,
                  joinedAt: { not: null },
                  leftAt: null,
                },
              },
            },
          ],
        },
      });
      if (elsewhere) throw new BadRequestException('You are in another call');
      const mine = call.members.find((m) => m.userId === user.id);
      const others = call.members.filter(
        (m) => present(m) && m.userId !== user.id,
      );
      if (others.length >= this.limits.participants) {
        throw new ConflictException('The call is full');
      }
      // rejoining, perhaps from another device: the old connection goes first
      if (mine && present(mine)) await this.disconnect(call, mine);
      const data = {
        ...vacant,
        joinedAt: new Date(),
        leftAt: null,
        declined: false,
        deviceId,
        joinKey: randomBytes(16).toString('base64'),
      };
      await this.prisma.callMember.upsert({
        where: { callId_userId: { callId, userId: user.id } },
        create: { ...data, callId, userId: user.id },
        update: data,
      });
      this.seen.set(`${callId}:${user.id}`, Date.now());
      if (call.status === 'RINGING' && others.length) {
        await this.prisma.call.update({
          where: { id: callId },
          data: { status: 'ONGOING', answeredAt: new Date() },
        });
      }
      return (await this.broadcast(callId))!;
    });
  }

  /** The caller's own place in a call they are taking part in. */
  private async taking(user: AuthUser, callId: number) {
    const call = await this.find(user.id, callId);
    const mine = call.members.find((m) => m.userId === user.id);
    if (!ACTIVE.includes(call.status) || !mine || !present(mine)) {
      throw new BadRequestException('You are not in this call');
    }
    if (mine.deviceId !== (await this.deviceOf(user))) {
      throw new BadRequestException('The call moved to another device');
    }
    return { call, mine };
  }

  private update(member: CallMember, data: Prisma.CallMemberUpdateInput) {
    return this.prisma.callMember.update({
      where: {
        callId_userId: { callId: member.callId, userId: member.userId },
      },
      data,
    });
  }

  publish(
    user: AuthUser,
    callId: number,
    offer: string,
    tracks: { mid: string; kind: TrackKind }[],
  ) {
    return this.serially(`call:${callId}`, async () => {
      const { call, mine } = await this.taking(user, callId);
      if (mine.sfuSession) {
        throw new BadRequestException('Already sending; join again to restart');
      }
      const kinds = tracks.map((t) => t.kind);
      if (
        new Set(kinds).size !== kinds.length ||
        !kinds.includes('audio') ||
        (call.type === 'VOICE' && kinds.includes('video'))
      ) {
        throw new BadRequestException('Unexpected tracks');
      }
      const named: Published[] = tracks.map((t) => ({
        kind: t.kind,
        mid: t.mid,
        trackName: `${t.kind}-${randomBytes(8).toString('hex')}`,
      }));
      const sessionId = await this.sfu.createSession();
      const sdp = await this.sfu.publish(
        sessionId,
        offer,
        named.map(({ mid, trackName }) => ({ mid, trackName })),
      );
      await this.update(mine, {
        sfuSession: sessionId,
        published: json(named),
      });
      return { sdp };
    });
  }

  /** The browser's connection is up, so others can now ask for its tracks. */
  ready(user: AuthUser, callId: number) {
    return this.serially(`call:${callId}`, async () => {
      const { mine } = await this.taking(user, callId);
      if (!mine.sfuSession) {
        throw new BadRequestException('Nothing is being sent yet');
      }
      await this.update(mine, { ready: true });
      await this.broadcast(callId);
    });
  }

  /** Starts receiving whatever the other participants send that we lack. */
  subscribe(user: AuthUser, callId: number) {
    return this.serially(`call:${callId}`, async () => {
      const { call, mine } = await this.taking(user, callId);
      if (!mine.sfuSession) {
        throw new BadRequestException('Nothing is being sent yet');
      }
      const have = pulled(mine);
      const wanted = call.members
        .filter((m) => present(m) && m.ready && m.userId !== user.id)
        .flatMap((m) =>
          published(m).map((t) => ({
            userId: m.userId,
            deviceId: m.deviceId!,
            joinKey: m.joinKey!,
            kind: t.kind,
            sessionId: m.sfuSession!,
            trackName: t.trackName,
          })),
        )
        .filter(
          (w) =>
            !have.some(
              (h) => h.sessionId === w.sessionId && h.trackName === w.trackName,
            ),
        );
      if (!wanted.length) return { tracks: [] };
      const result = await this.sfu.pull(
        mine.sfuSession,
        wanted.map(({ sessionId, trackName }) => ({ sessionId, trackName })),
      );
      const added: Pulled[] = result.tracks.flatMap((t) => {
        const match = wanted.find(
          (w) => w.sessionId === t.sessionId && w.trackName === t.trackName,
        );
        return match ? [{ ...match, mid: t.mid }] : [];
      });
      // the SFU may reuse the place of a track that has been closed
      const kept = have.filter((h) => !added.some((a) => a.mid === h.mid));
      await this.update(mine, { pulled: json([...kept, ...added]) });
      return {
        sdp: result.offer,
        tracks: added.map(({ mid, kind, userId, deviceId, joinKey }) => ({
          mid,
          kind,
          userId,
          deviceId,
          joinKey,
        })),
      };
    });
  }

  answer(user: AuthUser, callId: number, sdp: string) {
    return this.serially(`call:${callId}`, async () => {
      const { mine } = await this.taking(user, callId);
      if (!mine.sfuSession) {
        throw new BadRequestException('Nothing is being sent yet');
      }
      await this.sfu.answer(mine.sfuSession, sdp);
    });
  }

  /**
   * Takes someone out of the media: nothing more is forwarded to them, and
   * nothing of theirs to anyone else. The SFU is told at once but not waited
   * for: it is slow to answer about a connection that has already gone, and the
   * call must not stay occupied meanwhile.
   */
  private async disconnect(call: GroupCall, member: CallMember) {
    const session = member.sfuSession;
    if (session) {
      void this.sfu.close(
        session,
        [...published(member), ...pulled(member)].map((t) => t.mid),
      );
      for (const other of call.members) {
        const theirs = pulled(other).filter((t) => t.sessionId === session);
        if (!theirs.length || !other.sfuSession) continue;
        void this.sfu.close(
          other.sfuSession,
          theirs.map((t) => t.mid),
        );
        const kept = pulled(other).filter((t) => t.sessionId !== session);
        other.pulled = kept as unknown as Prisma.JsonValue;
        await this.update(other, { pulled: json(kept) });
      }
    }
    Object.assign(member, vacant, { leftAt: new Date() });
    await this.update(member, { ...vacant, leftAt: member.leftAt });
    this.seen.delete(`${call.id}:${member.userId}`);
  }

  private async finish(call: GroupCall) {
    for (const member of call.members.filter(present)) {
      await this.disconnect(call, member);
    }
    const status: CallStatus = call.status === 'RINGING' ? 'MISSED' : 'ENDED';
    await this.prisma.call.updateMany({
      where: { id: call.id, status: { in: ACTIVE } },
      data: { status, endedAt: new Date() },
    });
  }

  /** Removes people from a call, ending it when nobody is left. */
  private async drop(call: GroupCall, leaving: CallMember[]) {
    for (const member of leaving) await this.disconnect(call, member);
    if (!call.members.some(present)) await this.finish(call);
    await this.broadcast(
      call.id,
      leaving.map((m) => m.userId),
    );
  }

  leave(user: AuthUser, callId: number) {
    return this.serially(`call:${callId}`, async () => {
      const call = await this.find(user.id, callId);
      const mine = call.members.find((m) => m.userId === user.id);
      if (!ACTIVE.includes(call.status) || !mine || !present(mine)) return;
      // a device that was replaced cannot take its successor out
      if (mine.deviceId !== (await this.deviceOf(user))) return;
      await this.drop(call, [mine]);
    });
  }

  decline(userId: number, callId: number) {
    return this.serially(`call:${callId}`, async () => {
      const call = await this.find(userId, callId);
      const mine = call.members.find((m) => m.userId === userId);
      if (!ACTIVE.includes(call.status) || (mine && present(mine))) return;
      await this.prisma.callMember.upsert({
        where: { callId_userId: { callId, userId } },
        create: { callId, userId, declined: true },
        update: { declined: true },
      });
      await this.broadcast(callId);
    });
  }

  /** A participant reporting that it is still there; returns where things are. */
  async alive(user: AuthUser, callId: number) {
    const call = await this.find(user.id, callId);
    const mine = call.members.find((m) => m.userId === user.id);
    if (mine && present(mine)) {
      this.seen.set(`${callId}:${user.id}`, Date.now());
    }
    return this.view(call);
  }

  /**
   * Ends calls nobody answered or that ran too long, and drops participants who
   * vanished, were removed from the group or had their device removed.
   */
  async sweep(now = Date.now()) {
    const calls = await this.prisma.call.findMany({
      where: { group: true, status: { in: ACTIVE } },
      select: { id: true },
    });
    for (const { id } of calls) {
      await this.serially(`call:${id}`, () => this.check(id, now));
    }
  }

  private async check(callId: number, now: number) {
    const call = await this.load(callId);
    if (!call || !ACTIVE.includes(call.status)) return;
    const age = now - call.startedAt.getTime();
    if (
      age > this.limits.minutes * 60_000 ||
      (call.status === 'RINGING' && age > RING_TIMEOUT_MS)
    ) {
      await this.finish(call);
      await this.broadcast(callId);
      return;
    }
    const joined = call.members.filter(present);
    if (!joined.length) return;
    const members = new Set(
      await this.membership.memberIds(call.conversationId),
    );
    const revoked = new Set(
      (
        await this.prisma.device.findMany({
          where: {
            id: { in: joined.map((m) => m.deviceId!) },
            revokedAt: { not: null },
          },
          select: { id: true },
        })
      ).map((d) => d.id),
    );
    const leaving = joined.filter((m) => {
      // after a restart nothing has been seen yet, so allow a full timeout
      const since = Math.max(m.joinedAt!.getTime(), this.bootedAt);
      const last = this.seen.get(`${callId}:${m.userId}`) ?? since;
      return (
        !members.has(m.userId) ||
        revoked.has(m.deviceId!) ||
        now - last >= ABANDON_TIMEOUT_MS
      );
    });
    if (leaving.length) await this.drop(call, leaving);
  }
}
