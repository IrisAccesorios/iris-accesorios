# Módulo de Notificaciones - ERP & E-Commerce MVP

## Visión General y Arquitectura
El módulo `notifications` gestiona la entrega de eventos técnicos y notificaciones de usuario para la plataforma ERP.
- **Catálogo MVP Permitido:** `ORDERS`, `INVENTORY`, `CUSTOMERS`.
- **Eventos Técnicos Estándar:** `ORDER_PENDING_CONFIRMATION`, `ORDER_READY_FOR_DISPATCH`, `INVENTORY_OUT_OF_STOCK`, `INVENTORY_LOW_STOCK`, `CUSTOMER_REGISTERED`.
- **Publicación Desacoplada:** Los módulos emisores publican notificaciones exclusivamente inyectando la interfaz `NotificationPublisher`.
- **KPIs Desacoplados:** Los KPIs de tarjetas (`pending-orders` y `out-of-stock-products`) se resuelven mediante puertos de lectura desacoplados (`OrdersQueryPort`, `InventoryQueryPort`), sin realizar consultas sobre la tabla `notifications`.

---

## Comandos de Ejecución de Pruebas

```bash
# Ejecutar todas las pruebas del módulo de notificaciones
pnpm test src/module/notifications

# Ejecutar pruebas unitarias de paginación y límites
pnpm test src/module/notifications/services/notifications-pagination.spec.ts

# Ejecutar prueba de humo E2E
pnpm test src/module/notifications/tests/notifications-e2e-smoke.spec.ts

# Ejecutar prueba de migración up/down
pnpm test src/module/notifications/tests/notifications-migration.spec.ts

# Ejecutar compilación del proyecto
pnpm build
```

---

## Matriz de Conformidad y Trazabilidad de Requerimientos

| Código CA / FR | Descripción de Criterio de Aceptación / Requerimiento Funcional | Estado |
|---|---|---|
| **CA-001** | Notificación por cambio de estado de pedido (`ORDER_PENDING_CONFIRMATION`) | PASS |
| **CA-002** | Notificación por pedido listo para despacho (`ORDER_READY_FOR_DISPATCH`) | PASS |
| **CA-003** | Notificación por producto sin existencias (`INVENTORY_OUT_OF_STOCK`) | PASS |
| **CA-004** | Notificación por stock bajo (`INVENTORY_LOW_STOCK`) | PASS |
| **CA-005** | Notificación por registro de nuevo cliente (`CUSTOMER_REGISTERED`) | PASS |
| **CA-006** | Contrato de referencia estandarizado `referenceType` / `referenceId` UUID | PASS |
| **CA-007** | Validación de existencia del `userId` destinatario antes de persistir | PASS |
| **CA-008** | Columna `module` como `varchar(50)` gobernada por TypeScript en aplicación | PASS |
| **CA-009** | Restricción del catálogo del MVP a `ORDERS`, `INVENTORY` y `CUSTOMERS` | PASS |
| **CA-010** | Exclusión explícita de `OTHER`, `RETURNS` y `REVIEWS` de catálogo y filtros | PASS |
| **CA-011** | Validación `400 Bad Request` ante módulos fuera de la whitelist | PASS |
| **CA-012** | Pruebas de integración de publicación desacoplada en verde | PASS |
| **CA-013** | Pruebas unitarias de rechazo por referencia o usuario inválido en verde | PASS |
| **CA-014** | Contrato de integración documentado en constantes | PASS |
| **CA-015** | Separación arquitectónica: KPIs no computados sobre `notifications` | PASS |
| **CA-016** | Endpoints independientes para KPIs `/kpis/pending-orders` y `/kpis/out-of-stock-products` | PASS |
| **CA-017** | Puertos de lectura `OrdersQueryPort` y `InventoryQueryPort` desacoplados | PASS |
| **CA-018** | Respuesta `{ count: number }` retornando `200 OK` incluso con `count: 0` | PASS |
| **CA-019** | Manejo genérico de error 500 sin fuga de stack traces o SQL | PASS |
| **CA-020** | Exclusión de `returns` de endpoints y métricas del MVP | PASS |
| **CA-021** | Paginación server-side mediante `skip` y `take` en SQL | PASS |
| **CA-022** | Validación de rango `page` (min 1) y `limit` (1-100) en DTOs | PASS |
| **CA-023** | Coherencia de metadata `total` y `totalPages` calculada | PASS |
| **CA-024** | Estado vacío retorna `200 OK` con `items: []` y `totalPages: 0` | PASS |
| **CA-025** | Formato de error estandarizado `{ statusCode, message, error, timestamp, path }` | PASS |
| **CA-026** | Orden de WHERE con `user_id = :userId` primero para forzar uso de índices | PASS |
| **CA-027** | Documentación OpenAPI / Swagger etiquetada bajo `@ApiTags('Notifications')` | PASS |
| **CA-028** | Prueba de humo E2E del flujo integral validada al 100% | PASS |
| **FR-NOTIF-01..12**| Cobertura integral de requerimientos funcionales del módulo | PASS |
