import { Inventory } from '../entities/inventory.entity';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { InventoryReservation } from '../entities/inventory-reservation.entity';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { Product } from '../../products/entities/product.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { InventoryStatus } from '../enums/inventory-status.enum';
import { ReservationStatus } from '../enums/reservation-status.enum';
import { MovementType } from '../enums/movement-type.enum';
import { MovementChannel } from '../enums/movement-channel.enum';
import { ProductStatus } from '../../products/enums/product-status.enum';

export interface FixtureVariantSpec {
  size: string;
  color: string;
  stock: number;
  minStock?: number;
}

export interface FixtureBranchProductResult {
  branchId: string;
  inventory: Inventory;
  details: InventoryDetail[];
  product: Product;
  variantConfigs: ProductVariantConfig[];
}

export class InventoryTestFixtures {
  /**
   * Crea un árbol completo y determinista de Producto -> Inventario -> Variantes -> Configs
   * para una sucursal específica con existencias configurables.
   */
  static createBranchProduct(params: {
    branchId: string;
    productName?: string;
    productId?: string;
    inventoryId?: string;
    variants: FixtureVariantSpec[];
  }): FixtureBranchProductResult {
    const {
      branchId,
      productName = 'Producto Test Invariantes',
      productId = `prod-${branchId}-1`,
      inventoryId = `inv-${branchId}-1`,
      variants,
    } = params;

    const inventory = Object.assign(new Inventory(), {
      id: inventoryId,
      productName,
      brand: 'TestBrand',
      gender: null,
      mainImageUrl: null,
      status: InventoryStatus.ACTIVE,
      branchId,
      stock: variants.reduce((acc, v) => acc + v.stock, 0),
      reserved: 0,
      details: [] as InventoryDetail[],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const details: InventoryDetail[] = [];
    const variantConfigs: ProductVariantConfig[] = [];

    variants.forEach((v, idx) => {
      const detailId = `detail-${branchId}-${idx + 1}`;
      const configId = `var-cfg-${branchId}-${idx + 1}`;
      const sku = `SKU-${branchId.toUpperCase()}-${v.size}-${v.color.toUpperCase()}`;

      const detail = Object.assign(new InventoryDetail(), {
        id: detailId,
        sku,
        size: v.size,
        color: v.color,
        stock: v.stock,
        unitCost: 20,
        minStock: v.minStock ?? 2,
        branchId,
        inventoryId,
        inventory,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const config = Object.assign(new ProductVariantConfig(), {
        id: configId,
        productId,
        inventoryDetailId: detailId,
        minStock: v.minStock ?? 2,
        inventoryDetail: detail,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      details.push(detail);
      variantConfigs.push(config);
    });

    inventory.details = details;

    const product = Object.assign(new Product(), {
      id: productId,
      inventoryId,
      inventory,
      commercialName: productName,
      description: 'Producto para pruebas de invariantes y concurrencia',
      salePrice: 100,
      discount: null,
      discountStartsAt: null,
      discountEndsAt: null,
      status: ProductStatus.ACTIVE,
      isPublished: true,
      publishedAt: new Date(),
      images: [],
      tags: [],
      variantConfigs,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    return {
      branchId,
      inventory,
      details,
      product,
      variantConfigs,
    };
  }

  /**
   * Genera un escenario límite con exactamente 1 unidad física (`physicalQuantity = 1`)
   * para poner a prueba contención crítica entre múltiples canales concurrentes.
   */
  static createSingleStockEdgeCase(
    branchId = 'branch-central',
  ): FixtureBranchProductResult {
    return this.createBranchProduct({
      branchId,
      productName: 'Edición Limitada Unitaria',
      variants: [
        {
          size: 'M',
          color: '#000000',
          stock: 1, // Unidad única crítica
          minStock: 0,
        },
      ],
    });
  }

  /**
   * Genera un movimiento sintético de auditoría para el ledger
   */
  static createLedgerMovement(params: {
    type: MovementType;
    quantity: number;
    stockBefore: number;
    stockAfter: number;
    detailId: string;
    branchId?: string | null;
    channel?: MovementChannel;
  }): InventoryMovement {
    return Object.assign(new InventoryMovement(), {
      id: `mov-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      type: params.type,
      quantity: params.quantity,
      stockBefore: params.stockBefore,
      stockAfter: params.stockAfter,
      inventoryDetailId: params.detailId,
      branchId: params.branchId ?? null,
      channel: params.channel ?? MovementChannel.TIENDA_FISICA,
      createdAt: new Date(),
    });
  }

  /**
   * Genera una reserva activa sintética
   */
  static createActiveReservation(params: {
    orderId: string;
    productId: string;
    inventoryDetailId: string;
    quantity: number;
    branchId?: string | null;
    ttlMinutes?: number;
  }): InventoryReservation {
    const expiresAt = new Date(
      Date.now() + (params.ttlMinutes ?? 15) * 60 * 1000,
    );
    return Object.assign(new InventoryReservation(), {
      id: `res-${Math.random().toString(36).substring(2, 9)}`,
      orderId: params.orderId,
      productId: params.productId,
      inventoryDetailId: params.inventoryDetailId,
      quantity: params.quantity,
      branchId: params.branchId ?? null,
      status: ReservationStatus.ACTIVE,
      expiresAt,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }
}
