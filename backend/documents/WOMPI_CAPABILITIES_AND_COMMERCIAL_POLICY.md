# Capacidades del Aplicativo Wompi y Política Comercial de Iris (`BE-WOMPI-05`)

**Documento ID:** `backend/documents/WOMPI_CAPABILITIES_AND_COMMERCIAL_POLICY.md`  
**Implementación Técnica:** [wompi-capabilities.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/capabilities/wompi-capabilities.service.ts), [wompi-capabilities.types.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/wompi/capabilities/wompi-capabilities.types.ts)  
**Fecha:** 15 de Diciembre de 2026  

---

## 1. Estado de Verificación: Capacidades en Vivo vs. Contrato Mockeado

> [!IMPORTANT]
> Actualmente **NO se dispone de credenciales API reales (`WOMPI_CLIENT_ID` / `WOMPI_CLIENT_SECRET`)**. Por lo tanto, se separa explícitamente lo validado contra el contrato oficial Swagger v1 de lo pendiente de verificación en vivo.

| Elemento | Estado Actual | Detalle Técnico |
| :--- | :--- | :--- |
| Consulta autenticada `GET /Aplicativo` y parser runtime | **Implementado y verificado con fixtures/mocks** | Validado contra esquema oficial (`idAplicativo`, `nombre`, `numeroCuenta`, `estaProductivo`, `aplicaPagoConPuntos`, `aplicaPagoConBitcoin`, `aplicaPagoConQuickPay`, `cuotasDisponibles`). |
| Validación en vivo contra `api.wompi.sv/Aplicativo` | **PENDIENTE DE CREDENCIALES REALES** | Se ejecutará automáticamente al activar `WOMPI_ENABLED=true` con el aplicativo real de Iris (Subtarea 02 / `BE-WOMPI-39`). |
| Regla *fail-closed* de ambiente | **Implementado y verificado** | Si `WOMPI_ENABLED=false`, si falla `GET /Aplicativo`, si falta `estaProductivo` o si `estaProductivo !== (WOMPI_ENV === 'production')`, el sistema bloquea la creación de enlaces sin asumir ambiente por defecto. |

---

## 2. Regla de Intersección Estricta y Configuración Comercial Propuesta

El backend aplica una **intersección estricta** entre lo que el aplicativo de Wompi tiene habilitado y lo que Iris autoriza comercialmente:

$$\text{Habilitado en Checkout} = (\text{Capacidad activa en Wompi}) \;\land\; (\text{Política comercial aprobada por Iris})$$

Además, si la intersección deja **todos** los métodos en `false`, `WompiCapabilitiesService` bloquea la operación con `WOMPI_NO_PAYMENT_METHODS_ENABLED`.

### Tabla de Configuración Comercial Propuesta (Defaults Seguros)

| Método / Modalidad | Variable de Control | Default Seguro | Estado en `GET /Aplicativo` | Decisión Requerida de Iris |
| :--- | :--- | :---: | :--- | :--- |
| **Tarjeta de Crédito / Débito** | `WOMPI_ALLOW_CARD` | **`true`** | Base Wompi SV | Confirmar habilitación (recomendado mantener `true`). |
| **Puntos Banco Agrícola** | `WOMPI_ALLOW_PUNTOS_AGRICOLA` | **`false`** | `aplicaPagoConPuntos` | ¿Autoriza Iris aceptar pagos con Puntos Banco Agrícola? |
| **Cuotas Banco Agrícola** | `WOMPI_ALLOW_CUOTAS_AGRICOLA` + `WOMPI_MAX_INSTALLMENTS` | **`false`** (`null`) | `cuotasDisponibles[]` (`cantidadCuotas`, `tasa`) | ¿Autoriza Iris cuotas? Si sí, definir plazo máximo dentro de `cuotasDisponibles` reales. |
| **QuickPay** | `WOMPI_ALLOW_QUICKPAY` | **`false`** | `aplicaPagoConQuickPay` | ¿Autoriza Iris aceptar QuickPay? (Bloqueado aunque Wompi reporte `true`). |
| **Bitcoin** | `WOMPI_ALLOW_BITCOIN` | **`false`** | `aplicaPagoConBitcoin` | ¿Autoriza Iris aceptar Bitcoin? (Bloqueado aunque Wompi reporte `true`). |
| **Pago en Tienda (`PAY_AT_STORE`)** | `ECOMMERCE_PAY_AT_STORE_ENABLED` | **`false`** | N/A (canal Ecommerce retiro en tienda) | ¿Autoriza Iris mantener `PAY_AT_STORE` exclusivamente para `STORE_PICKUP`? |

---

## 3. Matriz Exacta de Serialización `formaPago` (Wompi SV)

Al construir solicitudes hacia `POST /EnlacePago`, la matriz `formaPago` utiliza **exactamente estos 5 booleanos** (respetando la ortografía oficial de Wompi SV: `Debido` y `permite`):

```json
{
  "permitirTarjetaCreditoDebido": true,
  "permitirPagoConPuntoAgricola": false,
  "permitirPagoEnCuotasAgricola": false,
  "permitirPagoEnBitcoin": false,
  "permitePagoQuickPay": false
}
```

- **Regla de cuotas:** cualquier configuración de `WOMPI_MAX_INSTALLMENTS` o selección de cuotas en checkout que no pertenezca a `cuotasDisponibles` informadas por `GET /Aplicativo` es rechazada (`WOMPI_INVALID_INSTALLMENTS_SELECTION`).
- **Caché sin secretos:** las capacidades normalizadas se cachean por `WOMPI_CAPABILITIES_CACHE_TTL_SECONDS` (default `300s`), sin guardar secretos ni tokens, asociándose a la huella SHA-256 de configuración/credenciales para invalidarse automáticamente en rotaciones.

---

## 4. Hoja de Aprobación Comercial (Iris Accesorios)

```
═══════════════════════════════════════════════════════════════════════════════
       APROBACIÓN DE POLÍTICA COMERCIAL WOMPI ECOMMERCE (BE-WOMPI-05)
═══════════════════════════════════════════════════════════════════════════════

1. Tarjeta Crédito / Débito (WOMPI_ALLOW_CARD):          [X] SI   [ ] NO
2. Puntos Banco Agrícola (WOMPI_ALLOW_PUNTOS_AGRICOLA):  [ ] SI   [X] NO (Default)
3. Cuotas Banco Agrícola (WOMPI_ALLOW_CUOTAS_AGRICOLA):  [ ] SI   [X] NO (Default)
   └─ Si SI, plazo máximo (WOMPI_MAX_INSTALLMENTS):      _______ meses (sujeto a cuotasDisponibles)
4. QuickPay (WOMPI_ALLOW_QUICKPAY):                      [ ] SI   [X] NO (Default)
5. Bitcoin (WOMPI_ALLOW_BITCOIN):                        [ ] SI   [X] NO (Default)
6. PAY_AT_STORE solo STORE_PICKUP:                       [ ] SI   [X] NO (Default)
7. Identificador esperado de aplicativo (WOMPI_EXPECTED_APP_ID): ______________

Aprobado por (Iris): ________________________   Fecha: ____ / ____ / ________
═══════════════════════════════════════════════════════════════════════════════
```
