import {
  Injectable,
  Logger,
  Module,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CallsModule } from '../calls/calls.module';
import { CallsService } from '../calls/calls.service';
import { ChatsModule } from '../chats/chats.module';
import { MessagesService } from '../chats/messages.service';
import { MediaModule } from '../media/media.module';
import { MediaService } from '../media/media.service';
import { DeliveryService } from '../mls/delivery.service';
import { MlsModule } from '../mls/mls.module';
import { RealtimeService } from '../realtime/realtime.service';

const TICK_MS = 2000;

/**
 * Time-based work: scheduled sends, disappearing messages, expired stories and
 * unanswered calls. Runs in-process, which assumes a single server instance.
 */
@Injectable()
export class SchedulerService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(SchedulerService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly messages: MessagesService,
    private readonly media: MediaService,
    private readonly calls: CallsService,
    private readonly deliveries: DeliveryService,
    private readonly realtime: RealtimeService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.releaseDue();
      await this.deleteExpired();
      await this.calls.expireUnanswered();
      await this.calls.expireAbandoned();
      await this.deliveries.expire();
      await this.prisma.status.deleteMany({
        where: { expiresAt: { lte: new Date() } },
      });
      await this.media.removeOrphans();
    } catch (err) {
      this.logger.error(err);
    } finally {
      this.running = false;
    }
  }

  private async releaseDue() {
    const due = await this.prisma.message.findMany({
      where: { sentAt: null, scheduledFor: { lte: new Date() } },
      select: { id: true },
      orderBy: { scheduledFor: 'asc' },
      take: 100,
    });
    for (const { id } of due) await this.messages.release(id);
  }

  private async deleteExpired() {
    const expired = await this.prisma.message.findMany({
      where: { expiresAt: { lte: new Date() } },
      select: {
        id: true,
        conversationId: true,
        conversation: { select: { participants: true } },
      },
      take: 200,
    });
    if (!expired.length) return;
    await this.prisma.message.deleteMany({
      where: { id: { in: expired.map((m) => m.id) } },
    });
    for (const m of expired) {
      this.realtime.emitToUsers(
        m.conversation.participants.map((p) => p.userId),
        'message:removed',
        { chatId: m.conversationId, messageId: m.id },
      );
    }
  }
}

@Module({
  imports: [ChatsModule, MediaModule, CallsModule, MlsModule],
  providers: [SchedulerService],
  exports: [SchedulerService],
})
export class SchedulerModule {}
