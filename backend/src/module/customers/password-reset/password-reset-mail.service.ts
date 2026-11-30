import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { renderCustomerResetOtpEmail } from './customer-reset-otp.template';

export type MailResult = {
  accepted: boolean;
  certainFailure: boolean;
  providerMessageId?: string;
};

const MAILGUN_REGION_HOSTS: Readonly<Record<string, string>> = Object.freeze({
  US: 'https://api.mailgun.net',
  EU: 'https://api.eu.mailgun.net',
  AU: 'https://api.au.mailgun.net',
});

const DEFINITE_CLIENT_ERROR_STATUSES: ReadonlySet<number> = new Set([
  400, 401, 403, 404,
]);

const MAX_PROVIDER_MESSAGE_ID_LENGTH = 120;

const FROM_HEADER_REGEX =
  /^(?:[^\r\n<>]+<[^\s@\r\n<>]+@[^\s@\r\n<>]+\.[^\s@\r\n<>]+>|[^\s@\r\n<>]+@[^\s@\r\n<>]+\.[^\s@\r\n<>]+)$/;
const RECIPIENT_EMAIL_REGEX = /^[^\s@\r\n<>]+@[^\s@\r\n<>]+\.[^\s@\r\n<>]+$/;
const MAILGUN_DOMAIN_REGEX =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

/** Dedicated transport for buyer password reset; never imported into ERP services. */
@Injectable()
export class PasswordResetMailService {
  private readonly logger = new Logger(PasswordResetMailService.name);
  constructor(private readonly config: ConfigService) {}

  private resolveTimeoutMs(): number {
    const raw = Number(this.config.get('RESET_MAIL_TIMEOUT_MS', 7000));
    const parsed = Number.isFinite(raw) && raw > 0 ? raw : 7000;
    return Math.min(Math.max(parsed, 1000), 15000);
  }

  private isValidFrom(from: string): boolean {
    return !/[\r\n]/.test(from) && FROM_HEADER_REGEX.test(from);
  }

  private isValidRecipient(to: string): boolean {
    return (
      typeof to === 'string' &&
      !/[\r\n\s]/.test(to) &&
      RECIPIENT_EMAIL_REGEX.test(to)
    );
  }

  private isValidMailgunDomain(domain: string): boolean {
    return (
      typeof domain === 'string' &&
      domain.length <= 253 &&
      !/[/\\\s?#@:]/.test(domain) &&
      MAILGUN_DOMAIN_REGEX.test(domain)
    );
  }

  private async normalizeProviderResponse(
    response: Response,
  ): Promise<MailResult> {
    if (!response.ok) {
      const certainFailure = DEFINITE_CLIENT_ERROR_STATUSES.has(
        response.status,
      );
      const category = certainFailure ? 'client_error' : 'transient_or_unknown';
      this.logger.warn(
        `customer_reset_provider_failure category=${category} status=${response.status}`,
      );
      return { accepted: false, certainFailure };
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      this.logger.warn(
        `customer_reset_provider_unconfirmed category=invalid_json status=${response.status}`,
      );
      return { accepted: false, certainFailure: false };
    }

    const rawId =
      typeof body === 'object' &&
      body !== null &&
      'id' in body &&
      typeof (body as { id?: unknown }).id === 'string'
        ? (body as { id: string }).id.trim()
        : '';

    if (!rawId) {
      this.logger.warn(
        `customer_reset_provider_unconfirmed category=missing_id status=${response.status}`,
      );
      return { accepted: false, certainFailure: false };
    }

    return {
      accepted: true,
      certainFailure: false,
      providerMessageId: rawId.slice(0, MAX_PROVIDER_MESSAGE_ID_LENGTH),
    };
  }

  private async dispatchRequest(
    url: string,
    init: RequestInit,
  ): Promise<MailResult> {
    let timer: NodeJS.Timeout | undefined;
    const controller = new AbortController();
    try {
      const timeout = this.resolveTimeoutMs();
      timer = setTimeout(() => controller.abort(), timeout);
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      return await this.normalizeProviderResponse(response);
    } catch (error: unknown) {
      const isAbort = error instanceof Error && error.name === 'AbortError';
      const category = isAbort ? 'timeout' : 'network_error';
      this.logger.warn(
        `customer_reset_provider_unavailable category=${category}`,
      );
      return { accepted: false, certainFailure: false };
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  private async sendViaMailgun(
    to: string,
    from: string,
    otp: string,
  ): Promise<MailResult> {
    const apiKey = (this.config.get<string>('MAILGUN_API_KEY') || '').trim();
    const domain = (this.config.get<string>('MAILGUN_DOMAIN') || '').trim();
    const region = (this.config.get<string>('MAILGUN_REGION', 'US') || 'US')
      .trim()
      .toUpperCase();
    const host = MAILGUN_REGION_HOSTS[region];

    if (!apiKey || !this.isValidMailgunDomain(domain) || !host) {
      this.logger.warn('customer_reset_mail_config_invalid provider=mailgun');
      return { accepted: false, certainFailure: true };
    }

    const { subject, html, text } = renderCustomerResetOtpEmail(otp);
    const formData = new FormData();
    formData.append('from', from);
    formData.append('to', to);
    formData.append('subject', subject);
    formData.append('text', text);
    formData.append('html', html);
    formData.append('o:tracking', 'no');
    formData.append('o:tracking-clicks', 'no');
    formData.append('o:tracking-opens', 'no');

    const credentials = Buffer.from(`api:${apiKey}`).toString('base64');
    return this.dispatchRequest(`${host}/v3/${domain}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
      },
      body: formData,
      redirect: 'error',
    });
  }

  private async sendViaResend(
    to: string,
    from: string,
    otp: string,
  ): Promise<MailResult> {
    const key = (this.config.get<string>('RESEND_API_KEY') || '').trim();
    if (!key) {
      this.logger.warn('customer_reset_mail_config_invalid provider=resend');
      return { accepted: false, certainFailure: true };
    }

    const { subject, html, text } = renderCustomerResetOtpEmail(otp);
    return this.dispatchRequest('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
      redirect: 'error',
    });
  }

  async sendOtp(to: string, otp: string): Promise<MailResult> {
    const rawMode = this.config.get<string>(
      'ECOMMERCE_RESET_MAIL_MODE',
      'disabled',
    );
    const mode =
      typeof rawMode === 'string' ? rawMode.trim().toLowerCase() : 'disabled';

    if (mode === 'mock') {
      return {
        accepted: true,
        certainFailure: false,
        providerMessageId: 'mock',
      };
    }

    if (mode === 'disabled') {
      return { accepted: false, certainFailure: true };
    }

    if (mode !== 'mailgun' && mode !== 'resend') {
      this.logger.warn('customer_reset_mail_mode_invalid');
      return { accepted: false, certainFailure: true };
    }

    const from = (this.config.get<string>('MAIL_FROM') || '').trim();
    if (!this.isValidFrom(from)) {
      this.logger.warn(`customer_reset_mail_config_invalid provider=${mode}`);
      return { accepted: false, certainFailure: true };
    }

    if (!this.isValidRecipient(to)) {
      this.logger.warn('customer_reset_mail_recipient_invalid');
      return { accepted: false, certainFailure: true };
    }

    if (mode === 'mailgun') {
      return this.sendViaMailgun(to, from, otp);
    }

    return this.sendViaResend(to, from, otp);
  }
}
