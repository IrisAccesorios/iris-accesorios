import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { renderCustomerResetOtpEmail } from './customer-reset-otp.template';

export type MailResult = { accepted: boolean; certainFailure: boolean; providerMessageId?: string };
/** Dedicated transport for buyer password reset; never imported into ERP services. */
@Injectable()
export class PasswordResetMailService {
  private readonly logger = new Logger(PasswordResetMailService.name);
  constructor(private readonly config: ConfigService) {}
  async sendOtp(to: string, otp: string): Promise<MailResult> {
    const mode = this.config.get<string>('ECOMMERCE_RESET_MAIL_MODE', 'disabled');
    if (mode === 'mock') return { accepted: true, certainFailure: false, providerMessageId: 'mock' };
    if (mode !== 'resend') return { accepted: false, certainFailure: true };
    const key = this.config.get<string>('RESEND_API_KEY') || '';
    const from = this.config.get<string>('MAIL_FROM') || '';
    if (!key || !(/^[^\r\n<>]+<[^\s@<>]+@[^\s@<>]+>$/.test(from) || /^[^\s@\r\n<>]+@[^\s@\r\n<>]+$/.test(from))) {
      this.logger.warn('customer_reset_mail_config_invalid');
      return { accepted: false, certainFailure: true };
    }
    if (!/^[^\s@\r\n]+@[^\s@\r\n]+\.[^\s@\r\n]+$/.test(to)) return { accepted: false, certainFailure: true };
    const { subject, html, text } = renderCustomerResetOtpEmail(otp);
    let timer: NodeJS.Timeout | undefined;
    const controller = new AbortController();
    try {
      const timeout = Math.min(Math.max(Number(this.config.get('RESET_MAIL_TIMEOUT_MS', 7000)) || 7000, 1000), 15000);
      timer = setTimeout(() => controller.abort(), timeout);
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, html, text }), signal: controller.signal,
      });
      if (!response.ok) {
        this.logger.warn(`customer_reset_provider_failure status=${response.status}`);
        return { accepted: false, certainFailure: response.status >= 400 && response.status < 500 && response.status !== 429 };
      }
      const body: unknown = await response.json().catch(() => ({}));
      const providerMessageId = typeof body === 'object' && body !== null && 'id' in body && typeof body.id === 'string' ? body.id.slice(0, 120) : undefined;
      // Missing message id is ambiguous; never falsely confirm actual delivery.
      return { accepted: Boolean(providerMessageId), certainFailure: false, providerMessageId };
    } catch {
      this.logger.warn('customer_reset_provider_unavailable');
      return { accepted: false, certainFailure: false };
    } finally { if (timer) clearTimeout(timer); }
  }
}
