# ACTA DE AUDITORÍA TÉCNICA FINAL Y MATRIZ DE ANALYTICS / KPIS
## Fase 1: Entorno, Arquitectura, Dominio Transaccional y Trazabilidad de Métricas

**Rol:** Principal Analytics Engineer & Data Architect  
**Proyecto:** Enterprise Digital Transform — Backend Core  
**Fecha de Emisión:** 12 de Octubre de 2026  
**Documento Oficial:** `backend/documents/Audit_Part4_Analytics_KPI_Traceability_and_Final_Signoff.md`  

---

## 1. Acta de Auditoría Técnica Final

### 1.1 Datos de Control y Ficha de Inspección

| Parámetro | Registro Oficial |
| :--- | :--- |
| **Repositorio** | `xXSalvadorAndradeXx/enterprise-digital-transform` |
| **Rama Auditada (Branch)** | `feature/dash` |
| **Commit SHA Auditado** | `58ac81c73cd23fed5eff9cdf91f2f20bb91aaab6` (short: `58ac81c7`) |
| **Mensaje de Commit** | `merge: integrar cambios de test a main` |
| **Autor del Commit** | `xXSalvadorAndradeXx` |
| **Entorno de Evaluación** | Node.js `v24.18.0`, pnpm `11.9.0`, TypeScript `5.7.3 / 5.9.3`, Windows x64 |
| **Estatus del Working Tree** | Limpio (`clean`), sin modificaciones en código fuente de producción |

---

### 1.2 Resumen Ejecutivo de Evidencias y Diagnósticos

Durante la auditoría exhaustiva en 4 dimensiones (Infraestructura, Dominio DDD, Calidad/Seguridad y Analytics) se concluye:

1. **Arquitectura Base (Aprobada con Observaciones):**
   - Marco modular NestJS 11 con 16 módulos de dominio bien delimitados.
   - Restricción estricta `synchronize: false` verificada en todos los puntos de conexión.
   - Historial de 40 migraciones consecutivas con script de supervisión `ensure-db.cjs`.
2. **Dominio Transaccional E-Commerce (Aprobado):**
   - Motor de compras robusto con bloqueos pesimistas, soporte de idempotencia (`Idempotency-Key`), reservas atómicas de stock y snapshots de inmutabilidad en precios e ítems.
3. **Punto de Venta Físico - POS (No Aprobado / Inexistente):**
   - El POS solo existe como permiso (`pos:access`) y un encabezado HTML estático en el frontend administrativo. En el backend no existen entidades ni controladores de caja, turnos, arqueos ni cobro en mostrador.
4. **Calidad de Código y Compilación (Bloqueante):**
   - **ESLint:** Falló con **179 problemas** (71 errores, 108 advertencias).
   - **TypeScript (`tsc --noEmit`):** Falló con **16 errores de compilación** derivados de desincronización entre entidades evolucionadas y mocks de pruebas unitarias.
   - **Jest:** Aprobó el 100% (63 suites, 517 pruebas) debido a que `ts-jest` opera en modo *transpileOnly* en memoria.

---

## 2. Matriz Oficial de Trazabilidad: KPI ↔ Fuente de Datos ↔ Reglas de Elegibilidad

Esta matriz vincula cada indicador de negocio requerido para los Dashboards analíticos con su disponibilidad real en el modelo físico de PostgreSQL:

| Nombre KPI / Métrica | Entidad y Campo Real | Regla de Elegibilidad / Filtro SQL | Fuente de Datos (Tabla/Vista) | Pregunta / Ambigüedad Pendiente | Brecha de Datos (Gap) | Responsable de Aprobación |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **Ingresos Brutos (Gross Sales)** | `orders.subtotal` | `orders.status NOT IN ('CANCELLED') AND payments.status = 'APPROVED'` | `orders` JOIN `payments` | ¿Se computa la venta al emitir el pedido (`NEW`/`PENDING`) o exclusivamente cuando el pago está liquidado (`APPROVED`)? | Ninguna (Existe) | Finanzas / Backend Lead |
| **Ingresos Netos (Net Sales)** | `orders.total_amount - orders.delivery_cost` | Mismo filtro de pagos aprobados. | `orders` JOIN `payments` | ¿Los cupones o promociones se deducen del neto o se tratan como gasto de marketing? | Ninguna (Existe) | Finanzas / Contabilidad |
| **Ticket Promedio (AOV)** | `AVG(orders.total_amount)` | `orders.status = 'DELIVERED'` o `payments.status = 'APPROVED'` | `orders` | ¿Se debe incluir el costo de envío (`delivery_cost`) dentro del cálculo del ticket promedio? | Ninguna (Existe) | Gerencia Comercial |
| **Volumen de Pedidos** | `COUNT(orders.id)` | `orders.status NOT IN ('CANCELLED')` | `orders` | ¿Se contabilizan pedidos con entrega fallida o únicamente los entregados (`DELIVERED`)? | Ninguna (Existe) | Operaciones |
| **Margen Bruto / Utilidad ($)** | **NO EXISTE CAMPO DE COSTO EN LA VENTA** | N/A | `order_items` | **BRECHA CRÍTICA:** `order_items` no guarda `unit_cost_snapshot`. Solo `inventory_details` tiene `unit_cost` actual. Si el costo varía, el cálculo retrospectivo queda corrompido. | **ALTA (Falta columna)** | Backend Lead / Arquitectura |
| **Ventas por Sucursal Física** | `order_deliveries.branch_id` (Solo retiros) | `orders.delivery_method = 'PICKUP'` | `orders` JOIN `order_deliveries` | **BRECHA CRÍTICA:** Los envíos a domicilio (`HOME_DELIVERY`) no tienen sucursal asignada. Las ventas físicas POS no existen. No se pueden atribuir ingresos a sucursales. | **ALTA (Falta modelo)** | Gerencia de Operaciones |
| **Ventas por Canal (Online vs POS)** | **NO EXISTE CAMPO DE CANAL EN ORDER** | N/A | `orders` | No existe columna `channel` (`ECOMMERCE` vs `POS_STORE`) en la tabla `orders`. Todo se presume web. | **ALTA (Falta columna)** | Gerencia de Producto |
| **Impuesto IVA Recaudado (13%)** | **NO EXISTE CAMPO DE IMPUESTO** | N/A | `orders`, `order_items` | **BRECHA FISCAL:** No hay columna de IVA. ¿El precio en catálogo incluye el IVA (`total / 1.13 * 0.13`) o es exento? Requiere criterio fiscal de El Salvador. | **ALTA (Ambigüedad fiscal)** | Contabilidad / Auditor Fiscal |
| **Tasa de Cancelación de Pedidos** | `COUNT(status = 'CANCELLED') / COUNT(*)` | Histórico por periodo temporal. | `orders` | ¿Las órdenes expiradas por falta de pago (`payment_deadline`) computan igual que las canceladas por el usuario? | Ninguna (Existe) | Atención al Cliente |
| **Tasa de Devoluciones (Refund Rate)** | `payments.status = 'REFUNDED'` | `payments.refunded_at IS NOT NULL` | `payments` | **BRECHA OPERATIVA:** El método `markAsRefunded` no está conectado a la API y el stock consumido no se puede devolver. El KPI arrojará siempre 0%. | **MEDIA (Lógica huérfana)** | Operaciones / Backend Lead |
| **Valoración Total de Inventario** | `SUM(stock * unit_cost)` | `inventory_details.stock > 0` | `inventory_details` | ¿Se debe valuar al costo promedio ponderado o al último costo de compra (`unit_cost`)? | Ninguna (Existe) | Finanzas / Almacén |
| **Tasa de Abandono de Carrito** | `COUNT(carts.status = 'ABANDONED') / COUNT(carts.id)` | Periodo temporal de carritos expirados. | `carts` | ¿Cuándo se considera abandonado un carrito: al superar `expires_at` o tras 24h sin actividad? | Ninguna (Existe) | Marketing Digital |
| **Crecimiento de Clientes Nuevos** | `COUNT(customers.id)` | `customers.created_at >= :startDate` | `customers` | ¿Se cuentan compradores invitados (`guest_customers`) como clientes únicos mediante hash de teléfono/correo? | Menor | Growth / Analítica |

---

## 3. Inventario de Dependencias, Riesgos y Decisiones por Aprobar

Antes de proceder a codificar cualquier endpoint de analítica o dashboard, se somete a consideración del Backend Lead la siguiente matriz de riesgos y decisiones:

### 3.1 Bloqueantes Técnicos de Código

1. **Reparación de Tipos en Suites de Pruebas (`tsc`):**  
   - **Riesgo:** Un pipeline de integración continua (CI) fallará al compilar el proyecto.  
   - **Decisión Requerida:** Actualizar los 6 archivos de especificación (`*.spec.ts`) afectados para que los mocks coincidan con las firmas de `User` y `CartItem`.  
   - **Impacto en Métricas:** Bajo (los tests de analítica requerirán que la suite compile limpiamente).

2. **Resolución de Reglas de Linter (ESLint 9):**  
   - **Riesgo:** 71 errores que impiden el pase a producción.  
   - **Decisión Requerida:** Ejecutar limpieza de variables no utilizadas en DTOs y refactorizar argumentos de tipo `any`.

---

### 3.2 Decisiones de Arquitectura y Base de Datos

| # | Decisión Técnica Pendiente | Opciones de Solución | Recomendación del Arquitecto | Impacto en Dashboard |
| :-: | :--- | :--- | :--- | :--- |
| **D-01** | **Estandarización de Timezone en Reportes** | **A:** Dejar en hora local del server.<br>**B:** Forzar `UTC` en Node/Postgres y convertir en queries SQL mediante `AT TIME ZONE 'America/El_Salvador'`. | **Opción B (Obligatoria)**. Garantiza que las ventas nocturnas (ej. 21:00 UTC-6) no se asignen al día calendario siguiente. | **Crítico para cierres diarios de caja.** |
| **D-02** | **Cálculo de Margen Bruto (COGS)** | **A:** Usar el `unit_cost` actual de `inventory_details`.<br>**B:** Crear migración para añadir `unit_cost_snapshot numeric(10,2)` en `order_items` y congelar el costo de compra al vender. | **Opción B**. Usar el costo actual falsea los márgenes históricos cuando los costos de proveedor aumentan o disminuyen. | **Crítico para KPI de Rentabilidad.** |
| **D-03** | **Atribución de Ventas por Canal y Sucursal** | **A:** Asignar todas las ventas históricas a la "Sucursal Central / E-Commerce".<br>**B:** Añadir columnas `channel varchar(20)` y `branch_id uuid` en `orders`. | **Opción B**. Permite preparar el esquema para cuando se integre el POS físico. | **Crítico para KPI de Sucursales.** |
| **D-04** | **Tratamiento Fiscal del IVA (13%)** | **A:** Asumir que el precio ya es neto y no desglosar impuestos.<br>**B:** Crear campos `tax_rate`, `tax_amount` y `net_amount` en `orders` y `order_items`. | **Opción B**. Indispensable para cumplir con el marco tributario de El Salvador (DTE). | **Crítico para Reportes Fiscales.** |

---

## 4. Sección Formal de Visto Bueno y Firmas

El presente documento formaliza el cierre de la **Fase 1 (Auditoría Técnica)** y establece los requisitos previos indispensables antes de dar inicio a la **Fase 2 (Desarrollo y Codificación de Métricas de Dashboard)**.

```
═══════════════════════════════════════════════════════════════════════════════
                      HOJA DE CIERRE DE AUDITORÍA
═══════════════════════════════════════════════════════════════════════════════

Estatus Global de Auditoría:
[ ] APROBADO SIN OBSERVACIONES
[X] APROBADO CON CONDICIONES Y BRECHAS DOCUMENTADAS (Requiere decisiones D-01 a D-04)
[ ] RECHAZADO / BLOQUEADO

Firmas de Conformidad:

________________________________________          ________________________________________
Principal Analytics Engineer & Data Architect      Backend Lead / Tech Lead
Fecha: 12 de Octubre de 2026                      Fecha: ____ / ____ / ________


Comentarios del Backend Lead:
_______________________________________________________________________________
_______________________________________________________________________________
_______________________________________________________________________________
═══════════════════════════════════════════════════════════════════════════════
```
