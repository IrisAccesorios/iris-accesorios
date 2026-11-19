import {
  Injectable,
  Inject,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import {
  ORDERS_QUERY_PORT,
} from '../interfaces/orders-query.port';
import type { OrdersQueryPort } from '../interfaces/orders-query.port';
import {
  INVENTORY_QUERY_PORT,
} from '../interfaces/inventory-query.port';
import type { InventoryQueryPort } from '../interfaces/inventory-query.port';
import { KpiCountResponseDto } from '../dto/kpi-count-response.dto';

@Injectable()
export class NotificationKpiService {
  private readonly logger = new Logger(NotificationKpiService.name);

  constructor(
    @Inject(ORDERS_QUERY_PORT)
    private readonly ordersQueryPort: OrdersQueryPort,
    @Inject(INVENTORY_QUERY_PORT)
    private readonly inventoryQueryPort: InventoryQueryPort,
  ) {}

  async getPendingOrdersCount(): Promise<KpiCountResponseDto> {
    try {
      const count = await this.ordersQueryPort.countPendingOrders();
      return { count: typeof count === 'number' && count >= 0 ? count : 0 };
    } catch (error) {
      this.logger.error(
        `[KPI Pedidos Pendientes] Error en puerto de dominio: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw new InternalServerErrorException(
        'Error al consultar el KPI de pedidos pendientes',
      );
    }
  }

  async getOutOfStockProductsCount(): Promise<KpiCountResponseDto> {
    try {
      const count = await this.inventoryQueryPort.countOutOfStockProducts();
      return { count: typeof count === 'number' && count >= 0 ? count : 0 };
    } catch (error) {
      this.logger.error(
        `[KPI Productos Sin Stock] Error en puerto de dominio: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw new InternalServerErrorException(
        'Error al consultar el KPI de productos sin stock',
      );
    }
  }
}
