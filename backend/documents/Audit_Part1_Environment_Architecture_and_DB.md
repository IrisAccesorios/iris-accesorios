# INFORME DE AUDITORÍA TÉCNICA - PARTE 1
## Entorno, Arquitectura NestJS y Configuración de Base de Datos / Timezones

**Rol Auditor:** Technical Auditor & Principal Backend Architect  
**Proyecto:** Enterprise Digital Transform — Backend Core  
**Fecha de Auditoría:** 12 de Octubre de 2026  
**Documento ID:** `Audit_Part1_Environment_Architecture_and_DB.md`  

---

## 1. Ficha de Identidad del Proyecto y Entorno de Ejecución

### 1.1 Metadatos de Repositorio y Git

| Atributo | Valor Identificado | Fuente de Verificación |
| :--- | :--- | :--- |
| **Rama Actual (Active Branch)** | `feature/dash` | `git branch --show-current` |
| **Commit SHA Más Reciente** | `58ac81c73cd23fed5eff9cdf91f2f20bb91aaab6` (short: `58ac81c7`) | `git rev-parse HEAD` |
| **Último Mensaje de Commit** | `merge: integrar cambios de test a main` | `git log -1` |
| **Autor del Último Commit** | `xXSalvadorAndradeXx` | `git log -1 --pretty=format:"%an"` |
| **Estado del Working Tree** | Limpio (`clean`, sin staged/unstaged changes) | `git status -s` |

### 1.2 Matriz de Dependencias Core y Runtimes

| Componente | Versión Declarada / Bloqueada | Versión en Runtime | Ubicación / Evidencia |
| :--- | :--- | :--- | :--- |
| **Node.js** | `>= 20.x` (Types: `@types/node` ^24.12.4) | `v24.18.0` | Runtime local Windows x64 |
| **Package Manager** | `pnpm` (Workspace v11 compatible) | `11.9.0` | `pnpm-lock.yaml` / CLI |
| **NestJS Core / Common** | `^11.0.1` | `11.0.1` | `backend/package.json:L29-L31` |
| **NestJS TypeORM** | `^11.0.1` | `11.0.1` | `backend/package.json:L37` |
| **TypeORM** | `^0.3.29` | `0.3.29` | `backend/package.json:L50` |
| **Driver PostgreSQL (`pg`)**| `^8.20.0` | `8.20.0` | `backend/package.json:L46` |
| **Motor PostgreSQL Objetivo**| PostgreSQL 18 / 17 (Driver pg v8.20) | Compatible | `README.md` & `ensure-db.cjs` |
| **TypeScript** | `^5.7.3` | `5.7.3` | `backend/package.json:L81` |
| **Swagger UI Express** | `^5.0.1` (`@nestjs/swagger`: `^11.4.6`) | `11.4.6` | `backend/package.json:L36,49` |

### 1.3 Configuración de Inicio del Servidor (`main.ts`) y Convenciones API

* **Punto de Entrada (`Bootstrap`):** `backend/src/main.ts`
* **Prefijo Global de la API:** Configurable mediante `API_PREFIX`, con valor por defecto **`api/v1`** (`app.setGlobalPrefix(apiPrefix)`).
* **Puerto de Escucha:** Variable `PORT` (por defecto `3000`).
* **Políticas CORS:**
  - Orígenes explícitos permitidos: `['http://localhost:3001', 'http://localhost:3002']`
  - Credenciales activas: `credentials: true` (soporte para Cookies HttpOnly de refresh tokens)
  - Cabeceras personalizadas autorizadas:
    - `Content-Type`, `Authorization`
    - `Idempotency-Key` (vital para prevención de doble cobro/creación en checkout)
    - `X-Cart-Token` (para sesión de carritos anónimos)
    - `X-Order-Access-Token` (acceso seguro a orden sin requerir login)
  - Cabeceras expuestas al cliente: `['X-Cart-Token']`
* **Archivos Estáticos:** Servidos directamente vía middleware Express en `/uploads` vinculados a la ruta física del proyecto (`process.cwd()/uploads`).
* **Configuración OpenAPI / Swagger:**
  - Ruta de publicación: `${API_PREFIX}/docs` (por defecto `http://localhost:3000/api/v1/docs`).
  - Título: `Ecommerce API`
  - Versión especificada: `v0.8.0-alpha`
  - Parámetros de UI: `persistAuthorization: true`, `docExpansion: 'none'`, `filter: true`.
* **Variables de Entorno Requeridas (`src/env.validation.ts`):**
  - Validador síncrono mediante `class-validator` ejecutado en el arranque:
    - `PORT`, `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME`
    - `JWT_SECRET`, `JWT_EXPIRES_IN`, `JWT_REFRESH_SECRET`, `JWT_REFRESH_EXPIRES_IN`

---

## 2. Inventario de Arquitectura NestJS

### 2.1 Módulos Registrados en `AppModule`

El módulo raíz (`backend/src/app.module.ts`) orquesta 16 módulos funcionales más la infraestructura global de base de datos y configuración:

```
AppModule
 ├── ConfigModule (Global, con validación de schema vía class-validator)
 ├── TypeOrmModule (forRootAsync con driver postgres y synchronize: false)
 ├── UsersModule
 ├── ProductsModule
 ├── CartModule
 ├── AuthModule
 ├── CategoriesModule
 ├── RolesModule
 ├── PermissionsModule
 ├── SuppliersModule
 ├── InventoryModule
 ├── PurchasesModule
 ├── BranchesModule
 ├── OrdersModule
 ├── PaymentsModule
 ├── LocationsModule
 ├── CustomersModule
 └── NotificationsModule
```

### 2.2 Inventario Exhaustivo de Controladores (25 Controllers)

| # | Controlador | Módulo | Ruta Base / Decorador | Contexto de Negocio |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `AppController` | Core | `/` | Health check / raíz |
| 2 | `AuthController` | `AuthModule` | `/auth` | Autenticación administrativa ERP |
| 3 | `BranchesController` | `BranchesModule` | `/branches` | Gestión de sucursales físicas |
| 4 | `CartController` | `CartModule` | `/cart` | Carrito de compras cliente/invitado |
| 5 | `CategoriesController` | `CategoriesModule` | `/categories` | Mantenimiento ERP de categorías |
| 6 | `EcommerceCategoriesController` | `CategoriesModule` | `/ecommerce/categories` | Catálogo público de categorías |
| 7 | `CustomerFavoritesController` | `CustomersModule` | `/customers/favorites` | Lista de deseos/favoritos ecommerce |
| 8 | `CustomersAdminController` | `CustomersModule` | `/admin/customers` | Gestión y auditoría ERP de clientes |
| 9 | `CustomersController` | `CustomersModule` | `/customers` | Perfil y direcciones del cliente |
| 10 | `EcommerceAuthController` | `CustomersModule` | `/ecommerce/auth` | Login/Registro cliente ecommerce |
| 11 | `InventoryController` | `InventoryModule` | `/inventory` | Kardex, existencias, movimientos |
| 12 | `LocationsController` | `LocationsModule` | `/locations` | Departamentos y distritos geográficos |
| 13 | `CustomerNotificationsController` | `NotificationsModule`| `/notifications` | Bandeja de avisos al cliente |
| 14 | `AdminOrdersController` | `OrdersModule` | `/admin/orders` | Despacho y administración de pedidos |
| 15 | `EcommerceCheckoutController` | `OrdersModule` | `/ecommerce/checkout` | Proceso transaccional de compra |
| 16 | `OrdersController` | `OrdersModule` | `/orders` | Consulta general de órdenes |
| 17 | `CustomerOrdersController` | `OrdersModule` | `/customer/orders` | Historial de compras del comprador |
| 18 | `PaymentsController` | `PaymentsModule` | `/payments` | Registro y conciliación de pagos |
| 19 | `PermissionsController` | `PermissionsModule`| `/permissions` | Catálogo de permisos del sistema |
| 20 | `EcommerceProductsController` | `ProductsModule` | `/ecommerce/products` | Catálogo público optimizado |
| 21 | `ProductsController` | `ProductsModule` | `/products` | CRUD de productos y variantes (ERP) |
| 22 | `PurchasesController` | `PurchasesModule` | `/purchases` | Órdenes de compra a proveedores |
| 23 | `RolesController` | `RolesModule` | `/roles` | Perfiles de rol y asignación RBAC |
| 24 | `SuppliersController` | `SuppliersModule` | `/suppliers` | Directorio de proveedores |
| 25 | `UsersController` | `UsersModule` | `/users` | Personal administrativo y accesos |

### 2.3 Proveedores y Servicios Principales (Providers)

* **Servicios de Autenticación y Criptografía:**
  - `AuthService`, `HashService` (Bcrypt hash/verify), `RefreshTokenService`
  - Estrategias Passport: `JwtStrategy`, `JwtRefreshStrategy`, `LocalStrategy`, `CustomerJwtStrategy`
* **Servicios de Operación de Dominio:**
  - `OrdersService` (Motor transaccional central con orquestación de stock y reservas)
  - `CustomerOrdersService`, `OrderEventsPublisherService`
  - `InventoryService` (Gestión de stock físico vs online, reservas de checkout)
  - `ProductsService`, `CategoriesService`, `CartService`, `PaymentsService`
  - `CustomersService`, `CustomerFavoritesService`, `CustomerNotificationsService`
  - `PurchasesService`, `SuppliersService`, `BranchesService`, `LocationsService`
  - `UsersService`, `RolesService`, `PermissionsService`

### 2.4 Middleware, Guards, Interceptores y Filtros Globales

* **Filtros Globales de Excepción:**
  - `AllExceptionsFilter` (`src/common/filters/all-exceptions.filter.ts`): Captura todas las excepciones (`HttpException` y errores no controlados), normalizando la salida al formato estándar:
    ```json
    {
      "success": false,
      "statusCode": 400,
      "timestamp": "2026-10-12T20:30:00.000Z",
      "path": "/api/v1/...",
      "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] }
    }
    ```
* **Interceptores Globales:**
  - `ResponseInterceptor` (`src/common/interceptors/response.interceptor.ts`): Envuelve las respuestas exitosas bajo el esquema unificado `{ success: true, statusCode, data, metadata }`.
  - `LoggingInterceptor` (`src/common/interceptors/logging.interceptor.ts`): Registro de tiempo de respuesta y trazabilidad de endpoints.
* **Tuberías de Validación (Global Pipes):**
  - `ValidationPipe`: Con `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true` y formateador de errores de restricciones en castellano.
* **Guards de Seguridad y Control de Acceso:**
  - `JwtAuthGuard` & `JwtRefreshGuard`: Validación de tokens administrativos.
  - `CustomerJwtAuthGuard` & `OptionalCustomerJwtAuthGuard`: Validación de tokens ecommerce.
  - `RolesGuard` & `PermissionsGuard`: Autorización RBAC mediante decoradores `@Roles(...)` y `@Permissions(...)`.
  - `MustChangePasswordGuard`: Forzado de cambio de clave para usuarios con contraseña provisional.

---

## 3. Auditoría de Base de Datos, Migraciones y Timezones

### 3.1 Verificación de `synchronize: false`

La bandera `synchronize` controla si TypeORM tiene permiso para modificar automáticamente el esquema de la base de datos basándose en las entidades en tiempo de ejecución. 

| Archivo de Configuración | Estado de `synchronize` | Nivel de Riesgo | Evaluación |
| :--- | :---: | :---: | :--- |
| [src/app.module.ts](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/app.module.ts#L43) | `synchronize: false` | Nulo | **Aprobado**. Hardcoded explícito en la configuración de la app. |
| [src/database/data-source.ts](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/database/data-source.ts#L16) | `synchronize: false` | Nulo | **Aprobado**. Hardcoded explícito en el DataSource del CLI TypeORM. |
| [typeorm.config.ts](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/typeorm.config.ts) | Omitido (`default: false`)| Bajo | **Aprobado**. TypeORM por defecto no sincroniza a menos que se defina `true`. Se sugiere añadir `synchronize: false` explícito por redundancia. |

> **Conclusión de Auditoría:** No existe riesgo de alteración accidental o destructiva del esquema por auto-sincronización en ningún ambiente.

---

### 3.2 Inventario de Migraciones y Análisis de Línea Base (*Baseline*)

El directorio `src/database/migrations` contiene un total de **40 migraciones consecutivas** sin truncamiento:

| # | Timestamp / Nombre del Archivo | Dominio / Propósito Principal |
| :---: | :--- | :--- |
| 1 | `1779770321091-InitialDatabase.ts` | Creación de extensiones (`uuid-ossp`) y tablas primigenias |
| 2 | `1779770321092-ModelUserRolePermission.ts` | Tablas de usuarios, roles, permisos y tablas intermedias RBAC |
| 3 | `1784677927694-UpdateUserToUuidAndAddRefreshToken.ts` | Conversión de PK a UUID y tabla `refresh_tokens` |
| 4 | `1784678744539-AddPasswordResetTokensTable.ts` | Tabla `password_reset_tokens` para recuperación de credenciales |
| 5 | `1784679000000-AddLockoutFieldsToUser.ts` | Campos `failed_login_attempts`, `locked_until` en `users` |
| 6 | `1784700000000-CreateSupplierAndRelations.ts` | Entidades `suppliers` y `supplier_purchases` |
| 7 | `1784700000002-AddTypeToSupplierPurchases.ts` | Discriminador de tipo en compras a proveedores |
| 8 | `1786070329903-CreateInventoriesTable.ts` | Tabla central de existencias de inventario |
| 9 | `1786070329904-CreateInventoryDetailsTable.ts` | Atributos detallados de inventario (talla, color, etc.) |
| 10 | `1786070329905-AddChannelToInventoryMovementsTable.ts`| Registro de canal (`PHYSICAL` vs `ONLINE`) en movimientos |
| 11 | `1786070329906-AddInventoryDetailIdToMovementsTable.ts`| Vinculación FK detallada en movimientos de inventario |
| 12 | `1786070329999-RenameProductGenderEnumToInventoryGenderEnum.ts`| Homologación de enumeración de género |
| 13 | `1786100000000-CreateProductsTable.ts` | Catálogo de productos con precios y descripciones |
| 14 | `1786100000001-CreateProductImagesTable.ts` | Almacenamiento de URLs/rutas de imágenes asociadas |
| 15 | `1786100000002-CreateProductTagsTable.ts` | Etiquetas y categorización de búsqueda de productos |
| 16 | `1786100000003-CreateProductVariantConfigTable.ts` | Matriz de configuración de variantes |
| 17 | `1786200000000-adduniqueindexpurchasesku.ts` | Índice único para evitar duplicidad de SKU de compra |
| 18 | `1786200000001-add-product-discount-starts-at.ts` | Programación temporal de inicio de descuentos |
| 19 | `1786300000000-AddPublicationFieldsToProduct.ts` | Flags de estado de publicación en catálogo web |
| 20 | `1786400000000-CreateBranchesAndTerritoriesTables.ts`| Sucursales (`branches`), departamentos y municipios/distritos |
| 21 | `1786500000000-CreateCartAndCartItemsTables.ts` | Carrito de compras y soporte para carritos anónimos |
| 22 | `1787600000000-AddOrdersPaymentsAndReservations.ts`| Creación de órdenes, pagos, reservas de stock e idempotencia |
| 23 | `1787800000000-SyncVariantConfigsForHistoricProducts.ts`| Migración de datos para variantes históricas |
| 24 | `1787850000000-CreateCustomersAndEcommerceAuthSessions.ts`| Separación de clientes finales (`customers`) y sesiones web |
| 25 | `1787900000000-SeparateEcommerceCustomerAddresses.ts`| Libreta de direcciones para compradores ecommerce |
| 26 | `1787900000001-LinkCartsToEcommerceCustomers.ts` | Asociación de carritos de sesión con cliente autenticado |
| 27 | `1787900000002-LinkOrdersToEcommerceCustomers.ts` | Vinculación formal de órdenes al modelo `customers` |
| 28 | `1788000000000-CreateCustomerFavoritesTable.ts` | Tabla de productos favoritos del cliente |
| 29 | `1788100000000-AddMissingOrderColumns.ts` | Ajuste de columnas de trazabilidad en pedidos |
| 30 | `1788200000000-AddOrderDeliveriesOrderIdAndSnapshots.ts`| Congelamiento de datos de entrega en `order_deliveries` |
| 31 | `1788250000000-AddRecipientPhoneReferenceToEcommerceCustomerAddresses.ts`| Teléfono de contacto de entrega en direcciones |
| 32 | `1788260000000-AddUniqueDefaultAddressPerCustomerIndex.ts`| Constraint: solo una dirección predeterminada por cliente |
| 33 | `1788300000000-AddOrdersCustomerCreatedAtAndOrderItemsIndexes.ts`| Índices compuestos para optimizar reportes y búsquedas |
| 34 | `1788400000000-CreateCustomerNotificationsTable.ts`| Tabla `customer_notifications` para avisos transaccionales |
| 35 | `1788500000000-SyncInventoryAndPurchasesSchema.ts`| Alineación de esquemas de compras con kardex de inventario |
| 36 | `1788500000001-FixLegacyCartCustomerForeignKey.ts` | Ajuste de integridad referencial en carritos antiguos |
| 37 | `1788500000002-AllowInventoryMovementsWithoutProduct.ts`| Flexibilización de movimientos de ajuste general |
| 38 | `1788500000003-FixInventoryProductReferenceType.ts`| Ajuste de tipo de dato en referencias de producto |
| 39 | `1788500000004-SyncCheckoutIdempotencySchema.ts` | Ajuste de campos y expiración en tabla de idempotencia |
| 40 | `1788500000005-SyncInventoryReservationStatus.ts` | Normalización de estados de reserva de inventario |

#### Evaluación de Baseline y Herramienta de Versionado (`ensure-db.cjs`)
1. **Doble Sistema de Control de Esquema:**
   - **TypeORM (`migrations`):** Registra cada una de las 40 migraciones ejecutadas por timestamp y nombre.
   - **Script Custom (`schema_version`):** El archivo `backend/scripts/ensure-db.cjs` introduce una tabla de control superior con estados `['UNVERSIONED', 'BASELINED', 'MIGRATING', 'UP_TO_DATE', 'ERROR']`.
2. **Diagnóstico de Baseline:**
   - El proyecto **no cuenta con un archivo único de baseline comprimido/consolidado** (ej. una migración inicial `1.0.0-Baseline.sql` que englobe las tablas históricas). En su lugar, reproduce la evolución completa desde la migración 1 hasta la 40.
   - Si se levanta una base de datos vacía, `pnpm db:setup` ejecutará las 40 migraciones de forma secuencial.

#### Inventario de Seeders Disponibles
Ubicados en `src/module/seeders`:
- `01-permissions.seed.ts`: Carga el catálogo maestro de permisos por módulo (users, products, inventory, orders, etc.).
- `02-roles.seed.ts`: Crea roles (`SUPER_ADMIN`, `ADMIN`, `EMPLEADO`, `CAJERO`) y asocia sus respectivos permisos.
- `03-users.seed.ts`: Crea los usuarios semilla iniciales con contraseñas hasheadas (configurables vía `.env`).
- `seed.ts`: Seeder de prueba para categorías y productos demostrativos.
- `seed-el-salvador-departments-districts.sql`: Script SQL en la raíz del proyecto para poblar los 14 departamentos y 44 distritos/municipios de El Salvador.

---

### 3.3 Auditoría de Zonas Horarias (Timezones): Node.js, PostgreSQL y TypeORM

Se auditó minuciosamente la cadena de tratamiento temporal: desde la configuración del entorno de ejecución hasta las columnas DDL de la base de datos.

```
[Cliente / Frontend] (Local Timezone ej. UTC-6)
       │ (ISO-8601 strings)
       ▼
[Node.js Runtime] (Sin variable TZ explícita, hereda OS Timezone)
       │ (new Date() genera epochs UNIX en memoria)
       ▼
[TypeORM Driver] (Sin extra.timezone configurado en DataSource)
       │
       ├── Tablas BaseEntity / Auth: tipo 'timestamptz' ──────────────► Almacenado en UTC (Seguro)
       └── Tablas Orders / Payments: tipo 'timestamp' (without tz) ──► Almacenado sin offset (Riesgo de deriva)
```

#### Matriz de Configuración de Zonas Horarias

| Componente | Configuración Detectada | Estado Esperado Recomendado | Brecha Identificada |
| :--- | :--- | :--- | :--- |
| **Node.js Environment** | Sin variable `TZ` en `.env` ni en script de arranque | `TZ=UTC` forzado | Node.js adopta la zona horaria del sistema operativo anfitrión. |
| **TypeORM DataSource** | Sin `extra: { timezone: 'UTC' }` en `data-source.ts` | `extra: { timezone: 'UTC' }` | TypeORM depende del comportamiento por defecto del cliente `pg`. |
| **Sesión PostgreSQL** | Sin parámetro `SET timezone = 'UTC'` en conexión | Sesión de conexión en `UTC` | Las funciones como `now()` en SQL resuelven según la zona del servidor Postgres. |
| **DDL en BaseEntity** | `type: 'timestamptz'` con `@CreateDateColumn` | `timestamptz` | **Conforme**. Guarda fecha con offset convirtiendo a UTC. |
| **DDL en Orders / Payments** | `"created_at" TIMESTAMP NOT NULL DEFAULT now()` | `TIMESTAMP WITH TIME ZONE` (`timestamptz`) | **Discrepancia crítica**. Se definió `without time zone` en DDL de migraciones clave. |

#### Análisis de Impacto Operativo en el Negocio

1. **Inconsistencia de Tipos entre Módulos:**
   - En [`BaseEntity`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/common/entities/base.entity.ts#L30): Los campos `createdAt`, `updatedAt` y `deletedAt` están declarados como `timestamptz`.
   - En [`order.entity.ts`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/orders/entities/order.entity.ts#L184) y [`payment.entity.ts`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/module/payments/entities/payment.entity.ts#L125): `@CreateDateColumn({ name: 'created_at' })` no especifica tipo, heredando la definición de la migración `1787600000000-AddOrdersPaymentsAndReservations.ts`, la cual creó `"created_at" TIMESTAMP` (**sin zona horaria**).
   - En la misma tabla `orders`, campos específicos como `payment_deadline` y `customer_metrics_counted_at` sí fueron creados como `TIMESTAMP WITH TIME ZONE`.
2. **Riesgo en Operaciones de Negocio (El Salvador / Centroamérica - UTC-6):**
   - Si el servidor backend o la base de datos corre en un servidor configurado en UTC y la tienda opera en El Salvador (UTC-6), una orden generada a las 20:30 del 12 de Octubre (hora local) será registrada como 02:30 del 13 de Octubre si se procesa en UTC.
   - Al estar almacenada como `timestamp without time zone`, el motor de base de datos no guarda el offset. Si una consulta de reportes agrupa ventas por `DATE(created_at)`, las ventas nocturnas se atribuirán al día calendario siguiente, desfasando los cierres diarios de caja y la conciliación contable.

---

## 4. Dictamen del Auditor y Recomendaciones Inmediatas

### Dictamen Técnico General
> **ESTADO DE LA ARQUITECTURA: ROBUSTA Y MODULAR, CON PUNTOS DE AJUSTE EN NORMALIZACIÓN TEMPORAL.**  
> La estructura de NestJS, el desacoplamiento de los 16 módulos, la presencia estricta de `synchronize: false` y el control de 40 migraciones demuestran un estándar de ingeniería maduro. No obstante, se requiere unificar el tratamiento de zonas horarias para prevenir incidencias en producción.

### Acciones Recomendadas

1. **Estandarizar Timezone en Runtime:**
   Configurar explícitamente en el inicio de `main.ts` y en las variables de entorno:
   ```typescript
   process.env.TZ = 'UTC';
   ```
2. **Forzar Timezone en `data-source.ts` y `app.module.ts`:**
   Añadir el bloque `extra` al DataSource de PostgreSQL:
   ```typescript
   extra: {
     timezone: 'UTC',
   }
   ```
3. **Migración de Homologación de Tipos Temporales:**
   Generar una migración para convertir las columnas `TIMESTAMP` de `orders`, `order_deliveries`, `order_items` y `payments` a `TIMESTAMP WITH TIME ZONE` (`timestamptz`), unificándolas con `BaseEntity`.
4. **Respaldo de Baseline para Nuevos Ambientes:**
   A medida que las 40 migraciones sigan creciendo, se recomienda documentar un procedimiento de squashing o baseline snapshot para acelerar los tiempos de aprovisionamiento en tests e2e e integración continua (CI/CD).
