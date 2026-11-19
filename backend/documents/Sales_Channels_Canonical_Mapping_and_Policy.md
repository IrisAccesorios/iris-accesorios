# Sales Channels Canonical Mapping and Policy
**Enterprise Digital Transformation — Omni-channel Architecture & Governance**  
**Role:** Principal Data Architect & Domain Modeler  
**Target Domain:** Sales Analytics, POS & E-commerce Consolidation  
**Document Status:** OFFICIAL / RATIFIED CANONICAL STANDARD  
**Version:** 1.0.0  
**Effective Date:** 2026-10-15  

---

## Executive Summary & Architectural Context

En entornos corporativos omnicanal contemporáneos, la coexistencia de canales de venta físicos (**Point of Sale - POS**) y digitales (**E-commerce Web & Mobile**) plantea desafíos críticos de integridad de datos y gobernanza financiera. La distorsión más común y perniciosa consiste en la **clasificación arbitraria o inferida** de transacciones basada en artefactos de logística o inventario (por ejemplo, clasificar una venta como "física" únicamente porque fue despachada o retirada en una sucursal).

Este documento establece las directrices canónicas de modelado de dominio, auditoría de esquemas de base de datos y políticas de conciliación para la atribución de canales en el **Analytics Dashboard** y el **Data Warehouse** de la organización. Su observancia es obligatoria para ingenieros de backend, arquitectos de datos y especialistas en BI.

---

## 1. Auditoría Técnica del Esquema Relacional de Base de Datos

Se realizó una auditoría exhaustiva sobre las entidades transaccionales y de inventario de PostgreSQL gestionadas por TypeORM en el núcleo del backend (`backend/src/module/`).

### 1.1. Resumen de Hallazgos por Entidad

| Entidad / Tabla | Campos Clave Relacionados con Canal / Origen | Evaluación de Trazabilidad de Canal | Diagnóstico Arquitectónico |
| :--- | :--- | :--- | :--- |
| **`Order`** (`orders`) | `id`, `order_number`, `status`, `delivery_method`, `customer_id`, `guest_customer_id`, `contact_snapshot` | **NULA (Ausente)** | No posee columna `channel`, `source_system` ni `terminal_id`. Solo almacena la modalidad de entrega (`delivery_method`: `HOME_DELIVERY`, `STORE_PICKUP`). |
| **`Payment`** (`payments`) | `id`, `order_id`, `payment_method`, `status`, `amount`, `transaction_id`, `card_brand`, `card_last_four`, `approved_at`, `refunded_at` | **PARCIAL / INDIRECTA** | Posee trazabilidad de gateway/procesador (`transaction_id`, `response_code`). Carece de referencias de hardware presencial (`pos_terminal_id`, `pinpad_id`, `cashier_session_id`). |
| **`OrderDelivery`** (`order_deliveries`) | `id`, `order_id`, `delivery_type`, `branch_id`, `department_id`, `district_id`, `address_line` | **LOGÍSTICA EXCLUSIVA (No canal)** | Asocia un pedido a una sucursal física (`branch_id`) **únicamente** cuando el cliente elige retiro en tienda (*BOPIS*). **No determina el canal de venta**. |
| **`InventoryMovement`** (`inventory_movements`) | `id`, `inventory_detail_id`, `quantity`, `channel`, `reference_id` | **DE RIESGO (Movimiento Almacén)** | Posee el enum `MovementChannel` (`TIENDA_FISICA`, `ECOMMERCE`), pero modela el flujo físico de bodega/anaquel, no la captura comercial de la orden. |

### 1.2. Riesgos Críticos Identificados (Anti-Patrones Detectados)

1. **Anti-Patrón de Inferencia por Sucursal (`branch_id` Bias):**  
   Si una orden de e-commerce especifica `delivery_method = STORE_PICKUP`, se le asocia un registro `OrderDelivery` con un `branch_id` correspondiente a la sucursal de retiro. **Inferencia Falaz:** Catalogar esta orden como canal `PHYSICAL` debido a la presencia de `branch_id`.  
   *Consecuencia Contable:* Se adjudicaría a la tienda física una venta generada por el embudo digital de marketing y la pasarela de pagos web, adulterando el ROI de marketing digital y las metas de venta presencial.

2. **Anti-Patrón de Inferencia por Movimiento de Inventario (`inventory_movement.channel` Bias):**  
   En la tabla `inventory_movements`, el campo `channel` por defecto es `TIENDA_FISICA` para compras a proveedores y ajustes de stock.  
   *Consecuencia Contable:* Inferir el canal de una venta mirando la bodega o el movimiento de inventario induce a clasificar compras web como físicas si el stock salió de la bodega de una tienda física (*Ship-from-Store*).

3. **Anti-Patrón de Defaulting Automático:**  
   Asignar por defecto `ONLINE` a cualquier registro huérfano sin origen certificado oculta fallas de trazabilidad e infla artificialmente el rendimiento del canal digital.

---

## 2. Separación Ontológica: Captura de Demanda vs. Cumplimiento Logístico

La piedra angular del modelado omnicanal reside en la distinción inmutable entre el **Canal de Captura de la Demanda** (*Demand Generation / Order Capture Channel*) y el **Nodo de Cumplimiento Logístico** (*Fulfillment / Supply Channel*).

```
               ┌─────────────────────────────────────────────────────────────┐
               │        FLUJO TRANSACCIONAL OMNICANAL AUDITADO              │
               └─────────────────────────────────────────────────────────────┘

       CANAL DE CAPTURA (Atribución)               NODO DE CUMPLIMIENTO (Logística)
     ┌────────────────────────────────┐          ┌──────────────────────────────────┐
 (A) │ Cliente en Web/App móvil       │          │ Envío a domicilio desde CEDIS   │
     │ Gateway Digital (Stripe/Cybers)│ ───────> │ Canal: ONLINE                    │
     │ [Captura 100% ONLINE]          │          │ Fulfillment: HOME_DELIVERY       │
     └────────────────────────────────┘          └──────────────────────────────────┘
                                                          ▲
                                                          │ (Mismo canal de venta,
                                                          │  distinto fulfillment)
                                                          ▼
     ┌────────────────────────────────┐          ┌──────────────────────────────────┐
 (B) │ Cliente en Web/App móvil       │          │ Retiro en tienda física (BOPIS)  │
     │ Gateway Digital / E-commerce   │ ───────> │ Canal: ONLINE (NUNCA PHYSICAL)   │
     │ [Captura 100% ONLINE]          │          │ Fulfillment: STORE_PICKUP        │
     └────────────────────────────────┘          └──────────────────────────────────┘

     ┌────────────────────────────────┐          ┌──────────────────────────────────┐
 (C) │ Cliente en Tienda Física / POS │          │ Entrega inmediata en caja        │
     │ Terminal de Caja / Pin-pad     │ ───────> │ Canal: PHYSICAL                  │
     │ [Captura 100% PHYSICAL]        │          │ Fulfillment: OVER_THE_COUNTER    │
     └────────────────────────────────┘          └──────────────────────────────────┘

     ┌────────────────────────────────┐          ┌──────────────────────────────────┐
 (D) │ Cliente en Tienda Física / POS │          │ Envío a casa desde almacén central│
     │ Kiosko / Pasillo Infinito      │ ───────> │ Canal: PHYSICAL (NUNCA ONLINE)   │
     │ [Captura 100% PHYSICAL]        │          │ Fulfillment: SHIP_TO_HOME        │
     └────────────────────────────────┘          └──────────────────────────────────┘
```

> [!IMPORTANT]
> **REGLA DE ORO DE INTEGRIDAD DE DATOS (Directriz ARQ-CAN-01):**
> Queda tajantemente prohibido inferir o atribuir el canal de venta basándose en la sucursal de retiro (`branch_id`), el tipo de inventario (`inventory_movements.channel`) o el método de fulfillment (`delivery_method`).
> La clasificación de canal debe sustentarse **estricta y exclusivamente en la evidencia probatoria del origen físico y tecnológico de la transacción comercial**.

---

## 3. Matriz Canónica Oficial de Mapeo de Canales

El dominio de analítica financiera y consolidación de ventas reconocerá formalmente tres (3) valores en el enumerador canónico `SalesChannelType`:

```typescript
export enum SalesChannelType {
  PHYSICAL = 'PHYSICAL', // Transacciones procesadas en terminal o punto de venta presencial (POS)
  ONLINE   = 'ONLINE',   // Transacciones completadas a través de la plataforma e-commerce web/móvil
  UNKNOWN  = 'UNKNOWN',  // Transacciones sin evidencia probatoria de origen verificable
}
```

### 3.1. Matriz de Atribución y Evidencia Probatoria

| Canal Canónico | Definición Formal de Negocio | Evidencia Factual Primaria Requerida | Entidades / Tablas Involucradas | Criterios de Aceptación Técnicos |
| :--- | :--- | :--- | :--- | :--- |
| **`PHYSICAL`** | Venta procesada y cobrada presencialmente a través de un terminal de punto de venta (POS) o caja física de sucursal. | 1. Existencia verificable de `pos_terminal_id` o `terminalId`.<br>2. Identificador de sesión de caja u operador (`cashier_id` / `cashierId`).<br>3. Origen transaccional explícito `sourceType = 'POS'`.<br>4. Recibo fiscal o comprobante de caja presencial. | `pos_sales`<br>`pos_terminals`<br>`cashier_shifts`<br>`payments` (con metadatos POS presenciales) | • La transacción cuenta con registro relacional nativo en tablas de POS.<br>• El pago fue procesado físicamente en datafono (POS pin-pad EMV/Contactless) o cobro en efectivo registrado en caja.<br>• **Prohibido:** Marcar una venta como `PHYSICAL` si carece de identificador de terminal/caja. |
| **`ONLINE`** | Venta completada de forma desatendida por el cliente a través del canal digital (sitio web responsivo o app móvil). | 1. Origen transaccional explícito `sourceType = 'ECOMMERCE'`.<br>2. Metadatos de navegación y huella digital: dirección IP (`ipAddress`), agente de usuario (`userAgent`), o sesión web (`ecommerce_auth_sessions`).<br>3. Registro de pasarela de pago digital / token de pago web. | `orders`<br>`checkout_idempotency`<br>`ecommerce_auth_sessions`<br>`payments` (gateway e-commerce) | • La orden proviene del flujo de checkout digital.<br>• El cliente autorizó el cobro a través de pasarela de pago en línea.<br>• El pedido contiene registro de idempotencia web o sesión de cliente.<br>• **Independiente:** Si la entrega es a domicilio o retiro en tienda (BOPIS), el canal continúa siendo `ONLINE`. |
| **`UNKNOWN`** | Registros históricos, datos migrados de sistemas legados o transacciones con pérdida/ausencia de telemetría de origen. | Ausencia de evidencia fehaciente demostrable que certifique de forma concluyente si la venta fue POS o E-commerce. | Ventas heredadas de bases de datos anteriores sin trazabilidad.<br>Registros transaccionales huérfanos sin metadatos. | • Toda transacción donde `terminalId` es nulo Y no exista huella digital (`ipAddress`, `userAgent`, sesión web) ni origen explícito.<br>• **Obligatorio:** Se debe preservar intacto como `UNKNOWN`. Prohibida la reclasificación automática. |

---

## 4. Política de Preservación del Estado `UNKNOWN`

### 4.1. Principio de Transparencia Histórica y Anti-Manipulación
Los registros que no poseen trazabilidad completa de su canal de origen representan la realidad histórica del sistema en fases anteriores a la instrumentación omnicanal. Intentar "limpiar" estos datos mediante heurísticas de probabilidad o asignaciones por defecto constituye una manipulación de datos que vulnera los estándares de auditoría financiera (NIIF 15 / IFRS 15).

### 4.2. Reglas de Preservación Mandatorias (POL-UNK-01 a POL-UNK-04)

1. **POL-UNK-01 (Inmutabilidad de Registros Sin Trazabilidad):**  
   Toda venta histórica o legacy que ingrese al motor analítico sin un sello de origen certificado debe mapearse indefectiblemente como `SalesChannelType.UNKNOWN`.

2. **POL-UNK-02 (Prohibición Absoluta de Redistribución Arbitraria):**  
   Queda terminantemente prohibido ejecutar redistribuciones porcentuales, redondeos o prorrateos de las ventas `UNKNOWN` hacia `ONLINE` o `PHYSICAL` (ejemplo de práctica prohibida: *"como el 80% de las ventas son online, asignar el 80% del monto UNKNOWN a online"*).

3. **POL-UNK-03 (Exposición Transparente en APIs y Dashboards):**  
   El endpoint del Dashboard (`/api/v1/dashboard/overview`) y el DTO de respuesta `SalesChannelsDto` deben exponer explícitamente el bucket `unknown` junto a `online` y `pos`:
   ```json
   {
     "salesChannels": {
       "online": {
         "revenue": 142500.50,
         "salesCount": 1820,
         "percentageOfTotal": 92.42
       },
       "pos": {
         "revenue": 0.00,
         "salesCount": 0,
         "percentageOfTotal": 0.00
       },
       "unknown": {
         "revenue": 11680.00,
         "salesCount": 145,
         "percentageOfTotal": 7.58
       }
     }
   }
   ```

4. **POL-UNK-04 (Cálculo de Porcentajes Relativos):**  
   El porcentaje de participación de cada canal debe calcularse sobre el universo total de ventas devengadas:
   $$\text{TotalRevenue} = \text{Revenue}_{\text{online}} + \text{Revenue}_{\text{pos}} + \text{Revenue}_{\text{unknown}}$$
   $$\text{Percentage}_{\text{channel}} = \frac{\text{Revenue}_{\text{channel}}}{\text{TotalRevenue}} \times 100$$
   Si $\text{TotalRevenue} = 0$, todos los porcentajes deben retornar $0.00$.

---

## 5. Condición de Integración POS (POS Gate Policy)

### 5.1. Estado Actual del Sistema
A la fecha de emisión de esta norma, el sistema de producción cuenta con una implementación operativa completa del canal **E-commerce** (`orders`, `checkout`, `payments`). El módulo de **Punto de Venta Físico (POS)** se encuentra en etapa de diseño de arquitectura y especificación funcional.

### 5.2. Regla de Oro de la Integración POS (POL-POS-GATE-01)
> [!CAUTION]
> **COMPROMISO DE INTEGRIDAD RELACIONAL (Zero Synthetic Physical Sales):**
> El canal `PHYSICAL` en el Dashboard y en los reportes ejecutivos registrará ventas del POS **única y exclusivamente cuando exista persistencia relacional real, auditada y verificable en la base de datos**.
> 
> Queda **estrictamente prohibido**:
> 1. Crear registros sintéticos, mocks o datos ficticios de POS en entornos de producción.
> 2. Reclasificar órdenes de e-commerce con retiro en tienda (`STORE_PICKUP`) para "mostrar actividad física" en el Dashboard.
> 3. Utilizar contadores simulados o números estáticos hardcodeados en el backend o frontend.

### 5.3. Requisitos Arquitectónicos Previos para Activar `PHYSICAL > 0`
Para que el motor de extracción analítica (`DashboardRepository` / `SalesAccountingService`) impute montos al canal `PHYSICAL`, la arquitectura debe cumplir previamente con los siguientes tres (3) hitos de persistencia:

1. **Esquema de Datos POS Implementado en PostgreSQL:**
   - Creación de las entidades `PosTerminal`, `CashierShift` y la tabla vinculante de venta física (o ampliación de `orders` con `source_type = 'POS'`, `pos_terminal_id` y `cashier_id`).
   - Claves foráneas íntegras vinculando la venta con la sucursal emisora y el usuario cajero responsable.
2. **Conciliación de Caja y Pago Presencial:**
   - Registro del pago asociado en `payments` indicando el medio de cobro presencial (efectivo en caja o voucher de datafono con número de autorización física).
3. **Pasantía de Validación de Integridad:**
   - Aprobación de la función `validateSalesFactIntegrity()` certificando que `SalesFact.channel === SalesChannelType.PHYSICAL` cuenta con `sourceType === SalesSourceType.POS` y `branchId` no nulo.

Hasta que los puntos anteriores no estén formalmente desplegados en producción y cuenten con transacciones reales emitidas por terminales de caja, el canal `PHYSICAL` **debe reportar formal y coherentemente $0.00 en ingresos y 0 en transacciones**.

---

## 6. Algoritmo Canónico de Resolución de Canal (TypeScript)

El algoritmo oficial de resolución de canal implementado en el backend (`SalesAccountingService`) debe apegarse fielmente a las siguientes reglas jerárquicas:

```typescript
/**
 * Entrada de evidencia para la resolución del canal de venta.
 */
export interface ChannelEvidenceInput {
  readonly sourceType?: SalesSourceType | string | null;
  readonly terminalId?: string | null;
  readonly cashierId?: string | null;
  readonly isPosTerminal?: boolean;
  readonly ipAddress?: string | null;
  readonly userAgent?: string | null;
  readonly channelHint?: SalesChannelType | string | null;
}

/**
 * Normaliza y certifica el canal de venta cumpliendo la política de estricta evidencia.
 * 
 * Jerarquía de Decisión:
 * 1. ¿Existe evidencia probatoria de hardware/caja física? -> PHYSICAL
 * 2. ¿Existe evidencia probatoria de navegación/checkout web? -> ONLINE
 * 3. ¿Existe un indicio explícito no contradictorio? -> Verificar y resolver
 * 4. Por defecto ante cualquier incertidumbre -> UNKNOWN (Antimanipulación)
 */
export function resolveSalesChannel(
  evidence?: ChannelEvidenceInput | null,
): SalesChannelType {
  if (!evidence) {
    return SalesChannelType.UNKNOWN;
  }

  // 1. Verificación de Canal Físico (POS)
  const isExplicitPosSource =
    evidence.sourceType === SalesSourceType.POS ||
    String(evidence.sourceType).toUpperCase() === 'POS';

  const hasPosHardwareEvidence =
    Boolean(evidence.terminalId && evidence.terminalId.trim() !== '') ||
    Boolean(evidence.cashierId && evidence.cashierId.trim() !== '') ||
    evidence.isPosTerminal === true;

  if (isExplicitPosSource || hasPosHardwareEvidence) {
    return SalesChannelType.PHYSICAL;
  }

  // 2. Verificación de Canal Digital (ONLINE)
  const isExplicitEcommerceSource =
    evidence.sourceType === SalesSourceType.ECOMMERCE ||
    String(evidence.sourceType).toUpperCase() === 'ECOMMERCE';

  const hasDigitalFootprint =
    Boolean(evidence.ipAddress && evidence.ipAddress.trim() !== '') ||
    Boolean(evidence.userAgent && evidence.userAgent.trim() !== '');

  if (isExplicitEcommerceSource || hasDigitalFootprint) {
    return SalesChannelType.ONLINE;
  }

  // 3. Hints explícitos previamente auditados
  if (evidence.channelHint === SalesChannelType.PHYSICAL) {
    return SalesChannelType.PHYSICAL;
  }
  if (evidence.channelHint === SalesChannelType.ONLINE) {
    return SalesChannelType.ONLINE;
  }

  // 4. Regla Antimanipulación: Preservar UNKNOWN ante falta de trazabilidad comprobable
  return SalesChannelType.UNKNOWN;
}
```

---

## 7. Consultas SQL Canónicas de Conciliación y Auditoría

Para verificar la consistencia del canal y garantizar que no existan contaminaciones cruzadas, el equipo de auditoría ejecutará periódicamente las siguientes consultas de control:

### 7.1. Auditoría de Falsos Positivos de POS en Retiro en Tienda (BOPIS)
Garantiza que ninguna orden web con retiro en sucursal haya sido clasificada erróneamente como física:

```sql
-- Debe retornar 0 filas en cualquier periodo auditado
SELECT 
    o.id AS order_id,
    o.order_number,
    od.branch_id,
    od.delivery_type,
    p.transaction_id,
    'INCONSISTENCIA: Venta online clasificada indebidamente como física' AS error_audit
FROM orders o
INNER JOIN order_deliveries od ON od.order_id = o.id
INNER JOIN payments p ON p.order_id = o.id
WHERE od.delivery_type = 'PICKUP_IN_STORE'
  AND p.status = 'APPROVED'
  -- Si en la capa de hechos o data warehouse se le asignó canal físico sin terminal de caja:
  AND EXISTS (
      SELECT 1 FROM sales_facts sf 
      WHERE sf.source_id = o.id::text 
        AND sf.channel = 'PHYSICAL'
        AND (sf.metadata->>'terminalId' IS NULL OR sf.metadata->>'terminalId' = '')
  );
```

### 7.2. Auditoría de Distribución Canónica de Canales
Inspección de ingresos y conteos para el Dashboard:

```sql
SELECT 
    COALESCE(sf.channel, 'UNKNOWN') AS canonical_channel,
    COUNT(sf.transaction_id) AS total_transactions,
    SUM(sf.total_amount) AS gross_revenue,
    SUM(sf.net_revenue_amount) AS net_revenue,
    ROUND(
        (SUM(sf.total_amount) / SUM(SUM(sf.total_amount)) OVER()) * 100, 
        2
    ) AS percentage_of_total
FROM sales_facts sf
WHERE sf.paid_at >= '2026-10-01T00:00:00Z' 
  AND sf.paid_at <  '2026-11-01T00:00:00Z'
GROUP BY COALESCE(sf.channel, 'UNKNOWN')
ORDER BY gross_revenue DESC;
```

---

## 8. Matriz de Cumplimiento y Gobernanza de Datos

| Dimensión de Calidad | Criterio Canónico Exigido | Método de Verificación Automatizado |
| :--- | :--- | :--- |
| **Exactitud** | Cero inferencia a partir de sucursales o almacenes. | Test unitario de `resolveSalesChannel()` con objetos que contienen `branchId` pero sin `terminalId` -> Resuelve `UNKNOWN` u `ONLINE` según evidencia. |
| **Completitud** | Transacciones sin evidencia se contabilizan en `UNKNOWN`. | Test de conciliación de totales: `online.revenue + pos.revenue + unknown.revenue == totalRevenue`. |
| **Integridad Temporal** | Imputación financiera por fecha real de pago (`payments.approved_at`), nunca por fecha de entrega física. | Extracción parametrizada en `DashboardRepository` acotada por `p.approved_at`. |
| **Veracidad POS** | `salesChannels.pos.revenue == 0` mientras no exista persistencia relacional física. | Verificación de esquemas de producción y validación de tablas de auditoría de caja. |

---

## 9. Historial de Aprobaciones y Control de Cambios

| Versión | Fecha | Autor / Rol | Modificaciones / Notas |
| :--- | :--- | :--- | :--- |
| **1.0.0** | 2026-10-15 | **Principal Data Architect & Domain Modeler** | Creación inicial del estándar canónico de mapeo de canales, regla de oro contra inferencias arbitrarias, política de preservación de `UNKNOWN` y condición previa de integración POS. |
