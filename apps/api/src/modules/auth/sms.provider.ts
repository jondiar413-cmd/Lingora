import { Injectable, Logger } from '@nestjs/common';
import { getEnv, isSmsConfigured } from '../../common/config/env';

export const SMS_PROVIDER = 'SMS_PROVIDER';

export interface SmsSendResult {
  /** True only when a real provider accepted the message. Never faked. */
  delivered: boolean;
  provider: string;
}

export interface SmsProvider {
  readonly name: string;
  sendOtp(phone: string, code: string): Promise<SmsSendResult>;
}

/**
 * Development SMS provider: logs server-side only, delivers nothing, and
 * says so. The code is logged only outside production so a developer can
 * complete OTP sign-in locally.
 */
@Injectable()
export class DevLoggerSmsProvider implements SmsProvider {
  readonly name = 'dev-logger';
  private readonly logger = new Logger('DevLoggerSmsProvider');

  async sendOtp(phone: string, code: string): Promise<SmsSendResult> {
    if (getEnv().NODE_ENV === 'production') {
      this.logger.warn(`SMS NOT sent (dev-logger provider in production): to=${maskPhone(phone)}`);
    } else {
      this.logger.log(`[dev sms, not delivered] to=${phone} code=${code}`);
    }
    return { delivered: false, provider: this.name };
  }
}

/** Real SMS transport is not bundled yet; reports non-delivery honestly. */
@Injectable()
export class UnconfiguredSmsProvider implements SmsProvider {
  readonly name = 'unconfigured';
  private readonly logger = new Logger('UnconfiguredSmsProvider');

  async sendOtp(phone: string): Promise<SmsSendResult> {
    this.logger.error(
      `SMS NOT sent: SMS_PROVIDER=${getEnv().SMS_PROVIDER} has no bundled transport ` +
        `(configured=${isSmsConfigured()}). to=${maskPhone(phone)}`,
    );
    return { delivered: false, provider: this.name };
  }
}

export function createSmsProvider(): SmsProvider {
  return getEnv().SMS_PROVIDER === 'dev-logger'
    ? new DevLoggerSmsProvider()
    : new UnconfiguredSmsProvider();
}

function maskPhone(phone: string): string {
  return phone.length > 4 ? `${phone.slice(0, 3)}***${phone.slice(-2)}` : '***';
}
