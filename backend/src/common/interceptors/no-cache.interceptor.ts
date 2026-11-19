import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { Response } from 'express';

/**
 * Interceptor de seguridad HTTP para políticas de almacenamiento en caché.
 *
 * Configura de forma estricta las cabeceras HTTP de respuesta:
 * - Cache-Control: private, no-store, no-cache, must-revalidate, max-age=0
 * - Pragma: no-cache
 * - Expires: 0
 * - Surrogate-Control: no-store
 *
 * PREVENCIÓN DE FUGAS DE DATOS (OWASP / PCI-DSS / NIST SP 800-53):
 * Impide que proxies intermedios, CDNs compartidas, balanceadores o cachés
 * de navegadores en dispositivos multiusuario almacenen en memoria o disco
 * agregados contables, KPIs financieros o métricas de ventas pertenecientes
 * a una sesión específica o sucursal particular.
 */
@Injectable()
export class NoCacheInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const ctx = context.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (response && typeof response.setHeader === 'function') {
      response.setHeader(
        'Cache-Control',
        'private, no-store, no-cache, must-revalidate, max-age=0',
      );
      response.setHeader('Pragma', 'no-cache');
      response.setHeader('Expires', '0');
      response.setHeader('Surrogate-Control', 'no-store');
      response.setHeader('Vary', 'Accept, Authorization, X-Branch-Id');
    }

    return next.handle();
  }
}
