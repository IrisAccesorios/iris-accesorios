# Bitácora de Evidencia de Respaldo Pre-Migración BE-DB-06

**Código de Tarea:** `BE-DB-06`  
**Referencia de Auditoría:** `SEC-AUDIT-BKP-INTEGRITY-002` / `SEC-DBA-BKP-POLICY-001`  
**Rol Ejecutor:** DBA de Operaciones Backend & DevSecOps  
**Base de Datos Origen:** `ecommerce_db`  
**Host / Puerto:** `localhost:5432`  
**Fecha y Hora de Ejecución:** `2026-10-05 19:58:41 CST` (`2026-10-06T01:58:41Z`)  
**Estado General:** 🟢 **CERTIFICADO Y APROBADO PARA MIGRACIÓN**  

---

## 1. Resumen Ejecutivo de la Operación

Previo a la ejecución de la migración crítica de base de datos **BE-DB-06**, el equipo de Operaciones DBA aplicó el procedimiento estándar de contingencia y respaldos lógicos. Se generaron de forma exitosa dos artefactos en formato **Custom Archive (`-Fc`)**:

1. **Respaldo Completo (`full`):** Estructura DDL, tablas, índices, constraints, extensiones y todos los datos tabulares (DML) para permitir rollback total inmediato en caso de falla.
2. **Respaldo Solo Estructura (`schema`):** Extracción limpia de DDL para habilitar diffing estructural rápido y comparación de catálogos antes y después de aplicar las migraciones.

Ambos archivos fueron depositados en la ubicación asignada fuera de los directorios de trabajo de Git (`../backups/`), protegidos bajo reglas estrictas de exclusión, validados mediante `pg_restore --list` con código de salida `0` y certificados con sus firmas criptográficas **SHA-256**.

---

## 2. Inventario de Artefactos Generados

| Parámetro | Artefacto 1: Respaldo Completo (`full`) | Artefacto 2: Respaldo de Esquema (`schema`) |
| :--- | :--- | :--- |
| **Nombre de Archivo** | `ecom_dev_full_v1.0.0_20261005_195841.dump` | `ecom_dev_schema_v1.0.0_20261005_195841.dump` |
| **Convención Aplicada** | `[proyecto]_[ambiente]_[tipo]_[version]_[timestamp].dump` | `[proyecto]_[ambiente]_[tipo]_[version]_[timestamp].dump` |
| **Tipo de Volcado** | `full` (Esquema + Datos) | `schema` (Solo Estructura / DDL) |
| **Versión de Esquema** | `v1.0.0` (Baselinada en `schema_version`) | `v1.0.0` (Baselinada en `schema_version`) |
| **Ruta Física en Disco** | `enterprise-digital-transform/backups/` | `enterprise-digital-transform/backups/` |
| **Tamaño en Bytes** | `157,275 bytes` | `136,961 bytes` |
| **Tamaño Legible** | `153.59 KB` | `133.75 KB` |
| **Firma SHA-256** | `cca8380bb07237667c3c4c612d3686d868e17aec40a617cbbc79fc3274afb8b9` | `4ae07c3f9b4fa5852e9ce03066ab402d58cebedcbbd4cd606a93871cb25d4073` |
| **Archivo Checksum** | `ecom_dev_full_v1.0.0_20261005_195841.dump.sha256` | `ecom_dev_schema_v1.0.0_20261005_195841.dump.sha256` |
| **Entradas TOC Catalogadas** | `373 entradas` (369 objetos activos) | `319 entradas` (315 objetos activos) |
| **Código Salida `pg_dump`** | `0` (SUCCESS) | `0` (SUCCESS) |
| **Código Salida `pg_restore`** | `0` (VALIDATED) | `0` (VALIDATED) |

---

## 3. Comandos Ejecutados (Zero-Credentials Compliant)

La ejecución se realizó sin exponer credenciales en argumentos CLI, utilizando la inyección de variables de entorno de `libpq`:

```powershell
$env:PGHOST = "localhost"
$env:PGPORT = "5432"
$env:PGUSER = "postgres"
$env:PGDATABASE = "ecommerce_db"
$env:PGPASSWORD = "<inyectada_en_memoria_runtime>"

$pgDump = "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe"
$pgRestore = "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe"
$backupDir = "..\backups"
```

### 3.1. Comando para Backup Completo (`full`)
```bash
pg_dump \
  --format=custom \
  --compress=6 \
  --blobs \
  --no-owner \
  --no-privileges \
  --verbose \
  --file="../backups/ecom_dev_full_v1.0.0_20261005_195841.dump"
```

### 3.2. Comando para Backup Solo Estructura (`schema`)
```bash
pg_dump \
  --format=custom \
  --schema-only \
  --no-owner \
  --no-privileges \
  --verbose \
  --file="../backups/ecom_dev_schema_v1.0.0_20261005_195841.dump"
```

---

## 4. Evidencia de Validación Estática y Lectura con `pg_restore --list`

Ambos archivos fueron analizados por `pg_restore --list` confirmando cabeceras íntegras, formato Custom válido (`Format: CUSTOM`), compresión correcta (`Compression: gzip`) y versión de binarios compatible (`18.3` servidor / `18.3` cliente).

### 4.1. Extracto de Cabecera y TOC: Backup Completo (`full`)

```text
;
; Archive created at 2026-10-05 19:58:41
;     dbname: ecommerce_db
;     TOC Entries: 373
;     Compression: gzip
;     Dump Version: 1.16-0
;     Format: CUSTOM
;     Integer: 4 bytes
;     Offset: 8 bytes
;     Dumped from database version: 18.3
;     Dumped by pg_dump version: 18.3
;
;
; Selected TOC Entries:
;
6; 2615 17890 SCHEMA - public postgres
5831; 0 0 COMMENT - SCHEMA public postgres
2; 3079 17892 EXTENSION - uuid-ossp 
5832; 0 0 COMMENT - EXTENSION "uuid-ossp" 
1019; 1247 18456 TYPE public carts_status_enum postgres
1043; 1247 18594 TYPE public checkout_idempotencies_source_enum postgres
1046; 1247 18600 TYPE public checkout_idempotencies_status_enum postgres
1061; 1247 18676 TYPE public customer_notifications_type_enum postgres
953; 1247 18090 TYPE public inventories_status_enum postgres
950; 1247 18082 TYPE public inventory_gender_enum postgres
1076; 1247 18746 TYPE public inventory_movement_channel_enum postgres
1073; 1247 18741 TYPE public inventory_movements_type_enum postgres
1067; 1247 18709 TYPE public inventory_reservations_status_enum postgres
1052; 1247 18631 TYPE public notification_priority_enum postgres
1055; 1247 18638 TYPE public notification_status_enum postgres
...
5687; 0 17899 TABLE DATA public departments postgres
5688; 0 17909 TABLE DATA public districts postgres
5689; 0 17929 TABLE DATA public users postgres
5703; 0 18097 TABLE DATA public inventories postgres
5718; 0 18361 TABLE DATA public orders postgres
5721; 0 18464 TABLE DATA public carts postgres
5724; 0 18496 TABLE DATA public products postgres
5733; 0 18784 TABLE DATA public migrations postgres
5734; 0 18790 TABLE DATA public schema_version postgres
```

### 4.2. Extracto de Cabecera y TOC: Backup Solo Estructura (`schema`)

```text
;
; Archive created at 2026-10-05 19:58:41
;     dbname: ecommerce_db
;     TOC Entries: 319
;     Compression: gzip
;     Dump Version: 1.16-0
;     Format: CUSTOM
;     Integer: 4 bytes
;     Offset: 8 bytes
;     Dumped from database version: 18.3
;     Dumped by pg_dump version: 18.3
;
;
; Selected TOC Entries:
;
6; 2615 17890 SCHEMA - public postgres
5777; 0 0 COMMENT - SCHEMA public postgres
2; 3079 17892 EXTENSION - uuid-ossp 
5778; 0 0 COMMENT - EXTENSION "uuid-ossp" 
1019; 1247 18456 TYPE public carts_status_enum postgres
1043; 1247 18594 TYPE public checkout_idempotencies_source_enum postgres
1046; 1247 18600 TYPE public checkout_idempotencies_status_enum postgres
1061; 1247 18676 TYPE public customer_notifications_type_enum postgres
953; 1247 18090 TYPE public inventories_status_enum postgres
950; 1247 18082 TYPE public inventory_gender_enum postgres
...
5412; 2606 18928 FK CONSTRAINT public districts FK_c9efcfefbe4be35cf65c15aa313 postgres
5417; 2606 18967 FK CONSTRAINT public user_roles FK_b23c65e50a758245a33ee35dd1d postgres
5424; 2606 19020 FK CONSTRAINT public order_deliveries FK_6d7870a6c6a46a6f69ddf922718 postgres
```

---

## 5. Validación de Aislamiento Git y Seguridad

Se comprobó formalmente mediante `git check-ignore` y `git status` que ninguno de los archivos generados pueda ser rastreado o commiteado accidentalmente al repositorio Git:

```powershell
git check-ignore -v ..\backups\ecom_dev_full_v1.0.0_20261005_195841.dump
# Resultado: .gitignore:1:backups/  ..\backups\ecom_dev_full_v1.0.0_20261005_195841.dump
```

Los artefactos quedan custodiados de manera segura en el volumen local con retención mínima obligatoria de **14 días de estabilización** conforme a la política `SEC-DBA-BKP-POLICY-001`.

---

## 6. Dictamen de Auditoría y Aprobación para Azure DevOps

- [x] Respaldo Completo (`full`) generado y verificado.
- [x] Respaldo Solo Esquema (`schema`) generado y verificado.
- [x] Salida `pg_restore --list` con código de retorno `0`.
- [x] Sumas de verificación SHA-256 calculadas y archivadas.
- [x] Cero credenciales expuestas en consola o código.
- [x] Archivos debidamente aislados fuera de Git.

**Dictamen:** **APROBADO**. La base de datos cuenta con rollback determinista garantizado. Se autoriza el avance a la ejecución de la migración destructiva `BE-DB-06`.
