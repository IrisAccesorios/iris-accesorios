import { CheckoutDto } from '../dto/checkout.dto';
import { CheckoutSource } from '../enums/checkout-source.enum';
import { DeliveryType } from '../enums/delivery-type.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { OrderStatus } from '../enums/order-status.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { ReservationStatus } from '../../inventory/enums/reservation-status.enum';
import { ProductStatus } from '../../products/enums/product-status.enum';

/**
 * Fixtures sintéticas estándar para pruebas del ciclo de vida multimodal de órdenes.
 */

export const MOCK_BRANCH_CENTRAL = {
  id: 'branch-uuid-central-001',
  code: 'SUC-01',
  name: 'Sucursal Central San Salvador',
  address: 'Alameda Roosevelt #123, San Salvador',
  phone: '+50322001122',
  isActive: true,
  allowsPickup: true,
  departmentId: '06',
  districtId: '0614',
};

export const MOCK_BRANCH_SANTA_ANA = {
  id: 'branch-uuid-santa-ana-002',
  code: 'SUC-02',
  name: 'Sucursal Santa Ana',
  address: 'Calle Libertad Poniente #45, Santa Ana',
  phone: '+50324001122',
  isActive: true,
  allowsPickup: true,
  departmentId: '02',
  districtId: '0201',
};

export const MOCK_CUSTOMER_USER = {
  id: 'user-cust-uuid-100',
  email: 'cliente.frecuente@empresa.com',
  firstName: 'Juan',
  lastName: 'Perez',
  phone: '+50371234567',
  type: 'CUSTOMER',
  roles: [{ id: 'role-cust', name: 'CLIENTE' }],
};

export const MOCK_CASHIER_USER = {
  id: 'user-caj-uuid-200',
  email: 'cajero.sucursal@empresa.com',
  firstName: 'Carlos',
  lastName: 'Cajero',
  branchId: 'branch-uuid-central-001',
  roles: [{ id: 'role-caj', name: 'CAJERO' }],
};

export const MOCK_WAREHOUSE_USER = {
  id: 'user-bod-uuid-300',
  email: 'bodeguero@empresa.com',
  firstName: 'Roberto',
  lastName: 'Bodega',
  roles: [{ id: 'role-bod', name: 'BODEGA' }],
};

export const MOCK_ADMIN_USER = {
  id: 'user-adm-uuid-400',
  email: 'admin@empresa.com',
  firstName: 'Elena',
  lastName: 'Administradora',
  roles: [{ id: 'role-adm', name: 'ADMIN' }],
};

/**
 * Fixture de ítem de producto y variantes para inventario
 */
export const createMockProductWithInventory = (
  initialStock: number = 20,
  initialReserved: number = 0,
  branchId: string = MOCK_BRANCH_CENTRAL.id,
) => {
  const inventoryDetail = {
    id: 'detail-uuid-var-1',
    sku: 'LAPTOP-PRO-16-GRIS',
    size: '16in',
    color: 'Gris Espacial',
    stock: initialStock,
    branchId: branchId,
    inventoryId: 'inv-uuid-prod-1',
  };

  const inventory = {
    id: 'inv-uuid-prod-1',
    productId: 'prod-uuid-laptop-1',
    stock: initialStock,
    reserved: initialReserved,
    minStock: 2,
  };

  const product = {
    id: 'prod-uuid-laptop-1',
    commercialName: 'Laptop Pro 16 M3',
    sku: 'LAPTOP-PRO-16',
    status: ProductStatus.ACTIVE,
    isActive: true,
    isPublished: true,
    deletedAt: null,
    salePrice: 1200.0,
    discount: 0,
    inventory,
  };

  const variantConfig = {
    id: 'var-config-uuid-1',
    productId: product.id,
    sku: inventoryDetail.sku,
    product,
    inventoryDetail,
  };

  return { product, inventory, inventoryDetail, variantConfig };
};

/**
 * Fixture 1: Modalidad CARD + HOME_DELIVERY (Tarjeta con Entrega a Domicilio)
 */
export const CARD_HOME_DELIVERY_CHECKOUT_FIXTURE: CheckoutDto = {
  source: CheckoutSource.BUY_NOW,
  paymentMethod: PaymentMethod.CARD,
  delivery: {
    deliveryType: DeliveryType.HOME_DELIVERY,
    departmentId: '06',
    districtId: '0614',
    city: 'San Salvador Centro',
    addressLine: 'Colonia San Benito, Avenida Las Magnolias #10',
  },
  contact: {
    fullName: 'Juan Perez',
    email: 'cliente.frecuente@empresa.com',
    phone: '+50371234567',
  },
  items: [
    {
      variantId: 'var-config-uuid-1',
      quantity: 1,
      priceAtAdded: '1200.00',
    },
  ],
};

/**
 * Fixture 2: Modalidad PAY_AT_STORE + STORE_PICKUP (Pago en Tienda con Retiro en Sucursal)
 */
export const PAY_AT_STORE_PICKUP_CHECKOUT_FIXTURE: CheckoutDto = {
  source: CheckoutSource.BUY_NOW,
  paymentMethod: PaymentMethod.PAY_AT_STORE,
  delivery: {
    deliveryType: DeliveryType.STORE_PICKUP,
    branchId: MOCK_BRANCH_CENTRAL.id,
  },
  contact: {
    fullName: 'Juan Perez',
    email: 'cliente.frecuente@empresa.com',
    phone: '+50371234567',
  },
  items: [
    {
      variantId: 'var-config-uuid-1',
      quantity: 2,
      priceAtAdded: '1200.00',
    },
  ],
};

/**
 * Fixture 3: Modalidad CARD + STORE_PICKUP (Tarjeta en línea con Retiro en Sucursal)
 */
export const CARD_PICKUP_CHECKOUT_FIXTURE: CheckoutDto = {
  source: CheckoutSource.BUY_NOW,
  paymentMethod: PaymentMethod.CARD,
  delivery: {
    deliveryType: DeliveryType.STORE_PICKUP,
    branchId: MOCK_BRANCH_CENTRAL.id,
  },
  contact: {
    fullName: 'Juan Perez',
    email: 'cliente.frecuente@empresa.com',
    phone: '+50371234567',
  },
  items: [
    {
      variantId: 'var-config-uuid-1',
      quantity: 1,
      priceAtAdded: '1200.00',
    },
  ],
};
