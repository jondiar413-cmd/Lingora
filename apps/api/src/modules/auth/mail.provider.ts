import { Injectable, Logger } from '@nestjs/common';
import { getEnv, isMailConfigured } from '../../common/config/env';

export const MAIL_PROVIDER = 'MAIL_PROVIDER';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface MailSendResult {
  /** True only when a real provider accepted the message. Never faked. */
  delivered: boolean;
  provider: string;
}

export interface MailProvider {
  readonly name: string;
  send(message: MailMessage): Promise<MailSendResult>;
}

/**
 * Development mail provider: logs server-side only, delivers nothing, and
 * says so ({ delivered: false }). In non-production the full text (including
 * the verification/reset token) is logged so a developer can complete the
 * flow locally; in production the body is never logged.
 */
@Injectable()
export class DevLoggerMailProvider implements MailProvider {
  readonly name = 'dev-logger';
  private readonly logger = new Logger('DevLoggerMailProvider');

  async send(message: MailMessage): Promise<MailSendResult> {
    if (getEnv().NODE_ENV === 'production') {
      this.logger.warn(
        `Mail NOT sent (dev-logger provider in production): to=${maskEmail(message.to)} subject="${message.subject}"`,
      );
    } else {
      this.logger.log(
        `[dev mail, not delivered] to=${message.to} subject="${message.subject}"\n${message.text}`,
      );
    }
    return { delivered: false, provider: this.name };
  }
}

/**
 * Placeholder for a real SMTP/API provider. No mail library is bundled yet,
 * so even with SMTP_* set this honestly reports non-delivery instead of
 * pretending. Swap in a nodemailer/provider-SDK implementation here; the
 * AuthService contract (generic "accepted" response) does not change.
 */
@Injectable()
export class UnconfiguredMailProvider implements MailProvider {
  readonly name = 'unconfigured';
  private readonly logger = new Logger('UnconfiguredMailProvider');

  async send(message: MailMessage): Promise<MailSendResult> {
    this.logger.error(
      `Mail NOT sent: MAIL_PROVIDER=${getEnv().MAIL_PROVIDER} has no bundled transport ` +
        `(configured=${isMailConfigured()}). to=${maskEmail(message.to)} subject="${message.subject}"`,
    );
    return { delivered: false, provider: this.name };
  }
}

export function createMailProvider(): MailProvider {
  return getEnv().MAIL_PROVIDER === 'dev-logger'
    ? new DevLoggerMailProvider()
    : new UnconfiguredMailProvider();
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  return domain ? `${(local ?? '').slice(0, 1)}***@${domain}` : '***';
}
