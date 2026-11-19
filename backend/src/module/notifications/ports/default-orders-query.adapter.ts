import { Injectable, Optional, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { OrdersQueryPort } from '../interfaces/orders-query.port';

@Injectable()
export class DefaultOrdersQueryAdapter implements OrdersQueryPort {
  private readonly logger = new Logger(DefaultOrdersQueryAdapter.name);

  constructor(
    @Optional()
    private readonly dataSource?: DataSource,
  ) {}

  async countPendingOrders(): Promise<number> {
    if (!this.dataSource || !this.dataSource.isInitialized) {
      return 0;
    }
    const queryRunner = this.dataSource.createQueryRunner();
    try {
      const result = await queryRunner.query(
        `SELECT COUNT(*)::int AS count FROM orders WHERE status IN ('NEW', 'PENDING')`,
      );
      return Number(result[0]?.count || 0);
    } catch (err: any) {
      this.logger.error(
        `Error al consultar pedidos pendientes: ${err?.message || err}`,
        err?.stack || err,
      );
      return 0;
    } finally {
      await queryRunner.release();
    }
  }
}
