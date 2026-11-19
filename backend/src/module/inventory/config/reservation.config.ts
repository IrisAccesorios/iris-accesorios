export interface ReservationConfig {
  /** Tiempo de vida de la reserva para checkout en línea con tarjeta o pasarela externa (en minutos) */
  WEB_CHECKOUT_TTL_MINUTES: number;
  /** Tiempo de vida de la reserva para compras con pago o retiro en tienda física (en horas / 72h = 3 días) */
  STORE_PICKUP_TTL_HOURS: number;
  /** Tamaño de lote por defecto para el procesamiento por lotes con FOR UPDATE SKIP LOCKED */
  DEFAULT_BATCH_SIZE: number;
  /** Intervalo en milisegundos para la ejecución periódica del worker en segundo plano */
  CRON_INTERVAL_MS: number;
}

export const RESERVATION_CONFIG: ReservationConfig = {
  WEB_CHECKOUT_TTL_MINUTES: 15,
  STORE_PICKUP_TTL_HOURS: 72,
  DEFAULT_BATCH_SIZE: 100,
  CRON_INTERVAL_MS: 60_000,
};
