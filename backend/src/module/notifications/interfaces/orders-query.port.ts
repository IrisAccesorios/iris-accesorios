export const ORDERS_QUERY_PORT = 'ORDERS_QUERY_PORT';

export interface OrdersQueryPort {
  /**
   * Obtiene el conteo escalar de pedidos pendientes en tiempo real desde el dominio de Orders.
   * Excluye registros eliminados (soft-deleted) o cancelados.
   */
  countPendingOrders(): Promise<number>;
}
