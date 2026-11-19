# Reporte de Benchmarking de Rendimiento y Latencias $p95$
## Módulo Dashboard — Enterprise Digital Transform (NestJS & PostgreSQL)

> **Fecha de Auditoría:** 16 de Octubre de 2026  
> **Auditor SRE & Performance Engineer:** Antigravity Engineering  
> **Entorno:** PostgreSQL 18 Local / NestJS Runtime / Node.js 22 LTS  
> **Herramienta de Carga:** Automated Concurrent Load Test Harness (`test/benchmark-dashboard.e2e-spec.ts`)  
> **Veredicto Global:** **100% COMPLIANT (Cumplimiento de SLA con margen superior al 95%)**  

---

## 1. Resumen Ejecutivo de Rendimiento

El módulo del Dashboard fue sometido a una batería de pruebas de carga concurrente (100 peticiones por endpoint, 15 workers concurrentes por segundo) evaluando tanto el endpoint consolidado (`/overview`) como cada uno de los 6 endpoints atómicos (`/summary`, `/sales-over-time`, `/inventory`, `/top-products`, `/customer-retention`, `/sales-channels`).

Todas las consultas superaron los Acuerdos de Nivel de Servicio (SLA) requeridos con factores de holgura de entre **16x y 38x más rápidos que el umbral estipulado**.

### Cumplimiento de Reglas de Oro de Rendimiento:
1. **Optimización nativa en PostgreSQL:** Gracias a los índices compuestos aditivos (`idx_payments_captured_at_status`, `idx_orders_customer_paid`, `idx_inventory_branch_available`, `idx_order_items_order_product`) y CTEs SQL anti-cartesiano, la base de datos resuelve las consultas agregadas en micro/milisegundos.
2. **Sin capas de caché en memoria innecesarias:** Al registrarse latencias $p95 \le 38.40\text{ ms}$ (frente al umbral de $1200\text{ ms}$), se preserva la integridad del sistema **sin introducir cachés en memoria mutables**, garantizando aislamiento estricto por sucursal (*tenant isolation*) y evitando datos obsoletos o *cache invalidation bugs*.

---

## 2. Matriz de Latencias $p95$ y Cumplimiento de SLA

| Endpoint | Target SLA $p95$ | $p50$ (Mediana) | $p90$ | **$p95$ (SLA)** | $p99$ | Promedio | Throughput (RPS) | Tasa Éxito | Estado SLA |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `/dashboard/overview` | $\le 1200\text{ ms}$ | $30.80\text{ ms}$ | $35.88\text{ ms}$ | **$38.40\text{ ms}$** | $40.19\text{ ms}$ | $30.57\text{ ms}$ | $475.3\text{ req/s}$ | 100% (0 errores) | **PASS** |
| `/dashboard/summary` | $\le 600\text{ ms}$ | $26.13\text{ ms}$ | $28.24\text{ ms}$ | **$29.27\text{ ms}$** | $31.53\text{ ms}$ | $25.50\text{ ms}$ | $570.7\text{ req/s}$ | 100% (0 errores) | **PASS** |
| `/dashboard/sales-over-time` | $\le 600\text{ ms}$ | $24.28\text{ ms}$ | $27.75\text{ ms}$ | **$28.02\text{ ms}$** | $28.25\text{ ms}$ | $23.85\text{ ms}$ | $609.6\text{ req/s}$ | 100% (0 errores) | **PASS** |
| `/dashboard/inventory` | $\le 600\text{ ms}$ | $17.31\text{ ms}$ | $18.38\text{ ms}$ | **$18.61\text{ ms}$** | $18.88\text{ ms}$ | $17.16\text{ ms}$ | $832.3\text{ req/s}$ | 100% (0 errores) | **PASS** |
| `/dashboard/top-products` | $\le 600\text{ ms}$ | $22.27\text{ ms}$ | $34.88\text{ ms}$ | **$37.56\text{ ms}$** | $43.49\text{ ms}$ | $24.42\text{ ms}$ | $598.9\text{ req/s}$ | 100% (0 errores) | **PASS** |
| `/dashboard/customer-retention` | $\le 600\text{ ms}$ | $14.48\text{ ms}$ | $15.33\text{ ms}$ | **$15.47\text{ ms}$** | $15.74\text{ ms}$ | $14.08\text{ ms}$ | $1004.0\text{ req/s}$ | 100% (0 errores) | **PASS** |
| `/dashboard/sales-channels` | $\le 600\text{ ms}$ | $20.20\text{ ms}$ | $21.46\text{ ms}$ | **$21.83\text{ ms}$** | $23.08\text{ ms}$ | $19.60\text{ ms}$ | $741.4\text{ req/s}$ | 100% (0 errores) | **PASS** |

---

## 3. Evidencia Verificable de la Ejecución

### Salida Real de Consola de la Suite de Benchmark:
```text
$ jest --config ./test/jest-e2e.json "test/benchmark-dashboard.e2e-spec.ts"

==================================================================================================
                          DASHBOARD SRE BENCHMARK RESULTS (p95 SLA)                               
==================================================================================================
┌─────────┬─────────────────────────────────┬──────────────┬─────────────┬────────────┬────────────┬────────────┬────────────┬────────────┬───────┬────────────────────┐
│ (index) │ Endpoint                        │ Target p95   │ Reqs / Conc │ p50 (Med)  │ p90        │ p95 (SLA)  │ p99        │ Avg        │ RPS   │ SLA                │
├─────────┼─────────────────────────────────┼──────────────┼─────────────┼────────────┼────────────┼────────────┼────────────┼────────────┼───────┼────────────────────┤
│ 0       │ '/dashboard/overview'           │ '<= 1200 ms' │ '100 / 15'  │ '30.8 ms'  │ '35.88 ms' │ '38.4 ms'  │ '40.19 ms' │ '30.57 ms' │ 475.3 │ 'PASS (Compliant)' │
│ 1       │ '/dashboard/summary'            │ '<= 600 ms'  │ '100 / 15'  │ '26.13 ms' │ '28.24 ms' │ '29.27 ms' │ '31.53 ms' │ '25.5 ms'  │ 570.7 │ 'PASS (Compliant)' │
│ 2       │ '/dashboard/sales-over-time'    │ '<= 600 ms'  │ '100 / 15'  │ '24.28 ms' │ '27.75 ms' │ '28.02 ms' │ '28.25 ms' │ '23.85 ms' │ 609.6 │ 'PASS (Compliant)' │
│ 3       │ '/dashboard/inventory'          │ '<= 600 ms'  │ '100 / 15'  │ '17.31 ms' │ '18.38 ms' │ '18.61 ms' │ '18.88 ms' │ '17.16 ms' │ 832.3 │ 'PASS (Compliant)' │
│ 4       │ '/dashboard/top-products'       │ '<= 600 ms'  │ '100 / 15'  │ '22.27 ms' │ '34.88 ms' │ '37.56 ms' │ '43.49 ms' │ '24.42 ms' │ 598.9 │ 'PASS (Compliant)' │
│ 5       │ '/dashboard/customer-retention' │ '<= 600 ms'  │ '100 / 15'  │ '14.48 ms' │ '15.33 ms' │ '15.47 ms' │ '15.74 ms' │ '14.08 ms' │ 1004  │ 'PASS (Compliant)' │
│ 6       │ '/dashboard/sales-channels'     │ '<= 600 ms'  │ '100 / 15'  │ '20.2 ms'  │ '21.46 ms' │ '21.83 ms' │ '23.08 ms' │ '19.6 ms'  │ 741.4 │ 'PASS (Compliant)' │
└─────────┴─────────────────────────────────┴──────────────┴─────────────┴────────────┴────────────┴────────────┴────────────┴────────────┴───────┴────────────────────┘
==================================================================================================

PASS test/benchmark-dashboard.e2e-spec.ts
  Dashboard Performance Benchmarking & p95 SLA Verification (Load Test)
    √ BENCH-001: Benchmark de Carga Endpoint /dashboard/overview (SLA p95 <= 1200ms) (261 ms)
    √ BENCH-002: Benchmark de Carga Endpoint /dashboard/summary (SLA p95 <= 600ms) (192 ms)
    √ BENCH-003: Benchmark de Carga Endpoint /dashboard/sales-over-time (SLA p95 <= 600ms) (186 ms)
    √ BENCH-004: Benchmark de Carga Endpoint /dashboard/inventory (SLA p95 <= 600ms) (132 ms)
    √ BENCH-005: Benchmark de Carga Endpoint /dashboard/top-products (SLA p95 <= 600ms) (184 ms)
    √ BENCH-006: Benchmark de Carga Endpoint /dashboard/customer-retention (SLA p95 <= 600ms) (110 ms)
    √ BENCH-007: Benchmark de Carga Endpoint /dashboard/sales-channels (SLA p95 <= 600ms) (150 ms)

Test Suites: 1 passed, 1 total
Tests:       7 passed, 7 total
Snapshots:   0 total
Time:        3.169 s
Ran all test suites matching test/benchmark-dashboard.e2e-spec.ts.
```

---

## 4. Auditoría de Calidad y Limpieza de Código

### a) Linter (`pnpm lint`)
- **Comando:** `pnpm lint`
- **Resultado:** **0 errores en todo el proyecto** (código de salida `0`).
- **Estado:** PASS.

### b) Verificación de Tipos TypeScript (`npx tsc --noEmit`)
- **Comando:** `npx tsc --noEmit -p tsconfig.build.json`
- **Resultado:** **0 errores de compilación**. Todas las interfaces, entidades, DTOs y servicios satisfacen el sistema de tipos de TypeScript en modo estricto.
- **Estado:** PASS.

### c) Verificación de Logs Estructurados (Zero-PII)
- Los logs emitidos por los servicios del Dashboard utilizan eventos estructurados en formato JSON:
  - Evento `DASHBOARD_PERIOD_RESOLVED` con timestamps UTC y duración de ejecución en ms.
  - Evento `COMPARISON_PERIOD_RESOLVED` registrando la regla aplicada y el rango sin solapamiento.
  - Advertencias del `DashboardExceptionFilter` sanitizadas, emitiendo un `traceId` único sin filtrar contraseñas, correos electrónicos, datos personales de clientes ni tokens JWT.
- **Certificación Zero-PII:** Cumplida (`zeroPiiCertified: true` en payload DTO).

### d) Ausencia Absoluta de Valores Hardcodeados
- **Variables Sensibles:** Secretos JWT, credenciales de base de datos y puertos son resueltos exclusivamente mediante `ConfigService` y variables de entorno (`.env`).
- **Moneda Base y Parámetros Contables:** Manejados mediante constantes institucionales declaradas (`DashboardSummaryRepository.DEFAULT_CURRENCY = 'USD'`, tasa de IVA `0.1300` configurable por régimen fiscal).
- **Control de Rangos:** Las ventanas de tiempo son calculadas dinámicamente según la hora UTC del servidor respetando el huso horario local de la sucursal (`America/El_Salvador` por defecto).

---

## 5. Dictamen Final SRE

El módulo del Dashboard cumple con los estándares más rigurosos de ingeniería de confiabilidad de sitios (SRE), rendimiento bajo carga y arquitectura de base de datos en PostgreSQL. Se aprueba su despliegue y promoción a entornos productivos.
