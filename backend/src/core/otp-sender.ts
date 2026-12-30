/**
 * Delivery of login codes. WhatsApp first, SMS as the fallback (docs/BACKEND_PLAN.md §7, docs/COSTS.md §4).
 *
 * Real providers (a WhatsApp Business template and an SMS gateway with Iraqi routes) are added with the
 * founder's accounts in milestone M2; `loadConfig` refuses to start in production without one. Until then:
 * - `test`: codes stay in memory for the test suite (`/v1/test/otp`);
 * - `log`: codes are printed on the server console for local development (never redacted, never in production).
 */
import type { LanguageCode, OtpChannel } from '@/services/types';
import { maskPhone } from '@/utils/privacy';

export interface OtpMessage {
  /** E.164 number. */
  phone: string;
  code: string;
  channel: OtpChannel;
  lang: LanguageCode;
}

export interface OtpSender {
  readonly kind: string;
  /** Sends the code; resolves with the channel that was used (a provider may fall back to SMS). */
  send(message: OtpMessage): Promise<{ channel: OtpChannel }>;
}

export class TestOtpSender implements OtpSender {
  readonly kind = 'test';
  readonly sent: OtpMessage[] = [];
  /** Makes the next sends fail (delivery outage tests). */
  failing = false;

  async send(message: OtpMessage): Promise<{ channel: OtpChannel }> {
    if (this.failing) throw new Error('OTP delivery failed (test)');
    this.sent.push(message);
    if (this.sent.length > 500) this.sent.splice(0, this.sent.length - 500);
    return { channel: message.channel };
  }

  /** Newest code sent to `phone`. */
  lastCode(phone: string): string | null {
    for (let i = this.sent.length - 1; i >= 0; i -= 1) if (this.sent[i].phone === phone) return this.sent[i].code;
    return null;
  }
}

export class LogOtpSender implements OtpSender {
  readonly kind = 'log';

  constructor(private readonly write: (line: string) => void = (line) => process.stderr.write(`${line}\n`)) {}

  async send(message: OtpMessage): Promise<{ channel: OtpChannel }> {
    // Development only: the code must be readable, so it does not go through the redacting logger.
    this.write(`[dev] login code for ${maskPhone(message.phone)} (${message.channel}): ${message.code}`);
    return { channel: message.channel };
  }
}

export function createOtpSender(kind: 'test' | 'log'): OtpSender {
  return kind === 'test' ? new TestOtpSender() : new LogOtpSender();
}
