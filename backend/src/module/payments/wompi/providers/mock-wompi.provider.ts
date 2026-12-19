import { BadRequestException, Injectable } from '@nestjs/common';
import { WompiProvider } from '../interfaces/wompi-provider.interface';
import {
  CreateWompiLinkInput,
  WompiLinkDetails,
  WompiLinkDisableResult,
  WompiLinkResult,
  WompiReceiptFile,
  WompiTransactionDetails,
} from '../types/wompi.types';

interface StoredMockLink {
  details: WompiLinkDetails;
  createdAt: Date;
}

/**
 * Adaptador determinista de Wompi El Salvador para pruebas, validación de arquitectura
 * y desarrollo local sin credenciales API (`WOMPI_CLIENT_ID` / `WOMPI_CLIENT_SECRET`)
 * ni llamadas externas de red.
 */
@Injectable()
export class MockWompiProvider implements WompiProvider {
  private readonly links = new Map<string, StoredMockLink>();
  private readonly transactions = new Map<string, WompiTransactionDetails>();
  private sequence = 0;

  public async createLink(
    input: CreateWompiLinkInput,
  ): Promise<WompiLinkResult> {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new BadRequestException({
        code: 'WOMPI_MOCK_INVALID_AMOUNT',
        message: 'El monto para generar un enlace Wompi debe ser mayor a 0',
      });
    }

    const reference = (input.reference || '').trim();
    if (!reference) {
      throw new BadRequestException({
        code: 'WOMPI_MOCK_INVALID_REFERENCE',
        message:
          'La referencia de la orden es obligatoria para generar un enlace Wompi',
      });
    }

    this.sequence += 1;
    const sanitizedRef = reference.replace(/[^a-zA-Z0-9_-]/g, '');
    const linkId = `mock-wompi-link-${sanitizedRef}-${this.sequence}`;
    const currency = (input.currency || 'USD').trim().toUpperCase();
    const formattedAmount = Number(input.amount).toFixed(2);
    const createdAt = new Date();
    const expiresAt =
      input.expiresAt ?? new Date(createdAt.getTime() + 30 * 60 * 1000);
    const urlEnlace = `https://mock.wompi.sv/enlace/${linkId}`;

    const details: WompiLinkDetails = {
      linkId,
      urlEnlace,
      status: 'ACTIVE',
      amount: formattedAmount,
      currency,
      reference,
      transactionId: null,
      expiresAt,
    };

    this.links.set(linkId, { details, createdAt });

    return {
      linkId,
      urlEnlace,
      qrCodeUrl: `https://mock.wompi.sv/qr/${linkId}.png`,
      status: 'ACTIVE',
      reference,
      amount: formattedAmount,
      currency,
      expiresAt,
      createdAt,
    };
  }

  public async getLink(linkId: string): Promise<WompiLinkDetails> {
    const normalizedId = (linkId || '').trim();
    const stored = this.links.get(normalizedId);
    if (stored) {
      return { ...stored.details };
    }

    return {
      linkId: normalizedId,
      urlEnlace: `https://mock.wompi.sv/enlace/${normalizedId}`,
      status: 'ACTIVE',
      amount: '0.00',
      currency: 'USD',
      reference: null,
      transactionId: null,
      expiresAt: null,
    };
  }

  public async disableLink(linkId: string): Promise<WompiLinkDisableResult> {
    const normalizedId = (linkId || '').trim();
    const stored = this.links.get(normalizedId);
    if (stored) {
      stored.details.status = 'DISABLED';
    }

    return {
      linkId: normalizedId,
      disabled: true,
      status: 'DISABLED',
      disabledAt: new Date(),
    };
  }

  public async getTransaction(
    transactionId: string,
  ): Promise<WompiTransactionDetails> {
    const normalizedId = (transactionId || '').trim();
    const stored = this.transactions.get(normalizedId);
    if (stored) {
      return { ...stored };
    }

    return {
      transactionId: normalizedId,
      linkId: null,
      reference: null,
      status: 'PENDING',
      amount: '0.00',
      currency: 'USD',
      authorizationCode: null,
      paymentForm: 'UNSPECIFIED',
      cardLastFour: null,
      cardBrand: null,
      processedAt: null,
      isSandbox: true,
      failureReason: null,
    };
  }

  public async getReceipt(transactionId: string): Promise<WompiReceiptFile> {
    const normalizedId = (transactionId || '').trim();
    const pdfPayload = [
      '%PDF-1.4',
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      '2 0 obj << /Type /Pages /Count 0 >> endobj',
      `% Mock Wompi Receipt for transaction ${normalizedId}`,
      '%%EOF',
    ].join('\n');
    const content = Buffer.from(pdfPayload, 'utf-8');

    return {
      transactionId: normalizedId,
      fileName: `wompi-receipt-${normalizedId || 'mock'}.pdf`,
      contentType: 'application/pdf',
      content,
      byteLength: content.byteLength,
    };
  }
}
