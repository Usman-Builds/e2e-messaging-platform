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
import { GroupCallsService } from '../calls/group-calls.service';
import { AuthModule } from '../auth/auth.module';
import { AuthService } from '../auth/auth.service';
import { MediaModule } from '../media/media.module';
import { MediaService } from '../media/media.service';
import { DeliveryService } from '../mls/delivery.service';
import { MlsModule } from '../mls/mls.module';

const TICK_MS = 2000;

/**
 * Time-based work: expired deliveries, files and stories, and unanswered calls.
 * Runs in-process, which assumes a single server instance.
 */
@Injectable()
export class SchedulerService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(SchedulerService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly calls: CallsService,
    private readonly groupCalls: GroupCallsService,
    private readonly deliveries: DeliveryService,
    private readonly auth: AuthService,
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
      await this.calls.expireUnanswered();
      await this.calls.expireAbandoned();
      await this.groupCalls.sweep();
      await this.deliveries.expire();
      await this.prisma.status.deleteMany({
        where: { expiresAt: { lte: new Date() } },
      });
      await this.media.removeOrphans();
      await this.auth.purgeUnconfirmed();
    } catch (err) {
      this.logger.error(err);
    } finally {
      this.running = false;
    }
  }
}

@Module({
  imports: [MediaModule, CallsModule, MlsModule, AuthModule],
  providers: [SchedulerService],
  exports: [SchedulerService],
})
export class SchedulerModule {}
