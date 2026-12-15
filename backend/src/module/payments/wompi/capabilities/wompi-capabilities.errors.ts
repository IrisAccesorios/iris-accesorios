export enum WompiCapabilitiesErrorCode {
  WOMPI_CAPABILITIES_DISABLED = 'WOMPI_CAPABILITIES_DISABLED',
  WOMPI_CAPABILITIES_UNAVAILABLE = 'WOMPI_CAPABILITIES_UNAVAILABLE',
  WOMPI_CAPABILITIES_INVALID_ENVIRONMENT = 'WOMPI_CAPABILITIES_INVALID_ENVIRONMENT',
  WOMPI_ENVIRONMENT_MISMATCH = 'WOMPI_ENVIRONMENT_MISMATCH',
  WOMPI_APP_ID_MISMATCH = 'WOMPI_APP_ID_MISMATCH',
  WOMPI_NO_PAYMENT_METHODS_ENABLED = 'WOMPI_NO_PAYMENT_METHODS_ENABLED',
  WOMPI_INVALID_INSTALLMENTS_SELECTION = 'WOMPI_INVALID_INSTALLMENTS_SELECTION',
}

/**
 * Error de dominio y política comercial *fail-closed* para capacidades de Wompi.
 */
export class WompiCapabilitiesError extends Error {
  public readonly code: WompiCapabilitiesErrorCode;
  public readonly retryable: boolean;

  constructor(
    code: WompiCapabilitiesErrorCode,
    message: string,
    retryable = false,
  ) {
    super(message);
    this.name = 'WompiCapabilitiesError';
    this.code = code;
    this.retryable = retryable;
    Object.setPrototypeOf(this, WompiCapabilitiesError.prototype);
  }

  public toJSON() {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      retryable: this.retryable,
    };
  }
}
