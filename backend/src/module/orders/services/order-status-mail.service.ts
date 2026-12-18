import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getOrderStatusNotificationText } from '../../notifications/constants/order-status-notification-mapping';
import { OrderStatus } from '../enums/order-status.enum';

export interface OrderStatusEmailPayload {
  to: string;
  orderNumber: string;
  newStatus: OrderStatus | string;
  previousStatus?: OrderStatus | string;
  customerName?: string | null;
  correlationId?: string;
}

export interface OrderStatusMailResult {
  sent: boolean;
  provider: string;
  providerMessageId?: string;
}

const MAILGUN_REGION_HOSTS: Readonly<Record<string, string>> = Object.freeze({
  US: 'https://api.mailgun.net',
  EU: 'https://api.eu.mailgun.net',
  AU: 'https://api.au.mailgun.net',
});

const FROM_HEADER_REGEX =
  /^(?:[^\r\n<>]+<[^\s@\r\n<>]+@[^\s@\r\n<>]+\.[^\s@\r\n<>]+>|[^\s@\r\n<>]+@[^\s@\r\n<>]+\.[^\s@\r\n<>]+)$/;
const RECIPIENT_EMAIL_REGEX = /^[^\s@\r\n<>]+@[^\s@\r\n<>]+\.[^\s@\r\n<>]+$/;
const MAILGUN_DOMAIN_REGEX =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

/**
 * Servicio de correo transaccional para cambios de estado de órdenes (FE-06).
 *
 * Opera desacoplado del estado activo/eliminado del registro Customer para
 * garantizar comunicaciones post-baja sobre pedidos en curso usando el correo
 * capturado en la orden.
 */
@Injectable()
export class OrderStatusMailService {
  private readonly logger = new Logger(OrderStatusMailService.name);

  constructor(@Optional() private readonly config?: ConfigService) {}

  private getConfig(key: string, fallback = ''): string {
    const val = this.config?.get<string>(key);
    if (typeof val === 'string') return val;
    return process.env[key] ?? fallback;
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

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private buildEmailContent(payload: OrderStatusEmailPayload): {
    subject: string;
    text: string;
    html: string;
  } {
    const { title, message } = getOrderStatusNotificationText(
      payload.orderNumber,
      payload.newStatus,
    );
    const greetingName = payload.customerName?.trim();
    const greeting = greetingName ? `Hola ${greetingName},` : 'Hola,';
    const subject = `Iris Accesorios — ${title}`;
    const text = `${greeting}\n\n${message}\n\nNúmero de pedido: #${payload.orderNumber}\nEstado actual: ${payload.newStatus}\n\nGracias por tu compra en Iris Accesorios.`;
    const html = `<p>${this.escapeHtml(greeting)}</p><p>${this.escapeHtml(message)}</p><p><strong>Pedido:</strong> #${this.escapeHtml(payload.orderNumber)}<br/><strong>Estado actual:</strong> ${this.escapeHtml(String(payload.newStatus))}</p><p>Gracias por tu compra en Iris Accesorios.</p>`;
    return { subject, text, html };
  }

  private resolveTimeoutMs(): number {
    const raw = Number(this.getConfig('ORDER_STATUS_MAIL_TIMEOUT_MS', '7000'));
    const parsed = Number.isFinite(raw) && raw > 0 ? raw : 7000;
    return Math.min(Math.max(parsed, 1000), 15000);
  }

  private async dispatchRequest(
    provider: string,
    url: string,
    init: RequestInit,
  ): Promise<OrderStatusMailResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.resolveTimeoutMs());
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      if (!response.ok) {
        this.logger.warn(
          `order_status_mail_failed provider=${provider} status=${response.status}`,
        );
        return { sent: false, provider };
      }
      const body = (await response.json().catch(() => null)) as {
        id?: unknown;
      } | null;
      const providerMessageId =
        typeof body?.id === 'string' ? body.id.trim().slice(0, 120) : undefined;
      return { sent: true, provider, providerMessageId };
    } catch (error: any) {
      this.logger.warn(
        `order_status_mail_error provider=${provider} message=${error?.message || 'unknown'}`,
      );
      return { sent: false, provider };
    } finally {
      clearTimeout(timeout);
    }
  }

  async sendOrderStatusEmail(
    payload: OrderStatusEmailPayload,
  ): Promise<OrderStatusMailResult> {
    const rawMode =
      this.getConfig('ORDER_STATUS_MAIL_MODE') ||
      this.getConfig('ECOMMERCE_RESET_MAIL_MODE', 'disabled');
    const mode = rawMode.trim().toLowerCase() || 'disabled';

    if (mode === 'disabled') {
      this.logger.debug(
        `order_status_mail_skipped mode=disabled orderNumber=${payload.orderNumber}`,
      );
      return { sent: false, provider: 'disabled' };
    }

    const to = payload.to?.trim();
    if (!this.isValidRecipient(to)) {
      this.logger.warn(
        `order_status_mail_invalid_recipient orderNumber=${payload.orderNumber}`,
      );
      return { sent: false, provider: mode };
    }

    if (mode === 'mock') {
      return { sent: true, provider: 'mock', providerMessageId: 'mock' };
    }

    const from = this.getConfig('MAIL_FROM').trim();
    if (!this.isValidFrom(from)) {
      this.logger.warn(`order_status_mail_invalid_from provider=${mode}`);
      return { sent: false, provider: mode };
    }

    const { subject, text, html } = this.buildEmailContent(payload);

    if (mode === 'resend') {
      const apiKey = this.getConfig('RESEND_API_KEY').trim();
      if (!apiKey) {
        this.logger.warn('order_status_mail_missing_key provider=resend');
        return { sent: false, provider: 'resend' };
      }
      return this.dispatchRequest('resend', 'https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to: [to], subject, html, text }),
        redirect: 'error',
      });
    }

    if (mode === 'mailgun') {
      const apiKey = this.getConfig('MAILGUN_API_KEY').trim();
      const domain = this.getConfig('MAILGUN_DOMAIN').trim();
      const region = this.getConfig('MAILGUN_REGION', 'US')
        .trim()
        .toUpperCase();
      const host = MAILGUN_REGION_HOSTS[region] ?? MAILGUN_REGION_HOSTS.US;

      if (!apiKey || !MAILGUN_DOMAIN_REGEX.test(domain)) {
        this.logger.warn('order_status_mail_invalid_config provider=mailgun');
        return { sent: false, provider: 'mailgun' };
      }

      const formData = new FormData();
      formData.append('from', from);
      formData.append('to', to);
      formData.append('subject', subject);
      formData.append('text', text);
      formData.append('html', html);

      const credentials = Buffer.from(`api:${apiKey}`).toString('base64');
      return this.dispatchRequest('mailgun', `${host}/v3/${domain}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${credentials}`,
        },
        body: formData,
        redirect: 'error',
      });
    }

    this.logger.warn(`order_status_mail_unknown_mode mode=${mode}`);
    return { sent: false, provider: mode };
  }
}
