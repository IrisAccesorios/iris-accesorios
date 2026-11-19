# Guía Operativa de Despliegue, Migraciones y Plan de Rollback
## Módulo Dashboard & Analytics — Enterprise Digital Transform (NestJS & PostgreSQL)

---

> **Fecha:** 16 de Octubre de 2026  
> **Versión:** 1.0.0-PROD  
> **Aprobado por:** Technical Lead & Quality Assurance Director  
> **Entorno Destino:** Staging / Producción  
> **Estrategia:** Despliegue Zero-Downtime mediante Migraciones Aditivas y Reversibles  

---

## 1. Pre-requisitos y Variables de Entorno

Antes de iniciar el despliegue, verifique que las siguientes variables de entorno se encuentren configuradas en el entorno destino (archivo `.env` o gestor de secretos de Kubernetes/AWS SSM):

### Variables Obligatorias del Sistema:
```ini
# Base de Datos PostgreSQL
DB_HOST=127.0.0.1
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=********
DB_DATABASE=enterprise_db
DB_SCHEMA=public
DB_SSL=false

# Seguridad JWT
JWT_SECRET=super_secu<RESEND_API_KEY>
JWT_EXPIRES_IN=24h

# Puerto y Entorno
PORT=3000
NODE_ENV=production

# Reglas de Oro de Base de Datos (OBLIGATORIO)
TYPEORM_SYNCHRONIZE=false
```

> [!CAUTION]
> **REGLA DE ORO #1:** La directiva `synchronize: true` está terminantemente prohibida en cualquier entorno conectado a datos persistentes. Todas las modificaciones estructurales deben ejecutarse única y exclusivamente mediante las migraciones TypeORM auditadas.

---

## 2. Inventario de Migraciones Aditivas

Se han diseñado dos migraciones estrictamente aditivas que no bloquean escrituras ni destruyen datos existentes:

| Orden | Archivo de Migración | Timestamp | Propósito | Impacto en Tablas |
| :---: | :--- | :---: | :--- | :--- |
| **01** | [`1788600000000-AddDashboardCostSnapshotsAndChannels.ts`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/database/migrations/1788600000000-AddDashboardCostSnapshotsAndChannels.ts) | `1788600000000` | Agrega columnas aditivas para snapshots de costo inmutable, tipo de ítem y canal de venta. | `order_items` (`unit_cost_snapshot`, `kind`), `orders` (`channel`), `inventory_details` (`branch_id`). |
| **02** | [`1788600000001-AddDashboardPerformanceCompositeIndexes.ts`](file:///c:/Users/Nilderson/Desktop/PROYECTO/enterprise-digital-transform/backend/src/database/migrations/1788600000001-AddDashboardPerformanceCompositeIndexes.ts) | `1788600000001` | Crea índices compuestos optimizados para agregaciones analíticas y semáforos de stock. | `payments`, `orders`, `inventory_details`, `order_items`. |

---

## 3. Procedimiento de Despliegue Paso a Paso

### Fase 1: Pre-Despliegue y Respaldo
1. **Generación de Backup de Seguridad:**
   ```bash
   pg_dump -h $DB_HOST -p $DB_PORT -U $DB_USERNAME -d $DB_DATABASE -F c -b -v -f "pre_dashboard_deploy_backup_$(date +%Y%m%d_%H%M%S).dump"
   ```
2. **Validación de Conectividad y Pool de Conexiones:**
   Asegúrese de que el pool de conexiones tenga al menos 10 conexiones libres para la ejecución del DDL.

### Fase 2: Ejecución de Migraciones
1. **Compilar el proyecto:**
   ```bash
   pnpm build
   ```
2. **Ejecutar migraciones pendientes:**
   ```bash
   pnpm typeorm migration:run -d dist/typeorm.config.js
   ```
   *Salida esperada:*
   ```text
   Migration AddDashboardCostSnapshotsAndChannels1788600000000 has been executed successfully.
   Migration AddDashboardPerformanceCompositeIndexes1788600000001 has been executed successfully.
   ```

### Fase 3: Despliegue de Código (Rolling Update)
1. Iniciar los contenedores/procesos de la nueva versión:
   ```bash
   pm2 reload enterprise-backend --update-env
   # o en Kubernetes:
   kubectl rollout restart deployment/enterprise-backend
   ```
2. Monitorear logs de inicialización verificando que el evento de inicio reporte:
   `[NestApplication] Nest application successfully started`.

---

## 4. Plan de Rollback / Reversión ante Incidentes

Si durante el despliegue se identifica una anomalía crítica no resuelta, ejecute la reversión siguiendo este protocolo:

### Protocolo de Reversión de Migraciones:
1. **Revertir la migración de Índices (Paso 1):**
   ```bash
   pnpm typeorm migration:revert -d dist/typeorm.config.js
   ```
   *Efecto:* Ejecuta el método `down()` de `1788600000001`, eliminando limpiamente mediante `DROP INDEX CONCURRENTLY IF EXISTS`:
   - `idx_payments_captured_at_status`
   - `idx_orders_customer_paid`
   - `idx_inventory_branch_available`
   - `idx_order_items_order_product`

2. **Revertir la migración de Columnas (Paso 2):**
   ```bash
   pnpm typeorm migration:revert -d dist/typeorm.config.js
   ```
   *Efecto:* Ejecuta el método `down()` de `1788600000000`, eliminando mediante `DROP COLUMN IF EXISTS`:
   - `unit_cost_snapshot`, `kind` de `order_items`
   - `channel` de `orders`
   - `branch_id` de `inventory_details`

3. **Reversión del Código:**
   ```bash
   # Revertir a la versión previa del contenedor/artefacto
   git checkout tags/v_previous_stable
   pnpm build
   pm2 reload enterprise-backend
   ```

> [!NOTE]
> Debido a que las migraciones son **estrictamente aditivas**, la reversión del código a la versión anterior puede realizarse **incluso sin revertir las migraciones de base de datos**, ya que la versión previa simplemente ignora las nuevas columnas e índices aditivos sin causar caídas de esquema.

---

## 5. Pruebas de Humo Post-Despliegue (Smoke Tests)

Una vez completado el despliegue, el equipo de SRE/QA ejecutará la siguiente batería de validación rápida:

### 1. Verificación de Salud del Endpoint Consolidado:
```bash
curl -s -o /dev/null -w "%{http_code} Latencia: %{time_total}s\n" \
  -H "Authorization: Bearer $PROD_ADMIN_TOKEN" \
  "http://localhost:3000/dashboard/overview?period=MONTH"
```
- **Criterio de Aceptación:** HTTP `200 OK`, Latencia $< 0.100\text{ s}$.

### 2. Verificación de Protección Anti-DoS:
```bash
curl -s -o /dev/null -w "%{http_code}\n" \
  -H "Authorization: Bearer $PROD_ADMIN_TOKEN" \
  "http://localhost:3000/dashboard/overview?period=CUSTOM&startDate=2024-01-01&endDate=2026-01-01"
```
- **Criterio de Aceptación:** HTTP `400 Bad Request`.

### 3. Verificación de Existencia de Índices en PostgreSQL:
```sql
SELECT indexname, tablename 
FROM pg_indexes 
WHERE indexname IN (
  'idx_payments_captured_at_status',
  'idx_orders_customer_paid',
  'idx_inventory_branch_available',
  'idx_order_items_order_product'
);
```
- **Criterio de Aceptación:** Las 4 filas deben figurar activas en el catálogo de PostgreSQL.
