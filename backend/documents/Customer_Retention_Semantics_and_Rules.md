# ESPECIFICACIÓN TÉCNICA Y SEMÁNTICA DE FIDELIZACIÓN Y RETENCIÓN DE CLIENTES
## Conciliación Oficial US-52 vs. TDD, Alcance de Cohortes y Tratamiento de Clientes Invitados

**Rol:** Principal Business Analyst & Lead Data Architect (E-commerce & POS Analytics)  
**Proyecto:** Enterprise Digital Transform — Analytical Engine & Dashboard Module  
**Fecha de Publicación:** 15 de Octubre de 2026  
**Documento Canónico:** `backend/documents/Customer_Retention_Semantics_and_Rules.md`  
**Estado:** **APROBADO Y VINCULANTE** (*Formal Sign-off*)  

---

## 1. Resumen Ejecutivo y Alcance

El presente documento establece formal y taxativamente la **semántica oficial de clasificación de clientes** para los módulos analíticos, tableros gerenciales (Dashboard) y reportes de lealtad de la plataforma *Enterprise Digital Transform*. 

El objetivo primordial es dirimir de manera definitiva la divergencia conceptual entre el enfoque de ciclo de vida propuesto en la **Historia de Usuario US-52** y la definición basada en ventanas aisladas descrita en el **Diseño Técnico Preliminar (TDD)**. Asimismo, se fijan las directrices de gobernanza de datos para el tratamiento estricto de compras anónimas / invitados (*guest checkout*) y los estándares inquebrantables de protección e integridad de perfiles frente a prácticas heurísticas riesgosas.

---

## 2. Matriz de Decisión y Conciliación Semántica: US-52 vs. TDD

### 2.1 Tabla Comparativa de Modelos de Clasificación

| Dimensión Analítica | Enfoque US-52 (Aprobado) | Enfoque TDD (Descartado como Núcleo) | Dictamen Arquitectónico y Conciliación |
| :--- | :--- | :--- | :--- |
| **Definición de Compra Única (*One-time Buyer*)** | Cliente con **exactamente 1 orden completada histórica acumulada** en todo su ciclo de vida comercial verificado hasta la fecha de corte. | Cliente que realiza 1 compra en la ventana seleccionada, sin órdenes registradas antes del inicio de dicha ventana. | **Se adopta US-52 como estándar canónico de lealtad.** El TDD distorsiona la realidad comercial al clasificar como "único" a un comprador fiel que solo hizo un pedido en el mes evaluado. |
| **Definición de Recurrente (*Repeat / Recurrent Buyer*)** | Cliente con **2 o más órdenes completadas históricas acumuladas** en su ciclo de vida comercial verificado hasta la fecha de corte. | Cliente con transacciones en la ventana que cuenta con al menos una orden previa anterior a dicha ventana temporal. | **Se adopta US-52.** Para el negocio, un cliente que acumula 2+ transacciones ya superó la barrera de adopción y es un cliente retenido/recurrente. |
| **Alcance Temporal del Cálculo** | **Acumulado Histórico Vitalicio (*Cumulative Lifetime Orders*):** Evalúa el historial completo verificado de transacciones del cliente hasta el momento analizado. | **Ventana Cerrada Relativa (*Period-bounded Delta*):** Dependiente de los límites `startDate` y `endDate` seleccionados en el filtro del dashboard. | **La regla de clasificación es vitalicia y acumulativa.** Cambiar el filtro del calendario no muta retroactivamente la naturaleza de fidelidad alcanzada por un cliente. |
| **Comportamiento en Filtros Cortos (Día / Semana)** | Mantiene coherencia: si un cliente habitual compra hoy, el dashboard reporta la venta dentro del segmento de "Recurrentes". | Falso positivo: si un cliente habitual compra hoy pero no compró ayer, el modelo TDD puede clasificarlo erróneamente como nuevo/único o excluirlo. | El enfoque US-52 garantiza estabilidad analítica ante variaciones de granularidad (`TODAY`, `WEEK`, `MONTH`, `YEAR`). |
| **Tratamiento del Primer Pedido** | Si el cliente realiza su segunda orden dentro del período analizado, transiciona formalmente al segmento Recurrente a partir de esa segunda orden. | Trata al cliente como "nuevo" hasta que finaliza el período fiscal o requiere lógica compleja de solapamiento de fechas. | Trazabilidad determinista en tiempo real mediante el contador de ciclo de vida (`Customer.total_orders`). |

### 2.2 Diagrama de Flujo de Decisión Semántica (US-52)

```mermaid
flowchart TD
    A[Nueva Transacción Completada] --> B{¿Identidad Comprobable?<br>customerId IS NOT NULL}
    B -- NO (Guest / POS Anónimo) --> C[Excluir de Cohorte de Clientes]
    C --> D[Registrar en Métricas de Ventas Anónimas<br>anonymousSales / unidentifiedSales]
    
    B -- SÍ (Cliente Registrado) --> E[Obtener Historial Acumulado de Órdenes<br>Total Completed Orders]
    E --> F{¿Total Acumulado Histórico?}
    F -- Igual a 1 --> G[Clasificación: COMPRA ÚNICA<br>One-Time Buyer]
    F -- Mayor o Igual a 2 --> H[Clasificación: RECURRENTE<br>Repeat / Recurrent Buyer]
    
    G --> I[Actualizar Denominador de Retención Activa]
    H --> I
    I --> J[Calcular Tasa de Recurrencia RCR]
```

### 2.3 Justificación Analítica y de Negocio

1. **Intuitividad Operativa:** Los líderes de ventas, marketing y fidelización esperan que un cliente que ha efectuado diez pedidos históricos en la empresa sea visualizado como cliente recurrente siempre que interactúe con el negocio, sin importar si el filtro del dashboard se ajustó a "Hoy" o a "Esta Semana".
2. **Eliminación del Sesgo de Truncamiento Temporal (*Windowing Bias*):** El modelo TDD adolecía de un sesgo estadístico crítico: en ventanas de análisis cortas (7 días), castigaba artificialmente la tasa de recurrencia reduciéndola a niveles cercanos a cero, a menos que el cliente comprara dos veces en esa misma semana.
3. **Escalabilidad de Cómputo:** Al basar la segmentación en el acumulado verificado (`Customer.total_orders` persistido y conciliado contra hechos de venta), la consulta analítica no requiere evaluar costosos escaneos cruzados (*full table scans*) de auto-unión (*self-joins*) sobre la tabla `orders` para cada petición del tablero.

---

## 3. Alcance de la Cohorte del Gráfico y Fórmulas Matemáticas

### 3.1 Definición del Alcance de la Cohorte Activa

Para cualquier gráfico, widget o métrica de fidelización proyectada en una ventana de tiempo $[T_{\text{inicio}}, T_{\text{fin}}]$, la **cohorte activa** se define como:

$$\text{Cohorte Activa}(T_{\text{inicio}}, T_{\text{fin}}) = \left\{ c \in \text{Customers} \;\middle|\; \exists \, o \in \text{Orders} : o.\text{customerId} = c.\text{id} \land o.\text{status} \ne \text{'CANCELLED'} \land o.\text{paymentStatus} = \text{'APPROVED'} \land o.\text{completedAt} \in [T_{\text{inicio}}, T_{\text{fin}}] \right\}$$

Cada cliente $c$ perteneciente a dicha cohorte se segmenta en función de su **historial acumulado de compras completadas hasta la fecha de corte** de la transacción:

* **Comprador de Compra Única (*One-Time Buyer*):** Cliente $c$ perteneciente a la cohorte activa cuyo conteo histórico acumulado es exactamente $N_c = 1$.
* **Comprador Recurrente (*Repeat / Recurrent Buyer*):** Cliente $c$ perteneciente a la cohorte activa cuyo conteo histórico acumulado es $N_c \ge 2$.

> [!IMPORTANT]
> **Consistencia de Corte:** Si se evalúa un período pasado específico (ej. un mes cerrado hace 6 meses), el conteo histórico $N_c$ debe ser evaluado con respecto al punto temporal de corte del período analizado, evitando la contaminación retroactiva con compras ocurridas con posterioridad a dicho período.

### 3.2 Fórmulas Estadísticas Oficiales

#### 1. Total de Clientes Activos Identificados ($N_{\text{total\_active}}$):
$$N_{\text{total\_active}} = \text{oneTimeBuyers} + \text{recurrentBuyers}$$

#### 2. Tasa de Clientes Recurrentes (*Repeat Customer Rate - RCR*):
$$\text{RCR} = \begin{cases} 
\left( \dfrac{\text{recurrentBuyers}}{N_{\text{total\_active}}} \right) \times 100, & \text{si } N_{\text{total\_active}} > 0 \\ 
\mathbf{null}, & \text{si } N_{\text{total\_active}} = 0 
\end{cases}$$

> [!NOTE]
> **Tratamiento del Caso $0/0$:** Siguiendo la política contable general del sistema, si $N_{\text{total\_active}} = 0$, el campo `repeatCustomerRate` devuelve estrictamente `null` (acompañado de una tasa descriptiva no disponible) para no emitir falsas señales estadísticas de $0.00\%$, las cuales denotarían equívocamente un desempeño nulo de retención cuando en realidad no hubo clientes activos en la ventana.

---

## 4. Tratamiento Riguroso de Usuarios Invitados (*Guests*) y Ventas Anónimas

### 4.1 Regla de Exclusión del Denominador de Fidelización

La analítica de retención mide **el comportamiento de lealtad de identidades reconocibles**. En consecuencia:

1. **Prohibición en Denominador:** Ninguna orden donde `customerId IS NULL` o donde el comprador sea anónimo (ventas POS mostrador sin cliente registrado o compras web en modalidad *guest*) podrá sumarse al conteo de `oneTimeBuyers`, `recurrentBuyers` ni a $N_{\text{total\_active}}$.
2. **Impacto de la Inclusión Errada (Justificación):** Considerar las compras *guest* como clientes de "Compra Única" distorsiona catastróficamente los KPIs:
   - Deprime de manera artificial el *Repeat Customer Rate* (RCR).
   - Genera falsos picos de "Adquisición de Clientes".
   - Altera el Costo de Adquisición de Clientes (CAC) y el *Customer Lifetime Value* (CLV).

### 4.2 Segregación Analítica de Ventas Anónimas (`anonymousSales`)

Para salvaguardar la conciliación contable entre las ventas totales del negocio y la analítica de retención, la API del Dashboard expone un bloque aislado y complementario:

```typescript
export interface AnonymousSalesMetrics {
  /** Cantidad de transacciones cerradas sin identificación de cliente */
  orderCount: number;
  /** Monto monetario total facturado a clientes anónimos/invitados */
  totalRevenue: number;
  /** Porcentaje que representan las ventas anónimas sobre el volumen total de transacciones */
  percentageOfTotalOrders: number;
  /** Porcentaje que representan los ingresos anónimos sobre los ingresos totales del período */
  percentageOfTotalRevenue: number;
}
```

Esta arquitectura permite al equipo comercial identificar la **brecha de bancarización o registro**: saber con exactitud cuánto dinero ingresa a la compañía sin trazabilidad de fidelidad y dimensionar el retorno de inversión potencial de implementar incentivos para que los usuarios *guest* se registren.

---

## 5. Política de Integridad de Perfiles y Cero Fusión Heurística

### 5.1 Declaración de Prohibición Absoluta

> [!CAUTION]
> **REGLA MANDATORIA DE CERO FUSIÓN HEURÍSTICA:**  
> Queda terminantemente prohibido bajo cualquier circunstancia unificar, fusionar, asociar o consolidar perfiles de clientes, historiales de compra o contadores de órdenes basándose en heurísticas inseguras, tales como:
> 1. Coincidencia difusa (*fuzzy matching*) de nombres o apellidos.
> 2. Coincidencia de número de teléfono o dirección de envío física.
> 3. Coincidencia de dirección de correo electrónico provista en un checkout anónimo (*guest*) con el correo de un cliente registrado existente, sin un proceso formal de autenticación criptográfica.

### 5.2 Justificación de Seguridad, Privacidad y Cumplimiento Normativo

| Factor Crítico | Consecuencia de la Fusión Heurística | Mitigación Arquitectónica Implementada |
| :--- | :--- | :--- |
| **Robo de Identidad e Inyección de Cuentas** | Un atacante podría usar el correo de una víctima en un checkout *guest* para contaminar su historial o forzar la fuga de datos confidenciales. | Cero asociación automática. Las transacciones *guest* permanecen aisladas con su propio token temporal inmutable (`guestOrderAccessToken`). |
| **Integridad de Datos y Auditoría Financiera** | La asignación errónea de una orden de alto valor a un cliente equivocado altera sus límites crediticios, métricas fiscales de facturación y auditoría contable. | Asignación estricta sustentada únicamente en el identificador único universal verificado (`customerId` / `UUIDv4`). |
| **Cumplimiento Regulatorio (GDPR / LPDP)** | La legislación exige derecho al olvido, disociación y exactitud de los datos personales. Fusionar perfiles sin consentimiento expreso viola la norma. | Perfiles disjuntos y trazables. Separación formal entre usuario autenticado y sesión anónima efímera. |

### 5.3 Protocolo Oficial de Reclamación y Asociación Segura (*Claim Flow*)

Para los casos legítimos donde un usuario realizó compras como *guest* y posteriormente desea verlas reflejadas en su cuenta registrada, se dictamina el siguiente procedimiento seguro:

1. **Autenticación Fuerte Obligatoria:** El usuario debe iniciar sesión autenticada con credenciales validadas (JWT emitido por el subsistema de identidad).
2. **Validación de Token de Posesión (Doble Opt-In):** El usuario debe proveer el código de acceso secreto emitido al momento del pedido invitado (`guestOrderAccessToken`) o validar un enlace de confirmación firmado criptográficamente enviado a su correo registrado.
3. **Transacción Atómica de Migración:** Únicamente tras la verificación positiva, una transacción de base de datos actualiza `order.customerId = user.id`, anula `order.guestCustomerId`, y recalcula los acumulados del perfil `Customer` de manera auditada.

---

## 6. Contrato de Datos Oficial (DTO & API Specification)

### 6.1 Interfaz TypeScript Canónica

```typescript
/**
 * DTO para la respuesta del endpoint analítico de fidelización de clientes.
 * Ruta: GET /api/dashboard/customer-retention
 */
export class CustomerRetentionResponseDto {
  /** Cantidad de clientes identificados con exactamente 1 orden completada histórica */
  oneTimeBuyers!: number;

  /** Cantidad de clientes identificados con 2 o más órdenes completadas históricas */
  recurrentBuyers!: number;

  /** Tasa de retención porcentual (recurrentBuyers / totalIdentifiedCustomers) * 100. null si denominador es 0 */
  repeatCustomerRate!: number | null;

  /** Total de clientes únicos identificados activos en la cohorte */
  totalIdentifiedCustomers!: number;

  /** Métricas de ventas generadas por usuarios no registrados / invitados */
  anonymousSales!: {
    orderCount: number;
    totalRevenue: number;
    percentageOfTotalOrders: number;
    percentageOfTotalRevenue: number;
  };

  /** Metadatos de gobernanza y auditoría analítica */
  metadata!: {
    ruleVersion: 'US-52_CANONICAL';
    evaluationScope: 'CUMULATIVE_LIFETIME';
    periodStart: string; // ISO 8601 UTC
    periodEnd: string;   // ISO 8601 UTC
    branchId?: string | null;
  };
}
```

### 6.2 Ejemplo de Carga Útil JSON (Payload)

```json
{
  "oneTimeBuyers": 342,
  "recurrentBuyers": 188,
  "repeatCustomerRate": 35.47,
  "totalIdentifiedCustomers": 530,
  "anonymousSales": {
    "orderCount": 94,
    "totalRevenue": 4825.50,
    "percentageOfTotalOrders": 15.06,
    "percentageOfTotalRevenue": 12.38
  },
  "metadata": {
    "ruleVersion": "US-52_CANONICAL",
    "evaluationScope": "CUMULATIVE_LIFETIME",
    "periodStart": "2026-10-01T00:00:00.000Z",
    "periodEnd": "2026-10-15T23:59:59.999Z",
    "branchId": "e3b0c442-98fc-1c14-9afb-4c8996fb9242"
  }
}
```

---

## 7. Especificación SQL Canónica para Motor de Base de Datos

Para garantizar la máxima velocidad de ejecución y aislamiento estricto, la consulta SQL consolidada para extraer la cohorte activa, segmentar según historial acumulado y cuantificar las ventas anónimas se estructura de la siguiente manera:

```sql
WITH period_orders AS (
  -- 1. Filtrar órdenes completadas válidas dentro de la ventana analizada
  SELECT 
    o.id AS order_id,
    o.customer_id,
    o.total_amount,
    CASE WHEN o.customer_id IS NULL THEN 1 ELSE 0 END AS is_anonymous
  FROM orders o
  INNER JOIN payments p ON p.order_id = o.id
  WHERE o.status != 'CANCELLED'
    AND p.status = 'APPROVED'
    AND o.created_at >= :startDate 
    AND o.created_at <= :endDate
    AND (:branchId IS NULL OR o.branch_id = :branchId)
),
identified_cohort AS (
  -- 2. Identificar clientes únicos activos en el período y evaluar su acumulado histórico
  SELECT 
    po.customer_id,
    c.total_orders AS lifetime_orders
  FROM period_orders po
  INNER JOIN customers c ON c.id = po.customer_id
  WHERE po.is_anonymous = 0
  GROUP BY po.customer_id, c.total_orders
),
loyalty_metrics AS (
  -- 3. Segmentación US-52 sobre la cohorte identificada
  SELECT
    COUNT(CASE WHEN ic.lifetime_orders = 1 THEN 1 END) AS one_time_buyers,
    COUNT(CASE WHEN ic.lifetime_orders >= 2 THEN 1 END) AS recurrent_buyers,
    COUNT(ic.customer_id) AS total_identified_customers
  FROM identified_cohort ic
),
anonymous_metrics AS (
  -- 4. Métricas complementarias de ventas anónimas
  SELECT
    COUNT(po.order_id) AS anonymous_order_count,
    COALESCE(SUM(po.total_amount), 0) AS anonymous_revenue
  FROM period_orders po
  WHERE po.is_anonymous = 1
),
totals AS (
  -- 5. Totales generales para cálculo de participaciones relativas
  SELECT 
    COUNT(order_id) AS total_orders_in_period,
    COALESCE(SUM(total_amount), 0) AS total_revenue_in_period
  FROM period_orders
)
SELECT 
  lm.one_time_buyers,
  lm.recurrent_buyers,
  lm.total_identified_customers,
  am.anonymous_order_count,
  am.anonymous_revenue,
  t.total_orders_in_period,
  t.total_revenue_in_period
FROM loyalty_metrics lm
CROSS JOIN anonymous_metrics am
CROSS JOIN totals t;
```

---

## 8. Dictamen Final y Responsabilidades de Implementación

1. **Equipo de Backend:** Actualizar el servicio analítico (`DashboardService`), el repositorio (`DashboardRepository`) y el DTO (`CustomerRetentionDto`) para implementar el campo segregado `anonymousSales` y asegurar la exclusión taxativa de `customerId IS NULL` del cálculo de $N_{\text{total\_active}}$.
2. **Equipo de Frontend (ERP Admin & Analytics):** Renderizar el widget de Fidelización con la visualización clara de Compradores Únicos vs. Recurrentes (US-52), incorporando una tarjeta informativa o *badge* con el porcentaje de ventas anónimas para visibilizar el potencial de captura de clientes.
3. **Auditoría y Aseguramiento de Calidad:** Añadir pruebas unitarias y de integración que verifiquen expresamente:
   - Que compras de usuarios invitados nunca incrementen `oneTimeBuyers`.
   - Que un cliente recurrente histórico figure como `recurrentBuyers` aun cuando realice únicamente una compra en la ventana de prueba seleccionada.
   - Que en ventanas sin clientes registrados activos, `repeatCustomerRate` devuelva `null`.
