import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as webpush from 'web-push';
import { createTransport, Transporter } from 'nodemailer';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Out-of-app delivery. Each channel is active only when its environment
 * variables are set. Texts never contain message content.
 */
@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);
  readonly vapidPublicKey: string | null = null;
  private mailer?: Transporter;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    const publicKey = config.get<string>('VAPID_PUBLIC_KEY');
    const privateKey = config.get<string>('VAPID_PRIVATE_KEY');
    if (publicKey && privateKey) {
      webpush.setVapidDetails(
        config.get<string>('VAPID_SUBJECT') || 'mailto:admin@example.com',
        publicKey,
        privateKey,
      );
      this.vapidPublicKey = publicKey;
    }
    const smtp = config.get<string>('SMTP_URL');
    if (smtp) this.mailer = createTransport(smtp);
  }

  async deliver(userId: number, title: string, url: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        phone: true,
        notifyEmail: true,
        notifySms: true,
        pushSubscriptions: true,
      },
    });
    if (!user) return;
    const jobs: Promise<unknown>[] = [];
    if (this.vapidPublicKey) {
      for (const sub of user.pushSubscriptions) {
        jobs.push(this.push(sub, JSON.stringify({ title, url })));
      }
    }
    if (this.mailer && user.notifyEmail) {
      jobs.push(
        this.mailer.sendMail({
          from: this.config.get<string>('MAIL_FROM'),
          to: user.email,
          subject: title,
          text: `${title}. Open Privy to read it.`,
        }),
      );
    }
    if (user.notifySms && user.phone) jobs.push(this.sms(user.phone, title));
    for (const result of await Promise.allSettled(jobs)) {
      if (result.status === 'rejected') {
        this.logger.warn(`Delivery failed: ${String(result.reason)}`);
      }
    }
  }

  private async push(
    sub: { endpoint: string; p256dh: string; auth: string },
    payload: string,
  ) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        payload,
      );
    } catch (err: any) {
      if (err?.statusCode !== 404 && err?.statusCode !== 410) throw err;
      await this.prisma.pushSubscription.deleteMany({
        where: { endpoint: sub.endpoint },
      });
    }
  }

  private async sms(to: string, body: string) {
    const sid = this.config.get<string>('TWILIO_ACCOUNT_SID');
    const token = this.config.get<string>('TWILIO_AUTH_TOKEN');
    const from = this.config.get<string>('TWILIO_FROM');
    if (!sid || !token || !from) return;
    const basic = Buffer.from(`${sid}:${token}`).toString('base64');
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: 'POST',
        headers: { Authorization: `Basic ${basic}` },
        body: new URLSearchParams({ To: to, From: from, Body: body }),
      },
    );
    if (!res.ok) throw new Error(`SMS failed with status ${res.status}`);
  }
}
