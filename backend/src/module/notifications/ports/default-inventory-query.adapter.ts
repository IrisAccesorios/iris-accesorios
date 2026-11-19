import { Injectable, Optional, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { InventoryQueryPort } from '../interfaces/inventory-query.port';

@Injectable()
export class DefaultInventoryQueryAdapter implements InventoryQueryPort {
  private readonly logger = new Logger(DefaultInventoryQueryAdapter.name);

  constructor(
    @Optional()
    private readonly dataSource?: DataSource,
  ) {}

  async countOutOfStockProducts(): Promise<number> {
    if (!this.dataSource || !this.dataSource.isInitialized) {
      return 0;
    }
    const queryRunner = this.dataSource.createQueryRunner();
    try {
      const result = await queryRunner.query(
        `SELECT COUNT(*)::int AS count FROM inventories WHERE (stock <= 0 OR stock IS NULL OR status = 'OUT_OF_STOCK') AND deleted_at IS NULL`,
      );
      return Number(result[0]?.count || 0);
    } catch (err: any) {
      this.logger.error(
        `Error al consultar productos sin stock: ${err?.message || err}`,
        err?.stack || err,
      );
      return 0;
    } finally {
      await queryRunner.release();
    }
  }
}
