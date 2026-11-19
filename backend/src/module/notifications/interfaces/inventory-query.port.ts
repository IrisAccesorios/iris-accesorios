export const INVENTORY_QUERY_PORT = 'INVENTORY_QUERY_PORT';

export interface InventoryQueryPort {
  /**
   * Obtiene el conteo escalar de productos sin stock (existencias <= 0) en tiempo real desde el dominio de Inventory.
   * Excluye productos o inventarios eliminados (soft-deleted) o inactivos.
   */
  countOutOfStockProducts(): Promise<number>;
}
