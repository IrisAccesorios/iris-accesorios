/**
 * DTOs externos del contrato OpenAPI v1 de Wompi El Salvador.
 * Estrictamente separados de los DTOs públicos del Ecommerce (`CheckoutDto`).
 */

export interface WompiFormaPagoRequest {
  readonly permitirTarjetaCreditoDebido: boolean;
  readonly permitirPagoConPuntoAgricola: boolean;
  readonly permitirPagoEnCuotasAgricola: boolean;
  readonly permitirPagoEnBitcoin: boolean;
  readonly permitePagoQuickPay: boolean;
}

export interface WompiInfoProductoRequest {
  readonly descripcionProducto?: string;
  readonly urlImagenProducto?: string;
}

export interface WompiConfiguracionEnlaceRequest {
  readonly urlRedirect?: string;
  readonly esMontoEditable?: boolean;
  readonly esCantidadEditable?: boolean;
  readonly cantidadPorDefecto?: number;
  readonly duracionInterfazIntentoMinutos?: number;
  readonly urlWebhook?: string;
  readonly notificarTransaccionCliente?: boolean;
}

export interface WompiVigenciaEnlaceRequest {
  readonly fechaInicio?: string;
  readonly fechaFin?: string;
}

export interface WompiLimitesDeUsoRequest {
  readonly cantidadMaximaPagosExitosos?: number;
  readonly cantidadMaximaPagosFallidos?: number;
}

/**
 * Solicitud externa oficial para `POST /EnlacePago`.
 */
export interface WompiCreateLinkRequest {
  readonly identificadorEnlaceComercio: string;
  readonly monto: number;
  readonly nombreProducto: string;
  readonly formaPago: WompiFormaPagoRequest;
  readonly cantidad?: number;
  readonly infoProducto?: WompiInfoProductoRequest;
  readonly configuracion?: WompiConfiguracionEnlaceRequest;
  readonly vigencia?: WompiVigenciaEnlaceRequest;
  readonly limitesDeUso?: WompiLimitesDeUsoRequest;
}

/**
 * Respuesta externa de `POST /EnlacePago`.
 */
export interface WompiCreateLinkResponse {
  readonly idEnlace: number | string;
  readonly urlEnlace: string;
  readonly urlEnlaceLargo?: string | null;
  readonly urlQrCodeEnlace?: string | null;
  readonly estaProductivo: boolean;
}

/**
 * Respuesta externa de `GET /EnlacePago/{id}`.
 */
export interface WompiGetLinkResponse {
  readonly idEnlace: number | string;
  readonly identificadorEnlaceComercio?: string | null;
  readonly urlEnlace: string;
  readonly urlEnlaceLargo?: string | null;
  readonly urlQrCodeEnlace?: string | null;
  readonly monto: number;
  readonly nombreProducto: string;
  readonly estaProductivo: boolean;
  readonly estaActivo?: boolean;
  readonly fechaCreacion?: string | null;
  readonly formaPago?: Partial<WompiFormaPagoRequest>;
}

/**
 * Respuesta externa de `PUT /EnlacePago/{id}/desactivar`.
 */
export interface WompiDisableLinkResponse {
  readonly idEnlace?: number | string | null;
  readonly estaActivo?: boolean;
  readonly desactivado: boolean;
}

/**
 * Respuesta externa de `GET /TransaccionCompra/{id}`.
 */
export interface WompiTransactionResponse {
  readonly idTransaccion: string;
  readonly esReal: boolean;
  readonly esAprobada: boolean;
  readonly codigoAutorizacion?: string | null;
  readonly monto: number;
  readonly fechaTransaccion: string;
  readonly resultadoTransaccion: string;
  readonly idEnlace?: number | string | null;
  readonly identificadorEnlaceComercio?: string | null;
  readonly idAplicativo?: string | null;
  readonly formaPago?: string | null;
  readonly mensajeError?: string | null;
}

/**
 * Elemento de `cuotasDisponibles` en `GET /Aplicativo`.
 */
export interface WompiCuotaDisponibleDto {
  readonly cantidadCuotas: number;
  readonly tasa: number;
}

/**
 * Respuesta externa oficial de `GET /Aplicativo`.
 */
export interface WompiAplicativoResponse {
  readonly idAplicativo: string;
  readonly clientIdApi?: string | null;
  readonly numeroCuenta?: string | null;
  readonly nombre?: string | null;
  readonly urlAplicativo?: string | null;
  readonly estaProductivo?: boolean;
  readonly esProductiva?: boolean;
  readonly urlLogo?: string | null;
  readonly aplicaPagoConPuntos?: boolean;
  readonly aplicaPagoConBitcoin?: boolean;
  readonly aplicaPagoConQuickPay?: boolean;
  readonly cuotasDisponibles?: readonly WompiCuotaDisponibleDto[];
  readonly estado?: string | null;
}
