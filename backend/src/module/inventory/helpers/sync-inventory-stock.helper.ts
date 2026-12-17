// src/inventory/helpers/sync-inventory-stock.helper.ts
import { EntityManager } from 'typeorm';
import { Inventory } from '../entities/inventory.entity';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { InventoryStatus } from '../enums/inventory-status.enum';
import { Product } from '../../products/entities/product.entity';
import { ProductStatus } from '../../products/enums/product-status.enum';
import { ProductPauseReason } from '../../products/enums/product-pause-reason.enum';

/**
 * Fuente única de verdad para sincronizar stock, mínimo, estado del inventario
 * y disponibilidad/publicación del producto asociado.
 *
 * Debe recibir el EntityManager de la transacción que modificó las variantes.
 */
export async function syncInventoryStockAndProduct(
  inventoryId: string,
  manager: EntityManager,
): Promise<Inventory | null> {
  const details =
    typeof manager.find === 'function'
      ? await manager.find(InventoryDetail, { where: { inventoryId } })
      : typeof (manager as any).getRepository === 'function'
        ? await (manager as any)
            .getRepository(InventoryDetail)
            .find({ where: { inventoryId } })
        : [];

  let inventory: Inventory | null = null;
  if (typeof manager.findOne === 'function') {
    inventory = await manager.findOne(Inventory, {
      where: { id: inventoryId },
    });
  }

  if (!inventory && typeof manager.createQueryBuilder === 'function') {
    const qb = manager.createQueryBuilder(Inventory, 'inventory');
    if (typeof qb.setLock === 'function') {
      qb.setLock('pessimistic_write');
    }
    inventory = await qb
      .where('inventory.id = :inventoryId', { inventoryId })
      .andWhere('inventory.deletedAt IS NULL')
      .getOne();
  }

  if (!inventory) return null;

  if (details.length > 0) {
    const totalStock = details.reduce(
      (sum: number, detail: any) => sum + Number(detail.stock ?? 0),
      0,
    );

    const totalMinStock = details.reduce(
      (sum: number, detail: any) => sum + Number(detail.minStock ?? 0),
      0,
    );

    inventory.stock = totalStock;

    if (totalStock <= 0) {
      inventory.status = InventoryStatus.OUT_OF_STOCK;
    } else if (totalStock <= totalMinStock) {
      inventory.status = InventoryStatus.LOW_STOCK;
    } else {
      inventory.status = InventoryStatus.ACTIVE;
    }
  } else {
    inventory.stock = 0;
    inventory.status = InventoryStatus.OUT_OF_STOCK;
  }

  if (typeof (manager as any).query === 'function') {
    await (manager as any).query(
      `UPDATE inventories
       SET stock = COALESCE((
         SELECT SUM(stock) FROM inventory_details
         WHERE inventory_id = $1
       ), 0)
       WHERE id = $1`,
      [inventoryId],
    );
  }

  await manager.save(Inventory, inventory);

  const updateQb = manager.createQueryBuilder() as any;
  if (typeof updateQb.update === 'function') {
    updateQb.update(Product);
  }

  if (inventory.status === InventoryStatus.OUT_OF_STOCK) {
    if (typeof updateQb.set === 'function') {
      await updateQb
        .set({
          status: ProductStatus.PAUSED,
          isPublished: false,
          pauseReason: ProductPauseReason.OUT_OF_STOCK,
        })
        .where('inventory_id = :inventoryId', { inventoryId })
        .andWhere('status = :activeStatus', {
          activeStatus: ProductStatus.ACTIVE,
        })
        .andWhere('deleted_at IS NULL')
        .execute();
    }
  } else {
    if (typeof updateQb.set === 'function') {
      await updateQb
        .set({
          status: ProductStatus.ACTIVE,
          isPublished: true,
          pauseReason: null,
        })
        .where('inventory_id = :inventoryId', { inventoryId })
        .andWhere('status = :pausedStatus', {
          pausedStatus: ProductStatus.PAUSED,
        })
        .andWhere('pause_reason = :pauseReason', {
          pauseReason: ProductPauseReason.OUT_OF_STOCK,
        })
        .andWhere('deleted_at IS NULL')
        .execute();
    }
  }

  return inventory;
}
