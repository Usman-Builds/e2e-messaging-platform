import { HttpException, ValidationPipe } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import { SessionService } from '../auth/session.service';
import { CallsService } from '../calls/calls.service';
import { DeliveredDto, SendMessageDto } from '../chats/dto';
import { MembershipService } from '../chats/membership.service';
import { MessagesService } from '../chats/messages.service';
import { RealtimeService } from './realtime.service';

const validator = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

/**
 * Socket.IO entry point. Clients authenticate with `auth: { token }`; handlers
 * reply through the acknowledgement as `{ ok, data }` or `{ ok, error }`.
 */
@WebSocketGateway()
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  constructor(
    private readonly realtime: RealtimeService,
    private readonly sessions: SessionService,
    private readonly access: AccessService,
    private readonly membership: MembershipService,
    private readonly messages: MessagesService,
    private readonly calls: CallsService,
    private readonly prisma: PrismaService,
  ) {}

  afterInit(server: Server) {
    this.realtime.attach(server);
    // authenticate during the handshake so no event can arrive before it
    server.use((socket, next) => {
      const token = socket.handshake.auth?.token;
      void this.sessions
        .fromToken(String(token ?? ''))
        .then((user) => {
          if (!user) return next(new Error('Unauthorized'));
          socket.data.user = user;
          next();
        })
        .catch(() => next(new Error('Unauthorized')));
    });
  }

  async handleConnection(socket: Socket) {
    const user: AuthUser = socket.data.user;
    await socket.join([
      RealtimeService.userRoom(user.id),
      RealtimeService.sessionRoom(user.sid),
    ]);
    if (this.realtime.connected(user.id)) await this.presence(user.id, true);
    socket.emit('ready');
  }

  async handleDisconnect(socket: Socket) {
    const user: AuthUser | undefined = socket.data.user;
    if (!user || !this.realtime.disconnected(user.id)) return;
    await this.prisma.user.updateMany({
      where: { id: user.id },
      data: { lastSeenAt: new Date() },
    });
    await this.presence(user.id, false);
  }

  private async presence(userId: number, online: boolean) {
    const me = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { onlineStatus: true },
    });
    if (!me?.onlineStatus) return;
    const contacts = await this.access.contactIds(userId);
    const event = online ? 'user:online' : 'user:offline';
    this.realtime.emitToUsers(contacts, event, { userId });
    this.realtime.emitToUsers(contacts, 'contact:status', { userId, online });
  }

  private async respond<T>(work: () => Promise<T>) {
    try {
      return { ok: true as const, data: await work() };
    } catch (err) {
      if (!(err instanceof HttpException)) {
        console.error(err);
        return { ok: false as const, error: 'Something went wrong' };
      }
      const body = err.getResponse() as any;
      return { ok: false as const, error: body?.message ?? body };
    }
  }

  @SubscribeMessage('message:send')
  send(@ConnectedSocket() socket: Socket, @MessageBody() body: any) {
    return this.respond(async () => {
      const { chatId, ...payload } = body ?? {};
      const dto: SendMessageDto = await validator.transform(payload, {
        type: 'body',
        metatype: SendMessageDto,
      });
      return this.messages.send(socket.data.user.id, Number(chatId), dto);
    });
  }

  @SubscribeMessage('group:message')
  sendGroup(@ConnectedSocket() socket: Socket, @MessageBody() body: any) {
    return this.send(socket, body);
  }

  @SubscribeMessage('message:typing')
  typing(@ConnectedSocket() socket: Socket, @MessageBody() body: any) {
    return this.respond(async () => {
      const userId: number = socket.data.user.id;
      const mine = await this.membership.require(userId, Number(body?.chatId));
      await this.membership.assertCanPost(mine);
      const others = (
        await this.membership.memberIds(mine.conversationId)
      ).filter((id) => id !== userId);
      const payload = {
        chatId: mine.conversationId,
        userId,
        typing: !!body?.typing,
      };
      this.realtime.emitToUsers(others, 'message:typing', payload);
      if (mine.conversation.type === 'GROUP') {
        this.realtime.emitToUsers(others, 'group:typing', payload);
      }
    });
  }

  @SubscribeMessage('group:typing')
  groupTyping(@ConnectedSocket() socket: Socket, @MessageBody() body: any) {
    return this.typing(socket, body);
  }

  @SubscribeMessage('message:delivered')
  delivered(@ConnectedSocket() socket: Socket, @MessageBody() body: any) {
    return this.respond(async () => {
      const dto: DeliveredDto = await validator.transform(body, {
        type: 'body',
        metatype: DeliveredDto,
      });
      await this.messages.markDelivered(socket.data.user.id, dto.messageIds);
    });
  }

  @SubscribeMessage('message:read')
  read(@ConnectedSocket() socket: Socket, @MessageBody() body: any) {
    return this.respond(() =>
      this.messages.markRead(socket.data.user.id, Number(body?.chatId)),
    );
  }

  @SubscribeMessage('call:alive')
  alive(@ConnectedSocket() socket: Socket, @MessageBody() body: any) {
    return this.respond(() =>
      this.calls.alive(socket.data.user.id, Number(body?.callId)),
    );
  }

  @SubscribeMessage('call:signal')
  signal(@ConnectedSocket() socket: Socket, @MessageBody() body: any) {
    return this.respond(() =>
      this.calls.signal(socket.data.user.id, Number(body?.callId), body?.data),
    );
  }
}
