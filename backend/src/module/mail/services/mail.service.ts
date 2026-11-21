/**
 * Contrato de compatibilidad del antiguo MailService usado opcionalmente
 * por los servicios Auth y Users del ERP.
 *
 * Esta clase abstracta NO es un proveedor de NestJS. MailModule no la
 * registra y, por tanto, @Optional() deja la dependencia sin inyectar.
 * No se activan correos del ERP ni se modifica el envío de OTP del e-commerce.
 * Los tests existentes pueden registrar un mock con provide: MailService.
 */
export interface LegacyMailResult {
  status: string;
  providerMessageId?: string;
}

export abstract class MailService {
  abstract sendUserInvitationEmail(
    to: string,
    tokenOrTemporaryPassword: string,
    fullName?: string,
    correlationId?: string,
  ): Promise<LegacyMailResult>;

  abstract sendPasswordResetEmail(
    to: string,
    token: string,
    fullName?: string,
    correlationId?: string,
  ): Promise<LegacyMailResult>;
}
