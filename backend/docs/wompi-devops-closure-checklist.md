# Checklist de Cierre y Entrega a Azure DevOps — BE-WOMPI-01 a BE-WOMPI-40

**Fecha:** 2026-12-16  
**Estado global de despliegue a producción:** **PENDIENTE DE BLOQUEANTES EXTERNOS (`WOMPI_ENABLED=false` mantenido en producción)**

---

## 1. Evidencias reales observadas en pipeline local (`backend/`)

| Check | Comando ejecutado | Resultado real observado |
|---|---|---|
| Compilación TypeScript | `pnpm run build` | **PASS** (`exit code 0`) |
| ESLint | `pnpm run lint` | **FAIL** (`20 errors, 1013 warnings` en repo; incluye errores preexistentes y en `src/env.validation.ts` / regex de control) |
| Suite unitaria Wompi + Pagos + Órdenes + Inventario + Storage | `pnpm test -- --coverage --runInBand src/module/payments src/module/orders src/module/inventory src/module/storage` | **PASS** (`98 passed, 98 total` suites; `873 passed, 873 total` tests) |
| Suite E2E Wompi + POS + Órdenes Admin + Dashboard Benchmark (`iris_e2e_test`) | `pnpm run test:e2e -- --runInBand test/pos-integral.e2e-spec.ts test/wompi-ecommerce.e2e-spec.ts test/admin-orders-notifications.e2e-spec.ts test/benchmark-dashboard.e2e-spec.ts` | **PASS** (`4/4` suites, `28/28` tests; `wompi-ecommerce.e2e-spec.ts` con `8/8` tests en verde) |
| Suite E2E Checkout + Clientes + Dashboard (`iris_e2e_test`) | `pnpm run test:e2e -- --runInBand test/checkout.e2e-spec.ts test/customer-orders.e2e-spec.ts test/dashboard.e2e-spec.ts test/dashboard-security.e2e-spec.ts test/customer-profile-session.e2e-spec.ts test/customer-notifications.e2e-spec.ts test/customer-favorites.e2e-spec.ts test/customer-addresses.e2e-spec.ts test/app.e2e-spec.ts` | **PASS** (`9/9` suites, `106/106` tests) |
| Suite E2E Equipo *(fuera de alcance Wompi/POS)* | `pnpm run test:e2e -- --runInBand` (`test/users-team.e2e-spec.ts`) | **FAIL** (2 aserciones preexistentes: `/api/v1/auth/profile` -> `404`, `/api/v1/roles` -> `200`) |
| Auditoría de secretos en código y docs Wompi | Búsqueda de patrones en `src/module/payments/wompi/**` y `docs/*.md` | **PASS** (cero credenciales, tokens, `wompi_hash` o PAN/CVV reales en repositorio) |

---

## 2. Estado de las 40 tareas (`BE-WOMPI-01` a `BE-WOMPI-40`)

| Rango / Tarea | Estado | Entregable / Evidencia |
|---|---|---|
| **BE-WOMPI-01 a BE-WOMPI-10** | **Completadas** | Arquitectura, política de métodos, config fail-closed, OAuth/HTTP client, capacidades, máquina de estados, migraciones aditivas (`PaymentMethod.WOMPI`, `payment_attempts`, `payment_receipts`, `payment_webhook_events`) y repositorios |
| **BE-WOMPI-11 a BE-WOMPI-20** | **Completadas** | Preview de checkout, DTO sin datos de tarjeta, creación transaccional pendiente, idempotencia, reservas por variante, consumo/liberación segura, builder e invocación de enlaces fuera de transacción, respuesta de checkout y blindaje de métodos heredados |
| **BE-WOMPI-21 a BE-WOMPI-30** | **Completadas** | Endpoint público de webhook con `rawBody`, validación HMAC-SHA256 `wompi_hash`, deduplicación y worker durable, verificación bancaria `GET /TransaccionCompra/{id}`, puente + finalización atómica (`WompiWebhookOrderBridgeService` + `WompiPaymentFinalizationService`), carrito/métricas/Outbox, conciliación periódica, expiración/desactivación, status/redirect y retry anti-doble-cobro |
| **BE-WOMPI-31 a BE-WOMPI-36** | **Completadas** | Recuperación de comprobantes, almacenamiento privado S3 (`NeonStorageService`), worker de comprobantes, consulta/descarga segura anti-IDOR, auditoría integral de seguridad y observabilidad/alertas |
| **BE-WOMPI-37** | **Completada** | Consolidación unitaria (`98/98` suites, `873/873` tests en verde) |
| **BE-WOMPI-38** | **Completada (Wompi + ERP/POS)** | DB aislada `iris_e2e_test` migrada; `13/13` suites E2E Wompi/POS/Dashboard/Clientes en verde (`wompi-ecommerce.e2e-spec.ts` `8/8` + `pos-integral.e2e-spec.ts` sin regresiones) |
| **BE-WOMPI-39** | **BLOQUEADA (externo)** | Documentada en [wompi-validation-be-wompi-39.md](file:///c:/Users/Diego/Pictures/2026/Irirs/iris-accesorios/backend/docs/wompi-validation-be-wompi-39.md); faltan credenciales sandbox autorizadas de Iris e interacción manual en Wompi SV |
| **BE-WOMPI-40** | **PARCIALMENTE COMPLETADA (pendiente de staging/prod)** | Plan de despliegue, runbook, checklist de cierre, build y pruebas unit/E2E ejecutadas; pendientes externos: respaldo/migración en staging/prod, credenciales reales, S3 productivo, validación QA/Frontend y ejecución de `BE-WOMPI-39` antes de `WOMPI_ENABLED=true` |

---

## 3. Pendientes explícitos antes de habilitar producción (`WOMPI_ENABLED=true`)
1. Ejecutar **BE-WOMPI-39** con credenciales sandbox autorizadas de Iris y capturar formato real de comprobante + webhook real.
2. Resolver los errores reportados por `pnpm run lint` (`20 errors`) si el pipeline de CI de Azure DevOps bloquea por lint estricto.
3. Ejecutar respaldo de PostgreSQL, prueba de restauración y `migration:run` en staging y producción.
4. Configurar S3 productivo privado, variables `WOMPI_*` de producción en bóveda segura, webhook en aplicativo Wompi SV y validar contrato con Frontend + QA.
