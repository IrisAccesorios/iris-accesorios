# Migración Aditiva del Método de Pago Ecommerce (`BE-WOMPI-06`)

**Documento ID:** `backend/documents/WOMPI_PAYMENT_METHOD_MIGRATION.md`  
**Migración:** [1795900000000-AddWompiToPaymentMethodEnum.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/database/migrations/1795900000000-AddWompiToPaymentMethodEnum.ts)  
**Prueba Unitaria:** [add-wompi-to-payment-method-enum.spec.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/database/migration-tests/add-wompi-to-payment-method-enum.spec.ts)  

---

## 1. Inventario Real de Tipos ENUM en PostgreSQL

1. **Canal Ecommerce (`payments.payment_method`):**
   - Tipo PostgreSQL real: `"public"."payments_payment_method_enum"` (creado en [1790873923138-InitialSchema.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/database/migrations/1790873923138-InitialSchema.ts#L169-L203)).
   - Valores previos: `'CARD'`, `'PAY_AT_STORE'`.
   - Valores objetivo tras migración: `'CARD'`, `'PAY_AT_STORE'`, `'WOMPI'`.
2. **Canal POS (`sale_payments.payment_method` — Intocable):**
   - Tipo PostgreSQL real: `"pos_payment_method_enum"` (creado en [1790874000014-CreatePosSalesAndDetailsTables.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/database/migrations/1790874000014-CreatePosSalesAndDetailsTables.ts#L15-L80)).
   - Valores inmutables: `'CASH'`, `'CARD'`, `'TRANSFER'`.

---

## 2. Guardas de Seguridad en Código Aplicadas para `PaymentMethod.WOMPI`

Al incorporar `WOMPI = 'WOMPI'` al enum TypeScript `PaymentMethod`, se auditaron todas las ramas del backend para impedir que `WOMPI` caiga en bloques `else` legados de `CARD` o `PAY_AT_STORE` antes de `BE-WOMPI-13`:
- [payments.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/payments/payments.service.ts): `processCardPayment` rechaza explícitamente pagos con `paymentMethod === PaymentMethod.WOMPI`.
- [orders.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/orders/orders.service.ts) y [order-pricing.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/orders/services/order-pricing.service.ts): `checkout` y `checkoutPreview` rechazan explícitamente `PaymentMethod.WOMPI` (`WOMPI_CHECKOUT_NOT_ACTIVE`) hasta la refactorización de `BE-WOMPI-13`.
- [order-cancellation-coordinator.service.ts](file:///c:/Users/ecuin/Anti/iris-accesorios/backend/src/module/orders/services/order-cancellation-coordinator.service.ts): excluye pagos `WOMPI` no aprobados de la estrategia `PHYSICAL_STOCK_RESTORE`.

---

## 3. Protocolo de Verificación y Aplicación sobre Copia / Entorno PostgreSQL

> [!NOTE]
> En el entorno local aislado no hay conexión de red hacia PostgreSQL/Neon (`migration-safety.cjs` reportó `ENOTFOUND`). Ejecutar los siguientes pasos sobre una copia de respaldo / base de pruebas antes de promover a producción.

### Paso 1: Registro Pre-Migración (Conteos y Valores de `pg_enum`)
```sql
SELECT e.enumlabel AS label, e.enumsortorder
FROM pg_type t
JOIN pg_enum e ON e.enumtypid = t.oid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
  AND t.typname = 'payments_payment_method_enum'
ORDER BY e.enumsortorder;

SELECT payment_method, COUNT(*) AS total_rows
FROM public.payments
GROUP BY payment_method
ORDER BY payment_method;
```

### Paso 2: Preflight y Aplicación Idempotente (`--transaction each`)
```powershell
cd backend
node scripts/migration-safety.cjs preflight
pnpm typeorm migration:show
pnpm run migration:run
```

### Paso 3: Verificación Post-Migración
```sql
-- 1. Confirmar presencia de 'WOMPI' junto a 'CARD' y 'PAY_AT_STORE'
SELECT e.enumlabel AS label, e.enumsortorder
FROM pg_type t
JOIN pg_enum e ON e.enumtypid = t.oid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
  AND t.typname = 'payments_payment_method_enum'
ORDER BY e.enumsortorder;

-- 2. Confirmar preservación exacta de conteos históricos CARD y PAY_AT_STORE
SELECT payment_method, COUNT(*) AS total_rows
FROM public.payments
GROUP BY payment_method
ORDER BY payment_method;

-- 3. Confirmar aislamiento total del enum POS
SELECT e.enumlabel AS label, e.enumsortorder
FROM pg_type t
JOIN pg_enum e ON e.enumtypid = t.oid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
  AND t.typname = 'pos_payment_method_enum'
ORDER BY e.enumsortorder;
```

### Política de Rollback (`down()`)
`AddWompiToPaymentMethodEnum1795900000000.down()` lanza un error controlado porque PostgreSQL no soporta `ALTER TYPE ... DROP VALUE`. La reversión operativa segura se realiza desactivando `WOMPI_ENABLED=false`.
