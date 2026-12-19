import { Injectable } from '@nestjs/common';
import { WompiConfigService } from '../config/wompi-config.service';
import {
  WompiCreateLinkRequest,
  WompiTransactionResponse,
} from '../contracts/wompi-external.dtos';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { WompiHttpClient } from '../http/wompi-http.client';
import { WompiProvider } from '../interfaces/wompi-provider.interface';
import { validateWompiReceiptBinary } from '../services/wompi-receipt-retrieval.service';
import {
  CreateWompiLinkInput,
  WompiLinkDetails,
  WompiLinkDisableResult,
  WompiLinkResult,
  WompiReceiptFile,
  WompiTransactionDetails,
  WompiTransactionStatus,
} from '../types/wompi.types';

function mapResultadoToTransactionStatus(
  tx: WompiTransactionResponse,
): WompiTransactionStatus {
  const normalized = tx.resultadoTransaccion.trim().toLowerCase();
  if (tx.esAprobada === true && normalized === 'exitosaaprobada') {
    return 'APPROVED';
  }
  if (
    normalized.includes('declin') ||
    normalized.includes('rechaz') ||
    normalized === 'exitosadeclinada'
  ) {
    return 'DECLINED';
  }
  if (normalized.includes('anul') || normalized.includes('void')) {
    return 'VOIDED';
  }
  if (
    normalized.includes('fall') ||
    normalized.includes('error') ||
    normalized.includes('expir')
  ) {
    return 'ERROR';
  }
  return 'PENDING';
}

/**
 * Implementación HTTP real de `WompiProvider` conectada a `WompiHttpClient`
 * autenticado con OAuth Bearer (`BE-WOMPI-24`).
 */
@Injectable()
export class HttpWompiProvider implements WompiProvider {
  constructor(
    private readonly wompiHttp: WompiHttpClient,
    private readonly wompiConfig: WompiConfigService,
  ) {}

  public async createLink(
    input: CreateWompiLinkInput,
  ): Promise<WompiLinkResult> {
    const irisUrls = this.wompiConfig.getIrisUrls();
    const forms = this.wompiConfig.getCommercialPaymentForms();

    const request: WompiCreateLinkRequest = {
      identificadorEnlaceComercio: input.reference,
      monto: Number(Number(input.amount).toFixed(2)),
      nombreProducto: input.description,
      cantidad: 1,
      formaPago: {
        permitirTarjetaCreditoDebido: forms.allowCard,
        permitirPagoConPuntoAgricola: forms.allowPuntosAgricola,
        permitirPagoEnCuotasAgricola: forms.allowCuotasAgricola,
        permitirPagoEnBitcoin: forms.allowBitcoin,
        permitePagoQuickPay: forms.allowQuickpay,
      },
      configuracion: {
        urlRedirect: irisUrls.redirectUrl ?? irisUrls.returnUrl ?? undefined,
        urlWebhook: irisUrls.webhookUrl ?? undefined,
        esMontoEditable: false,
        esCantidadEditable: false,
        cantidadPorDefecto: 1,
      },
      ...(input.expiresAt
        ? { vigencia: { fechaFin: input.expiresAt.toISOString() } }
        : {}),
      limitesDeUso: { cantidadMaximaPagosExitosos: 1 },
    };

    const res = await this.wompiHttp.createEnlacePago(request);
    return {
      linkId: String(res.idEnlace),
      urlEnlace: res.urlEnlace,
      qrCodeUrl: res.urlQrCodeEnlace ?? null,
      status: 'ACTIVE',
      reference: input.reference,
      amount: Number(input.amount).toFixed(2),
      currency: (input.currency || 'USD').toUpperCase(),
      expiresAt: input.expiresAt ?? null,
      createdAt: new Date(),
    };
  }

  public async getLink(linkId: string): Promise<WompiLinkDetails> {
    const cleanId = typeof linkId === 'string' ? linkId.trim() : '';
    if (!cleanId) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        'linkId es obligatorio para consultar GET /EnlacePago/{id}.',
        { retryable: false, ambiguous: false },
      );
    }

    const res = await this.wompiHttp.getEnlacePago(cleanId);
    return {
      linkId: String(res.idEnlace),
      urlEnlace: res.urlEnlace,
      status: res.estaActivo === false ? 'DISABLED' : 'ACTIVE',
      amount: Number(res.monto).toFixed(2),
      currency: 'USD',
      reference: res.identificadorEnlaceComercio ?? null,
      transactionId: null,
      expiresAt: null,
    };
  }

  public async disableLink(linkId: string): Promise<WompiLinkDisableResult> {
    const cleanId = typeof linkId === 'string' ? linkId.trim() : '';
    if (!cleanId) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        'linkId es obligatorio para PUT /EnlacePago/{id}/desactivar.',
        { retryable: false, ambiguous: false },
      );
    }

    const res = await this.wompiHttp.disableEnlacePago(cleanId);
    return {
      linkId: String(res.idEnlace ?? cleanId),
      disabled: res.desactivado,
      status: res.desactivado ? 'DISABLED' : 'ACTIVE',
      disabledAt: new Date(),
    };
  }

  public async getTransaction(
    transactionId: string,
  ): Promise<WompiTransactionDetails> {
    const cleanId =
      typeof transactionId === 'string' ? transactionId.trim() : '';
    if (!cleanId) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        'transactionId es obligatorio para consultar GET /TransaccionCompra/{id}.',
        { retryable: false, ambiguous: false },
      );
    }

    const res = await this.wompiHttp.getTransaccionCompra(cleanId);
    const status = mapResultadoToTransactionStatus(res);

    return {
      transactionId: res.idTransaccion,
      linkId:
        res.idEnlace !== undefined && res.idEnlace !== null
          ? String(res.idEnlace)
          : null,
      reference: res.identificadorEnlaceComercio ?? null,
      status,
      amount: Number(res.monto).toFixed(2),
      currency: 'USD',
      authorizationCode: res.codigoAutorizacion ?? null,
      paymentForm: 'UNSPECIFIED',
      cardLastFour: null,
      cardBrand: null,
      processedAt: new Date(res.fechaTransaccion),
      isSandbox: !res.esReal,
      failureReason:
        status === 'APPROVED'
          ? null
          : (res.mensajeError ?? res.resultadoTransaccion),
    };
  }

  public async getReceipt(transactionId: string): Promise<WompiReceiptFile> {
    const cleanId =
      typeof transactionId === 'string' ? transactionId.trim() : '';
    if (!cleanId) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        'transactionId es obligatorio para consultar comprobante.',
        { retryable: false, ambiguous: false },
      );
    }

    const file = await this.wompiHttp.getComprobanteTransaccion(cleanId);
    const { mimeType, extension } = validateWompiReceiptBinary(
      file.content,
      file.contentType,
    );
    return {
      transactionId: cleanId,
      fileName: `wompi-receipt-${cleanId}.${extension}`,
      contentType: mimeType,
      content: Buffer.from(file.content),
      byteLength: file.byteLength,
    };
  }
}
