import { HttpException, HttpStatus } from '@nestjs/common';

export class LegalAcceptanceRequiredException extends HttpException {
  constructor(details?: any) {
    super(
      {
        success: false,
        error: {
          code: 'LEGAL_ACCEPTANCE_REQUIRED',
          message:
            'Se requiere la aceptación explícita de los Términos y Condiciones y la Política de Privacidad vigentes.',
          details: details ?? {},
        },
        timestamp: new Date().toISOString(),
      },
      HttpStatus.BAD_REQUEST,
    );
  }
}

export class LegalDocumentVersionChangedException extends HttpException {
  constructor(details?: any) {
    super(
      {
        success: false,
        error: {
          code: 'LEGAL_DOCUMENT_VERSION_CHANGED',
          message:
            'La versión del documento legal aceptada ya no es la vigente. Por favor verifique y acepte la última versión.',
          details: details ?? {},
        },
        timestamp: new Date().toISOString(),
      },
      HttpStatus.CONFLICT,
    );
  }
}

export class LegalReacceptanceRequiredException extends HttpException {
  constructor(details?: any) {
    super(
      {
        success: false,
        error: {
          code: 'LEGAL_REACCEPTANCE_REQUIRED',
          message:
            'Existen modificaciones vigentes en los documentos legales que debe aceptar antes de continuar con la compra.',
          details: details ?? {},
        },
        timestamp: new Date().toISOString(),
      },
      HttpStatus.CONFLICT,
    );
  }
}

export class LegalDocumentNotPublishedException extends HttpException {
  constructor(details?: any) {
    super(
      {
        success: false,
        error: {
          code: 'LEGAL_DOCUMENT_NOT_PUBLISHED',
          message:
            'Uno o más documentos legales requeridos no se encuentran publicados en el sistema.',
          details: details ?? {},
        },
        timestamp: new Date().toISOString(),
      },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
