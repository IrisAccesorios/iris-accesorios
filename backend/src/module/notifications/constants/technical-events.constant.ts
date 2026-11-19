/**
 * CONTRATO DE INTEGRACIÓN INTERNA DE EVENTOS DE NOTIFICACIÓN (MVP)
 * 
 * 1. Módulos Emisores Permitidos (MVP Whitelist):
 *    - ORDERS (Pedidos)
 *    - INVENTORY (Inventario)
 *    - CUSTOMERS (Clientes)
 * 
 * 2. Formato de Referencias (`referenceType` y `referenceId`):
 *    - Pedidos (ORDERS): `referenceType: 'ORDER'`, `referenceId`: UUID del pedido
 *    - Inventario (INVENTORY): `referenceType: 'PRODUCT'`, `referenceId`: UUID del producto
 *    - Clientes (CUSTOMERS): `referenceType: 'CUSTOMER'`, `referenceId`: UUID del cliente
 *    * Ambas propiedades (`referenceId` y `referenceType`) deben enviarse juntas o omitirse ambas.
 * 
 * 3. Catálogo Estándar de Eventos Técnicos y Prioridades:
 *    - `ORDER_PENDING_CONFIRMATION`: Prioridad HIGH | Módulo ORDERS | referenceType ORDER
 *    - `ORDER_READY_FOR_DISPATCH`: Prioridad MEDIUM | Módulo ORDERS | referenceType ORDER
 *    - `INVENTORY_OUT_OF_STOCK`: Prioridad HIGH | Módulo INVENTORY | referenceType PRODUCT
 *    - `INVENTORY_LOW_STOCK`: Prioridad HIGH | Módulo INVENTORY | referenceType PRODUCT
 *    - `CUSTOMER_REGISTERED`: Prioridad LOW | Módulo CUSTOMERS | referenceType CUSTOMER
 * 
 * 4. Reglas de Validación y Manejo de Errores:
 *    - El publicador (`NotificationPublisher` / `NotificationsService`) verifica la existencia del `userId` destinatario.
 *      Si no existe, se lanza `NotFoundException`.
 *    - Si el módulo especificado no pertenece al catálogo del MVP (`ORDERS`, `INVENTORY`, `CUSTOMERS`), se lanza `BadRequestException`.
 *    - Inserciones directas mediante SQL o Repository en módulos emisores están strictly prohibidas;
 *      toda comunicación se realiza inyectando `NotificationPublisher` / `NotificationsService`.
 * 
 * 5. Arquitectura de Métricas y KPIs de Negocio (US-44 / BE-NOTF-15):
 *    - La tabla `notifications` está diseñada exclusivamente para la entrega y consulta de notificaciones de usuario.
 *    - NUNCA computar métricas o KPIs de negocio calculando agregaciones sobre la tabla `notifications`.
 *    - Las métricas analíticas y KPIs de negocio de US-44 se resuelven en BE-NOTF-15 mediante puertos de lectura dedicados.
 */
export const TECHNICAL_NOTIFICATION_EVENTS = {
  // Pedidos (Orders)
  ORDER_PENDING_CONFIRMATION: 'ORDER_PENDING_CONFIRMATION',
  ORDER_READY_FOR_DISPATCH: 'ORDER_READY_FOR_DISPATCH',
  ORDER_STATUS_CHANGED: 'ORDER_STATUS_CHANGED',

  // Inventario (Inventory)
  INVENTORY_OUT_OF_STOCK: 'INVENTORY_OUT_OF_STOCK',
  INVENTORY_LOW_STOCK: 'INVENTORY_LOW_STOCK',

  // Clientes (Customers)
  CUSTOMER_REGISTERED: 'CUSTOMER_REGISTERED',
  FAVORITE_PRICE_DROPPED: 'FAVORITE_PRICE_DROPPED',

  // Sistema (System)
  SYSTEM_ANNOUNCEMENT: 'SYSTEM_ANNOUNCEMENT',
} as const;

export type TechnicalNotificationEvent =
  (typeof TECHNICAL_NOTIFICATION_EVENTS)[keyof typeof TECHNICAL_NOTIFICATION_EVENTS];
