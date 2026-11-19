import { DashboardGranularity } from '../enums/dashboard.enums';

export interface RawTimeSeriesPoint {
  /** Timestamp local o truncado según el agrupamiento */
  timeBucket: string | Date;
  /** Ingresos agregados en formato numérico o string SQL */
  revenue: string | number;
  /** Cantidad de órdenes contabilizadas */
  salesCount: string | number;
}

export interface DensifiedTimeSeriesPoint {
  /** Índice ordinal secuencial en la serie (1-based) */
  index: number;
  /** Nombre formal del intervalo (ej. "Semana 1", "08:00", "2026-10-12") */
  bucket: string;
  /** Etiqueta amigable lista para el eje X de la interfaz */
  label: string;
  /** Marca de tiempo UTC inicial del bucket (inclusiva, ISO 8601) */
  startUtc: string;
  /** Marca de tiempo UTC final del bucket (exclusiva, ISO 8601) */
  endUtcExclusive: string;
  /** Indica si es una semana parcial truncada por corte de mes o período */
  isPartial: boolean;
  /** Cantidad de días contenidos en el bucket */
  daysCount: number;
  /** Ingreso total contabilizado con 2 decimales seguros */
  revenue: number;
  /** Cantidad de órdenes procesadas */
  salesCount: number;
  /** Ticket promedio (null si salesCount es 0) */
  averageTicket: number | null;
}

export interface TimeSeriesWindowContext {
  /** Límite inferior UTC inclusivo */
  startUtc: Date;
  /** Límite superior UTC exclusivo */
  endUtcExclusive: Date;
  /** Granularidad de la serie */
  granularity: DashboardGranularity;
  /** Zona horaria IANA de negocio (por defecto America/El_Salvador) */
  timezone?: string;
  /** Año de referencia si aplica */
  year?: number;
  /** Mes base 0 (0 = Ene, 9 = Oct) si aplica */
  monthIndex?: number;
}

export interface InternalBucketDefinition {
  index: number;
  bucket: string;
  label: string;
  startUtc: Date;
  endUtcExclusive: Date;
  isPartial: boolean;
  daysCount: number;
  matchKey: string;
}

const MONTH_NAMES_SPANISH = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

/**
 * Función pura encargada de la densificación temporal (Zero-Filling).
 * Garantiza una cuadrícula continua sin huecos temporales y sin duplicidad de datos.
 */
export function densifyTimeSeries(
  rawPoints: RawTimeSeriesPoint[],
  context: TimeSeriesWindowContext,
): DensifiedTimeSeriesPoint[] {
  const definitions = generateContinuousBuckets(context);

  // Mapeo indexado por matchKey y/o timestamp para lookup O(1)
  const rawMap = new Map<string, { revenue: number; salesCount: number }>();

  for (const raw of rawPoints) {
    const key = normalizeRawKey(raw.timeBucket, context.granularity);
    const prev = rawMap.get(key) || { revenue: 0, salesCount: 0 };
    const rev =
      typeof raw.revenue === 'number'
        ? raw.revenue
        : parseFloat(raw.revenue || '0');
    const cnt =
      typeof raw.salesCount === 'number'
        ? raw.salesCount
        : parseInt(String(raw.salesCount || '0'), 10);

    rawMap.set(key, {
      revenue: Math.round((prev.revenue + rev) * 100) / 100,
      salesCount: prev.salesCount + cnt,
    });
  }

  return definitions.map((def) => {
    // Buscar coincidencia por clave canónica
    const matched =
      rawMap.get(def.matchKey) ||
      rawMap.get(def.startUtc.toISOString()) ||
      findMatchingByRange(def, rawPoints);

    const revenue = matched ? Math.round(matched.revenue * 100) / 100 : 0.0;
    const salesCount = matched ? matched.salesCount : 0;
    const averageTicket =
      salesCount > 0 ? Math.round((revenue / salesCount) * 100) / 100 : null;

    return {
      index: def.index,
      bucket: def.bucket,
      label: def.label,
      startUtc: def.startUtc.toISOString(),
      endUtcExclusive: def.endUtcExclusive.toISOString(),
      isPartial: def.isPartial,
      daysCount: def.daysCount,
      revenue,
      salesCount,
      averageTicket,
    };
  });
}

/**
 * Genera la cuadrícula canónica continua de intervalos contiguos según la granularidad.
 */
export function generateContinuousBuckets(
  context: TimeSeriesWindowContext,
): InternalBucketDefinition[] {
  switch (context.granularity) {
    case DashboardGranularity.HOUR:
      return generateHourlyBuckets(context.startUtc, context.endUtcExclusive);
    case DashboardGranularity.DAY:
      return generateDailyBuckets(context.startUtc, context.endUtcExclusive);
    case DashboardGranularity.WEEK:
      return generateWeeklyBuckets(context.startUtc, context.endUtcExclusive);
    case DashboardGranularity.MONTH:
      return generateMonthlyBuckets(context.startUtc, context.endUtcExclusive);
    default:
      return generateDailyBuckets(context.startUtc, context.endUtcExclusive);
  }
}

/**
 * Genera buckets horarios (24 puntos para TODAY o bloques de 1 hora)
 * en zona UTC-6 (06:00 UTC = 00:00 local).
 */
function generateHourlyBuckets(
  startUtc: Date,
  endUtcExclusive: Date,
): InternalBucketDefinition[] {
  const buckets: InternalBucketDefinition[] = [];
  let curr = new Date(startUtc.getTime());
  let idx = 1;

  while (curr.getTime() < endUtcExclusive.getTime()) {
    const next = new Date(curr.getTime() + 60 * 60 * 1000);
    // Calcular hora en zona UTC-6
    const localHour = (curr.getUTCHours() - 6 + 24) % 24;
    const hourStr = `${String(localHour).padStart(2, '0')}:00`;

    buckets.push({
      index: idx,
      bucket: hourStr,
      label: `${hourStr} - ${String((localHour + 1) % 24).padStart(2, '0')}:00`,
      startUtc: new Date(curr.getTime()),
      endUtcExclusive: new Date(
        Math.min(next.getTime(), endUtcExclusive.getTime()),
      ),
      isPartial: false,
      daysCount: 1 / 24,
      matchKey: curr.toISOString().slice(0, 13), // YYYY-MM-DDTHH
    });

    curr = next;
    idx++;
  }

  return buckets;
}

/**
 * Genera buckets diarios continuos en hora local (de 06:00Z a 06:00Z del día siguiente).
 */
function generateDailyBuckets(
  startUtc: Date,
  endUtcExclusive: Date,
): InternalBucketDefinition[] {
  const buckets: InternalBucketDefinition[] = [];
  let curr = new Date(startUtc.getTime());
  let idx = 1;

  while (curr.getTime() < endUtcExclusive.getTime()) {
    const next = new Date(curr.getTime() + 24 * 60 * 60 * 1000);
    // Fecha local YYYY-MM-DD (desplazada -6 horas de UTC)
    const localDate = new Date(curr.getTime() - 6 * 60 * 60 * 1000);
    const dateStr = localDate.toISOString().slice(0, 10);
    const day = localDate.getUTCDate();
    const month = MONTH_NAMES_SPANISH[localDate.getUTCMonth()];

    buckets.push({
      index: idx,
      bucket: dateStr,
      label: `${String(day).padStart(2, '0')} ${month}`,
      startUtc: new Date(curr.getTime()),
      endUtcExclusive: new Date(
        Math.min(next.getTime(), endUtcExclusive.getTime()),
      ),
      isPartial: false,
      daysCount: 1,
      matchKey: dateStr,
    });

    curr = next;
    idx++;
  }

  return buckets;
}

/**
 * Genera semanas particionadas con corte estricto de mes (US-52).
 * Lunes a Domingo, cortando exactamente en los límites del mes solicitado.
 */
function generateWeeklyBuckets(
  startUtc: Date,
  endUtcExclusive: Date,
): InternalBucketDefinition[] {
  const buckets: InternalBucketDefinition[] = [];
  // Proyectar fechas locales (restando 6 horas)
  const localStart = new Date(startUtc.getTime() - 6 * 60 * 60 * 1000);
  const localEnd = new Date(endUtcExclusive.getTime() - 6 * 60 * 60 * 1000 - 1); // Último milisegundo inclusivo

  const year = localStart.getUTCFullYear();
  const month = localStart.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  let currentDay = localStart.getUTCDate();
  const targetEndDay =
    localStart.getUTCMonth() === localEnd.getUTCMonth()
      ? localEnd.getUTCDate()
      : daysInMonth;

  let weekNumber = 1;

  while (currentDay <= targetEndDay) {
    const startDay = currentDay;
    const startObj = new Date(Date.UTC(year, month, startDay));
    const dayOfWeek = startObj.getUTCDay(); // 0 = Domingo, 1 = Lunes, ..., 6 = Sábado

    // Días hasta el domingo (si es domingo, 0 días restantes)
    const daysToSunday = dayOfWeek === 0 ? 0 : 7 - dayOfWeek;
    let endDay = startDay + daysToSunday;

    if (endDay > targetEndDay) {
      endDay = targetEndDay;
    }

    const daysCount = endDay - startDay + 1;
    const isPartial = daysCount < 7;

    const bStartUtc = new Date(Date.UTC(year, month, startDay, 6, 0, 0, 0));
    const bEndUtcExclusive = new Date(
      Date.UTC(year, month, endDay + 1, 6, 0, 0, 0),
    );

    const monthAbbr = MONTH_NAMES_SPANISH[month] || '';
    const label = `${String(startDay).padStart(2, '0')} ${monthAbbr} - ${String(endDay).padStart(2, '0')} ${monthAbbr}`;

    buckets.push({
      index: weekNumber,
      bucket: `Semana ${weekNumber}`,
      label,
      startUtc: bStartUtc,
      endUtcExclusive: bEndUtcExclusive,
      isPartial,
      daysCount,
      matchKey: `Semana ${weekNumber}`,
    });

    currentDay = endDay + 1;
    weekNumber++;
  }

  return buckets;
}

/**
 * Genera meses continuos para la vista anual (12 puntos de Ene a Dic).
 */
function generateMonthlyBuckets(
  startUtc: Date,
  endUtcExclusive: Date,
): InternalBucketDefinition[] {
  const buckets: InternalBucketDefinition[] = [];
  const localStart = new Date(startUtc.getTime() - 6 * 60 * 60 * 1000);
  const year = localStart.getUTCFullYear();

  for (let m = 0; m < 12; m++) {
    const bStartUtc = new Date(Date.UTC(year, m, 1, 6, 0, 0, 0));
    const nextMonthYear = m === 11 ? year + 1 : year;
    const nextMonthIndex = (m + 1) % 12;
    const bEndUtcExclusive = new Date(
      Date.UTC(nextMonthYear, nextMonthIndex, 1, 6, 0, 0, 0),
    );

    const monthName = MONTH_NAMES_SPANISH[m];
    const daysInMonth = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();

    buckets.push({
      index: m + 1,
      bucket: monthName,
      label: `${monthName} ${year}`,
      startUtc: bStartUtc,
      endUtcExclusive: bEndUtcExclusive,
      isPartial: false,
      daysCount: daysInMonth,
      matchKey: `${year}-${String(m + 1).padStart(2, '0')}`,
    });
  }

  return buckets;
}

function normalizeRawKey(
  rawBucket: string | Date,
  granularity: DashboardGranularity,
): string {
  if (rawBucket instanceof Date) {
    if (granularity === DashboardGranularity.HOUR) {
      return rawBucket.toISOString().slice(0, 13);
    }
    return rawBucket.toISOString().slice(0, 10);
  }
  const str = String(rawBucket).trim();
  // Si viene en formato fecha completa
  if (str.length >= 10 && str[4] === '-' && str[7] === '-') {
    if (granularity === DashboardGranularity.MONTH) {
      return str.slice(0, 7);
    }
    if (granularity === DashboardGranularity.HOUR && str.length >= 13) {
      return str.slice(0, 13);
    }
    return str.slice(0, 10);
  }
  return str;
}

function findMatchingByRange(
  def: InternalBucketDefinition,
  rawPoints: RawTimeSeriesPoint[],
): { revenue: number; salesCount: number } | null {
  for (const raw of rawPoints) {
    if (raw.timeBucket instanceof Date) {
      const t = raw.timeBucket.getTime();
      if (t >= def.startUtc.getTime() && t < def.endUtcExclusive.getTime()) {
        const rev =
          typeof raw.revenue === 'number'
            ? raw.revenue
            : parseFloat(raw.revenue || '0');
        const cnt =
          typeof raw.salesCount === 'number'
            ? raw.salesCount
            : parseInt(String(raw.salesCount || '0'), 10);
        return { revenue: rev, salesCount: cnt };
      }
    }
  }
  return null;
}
