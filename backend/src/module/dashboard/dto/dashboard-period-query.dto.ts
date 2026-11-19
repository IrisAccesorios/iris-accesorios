import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  Validate,
} from 'class-validator';
import { DashboardPeriodEnum } from '../enums/dashboard.enums';

/**
 * Función utilitaria que valida exhaustivamente el formato estricto YYYY-MM-DD
 * y la existencia física real de la fecha en el calendario gregoriano (año bisiesto, 28/29/30/31 días).
 */
export function validateStrictCalendarDate(dateString: unknown): {
  isValid: boolean;
  message?: string;
  parsedDate?: Date;
} {
  if (typeof dateString !== 'string') {
    return { isValid: false, message: 'Debe ser una cadena de texto' };
  }

  // 1. Verificación de formato estricto YYYY-MM-DD
  const regex = /^\d{4}-\d{2}-\d{2}$/;
  if (!regex.test(dateString)) {
    return {
      isValid: false,
      message:
        'Debe cumplir con el formato estricto YYYY-MM-DD (ej. 2026-10-12)',
    };
  }

  const parts = dateString.split('-');
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);

  // 2. Rango de mes
  if (month < 1 || month > 12) {
    return {
      isValid: false,
      message: `El mes ${month} es inválido. Debe estar entre 01 y 12`,
    };
  }

  // 3. Verificación de día real en el mes (construyendo fecha UTC exacta)
  const utcDate = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));

  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return {
      isValid: false,
      message: `La fecha ${dateString} es físicamente inexistente en el calendario (ej. día no válido para el mes o año bisiesto)`,
    };
  }

  return { isValid: true, parsedDate: utcDate };
}

/**
 * Validador personalizado por campo para verificar formato y fecha de calendario válida.
 */
@ValidatorConstraint({ name: 'IsStrictCalendarDate', async: false })
export class IsStrictCalendarDateConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value === undefined || value === null) return true; // La obligatoriedad se evalúa en el constraint de período
    return validateStrictCalendarDate(value).isValid;
  }

  defaultMessage(args: ValidationArguments): string {
    const result = validateStrictCalendarDate(args.value);
    return (
      result.message ||
      `${args.property} no es una fecha válida en formato YYYY-MM-DD`
    );
  }
}

export function IsStrictCalendarDate(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: IsStrictCalendarDateConstraint,
    });
  };
}

/**
 * Validador de consistencia integral a nivel de clase para:
 * 1. Exigencia de startDate y endDate cuando period es CUSTOM.
 * 2. Prohibición de startDate y endDate cuando period NO es CUSTOM.
 * 3. Verificación de no-inversión (startDate <= endDate).
 * 4. Verificación de intervalo máximo de 366 días.
 */
@ValidatorConstraint({ name: 'DashboardPeriodIntegrity', async: false })
export class DashboardPeriodIntegrityConstraint implements ValidatorConstraintInterface {
  private errorMessage = 'Parámetros de consulta de período inválidos';

  validate(_value: unknown, args: ValidationArguments): boolean {
    const dto = args.object as DashboardPeriodQueryDto;
    const period = dto.period ?? DashboardPeriodEnum.MONTH;

    // REGLA 1: Si el período NO es CUSTOM, rechazar presencia de startDate o endDate
    if (period !== DashboardPeriodEnum.CUSTOM) {
      if (
        dto.startDate !== undefined &&
        dto.startDate !== null &&
        dto.startDate !== ''
      ) {
        this.errorMessage = `startDate solo está permitido cuando period es CUSTOM. Para períodos predefinidos (${period}), no envíes fechas personalizadas.`;
        return false;
      }
      if (
        dto.endDate !== undefined &&
        dto.endDate !== null &&
        dto.endDate !== ''
      ) {
        this.errorMessage = `endDate solo está permitido cuando period es CUSTOM. Para períodos predefinidos (${period}), no envíes fechas personalizadas.`;
        return false;
      }
      return true;
    }

    // REGLA 2: Si el período ES CUSTOM, startDate y endDate son estrictamente obligatorios
    if (!dto.startDate) {
      this.errorMessage = 'startDate es obligatorio cuando period es CUSTOM';
      return false;
    }

    if (!dto.endDate) {
      this.errorMessage = 'endDate es obligatorio cuando period es CUSTOM';
      return false;
    }

    // Validar formato y existencia real de las fechas
    const startValidation = validateStrictCalendarDate(dto.startDate);
    if (!startValidation.isValid || !startValidation.parsedDate) {
      this.errorMessage = `startDate: ${startValidation.message}`;
      return false;
    }

    const endValidation = validateStrictCalendarDate(dto.endDate);
    if (!endValidation.isValid || !endValidation.parsedDate) {
      this.errorMessage = `endDate: ${endValidation.message}`;
      return false;
    }

    const startDate = startValidation.parsedDate;
    const endDate = endValidation.parsedDate;

    // REGLA 3: startDate <= endDate (rechazar rangos invertidos)
    if (startDate.getTime() > endDate.getTime()) {
      this.errorMessage = `Rango invertido inválido: startDate (${dto.startDate}) no puede ser posterior a endDate (${dto.endDate})`;
      return false;
    }

    // REGLA 4: Intervalo máximo de 366 días (1 año calendario)
    const differenceInDays =
      (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24);

    if (differenceInDays > 366) {
      this.errorMessage = `El intervalo entre startDate y endDate excede el límite máximo permitido de 366 días (días solicitados: ${Math.round(differenceInDays)})`;
      return false;
    }

    return true;
  }

  defaultMessage(): string {
    return this.errorMessage;
  }
}

/**
 * DTO para la validación estricta de períodos y rangos temporales en consultas del Dashboard.
 */
export class DashboardPeriodQueryDto {
  @ApiPropertyOptional({
    enum: DashboardPeriodEnum,
    default: DashboardPeriodEnum.MONTH,
    description:
      'Período temporal predefinido del Dashboard. Opciones: TODAY (día actual 00:00-24:00 local), WEEK (semana ISO Lun-Dom), MONTH (mes calendario en curso), YEAR (año calendario en curso), o CUSTOM (rango manual exigiendo startDate y endDate en YYYY-MM-DD). Si se omite, aplica MONTH por defecto.',
    example: DashboardPeriodEnum.MONTH,
  })
  @IsOptional()
  @IsEnum(DashboardPeriodEnum, {
    message:
      'El período debe ser uno de los siguientes valores: TODAY, WEEK, MONTH, YEAR, CUSTOM',
  })
  period?: DashboardPeriodEnum = DashboardPeriodEnum.MONTH;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2026-10-01',
    description:
      "Fecha de inicio en formato estricto YYYY-MM-DD (calendario gregoriano). OBLIGATORIA y válida ÚNICAMENTE cuando period='CUSTOM'. Prohibida para períodos predefinidos.",
  })
  @IsOptional()
  @IsStrictCalendarDate()
  startDate?: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2026-10-31',
    description:
      "Fecha de fin inclusiva en formato estricto YYYY-MM-DD (calendario gregoriano). OBLIGATORIA y válida ÚNICAMENTE cuando period='CUSTOM'. Prohibida para períodos predefinidos. El rango no debe invertirse ni exceder 366 días.",
  })
  @IsOptional()
  @IsStrictCalendarDate()
  endDate?: string;

  /**
   * Validación a nivel de clase para integridad cruzada entre period, startDate y endDate.
   */
  @Validate(DashboardPeriodIntegrityConstraint)
  protected readonly _integrityCheck?: unknown;
}
