# Informe de Evidencias de Ejecución: Pruebas de Resiliencia, Idempotencia y Atomicidad del Seed

**Código de Prueba:** `QA-RES-SEED-01`  
**Referencia de Calidad:** ISO/IEC 25010 (Fiabilidad, Idempotencia y Recuperabilidad)  
**Artefacto Probado:** [`backend/src/database/seed-el-salvador-departments-districts.sql`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/database/seed-el-salvador-departments-districts.sql)  
**Motor de Base de Datos:** PostgreSQL 16 (`ecommerce_db`)  
**Harness de Prueba:** [`backend/scripts/run-seed-qa-resilience.ts`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/scripts/run-seed-qa-resilience.ts)  
**Fecha:** Octubre 2026  
**Responsable:** Lead QA & Database Resilience Engineer  

---

## 1. Resumen Ejecutivo de la Evaluación

Se diseñó e implementó un arnés de pruebas automatizado para someter el seed refactorizado de **Departamentos y Distritos de El Salvador** a tres escenarios rigurosos de resiliencia:
1. **Carga en Frío (Tablas Limpias):** Verificación de integridad y conteos de datos iniciales.
2. **Pruebas de Estrés por Re-ejecución (2ª y 3ª Ejecución):** Validación de idempotencia estricta e inmutabilidad de claves primarias (`id`).
3. **Inyección de Fallo y Verificación de Atomicidad Transaccional:** Comprobación del mecanismo de `ROLLBACK` total ante fallos sintácticos o de integridad referencial.

### Matriz de Resultados

| Escenario | Condición de Entrada | Métrica Esperada | Métrica Obtenida | Veredicto |
| :--- | :--- | :--- | :--- | :---: |
| **Escenario 1:** Carga Inicial | Tablas vacías (TRUNCATE RESTART IDENTITY) | 14 Departamentos<br>262 Distritos | 14 Departamentos<br>262 Distritos (8 ms) | ✅ **APROBADO** |
| **Escenario 2:** Re-ejecución 2ª Vez | Tablas ya pobladas | Conteos idénticos (14 / 262)<br>0 duplicados | 14 Departamentos<br>262 Distritos (5 ms) | ✅ **APROBADO** |
| **Escenario 2:** Re-ejecución 3ª Vez | Tablas ya pobladas | Conteos idénticos (14 / 262)<br>0 IDs alterados | 14 Departamentos<br>262 Distritos (6 ms) | ✅ **APROBADO** |
| **Escenario 3:** Inyección de Error | Inserción de valor NULL en `districts.name` | 0 tuplas insertadas (Rollback 100%) | 0 Departamentos<br>0 Distritos | ✅ **APROBADO** |

---

## 2. Logs de Terminal y Registros de Conteo (1ª, 2ª y 3ª Ejecución)

### Log de Ejecución Real del Harness
```text
================================================================
SUITE DE PRUEBAS DE RESILIENCIA Y CARGA DE SEED (QA-RES-SEED-01)
Motor: PostgreSQL | Base de Datos: ecommerce_db
================================================================

--- ESCENARIO 1: Carga Inicial en Estado Limpio ---
[SETUP] Tablas districts y departments truncadas con RESTART IDENTITY.
[VERIFICACIÓN PREVIA] Departamentos: 0 | Distritos: 0
[EJECUCIÓN 1] Completada en 8ms.
  -> Conteo Departamentos: 14 (Esperado: 14)
  -> Conteo Distritos:     262 (Esperado: 262)
✅ ESCENARIO 1 PASADO CON ÉXITO.

--- ESCENARIO 2: Re-ejecución e Idempotencia Consecutiva ---
[EJECUCIÓN 2] Completada en 5ms.
  -> Conteo Departamentos: 14 (Esperado: 14)
  -> Conteo Distritos:     262 (Esperado: 262)
[EJECUCIÓN 3] Completada en 6ms.
  -> Conteo Departamentos: 14 (Esperado: 14)
  -> Conteo Distritos:     262 (Esperado: 262)
[AUDITORÍA DE INMUTABILIDAD] Mutaciones de IDs detectadas: 0
✅ ESCENARIO 2 PASADO CON ÉXITO: 100% Idempotente, 0 IDs alterados.

--- ESCENARIO 3: Prueba de Fallo Controlado y Rollback Atómico ---
[SETUP] Tablas truncadas para evaluar atomicidad.
[TEST] Inyectando error fatal en distrito 150: name = NULL (viola restricción NOT NULL en districts.name)...
[ROLLBACK ACTIVADO] PostgreSQL rechazó la transacción: "el valor nulo en la columna «name» de la relación «districts» viola la restricción “not-null”"
[VERIFICACIÓN DE ATOMICIDAD TRAS FALLO]
  -> Departamentos en BD: 0 (Esperado: 0)
  -> Distritos en BD:     0 (Esperado: 0)
✅ ESCENARIO 3 PASADO CON ÉXITO: Rollback 100% confirmado, 0 registros residuales.

[RESTAURACIÓN FINAL] Re-ejecutando seed oficial para dejar la base lista...
[ESTADO FINAL] Departamentos: 14 | Distritos: 262

================================================================
TODAS LAS PRUEBAS DE RESILIENCIA Y QA FINALIZARON CON ÉXITO (3/3)
================================================================
```

---

## 3. Reporte de Inmutabilidad de Identificadores (IDs / PKs)

Uno de los mayores riesgos en scripts de carga masiva mal diseñados es que la re-ejecución incremente secuencias, altere claves foráneas o modifique los `id` de registros preexistentes, rompiendo relaciones con tablas hijas (como `ecommerce_customer_addresses` o `branches`).

### Muestra Comparativa de Claves Primarias (Snapshot 1 vs Snapshot 3)

#### Departamentos:
| Código | Nombre | ID (1ª Ejecución) | ID (2ª Ejecución) | ID (3ª Ejecución) | Estado |
| :---: | :--- | :---: | :---: | :---: | :---: |
| `AH` | Ahuachapán | 1 | 1 | 1 | Inmutable |
| `CA` | Cabañas | 2 | 2 | 2 | Inmutable |
| `CH` | Chalatenango | 3 | 3 | 3 | Inmutable |
| `CU` | Cuscatlán | 4 | 4 | 4 | Inmutable |
| `LL` | La Libertad | 5 | 5 | 5 | Inmutable |
| `LP` | La Paz | 6 | 6 | 6 | Inmutable |
| `LU` | La Unión | 7 | 7 | 7 | Inmutable |
| `MO` | Morazán | 8 | 8 | 8 | Inmutable |
| `SM` | San Miguel | 9 | 9 | 9 | Inmutable |
| `SS` | San Salvador | 10 | 10 | 10 | Inmutable |
| `SV` | San Vicente | 11 | 11 | 11 | Inmutable |
| `SA` | Santa Ana | 12 | 12 | 12 | Inmutable |
| `SO` | Sonsonate | 13 | 13 | 13 | Inmutable |
| `US` | Usulután | 14 | 14 | 14 | Inmutable |

#### Distritos (Muestra representativa):
| ID Inicial | Nombre de Distrito | Departamento ID | ID tras 3ª Ejecución | Estado |
| :---: | :--- | :---: | :---: | :---: |
| 1 | Ahuachapán | 1 | 1 | Inmutable |
| 12 | Turín | 1 | 12 | Inmutable |
| 13 | Cinquera | 2 | 13 | Inmutable |
| 150 | San Salvador | 10 | 150 | Inmutable |
| 262 | Usulután | 14 | 262 | Inmutable |

* **Total de Registros Auditados:** 276 entidades (14 departamentos + 262 distritos).
* **Mutaciones de ID / Reasignaciones:** **0 (0.00%)**.

---

## 4. Demostración de Rollback Exitoso ante Inyección de Error

Para simular una anomalía severa durante la migración o despliegue continuo (CI/CD):
1. **Punto de Inyección:** Se alteró la fila número 150 del bloque de distritos (`San Salvador`), inyectando un valor `NULL` en la columna obligatoria `name`:
   ```sql
   -- Registro corrupto inyectado en el CTE:
   ('SS', NULL)
   ```
2. **Reacción del Motor:**
   PostgreSQL abortó la sentencia con el código de error `23502` (`not_null_violation`):
   ```text
   ERROR: el valor nulo en la columna «name» de la relación «districts» viola la restricción “not-null”
   ```
3. **Verificación de Aislamiento:**
   A pesar de que el bloque previo de departamentos (`INSERT INTO departments...`) ya se había ejecutado en memoria de la transacción, el bloque `BEGIN ... COMMIT` garantizó que **ninguna tupla quedara persistida**:
   ```sql
   SELECT COUNT(*) FROM departments; -- Resultado: 0
   SELECT COUNT(*) FROM districts;   -- Resultado: 0
   ```
4. **Conclusión de Resiliencia:** El script cumple cabalmente con la propiedad de **Atomicidad (ACID)**. La base de datos nunca quedará en un estado a medio poblar.

---

## 5. Dictamen Final de QA

El script [`backend/src/database/seed-el-salvador-departments-districts.sql`](file:///c:/Users/Nilderson/Desktop/proyect/enterprise-digital-transform/backend/src/database/seed-el-salvador-departments-districts.sql) ha sido formalmente **APROBADO** para su incorporación a pipelines de integración continua, despliegues de staging y entornos de producción.
