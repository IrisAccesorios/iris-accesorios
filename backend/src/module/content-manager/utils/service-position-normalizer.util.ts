import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  CONTENT_SERVICE_MAX_POSITION,
  CONTENT_SERVICE_MIN_POSITION,
} from '../constants/content-manager.constants';

export interface PositionableService {
  id?: string;
  position: number;
  [key: string]: any;
}

export class ServicePositionNormalizer {
  public static readonly MAX_SERVICES = CONTENT_SERVICE_MAX_POSITION;
  public static readonly MIN_SERVICE_POSITION = CONTENT_SERVICE_MIN_POSITION;

  /**
   * Compacta una lista de servicios asegurando que las posiciones
   * sean una secuencia estricta y continua 1..N sin huecos.
   */
  public static compact<T extends PositionableService>(services: T[]): T[] {
    const sorted = [...services].sort((a, b) => {
      if (a.position !== b.position) {
        return a.position - b.position;
      }
      return (a.id ?? '').localeCompare(b.id ?? '');
    });

    return sorted.map((service, index) => ({
      ...service,
      position: index + 1,
    }));
  }

  /**
   * Prepara e inserta un nuevo servicio en la posición objetivo especificada (1..6).
   * Desplaza hacia adelante (+1) los servicios existentes cuya posición sea >= targetPosition.
   * Valida que no se exceda la cardinalidad máxima permitida (6 servicios activos).
   */
  public static normalizeForInsert<T extends PositionableService>(
    existingServices: T[],
    newService: T,
    desiredPosition?: number,
  ): {
    updatedExisting: T[];
    normalizedNew: T;
    allOrdered: T[];
  } {
    if (existingServices.length >= this.MAX_SERVICES) {
      throw new BadRequestException(
        `Se ha alcanzado el límite máximo de ${this.MAX_SERVICES} servicios activos.`,
      );
    }

    const compacted = this.compact(existingServices);
    let targetPos = desiredPosition ?? compacted.length + 1;

    if (targetPos < this.MIN_SERVICE_POSITION) {
      targetPos = this.MIN_SERVICE_POSITION;
    }
    if (targetPos > compacted.length + 1) {
      targetPos = compacted.length + 1;
    }

    const updatedExisting = compacted.map((service) => {
      if (service.position >= targetPos) {
        return {
          ...service,
          position: service.position + 1,
        };
      }
      return { ...service };
    });

    const normalizedNew = {
      ...newService,
      position: targetPos,
    };

    const allOrdered = [...updatedExisting, normalizedNew].sort(
      (a, b) => a.position - b.position,
    );

    return {
      updatedExisting,
      normalizedNew,
      allOrdered,
    };
  }

  /**
   * Reubica un servicio existente en una nueva posición (1..6) y recompacta
   * la secuencia completa a 1..N sin duplicados ni huecos.
   */
  public static normalizeForReorder<T extends PositionableService>(
    services: T[],
    targetId: string,
    targetPosition: number,
  ): T[] {
    const existing = services.find((s) => s.id === targetId);
    if (!existing) {
      throw new NotFoundException(
        `No se encontró el servicio con ID ${targetId} para reordenar.`,
      );
    }

    const clampedPosition = Math.max(
      this.MIN_SERVICE_POSITION,
      Math.min(targetPosition, services.length),
    );

    const remaining = services
      .filter((s) => s.id !== targetId)
      .sort((a, b) => a.position - b.position);

    remaining.splice(clampedPosition - 1, 0, { ...existing });

    return remaining.map((service, index) => ({
      ...service,
      position: index + 1,
    }));
  }

  /**
   * Normaliza los servicios restantes tras eliminar lógicamente (soft-delete)
   * un servicio, reajustando la secuencia a 1..N.
   */
  public static normalizeAfterRemoval<T extends PositionableService>(
    remainingServices: T[],
  ): T[] {
    return this.compact(remainingServices);
  }
}
