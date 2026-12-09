import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';

/** Mail sent by the app itself, such as sign-up links. Off until SMTP is set. */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly mailer?: Transporter;
  private readonly from?: string;

  constructor(config: ConfigService) {
    const smtp = config.get<string>('SMTP_URL');
    this.from = config.get<string>('MAIL_FROM');
    if (smtp && this.from) this.mailer = createTransport(smtp);
  }

  get enabled() {
    return !!this.mailer;
  }

  /** Never throws: a mail that cannot be sent must not reveal who has an account. */
  async send(to: string, subject: string, text: string) {
    try {
      await this.mailer?.sendMail({ from: this.from, to, subject, text });
    } catch (err) {
      this.logger.warn(`Mail to a user failed: ${String(err)}`);
    }
  }
}
