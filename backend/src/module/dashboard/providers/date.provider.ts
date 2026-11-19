import { Injectable } from '@nestjs/common';

/**
 * Token de inyección para DateProvider en el contenedor IoC de NestJS.
 */
export const DATE_PROVIDER = 'DATE_PROVIDER';

/**
 * Contrato de abstracción temporal (Clock / DateProvider).
 * Desacopla la obtención del tiempo del reloj del sistema operativo,
 * permitiendo congelar el tiempo en pruebas y garantizar consistencia
 * a lo largo del ciclo de vida de una solicitud.
 */
export abstract class DateProvider {
  /**
   * Retorna el instante actual en UTC como objeto Date.
   */
  abstract now(): Date;
}

/**
 * Implementación de producción que utiliza el reloj del sistema.
 */
@Injectable()
export class SystemDateProvider implements DateProvider {
  now(): Date {
    return new Date();
  }
}

/**
 * Implementación determinista para pruebas unitarias e integración.
 * Permite fijar un instante temporal inmutable.
 */
export class FixedDateProvider implements DateProvider {
  private currentInstant: Date;

  constructor(fixedInstant: Date | string | number) {
    this.currentInstant = new Date(fixedInstant);
  }

  now(): Date {
    return new Date(this.currentInstant.getTime());
  }

  /**
   * Permite avanzar o cambiar el instante congelado durante un escenario de prueba.
   */
  setNow(instant: Date | string | number): void {
    this.currentInstant = new Date(instant);
  }
}
